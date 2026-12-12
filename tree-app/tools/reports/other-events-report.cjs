'use strict';
// Report: count life events of type "Other" in a GEDCOM file and group by event name.
// Usage: node tools\reports\other-events-report.cjs <gedcomPath> [--json]
const fs = require('node:fs');
const path = require('node:path');

const vm = require('node:vm');

function loadLifeEventTools() {
  const root = path.join(__dirname, '..', '..', 'src', 'modules');
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const constants = read('01-state.js');
  const editor = read('11-editors.js');
  const rendering = read('10-rendering.js');
  const importer = read('13-import.js');
  const slice = (start, end) => {
    const from = editor.indexOf(start);
    const to = editor.indexOf(end, from);
    if (from < 0 || to < 0) throw new Error(`Life event source marker missing: ${start}`);
    return editor.slice(from, to);
  };
  const context = vm.createContext({});
  vm.runInContext(constants.slice(0, constants.indexOf('  const countryFlagAliases'))
    + read('03-gedcom-primitives.js') + read('05-gedcom-parse.js')
    + rendering.slice(rendering.indexOf('  function parseGedcomCoordinate('), rendering.indexOf('  let mapInstance'))
    + importer.slice(importer.indexOf('  function gedcomPointer('), importer.indexOf('  // Level-1 block splitter'))
    + slice('  const lifeEventTypes = [', '  const lifeEventFields')
    + slice('  function eventMediaLines(', '  // Each "2 SOUR" citation')
    + slice('  async function saveMarriage(', '  function lifeEventBlockEnd(')
    + slice('  function lifeEventBlockEnd(', '  async function saveLifeEvent(')
    + slice('  async function saveLifeEvent(', '  // ---------- Research journal editors')
    + slice('  function convertLifeEventBlock(', '  function applyLifeEventConfig(')
    + slice('  function lifeEventInputError(', '  async function uploadLifeEventMedia('), context);
  return context;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const file = args.find((arg) => !arg.startsWith('--'));
  if (!file || args.filter((arg) => !arg.startsWith('--')).length !== 1 || args.some((arg) => arg.startsWith('--') && arg !== '--json')) {
    console.error('Usage: node tools\\reports\\other-events-report.cjs <gedcomPath> [--json]');
    process.exitCode = 2;
  } else {
    const api = loadLifeEventTools();
    const bytes = fs.readFileSync(file);
    const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf16le' : 'utf8';
    const text = bytes.toString(encoding);
    if (!Buffer.from(text, encoding).equals(bytes)) throw new Error('Unsupported or invalid GEDCOM encoding.');
    const records = api.parseGedcom(text).gedcomRecords;
    if (records[0]?.tag !== 'HEAD' || records.at(-1)?.tag !== 'TRLR') throw new Error('A complete GEDCOM with HEAD and TRLR is required.');
    const result = api.analyzeLifeEventTypes(records);
    if (args.includes('--json')) console.log(JSON.stringify({ file, ...result, groups: result.unknown }, null, 2));
    else console.log([
      `Total life events: ${result.totalEvents} (${result.individualEvents} individual; ${result.familyEvents} shared family events counted once)`,
      `Other events: ${result.otherEvents}`, `People affected: ${result.otherPeople}`,
      `Unknown event names: ${result.unknown.length}`, '',
      'Count | People | Event name | Suggested mapping',
      ...result.unknown.map((row) => `${row.count} | ${row.people} | ${row.name} | ${row.suggested}`)
    ].join('\n'));
  }
}

module.exports = { loadLifeEventTools };
