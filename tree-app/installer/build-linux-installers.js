'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');
const { readPackage } = require('./package-files');
const { writeChecksums } = require('./write-checksums');

const nodeVersion = '22.23.5';
const nodeSha256 = 'c54118104acc524633b5abe106bbf44a53126ec8b4e5fa105cb92b5d7de8a1a1';
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const text = (name) => fs.readFileSync(path.join(__dirname, name), 'utf8').replace(/\r\n/g, '\n');

// USTAR and ar keep this cross-build independent of dpkg, GNU tar and npm packages.
function tarGzip(files) {
  const entries = [];
  const directories = new Set();
  for (const file of files) {
    const parents = [];
    for (let parent = path.posix.dirname(file.name); parent !== '.'; parent = path.posix.dirname(parent)) parents.unshift(parent);
    for (const name of parents) if (!directories.has(name)) {
      entries.push({ name: `${name}/`, data: Buffer.alloc(0), mode: 0o755, directory: true });
      directories.add(name);
    }
    entries.push(file);
  }
  const blocks = [];
  for (const entry of entries) {
    if (Buffer.byteLength(entry.name) > 100) throw new Error(`USTAR path is too long: ${entry.name}`);
    const header = Buffer.alloc(512);
    const field = (value, offset, length) => header.write(String(value), offset, length, 'utf8');
    const octal = (value, offset, length) => field(value.toString(8).padStart(length - 1, '0') + '\0', offset, length);
    field(entry.name, 0, 100);
    octal(entry.mode || 0o644, 100, 8);
    octal(0, 108, 8); octal(0, 116, 8);
    octal(entry.data.length, 124, 12); octal(0, 136, 12);
    header.fill(32, 148, 156);
    field(entry.directory ? '5' : '0', 156, 1);
    field('ustar\0', 257, 6); field('00', 263, 2);
    field('root', 265, 32); field('root', 297, 32);
    const checksum = header.reduce((sum, byte) => sum + byte, 0);
    field(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
    blocks.push(header, entry.data, Buffer.alloc((512 - entry.data.length % 512) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return zlib.gzipSync(Buffer.concat(blocks), { level: 9 });
}

function ar(files) {
  const blocks = [Buffer.from('!<arch>\n')];
  for (const { name, data } of files) {
    const header = `${(name + '/').padEnd(16)}${'0'.padEnd(12)}${'0'.padEnd(6)}${'0'.padEnd(6)}${'100644'.padEnd(8)}${String(data.length).padEnd(10)}\x60\n`;
    if (Buffer.byteLength(header) !== 60) throw new Error('Invalid Debian archive header.');
    blocks.push(Buffer.from(header), data);
    if (data.length % 2) blocks.push(Buffer.from('\n'));
  }
  return Buffer.concat(blocks);
}

async function build() {
  const pkg = readPackage('linux');
  const dist = path.join(pkg.root, 'dist');
  const nodeName = `node-v${nodeVersion}-linux-x64`;
  const cache = path.join(dist, 'cache', nodeName);
  fs.mkdirSync(cache, { recursive: true });
  const archive = path.join(cache, `${nodeName}.tar.gz`);
  if (!fs.existsSync(archive)) {
    const response = await fetch(`https://nodejs.org/dist/v${nodeVersion}/${nodeName}.tar.gz`);
    if (!response.ok) throw new Error(`Node.js download failed: HTTP ${response.status}`);
    fs.writeFileSync(archive, Buffer.from(await response.arrayBuffer()), { flag: 'wx' });
  }
  if (sha256(fs.readFileSync(archive)) !== nodeSha256) throw new Error(`Node.js checksum mismatch; remove the corrupt cached archive: ${archive}`);
  const extracted = fs.mkdtempSync(path.join(cache, 'extract-'));
  let nodeBinary, nodeLicense;
  try {
    execFileSync('tar', ['-xzf', archive, '-C', extracted, `${nodeName}/bin/node`, `${nodeName}/LICENSE`], { stdio: 'inherit' });
    nodeBinary = fs.readFileSync(path.join(extracted, nodeName, 'bin', 'node'));
    nodeLicense = fs.readFileSync(path.join(extracted, nodeName, 'LICENSE'));
  } finally { fs.rmSync(extracted, { recursive: true }); }
  const files = pkg.files.map((name) => ({
    name: name.startsWith('tree-app/') ? name.slice(9) : name,
    data: fs.readFileSync(path.join(pkg.root, name)),
    mode: name.endsWith('.sh') ? 0o755 : 0o644
  }));
  for (const file of files) if (file.name.endsWith('.sh')) file.data = Buffer.from(file.data.toString('utf8').replace(/\r\n/g, '\n'));
  files.push({ name: 'runtime/node/bin/node', data: nodeBinary, mode: 0o755 },
    { name: 'runtime/node/LICENSE', data: nodeLicense, mode: 0o644 });
  const buildId = sha256(Buffer.from(files.map(({ name, data }) => `${name}:${sha256(data)}`).join('\n')));
  files.push({ name: '.kinship-package-id', data: Buffer.from(buildId + '\n'), mode: 0o644 });
  const manifest = {
    version: pkg.version, allowedVersions: pkg.allowedVersions, nodeVersion,
    files: files.map(({ name, data, mode }) => ({ path: name, sha256: sha256(data), mode }))
  };
  const payload = tarGzip([
    { name: 'install-linux.js', data: Buffer.from(text('install-linux.js')) },
    { name: 'payload/manifest.json', data: Buffer.from(JSON.stringify(manifest)) },
    ...files.map((file) => ({ ...file, name: `payload/${file.name}` }))
  ]);
  let setup = text('linux-setup.sh');
  setup = setup.replace('@PAYLOAD_LINE@', String(setup.split('\n').length)).replace('@PAYLOAD_SHA256@', sha256(payload));
  const run = Buffer.concat([Buffer.from(setup), payload]);
  const runName = `KinshipAtlas-Setup-${pkg.version}-linux-x64.run`;
  fs.writeFileSync(path.join(dist, runName), run, { mode: 0o755 });
  const launcher = text('debian-launcher.sh').replaceAll('@BUILD_ID@', buildId);
  const desktop = '[Desktop Entry]\nType=Application\nName=Kinship Atlas\nExec=kinship-atlas\nIcon=kinship-atlas\nTerminal=true\nCategories=Education;\n';
  const debData = [
    { name: 'usr/lib/kinship-atlas/installer.run', data: run, mode: 0o755 },
    { name: 'usr/bin/kinship-atlas', data: Buffer.from(launcher), mode: 0o755 },
    { name: 'usr/share/applications/kinship-atlas.desktop', data: Buffer.from(desktop) },
    { name: 'usr/share/icons/hicolor/scalable/apps/kinship-atlas.svg', data: fs.readFileSync(path.join(pkg.root, 'tree-app', 'favicon.svg')) },
    { name: 'usr/share/doc/kinship-atlas/copyright', data: fs.readFileSync(path.join(pkg.root, 'LICENSE')) },
    { name: 'usr/share/doc/kinship-atlas/README', data: Buffer.from('Run kinship-atlas to choose your writable app folder, or:\nkinship-atlas --install-dir "/existing/app/folder"\nThe system package never stores user selections or family data in /usr.\n') }
  ];
  const control = [
    'Package: kinship-atlas', `Version: ${pkg.version}`, 'Architecture: amd64',
    'Maintainer: Kinship Atlas contributors', 'Section: education', 'Priority: optional',
    'Depends: libc6 (>= 2.28), libstdc++6, libgcc-s1', 'Recommends: xdg-utils',
    `Installed-Size: ${Math.ceil(debData.reduce((sum, file) => sum + file.data.length, 0) / 1024)}`,
    'Description: Private local genealogy application',
    ' Installs a launcher and bundled Node.js portable installer.',
    ' Choose an existing writable app folder; selections and family files are kept.', ''
  ].join('\n');
  const debName = `KinshipAtlas-${pkg.version}-linux-amd64.deb`;
  fs.writeFileSync(path.join(dist, debName), ar([
    { name: 'debian-binary', data: Buffer.from('2.0\n') },
    { name: 'control.tar.gz', data: tarGzip([{ name: 'control', data: Buffer.from(control) }]) },
    { name: 'data.tar.gz', data: tarGzip(debData) }
  ]));
  writeChecksums(pkg.version);
  console.log(`Built ${runName} and ${debName}; bundled Node.js ${nodeVersion}, verified against the official SHA-256.`);
}

if (require.main === module) build().catch((error) => { console.error(error); process.exitCode = 1; });
module.exports = { tarGzip, ar };
