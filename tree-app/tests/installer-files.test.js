'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { test } = require('node:test');
const { install } = require('../installer/install-linux');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kinship-installer-files-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const target = path.join(root, 'Existing app [test] space');
  const payload = path.join(root, 'payload');
  fs.mkdirSync(target); fs.mkdirSync(payload);
  fs.writeFileSync(path.join(target, 'index.html'), 'old app');
  fs.writeFileSync(path.join(target, 'version.js'), "version: '1.28.0'");
  const selections = Buffer.from('{\n  "synthetic-only": ["keep spacing", 42]\n}\n');
  fs.writeFileSync(path.join(target, 'kinship-selections.json'), selections);
  const files = Object.entries({ 'index.html': 'new app', 'version.js': "version: '1.28.1'" }).map(([name, data]) => {
    fs.writeFileSync(path.join(payload, name), data);
    return { path: name, sha256: crypto.createHash('sha256').update(data).digest('hex'), mode: 0o644 };
  });
  const manifest = { version: '1.28.1', allowedVersions: ['1.28.0', '1.28.1'], files };
  const writeManifest = () => fs.writeFileSync(path.join(payload, 'manifest.json'), JSON.stringify(manifest));
  writeManifest();
  return { root, target, payload, manifest, selections, writeManifest };
}

test('Linux upgrade and same-version reinstall preserve selections byte-for-byte', (t) => {
  const f = fixture(t);
  for (let count = 0; count < 2; count++) {
    install(f.payload, f.target);
    assert.equal(fs.readFileSync(path.join(f.target, 'index.html'), 'utf8'), 'new app');
    assert.deepEqual(fs.readFileSync(path.join(f.target, 'kinship-selections.json')), f.selections);
    assert.ok(!fs.readdirSync(f.target).some((name) => name.startsWith('.kinship-update-')));
  }
});

test('invalid packages and unknown installed versions fail before changing application files', (t) => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.payload, 'index.html'), 'corrupt package');
  assert.throws(() => install(f.payload, f.target), /integrity/);
  assert.equal(fs.readFileSync(path.join(f.target, 'index.html'), 'utf8'), 'old app');
  fs.writeFileSync(path.join(f.target, 'version.js'), "version: '99.0.0'");
  assert.throws(() => install(f.payload, f.target), /unallocated or newer/);
  assert.deepEqual(fs.readFileSync(path.join(f.target, 'kinship-selections.json')), f.selections);
});

test('private-file and traversal package entries are rejected without touching selections', (t) => {
  const f = fixture(t);
  for (const name of ['kinship-selections.json', 'primary-data.js', '../outside', '/absolute']) {
    f.manifest.files = [{ path: name, sha256: '', mode: 0o644 }];
    f.writeManifest();
    assert.throws(() => install(f.payload, f.target), /Invalid package entry/);
    assert.deepEqual(fs.readFileSync(path.join(f.target, 'kinship-selections.json')), f.selections);
  }
});

test('Linux installer rejects symbolic-link destinations before replacing anything', { skip: process.platform === 'win32' }, (t) => {
  const f = fixture(t);
  const outside = path.join(f.root, 'outside');
  fs.writeFileSync(outside, 'outside file');
  fs.unlinkSync(path.join(f.target, 'index.html'));
  fs.symlinkSync(outside, path.join(f.target, 'index.html'));
  assert.throws(() => install(f.payload, f.target), /Symbolic-link destination/);
  assert.equal(fs.readFileSync(outside, 'utf8'), 'outside file');
});

test('a failed replacement restores earlier application files and preserves selections', (t) => {
  const f = fixture(t);
  const rename = fs.renameSync;
  fs.renameSync = (source, destination) => {
    if (source.includes(`${path.sep}new${path.sep}`) && destination === path.join(f.target, 'version.js')) {
      throw new Error('Simulated replacement failure');
    }
    return rename(source, destination);
  };
  try {
    assert.throws(() => install(f.payload, f.target), /Simulated replacement failure/);
  } finally {
    fs.renameSync = rename;
  }
  assert.equal(fs.readFileSync(path.join(f.target, 'index.html'), 'utf8'), 'old app');
  assert.equal(fs.readFileSync(path.join(f.target, 'version.js'), 'utf8'), "version: '1.28.0'");
  assert.deepEqual(fs.readFileSync(path.join(f.target, 'kinship-selections.json')), f.selections);
  assert.ok(!fs.readdirSync(f.target).some((name) => name.startsWith('.kinship-update-')));
});
