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
  const root = path.join(__dirname, '..', 'src', 'modules');
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const constants = read('01-state.js');
  const editor = read('11-editors.js');
  const context = vm.createContext({});
  vm.runInContext(constants.slice(0, constants.indexOf('  const countryFlagAliases'))
    + read('03-gedcom-primitives.js') + read('05-gedcom-parse.js')
    + editor.slice(editor.indexOf('  const lifeEventTypes = ['), editor.indexOf('  const lifeEventFields'))
    + editor.slice(editor.indexOf('  function eventMediaLines('), editor.indexOf('  // Each "2 SOUR" citation'))
    + editor.slice(editor.indexOf('  async function saveMarriage('), editor.indexOf('  function lifeEventBlockEnd('))
    + editor.slice(editor.indexOf('  function lifeEventBlockEnd('), editor.indexOf('  async function saveLifeEvent('))
    + editor.slice(editor.indexOf('  async function saveLifeEvent('), editor.indexOf('  // ---------- Research journal editors'))
    + editor.slice(editor.indexOf('  function convertLifeEventBlock('), editor.indexOf('  function applyLifeEventConfig('))
    + editor.slice(editor.indexOf('  function lifeEventInputError('), editor.indexOf('  async function uploadLifeEventMedia(')), context);
  return context;
}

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
