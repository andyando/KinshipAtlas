// Updates src/modules.json line ranges and total from the module files on disk.
//
// The manifest's module order is never changed here. Order decides how app.js is
// assembled, so an unregistered module is a build error (see module-manifest.js),
// not something to append: the app IIFE is opened in 00-header.js and closed in
// 18-historical-gazetteer.js, and a module placed after the closing brace runs
// outside the IIFE and cannot see the app's state.
// Usage: node tree-app/tools/sync-modules-json.js
'use strict';
const fs = require('fs');
const path = require('path');
const { validateManifest, fail } = require('./module-manifest');

const appDir = path.resolve(__dirname, '..');
const manifestPath = path.join(appDir, 'src', 'modules.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const eol = manifest.eol === 'crlf' ? '\r\n' : '\n';

const errors = validateManifest(appDir, manifest);
if (errors.length) fail(errors, 'modules.json was not updated.');

let total = 0;
for (const module of manifest.modules) {
  const file = path.join(appDir, 'src', 'modules', module.file);
  const body = fs.readFileSync(file, 'utf8');
  const lines = body.split('\n').length - (body.endsWith('\n') ? 1 : 0);
  module.from = total + 1;
  module.to = total + lines;
  module.lines = lines;
  total += lines;
}
manifest.totalLines = total;
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}${eol === '\r\n' ? '\r\n' : '\n'}`, 'utf8');
console.log(`Updated modules.json: ${total} lines from ${manifest.modules.length} modules.`);
