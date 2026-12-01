'use strict';
// Build hardening: src/modules.json is the single ordering authority for app.js.
// These tests prove the build refuses to produce a broken app.js rather than
// guessing where a new module belongs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const appDir = path.join(__dirname, '..');
const modulesDir = path.join(appDir, 'src', 'modules');
const build = path.join(appDir, 'tools', 'build-app.js');
const sync = path.join(appDir, 'tools', 'sync-modules-json.js');

function run(script) {
  const result = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

// Runs a mutation against a disposable copy of the tools and modules, so a test
// can break the manifest without touching the real tree. Returns the build result.
function withTempApp(mutate) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'kinship-build-'));
  fs.cpSync(path.join(appDir, 'tools'), path.join(temp, 'tools'), { recursive: true });
  fs.cpSync(modulesDir, path.join(temp, 'src', 'modules'), { recursive: true });
  fs.copyFileSync(path.join(appDir, 'src', 'modules.json'), path.join(temp, 'src', 'modules.json'));
  fs.copyFileSync(path.join(appDir, 'app.js'), path.join(temp, 'app.js'));
  try {
    mutate(temp);
    return run(path.join(temp, 'tools', 'build-app.js'));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

const readManifest = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'src', 'modules.json'), 'utf8'));
const writeManifest = (dir, manifest) => fs.writeFileSync(path.join(dir, 'src', 'modules.json'), JSON.stringify(manifest, null, 2), 'utf8');

test('the real manifest builds and reassembles byte-identically', () => {
  const result = spawnSync(process.execPath, [build, '--check'], { encoding: 'utf8' });
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
});

test('the manifest declares the gazetteer as the last module and header as the first', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(appDir, 'src', 'modules.json'), 'utf8'));
  assert.equal(manifest.modules[0].file, '00-header.js');
  assert.equal(manifest.modules[manifest.modules.length - 1].file, '18-historical-gazetteer.js');
  const rules = new Map((manifest.orderRules || []).map((rule) => [rule.file, rule]));
  assert.equal(rules.get('18-historical-gazetteer.js').position, 'last');
  assert.equal(rules.get('00-header.js').position, 'first');
  assert.deepEqual(rules.get('23-research-core.js').before, ['24-research-centre.js']);
});

test('an unregistered module aborts the build and names the file', () => {
  const result = withTempApp((temp) => {
    fs.writeFileSync(path.join(temp, 'src', 'modules', '93-research-links.js'), '  const orphanModule = true;\n');
  });
  assert.equal(result.status, 1, 'the build must fail');
  assert.match(result.output, /Module discovered but not registered:/);
  assert.match(result.output, /src\/modules\/93-research-links\.js/);
  assert.match(result.output, /Add this module to src\/modules\.json and define its correct load order\./);
  assert.match(result.output, /Build aborted\./);
});

test('an unregistered module is never appended, and modules.json is left untouched', () => {
  const result = withTempApp((temp) => {
    fs.writeFileSync(path.join(temp, 'src', 'modules', '93-research-links.js'), '  const orphanModule = true;\n');
    const before = fs.readFileSync(path.join(temp, 'src', 'modules.json'), 'utf8');
    const syncResult = spawnSync(process.execPath, [path.join(temp, 'tools', 'sync-modules-json.js')], { encoding: 'utf8' });
    assert.equal(syncResult.status, 1, 'sync must also refuse');
    assert.equal(fs.readFileSync(path.join(temp, 'src', 'modules.json'), 'utf8'), before, 'the manifest must not change');
  });
  assert.equal(result.status, 1);
});

test('a module placed after the IIFE closer aborts the build', () => {
  const result = withTempApp((temp) => {
    const manifest = readManifest(temp);
    // Move 24-research-centre.js to the very end, after the module that closes the IIFE.
    const index = manifest.modules.findIndex((module) => module.file === '24-research-centre.js');
    const [moved] = manifest.modules.splice(index, 1);
    manifest.modules.push(moved);
    writeManifest(temp, manifest);
  });
  assert.equal(result.status, 1);
  assert.match(result.output, /closes the app IIFE, so nothing may load after it/);
  assert.match(result.output, /24-research-centre\.js/);
});

test('a violated ordering rule aborts the build', () => {
  const result = withTempApp((temp) => {
    const manifest = readManifest(temp);
    const gazetteer = manifest.modules.splice(manifest.modules.findIndex((module) => module.file === '18-historical-gazetteer.js'), 1)[0];
    manifest.modules.splice(2, 0, gazetteer);
    writeManifest(temp, manifest);
  });
  assert.equal(result.status, 1);
  assert.match(result.output, /18-historical-gazetteer\.js/);
  assert.match(result.output, /last/);
});

test('a manifest that no longer parses aborts the build before writing', () => {
  const result = withTempApp((temp) => {
    fs.writeFileSync(path.join(temp, 'src', 'modules', '24-research-centre.js'), '  function researchScoreRing() { return 1;\n');
  });
  assert.equal(result.status, 1);
  assert.match(result.output, /does not parse/);
});

test('a listed module that is missing from disk aborts the build', () => {
  const result = withTempApp((temp) => {
    fs.rmSync(path.join(temp, 'src', 'modules', '16-duplicate-media.js'));
  });
  assert.equal(result.status, 1);
  assert.match(result.output, /16-duplicate-media\.js/);
  assert.match(result.output, /does not exist/);
});

test('sync-modules-json only updates line ranges and never reorders', () => {
  const result = spawnSync(process.execPath, [sync], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const manifest = JSON.parse(fs.readFileSync(path.join(appDir, 'src', 'modules.json'), 'utf8'));
  assert.equal(manifest.modules[manifest.modules.length - 1].file, '18-historical-gazetteer.js');
});
