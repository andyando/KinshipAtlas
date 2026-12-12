'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', '23g-historical-events.js'), 'utf8');
const analytics = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', '23c-analytics.js'), 'utf8');
const dateRange = analytics.slice(analytics.indexOf('function analyticsDateRange('), analytics.indexOf('// A place reduced'));
const constants = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', '01-state.js'), 'utf8');
const flagAliases = constants.slice(constants.indexOf('  const countryFlagAliases'), constants.indexOf('  const state ='));
const shared = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', '07-public-records.js'), 'utf8');
const flagHelper = shared.slice(shared.indexOf('  function countryFlagForPlace('), shared.indexOf('  function initials('));
const attachmentTypes = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', '00b-attachment-types.js'), 'utf8');

function harness(initial = null, initialLinks = null) {
  let saved = initial;
  let savedLinks = initialLinks;
  let linkReads = 0;
  let fail = false;
  let tree = 'example.ged';
  const context = vm.createContext({
    state: { people: new Map([['I1', { id: 'I1' }]]) },
    helperSelections: null,
    researchJournalTreeKey: () => tree,
    readSelection: (key) => {
      if (key === 'kinship-atlas:historical-links:v1') { linkReads++; return savedLinks; }
      return saved;
    },
    storeSelection: (key, value) => {
      if (fail) return false;
      if (key === 'kinship-atlas:historical-links:v1') savedLinks = JSON.parse(JSON.stringify(value));
      else saved = JSON.parse(JSON.stringify(value));
      return true;
    },
    console, URL, Blob, window: {}
  });
  vm.runInContext(`${attachmentTypes}\n${flagAliases}\n${flagHelper}\n${dateRange}\n${source}\nglobalThis.repo = { list: historicalEventsList, save: historicalEventSave, delete: historicalEventDelete, sources: historicalSourcesList, saveSource: historicalSourceSave, deleteSource: historicalSourceDelete, export: historicalEventsExport, import: historicalEventsImport, links: historicalLinksFor, saveLink: historicalLinkSave, deleteLink: historicalLinkDelete, approved: historicalApprovedContext, analysis: historicalEventAnalysis, shared: historicalSharedFamilyContext, timeline: historicalRelevantTimeline };`, context);
  return { repo: context.repo, stored: () => saved, failWrites: () => { fail = true; }, setTree: (value) => { tree = value; }, setHelper: (value) => { context.helperSelections = value; }, setPeople: (people) => { context.state.people = people; }, linkReads: () => linkReads };
}

test('historical attachments survive saving, reload and export without changing citations or approvals', () => {
  const h = harness(), event = h.repo.list().find((item) => item.id === 'german-unification');
  const citations = JSON.stringify(event.citations);
  h.repo.save({ ...event, media: ['synthetic.png', 'records/synthetic.pdf'] });
  const restored = harness(h.stored()).repo.list().find((item) => item.id === event.id);
  assert.deepEqual([...restored.media], ['synthetic.png', 'records/synthetic.pdf']);
  assert.equal(JSON.stringify(restored.citations), citations);
  assert.equal(h.repo.approved('I1').length, 0);
  assert.equal(h.repo.export().events.find((item) => item.id === event.id).media.length, 2);
  assert.throws(() => h.repo.save({ ...event, media: [42] }), /media must be a list/);
});

test('historical primary card images persist only as linked displayable images', () => {
  const h = harness(), event = h.repo.list().find((item) => item.id === 'german-unification');
  assert.equal(event.primaryImage, '', 'existing records have no primary card image');
  const citations = JSON.stringify(event.citations);
  h.repo.save({ ...event, media: ['synthetic.png', 'records/synthetic.pdf'], primaryImage: 'synthetic.png' });
  const restored = harness(h.stored()).repo.list().find((item) => item.id === event.id);
  assert.equal(restored.primaryImage, 'synthetic.png');
  assert.equal(JSON.stringify(restored.citations), citations);
  assert.equal(h.repo.export().events.find((item) => item.id === event.id).primaryImage, 'synthetic.png');
  const imported = harness();
  imported.repo.import({ version: 1, events: [{ id: 'imported-event', title: 'Imported event', media: ['photo.jpg'], primaryImage: 'photo.jpg' }], sources: [] });
  assert.equal(imported.repo.list().find((item) => item.id === 'imported-event').primaryImage, 'photo.jpg');
  for (const primaryImage of ['records/synthetic.pdf', 'unlinked.png']) {
    assert.throws(() => h.repo.save({ ...event, media: ['synthetic.png', 'records/synthetic.pdf'], primaryImage }), /linked, browser-displayable image/);
  }
  assert.throws(() => h.repo.save({ ...event, media: ['scan.tif'], primaryImage: 'scan.tif' }), /linked, browser-displayable image/);
  assert.equal(harness(h.stored()).repo.list().find((item) => item.id === event.id).primaryImage, 'synthetic.png', 'rejected saves keep the previous image');
});

test('new Boer War and Königsberg events retain sourced precision and historical geography', () => {
  const h = harness();
  const war = h.repo.list().find((event) => event.id === 'second-boer-war');
  assert.equal(war.startDate, '1899-10-11');
  assert.equal(war.endDate, '1902-05-31');
  assert.equal(war.region, 'Southern Africa');
  assert.equal(war.country, '', 'regional evidence is not converted to a modern country');
  const pogrom = h.repo.list().find((event) => event.id === 'konigsberg-november-pogrom-1938');
  assert.equal(pogrom.startDate, '1938-11');
  assert.equal(pogrom.endDate, '1938-11');
  assert.equal(pogrom.stateProvince, 'East Prussia');
  assert.equal(pogrom.country, 'Germany');
  const sources = new Set(h.repo.sources().map((source) => source.id));
  assert.ok([...war.citations, ...pogrom.citations].every((citation) => sources.has(citation.sourceId)));
});

test('East Prussia and Versailles events preserve supplied dates, significance and source links', () => {
  const h = harness();
  const events = h.repo.list();
  const cases = [
    ['russian-invasion-east-prussia-1914', '1914-08', '', false],
    ['treaty-of-versailles-1919', '1919-06-28', '', true],
    ['east-prussian-evacuation-1944', '1944', '1945', false],
    ['siege-of-konigsberg-1945', '1945-04-06', '1945-04-09', false],
    ['soviet-annexation-northern-east-prussia', '1945', '1946', false],
    ['expulsion-germans-east-prussia', '1945', '1950', false]
  ];
  const sources = new Map(h.repo.sources().map((source) => [source.id, source]));
  for (const [id, start, end, significant] of cases) {
    const event = events.find((item) => item.id === id);
    assert.ok(event, `${id} exists`);
    assert.equal(event.startDate, start);
    assert.equal(event.endDate, end);
    assert.equal(event.worldwideSignificant, significant);
    assert.ok(event.citations.every((citation) => sources.has(citation.sourceId)));
    assert.ok(event.citations.some((citation) => sources.get(citation.sourceId).url.startsWith('https://en.wikipedia.org/')));
    assert.ok(event.country.includes('Germany'));
  }
  assert.equal(sources.get('wikipedia-russian-invasion-east-prussia').url, 'https://en.wikipedia.org/wiki/Russian_invasion_of_East_Prussia_(1914)');
  assert.ok(events.find((item) => item.id === 'expulsion-germans-east-prussia').citations.every((citation) =>
    !citation.fields.includes('startDate') && !citation.fields.includes('endDate')));
  assert.equal(events.find((item) => item.id === 'treaty-of-versailles-1919').city, 'Versailles');
});

test('East Prussia and Versailles timeline suggestions use supported boundaries and country targets', () => {
  const h = harness();
  const ids = [
    'russian-invasion-east-prussia-1914', 'treaty-of-versailles-1919',
    'east-prussian-evacuation-1944', 'siege-of-konigsberg-1945',
    'soviet-annexation-northern-east-prussia', 'expulsion-germans-east-prussia'
  ];
  const person = (place, birth = '1900', death = '1960') => ({ id: 'I1', events: [
    { type: 'BIRT', date: birth, place }, { type: 'DEAT', date: death }
  ] });
  for (const place of ['East Prussia', 'Preussen', 'Germany', 'Russian Empire', 'Russia']) {
    const rows = h.repo.timeline(person(`Example town, ${place}`)).filter((row) => ids.includes(row.event.id));
    assert.deepEqual(Array.from(rows, (row) => `${row.event.id}:${row.boundary}`), [
      'russian-invasion-east-prussia-1914:start', 'treaty-of-versailles-1919:start',
      'east-prussian-evacuation-1944:end', 'soviet-annexation-northern-east-prussia:start',
      'siege-of-konigsberg-1945:end'
    ], place);
    assert.ok(rows.every((row) => row.status === 'suggested' && row.sourceIds.some((id) => id.startsWith('wikipedia-'))));
  }
  for (const place of ['Poland', 'Lithuania', 'Soviet Union']) {
    const rows = h.repo.timeline(person(place));
    assert.ok(rows.some((row) => row.event.id === 'east-prussian-evacuation-1944'), place);
    assert.ok(rows.some((row) => row.event.id === 'soviet-annexation-northern-east-prussia'), place);
    assert.equal(rows.some((row) => row.event.id === 'siege-of-konigsberg-1945'), place === 'Soviet Union', place);
  }
  const elsewhere = h.repo.timeline(person('Australia'));
  assert.ok(elsewhere.some((row) => row.event.id === 'treaty-of-versailles-1919'));
  assert.ok(!elsewhere.some((row) => row.event.id === 'russian-invasion-east-prussia-1914'));
  assert.ok(!h.repo.timeline(person('Prussia', '1951', '1960')).some((row) => ids.includes(row.event.id)));
  assert.equal(h.repo.links('I1').length, 0, 'suggestions do not assert personal participation');
});

test('COVID-19 pandemic has a sourced worldwide start and no asserted end', () => {
  const h = harness();
  const event = h.repo.list().find((item) => item.id === 'covid-19-pandemic');
  assert.equal(event.startDate, '2019-12');
  assert.equal(event.endDate, '');
  assert.equal(event.worldwideSignificant, true);
  const citation = event.citations.find((item) => item.fields.includes('startDate'));
  assert.equal(h.repo.sources().find((item) => item.id === citation.sourceId).url, 'https://en.wikipedia.org/wiki/COVID-19_pandemic');
  assert.match(citation.notes, /11 March 2020/);
  const person = (death) => ({ id: 'I1', events: [
    { type: 'BIRT', date: '1980', place: 'Exampleland' }, { type: 'DEAT', date: death }
  ] });
  const rows = h.repo.timeline(person('2021')).filter((row) => row.event.id === event.id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'suggested');
  assert.ok(rows[0].sourceIds.includes(citation.sourceId));
  assert.ok(!h.repo.timeline(person('2018')).some((row) => row.event.id === event.id));
  assert.equal(h.repo.links('I1').length, 0);
});

test('supplied events retain their dates and distinguish checked fields from unsourced claims', () => {
  const events = harness().repo.list();
  const event = events.find((item) => item.id === 'global-industrial-revolution');
  assert.equal(event.startDate, '1760-01-01');
  assert.equal(event.endDate, '1840-12-31');
  assert.equal(event.description, 'Transition from agrarian economies to industrial manufacturing.');
  assert.deepEqual([...event.defaultImpactCommentary], ['Employment changes', 'Urban migration', 'Occupational transitions']);
  assert.equal(event.createdBy, '');
  assert.equal(event.historicalSignificance, '');
  assert.equal(event.citations[0].fields.includes('startDate'), false);
  const federation = events.find((item) => item.id === 'federation-australia');
  assert.equal(federation.citations[0].sourceId, 'nma-federation');
  assert.deepEqual([...federation.citations[0].fields], ['title', 'startDate', 'endDate', 'country']);
});

test('new sourced events retain supported dates, locations and citation references', () => {
  const h = harness();
  const events = h.repo.list();
  const normandy = events.find((item) => item.id === 'normandy-landings-1944');
  assert.equal(normandy.startDate, '1944-06-06');
  assert.equal(normandy.endDate, '');
  assert.equal(normandy.country, 'France');
  assert.equal(normandy.region, 'Normandy');
  assert.equal(h.repo.sources().find((item) => item.id === normandy.citations[0].sourceId).publisher, 'United States Holocaust Memorial Museum');
  const eureka = events.find((item) => item.id === 'eureka-stockade-attack');
  assert.equal(eureka.country, '');
  assert.equal(eureka.city, 'Ballarat');
  assert.equal(events.find((item) => item.id === 'australian-gold-rush').citations[0].fields.includes('startDate'), false);
  const sevenYearsWar = events.find((item) => item.id === 'seven-years-war');
  assert.equal(sevenYearsWar.startDate, '1756');
  assert.equal(sevenYearsWar.endDate, '1763');
  assert.ok(sevenYearsWar.citations[0].fields.includes('region'));
  const flu = events.find((item) => item.id === 'spanish-flu');
  assert.equal(flu.startDate, '1918-01-01');
  assert.equal(flu.citations[0].conflicts.find((item) => item.field === 'startDate').value, '1918-02');
  assert.equal(flu.citations[0].conflicts.find((item) => item.field === 'description').value, 'The pandemic began during World War I.');
});

test('new historical evidence retains source precision, place and source-specific qualifications', () => {
  const h = harness();
  const events = h.repo.list();
  const sources = new Set(h.repo.sources().map((source) => source.id));
  assert.equal(new Set(events.map((event) => event.id)).size, events.length);
  for (const id of [
    'poland-first-partition', 'netherlands-french-control', 'waitangi-first-signing',
    'canadian-confederation-1867', 'nz-electoral-act-1893', 'south-australia-suffrage-1894',
    'australia-immigration-restriction-act', 'new-zealand-dominion-status',
    'union-south-africa-1910', 'warsaw-uprising-1944'
  ]) {
    const event = events.find((item) => item.id === id);
    assert.ok(event, `${id} exists`);
    assert.ok(event.citations.some((citation) => sources.has(citation.sourceId) && citation.fields.includes('startDate')));
  }
  const partition = events.find((event) => event.id === 'poland-first-partition');
  assert.equal(partition.startDate, '1772');
  assert.equal(partition.country, '');
  assert.equal(partition.region, 'Poland');
  const suffrage = events.find((event) => event.id === 'south-australia-suffrage-1894');
  assert.equal(suffrage.startDate, '1894-12-18');
  assert.match(suffrage.title, /passed/);
  const treaty = events.find((event) => event.id === 'waitangi-first-signing');
  assert.match(treaty.citations[0].notes, /texts differ/);
  const uprising = events.find((event) => event.id === 'warsaw-uprising-1944');
  assert.equal(uprising.startDate, '1944-08-01');
  assert.equal(uprising.endDate, '1944-10-05');
  assert.equal(uprising.city, 'Warsaw');
});

test('repository edits and deletions survive reloading without modifying starter records', () => {
  const first = harness();
  const input = {
    id: 'example-event', title: 'Example event', startDate: '1900-01-01', endDate: '1900-12-31',
    scope: 'Region', country: 'Example country', stateProvince: 'Example state', region: 'Example region',
    city: 'Example city', category: 'Settlement', impactTypes: ['Migration'], defaultImpactCommentary: ['Possible effect'],
    historicalSignificance: 'Example significance', tags: ['example'], createdBy: 'Example researcher',
    createdDate: '2026-01-01', modifiedDate: '2026-01-02'
  };
  first.repo.save(input);
  first.repo.delete('world-war-i');
  const second = harness(first.stored());
  const event = second.repo.list().find((item) => item.id === 'example-event');
  for (const [field, value] of Object.entries(input)) assert.deepEqual(JSON.parse(JSON.stringify(event[field])), value);
  assert.equal(second.repo.list().some((item) => item.id === 'world-war-i'), false);
  assert.equal(harness().repo.list().some((item) => item.id === 'world-war-i'), true);
  second.repo.save({ id: 'world-war-i', title: 'Edited example' });
  assert.equal(harness(second.stored()).repo.list().find((item) => item.id === 'world-war-i').title, 'Edited example');
});

test('invalid input, corrupt storage, and failed writes surface errors without discarding data', () => {
  const h = harness();
  assert.throws(() => h.repo.save({ id: 'invalid-event', title: 'Example', startDate: '1900-02-29' }), /valid YYYY/);
  assert.throws(() => h.repo.save({ id: 'invalid-event', title: 'Example', startDate: '1901-01-01', endDate: '1900-01-01' }), /precedes/);
  assert.throws(() => h.repo.delete('unknown'), /not found/);
  h.repo.save({ id: 'example-event', title: 'Saved' });
  const before = JSON.stringify(h.stored());
  h.failWrites();
  assert.throws(() => h.repo.save({ id: 'example-event', title: 'Changed' }), /could not be saved/);
  assert.throws(() => h.repo.delete('example-event'), /could not be deleted/);
  assert.equal(JSON.stringify(h.stored()), before);
  assert.throws(() => harness({ version: 2, overrides: {}, deletedIds: [] }).repo.list(), /invalid/);
});

test('historical dates preserve year and month precision and compare possible ranges', () => {
  const h = harness();
  h.repo.save({ id: 'partial-event', title: 'Partial event', startDate: '1900-02', endDate: '1900' });
  const event = harness(h.stored()).repo.list().find((item) => item.id === 'partial-event');
  assert.equal(event.startDate, '1900-02');
  assert.equal(event.endDate, '1900');
  assert.throws(() => h.repo.save({ id: 'bad-date', title: 'Bad date', startDate: '1900-13' }), /valid YYYY/);
  assert.throws(() => h.repo.save({ id: 'bad-range', title: 'Bad range', startDate: '1900-02', endDate: '1900-01' }), /precedes/);
});

test('sources and field-specific citations persist without deleting referenced evidence', () => {
  const first = harness();
  first.repo.saveSource({ id: 'example-source', title: 'Example source', author: 'Example author',
    publisher: 'Example publisher', url: 'https://example.test/record', referenceId: 'A1', accessDate: '2026-01-02' });
  first.repo.save({ id: 'example-event', title: 'Example event', citations: [
    { sourceId: 'example-source', fields: ['title', 'startDate'], notes: 'Example evidence.',
      conflicts: [{ field: 'endDate', value: '1901', notes: 'Another reported year.' }] },
    { sourceId: 'nma-federation', fields: [], notes: 'Further reading only.' }
  ] });
  const second = harness(first.stored());
  assert.equal(second.repo.sources().find((item) => item.id === 'example-source').referenceId, 'A1');
  assert.equal(second.repo.list().find((item) => item.id === 'example-event').citations.length, 2);
  assert.equal(second.repo.list().find((item) => item.id === 'example-event').citations[0].conflicts[0].value, '1901');
  assert.throws(() => second.repo.deleteSource('example-source'), /still cited/);
  assert.throws(() => second.repo.save({ id: 'bad', title: 'Bad', citations: [{ sourceId: 'missing', fields: [] }] }), /unknown source/);
  assert.throws(() => second.repo.saveSource({ id: 'bad', title: 'Bad', url: 'javascript:alert(1)' }), /HTTP or HTTPS/);
  second.repo.delete('example-event');
  second.repo.deleteSource('example-source');
  assert.equal(harness(second.stored()).repo.sources().some((item) => item.id === 'example-source'), false);
});

test('historical JSON import is atomic and refuses conflicting IDs', () => {
  const first = harness();
  first.repo.saveSource({ id: 'example-source', title: 'Example source' });
  first.repo.save({ id: 'example-event', title: 'Example event', startDate: '1900', citations: [{ sourceId: 'example-source', fields: ['startDate'] }] });
  const exported = JSON.parse(JSON.stringify(first.repo.export()));
  const second = harness();
  assert.equal(second.repo.import(exported), 1);
  assert.equal(second.repo.list().find((item) => item.id === 'example-event').startDate, '1900');
  assert.equal(second.repo.import(exported), 0);
  const before = JSON.stringify(second.stored());
  exported.events.push({ id: 'another-event', title: 'New', citations: [{ sourceId: 'missing', fields: [] }] });
  assert.throws(() => second.repo.import(exported), /unavailable source/);
  assert.equal(JSON.stringify(second.stored()), before);
  exported.events.pop();
  exported.events.find((event) => event.id === 'example-event').title = 'Conflicting';
  assert.throws(() => second.repo.import(exported), /different content/);
  assert.equal(JSON.stringify(second.stored()), before);
});

test('historical links are per tree and require explicit approval', () => {
  const h = harness();
  const link = { id: 'link-1', personId: 'I1', eventId: 'german-unification', status: 'suggested',
    commentary: 'May have influenced migration.', researchNotes: 'Investigate.', journalIds: [], hypothesisIds: [] };
  assert.throws(() => h.repo.saveLink({ ...link, status: 'approved' }), /begin as suggested/);
  h.repo.saveLink(link);
  assert.equal(h.repo.approved('I1').length, 0);
  assert.throws(() => h.repo.saveLink({ ...link, id: 'other' }), /already has a link/);
  h.repo.saveLink({ ...link, status: 'approved' });
  assert.equal(h.repo.approved('I1')[0].link.commentary, link.commentary);
  assert.throws(() => h.repo.delete('german-unification'), /linked to a person/);
  h.setTree('another.ged');
  assert.equal(h.repo.links('I1').length, 0);
  h.setTree('example.ged');
  h.repo.saveLink({ ...link, status: 'hidden' });
  assert.equal(h.repo.approved('I1').length, 0);
  h.failWrites();
  assert.throws(() => h.repo.saveLink({ ...link, status: 'approved' }), /could not be saved/);
  assert.equal(h.repo.links('I1')[0].status, 'hidden');
});

test('historical links preserve explicitly chosen life periods and hypothesis relationships', () => {
  const h = harness();
  const link = { id: 'link-1', personId: 'I1', eventId: 'german-unification', status: 'suggested',
    commentary: '', researchNotes: '', journalIds: [], hypothesisIds: ['H1', 'H2'],
    periods: ['occupation', 'migration'], hypothesisRelations: { H1: 'supporting', H2: 'contradicting' } };
  h.repo.saveLink(link);
  assert.deepEqual(JSON.parse(JSON.stringify(h.repo.links('I1')[0].hypothesisRelations)), link.hypothesisRelations);
  assert.deepEqual([...h.repo.links('I1')[0].periods], link.periods);
  assert.throws(() => h.repo.saveLink({ ...link, periods: ['unknown'] }), /invalid/);
  assert.throws(() => h.repo.saveLink({ ...link, hypothesisRelations: { H1: 'proved' } }), /invalid/);
  assert.throws(() => h.repo.saveLink({ ...link, hypothesisRelations: { missing: 'supporting' } }), /invalid/);
  assert.equal(h.repo.approved('I1').length, 0);
});

test('historical timeline uses source-checked boundaries, literal countries and recorded migration', () => {
  const h = harness();
  const person = { id: 'I1', events: [
    { type: 'BIRT', date: '1880', place: 'Berlin, Germany' },
    { type: 'RESI', date: '1890', place: 'Paris, France' },
    { type: 'RESI', date: '1900', place: 'Sydney, Australia' },
    { type: 'IMMI', date: '1900', place: 'Sydney, Australia' },
    { type: 'DEAT', date: '1950' }
  ] };
  const rows = h.repo.timeline(person);
  const labels = rows.map((row) => `${row.event.id}:${row.boundary}`);
  assert.ok(labels.includes('world-war-i:start'));
  assert.ok(labels.includes('world-war-i:end'));
  assert.ok(labels.includes('world-war-ii:start'));
  assert.ok(labels.includes('world-war-ii:end'));
  assert.ok(labels.includes('federation-australia:date'));
  assert.ok(!labels.includes('german-unification:date'), 'an event before birth is excluded');
  assert.ok(!labels.includes('france-armistice-1940:start'), 'a residence alone does not establish a migration period');
  assert.ok(rows.every((row) => row.status === 'suggested'));
  assert.equal(h.repo.links('I1').length, 0, 'matching never creates or approves links');
  const secondWar = h.repo.list().find((event) => event.id === 'world-war-ii');
  h.repo.save({ ...secondWar, worldwideSignificant: false });
  assert.ok(!h.repo.timeline(person).some((row) => row.event.id === 'world-war-ii'), 'worldwide significance can be turned off');
  h.repo.save({ ...secondWar, worldwideSignificant: true });
  assert.ok(h.repo.timeline(person).some((row) => row.event.id === 'world-war-ii'), 'worldwide significance can be restored');
  h.repo.saveLink({ id: 'link-1', personId: 'I1', eventId: 'world-war-i', status: 'suggested',
    commentary: '', researchNotes: '', journalIds: [], hypothesisIds: [] });
  h.repo.saveLink({ ...h.repo.links('I1')[0], status: 'hidden' });
  assert.ok(!h.repo.timeline(person).some((row) => row.event.id === 'world-war-i'));
  assert.deepEqual([...h.repo.timeline({ id: 'I1', events: [] })], []);
});

test('comma-separated country targets match independently while preserving conflicts and approval status', () => {
  const h = harness();
  const pogrom = h.repo.list().find((event) => event.id === 'konigsberg-november-pogrom-1938');
  h.repo.save({ ...pogrom, country: ' Germany, Prussia, France, prussia, ,',
    citations: pogrom.citations.map((citation) => ({ ...citation,
      conflicts: citation.fields.includes('country') ? [...citation.conflicts, { field: 'country', value: 'Germany' }] : citation.conflicts })) });
  const person = { id: 'I1', events: [
    { type: 'BIRT', date: '1865', place: 'Example town, Prussia' },
    { type: 'IMMI', date: '1940', place: 'France' },
    { type: 'DEAT', date: '1945' }
  ] };
  const rows = h.repo.timeline(person).filter((row) => row.event.id === pogrom.id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'suggested');
  assert.match(rows[0].reason, /researcher-defined country matching labels/);
  assert.ok(h.repo.list().find((event) => event.id === pogrom.id).citations.some((citation) =>
    citation.conflicts.some((conflict) => conflict.field === 'country')));
  assert.equal(h.repo.links('I1').length, 0);
  const onlyFrance = { id: 'I2', events: [
    { type: 'BIRT', date: '1865', place: 'Otherland' }, { type: 'IMMI', date: '1940', place: 'France' }, { type: 'DEAT', date: '1945' }
  ] };
  assert.ok(!h.repo.timeline(onlyFrance).some((row) => row.event.id === pogrom.id), 'matching country still requires its date period');
  h.repo.save({ ...h.repo.list().find((event) => event.id === pogrom.id),
    citations: [{ sourceId: 'wikipedia-konigsberg-synagogue', fields: ['startDate'], conflicts: [{ field: 'startDate', value: '1938-10' }] }] });
  assert.ok(!h.repo.timeline(person).some((row) => row.event.id === pogrom.id), 'date conflicts continue to suppress matching');
});

test('historical country matching uses the flag resolver for abbreviated Prussian birthplaces', () => {
  const h = harness();
  const event = h.repo.list().find((event) => event.id === 'konigsberg-november-pogrom-1938');
  h.repo.save({ ...event, country: 'Germany, Prussia' });
  for (const birthplace of ['Example town, E.Prussia (Kalingrad)', 'Example town, East Prussia', 'Example town, Preussen']) {
    const person = { id: 'I1', events: [
      { type: 'BIRT', date: '1870', place: birthplace }, { type: 'DEAT', date: '1940', place: 'Havana, Cuba' }
    ] };
    const rows = h.repo.timeline(person).filter((row) => row.event.id === event.id);
    assert.equal(rows.length, 1, birthplace);
    assert.equal(rows[0].date, '1938-11');
    assert.equal(rows[0].status, 'suggested');
    assert.equal(h.repo.links('I1').length, 0);
  }
  h.repo.save({ ...event, country: 'Germany' });
  assert.ok(!h.repo.timeline({ id: 'I1', events: [
    { type: 'BIRT', date: '1870', place: 'Example town, E.Prussia (Kalingrad)' }, { type: 'DEAT', date: '1940', place: 'Cuba' }
  ] }).some((row) => row.event.id === event.id), 'Prussia is not converted to Germany');
  h.repo.save({ ...event, country: 'E.Prussia (Kalingrad)' });
  assert.ok(h.repo.timeline({ id: 'I1', events: [
    { type: 'BIRT', date: '1870', place: 'Prussia' }, { type: 'DEAT', date: '1940', place: 'Cuba' }
  ] }).some((row) => row.event.id === event.id), 'matching targets use the same normalization');
});

test('migration periods include open bounds, departures, repeat arrivals and partial dates', () => {
  const h = harness();
  for (const [id, year, country] of [
    ['birth-country', '1870', 'Exampleland'], ['before-arrival', '1849', 'Otherland'],
    ['arrival-year', '1850', 'Otherland'], ['departure-year', '1860', 'Otherland'],
    ['between-visits', '1865', 'Otherland'], ['return-year', '1870', 'Otherland'],
    ['after-departure', '1881', 'Otherland'], ['departure-only-before', '1855', 'Thirdland'],
    ['departure-only-after', '1865', 'Thirdland'], ['undated-other', '1870', 'Unknownland']
  ]) {
    h.repo.save({ id, title: id, startDate: year, country,
      citations: [{ sourceId: 'nma-federation', fields: ['country', 'startDate'] }] });
  }
  const person = { id: 'I1', events: [
    { type: 'BIRT', date: '1840', place: 'Town, Exampleland' },
    { type: 'EMIG', date: '1845', place: 'Exampleland' },
    { type: 'IMMI', date: '1850', place: 'Otherland' },
    { type: 'EMIG', date: '1860', place: 'Otherland' },
    { type: 'EVEN', detail: 'Arrival', date: '1870', place: 'Otherland' },
    { type: 'EVEN', detail: 'Departure', date: '1880', place: 'Otherland' },
    { type: 'EMIG', date: '1860', place: 'Thirdland' },
    { type: 'IMMI', place: 'Unknownland' },
    { type: 'DEAT', date: '1900' }
  ] };
  const ids = new Set(h.repo.timeline(person).map((row) => row.event.id));
  for (const id of ['birth-country', 'arrival-year', 'departure-year', 'return-year', 'departure-only-before']) assert.ok(ids.has(id), id);
  for (const id of ['before-arrival', 'between-visits', 'after-departure', 'departure-only-after', 'undated-other']) assert.ok(!ids.has(id), id);
  assert.equal(h.repo.links('I1').length, 0);
});

test('death-country matches start after a dated arrival or travel, otherwise use the lifespan', () => {
  const h = harness();
  for (const year of ['1850', '1870', '1885', '1895']) h.repo.save({
    id: `death-${year}`, title: `Example ${year}`, startDate: year, country: 'Deathland',
    citations: [{ sourceId: 'nma-federation', fields: ['country', 'startDate'] }]
  });
  const birth = { type: 'BIRT', date: '1840', place: 'Birthland' };
  const death = { type: 'DEAT', date: '1900', place: 'Deathland' };
  const ids = (events) => new Set(h.repo.timeline({ id: 'I1', events: [birth, ...events, death] }).map((row) => row.event.id));
  const travel = ids([
    { type: 'EVEN', detail: 'Travel', date: '1870', place: 'Deathland' },
    { type: 'EMIG', date: '1880', place: 'Deathland' },
    { type: 'IMMI', date: '1890', place: 'Deathland' }
  ]);
  assert.ok(!travel.has('death-1850'));
  assert.ok(travel.has('death-1870'));
  assert.ok(!travel.has('death-1885'));
  assert.ok(travel.has('death-1895'));
  assert.ok(ids([]).has('death-1850'), 'no arrival uses the lifespan');
  assert.ok(ids([{ type: 'IMMI', place: 'Deathland' }]).has('death-1850'), 'undated arrival uses the lifespan');
  assert.ok(!ids([{ type: 'IMMI', date: '1910', place: 'Deathland' }]).has('death-1895'), 'arrival after death is not a fallback');
  assert.ok(ids([{ type: 'IMMI', date: 'ABT 1870', place: 'Deathland' }]).has('death-1870'), 'approximate dates retain their uncertainty');
});

test('historical timeline does not use unchecked or disputed dates or infer country aliases', () => {
  const h = harness();
  const person = { id: 'I1', events: [{ type: 'BIRT', date: '1840', place: 'Example, Prussia' }, { type: 'DEAT', date: '1900' }] };
  h.repo.save({ id: 'unverified', title: 'Unverified', startDate: '1850', country: 'Prussia',
    citations: [{ sourceId: 'nma-federation', fields: ['country'] }] });
  h.repo.save({ id: 'conflicted', title: 'Conflicted', startDate: '1850', country: 'Prussia',
    citations: [{ sourceId: 'nma-federation', fields: ['country', 'startDate'], conflicts: [{ field: 'startDate', value: '1851' }] }] });
  const ids = h.repo.timeline(person).map((row) => row.event.id);
  assert.ok(!ids.includes('unverified'));
  assert.ok(!ids.includes('conflicted'));
  assert.ok(!ids.includes('german-unification'), 'Prussia is not silently treated as Germany');
});

test('historical analysis handles a 100,000-person tree without scanning its people', (t) => {
  const { performance } = require('node:perf_hooks');
  const h = harness();
  const people = new Map(Array.from({ length: 100000 }, (_, i) => [`I${i}`, {}]));
  people[Symbol.iterator] = () => { throw new Error('Analysis must not iterate the whole tree.'); };
  const events = Array.from({ length: 200 }, (_, i) => ({ id: `e${i}`, title: `Event ${i}`, country: 'Example', category: 'Example' }));
  const links = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`I${i}`, [
    { eventId: `e${i % 200}`, status: i % 2 ? 'approved' : 'suggested' }
  ]]));
  const start = performance.now();
  const result = h.repo.analysis(events, links, people);
  const elapsed = performance.now() - start;
  assert.equal(result.totalEvents, 200);
  assert.equal(result.totalPeople, 100000);
  assert.equal(result.linkedPeople, 1000);
  assert.equal(result.approvedPeople, 500);
  assert.equal(result.references.length, 200);
  t.diagnostic(`Synthetic analysis: 100,000 people, 200 events, 1,000 linked people in ${elapsed.toFixed(1)} ms.`);
});

test('historical analytics count distinct people and only approved links for event-country and theme coverage', () => {
  const h = harness();
  const events = [
    { id: 'a', title: 'Event A', country: 'Example', category: 'War', impactTypes: ['Migration'], tags: ['Migration'] },
    { id: 'b', title: 'Event B', country: 'Example', category: 'War', impactTypes: ['Migration'] }
  ];
  const links = {
    I1: [{ eventId: 'a', status: 'approved' }, { eventId: 'b', status: 'approved' }],
    I2: [{ eventId: 'a', status: 'suggested' }]
  };
  const result = h.repo.analysis(events, links, new Map([['I1', {}], ['I2', {}]]));
  assert.deepEqual(JSON.parse(JSON.stringify(result.linkedCountries)), [['Example', 1]]);
  assert.deepEqual(JSON.parse(JSON.stringify(result.linkedThemes)), [['Migration', 1]]);
  assert.deepEqual(JSON.parse(JSON.stringify(result.approvedReferences)), [['Event A', 1], ['Event B', 1]]);
  assert.deepEqual(JSON.parse(JSON.stringify(result.references)), [['Event A', 2], ['Event B', 1]]);
});

test('family summaries use distinct approved links only and report truncation', () => {
  const h = harness();
  const events = [{ id: 'a', title: 'Example event' }];
  const families = new Map([
    ['F1', { husbandId: 'I1', wifeId: 'I2', childIds: ['I2', 'I3'] }],
    ['F2', { husbandId: 'I1', wifeId: 'I2', childIds: [] }]
  ]);
  const links = {
    I1: [{ eventId: 'a', status: 'approved', commentary: 'Researcher note.' }],
    I2: [{ eventId: 'a', status: 'approved', commentary: '' }],
    I3: [{ eventId: 'a', status: 'suggested', commentary: 'Not approved.' }]
  };
  const result = h.repo.shared(families, links, new Map([['I1', {}], ['I2', {}], ['I3', {}]]), events, 1);
  assert.equal(result.truncated, true);
  assert.equal(result.results[0].familyId, 'F1');
  assert.equal(result.results[0].count, 2);
  assert.deepEqual([...result.results[0].commentary], ['Researcher note.']);
});

test('historical link lookup is cached and indexed in a 100,000-person tree', (t) => {
  const { performance } = require('node:perf_hooks');
  const people = new Map(Array.from({ length: 100000 }, (_, i) => [`I${i}`, {}]));
  const personLinks = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`I${i}`, [{
    id: `link-${i}`, personId: `I${i}`, eventId: 'german-unification', status: 'suggested',
    commentary: '', researchNotes: '', journalIds: [], hypothesisIds: []
  }]]));
  const h = harness(null, { version: 1, trees: { 'example.ged': personLinks } });
  h.setPeople(people);
  const start = performance.now();
  for (let i = 0; i < 10000; i++) assert.equal(h.repo.links('I500').length, 1);
  const elapsed = performance.now() - start;
  assert.equal(h.linkReads(), 1);
  assert.equal(h.repo.links('I99999').length, 0);
  t.diagnostic(`Synthetic lookup: 10,000 indexed reads in a 100,000-person tree with 1,000 linked people in ${elapsed.toFixed(1)} ms.`);
});

test('historical link writes reject selections beyond the local helper limit', () => {
  const h = harness();
  h.setHelper({ existing: 'x'.repeat(5 * 1024 * 1024) });
  const link = { id: 'link-1', personId: 'I1', eventId: 'german-unification', status: 'suggested',
    commentary: '', researchNotes: '', journalIds: [], hypothesisIds: [] };
  assert.throws(() => h.repo.saveLink(link), /size limit/);
  assert.equal(h.repo.links('I1').length, 0);
});
