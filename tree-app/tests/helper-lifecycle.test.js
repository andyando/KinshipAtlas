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
    System.Runtime.CompilerServices.RuntimeHelpers.RunClassConstructor(typeof(KinshipAtlasLauncher).TypeHandle);
    if (ServicePointManager.ServerCertificateValidationCallback != null)
      throw new Exception("The launcher must not override HTTPS certificate validation.");
    var listener = new HttpListener();
    listener.Prefixes.Add("http://127.0.0.1:" + args[0] + "/");
    listener.Start();
    Console.WriteLine("READY");
    for (int i = 0; i < 6; i++)
      typeof(KinshipAtlasLauncher).GetMethod("Handle", BindingFlags.Static | BindingFlags.NonPublic)
        .Invoke(null, new object[] { listener.GetContext(), args[1], args[1] });
    listener.Close();
  }
}`);
    const compiler = path.join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
    const built = spawnSync(compiler, ['/nologo', '/target:exe', '/main:MediaListHost', `/out:${executable}`,
      '/reference:System.Windows.Forms.dll', path.join(appDir, 'launcher', 'KinshipAtlas.cs'), harness], { encoding: 'utf8' });
    assert.equal(built.status, 0, `${built.stdout}\n${built.stderr}`);
    hosts.push(['launcher', (port) => [executable, [String(port), media + path.sep + '.' + path.sep]]]);
  }
  for (const [name, command] of hosts) {
    await t.test(name, async () => {
      const reservation = net.createServer();
      await new Promise((resolve) => reservation.listen(0, '127.0.0.1', resolve));
      const port = reservation.address().port;
      await new Promise((resolve) => reservation.close(resolve));
      const [executable, args] = command(port);
      const child = spawn(executable, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, KINSHIP_DPLA_API_KEY: '', KINSHIP_EUROPEANA_API_KEY: '  ' }
      });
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
        if (name === 'launcher') {
          for (const [provider, variable] of [['dpla', 'KINSHIP_DPLA_API_KEY'], ['europeana', 'KINSHIP_EUROPEANA_API_KEY']]) {
            const response = await fetch(`${base}/api/public-records/${provider}?q=Example`);
            assert.equal(response.status, 503, 'missing credentials must fail locally before contacting a provider');
            assert.match((await response.json()).error, new RegExp(variable));
          }
        }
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

test('Windows duplicate removal and both organisers preserve real files and their exact links', { skip: process.platform !== 'win32' }, async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'kinship-media-repair-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const harness = path.join(temp, 'MediaRepairHost.cs');
  const executable = path.join(temp, 'MediaRepairHost.exe');
  fs.writeFileSync(harness, `
using System;
using System.IO;
using System.Reflection;
class MediaRepairHost {
  static void Main(string[] args) {
    var type = typeof(KinshipAtlasLauncher);
    string json = Console.In.ReadToEnd();
    string tree = File.ReadAllText(args[2]);
    using (var locked = args[0] == "organise-locked"
      ? new FileStream(Path.Combine(args[1], "locked.jpg"), FileMode.Open, FileAccess.Read, FileShare.None) : null) {
      object result = args[0] == "duplicates"
        ? type.GetMethod("DuplicatesApplyReply", BindingFlags.Static | BindingFlags.NonPublic)
            .Invoke(null, new object[] { args[1], tree, json })
        : type.GetMethod("MediaOrganiseReply", BindingFlags.Static | BindingFlags.NonPublic)
            .Invoke(null, new object[] { Path.GetDirectoryName(args[1]), args[1], json, null, json });
      Console.WriteLine(result);
    }
  }
}`);
  const compiler = path.join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  const built = spawnSync(compiler, ['/nologo', '/target:exe', '/main:MediaRepairHost', `/out:${executable}`,
    '/reference:System.Windows.Forms.dll', path.join(appDir, 'launcher', 'KinshipAtlas.cs'), harness], { encoding: 'utf8' });
  assert.equal(built.status, 0, `${built.stdout}\n${built.stderr}`);
  const write = (root, relative, content) => {
    const target = path.join(root, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  };
  const invoke = (mode, media, treePath, request) => {
    const result = spawnSync(executable, [mode, media, treePath], { input: JSON.stringify(request), encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const reply = JSON.parse(result.stdout);
    assert.equal(reply.error, undefined, result.stdout);
    return reply;
  };
  await t.test('deletes seven chosen duplicates from bracketed person folders and reports failures', () => {
    const media = path.join(temp, 'duplicate-media');
    const treePath = path.join(temp, 'duplicates.ged');
    fs.writeFileSync(treePath, '0 HEAD\n0 TRLR\n');
    for (let index = 1; index <= 7; index += 1) {
      const folder = `Example _Person_ (1850-1920) [I${index}]`;
      const keep = `${folder}/keep.jpg`;
      const copy = `${folder}/copy's scan.jpg`;
      fs.writeFileSync(treePath, `0 HEAD\n0 @I${index}@ INDI\n1 OBJE\n2 FILE C:\\old\\media\\${copy.replace(/\//g, '\\')}\n0 @I99@ INDI\n1 OBJE\n2 FILE Other [I99]/copy's scan.jpg\n0 TRLR\n`);
      write(media, keep, 'same-bytes');
      write(media, copy, 'same-bytes');
      const reply = invoke('duplicates', media, treePath, { keep, files: [copy], mode: 'delete' });
      assert.deepEqual(reply.removed.map((item) => item.file), [copy]);
      assert.deepEqual(reply.failed, []);
      assert.equal(fs.existsSync(path.join(media, keep)), true);
      assert.equal(fs.existsSync(path.join(media, copy)), false);
      assert.ok(!reply.gedcomText.includes(`${folder}\\copy's scan.jpg`));
      assert.ok(reply.gedcomText.includes("Other [I99]/copy's scan.jpg"), 'another person keeps their same-named attachment');
    }
    const keep = 'Example _Person_ (1850-1920) [I1]/keep.jpg';
    const reply = invoke('duplicates', media, treePath, { keep, files: [keep, 'absent.jpg'] });
    assert.equal(reply.removed.length, 0);
    assert.equal(reply.failed.length, 2);
    assert.equal(fs.existsSync(path.join(media, keep)), true);
  });
  await t.test('a locked file is reported while successful moves keep their updated GEDCOM links', () => {
    const media = path.join(temp, 'partial', 'media');
    const treePath = path.join(temp, 'partial', 'tree.ged');
    write(media, 'locked.jpg', 'locked-image');
    write(media, 'ok.jpg', 'movable-image');
    const tree = '0 HEAD\n0 @I1@ INDI\n1 NAME Alex /Example/\n1 OBJE\n2 FILE locked.jpg\n1 OBJE\n2 FILE ok.jpg\n0 TRLR\n';
    fs.writeFileSync(treePath, tree);
    const reply = invoke('organise-locked', media, treePath, {
      apply: true, gedcomText: tree, people: [{ id: 'I1', name: 'Alex Example', birthYear: '1850', deathYear: '1920' }]
    });
    assert.equal(reply.summary.moved, 1);
    assert.equal(reply.summary.failed, 1);
    assert.ok(reply.gedcomText.includes('2 FILE locked.jpg\n'));
    assert.ok(reply.gedcomText.includes('2 FILE Alex Example (1850-1920) [I1]/ok.jpg\n'));
    assert.equal(fs.readFileSync(path.join(media, 'locked.jpg'), 'utf8'), 'locked-image');
  });
  for (const host of ['launcher', 'node']) {
    await t.test(`${host}: an emptied linked folder remains the destination, not the alternate spelling`, () => {
      const media = path.join(temp, `${host}-empty`, 'media');
      const treePath = path.join(temp, `${host}-empty`, 'tree.ged');
      const preferred = 'Alex _Example_ (1850-1920) [I1]';
      const alternate = 'Alex -Example- (1850-1920) [I1]';
      fs.mkdirSync(path.join(media, preferred), { recursive: true });
      write(media, `${alternate}/photo.jpg`, 'original-image');
      const tree = `0 HEAD\n0 @I1@ INDI\n1 NAME Alex /Example/\n1 OBJE\n2 FILE ${preferred}/photo.jpg\n0 TRLR\n`;
      fs.writeFileSync(treePath, tree);
      const request = {
        apply: true, gedcomText: tree,
        people: [{ id: 'I1', name: 'Alex /Example/', birthYear: '1850', deathYear: '1920' }],
        records: [{ xref: 'I1', tag: 'INDI', lines: tree.split('\n').slice(1, -2) }]
      };
      let reply;
      if (host === 'launcher') reply = invoke('organise', media, treePath, request);
      else {
        const tools = require('../helpers/media-organise-fs.js');
        const planned = tools.planFor(media, request);
        reply = tools.applyPlan(media, planned.state, planned.plan);
      }
      assert.equal(reply.moves.length, 1);
      assert.equal(reply.moves[0].toPath, `${preferred}/photo.jpg`);
      assert.equal(reply.moves[0].ok, true);
      assert.deepEqual(reply.renames, [{ from: `${alternate}/photo.jpg`, to: `${preferred}/photo.jpg` }]);
      assert.equal(fs.readFileSync(path.join(media, preferred, 'photo.jpg'), 'utf8'), 'original-image');
      assert.ok(reply.gedcomText.includes(`2 FILE ${preferred}/photo.jpg\n`));
    });
    await t.test(`${host}: prefers linked folder spelling and preserves equal-size collisions and absolute links`, () => {
      const media = path.join(temp, host, 'media');
      const treePath = path.join(temp, host, 'tree.ged');
      const preferred = 'Alex _Example_ (1850-1920) [I1]';
      const alternate = 'Alex -Example- (1850-1920) [I1]';
      write(media, `${preferred}/photo.jpg`, 'first-bytes');
      write(media, `${preferred}/other.jpg`, 'other-image');
      write(media, `${alternate}/photo.jpg`, 'other-bytes');
      const tree = `0 HEAD\r\n0 @I1@ INDI\r\n1 NAME Alex /Example/\r\n1 OBJE\r\n2 FILE C:\\old\\media\\${preferred}\\photo.jpg\r\n1 OBJE\r\n2 FILE ${preferred}/other.jpg\r\n1 OBJE\r\n2 FILE C:\\old\\media\\${alternate}\\photo.jpg\r\n0 TRLR\r\n`;
      fs.writeFileSync(treePath, tree);
      const request = { apply: true, gedcomText: tree, people: [{ id: 'I1', name: 'Alex /Example/', birthYear: '1850', deathYear: '1920' }], mediaFolderName: 'media' };
      let reply;
      if (host === 'launcher') reply = invoke('organise', media, treePath, request);
      else {
        const tools = require('../helpers/media-organise-fs.js');
        request.records = [{ xref: '', tag: 'HEAD', lines: ['0 HEAD'] }, { xref: 'I1', tag: 'INDI', lines: tree.split('\r\n').slice(1, -2) }];
        const planned = tools.planFor(media, request);
        reply = tools.applyPlan(media, planned.state, planned.plan);
      }
      assert.equal(reply.moves.length, 1);
      assert.equal(reply.moves[0].ok, true);
      assert.equal(reply.moves[0].toPath, `${preferred}/photo (2).jpg`);
      assert.equal(fs.readFileSync(path.join(media, preferred, 'photo.jpg'), 'utf8'), 'first-bytes');
      assert.equal(fs.readFileSync(path.join(media, preferred, 'photo (2).jpg'), 'utf8'), 'other-bytes');
      assert.equal(fs.existsSync(path.join(media, alternate, 'photo.jpg')), false);
      assert.ok(reply.gedcomText.includes(`${preferred}/photo (2).jpg`));
      assert.ok(!reply.gedcomText.includes(`${alternate}\\photo.jpg`));
      assert.equal(fs.existsSync(path.join(media, 'Alex -Example- (1850-1920) [I1]', 'other.jpg')), false);
    });
  }
});
