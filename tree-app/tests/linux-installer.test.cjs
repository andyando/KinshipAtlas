'use strict';

// Run in a disposable Linux environment: the optional Debian test installs into /usr.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { test } = require('node:test');

const installer = process.env.KINSHIP_LINUX_RUN;
const deb = process.env.KINSHIP_LINUX_DEB;

function command(file, args) {
  const result = spawnSync(file, args, { encoding: 'utf8', timeout: 120000 });
  assert.equal(result.status, 0, `${file}: ${result.error || ''}\n${result.stdout}\n${result.stderr}`);
}

async function checkLauncher(file, args, env) {
  const child = spawn(file, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  const exited = once(child, 'exit');
  try {
    const url = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(`Helper readiness timed out: ${output}`)), 15000);
      const failed = (error) => { clearTimeout(timeout); reject(error); };
      child.once('error', failed);
      child.once('exit', (code) => failed(new Error(`Launcher exited with ${code}: ${output}`)));
      child.stderr.on('data', (data) => { output += data; });
      child.stdout.on('data', (data) => {
        output += data;
        const url = output.match(/Open (http:\/\/127\.0\.0\.1:\d+\/)/)?.[1];
        if (url) { clearTimeout(timeout); resolve(url); }
      });
    });
    for (const resource of ['', 'api/media-info', 'primary-data.js', 'public-records.js', 'data/historical-gazetteer.js']) {
      const response = await fetch(url + resource);
      assert.equal(response.status, 200, resource);
      await response.arrayBuffer();
    }
    assert.equal((await fetch(url + 'api/exit', { method: 'POST' })).status, 200);
    const exit = await Promise.race([exited, new Promise((_, reject) => {
      const timer = setTimeout(() => reject(new Error('Launcher did not exit after Settings Exit API')), 5000);
      timer.unref();
    })]);
    assert.equal(exit[0], 0);
  } finally {
    if (child.exitCode === null && child.signalCode === null) { child.kill('SIGTERM'); await exited; }
  }
}

test('Linux installers preserve private fixtures, launch bundled Node and upgrade the chosen folder', {
  skip: process.platform !== 'linux' || !installer, timeout: 180000
}, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kinship-native-installer-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const app = path.join(root, 'Existing app [test] space');
  command('sh', [installer, '--target', app]);
  assert.ok(fs.existsSync(path.join(app, 'runtime/node/LICENSE')));
  assert.ok(!fs.existsSync(path.join(app, 'Kinship Atlas.exe')));
  const env = { ...process.env, HOME: path.join(root, 'home'), XDG_CONFIG_HOME: path.join(root, 'home', '.config') };
  await checkLauncher('sh', [path.join(app, 'Start Kinship Atlas.sh'), '--no-browser'], env);
  const fixtures = {
    'kinship-selections.json': '{\n  "synthetic-selection": ["keep spacing", 42]\n}\n',
    'kinship-defaults.json': '{"synthetic-default":true}\n',
    'primary-data.js': 'window.KINSHIP_PRIMARY = null;',
    'Primary GEDCOM/Example.ged': '0 HEAD\n0 @I1@ INDI\n1 NAME Example /Person/\n0 TRLR\n',
    'Primary Media Library/Example_media/photo.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>'
  };
  for (const [name, content] of Object.entries(fixtures)) {
    fs.mkdirSync(path.dirname(path.join(app, name)), { recursive: true });
    fs.writeFileSync(path.join(app, name), content);
  }
  const preserved = () => {
    for (const [name, content] of Object.entries(fixtures)) assert.equal(fs.readFileSync(path.join(app, name), 'utf8'), content, name);
  };
  fs.writeFileSync(path.join(app, 'version.js'), "version: '1.28.0'");
  command('sh', [installer, '--target', app]);
  preserved();
  command('sh', [installer, '--target', app]);
  preserved();
  fs.writeFileSync(path.join(app, 'version.js'), "version: '99.0.0'");
  const before = fs.readFileSync(path.join(app, 'index.html'));
  const rejected = spawnSync('sh', [installer, '--target', app], { encoding: 'utf8', timeout: 120000 });
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /unallocated or newer/);
  assert.deepEqual(fs.readFileSync(path.join(app, 'index.html')), before);
  preserved();
  if (deb) {
    const rootUser = process.getuid() === 0;
    command(rootUser ? 'dpkg' : 'sudo', [...(rootUser ? [] : ['-n', 'dpkg']), '-i', deb]);
    fs.writeFileSync(path.join(app, 'version.js'), "version: '1.28.0'");
    fs.unlinkSync(path.join(app, '.kinship-package-id'));
    await checkLauncher('/usr/bin/kinship-atlas', ['--install-dir', app, '--no-browser'], env);
    preserved();
    assert.equal(fs.readFileSync(path.join(env.XDG_CONFIG_HOME, 'kinship-atlas', 'install-dir'), 'utf8'), app + '\n');
    await checkLauncher('/usr/bin/kinship-atlas', ['--no-browser'], env);
    preserved();
  }
});
