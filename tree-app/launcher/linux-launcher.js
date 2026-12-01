'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const appDir = path.resolve(__dirname, '..');
let mediaDir = '';
let browser = true;
for (let index = 2; index < process.argv.length; index++) {
  const arg = process.argv[index];
  if (arg === '--no-browser') browser = false;
  else if (arg === '--media-dir' && process.argv[index + 1]) mediaDir = path.resolve(process.argv[++index]);
  else { console.error('Usage: "Start Kinship Atlas.sh" [--media-dir "/your/media/folder"] [--no-browser]'); process.exit(1); }
}
if (!mediaDir) {
  mediaDir = path.join(appDir, 'Primary Media Library');
  if (fs.existsSync(mediaDir)) {
    const folders = fs.readdirSync(mediaDir, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'));
    if (folders.length === 1) mediaDir = path.join(mediaDir, folders[0].name);
  }
}
const helper = spawn(process.execPath, [path.join(appDir, 'server.js'), mediaDir, '0'], {
  cwd: appDir, stdio: ['inherit', 'pipe', 'inherit']
});
let output = '';
let ready = false;
helper.stdout.on('data', (data) => {
  process.stdout.write(data);
  output = (output + data).slice(-4096);
  const port = output.match(/helper running at http:\/\/localhost:(\d+)\//)?.[1];
  if (ready || !port) return;
  ready = true;
  const url = `http://127.0.0.1:${port}/`;
  console.log(`Open ${url}\nUse Open GEDCOM in the app to choose your tree. Exit through Settings > Exit Kinship Atlas.`);
  if (browser) {
    const opener = spawn('xdg-open', [url], { stdio: 'ignore' });
    opener.on('error', (error) => console.error(`Browser could not be opened: ${error.message}. Open ${url} manually.`));
    opener.on('exit', (code) => { if (code) console.error(`Browser opener exited with ${code}. Open ${url} manually.`); });
  }
});
helper.on('error', (error) => { console.error(`Helper could not start: ${error.message}`); process.exitCode = 1; });
helper.on('exit', (code, signal) => {
  if (!ready && code !== 0) console.error('The local helper did not become ready.');
  process.exitCode = code ?? (signal ? 1 : 0);
});
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => helper.kill(signal));
