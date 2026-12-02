'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const start = source.indexOf('  // Merging a matched person');
const end = source.indexOf('  // People only match when');
assert.ok(start > 0 && end > start, 'merge helpers not found in app.js');

const context = vm.createContext({
  eventNames: { BIRT: 'Birth', DEAT: 'Death', RESI: 'Residence', OCCU: 'Occupation' },
  eventTags: new Set(['BIRT', 'DEAT', 'RESI', 'OCCU'])
});
vm.runInContext(`${source.slice(start, end)}\nthis.api = { importMergeAdditions, buildMergedLines };`, context);
const plain = (value) => JSON.parse(JSON.stringify(value));
const importMergeAdditions = (...args) => plain(context.api.importMergeAdditions(...args));
const buildMergedLines = (...args) => plain(context.api.buildMergedLines(...args));

const records = (list) => new Map(list.map((record) => [record.xref, record]));

// Made-up test people only.
const existing = [
  '0 @I1@ INDI',
  '1 NAME Test /Person/',
  '1 SEX M',
  '1 BIRT',
  '2 DATE 1 JAN 1900',
  '1 DEAT',
  '2 DATE 1950',
  '1 RESI',
  '2 DATE 1920',
  '2 PLAC Sampletown',
  '1 SOUR @S1@',
  '1 FAMS @F1@',
  ''
];
const incoming = [
  '0 @P9@ INDI',
  '1 NAME Test /Person/',
  '1 SEX M',
  '1 BIRT',
  '2 DATE 1 JAN 1900',
  '2 PLAC Exampleville',
  '1 DEAT',
  '2 DATE 1951',
  '1 RESI',
  '2 DATE 1920',
  '2 PLAC Sampletown',
  '1 OCCU Baker',
  '2 DATE 1925',
  '1 SOUR @S7@',
  '1 FAMS @F4@',
  '1 CHAN',
  '2 DATE 1 JAN 2020'
];
const existingRecords = records([{ xref: 'I1', tag: 'INDI', lines: existing }, { xref: 'S1', tag: 'SOUR', lines: ['0 @S1@ SOUR', '1 TITL Sample Register'] }]);
const incomingRecords = records([{ xref: 'P9', tag: 'INDI', lines: incoming }, { xref: 'S7', tag: 'SOUR', lines: ['0 @S7@ SOUR', '1 TITL Sample Register'] }]);

test('lists only missing details, skips links and identical facts, and reports differences', () => {
  const additions = importMergeAdditions(incoming, existing, incomingRecords, existingRecords);
  assert.deepEqual(additions.blocks.map((block) => block.label), ['Occupation · Baker · 1925']);
  assert.equal(additions.blocks[0].kind, 'event');
  assert.deepEqual(additions.fills.map((fill) => fill.lines), [['2 PLAC Exampleville']]);
  assert.equal(additions.fills[0].insertAt, 5);
  assert.equal(additions.conflicts.length, 1);
  assert.equal(additions.conflicts[0].existing, '1950');
  assert.equal(additions.conflicts[0].incoming, '1951');
});

test('builds merged lines with fills inside their block and new blocks before trailing blanks', () => {
  const additions = importMergeAdditions(incoming, existing, incomingRecords, existingRecords);
  const merged = buildMergedLines(existing, additions);
  assert.deepEqual(merged.slice(3, 6), ['1 BIRT', '2 DATE 1 JAN 1900', '2 PLAC Exampleville']);
  assert.deepEqual(merged.slice(-4), ['1 FAMS @F1@', '1 OCCU Baker', '2 DATE 1925', '']);
  assert.ok(merged.includes('2 DATE 1950'), 'existing death date is kept');
  assert.ok(!merged.includes('2 DATE 1951'), 'conflicting value is not added');
});

test('a merged record has nothing further to add', () => {
  const first = importMergeAdditions(incoming, existing, incomingRecords, existingRecords);
  const merged = buildMergedLines(existing, first);
  const again = importMergeAdditions(incoming, merged, incomingRecords, records([...existingRecords.values(), { xref: 'I1', tag: 'INDI', lines: merged }]));
  assert.equal(again.blocks.length + again.fills.length, 0);
});

test('a source with a different title is added as a new detail', () => {
  const other = records([{ xref: 'S7', tag: 'SOUR', lines: ['0 @S7@ SOUR', '1 TITL Another Register'] }]);
  const additions = importMergeAdditions(['0 @P9@ INDI', '1 SOUR @S7@'], existing, other, existingRecords);
  assert.deepEqual(additions.blocks.map((block) => [block.label, block.kind]), [['Source: Another Register', 'detail']]);
});

function importFixture(people, families = []) {
  return ['0 HEAD', ...people.flatMap(([id, name, date, ...extra]) => [
    `0 @${id}@ INDI`, `1 NAME ${name}`, ...(date ? ['1 BIRT', `2 DATE ${date}`] : []), ...extra
  ]), ...families, '0 TRLR'].join('\n');
}

function importer(tree) {
  const modules = path.join(__dirname, '..', 'src', 'modules');
  const read = (file) => fs.readFileSync(path.join(modules, file), 'utf8');
  const constants = read('01-state.js');
  const imports = read('13-import.js');
  const context = vm.createContext({ state: {} });
  vm.runInContext(constants.slice(0, constants.indexOf('  const countryFlagAliases'))
    + read('03-gedcom-primitives.js') + read('05-gedcom-parse.js')
    + imports.slice(0, imports.indexOf('  function existingRelativeCandidates(')), context);
  context.state = context.parseGedcom(tree);
  return context;
}

test('birth-year review ignores About/Abt. but preserves partial and conflicting dates for review', () => {
  const api = importer(importFixture([['I1', 'Agnes /Example/', '1807']]));
  for (const date of ['About 1807', 'Abt. 1807', 'ABT 1807', '1 JAN 1807']) {
    const plan = api.planGedcomImport(importFixture([['P1', 'Agnes /Example/', date]]));
    assert.equal(plan.reviews.length, 1, date);
    assert.equal(plan.reviews[0].matches[0].existingId, 'I1');
    // A possible match is now linked automatically, so nothing is left unresolved.
    assert.equal(plan.reviews[0].autoLinked, true, date);
    assert.equal(plan.unresolved, 0);
    assert.equal(plan.anchors.get('P1'), 'I1', 'the possible match is treated as the same person');
    assert.equal(plan.incoming.people.get('P1').events[0].date, date);
  }
  const full = importer(importFixture([['I1', 'Agnes /Example/', '6 MAY 1807']]));
  assert.equal(full.planGedcomImport(importFixture([['P1', 'Agnes /Example/', '06 MAY 1807']])).anchors.get('P1'), 'I1');
  assert.equal(full.planGedcomImport(importFixture([['P1', 'Agnes /Example/', '7 MAY 1807']])).reviews.length, 1);
  const unknown = api.planGedcomImport(importFixture([
    ['P1', 'Agnes /Example/', ''], ['P2', 'Agnes /Example/', 'BET 1806 AND 1807']
  ]));
  assert.equal(unknown.noBirthDate, 2);
  assert.equal(unknown.reviews.length, 0);
});

test('fuzzy first names and surnames suggest only same-year candidates with both names similar', () => {
  const api = importer(importFixture([
    ['I1', 'Adolph /Example/', '1842'], ['I2', 'AExample6 /Smyth/', '1850']
  ]));
  const plan = api.planGedcomImport(importFixture([
    ['P1', 'Adolf /Example/', '18 JAN 1842'], ['P2', 'AExample6 /Smith/', '1850'],
    ['P3', 'Adolf /Example/', '1843'], ['P4', 'Zelda /Different/', '1842']
  ]));
  assert.deepEqual(Array.from(plan.reviews, (review) => [review.incomingId, review.matches[0].existingId]),
    [['P1', 'I1'], ['P2', 'I2']]);
  // Possible matches are treated as the same person, not imported again.
  assert.equal(plan.anchors.get('P1'), 'I1');
  assert.equal(plan.anchors.get('P2'), 'I2');
  assert.equal(plan.importIds.size, 0, 'possible matches are never re-imported as new people');
});

const reviewTree = importFixture([
  ['I1', 'Dana /Example/', '1840'], ['I2', 'Adolph /Sample/', '1842', '1 NOTE Kept note']
]);
const reviewFile = importFixture([
  ['P1', 'Dana /Example/', '1840'], ['P2', 'Adolf /Sample/', '18 JAN 1842', '1 NOTE Extra note'],
  ['P3', 'Taylor /Sample/', '1870']
], ['0 @F1@ FAM', '1 HUSB @P1@', '1 WIFE @P2@', '0 @F2@ FAM', '1 HUSB @P2@', '1 CHIL @P3@']);

test('a possible match is treated as the same person and links its relatives', () => {
  const api = importer(reviewTree);
  const plan = api.planGedcomImport(reviewFile);
  // P2 is a possible match: it is linked to I2 automatically, never imported again.
  assert.equal(plan.anchors.get('P2'), 'I2');
  assert.equal(plan.unresolved, 0, 'nothing is left awaiting a choice');
  assert.deepEqual(Array.from(plan.importIds), ['P3'], 'only the genuinely new relative is imported');
  const result = api.applyGedcomImport(plan);
  assert.equal(result.people, 1);
  const saved = api.serializeGedcomRecords(api.state.gedcomRecords);
  const parsed = api.parseGedcom(saved);
  assert.equal(parsed.people.size, 3);
  assert.equal([...parsed.families.values()][0].husbandId, 'I2', 'the family points at the existing person');
  assert.equal(parsed.people.get('I2').events[0].date, '1842');
  assert.doesNotMatch(saved, /Extra note|1 NAME Adolf/);
  assert.match(saved, /Kept note/);
});

test('a linked possible match offers its extra details as an optional merge', () => {
  const api = importer(reviewTree);
  const plan = api.planGedcomImport(reviewFile);
  assert.ok(plan.merges.find((merge) => merge.incomingId === 'P2').conflicts.length);
  const result = api.applyGedcomImport(plan, new Set(['P2']));
  assert.equal(result.mergedPeople, 1);
  const lines = api.state.gedcomRecords.find((record) => record.xref === 'I2').lines;
  assert.ok(lines.includes('2 DATE 1842'));
  assert.ok(!lines.includes('2 DATE 18 JAN 1842'));
  assert.ok(lines.includes('1 NOTE Extra note'));
});

test('deselecting a new person removes them and keeps family pointers resolvable', () => {
  const api = importer(reviewTree);
  const plan = api.planGedcomImport(reviewFile);
  assert.deepEqual(Array.from(plan.importIds), ['P3']);
  // Deselect the only new person: nothing is imported and no dangling pointers appear.
  plan.selectedImport = new Set();
  api.resolveGedcomImportReviews(plan);
  assert.equal(plan.importIds.size, 0);
  assert.equal(plan.unresolved, 0);
  const result = api.applyGedcomImport(plan);
  assert.equal(result.people, 0);
  const parsed = api.parseGedcom(api.serializeGedcomRecords(api.state.gedcomRecords));
  for (const family of parsed.families.values()) {
    for (const id of [family.husbandId, family.wifeId, ...family.childIds].filter(Boolean)) {
      assert.ok(parsed.people.has(id), 'every family pointer resolves');
    }
  }
});

test('an ambiguous match (two identical candidates) is skipped rather than guessed', () => {
  const api = importer(importFixture([['I1', 'Dana /Example/', '1840'], ['I2', 'Dana /Example/', '1840']]));
  const plan = api.planGedcomImport(importFixture([['P1', 'Dana /Example/', '1840']]));
  // Two equally good existing records: there is no safe single answer, so the
  // person is neither linked nor imported as a duplicate.
  assert.equal(plan.anchors.size, 0);
  assert.equal(plan.reviews[0].matches.length, 2);
  assert.equal(plan.reviews[0].ambiguous, true);
  assert.equal(plan.importIds.size, 0);
  assert.equal(plan.unresolved, 0, 'ambiguity never blocks the import');
});

test('identical available names with a missing first name or surname are treated as a match, not duplicated', () => {
  const api = importer(importFixture([['I1', 'Agnes', '1807'], ['I2', '/Example/', '1842']]));
  const plan = api.planGedcomImport(importFixture([['P1', 'Agnes', 'Abt. 1807'], ['P2', '/Example/', '1842']]));
  assert.equal(plan.reviews.length, 2);
  assert.equal(plan.candidates.size, 0, 'neither person is imported as new');
  assert.equal(plan.anchors.get('P1'), 'I1');
  assert.equal(plan.anchors.get('P2'), 'I2');
  assert.equal(plan.unresolved, 0);
});

test('import merges preserve a conflicting recorded religion rather than adding a second RELI value', () => {
  const record = (religion) => ['0 @I1@ INDI', '1 EVEN', '2 TYPE Religious', '2 DATE 1900', `2 RELI ${religion}`];
  const additions = importMergeAdditions(record('Buddhism'), record('Judaism'), new Map(), new Map());
  assert.equal(additions.blocks.length + additions.fills.length, 0);
  assert.equal(additions.conflicts.length, 1);
  assert.deepEqual([additions.conflicts[0].existing, additions.conflicts[0].incoming], ['Judaism', 'Buddhism']);
});

test('import merges preserve a conflicting Travel departure rather than adding a second departure', () => {
  const record = (departure) => ['0 @I1@ INDI', '1 EVEN', '2 TYPE Travel', '2 DATE 1900', '2 PLAC Example harbour', `2 _DEPARTURE ${departure}`];
  const additions = importMergeAdditions(record('Incoming port'), record('Existing port'), new Map(), new Map());
  assert.equal(additions.blocks.length + additions.fills.length, 0);
  assert.equal(additions.conflicts.length, 1);
  assert.deepEqual([additions.conflicts[0].existing, additions.conflicts[0].incoming], ['Existing port', 'Incoming port']);
});

for (const [label, role, spouse, descendants] of [
  ['existing father only', 'HUSB', true, false],
  ['existing mother only', 'WIFE', true, false],
  ['existing grandparent only', 'HUSB', false, true],
  ['HUSB-only family', 'HUSB', false, false],
  ['WIFE-only family with descendants', 'WIFE', false, true]
]) {
  test(`implicit family anchors support ${label} without creating or merging the omitted person`, () => {
    const api = importer(importFixture([['I1862', 'Existing /Example/', '1800']]));
    const people = [['C1', 'Child /Example/', '1840']];
    const family = ['0 @F1@ FAM', `1 ${role} @I1862@`, '1 CHIL @C1@'];
    if (spouse) {
      people.push(['P1', 'Other /Example/', '1810']);
      family.push(`1 ${role === 'HUSB' ? 'WIFE' : 'HUSB'} @P1@`);
    }
    if (descendants) {
      people.push(['C2', 'Grandchild /Example/', '1870']);
      family.push('0 @F2@ FAM', '1 HUSB @C1@', '1 CHIL @C2@');
    }
    const original = api.state.gedcomRecords.find((record) => record.xref === 'I1862').lines.filter((line) => !/^1 FAM/.test(line));
    const plan = api.planGedcomImport(importFixture(people, family));
    assert.equal(plan.incoming.people.has('I1862'), false);
    assert.equal(plan.anchors.get('I1862'), 'I1862');
    assert.equal(plan.importIds.size, people.length);
    assert.equal(plan.unconnected, 0);
    assert.equal(plan.merges.length, 0, 'a traversal-only anchor never offers a merge');
    const result = api.applyGedcomImport(plan);
    assert.equal(result.people, people.length);
    assert.equal(result.mergedPeople, 0);
    const parsed = api.parseGedcom(api.serializeGedcomRecords(api.state.gedcomRecords));
    assert.equal(parsed.people.size, people.length + 1);
    assert.equal([...parsed.people.values()].filter((person) => person.name === 'Existing Example').length, 1);
    assert.deepEqual(Array.from(parsed.gedcomRecords.find((record) => record.xref === 'I1862').lines.filter((line) => !/^1 FAM/.test(line))), Array.from(original));
    assert.ok([...parsed.families.values()].some((entry) => entry[role === 'HUSB' ? 'husbandId' : 'wifeId'] === 'I1862'));
    for (const entry of parsed.families.values()) {
      for (const id of [entry.husbandId, entry.wifeId, ...entry.childIds].filter(Boolean)) assert.ok(parsed.people.has(id), `family pointer ${id} resolves`);
    }
  });
}

test('implicit anchors never create absent references or treat an explicitly imported ID collision as an anchor', () => {
  const api = importer(importFixture([['I1862', 'Existing /Example/', '1800']]));
  for (const people of [
    [['C1', 'Child /Example/', '1840']],
    [['I1862', 'Different /Person/', '1810'], ['C1', 'Child /Example/', '1840']]
  ]) {
    const id = people.length === 1 ? 'UNKNOWN' : 'I1862';
    const plan = api.planGedcomImport(importFixture(people, ['0 @F1@ FAM', `1 HUSB @${id}@`, '1 CHIL @C1@']));
    assert.equal(plan.anchors.size, 0);
    assert.equal(plan.importIds.size, 0);
    const before = api.serializeGedcomRecords(api.state.gedcomRecords);
    api.applyGedcomImport(plan);
    assert.equal(api.serializeGedcomRecords(api.state.gedcomRecords), before);
  }
});
