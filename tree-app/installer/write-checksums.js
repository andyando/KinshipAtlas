'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { readPackage } = require('./package-files');

function writeChecksums(version) {
  const dist = path.resolve(__dirname, '..', '..', 'dist');
  const names = [`KinshipAtlas-Setup-${version}.exe`, `KinshipAtlas-Setup-${version}-linux-x64.run`, `KinshipAtlas-${version}-linux-amd64.deb`];
  const files = names.flatMap((name) => [name, `${name}.bundle.json`]).filter((name) => fs.existsSync(path.join(dist, name)));
  if (!files.length) throw new Error('No current-version installer files found.');
  fs.writeFileSync(path.join(dist, 'SHA256SUMS'), files.sort().map((name) =>
    `${crypto.createHash('sha256').update(fs.readFileSync(path.join(dist, name))).digest('hex')}  ${name}\n`).join(''));
}
if (require.main === module) writeChecksums(readPackage().version);
module.exports = { writeChecksums };
