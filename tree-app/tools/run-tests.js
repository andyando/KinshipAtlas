// Runs every tests/*.test.js with node's test runner and prints one line per
// file: PASS/FAIL and the test counts. Exit code is non-zero when any file
// fails, so this is the single regression gate.
//
// Known-failing: tests/known-failures.json lists the test files that already
// fail on this codebase for reasons outside the change being made. They are
// reported as KNOWN and do not fail the run; anything else failing does.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const testsDir = path.join(__dirname, '..', 'tests');
const knownPath = path.join(testsDir, 'known-failures.json');
const known = fs.existsSync(knownPath) ? JSON.parse(fs.readFileSync(knownPath, 'utf8')) : {};
const files = fs.readdirSync(testsDir).filter((file) => file.endsWith('.test.js')).sort();
let failed = 0;

for (const file of files) {
  const result = spawnSync(process.execPath, ['--test', path.join(testsDir, file)], { encoding: 'utf8' });
  const output = `${result.stdout}${result.stderr}`;
  // node prints the summary either as TAP (`# pass 3`) or as the spec reporter
  // glyph lines (`ℹ pass 3`); accept both, otherwise the counts read '?'. No
  // match at all means the file crashed before it could report, which is '?'.
  const countOf = (kind) => new RegExp(`(?:#|\u2139|\u2714)\\s*${kind}\\s+(\\d+)`, 'm').exec(output)?.[1] ?? '?';
  const tests = countOf('tests');
  const pass = countOf('pass');
  const fail = countOf('fail');
  if (result.status === 0) {
    console.log(`PASS   ${file.padEnd(36)} tests=${tests} pass=${pass}`);
    continue;
  }
  if (known[file]) {
    console.log(`KNOWN  ${file.padEnd(36)} ${known[file]}`);
    continue;
  }
  failed += 1;
  console.log(`FAIL   ${file.padEnd(36)} tests=${tests} pass=${pass} fail=${fail}`);
  for (const line of output.split('\n').filter((entry) => entry.includes('not ok')).slice(0, 3)) {
    console.log(`       ${line.trim()}`);
  }
}

console.log('');
// A known file that starts passing is stale knowledge, not a pass: tell the
// developer to delete its entry rather than letting the exemption rot.
const stale = Object.keys(known).filter((file) => !files.includes(file));
if (stale.length) console.log(`Note: remove these entries from tests/known-failures.json, the files no longer exist: ${stale.join(', ')}`);
console.log(failed ? `${failed} test file(s) failed.` : `All ${files.length} test files passed (known failures excluded).`);
process.exit(failed ? 1 : 0);
