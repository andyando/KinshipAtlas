// Shared module-manifest validation for the build tools.
//
// A module that is on disk but missing from src/modules.json is an ERROR, never
// something to append: module order decides what the assembled app.js means. The
// app opens one IIFE in 00-header.js and 18-historical-gazetteer.js closes it, so
// every other module has to run before it — appending a new module after the
// closing brace puts it outside the IIFE, where it cannot see `state`, and the
// whole app silently stops loading. A build that fails loudly is far cheaper.
//
// Ordering rules live in modules.json:
//   "orderRules": [{ "file": "18-historical-gazetteer.js", "position": "last", "reason": "..." }]
// Supported positions: "last", "first", and per-rule "after": [...] / "before": [...].
'use strict';

const path = require('path');
const fs = require('fs');
const vm = require('vm');

const modulesDirectory = (appDir) => path.join(appDir, 'src', 'modules');

function registeredFiles(manifest) {
  return new Set((manifest.modules || []).map((module) => module.file));
}

// Every .js file in src/modules that the manifest does not list.
function unregisteredModules(appDir, manifest) {
  const registered = registeredFiles(manifest);
  return fs.readdirSync(modulesDirectory(appDir))
    .filter((file) => file.endsWith('.js') && !registered.has(file))
    .sort();
}

function registeredButMissing(appDir, manifest) {
  return (manifest.modules || [])
    .map((module) => module.file)
    .filter((file) => !fs.existsSync(path.join(modulesDirectory(appDir), file)));
}

// The app IIFE must be opened once, first, and closed once, last.
function checkIifeBounds(appDir, manifest) {
  const errors = [];
  const modules = manifest.modules || [];
  if (!modules.length) return errors;
  if (modules[0].file !== '00-header.js') {
    errors.push(`The app IIFE is opened by 00-header.js, but ${modules[0].file} is the first module in modules.json.`);
  }
  const existing = modules.filter((module) => fs.existsSync(path.join(modulesDirectory(appDir), module.file)));
  const closers = existing.filter((module) => {
    const body = fs.readFileSync(path.join(modulesDirectory(appDir), module.file), 'utf8');
    return /^\}\)\(\);/m.test(body);
  });
  if (closers.length !== 1) {
    const names = closers.map((module) => module.file).join(', ');
    errors.push(`Exactly one module must close the app IIFE with "})();" at column 0; found ${closers.length}${names ? ` (${names})` : ''}.`);
    return errors;
  }
  const closer = closers[0].file;
  const at = modules.findIndex((module) => module.file === closer);
  if (at !== modules.length - 1) {
    const after = modules.slice(at + 1).map((module) => module.file);
    errors.push(`${closer} closes the app IIFE, so nothing may load after it. These modules are listed after it: ${after.join(', ')}.`);
  }
  return errors;
}

function checkOrderRules(manifest) {
  const errors = [];
  const modules = manifest.modules || [];
  const index = new Map(modules.map((module, position) => [module.file, position]));
  for (const rule of manifest.orderRules || []) {
    if (!index.has(rule.file)) {
      errors.push(`Ordering rule names "${rule.file}", which is not in modules.json.`);
      continue;
    }
    const at = index.get(rule.file);
    const reason = rule.reason ? ` (${rule.reason})` : '';
    if (rule.position === 'last' && at !== modules.length - 1) {
      const after = modules.slice(at + 1).map((module) => module.file);
      errors.push(`"${rule.file}" must load last but is followed by: ${after.join(', ')}${reason}.`);
    }
    if (rule.position === 'first' && at !== 0) {
      errors.push(`"${rule.file}" must load first but is at position ${at + 1}${reason}.`);
    }
    for (const other of rule.after || []) {
      if (!index.has(other)) {
        errors.push(`Ordering rule for "${rule.file}" names "${other}" to follow, which is not in modules.json.`);
      } else if (at < index.get(other)) {
        errors.push(`"${rule.file}" must load after "${other}" but is listed before it${reason}.`);
      }
    }
    for (const other of rule.before || []) {
      if (!index.has(other)) {
        errors.push(`Ordering rule for "${rule.file}" names "${other}" to precede, which is not in modules.json.`);
      } else if (at > index.get(other)) {
        errors.push(`"${rule.file}" must load before "${other}" but is listed after it${reason}.`);
      }
    }
  }
  return errors;
}

// The assembled app.js must parse. This is the authoritative guard against the
// duplicate declarations and stray braces a bad manifest produces: it checks the
// exact text that would be written, not a heuristic over the parts.
function checkAssembles(appDir, manifest) {
  let assembled = '';
  for (const module of manifest.modules || []) {
    assembled += fs.readFileSync(path.join(modulesDirectory(appDir), module.file), 'utf8');
  }
  try {
    new vm.Script(assembled, { filename: 'app.js' });
    return [];
  } catch (error) {
    const location = /app\.js:(\d+)/.exec(error.stack || '');
    const line = location ? Number(location[1]) : 0;
    const owner = line
      ? (manifest.modules || []).find((module) => line >= module.from && line <= module.to)
      : null;
    const where = owner ? ` (in src/modules/${owner.file}, around line ${line})` : '';
    return [`The assembled app.js does not parse: ${error.message}${where}. Nothing has been written.`];
  }
}

// All problems, as readable strings. Empty means the manifest is sound.
function validateManifest(appDir, manifest) {
  const errors = [];
  for (const file of unregisteredModules(appDir, manifest)) {
    errors.push([
      'Module discovered but not registered:',
      '',
      `    src/modules/${file}`,
      '',
      'Add this module to src/modules.json and define its correct load order.',
      'Do not rely on automatic placement: module order decides how app.js is assembled.'
    ].join('\n'));
  }
  for (const file of registeredButMissing(appDir, manifest)) {
    errors.push(`modules.json lists "src/modules/${file}", but that file does not exist.`);
  }
  errors.push(...checkIifeBounds(appDir, manifest));
  errors.push(...checkOrderRules(manifest));
  // Only assemble what exists: a missing file is already reported above, and
  // reading it here would turn a clear message into a stack trace.
  if (!registeredButMissing(appDir, manifest).length) {
    errors.push(...checkAssembles(appDir, manifest));
  }
  return errors;
}

function fail(errors, heading = 'Build aborted.') {
  console.error('');
  console.error('ERROR');
  console.error('');
  for (const error of errors) {
    console.error(error);
    console.error('');
  }
  console.error(heading);
  console.error('');
  process.exit(1);
}

module.exports = { unregisteredModules, registeredButMissing, validateManifest, fail };
