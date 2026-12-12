'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = path.join(__dirname, '..', 'src', 'modules');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const constants = read('01-state.js');
const editor = read('11-editors.js');
const engine = read('19b-duplicate-life-events.js');
const ctx = vm.createContext({});
vm.runInContext(
  constants.slice(0, constants.indexOf('  const countryFlagAliases')) + read('03-gedcom-primitives.js')
  + editor.slice(editor.indexOf('  const lifeEventTypes = ['), editor.indexOf('  const lifeEventFields'))
  + editor.slice(editor.indexOf('  function lifeEventBlockEnd('), editor.indexOf('  async function saveLifeEvent('))
  + engine.slice(0, engine.indexOf('let duplicateLifeEventReview')), ctx);

const event = (tag = 'RESI', date = '12 JAN 1905', place = 'Melbourne, Victoria', description = '', notes = '') => [
  `1 ${tag}${description ? ` ${description}` : ''}`, ...(date ? [`2 DATE ${date}`] : []),
  ...(place ? [`2 PLAC ${place}`] : []), ...(notes ? [`2 NOTE ${notes}`] : [])
];
const person = (...events) => ({ tag: 'INDI', xref: 'I1', lines: ['0 @I1@ INDI', '1 NAME Alex /Example/', ...events.flat()] });
const scan = (records) => ctx.scanDuplicateLifeEvents(records);
const remove = (result, ids, records) => ctx.deleteSelectedDuplicateLifeEvents(result, ids, records);

test('exact events yield 100% confidence without changing the tree', () => {
  const records = [person(event(), event())];
  const before = JSON.stringify(records);
  const result = scan(records);
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].confidence, 100);
  assert.equal(result.candidates[0].similarities.place, 100);
  assert.equal(JSON.stringify(records), before, 'scanning is read-only');
});

test('case, punctuation, place abbreviations and spelling variations receive high-confidence explanations', () => {
  for (const [left, right, field] of [
    [event(), event('RESI', '12 jan 1905', 'Melbourne VIC'), 'place'],
    [event(), event('RESI', '12 JAN 1905', 'Melborne, Victoria'), 'place'],
    [event('EDUC', '1902', '', 'Certificate in AI'), event('EDUC', '1902', '', 'certificate IN ai!'), 'description'],
    [event('EDUC', '1902', '', 'Certificate in AI'), event('EDUC', '1902', '', 'Cert. in AI'), 'description'],
    [event('RESI', '1902', '', '', 'Family lived in Melbourne'), event('RESI', '1902', '', '', 'Family lived in Melborne.'), 'notes'],
    [['1 EVEN', '2 TYPE Local award', '2 DATE 1902', '2 TITL School certificate'],
      ['1 EVEN', '2 TYPE local AWARD', '2 DATE 1902', '2 TITL School Certificate!'], 'name']
  ]) {
    const result = scan([person(left, right)]);
    assert.equal(result.candidates.length, 1, JSON.stringify([left, right]));
    assert.ok(result.candidates[0].confidence >= 80);
    assert.equal(typeof result.candidates[0].similarities[field], 'number');
  }
});

test('different dates, precision, qualifiers, event types, people and family records never match', () => {
  for (const [left, right] of [
    [event(), event('RESI', '13 JAN 1905')],
    [event(), event('RESI', '1905')],
    [event('RESI', 'ABT 1905'), event('RESI', '1905')],
    [event(), event('EDUC')],
    [event('RESI', 'Unknown', 'Melbourne'), event('RESI', 'Unknown', 'Melbourne')]
  ]) assert.equal(scan([person(left, right)]).candidates.length, 0);
  const differentPeople = [person(event()), { ...person(event()), xref: 'I2' }];
  assert.equal(scan(differentPeople).candidates.length, 0);
  const family = (xref) => ({ tag: 'FAM', xref, lines: [`0 @${xref}@ FAM`, '1 HUSB @I1@', ...event('MARR')] });
  assert.equal(scan([family('F1'), family('F2')]).candidates.length, 0);
  assert.equal(scan([person(event('RESI', '01 JAN 1905'), event('RESI', '1905-01-01'))]).candidates.length, 1);
});

test('undated Residence duplicates require identical event fields and retain evidence for manual review', () => {
  const residence = [...event('RESI', '', 'Example town', '', 'Marital Status: Widowed'), '2 SOUR @S1@'];
  const distinct = [...event('RESI', '', 'Other town'), '2 OBJE @O1@'];
  const records = [person(residence, [...residence, '2 OBJE @O2@'], distinct)];
  const result = scan(records);
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].confidence, 100);
  assert.equal(result.candidates[0].exactUndated, true);
  assert.equal(remove(result, [result.candidates[0].id], records).removed, 1);
  assert.equal(records[0].lines.filter((line) => line === '1 RESI').length, 2);
  assert.ok(records[0].lines.includes('2 OBJE @O1@'));
  assert.equal(result.candidates[0].event.lines.includes('2 OBJE @O2@'), true);
  assert.equal(scan([person(residence, [...event('RESI', '', 'Example town', '', 'Marital Status: Widowed'), '2 SOUR @S2@'])]).candidates.length, 1);
  for (const changed of [
    event('RESI', '', 'Other town', '', 'Marital Status: Widowed'),
    event('RESI', '', 'Example town', '', 'Marital Status: Married'),
    event('OCCU', '', 'Example town'),
    event('RESI', '1900', 'Example town'),
    [...residence, '2 _EXTRA Different']
  ]) assert.equal(scan([person(residence, changed)]).candidates.length, 0);
});

test('dated Residence duplicates recognise identical text stored as a value versus a note', () => {
  const base = [...event('RESI', '1930', 'Example town, Victoria, Australia', 'Relocation from Exampleland'),
    '2 ADDR Example address', '3 CITY Example town'];
  const noted = [...event('RESI', '1930', 'Example town, Victoria, Australia', '', 'Relocation from Exampleland'),
    '2 ADDR Example address', '3 CITY Example town', '2 SOUR @S1@'];
  const records = [person(base, noted)];
  const before = JSON.stringify(records);
  const result = scan(records);
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].confidence, 95);
  assert.match(result.candidates[0].reviewNote, /description on one event and a note on the other/);
  assert.ok(result.candidates[0].event.lines.includes('2 NOTE Relocation from Exampleland'));
  assert.equal(JSON.stringify(records), before);
  assert.equal(scan([person(noted, base)]).candidates.length, 1);
  for (const different of [
    [...noted, '2 AGE 31'],
    event('RESI', '1930', 'Other town', '', 'Relocation from Exampleland'),
    [...noted, '2 _EXTRA Conflicting detail'],
    [...noted, '2 NOTE Additional event detail'],
    event('RESI', '1930', 'Example town', '', 'Different event'),
    event('RESI', '', 'Example town', '', 'Relocation from Exampleland')
  ]) assert.equal(scan([person(base, different)]).candidates.length, 0);
  assert.equal(scan([person([...event('OCCU', '1930', '', 'Teacher'), '2 AGE 30'], event('OCCU', '1930', '', 'Teacher'))]).candidates.length, 0);
});

test('different military branches, descriptions, route fields and numbers veto misleading matches', () => {
  const military = (value) => ['1 EVEN ' + value, '2 TYPE Military Service', '2 DATE 1942', '2 PLAC Example town'];
  for (const [left, right] of [
    [military('Australian Army'), military('Royal Australian Navy')],
    [military('Royal Australian Army'), military('Royal Australian Navy')],
    [military('Enlistment'), military('Discharge')],
    [event('RESI', '1900', '12 Example Road'), event('RESI', '1900', '21 Example Road')],
    [[...event(), '2 _DEPARTURE Example port'], [...event(), '2 _DEPARTURE Another port']],
    [[...military('Army'), '2 RANK Captain'], [...military('Army'), '2 RANK Lieutenant']],
    [['1 MILT Y', '2 DATE 1942', '2 PLAC Example town', '2 TYPE Enlistment'],
      ['1 MILT Y', '2 DATE 1942', '2 PLAC Example town', '2 TYPE Discharge']],
    [event('RESI', '1900', 'Melbourne', 'House purchase'), event('RESI', '1900', 'Melbourne', 'Court appearance')]
  ]) assert.equal(scan([person(left, right)]).candidates.length, 0, JSON.stringify([left, right]));
  assert.equal(scan([person(['1 EVEN Army', '2 TYPE Military', '2 DATE 1942'], military('Army').slice(0, 3))]).candidates.length, 1);
});

test('nested citation dates and notes are not used as event identity', () => {
  const records = [person(
    [...event('RESI', '1900', '', '', 'Event note'), '3 CONT Another line', '3 CONC continued', '2 SOUR @S1@', '3 DATA', '4 DATE 1910', '3 NOTE Citation text A'],
    [...event('RESI', '1900', '', '', 'Event note'), '3 CONT Another line', '3 CONC continued', '2 SOUR @S2@', '3 DATA', '4 DATE 1920', '3 NOTE Citation text B']
  )];
  const result = scan(records);
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].confidence, 100);
  assert.equal(result.candidates[0].event.date, '1900');
  assert.equal(result.candidates[0].event.values.notes, 'Event note\nAnother linecontinued');
});

test('selective and bulk deletion preserve keepers, all unselected blocks, sources and media records', () => {
  const records = [person(
    [...event(), '2 SOUR @S1@', '2 OBJE @O1@'],
    [...event(), '2 SOUR @S2@', '2 OBJE @O2@'],
    event(), event('OCCU', '1900', '', 'Teacher'), event('OCCU', '1900', '', 'Teacher'),
    ['1 NOTE Person-level note']
  ), { tag: 'SOUR', xref: 'S2', lines: ['0 @S2@ SOUR', '1 TITL Example register'] },
  { tag: 'OBJE', xref: 'O2', lines: ['0 @O2@ OBJE', '1 FILE example.jpg'] }];
  const untouched = JSON.stringify(records.slice(1));
  const result = scan(records);
  assert.equal(result.candidates.length, 3);
  const selected = result.candidates.find((candidate) => candidate.event.lines.includes('2 SOUR @S2@'));
  const outcome = remove(result, [selected.id], records);
  assert.equal(outcome.removed, 1);
  assert.ok(records[0].lines.includes('2 SOUR @S1@'));
  assert.ok(!records[0].lines.includes('2 SOUR @S2@'));
  assert.equal(records[0].lines.filter((line) => line === '1 RESI').length, 2);
  assert.equal(records[0].lines.filter((line) => line === '1 OCCU Teacher').length, 2);
  const next = scan(records);
  assert.equal(remove(next, next.candidates.map((candidate) => candidate.id), records).removed, 2);
  assert.equal(scan(records).candidates.length, 0);
  assert.ok(records[0].lines.includes('1 NOTE Person-level note'));
  assert.equal(JSON.stringify(records.slice(1)), untouched);
});

test('shared family duplicates count both spouses but remove each selected block only once', () => {
  const records = [{ tag: 'FAM', xref: 'F1', lines: [
    '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', ...event('MARR'), ...event('MARR'), '1 CHIL @I3@'
  ] }];
  const result = scan(records);
  assert.equal(result.candidates.length, 1);
  assert.deepEqual(Array.from(result.candidates[0].personIds), ['I1', 'I2']);
  const outcome = remove(result, [result.candidates[0].id], records);
  assert.equal(outcome.removed, 1);
  assert.equal(outcome.personIds.length, 2);
  assert.equal(records[0].lines.filter((line) => line === '1 MARR').length, 1);
  assert.ok(records[0].lines.includes('1 CHIL @I3@'));
});

test('stale, invalid and low-confidence selections are rejected before any changes', () => {
  const records = [person(event(), event()), { ...person(event(), event()), xref: 'I2' }];
  const result = scan(records);
  const before = JSON.stringify(records);
  assert.throws(() => remove(result, ['not-a-candidate'], records), /not a detected/);
  assert.throws(() => remove(result, [result.candidates[0].id], [...records]), /tree changed/);
  result.candidates[0].confidence = 79;
  assert.throws(() => remove(result, [result.candidates[0].id], records), /not a detected/);
  result.candidates[0].confidence = 100;
  assert.equal(JSON.stringify(records), before);
  records[1].lines.push('1 NOTE Edited after scan');
  const edited = JSON.stringify(records);
  assert.throws(() => remove(result, result.candidates.map((candidate) => candidate.id), records), /record changed/);
  assert.equal(JSON.stringify(records), edited, 'batch validation is atomic');
});

test('empty scans and no selection never delete anything; results sort highest confidence first', () => {
  assert.equal(scan([]).candidates.length, 0);
  const records = [person(event(), event('RESI', '12 JAN 1905', 'Melborne, Victoria'), event())];
  const result = scan(records);
  assert.equal(result.candidates.length, 2);
  assert.equal(result.candidates[0].confidence, 100);
  assert.ok(result.candidates[1].confidence < 100);
  const before = JSON.stringify(records);
  assert.equal(remove(result, [], records).removed, 0);
  assert.equal(JSON.stringify(records), before);
});

test('large trees use per-owner type/date buckets and support bulk cleanup without quadratic tree scans', (t) => {
  for (const size of [2500, 10000, 100000]) {
    const records = Array.from({ length: size }, (_, index) => ({
      tag: 'INDI', xref: `I${index}`, lines: [
        `0 @I${index}@ INDI`, ...event(), ...event('RESI', '12 JAN 1905', 'Melborne, Victoria')
      ]
    }));
    const started = performance.now();
    const result = scan(records);
    const scanned = performance.now();
    assert.equal(result.candidates.length, size);
    assert.equal(result.comparisons, size, 'one fuzzy comparison per person, not a cross-tree product');
    assert.equal(remove(result, result.candidates.map((candidate) => candidate.id), records).removed, size);
    const elapsed = performance.now() - started;
    t.diagnostic(`${size} fictional people: scan ${(scanned - started).toFixed(1)} ms, scan + bulk delete ${elapsed.toFixed(1)} ms`);
    assert.ok(elapsed < 20000, '100000-person scan and deletion stay within a 20-second test budget');
  }
});

test('dense buckets bound fuzzy work, report incomplete fuzzy coverage and still hash exact repeats', () => {
  const unique = Array.from({ length: 250 }, (_, index) => event('RESI', '1900', `${index} Example Road`));
  const records = [person(...unique, unique[0])];
  const result = scan(records);
  assert.equal(result.comparisons, 10000);
  assert.equal(result.limitedBuckets, 1);
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].confidence, 100);
});
