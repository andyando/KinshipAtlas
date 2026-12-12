'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

function evaluateSource(startMarker, endMarker, exportExpression) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  const context = vm.createContext({});
  vm.runInContext(`${source.slice(start, end)}\nglobalThis.result = ${exportExpression};`, context);
  return context.result;
}

function lifeEventHarness() {
  return require('../tools/reports/other-events-report.cjs').loadLifeEventTools();
}

test('marriage partner changes move only the event and preserve its evidence and original family', async () => {
  const api = lifeEventHarness();
  const tree = api.parseGedcom([
    '0 HEAD', '0 @P@ INDI', '1 NAME Alex /Example/', '1 FAMS @F1@',
    '0 @A@ INDI', '1 NAME Sam /Example/', '1 FAMS @F1@',
    '0 @B@ INDI', '1 NAME Robin /Example/', '1 FAMS @F2@',
    '0 @C@ INDI', '1 NAME Child /Example/', '1 FAMC @F1@',
    '0 @F1@ FAM', '1 HUSB @P@', '1 WIFE @A@', '1 CHIL @C@',
    '1 MARR', '2 DATE 1900', '2 NOTE Evidence', '3 CONT Continued', '2 SOUR @S1@', '3 PAGE 3', '2 OBJE @O1@',
    '1 DIV', '2 DATE 1910', '0 @F2@ FAM', '1 HUSB @P@', '1 WIFE @B@',
    '0 @S1@ SOUR', '1 TITL Example source', '0 @O1@ OBJE', '1 FILE example.jpg', '0 TRLR'
  ].join('\n'));
  api.state = { ...tree, pendingLifeEvent: { personId: 'P', familyId: 'F1', ordinal: 0,
    originalSpouseId: 'A', original: { date: '1900', place: '', marriageType: '' } } };
  const fields = { spouse: { value: 'B' }, date: { value: '1901' }, place: { value: '' },
    marriageType: { value: '' }, error: {}, dialog: { close() {} } };
  Object.assign(api, {
    lifeEventFields: () => fields, commitNewSources() {}, refreshAfterGedcomMutation() {}, showToast() {},
    mediaLinkedText: () => '', sourcesChangedText: () => ''
  });
  const result = await api.saveMarriage(false, { tag: 'MARR', label: 'Marriage' });
  assert.equal(result, true);
  const original = tree.gedcomRecords.find((record) => record.xref === 'F1').lines.join('\n');
  const destination = tree.gedcomRecords.find((record) => record.xref === 'F2').lines.join('\n');
  assert.match(original, /1 WIFE @A@\n1 CHIL @C@\n1 DIV\n2 DATE 1910/);
  assert.doesNotMatch(original, /1 MARR/);
  assert.match(destination, /1 MARR\n2 DATE 1901\n2 NOTE Evidence\n3 CONT Continued\n2 SOUR @S1@\n3 PAGE 3\n2 OBJE @O1@/);
  assert.ok(tree.gedcomRecords.find((record) => record.xref === 'P').lines.includes('1 FAMS @F2@'));
});

test('marriages may be recorded without a partner', async () => {
  const api = lifeEventHarness();
  const tree = api.parseGedcom('0 HEAD\n0 @P@ INDI\n1 NAME Alex /Example/\n0 TRLR');
  api.state = { ...tree, pendingLifeEvent: { personId: 'P', familyId: null, ordinal: null } };
  const fields = { spouse: { value: '' }, date: { value: '1900' }, place: { value: '' },
    marriageType: { value: '' }, newGiven: { value: '' }, newSurname: { value: '' },
    error: {}, dialog: { close() {} } };
  Object.assign(api, {
    lifeEventFields: () => fields, commitNewSources() {}, refreshAfterGedcomMutation() {}, showToast() {},
    mediaLinkedText: () => '', sourcesChangedText: () => '', nextGedcomXref: () => 'F1',
    addRecordBeforeTrailer: (record) => tree.gedcomRecords.splice(tree.gedcomRecords.length - 1, 0, record)
  });
  assert.equal(await api.saveMarriage(false, { tag: 'MARR', label: 'Marriage' }), true);
  const family = tree.gedcomRecords.find((record) => record.tag === 'FAM');
  assert.ok(family.lines.includes('1 HUSB @P@'));
  assert.ok(family.lines.includes('1 MARR'));
  assert.equal(family.lines.some((line) => line.startsWith('1 WIFE')), false);
  assert.equal(tree.gedcomRecords.filter((record) => record.tag === 'INDI').length, 1);
});

test('selecting a partner for an individual marriage moves its complete block', async () => {
  const api = lifeEventHarness();
  const tree = api.parseGedcom([
    '0 HEAD', '0 @P@ INDI', '1 NAME Alex /Example/',
    '1 MARR', '2 DATE 1900', '2 NOTE Original note', '2 SOUR @S1@', '3 PAGE 3',
    '0 @B@ INDI', '1 NAME Robin /Example/', '0 @S1@ SOUR', '1 TITL Example source', '0 TRLR'
  ].join('\n'));
  api.state = { ...tree, pendingLifeEvent: { personId: 'P', familyId: null, ordinal: 0,
    individualMarriage: true, originalSpouseId: '',
    original: { date: '1900', place: '', marriageType: '', desc: 'Original note', notable: false } } };
  const fields = { spouse: { value: 'B' }, date: { value: '1900' }, place: { value: '' },
    marriageType: { value: '' }, desc: { value: 'Original note' }, error: {}, dialog: { close() {} } };
  Object.assign(api, {
    lifeEventFields: () => fields, lifeEventNotableOn: () => false, commitNewSources() {},
    refreshAfterGedcomMutation() {}, showToast() {}, mediaLinkedText: () => '', sourcesChangedText: () => '',
    nextGedcomXref: () => 'F1',
    addRecordBeforeTrailer: (record) => tree.gedcomRecords.splice(tree.gedcomRecords.length - 1, 0, record)
  });
  assert.equal(await api.saveMarriage(false, { tag: 'MARR', label: 'Marriage' }), true);
  const selected = tree.gedcomRecords.find((record) => record.xref === 'P').lines;
  assert.ok(selected.includes('1 FAMS @F1@'));
  assert.ok(!selected.includes('1 MARR'));
  assert.match(tree.gedcomRecords.find((record) => record.xref === 'F1').lines.join('\n'),
    /1 MARR\n2 DATE 1900\n2 NOTE Original note\n2 SOUR @S1@\n3 PAGE 3/);
});

test('Other event migration matches available types and preserves full event subtrees', () => {
  const api = lifeEventHarness();
  const extra = [
    '2 DATE BET 1900 AND 1902', '2 PLAC Example town', '3 MAP', '4 _EXAMPLE Nested place data',
    '2 NOTE Original note', '3 CONT Another line', '3 CONC continued',
    '2 NOTE @N1@', '2 SOUR @S1@', '3 PAGE Example page', '3 DATA', '4 DATE 1950',
    '2 OBJE @O1@', '2 OBJE', '3 FILE example.pdf', '3 TITL Example attachment',
    '2 _NOTABLE Y', '2 TITL Original title', '2 RANK Captain', '2 _CUSTOM Keep me', '3 DATA Nested extra'
  ];
  const military = ['1 EVEN Infantry', '2 TYPE  mILiTaRy  ', ...extra];
  const residence = ['1 EVEN Example address', '2 TYPE Residence', ...extra];
  const occupation = ['1 EVEN Teacher', '2 TYPE occupation', ...extra];
  const biography = ['1 EVEN Original life story', '2 TYPE BIO', ...extra];
  const travel = ['1 EVEN Voyage', '2 TYPE TRAVEL', '2 _DEPARTURE Example port', ...extra];
  const tree = api.parseGedcom([
    '0 HEAD', '0 @I1@ INDI', '1 NAME Alex /Example/',
    ...military, ...residence, ...occupation, ...biography, ...travel,
    '1 FAMS @F1@', '0 @F1@ FAM', '1 HUSB @I1@', '1 EVEN Family event', '2 TYPE Military',
    '0 @N1@ NOTE Linked note', '0 @S1@ SOUR', '1 TITL Example register',
    '0 @O1@ OBJE', '1 FILE example.jpg', '0 TRLR'
  ].join('\n'));
  const before = tree.gedcomRecords.map((record) => [...record.lines]);
  const plan = api.planOtherLifeEventMigrations(tree.gedcomRecords);
  assert.equal(plan.matched, 4);
  assert.equal(plan.changes.length, 1);
  assert.deepEqual(tree.gedcomRecords.map((record) => [...record.lines]), before, 'scanning is read-only');
  assert.equal(api.applyOtherLifeEventMigrations(plan, tree.gedcomRecords), 4);
  const converted = tree.gedcomRecords.find((record) => record.tag === 'INDI').lines;
  assert.deepEqual(Array.from(converted), [
    '0 @I1@ INDI', '1 NAME Alex /Example/',
    '1 EVEN Infantry', '2 TYPE Military Service', ...extra,
    '1 RESI', ...extra, '2 NOTE Example address',
    '1 OCCU Teacher', ...extra,
    '1 EVEN', '2 TYPE Biography', ...extra, '2 NOTE Original life story',
    '1 EVEN Voyage', '2 TYPE TRAVEL', '2 _DEPARTURE Example port', ...extra,
    '1 FAMS @F1@'
  ]);
  for (let index = 0; index < before.length; index += 1) {
    if (tree.gedcomRecords[index].tag !== 'INDI') assert.deepEqual(Array.from(tree.gedcomRecords[index].lines), Array.from(before[index]));
  }
  assert.equal(api.planOtherLifeEventMigrations(tree.gedcomRecords).matched, 0, 'migration is idempotent');
  const parsed = api.parseGedcom(api.serializeGedcomRecords(tree.gedcomRecords));
  assert.ok(parsed.people.get('I1').events.some((event) => event.type === 'RESI' && event.notes.includes('Example address')));
  assert.ok(parsed.people.get('I1').events.some((event) => event.type === 'EVEN' && event.detail === 'Military Service'));
});

test('Employment is recognised in place and Name Change migrates losslessly without editing person names', () => {
  const api = lifeEventHarness();
  const extra = ['2 DATE 1900', '2 PLAC Example town', '2 NOTE Original note', '3 CONT Another line',
    '2 SOUR @S1@', '3 PAGE Example page', '2 OBJE @O1@', '2 _NOTABLE Y', '2 _CUSTOM Keep me'];
  const employment = ['1 EVEN Example employer', '2 TYPE Employment', ...extra];
  const before = ['0 @I1@ INDI', '1 NAME Alex /Example/', ...employment,
    '1 EVEN Previous and new names', '2 TYPE Name Change', ...extra,
    '1 EVEN Unrelated description', '2 TYPE Unlisted name', ...extra,
    '1 EVEN Unrequested conversion', '2 TYPE Military', ...extra];
  const records = [{ tag: 'INDI', xref: 'I1', lines: before }];
  const requested = vm.runInContext('lifeEventTypes.filter((entry) => ["EMPLOYMENT", "NAME"].includes(entry.key))', api);
  const plan = api.planOtherLifeEventMigrations(records, requested);
  assert.equal(plan.matched, 1, 'already canonical Employment data needs no rewrite');
  api.applyOtherLifeEventMigrations(plan, records);
  assert.deepEqual(Array.from(records[0].lines), before.map((line) => line === '2 TYPE Name Change' ? '2 TYPE Name' : line));
  const tree = api.parseGedcom(['0 HEAD', ...records[0].lines,
    '0 @S1@ SOUR', '1 TITL Example register', '0 @O1@ OBJE', '1 FILE example.jpg', '0 TRLR'].join('\n'));
  assert.equal(tree.people.get('I1').name, 'Alex Example');
  const events = tree.people.get('I1').events;
  assert.equal(api.lifeEventConfigFor(events[0]).key, 'EMPLOYMENT');
  assert.equal(api.lifeEventConfigFor(events[1]).key, 'NAME');
  assert.equal(api.lifeEventConfigFor(events[2]).key, 'OTHER');
  assert.equal(api.planOtherLifeEventMigrations(records, requested).matched, 0);
});

test('Other event migration leaves unknown, already classified, family and ambiguous events unchanged', () => {
  const api = lifeEventHarness();
  const lines = [
    '0 @I1@ INDI', '1 NAME Alex /Example/',
    '1 EVEN Regiment', '2 TYPE Military Service',
    '1 EVEN Address', '2 TYPE Residence record',
    '1 EVEN Ceremony', '2 TYPE Marriage',
    '1 EVEN Separation', '2 TYPE Divorce',
    '1 EVEN Description only',
    '1 EVEN Mixed', '2 TYPE Military', '2 TYPE Residence',
    '1 EVEN Split name', '2 TYPE Military', '3 CONC Service',
    '1 EVEN Continued description', '2 TYPE Residence', '2 CONT More text',
    '1 RESI Native event', '2 TYPE Military'
  ];
  const records = [{ tag: 'INDI', xref: 'I1', lines }];
  const plan = api.planOtherLifeEventMigrations(records);
  assert.equal(plan.matched, 0);
  assert.equal(plan.unmatched, 2);
  assert.equal(plan.familyReview, 2);
  assert.equal(plan.ambiguous, 3);
  api.applyOtherLifeEventMigrations(plan, records);
  assert.deepEqual(records[0].lines, lines);
});

test('approved reclassification mappings preserve evidence, descriptions, titles and person identities', () => {
  const api = lifeEventHarness();
  const mappings = [
    ['Arrival', 'IMMI'], ['Departure', 'EMIG'], ['Address', 'RESI'],
    ['Destination', 'TRAVEL'], ['Origin', 'TRAVEL'],
    ['NaturalizationCertificate', 'NATU'], ['NaturalizationDeclaration', 'NATU'], ['NaturalizationPetition', 'NATU'],
    ['MilitaryId', 'MILT'], ['Enlistment', 'MILT'], ['Internment', 'MILT'],
    ['Medal', 'AWARD'], ['Honour', 'AWARD'], ['CauseOfDeath', 'DEAT'],
    ['Obituary \u2013 The Chemist and Druggist', 'OBIT'], ['Newspaper Report of death - The Advocate', 'OBIT'],
    ['Marrage', 'MARR'], ['WebAddress', 'OTHER']
  ];
  const extra = ['2 DATE 1900', '2 PLAC Example town', '3 MAP', '4 LATI N1', '2 NOTE Original note',
    '3 CONT Another line', '2 SOUR @S1@', '3 PAGE Example page', '2 OBJE @O1@', '2 _EXAMPLE Keep me'];
  const text = ['0 HEAD', ...mappings.flatMap(([name], index) => [
    `0 @I${index}@ INDI`, `1 NAME Person${index} /Example/`, '1 EVEN Original description', `2 TYPE ${name}`, ...extra
  ]), '0 @I100@ INDI', '1 NAME Robin /Example/', '1 EVEN Original title', '2 TYPE Obituary',
    '1 EVEN Keep one-off', '2 TYPE Hotel Name', '0 TRLR'].join('\n');
  const tree = api.parseGedcom(text);
  const plan = api.planLifeEventReclassification(tree.gedcomRecords);
  assert.equal(plan.matched, mappings.length);
  assert.equal(api.analyzeLifeEventTypes(tree.gedcomRecords).otherEvents, 17, 'Arrival, Departure and canonical Obituary are already recognised');
  api.applyOtherLifeEventMigrations(plan, tree.gedcomRecords);
  const updated = api.parseGedcom(api.serializeGedcomRecords(tree.gedcomRecords));
  for (const [[name, key], index] of mappings.map((entry, index) => [entry, index])) {
    const person = updated.people.get(`I${index}`);
    const event = person.events[0];
    assert.equal(api.lifeEventConfigFor(event).key, key, name);
    assert.equal(person.name, `Person${index} Example`);
    const lines = tree.gedcomRecords.find((record) => record.xref === `I${index}`).lines;
    for (const line of extra.filter((line) => name !== 'Origin' || line !== '2 PLAC Example town')) assert.ok(lines.includes(line), `${name}: preserves evidence`);
    assert.ok(event.value === 'Original description' || event.notes.includes('Original description'), `${name}: preserves description / cause of death`);
    if (key === 'OBIT') assert.equal(event.title, name);
    if (name === 'Origin') assert.equal(event.departure, 'Example town');
    if (name === 'WebAddress') assert.equal(event.detail, 'Web Address');
  }
  assert.equal(api.analyzeLifeEventTypes(tree.gedcomRecords).otherEvents, 2, 'only Web Address and the one-off remain Other');
  assert.equal(api.planLifeEventReclassification(tree.gedcomRecords).matched, 0);
});

test('property and police aliases migrate without losing evidence and canonical types remain editable', () => {
  const api = lifeEventHarness();
  const extra = ['2 DATE 1900', '2 PLAC Example town', '2 NOTE Original note', '3 CONT Continued note',
    '2 SOUR @S1@', '3 PAGE Example page', '2 OBJE @O1@', '2 _EXTRA Preserved'];
  const tree = api.parseGedcom(['0 HEAD', '0 @I1@ INDI', '1 NAME Alex /Example/',
    '1 EVEN Example property', '2 TYPE Property Audit', ...extra,
    '1 EVEN Example court file', '2 TYPE Police Record', ...extra,
    '0 @S1@ SOUR', '1 TITL Example source', '0 @O1@ OBJE', '1 FILE example.pdf', '0 TRLR'].join('\n'));
  const plan = api.planLifeEventReclassification(tree.gedcomRecords);
  assert.equal(plan.matched, 2);
  api.applyOtherLifeEventMigrations(plan, tree.gedcomRecords);
  const updated = api.parseGedcom(api.serializeGedcomRecords(tree.gedcomRecords));
  const events = updated.people.get('I1').events;
  assert.deepEqual(Array.from(events, (event) => api.lifeEventConfigFor(event).key), ['PROPERTY', 'POLICE']);
  assert.deepEqual(Array.from(events, (event) => event.detail), ['Property', 'Police Record/Court Papers']);
  assert.ok(events[0].notes.includes('Original event name: Property Audit'));
  assert.ok(events[1].notes.includes('Original event name: Police Record'));
  for (const line of extra) assert.equal(tree.gedcomRecords[1].lines.filter((value) => value === line).length, 2);
  assert.equal(api.planLifeEventReclassification(tree.gedcomRecords).matched, 0);
});

test('type analysis counts shared events once and normalisation never invents or merges families', () => {
  const api = lifeEventHarness();
  const tree = api.parseGedcom(['0 HEAD', '0 @I1@ INDI', '1 NAME Alex /Example/',
    '1 EVEN Residence', '2 TYPE Address', '1 EVEN Second residence', '2 TYPE Address',
    '1 EVEN Continued type', '2 TYPE Address', '3 CONT Uncertain',
    '0 @I2@ INDI', '1 NAME Robin /Example/',
    '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 EVEN Ceremony', '2 TYPE Marrage',
    '0 @F2@ FAM', '1 HUSB @I1@', '1 MARR', '2 DATE 1890', '1 EVEN Other ceremony', '2 TYPE Marrage',
    '0 TRLR'].join('\n'));
  const analysis = api.analyzeLifeEventTypes(tree.gedcomRecords);
  assert.equal(analysis.totalEvents, 6);
  assert.equal(analysis.familyEvents, 3);
  assert.equal(analysis.unknown[0].name, 'Address');
  assert.equal(analysis.unknown[0].people, 1, 'counts distinct people, not events');
  assert.equal(analysis.unknown.find((row) => row.name === 'Marrage').people, 2);
  const plan = api.planLifeEventReclassification(tree.gedcomRecords);
  assert.equal(plan.matched, 3);
  assert.equal(plan.ambiguous, 1);
  assert.equal(plan.familyReview, 1, 'never introduces a second MARR into a family');
  api.applyOtherLifeEventMigrations(plan, tree.gedcomRecords);
  assert.equal(tree.gedcomRecords.filter((record) => record.tag === 'FAM').length, 2);
});

test('Other event migration refuses a stale plan before changing any record', () => {
  const api = lifeEventHarness();
  const records = ['I1', 'I2'].map((xref) => ({
    tag: 'INDI', xref, lines: [`0 @${xref}@ INDI`, '1 EVEN Teacher', '2 TYPE Occupation']
  }));
  const plan = api.planOtherLifeEventMigrations(records);
  const firstBefore = [...records[0].lines];
  records[1].lines.push('1 NOTE Added after scanning');
  assert.throws(() => api.applyOtherLifeEventMigrations(plan, records), /changed after the scan/);
  assert.deepEqual(records[0].lines, firstBefore);
  assert.throws(() => api.applyOtherLifeEventMigrations(plan, []), /changed after the scan/);
});

for (const [type, deleting] of [['MARR', false], ['MARR', true], ['DIV', false], ['DIV', true]]) {
  test(`individual ${type} ${deleting ? 'deletion' : 'editing'} preserves shared family events, sources and media`, async () => {
    const api = lifeEventHarness();
    const target = [
      `1 ${type}`, '2 DATE BET 1890 AND 1899', '2 PLAC Example town',
      '2 SOUR @S1@', '3 PAGE Example page', '2 OBJE @O1@'
    ].join('\r\n');
    const text = [
      '0 HEAD', '0 @I1@ INDI', '1 NAME Alex /Example/', '1 SEX M',
      '1 BIRT', '2 DATE 1850', `1 ${type}`, '2 DATE 1880', target, '1 FAMS @F1@',
      '0 @I2@ INDI', '1 NAME Robin /Example/', '1 SEX F', '1 FAMS @F1@',
      '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', `1 ${type}`, '2 DATE 1881',
      '0 @S1@ SOUR', '1 TITL Example register',
      '0 @O1@ OBJE', '1 FILE example.pdf', '0 TRLR'
    ].join('\r\n');
    const tree = api.parseGedcom(text);
    const event = tree.people.get('I1').events.find((entry) => entry.place === 'Example town');
    const config = api.lifeEventConfigFor(event);
    const field = (value = '') => ({ value });
    const fields = {
      type: field(type), date: field('1895'), place: field(event.place), desc: field(''),
      custom: field(''), spouse: field(''), newGiven: field(''), newSurname: field(''), marriageType: field(''),
      error: { hidden: true, textContent: '' }, dialog: { close() {} }
    };
    api.lifeEventFields = () => fields;
    api.state = {
      ...tree,
      pendingLifeEvent: {
        personId: 'I1', ordinal: event.ordinal, familyId: null, config, originalConfig: config,
        original: { date: event.date, place: event.place, desc: '', custom: '', notable: false }
      }
    };
    api.collectLifeEventCitations = () => ({ lines: [], newSources: [], changed: false });
    api.commitNewSources = () => {};
    api.refreshAfterGedcomMutation = () => {};
    api.activityEvent = () => {};
    api.sourcesChangedText = () => '';
    api.showToast = () => {};
    const before = api.serializeGedcomRecords(tree.gedcomRecords);
    assert.equal(await api.saveLifeEvent(deleting), true, fields.error.textContent);
    const editedTarget = target.replace('2 DATE BET 1890 AND 1899', '2 DATE 1895');
    assert.equal(api.serializeGedcomRecords(tree.gedcomRecords), deleting
      ? before.replace(`${target}\r\n`, '') : before.replace(target, editedTarget),
    'only the selected individual event block is changed');
    assert.equal(fields.error.hidden, true, 'no hidden spouse fields are required');
  });
}

test('religion selections round-trip in their own event, ignoring nested citation RELI values', () => {
  const api = lifeEventHarness();
  const text = [
    '0 HEAD', '0 @I1@ INDI', '1 NAME Sample /Example/', '1 EVEN',
    '2 TYPE Religious', '2 RELI Buddhism', '2 DATE 1900', '2 SOUR @S1@',
    '3 RELI Citation text is not the event religion', '1 BIRT', '2 DATE 1850', '0 TRLR'
  ].join('\n');
  const tree = api.parseGedcom(text);
  assert.equal(tree.people.get('I1').events[0].religion, 'Buddhism');
  assert.equal(api.parseGedcom(api.serializeGedcomRecords(tree.gedcomRecords)).people.get('I1').events[0].religion, 'Buddhism');
  const changes = api.lifeEventTypeChangeSummary(
    api.lifeEventConfigFor(tree.people.get('I1').events[0]), api.lifeEventConfigFor({ type: 'BIRT' })
  );
  assert.ok(changes.removed.includes('Religion'), 'conversion away warns that the selected religion would be removed');
});

test('person religion icons use the latest dated selection and retain ties or undated uncertainty', () => {
  const api = lifeEventHarness();
  const event = (religion, date = '') => ({ type: 'EVEN', detail: 'Religious', religion, date });
  const labels = (...events) => Array.from(api.personReligions({ events }), (entry) => entry.label);
  assert.deepEqual(labels(event('Buddhism', '1900'), event('Islam', '1901'), event('Judaism')), ['Islam']);
  assert.deepEqual(labels(event('Buddhism', '1 JAN 1900'), event('Islam', '2 JAN 1900')), ['Islam']);
  assert.deepEqual(labels(event('Buddhism', '1900'), event('Islam', '2 January 1901')), ['Islam']);
  assert.deepEqual(labels(event('Buddhism', 'BEF 1900'), event('Islam', '1 JAN 1900')), ['Islam']);
  assert.deepEqual(labels(event('Buddhism', '1900'), event('Islam', 'AFT 1900')), ['Islam']);
  assert.deepEqual(labels(event('Buddhism', '1900'), event('Islam', '1 JUN 1900')), ['Buddhism', 'Islam']);
  assert.deepEqual(labels(event('Buddhism', '1900'), event('Islam', '1900')), ['Buddhism', 'Islam']);
  assert.deepEqual(labels(event('Buddhism'), event('Islam'), event('Buddhism')), ['Buddhism', 'Islam']);
  assert.deepEqual(labels(event('Buddhism', '1900'), event('Unlisted recorded value', '1901')), []);
  assert.deepEqual(labels({ type: 'EVEN', detail: 'Membership', religion: 'Buddhism', date: '1900' }), []);
  assert.deepEqual(labels({ type: 'EVEN', detail: 'Religious', value: 'Buddhism', date: '1900' }), [],
    'free text alone is never used to infer a selected religion');
});

test('individual and family event dates ignore nested and record-level citation metadata', () => {
  const api = lifeEventHarness();
  const text = [
    '0 HEAD', '0 @I1@ INDI', '1 NAME Sample /Example/',
    '1 RESI', '2 DATE 1900', '2 PLAC Example town', '2 SOUR @S1@',
    '3 DATA', '4 DATE 1 JAN 2001', '3 PLAC Citation place',
    '1 SOUR @S2@', '2 DATA', '3 DATE 9 NOV 2024',
    '1 RESI', '2 PLAC Another town', '2 SOUR @S1@', '3 DATA', '4 DATE 2002',
    '0 @I2@ INDI', '1 NAME Another /Example/',
    '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@',
    '1 MARR', '2 DATE 1899', '2 PLAC Example chapel',
    '2 SOUR @S1@', '3 DATA', '4 DATE 2003',
    '1 SOUR @S2@', '2 DATA', '3 DATE 2024',
    '0 TRLR'
  ].join('\n');
  const tree = api.parseGedcom(text);
  const events = tree.people.get('I1').events;
  assert.deepEqual(Array.from(events, ({ date }) => date), ['1900', '']);
  assert.equal(events[0].place, 'Example town');
  assert.deepEqual(Array.from(events[0].sources), ['S1']);
  assert.deepEqual(Array.from(tree.people.get('I1').sourceIds), ['S1', 'S2']);
  assert.equal(tree.families.get('F1').marriage.date, '1899');
  assert.equal(tree.families.get('F1').marriage.place, 'Example chapel');
  assert.equal(api.serializeGedcomRecords(tree.gedcomRecords).replace(/\r/g, '').trim(), text);
});

test('Travel round-trips both route places and warns before departure is lost on conversion', () => {
  const api = lifeEventHarness();
  const text = [
    '0 HEAD', '0 @I1@ INDI', '1 NAME Sample /Example/', '1 EVEN Passenger voyage',
    '2 TYPE Travel', '2 DATE APR 1900', '2 _DEPARTURE Example port', '2 PLAC Sample harbour',
    '2 SOUR @S1@', '3 TYPE Citation metadata', '3 DATA', '4 DATE 2024', '0 TRLR'
  ].join('\n');
  const tree = api.parseGedcom(text);
  const event = tree.people.get('I1').events[0];
  assert.equal(event.departure, 'Example port');
  assert.equal(event.place, 'Sample harbour');
  assert.equal(event.value, 'Passenger voyage');
  assert.equal(event.date, 'APR 1900');
  const config = api.lifeEventConfigFor(event);
  assert.equal(config.key, 'TRAVEL', 'nested citation metadata must not change the resolved event type');
  const reparsed = api.parseGedcom(api.serializeGedcomRecords(tree.gedcomRecords)).people.get('I1').events[0];
  assert.equal(reparsed.departure, event.departure);
  assert.equal(reparsed.place, event.place);
  const residence = api.lifeEventConfigFor({ type: 'RESI' });
  assert.ok(api.lifeEventTypeChangeSummary(config, residence).removed.includes('Place of departure'));
  const lines = tree.gedcomRecords.find(({ tag }) => tag === 'INDI').lines;
  const converted = Array.from(api.convertLifeEventBlock(lines, api.findLifeEventStart(lines, 0), config, residence));
  assert.ok(!converted.some((line) => line.startsWith('2 _DEPARTURE')));
  assert.ok(converted.includes('2 PLAC Sample harbour'));
  assert.ok(converted.includes('2 DATE APR 1900'));
  assert.ok(converted.includes('2 NOTE Passenger voyage'));
  assert.ok(converted.includes('4 DATE 2024'), 'citation dates survive conversion unchanged');
});

test('Travel media validation accepts departure-only input and rejects an empty new event', () => {
  const api = lifeEventHarness();
  const field = (value = '') => ({ value });
  const fields = { type: field('TRAVEL'), date: field(), place: field(), desc: field(), departure: field('Example port') };
  api.lifeEventFields = () => fields;
  api.state = { pendingLifeEvent: { ordinal: null } };
  assert.equal(api.lifeEventInputError(), '');
  fields.departure.value = ' ';
  assert.match(api.lifeEventInputError(), /departure, arrival or details/);
});

test('large Media Library renders only the current page and keeps matching selections across pages', () => {
  const entries = Array.from({ length: 2793 }, (_, index) => {
    const path = `image-${String(index).padStart(4, '0')}.jpg`;
    return { key: path, path, searchText: path };
  });
  const fields = new Map();
  const field = (id) => {
    if (!fields.has(id)) fields.set(id, { value: '', focus() {}, scrollIntoView() {} });
    return fields.get(id);
  };
  const pager = { querySelector: field };
  const state = {
    people: new Map(), mediaLibraryMode: true, mediaLibraryPage: 0,
    mediaLibrarySort: 'name-asc', mediaTypes: new Map(),
    mediaLibrarySelected: new Set([entries.at(-1).key])
  };
  let cards;
  const elements = {
    mediaLibraryView: { querySelectorAll: () => [pager], querySelector: () => pager },
    mediaLibraryContent: { classList: { toggle() {} }, replaceChildren: (content) => { cards = content.children || []; } }
  };
  const context = vm.createContext({
    state, elements, clearTimeout, mediaThumbnailPending: new Map(),
    document: {
      querySelector: field,
      createElement: () => ({}),
      createDocumentFragment: () => ({
        children: [],
        append(card) { this.children.push(card); }
      })
    },
    getMediaLibraryEntries: () => entries,
    createMediaLibraryCard: (entry) => entry.key
  });
  const start = source.indexOf('  const mediaLibraryPageSize');
  const end = source.indexOf('  function createMediaLibraryCard', start);
  const { renderMediaLibrary, changeMediaLibraryPage } = vm.runInContext(
    `${source.slice(start, end)}\n({ renderMediaLibrary, changeMediaLibraryPage });`, context
  );
  renderMediaLibrary();
  assert.deepEqual(cards, entries.slice(0, 60).map(({ key }) => key));
  assert.equal(field('[data-media-page="-1"]').disabled, true);

  changeMediaLibraryPage(1);
  assert.deepEqual(cards, entries.slice(60, 120).map(({ key }) => key));
  assert.equal(state.mediaLibrarySelected.size, 1);
  assert.equal(field('.media-library-page-status').textContent, 'Page 2 of 47');

  state.mediaLibraryPage = 46;
  renderMediaLibrary();
  assert.deepEqual(cards, entries.slice(2760).map(({ key }) => key));
  assert.equal(field('[data-media-page="1"]').disabled, true);

  field('#mediaLibrarySearch').value = 'image-0000';
  renderMediaLibrary();
  assert.deepEqual(cards, [entries[0].key]);
  assert.equal(pager.hidden, true);
  assert.equal(state.mediaLibrarySelected.size, 0);

  field('#mediaLibrarySearch').value = 'no matches';
  renderMediaLibrary();
  assert.equal(cards.length, 0);
  assert.equal(field('#mediaLibrarySelectAllButton').disabled, true);
});

test('media classifications are sorted alphabetically by displayed label', () => {
  const options = evaluateSource(
    '  // Media classifications. `certificate` and `petition`',
    '\n  const mediaTypeStorageKey',
    'mediaTypeOptions'
  );
  const labels = Array.from(options, ([, label]) => label);
  assert.deepEqual(labels, [...labels].sort((left, right) => left.localeCompare(right)));
  assert.ok(options.some(([value, label]) => value === 'electoral-roll' && label === 'Electoral roll'));
  // The display names were renamed; the stored ids are unchanged so saved
  // classifications need no migration.
  assert.ok(options.some(([value, label]) => value === 'petition' && label === 'Election/Petition'));
  assert.ok(options.some(([value, label]) => value === 'certificate' && label === 'Award/Certificate/Honour/Medal'));
});

test('an older saved classification label is migrated to its current id', () => {
  const aliases = evaluateSource(
    '  // Display names this list has used before.',
    '\n  const mediaTypeStorageKey',
    'mediaTypeLabelAliases'
  );
  assert.equal(aliases['election/petition'], 'petition');
  assert.equal(aliases['award/certificate/honour/medal'], 'certificate');
});

test('profile image review recommends the first attached Portrait when the displayed hero is not a Portrait', () => {
  const people = [
    ['A', { id: 'A', mediaPaths: ['document.jpg', 'portrait-two.jpg', 'portrait-one.jpg'] }],
    ['B', { id: 'B', mediaPaths: ['portrait-current.jpg'] }],
    ['C', { id: 'C', mediaPaths: ['scanned-only.jpg', 'portrait-three.jpg'] }],
    ['D', { id: 'D', mediaPaths: ['scanned-only.jpg'] }]
  ];
  const fileNames = [
    'document.jpg', 'portrait-two.jpg', 'portrait-one.jpg', 'portrait-current.jpg',
    'scanned-only.jpg', 'portrait-three.jpg'
  ];
  const setup = `
    const fileNames = ${JSON.stringify(fileNames)};
    const files = Object.fromEntries(fileNames.map((name) => [name, { name, type: 'image/jpeg' }]));
    const people = new Map(${JSON.stringify(people)});
    const entries = fileNames.map((path) => ({ key: path, path, file: files[path] }));
    const state = {
      people,
      mediaTypes: new Map([
        ['document.jpg', 'document'],
        ['portrait-two.jpg', 'portrait'],
        ['portrait-one.jpg', 'portrait'],
        ['portrait-current.jpg', 'portrait'],
        ['scanned-only.jpg', 'unclassified'],
        ['portrait-three.jpg', 'portrait']
      ])
    };
    const current = new Map([
      ['A', { path: 'document.jpg', file: files['document.jpg'] }],
      ['B', { path: 'portrait-current.jpg', file: files['portrait-current.jpg'] }],
      ['C', null],
      ['D', { path: 'scanned-only.jpg', file: files['scanned-only.jpg'] }]
    ]);
    const getMediaLibraryEntries = () => entries;
    const sortedPeople = () => [...people.values()];
    const primaryImageFor = (person) => current.get(person.id);
    const resolveMediaFile = (path) => files[path];
    const isImageFile = () => true;
  `;
  const start = source.indexOf('  function portraitEntriesForPerson');
  const end = source.indexOf('  function openProfileImageReview', start);
  const context = vm.createContext({});
  vm.runInContext(`${setup}\n${source.slice(start, end)}\nglobalThis.result = profileImageCandidates();`, context);
  assert.deepEqual(
    Array.from(context.result, ({ person, entry, path }) => [person.id, path || entry.path]),
    [['A', 'portrait-two.jpg'], ['C', 'portrait-three.jpg']]
  );
});

test('Religious is a life event and recognizes existing Religious EVEN records', () => {
  const { lifeEventConfigFor } = evaluateSource(
    '  const lifeEventTypes = [',
    '\n  const lifeEventFields',
    '{ lifeEventConfigFor }'
  );
  const config = lifeEventConfigFor({ type: 'EVEN', detail: 'Religious' });
  assert.equal(config.label, 'Religious');
  assert.equal(config.tag, 'EVEN');
  assert.equal(config.type, 'Religious');
});

test('Naturalization uses its standard GEDCOM event tag', () => {
  const { lifeEventConfigFor } = evaluateSource(
    '  const lifeEventTypes = [',
    '\n  const lifeEventFields',
    '{ lifeEventConfigFor }'
  );
  const config = lifeEventConfigFor({ type: 'NATU' });
  assert.equal(config.key, 'NATU');
  assert.equal(config.label, 'Naturalization');
  assert.equal(config.tag, 'NATU');
});

test('hero frame renderer makes the square crop fill the underlying photo at 100 percent', () => {
  const { createHeroFrameRenderer, HERO_CROP_SIZE } = evaluateSource(
    '  const HERO_CROP_SIZE',
    '\n  // Bigger editor:',
    '{ createHeroFrameRenderer, HERO_CROP_SIZE }'
  );
  const frame = { file: 'portrait.jpg', x: 0, y: 0, scale: 1 };
  const renderer = createHeroFrameRenderer(frame);
  const hero = { style: {} };
  const helper = { style: {} };
  const scaleOf = (img) => { const parts = String(img.style.transform).split('scale('); return Number(parts[parts.length - 1].replace(')', '')); };
  renderer.paintHero(hero);
  renderer.paintHelper(helper);
  assert.equal(renderer.zoomPercent, 100);
  // Hero and editor show the same full-square crop.
  assert.equal(scaleOf(hero), 1 / HERO_CROP_SIZE);
  assert.equal(scaleOf(helper), 1 / HERO_CROP_SIZE);
  assert.equal(HERO_CROP_SIZE, 1);
  // At 100% the square fills the photo and cannot pan until it is zoomed in.
  renderer.setOffset(1, -1);
  const maxOffset = (1 - HERO_CROP_SIZE) / 2;
  assert.equal(maxOffset, 0);
  assert.ok(Math.abs(frame.x) < 1e-12);
  assert.ok(Math.abs(frame.y) < 1e-12);
  // Zooming in enlarges that travel limit; the photo edge still bounds it.
  renderer.zoomBy(1);
  renderer.setOffset(1, 0);
  assert.equal(renderer.zoomPercent, 105);
  const zoomedMax = (1.05 - HERO_CROP_SIZE) / 2;
  assert.ok(zoomedMax > maxOffset);
  assert.ok(Math.abs(frame.x - zoomedMax) < 1e-12);
  // Zooming out stops at 100%, and reset re-centres the photo.
  renderer.zoomBy(-1);
  renderer.zoomBy(-1);
  assert.equal(renderer.zoomPercent, 100);
  renderer.reset();
  assert.equal(frame.x, 0);
  assert.equal(frame.y, 0);
});
