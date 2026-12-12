'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const { performance } = require('node:perf_hooks');
const { webcrypto } = require('node:crypto');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', file), 'utf8');
const rendering = read('10-rendering.js'), history = read('23g-historical-events.js'), analytics = read('23c-analytics.js');
const slice = (source, start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
const person = (id, date = '1900') => ({ id, name: `Example ${id}`, events: [{ type: 'BIRT', date }], parentFamilyIds: [], spouseFamilyIds: [] });

function harness(people = [person('P')], families = [], raw = null, failWrite = false) {
  let saved = raw, writes = 0;
  const state = { people: new Map(people.map((item) => [item.id, item])), families: new Map(families.map((item) => [item.id, item])),
    sources: new Map([['S1', { id: 'S1', title: 'Synthetic source' }]]), fileName: 'family.ged' };
  const ctx = vm.createContext({ state, Blob, crypto: webcrypto, console,
    readSelection: () => saved,
    storeSelection: (key, value) => { if (failWrite) return false; writes++; saved = JSON.parse(JSON.stringify(value)); return true; },
    researchJournalTreeKey: () => state.fileName,
    eventTitle: (event) => event.type,
    historicalApprovedContext: () => [], historicalLinksFor: () => [], historicalRelevantTimeline: () => []
  });
  vm.runInContext(`const reportMonthNames = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];`
    + slice(read('00b-attachment-types.js'), 'const KINSHIP_ATTACHMENT_TYPES', 'function attachmentKindLabel(')
    + slice(rendering, '  function reportDateKey(', '  // Specific roles')
    + slice(rendering, '  let personFamilyIndex', '  function marriageEventsFor')
    + slice(analytics, 'function analyticsDateRange(', '// A place reduced')
    + slice(history, 'function historicalEventValidDate(', 'function historicalEventNormalize(')
    + read('23h-timeline.js') + read('23i-family-events.js')
    + `this.api = { familyEventNew, familyEventPreview, familyEventSave, familyEventDelete, familyEventsFor,
      familyEventsTree, familyEventImport, familyEventAnalysis, familyEventBiographyEntry,
      familyEventValidateTree, familyEventDecode, timelineFor, timelineFiltered };`, ctx);
  return { ...ctx.api, state, saved: () => saved, writes: () => writes,
    resetCache: () => vm.runInContext('familyEventStore = null; familyEventLookup = null;', ctx) };
}
function draft(api, primary = 'P', rules = {}) {
  const event = api.familyEventNew(primary); event.title = 'Synthetic family business'; event.category = 'Business';
  event.startDate = '1872'; event.sources = ['S1']; event.media = ['synthetic.png']; Object.assign(event.rules, rules);
  return event;
}

test('shared event CRUD requires reviewed participants, preserves references and survives reload without GEDCOM edits', () => {
  const people = [person('P'), person('C')], families = [{ id: 'F', husbandId: 'P', childIds: ['C'] }];
  const before = JSON.stringify([people, families]), api = harness(people, families), event = draft(api, 'P', { children: true });
  const preview = api.familyEventPreview('P', event.rules, event.primaryRole);
  assert.throws(() => api.familyEventSave(event, preview, false), /confirm/);
  assert.equal(api.writes(), 0);
  const saved = api.familyEventSave(event, preview, true);
  assert.equal(api.familyEventsTree().events.length, 1);
  assert.equal(api.familyEventsTree().links[event.id].length, 2);
  assert.equal(api.familyEventsFor('C')[0].event, api.familyEventsFor('P')[0].event, 'one shared record');
  assert.equal(api.familyEventsFor('C')[0].link.participationStatus, 'Associated');
  assert.equal(api.familyEventsFor('C')[0].link.familyEventId, saved.id);
  api.resetCache();
  assert.equal(api.familyEventsFor('C')[0].event.media[0], 'synthetic.png');
  const updated = { ...api.familyEventsTree().events[0], title: 'Edited shared event', endDate: '1900' };
  const edited = api.familyEventSave(updated, api.familyEventPreview('P', updated.rules), true, saved.modifiedDate);
  assert.equal(api.familyEventsFor('C')[0].event.title, 'Edited shared event');
  assert.throws(() => api.familyEventSave(updated, preview, true, saved.modifiedDate), /changed/);
  api.familyEventDelete(event.id, edited.modifiedDate);
  assert.equal(api.familyEventsFor('C').length, 0);
  assert.equal(api.familyEventsTree().events.length, 0);
  assert.equal(JSON.stringify([people, families]), before);
});

test('inclusion rules handle parents, partners, half siblings, children, grandchildren and unlimited generations without cycles', () => {
  const ids = ['P', 'M', 'S', 'H', 'C', 'G', 'GG'];
  const api = harness(ids.map((id) => person(id)), [
    { id: 'FP', husbandId: 'M', childIds: ['P'] }, { id: 'FH', husbandId: 'M', childIds: ['H'] },
    { id: 'FS', husbandId: 'P', wifeId: 'S', childIds: ['C'] }, { id: 'FC', husbandId: 'C', childIds: ['G'] },
    { id: 'FG', husbandId: 'G', childIds: ['GG'] }, { id: 'cycle', husbandId: 'GG', childIds: ['C'] }
  ]);
  const rules = draft(api).rules;
  for (const [name, id] of [['parents', 'M'], ['spouses', 'S'], ['siblings', 'H'], ['children', 'C'], ['grandchildren', 'G']]) {
    assert.ok(api.familyEventPreview('P', { ...rules, [name]: true }).rows.some((row) => row.personId === id));
  }
  const all = api.familyEventPreview('P', { ...rules, parents: true, spouses: true, siblings: true, allDescendants: true });
  assert.equal(all.total, 7);
  assert.equal(new Set(all.rows.map((row) => row.personId)).size, 7);
  assert.equal(all.rows.find((row) => row.personId === 'GG').relationshipType, 'Descendant');
  assert.equal(all.rows.find((row) => row.personId === 'GG').participationStatus, 'Associated');
  const excluded = api.familyEventPreview('P', { ...rules, allDescendants: true, excludedIds: ['C'], manualIds: ['H'] });
  assert.ok(!excluded.rows.some((row) => row.personId === 'C'));
  assert.ok(excluded.rows.some((row) => row.personId === 'GG'), 'excluding a person does not invent a branch exclusion');
  assert.throws(() => api.familyEventPreview('P', { ...rules, excludedIds: ['P'] }), /primary person/);
});

test('primary card images persist and export with the shared event; legacy records and invalid selections remain safe', () => {
  const api = harness(), event = draft(api);
  event.primaryImage = 'synthetic.png';
  const saved = api.familyEventSave(event, api.familyEventPreview('P', event.rules), true);
  api.resetCache();
  assert.equal(api.familyEventsFor('P')[0].event.primaryImage, 'synthetic.png');
  const backup = { app: 'Kinship Atlas Family Events', version: 1, tree: JSON.parse(JSON.stringify(api.familyEventsTree())) };
  const imported = harness(); imported.familyEventImport(backup, true);
  assert.equal(imported.familyEventsFor('P')[0].event.primaryImage, 'synthetic.png');
  const legacy = JSON.parse(JSON.stringify(backup.tree)); delete legacy.events[0].primaryImage;
  assert.equal(api.familyEventValidateTree(legacy).events[0].primaryImage, '', 'old records do not silently select an image');
  const before = JSON.stringify(api.saved());
  for (const invalid of [
    { ...saved, primaryImage: 'unlinked.png' },
    { ...saved, media: ['document.pdf'], primaryImage: 'document.pdf' },
    { ...saved, media: ['scan.tiff'], primaryImage: 'scan.tiff' }
  ]) assert.throws(() => api.familyEventSave(invalid, api.familyEventPreview('P', invalid.rules), true, saved.modifiedDate), /linked, browser-displayable image/);
  assert.equal(JSON.stringify(api.saved()), before);
  const cleared = { ...saved, media: [], primaryImage: '' };
  api.familyEventSave(cleared, api.familyEventPreview('P', cleared.rules), true, saved.modifiedDate);
  assert.equal(api.familyEventsFor('P')[0].event.primaryImage, '');
});

test('imports are confirmed and atomic; conflicts, corruption, failed saves and stale previews do not lose existing records', () => {
  const api = harness(), event = draft(api), preview = api.familyEventPreview('P', event.rules);
  api.familyEventSave(event, preview, true);
  const backup = { app: 'Kinship Atlas Family Events', version: 1, tree: api.familyEventsTree() };
  const before = JSON.stringify(api.saved());
  assert.throws(() => api.familyEventImport(backup), /confirm/);
  assert.throws(() => api.familyEventImport(backup, true), /existing event IDs/);
  const bad = JSON.parse(JSON.stringify(backup)); bad.tree.events[0].id = 'fe-new'; bad.tree.links = { 'fe-new': [['P', 999, 0]] };
  assert.throws(() => api.familyEventImport(bad, true), /Invalid participant/);
  assert.equal(JSON.stringify(api.saved()), before);
  const crossTreeDraft = draft(api), crossTreePreview = api.familyEventPreview('P', crossTreeDraft.rules);
  api.state.fileName = 'imported.ged';
  assert.throws(() => api.familyEventSave(crossTreeDraft, crossTreePreview, true), /stale/);
  api.familyEventImport(backup, true);
  assert.equal(api.familyEventsTree().events.length, 1);
  api.state.fileName = 'family.ged';
  assert.equal(api.familyEventsTree().events.length, 1, 'tree repositories stay separate');
  const failed = harness([person('P')], [], null, true), failureEvent = draft(failed);
  assert.throws(() => failed.familyEventSave(failureEvent, failed.familyEventPreview('P', failureEvent.rules), true), /could not be saved/);
  assert.equal(failed.saved(), null);
  const corrupt = harness([person('P')], [], { version: 1, updatedAt: 1, trees: { 'family.ged': { events: [], links: {}, categories: [] } } });
  assert.throws(() => corrupt.familyEventsTree(), /categories are missing/);
  assert.equal(corrupt.writes(), 0);
  const changed = draft(api);
  const stale = api.familyEventPreview('P', changed.rules);
  api.state.families = new Map();
  assert.throws(() => api.familyEventSave(changed, stale, true), /stale/);
});

test('refreshes timestamp new participant links and keep primary metadata aligned; invalid imports preserve storage', () => {
  const api = harness([person('P'), person('C')], [{ id: 'F', husbandId: 'P', childIds: ['C'] }]);
  const event = draft(api); event.createdDate = event.modifiedDate = '2000-01-01T00:00:00.000Z';
  const original = api.familyEventSave(event, api.familyEventPreview('P', event.rules), true);
  const updated = { ...original, primaryRole: 'Owner', rules: { ...original.rules, children: true } };
  const changed = api.familyEventSave(updated, api.familyEventPreview('P', updated.rules, 'Owner'), true, original.modifiedDate);
  assert.equal(api.familyEventsFor('C')[0].link.createdDate, changed.modifiedDate);
  assert.equal(api.familyEventsFor('P')[0].link.modifiedDate, changed.modifiedDate);
  const invalid = JSON.parse(JSON.stringify(api.familyEventsTree())); invalid.events[0].primaryRole = 'Founder';
  assert.throws(() => api.familyEventValidateTree(invalid), /Primary person role/);
  assert.equal(api.familyEventsFor('P')[0].link.relationshipType, 'Owner');
});

test('date precision, analysis and shared Timeline filters stay distinct from personal events and personal participation', () => {
  const api = harness([person('P', '1900'), person('C', '1930')], [{ id: 'F', husbandId: 'P', childIds: ['C'] }]);
  const event = draft(api, 'P', { children: true }); event.startDate = '1900-12'; event.endDate = '1900';
  api.familyEventSave(event, api.familyEventPreview('P', event.rules), true);
  const entry = api.familyEventsFor('C')[0];
  const prose = api.familyEventBiographyEntry(entry.event, entry.link);
  assert.match(prose.text, /before the recorded birth/);
  assert.match(prose.text, /does not establish personal participation or inherited influence/);
  const model = api.timelineFor(api.state.people.get('C'));
  const options = { filter: 'shared-family', roles: new Set(), scale: 'all', anchor: 1900 };
  assert.equal(api.timelineFiltered(model, options).length, 1);
  assert.equal(api.timelineFiltered(model, { ...options, showFamilyEvents: false }).length, 0);
  assert.equal(api.timelineFiltered(model, { ...options, filter: 'life' }).length, 1);
  const analysis = api.familyEventAnalysis();
  assert.equal(analysis.total, 1); assert.equal(analysis.linkedPeople, 2); assert.equal(analysis.average, 2);
  assert.equal(analysis.missingSources, 0); assert.equal(analysis.categories.get('Business'), 1);
});

test('100,000-person descendant snapshots are iterative, compact and indexed without render-time tree traversal', (t) => {
  const people = Array.from({ length: 100000 }, (_, i) => person(`P${i}`));
  const families = Array.from({ length: 99999 }, (_, i) => ({ id: `F${i}`, husbandId: `P${i}`, childIds: [`P${i + 1}`] }));
  const api = harness(people, families), event = draft(api, 'P0', { allDescendants: true });
  api.state.people.values = () => { throw new Error('Full people traversal'); };
  const start = performance.now(), preview = api.familyEventPreview('P0', event.rules);
  const expanded = performance.now() - start;
  assert.equal(preview.total, 100000); assert.equal(preview.generations, 100000);
  assert.ok(expanded < 4000, `Expansion took ${expanded.toFixed(1)}ms`);
  api.familyEventSave(event, preview, true);
  const bytes = Buffer.byteLength(JSON.stringify(api.saved()));
  assert.ok(bytes < 5 * 1024 * 1024);
  api.state.families.values = () => { throw new Error('Descendant recalculation during lookup'); };
  const first = api.familyEventsFor('P99999'); assert.equal(first.length, 1);
  const cachedStart = performance.now();
  for (let i = 0; i < 1000; i++) assert.equal(api.familyEventsFor('P99999')[0].event, first[0].event);
  const elapsed = performance.now() - cachedStart;
  assert.ok(elapsed < 500, `1000 indexed reads took ${elapsed.toFixed(1)}ms`);
  t.diagnostic(`100,000 people/generations: expansion ${expanded.toFixed(1)}ms; snapshot ${(bytes / 1024 / 1024).toFixed(2)}MB; 1000 indexed reads ${elapsed.toFixed(1)}ms.`);
});

test('shared attachments can be saved at the selected folder root without creating a person folder', async () => {
  const source = read('09-selections.js');
  const storeSource = slice(source, '  async function storeMediaFile(', '  async function saveUploadedMedia(');
  const file = { name: 'shared.pdf', type: 'application/pdf' }, writes = [], indexed = [];
  const directory = { name: 'Synthetic Media', getFileHandle: async (name, options) => {
    assert.equal(name, file.name); assert.equal(options.create, true);
    return { createWritable: async () => ({ write: async (value) => writes.push(value), close: async () => {} }), getFile: async () => file };
  } };
  const context = vm.createContext({ uniqueMediaFileName: async (folder, name) => name,
    mediaPersonDirectory: async () => { throw new Error('Shared uploads must not create person folders'); },
    addFileToMediaIndex: (value, path) => indexed.push({ value, path }) });
  vm.runInContext(`${storeSource}\nthis.save = storeMediaFile;`, context);
  assert.equal(await context.save(file, 'folder', directory, ''), 'shared.pdf');
  assert.equal(writes[0], file); assert.equal(indexed[0].path, 'shared.pdf');
});
