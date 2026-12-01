'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function safeDestination(file) {
  for (let current = file; ; current = path.dirname(current)) {
    try {
      if (fs.lstatSync(current).isSymbolicLink()) throw new Error(`Symbolic-link destination rejected: ${current}`);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (path.dirname(current) === current) break;
  }
}

function install(payload, target) {
  if (!target || /[\r\n]/.test(target)) throw new Error('Specify an application folder.');
  target = path.resolve(target);
  if (target === path.parse(target).root) throw new Error('The filesystem root cannot be an application folder.');
  safeDestination(target);
  const manifest = JSON.parse(fs.readFileSync(path.join(payload, 'manifest.json'), 'utf8'));
  if (fs.existsSync(target) && !fs.statSync(target).isDirectory()) throw new Error('The installation path is not a folder.');
  if (fs.existsSync(path.join(target, 'index.html'))) {
    const versionFile = path.join(target, 'version.js');
    safeDestination(versionFile);
    const version = fs.readFileSync(versionFile, 'utf8').match(/\bversion:\s*['"](\d+\.\d+\.\d+)['"]/)?.[1];
    if (!manifest.allowedVersions.includes(version)) throw new Error('Installed version is unallocated or newer. Downgrades are not supported.');
  } else if (fs.existsSync(target) && fs.readdirSync(target).length) {
    throw new Error('Choose an empty folder or the existing application folder containing index.html.');
  }
  const seen = new Set();
  for (const entry of manifest.files) {
    if (!/^[^\\:\r\n]+$/.test(entry.path) || entry.path.split('/').some((part) => !part || part === '.' || part === '..')
      || /(?:^|\/)(?:primary-data\.js|kinship-(?:selections|defaults)\.json|[^/]*\.ged(?:com)?)$/i.test(entry.path)
      || seen.has(entry.path)) throw new Error(`Invalid package entry: ${entry.path}`);
    seen.add(entry.path);
    const source = path.join(payload, entry.path);
    if (!fs.lstatSync(source).isFile()
      || crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex') !== entry.sha256) {
      throw new Error(`Package integrity check failed: ${entry.path}`);
    }
    const destination = path.join(target, entry.path);
    safeDestination(destination);
    if (fs.existsSync(destination) && !fs.statSync(destination).isFile()) throw new Error(`A packaged file collides with a folder: ${entry.path}`);
    for (let parent = path.dirname(destination); parent !== target; parent = path.dirname(parent)) {
      if (fs.existsSync(parent) && !fs.statSync(parent).isDirectory()) throw new Error(`A packaged folder collides with a file: ${parent}`);
    }
  }
  fs.mkdirSync(target, { recursive: true });
  const staging = fs.mkdtempSync(path.join(target, '.kinship-update-'));
  const changed = [];
  try {
    for (const entry of manifest.files) {
      const staged = path.join(staging, 'new', entry.path);
      fs.mkdirSync(path.dirname(staged), { recursive: true });
      fs.copyFileSync(path.join(payload, entry.path), staged, fs.constants.COPYFILE_EXCL);
      fs.chmodSync(staged, entry.mode);
    }
    for (const entry of manifest.files) {
      const destination = path.join(target, entry.path);
      safeDestination(destination);
      const previous = path.join(staging, 'old', entry.path);
      const existed = fs.existsSync(destination);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      if (existed) {
        fs.mkdirSync(path.dirname(previous), { recursive: true });
        fs.renameSync(destination, previous);
      }
      changed.push({ destination, previous, existed });
      fs.renameSync(path.join(staging, 'new', entry.path), destination);
    }
  } catch (error) {
    const failures = [error];
    for (const entry of changed.reverse()) {
      try {
        if (fs.existsSync(entry.destination)) fs.unlinkSync(entry.destination);
        if (entry.existed) fs.renameSync(entry.previous, entry.destination);
      } catch (rollbackError) { failures.push(rollbackError); }
    }
    if (failures.length > 1) throw new AggregateError(failures, `Update failed; rollback needs attention. Previous app files remain in ${staging}`);
    fs.rmSync(staging, { recursive: true });
    throw error;
  }
  fs.rmSync(staging, { recursive: true });
  console.log(`Installed Kinship Atlas ${manifest.version} in ${target}\nSelections, defaults, GEDCOMs and media were not replaced.`);
}

if (require.main === module) {
  try { install(path.join(__dirname, 'payload'), process.argv[2]); }
  catch (error) { console.error(`Installation failed: ${error.message}`); process.exitCode = 1; }
}
module.exports = { install };
