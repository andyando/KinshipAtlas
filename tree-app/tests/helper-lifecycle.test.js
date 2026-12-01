'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const os = require('node:os');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');

const appDir = path.join(__dirname, '..');

test('local helpers stay available for explicitly opened browser sessions', () => {
  const nodeHelper = fs.readFileSync(path.join(appDir, 'server.js'), 'utf8');
  const launcher = fs.readFileSync(path.join(appDir, 'launcher', 'KinshipAtlas.cs'), 'utf8');

  assert.doesNotMatch(nodeHelper, /idleShutdown|No browser activity/);
  assert.doesNotMatch(launcher, /lastRequest|stops? pinging|TimeSpan\.FromMinutes\(2\)/);
  assert.match(nodeHelper, /url\.pathname === '\/api\/exit'/);
  assert.match(launcher, /path == "\/api\/exit"/);
});

test('exit can proceed explicitly when preference flushing is unavailable', () => {
  const app = fs.readFileSync(path.join(appDir, 'app.js'), 'utf8');

  assert.match(app, /could not be saved to the local selections file\. Exit anyway\?/);
  assert.doesNotMatch(app, /clearInterval\(mediaHeartbeat\)/);
});

test('local helpers list every folder file without collapsing duplicate names or omitting archives', { timeout: 30000 }, async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'kinship-media-list-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const media = path.join(temp, 'media');
  for (const relative of ['photo.png', 'Person/photo.png', 'Archive/old.png', 'notes.txt', 'ignore.exe']) {
    const target = path.join(media, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, 'made-up test file');
  }
  const hosts = [['node', (port) => [process.execPath, [path.join(appDir, 'server.js'), media, String(port)]]]];
  if (process.platform === 'win32') {
    const harness = path.join(temp, 'MediaListHost.cs');
    const executable = path.join(temp, 'MediaListHost.exe');
    fs.writeFileSync(harness, `
using System;
using System.Net;
using System.Reflection;
class MediaListHost {
  static void Main(string[] args) {
    var listener = new HttpListener();
    listener.Prefixes.Add("http://127.0.0.1:" + args[0] + "/");
    listener.Start();
    Console.WriteLine("READY");
    for (int i = 0; i < 4; i++)
      typeof(KinshipAtlasLauncher).GetMethod("Handle", BindingFlags.Static | BindingFlags.NonPublic)
        .Invoke(null, new object[] { listener.GetContext(), args[1], args[1] });
    listener.Close();
  }
}`);
    const compiler = path.join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
    const built = spawnSync(compiler, ['/nologo', '/target:exe', '/main:MediaListHost', `/out:${executable}`,
      '/reference:System.Windows.Forms.dll', path.join(appDir, 'launcher', 'KinshipAtlas.cs'), harness], { encoding: 'utf8' });
    assert.equal(built.status, 0, `${built.stdout}\n${built.stderr}`);
    hosts.push(['launcher', (port) => [executable, [String(port), media]]]);
  }
  for (const [name, command] of hosts) {
    await t.test(name, async () => {
      const reservation = net.createServer();
      await new Promise((resolve) => reservation.listen(0, '127.0.0.1', resolve));
      const port = reservation.address().port;
      await new Promise((resolve) => reservation.close(resolve));
      const [executable, args] = command(port);
      const child = spawn(executable, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      try {
        await new Promise((resolve, reject) => {
          let output = '';
          child.on('error', reject);
          child.on('exit', (code) => reject(new Error(`${name} exited with ${code}: ${output}`)));
          child.stderr.on('data', (data) => { output += data; });
          child.stdout.on('data', (data) => {
            output += data;
            if (/READY|helper running/.test(output)) resolve();
          });
        });
        const base = `http://127.0.0.1:${port}`;
        const listed = await fetch(`${base}/api/media-files`);
        assert.equal(listed.status, 200);
        const { files } = await listed.json();
        assert.deepEqual(files.map((item) => item.path).sort(), ['Archive/old.png', 'Person/photo.png', 'notes.txt', 'photo.png']);
        assert.equal(files.find((item) => item.path === 'photo.png').type, 'image/png');
        const image = await fetch(`${base}/media/Archive/old.png`);
        assert.equal(image.status, 200);
        assert.equal(await image.text(), 'made-up test file');
        const forbidden = await fetch(`${base}/api/media-files`, { headers: { Origin: 'https://example.invalid' } });
        assert.equal(forbidden.status, 403);
        const unavailable = `${media}-unavailable`;
        fs.renameSync(media, unavailable);
        try {
          const missing = await fetch(`${base}/api/media-files`);
          assert.equal(missing.status, 500, 'an unavailable folder is not reported as an empty successful scan');
        } finally {
          fs.renameSync(unavailable, media);
        }
      } finally {
        if (child.exitCode === null) {
          child.kill();
          await new Promise((resolve) => child.once('exit', resolve));
        }
      }
    });
  }
});
