// Checkpoints 1-4: analytics engine, conflict detection, timeline gaps,
// recommendations. Runs the real modules against a controlled tree.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const modules = new URL('../src/modules/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const read = (f) => fs.readFileSync(path.join(modules, f), 'utf8');

const HEAD = '0 HEAD\n1 GEDC\n2 VERS 5.5.1\n2 FORM LINEAGE-LINKED\n1 CHAR UTF-8\n';
const TRLR = '0 TRLR\n';

function makeContext(gedcom, threshold = 15) {
  const storage = new Map();
  const ctx = vm.createContext({
    state: {}, window: {}, console, Map, Set, JSON, Math, Date, String, Number, Object, Array, Boolean, Error, URL,
    readSelection: (k) => (storage.has(k) ? JSON.parse(storage.get(k)) : null),
    storeSelection: (k, v) => { storage.set(k, JSON.stringify(v)); return true; },
    showToast() { }, document: { querySelector: () => null, querySelectorAll: () => [] }
  });
  const constants = read('01-state.js');
  const rendering = read('10-rendering.js');
  vm.runInContext(constants.slice(0, constants.indexOf('  const countryFlagAliases'))
    + read('03-gedcom-primitives.js') + read('05-gedcom-parse.js')
    + rendering.slice(rendering.indexOf('  let personFamilyIndex'), rendering.indexOf('  function renderEventMedia'))
    + read('23-research-core.js') + read('23b-research-journal.js')
    + read('23c-analytics.js') + read('23d-research-intelligence.js'), ctx);
  ctx.personName = (id) => ctx.state.people.get(id)?.name || '';
  ctx.state = vm.runInContext('parseGedcom', ctx)(gedcom);
  ctx.state.fileName = 'test.ged';
  if (threshold !== null) ctx.researchGapThresholdSet(threshold);
  return ctx;
}

test('recommendations reuse the source catalogue, journals and hypotheses without reparsing events', () => {
  const ctx = makeContext(HEAD
    + '0 @I1@ INDI\n1 NAME Alex /Example/\n1 BIRT\n2 DATE 1880\n2 PLAC Berlin, Germany\n2 SOUR @S1@\n'
    + '1 OCCU Teacher\n2 DATE 1900\n1 EVEN\n2 TYPE Military Service\n2 DATE 1916\n'
    + '1 IMMI\n2 DATE 1920\n1 DEAT\n2 DATE 1950\n2 PLAC Sydney, Australia\n'
    + '0 @S1@ SOUR\n1 TITL Fictional birth register\n' + TRLR);
  ctx.window.KINSHIP_RESEARCH_SOURCES = { sources: [
    { id: 'example-global', name: 'Example global catalogue', countries: ['Global'], eventTypes: ['all'], url: 'https://example.invalid/records', priority: 10 },
    { id: 'example-australia', name: 'Example Australian catalogue', countries: ['Australia'], eventTypes: ['all'], url: 'https://example.invalid/australia', priority: 20 },
    { id: 'example-unrelated', name: 'Example unrelated catalogue', countries: ['Canada'], eventTypes: ['all'], url: 'https://example.invalid/canada', priority: 100 }
  ] };
  const first = ctx.recommendationsFor('I1');
  for (const suffix of ['migration', 'military', 'occupation-records', 'timeline-records', 'event-citations']) {
    assert.ok(first.some((row) => row.id === `I1:${suffix}`), suffix);
  }
  assert.ok(!first.some((row) => row.id === 'I1:naturalisation'), 'a known immigration event prevents redundant missing-immigration advice');
  const migration = first.find((row) => row.id === 'I1:migration');
  assert.ok(migration.sources.includes('Example Australian catalogue'));
  assert.ok(!migration.sources.includes('Example unrelated catalogue'));
  assert.equal(migration.suggestedSources[0].url, 'https://example.invalid/records', 'generic source links do not embed private names');
  const builds = ctx.analyticsStatsSnapshot().rebuilds;
  ctx.journalSaveEntry('I1', { id: 'J1', type: 'note', title: 'Fictional search coverage', notes: 'Review previous coverage before searching again.' });
  ctx.hypothesisSave('I1', { id: 'H1', title: 'Fictional possibility', status: 'open' });
  const updated = ctx.recommendationsFor('I1');
  assert.ok(updated.some((row) => row.id === 'I1:journal-review'));
  assert.ok(updated.some((row) => row.id === 'I1:hypothesis-evidence'));
  ctx.hypothesisSave('I1', { id: 'H1', title: 'Fictional possibility', status: 'verified' });
  ctx.journalDeleteEntry('I1', 'J1');
  const closed = ctx.recommendationsFor('I1');
  assert.ok(!closed.some((row) => /journal-review|hypothesis-evidence/.test(row.id)));
  assert.equal(ctx.analyticsStatsSnapshot().rebuilds, builds, 'research notes change recommendations, not the GEDCOM analytics');
});

test('approved historical context enriches existing recommendations and invalidates caches on edits', () => {
  const ctx = makeContext(HEAD + '0 @I1@ INDI\n1 NAME Alex /Example/\n1 BIRT\n2 DATE 1740\n'
    + '1 EVEN\n2 TYPE Military Service\n2 DATE 1759\n1 DEAT\n2 DATE 1800\n' + TRLR);
  vm.runInContext(read('23g-historical-events.js'), ctx);
  const link = { id: 'l1', personId: 'I1', eventId: 'seven-years-war', status: 'suggested',
    commentary: '', researchNotes: '', journalIds: [], hypothesisIds: [] };
  const reason = () => ctx.recommendationsFor('I1').find((row) => row.id === 'I1:military').reason;
  const before = reason();
  ctx.historicalLinkSave(link);
  assert.equal(reason(), before, 'a suggestion does not contribute');
  ctx.historicalLinkSave({ ...link, status: 'approved' });
  assert.match(reason(), /Seven Years' War.*not evidence of personal impact/);
  const event = ctx.historicalEventsList().find((item) => item.id === link.eventId);
  ctx.historicalEventSave({ ...event, title: 'Edited example war' });
  assert.match(reason(), /Edited example war/);
  ctx.historicalLinkSave({ ...link, status: 'rejected' });
  assert.equal(reason(), before);
});

test('historical recommendations scale with a large tree and sparse approved links', (t) => {
  const ctx = makeContext(HEAD + '0 @I0@ INDI\n1 NAME Example /Fixture/\n' + TRLR);
  for (let i = 0; i < 100000; i++) {
    const id = `I${i}`;
    ctx.state.people.set(id, { id, name: `Example ${i}`, events: [
      { type: 'birth', date: '1880' }, { type: 'death', date: '1940' }, { type: 'occupation', date: '1900' }
    ] });
  }
  const overrides = Object.fromEntries(Array.from({ length: 200 }, (_, i) =>
    [`example-${i}`, { id: `example-${i}`, title: `Example event ${i}`, category: 'Economic', startDate: '1900' }]));
  const links = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`I${i}`, [{
    id: `link-${i}`, personId: `I${i}`, eventId: `example-${i % 200}`, status: 'approved',
    commentary: '', researchNotes: '', journalIds: [], hypothesisIds: []
  }]]));
  ctx.storeSelection('kinship-atlas:historical-events:v1', { version: 1, overrides, deletedIds: [] });
  ctx.storeSelection('kinship-atlas:historical-links:v1', { version: 1, trees: { 'test.ged': links } });
  vm.runInContext(read('23g-historical-events.js'), ctx);
  const start = performance.now();
  const summary = ctx.researchSummary();
  const elapsed = performance.now() - start;
  assert.equal(summary.people, 100000);
  assert.match(ctx.recommendationsFor('I500').find((row) => row.id === 'I500:occupation-records').reason, /Example event 100/);
  assert.doesNotMatch(ctx.recommendationsFor('I99999').find((row) => row.id === 'I99999:occupation-records').reason, /Approved historical context/);
  t.diagnostic(`Historical recommendations: 100,000 fictional people, 200 events and 1,000 approved links in ${elapsed.toFixed(1)} ms.`);
});

test('a 100000-person summary shares source queries and updates one edited profile without another tree walk', (t) => {
  const ctx = makeContext(HEAD + '0 @I0@ INDI\n1 NAME Example /Fixture/\n' + TRLR);
  ctx.window.KINSHIP_RESEARCH_SOURCES = { sources: [
    { id: 'example', name: 'Example collection', countries: ['Global'], eventTypes: ['all'], url: 'https://example.invalid/records' }
  ] };
  let sourceQueries = 0;
  const rankSources = ctx.researchRecommendSources;
  ctx.researchRecommendSources = (...args) => { sourceQueries += 1; return rankSources(...args); };
  for (let i = 0; i < 100000; i += 1) {
    const id = `I${i}`;
    ctx.state.people.set(id, { id, name: `Example ${i}`, events: [
      { type: 'birth', date: '1900', place: 'Example town' },
      { type: 'death', date: '1940', place: 'Example town' }
    ] });
  }
  let walks = 0;
  const values = ctx.state.people.values.bind(ctx.state.people);
  ctx.state.people.values = () => { walks += 1; return values(); };
  const started = performance.now();
  const summary = ctx.researchSummary();
  const coldMs = performance.now() - started;
  assert.equal(summary.people, 100000);
  assert.equal(summary.gaps, 100000);
  assert.equal(summary.recommendations, 200000);
  assert.equal(sourceQueries, 1, 'identical country/record requests share the catalogue ranking');
  const rows = ctx.researchIntelligenceRows('recommendations');
  assert.equal(rows.length, 200000);
  const warmStarted = performance.now();
  assert.equal(ctx.researchSummary(), summary);
  assert.equal(ctx.researchIntelligenceRows('recommendations'), rows);
  const warmMs = performance.now() - warmStarted;
  ctx.state.people.get('I0').events[0].date = '1930';
  ctx.analyticsInvalidate('I0');
  const editStarted = performance.now();
  assert.equal(ctx.researchSummary().gaps, 99999);
  const editMs = performance.now() - editStarted;
  assert.equal(walks, 1);
  assert.equal(ctx.researchSummaryCacheSnapshot().personBuilds, 100001);
  assert.ok(ctx.analyticsStatsSnapshot().entries <= 5000);
  t.diagnostic(`100000 fictional profiles: summary ${coldMs.toFixed(1)} ms; cached summary/lists ${warmMs.toFixed(3)} ms; one-profile refresh ${editMs.toFixed(1)} ms`);
});

test('country recommendations avoid locality-only claims and already documented naturalisation', () => {
  const ctx = makeContext(HEAD + '0 @I1@ INDI\n1 NAME Alex /Example/\n1 BIRT\n2 DATE 1880\n2 PLAC Town A\n'
    + '1 DEAT\n2 DATE 1920\n2 PLAC Town B\n' + TRLR);
  assert.ok(!ctx.recommendationsFor('I1').some((row) => /migration|naturalisation/.test(row.id)));
  const known = makeContext(HEAD + '0 @I1@ INDI\n1 NAME Alex /Example/\n1 BIRT\n2 DATE 1880\n2 PLAC Berlin, Germany\n'
    + '1 NATU\n2 DATE 1910\n1 DEAT\n2 DATE 1950\n2 PLAC Sydney, Australia\n' + TRLR);
  assert.ok(!known.recommendationsFor('I1').some((row) => row.id === 'I1:naturalisation'));
});

test('summary and finding lists are cached; person, journal and queue changes update only their dependencies', () => {
  const ctx = makeContext(HEAD + '0 @I1@ INDI\n1 NAME Alex /Example/\n1 BIRT\n2 DATE 1880\n1 DEAT\n2 DATE 1900\n'
    + '0 @I2@ INDI\n1 NAME Robin /Example/\n1 BIRT\n2 DATE 1900\n' + TRLR);
  let peopleWalks = 0;
  const values = ctx.state.people.values.bind(ctx.state.people);
  ctx.state.people.values = () => { peopleWalks += 1; return values(); };
  const records = new Map([['I1', { researchTasks: [{ done: false }] }]]);
  let queueWalks = 0;
  const recordValues = records.values.bind(records);
  records.values = () => { queueWalks += 1; return recordValues(); };
  ctx.researchRecordsMap = () => records;
  const first = ctx.researchSummary();
  assert.equal(first.gaps, 1);
  assert.equal(ctx.researchSummary(), first);
  const rows = ctx.researchIntelligenceRows('gaps');
  assert.equal(ctx.researchIntelligenceRows('gaps'), rows);
  assert.equal(peopleWalks, 1);
  assert.equal(queueWalks, 1, 'cache keys never scan the research queue');
  ctx.state.people.get('I1').events[0].date = '1895';
  ctx.analyticsInvalidate('I1');
  assert.equal(ctx.researchSummary().gaps, 0);
  assert.equal(ctx.researchIntelligenceRows('gaps').length, 0);
  assert.equal(ctx.researchSummaryCacheSnapshot().personBuilds, 3, 'only the changed profile is summarised again');
  ctx.journalSaveEntry('I1', { id: 'J1', type: 'note', title: 'Fictional previous search' });
  assert.ok(ctx.researchIntelligenceRows('recommendations').some((row) => row.id === 'I1:journal-review'));
  assert.equal(peopleWalks, 1);
  assert.equal(queueWalks, 1);
  records.get('I1').researchTasks.push({ done: false });
  ctx.researchSummaryInvalidate('queue-change');
  assert.equal(ctx.researchSummary().queueStats.openTasks, 2);
  assert.equal(peopleWalks, 1, 'queue edits do not rescan people');
  assert.equal(queueWalks, 2);
  ctx.state.people = new Map(ctx.state.people);
  assert.equal(ctx.researchSummary().people, 2);
  assert.equal(ctx.researchSummaryCacheSnapshot().fullBuilds, 2, 'an unannounced tree replacement is detected');
});

test('a shared family event edit updates both spouses without rebuilding unrelated summaries', () => {
  const gedcom = HEAD + '0 @I1@ INDI\n1 NAME Alex /Example/\n1 BIRT\n2 DATE 1880\n1 FAMS @F1@\n'
    + '0 @I2@ INDI\n1 NAME Robin /Example/\n1 BIRT\n2 DATE 1880\n1 FAMS @F1@\n'
    + '0 @I3@ INDI\n1 NAME Morgan /Example/\n1 BIRT\n2 DATE 1920\n'
    + '0 @F1@ FAM\n1 HUSB @I1@\n1 WIFE @I2@\n1 MARR\n2 DATE 1900\n' + TRLR;
  const ctx = makeContext(gedcom);
  assert.equal(ctx.researchSummary().gaps, 2);
  const parsed = ctx.parseGedcom(gedcom.replace('2 DATE 1900', '2 DATE 1890'));
  for (const key of ['people', 'families', 'sources']) ctx.state[key] = parsed[key];
  ctx.analyticsInvalidate('I1');
  assert.equal(ctx.researchSummary().gaps, 0);
  assert.equal(ctx.researchSummaryCacheSnapshot().personBuilds, 5);
  assert.equal(ctx.researchSummaryCacheSnapshot().fullBuilds, 1);
  const unlinked = ctx.parseGedcom(gedcom.replace(/1 FAMS @F1@\n/g, '').replace(/0 @F1@ FAM\n[\s\S]*?0 TRLR/, '0 TRLR'));
  for (const key of ['people', 'families', 'sources']) ctx.state[key] = unlinked[key];
  ctx.analyticsInvalidate('I1');
  assert.equal(ctx.researchSummary().gaps, 0);
  assert.equal(ctx.researchSummaryCacheSnapshot().personBuilds, 7, 'unlinking a family also refreshes the former spouse');
  assert.equal(ctx.researchSummaryCacheSnapshot().fullBuilds, 1);
});

// --- Checkpoint 1: analytics engine -----------------------------------------

test('analytics builds a normalised timeline and caches it', () => {
  const ctx = makeContext(HEAD
    + '0 @I1@ INDI\n1 NAME A /T/\n1 BIRT\n2 DATE 1880\n2 PLAC London, England\n'
    + '1 MARR\n2 DATE 1910\n2 PLAC Sydney, Australia\n' + TRLR);
  const first = ctx.researchAnalytics('I1');
  assert.equal(first.eventCount, 2);
  assert.equal(first.birth.year, 1880);
  assert.equal(first.birth.country, 'England');
  assert.deepEqual([...first.timeline.map((f) => f.year)], [1880, 1910]);
  const statsAfterFirst = ctx.analyticsStatsSnapshot();
  assert.equal(statsAfterFirst.misses, 1);
  // Second read is a cache hit, not a rebuild.
  ctx.researchAnalytics('I1');
  const statsAfterSecond = ctx.analyticsStatsSnapshot();
  assert.equal(statsAfterSecond.hits, 1);
  assert.equal(statsAfterSecond.rebuilds, 1, 'no second scan');
});

test('analytics cache invalidates only the person who changed', () => {
  const ctx = makeContext(HEAD
    + '0 @I1@ INDI\n1 NAME A /T/\n1 BIRT\n2 DATE 1880\n'
    + '0 @I2@ INDI\n1 NAME B /T/\n1 BIRT\n2 DATE 1900\n' + TRLR);
  ctx.researchAnalytics('I1');
  ctx.researchAnalytics('I2');
  ctx.analyticsInvalidate('I1');
  ctx.researchAnalytics('I1');
  ctx.researchAnalytics('I2');
  const stats = ctx.analyticsStatsSnapshot();
  assert.equal(stats.rebuilds, 3, 'only I1 rebuilt');
  assert.equal(stats.hits, 1, 'I2 served from cache');
});

test('analytics cache hits do not walk events and source-only changes after parsing rebuild the affected entry', () => {
  const ctx = makeContext(HEAD + '0 @I1@ INDI\n1 NAME Alex /Example/\n1 BIRT\n2 DATE 1880\n' + TRLR);
  const person = ctx.state.people.get('I1');
  const events = person.events;
  let reads = 0;
  Object.defineProperty(person, 'events', { get() { reads += 1; return events; } });
  const first = ctx.researchAnalytics('I1');
  const initialReads = reads;
  for (let i = 0; i < 100; i += 1) assert.equal(ctx.researchAnalytics('I1'), first);
  assert.equal(reads, initialReads, 'cached reads do not scan event fields');
  ctx.state.people.set('I1', { ...person, events: [{ ...events[0], sources: ['S1'] }] });
  const changed = ctx.researchAnalytics('I1');
  assert.equal(changed.hasSources, true);
  assert.equal(changed.eventsBySource.get('S1').length, 1);
  assert.equal(ctx.analyticsStatsSnapshot().rebuilds, 2);
});

test('analytics includes family marriage and divorce events and person-level citations', () => {
  const ctx = makeContext(HEAD
    + '0 @I1@ INDI\n1 NAME Alex /Example/\n1 BIRT\n2 DATE 1880\n1 SOUR @S1@\n'
    + '0 @I2@ INDI\n1 NAME Robin /Example/\n0 @F1@ FAM\n1 HUSB @I1@\n1 WIFE @I2@\n'
    + '1 MARR\n2 DATE 1910\n2 PLAC London, England\n2 SOUR @S2@\n1 DIV\n2 DATE 1920\n' + TRLR);
  const analysis = ctx.researchAnalytics('I1');
  assert.deepEqual([...analysis.timeline.map((fact) => fact.year)], [1880, 1910, 1920]);
  assert.equal(analysis.eventsByType.get('marriage')[0].familyId, 'F1');
  assert.equal(analysis.eventsByType.get('divorce').length, 1);
  assert.equal(analysis.hasSources, true);
  assert.deepEqual([...analysis.sourceIds].sort(), ['S1', 'S2']);
});

test('re-parsing records rebuilds only changed resident analytics entries', () => {
  const ctx = makeContext(HEAD
    + '0 @I1@ INDI\n1 NAME Alex /Example/\n1 BIRT\n2 DATE 1880\n'
    + '0 @I2@ INDI\n1 NAME Robin /Example/\n1 BIRT\n2 DATE 1900\n' + TRLR);
  ctx.researchAnalytics('I1');
  const unchanged = ctx.researchAnalytics('I2');
  ctx.state.people = new Map([...ctx.state.people].map(([id, person]) => [id, {
    ...person, events: person.events.map((event) => ({ ...event, date: id === 'I1' ? '1881' : event.date }))
  }]));
  ctx.state.families = new Map(ctx.state.families);
  ctx.state.sources = new Map(ctx.state.sources);
  ctx.analyticsInvalidate('I1');
  assert.equal(ctx.researchAnalytics('I1').birth.year, 1881);
  assert.equal(ctx.researchAnalytics('I2'), unchanged);
  assert.equal(ctx.analyticsStatsSnapshot().rebuilds, 3);
});

test('analytics scales to 2500, 10000 and 100000 people without per-person family scans', (t) => {
  for (const count of [2500, 10000, 100000]) {
    const ctx = makeContext(HEAD + '0 @P0@ INDI\n1 NAME Example /Person/\n' + TRLR);
    ctx.state.people.clear();
    for (let index = 0; index < count; index += 1) {
      ctx.state.people.set(`P${index}`, {
        id: `P${index}`, name: `Example ${index}`, events: [{ type: 'BIRT', date: '1800' }], sourceIds: [], mediaPaths: []
      });
      if (index % 2) ctx.state.families.set(`F${index}`, {
        id: `F${index}`, husbandId: `P${index - 1}`, wifeId: `P${index}`,
        marriage: { type: 'MARR', date: '1830', sources: [] }
      });
    }
    const values = ctx.state.families.values.bind(ctx.state.families);
    let visited = 0;
    ctx.state.families.values = function* () { for (const family of values()) { visited += 1; yield family; } };
    const started = performance.now();
    for (const person of ctx.state.people.values()) ctx.researchAnalytics(person);
    const stats = ctx.analyticsStatsSnapshot();
    assert.equal(stats.rebuilds, count);
    assert.equal(visited, count / 2, 'the shared family index is built once, not once per person');
    assert.ok(stats.entries <= stats.limit);
    const last = ctx.researchAnalytics(`P${count - 1}`);
    assert.equal(last.eventsByType.get('marriage').length, 1);
    t.diagnostic(`${count} fictional people: ${(performance.now() - started).toFixed(1)} ms; ${visited} family-index visits; ${stats.entries} resident entries`);
  }
});

test('analytics cache is bounded', () => {
  // 5,100 real people: each is analysed once, so the cache must evict down to its cap.
  const people = [];
  for (let i = 0; i < 5100; i += 1) people.push(`0 @P${i}@ INDI\n1 NAME P${i} /T/\n1 BIRT\n2 DATE 1800\n`);
  const ctx = makeContext(HEAD + people.join('') + TRLR);
  for (const id of ctx.state.people.keys()) vm.runInContext(`researchAnalytics(${JSON.stringify(id)})`, ctx);
  const stats = ctx.analyticsStatsSnapshot();
  assert.ok(stats.entries <= 5000, `cache bounded (got ${stats.entries})`);
  assert.ok(stats.evictions > 0, 'evictions happened');
});

// --- Checkpoint 2: conflicting facts ----------------------------------------

test('conflicting birth years are detected', () => {
  const ctx = makeContext(HEAD
    + '0 @I1@ INDI\n1 NAME A /T/\n1 BIRT\n2 DATE 1842\n1 BIRT\n2 DATE 1845\n' + TRLR);
  const conflicts = ctx.conflictsFor('I1');
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].label, 'Birth date');
  assert.equal(conflicts[0].values.length, 2);
});

test('conflicting birth places are detected', () => {
  const ctx = makeContext(HEAD
    + '0 @I1@ INDI\n1 NAME A /T/\n1 BIRT\n2 PLAC Melbourne, Australia\n1 BIRT\n2 PLAC Sydney, Australia\n' + TRLR);
  const conflicts = ctx.conflictsFor('I1');
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].label, 'Birth place');
});

test('identical values are not a conflict (no false positives)', () => {
  const ctx = makeContext(HEAD
    + '0 @I1@ INDI\n1 NAME A /T/\n1 BIRT\n2 DATE 1842\n1 BIRT\n2 DATE 1842\n' + TRLR);
  assert.equal(ctx.conflictsFor('I1').length, 0);
});

test('a missing value is never a conflict', () => {
  const ctx = makeContext(HEAD
    + '0 @I1@ INDI\n1 NAME A /T/\n1 BIRT\n2 DATE 1842\n1 BIRT\n2 PLAC Sydney\n' + TRLR);
  assert.equal(ctx.conflictsFor('I1').length, 0);
});

test('a resolved conflict stops reappearing after a reload', () => {
  const ctx = makeContext(HEAD
    + '0 @I1@ INDI\n1 NAME A /T/\n1 BIRT\n2 DATE 1842\n1 BIRT\n2 DATE 1845\n' + TRLR);
  const first = ctx.conflictsFor('I1');
  assert.equal(first.length, 1);
  ctx.conflictStatusSet(first[0].id, 'resolved');
  assert.equal(ctx.conflictsFor('I1').length, 0, 'resolved conflicts are hidden');
  // Simulate a reload: drop the in-realm map and the loaded key, then read again.
  vm.runInContext('conflictStatusMap = new Map(); conflictStatusLoadedKey = "";', ctx);
  const reloaded = ctx.conflictsFor('I1');
  assert.equal(reloaded.length, 0, 'status survives the reload');
});

test('conflicts compare exact dates but tolerate overlapping partial and approximate dates', () => {
  for (const [left, right, count] of [
    ['1 JAN 1880', '2 JAN 1880', 1], ['1880', '1 JAN 1880', 0],
    ['ABT 1880', '1881', 0], ['BET 1879 AND 1881', '1880', 0], ['BEF 1880', '1881', 1]
  ]) {
    const ctx = makeContext(HEAD + `0 @I1@ INDI\n1 NAME Alex /Example/\n1 BIRT\n2 DATE ${left}\n1 BIRT\n2 DATE ${right}\n` + TRLR);
    assert.equal(ctx.conflictsFor('I1').length, count, `${left} vs ${right}`);
  }
});

test('successive occupations, different custom event types and separate marriages are not conflicts', () => {
  const ctx = makeContext(HEAD
    + '0 @I1@ INDI\n1 NAME Alex /Example/\n1 OCCU Farmer\n2 DATE 1880\n1 OCCU Teacher\n2 DATE 1900\n'
    + '1 EVEN Member\n2 TYPE Membership\n2 DATE 1900\n1 EVEN Sailor\n2 TYPE Travel\n2 DATE 1900\n'
    + '0 @I2@ INDI\n1 NAME Robin /Example/\n0 @I3@ INDI\n1 NAME Casey /Example/\n'
    + '0 @F1@ FAM\n1 HUSB @I1@\n1 WIFE @I2@\n1 MARR\n2 DATE 1880\n'
    + '0 @F2@ FAM\n1 HUSB @I1@\n1 WIFE @I3@\n1 MARR\n2 DATE 1900\n' + TRLR);
  assert.equal(ctx.conflictsFor('I1').length, 0);
});

test('ignored findings can be reviewed and reopened; failed persistence preserves the previous status', () => {
  const ctx = makeContext(HEAD + '0 @I1@ INDI\n1 NAME Alex /Example/\n1 BIRT\n2 DATE 1880\n1 BIRT\n2 DATE 1885\n' + TRLR);
  const id = ctx.conflictsFor('I1')[0].id;
  ctx.conflictStatusSet(id, 'ignored');
  assert.equal(ctx.conflictsFor('I1').length, 0);
  assert.equal(ctx.conflictsFor('I1', { includeClosed: true })[0].status, 'ignored');
  ctx.conflictStatusSet(id, 'open');
  ctx.storeSelection = () => false;
  assert.equal(ctx.conflictStatusSet(id, 'resolved'), false);
  assert.equal(ctx.conflictsFor('I1')[0].status, 'open');
});

// --- Checkpoint 3: timeline gaps --------------------------------------------

test('a long gap between dated events is detected', () => {
  const ctx = makeContext(HEAD
    + '0 @I1@ INDI\n1 NAME A /T/\n1 BIRT\n2 DATE 1880\n1 MARR\n2 DATE 1910\n' + TRLR);
  const gaps = ctx.gapsFor('I1');
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].years, 30);
  assert.ok(gaps[0].suggestions.includes('Education'));
});

test('a gap shorter than the threshold is ignored', () => {
  const ctx = makeContext(HEAD
    + '0 @I1@ INDI\n1 NAME A /T/\n1 BIRT\n2 DATE 1880\n1 MARR\n2 DATE 1890\n' + TRLR);
  assert.equal(ctx.gapsFor('I1').length, 0);
});

test('the gap threshold is configurable', () => {
  const ctx = makeContext(HEAD
    + '0 @I1@ INDI\n1 NAME A /T/\n1 BIRT\n2 DATE 1880\n1 MARR\n2 DATE 1890\n' + TRLR);
  assert.equal(ctx.gapsFor('I1', 5).length, 1, 'a lower threshold finds the gap');
});

test('undated events never create a gap', () => {
  const ctx = makeContext(HEAD
    + '0 @I1@ INDI\n1 NAME A /T/\n1 BIRT\n2 DATE 1880\n1 OCCU Farmer\n1 MARR\n2 DATE 1910\n' + TRLR);
  const gaps = ctx.gapsFor('I1');
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].years, 30);
});

test('gaps include the threshold, respect date ranges and exclude post-death records', () => {
  const ctx = makeContext(HEAD
    + '0 @I1@ INDI\n1 NAME Alex /Example/\n1 BIRT\n2 DATE BET 1880 AND 1890\n1 MARR\n2 DATE 1905\n1 DEAT\n2 DATE 1920\n1 BURI\n2 DATE 1940\n' + TRLR);
  assert.equal(ctx.gapsFor('I1', 16).length, 0, 'shorter gaps and post-death burial are not life-event gaps');
  assert.equal(ctx.gapsFor('I1').length, 2, 'gaps equal to the threshold are included');
  assert.equal(ctx.gapsFor('I1', 14).length, 2);
  assert.equal(ctx.researchGapThresholdSet(14), true);
  assert.equal(ctx.gapsFor('I1').length, 2);
  vm.runInContext('gapThresholdTree = "";', ctx);
  assert.equal(ctx.researchGapThreshold(), 14, 'the threshold survives reload');
  assert.equal(ctx.researchGapThresholdSet(0), false);
  assert.equal(ctx.researchGapThreshold(), 14);
});

test('the default gap cutoff includes exactly 80 years and excludes 79 years', () => {
  const ctx = makeContext(HEAD
    + '0 @I1@ INDI\n1 NAME Alex /Example/\n1 BIRT\n2 DATE 1800\n1 DEAT\n2 DATE 1880\n'
    + '0 @I2@ INDI\n1 NAME Robin /Example/\n1 BIRT\n2 DATE 1800\n1 DEAT\n2 DATE 1879\n' + TRLR, null);
  assert.equal(ctx.researchGapThreshold(), 80);
  assert.equal(ctx.gapsFor('I1').length, 1);
  assert.equal(ctx.gapsFor('I2').length, 0);
});

test('different occupations on the same date and place are never conflicts', () => {
  const ctx = makeContext(HEAD + '0 @I1@ INDI\n1 NAME Alex /Example/\n'
    + '1 OCCU Farmer\n2 DATE 1900\n2 PLAC Example town\n'
    + '1 OCCU Teacher\n2 DATE 1900\n2 PLAC Example town\n' + TRLR);
  assert.equal(ctx.conflictsFor('I1').length, 0);
});

test('different military events on the same date and place are never conflicts', () => {
  const ctx = makeContext(HEAD + '0 @I1@ INDI\n1 NAME Alex /Example/\n'
    + '1 EVEN Infantry\n2 TYPE Military Service\n2 DATE 1916\n2 PLAC Example town\n'
    + '1 EVEN Navy\n2 TYPE Military Service\n2 DATE 1916\n2 PLAC Example town\n'
    + '1 EVEN Enlistment\n2 TYPE Military\n2 DATE 1916\n2 PLAC Example town\n'
    + '1 EVEN Discharge\n2 TYPE Military\n2 DATE 1916\n2 PLAC Example town\n'
    + '1 MILT Army\n2 DATE 1916\n2 PLAC Example town\n'
    + '1 MILT Reserve\n2 DATE 1916\n2 PLAC Example town\n'
    + '1 BIRT\n2 DATE 1880\n1 BIRT\n2 DATE 1885\n' + TRLR);
  assert.deepEqual(Array.from(ctx.conflictsFor('I1'), (row) => row.label), ['Birth date']);
  assert.ok(ctx.recommendationsFor('I1').some((row) => /Military/.test(row.title)), 'military research guidance is retained');
});

// --- Checkpoint 4: recommendations ------------------------------------------

test('migration between countries is recommended', () => {
  const ctx = makeContext(HEAD
    + '0 @I1@ INDI\n1 NAME A /T/\n1 BIRT\n2 DATE 1880\n2 PLAC London, England\n'
    + '1 DEAT\n2 DATE 1950\n2 PLAC Sydney, Australia\n' + TRLR);
  const recs = ctx.recommendationsFor('I1');
  assert.ok(recs.some((rec) => /Migration from England to Australia/.test(rec.title)), JSON.stringify(recs.map((r) => r.title)));
});

test('military service is recommended when a military event exists', () => {
  const ctx = makeContext(HEAD
    + '0 @I1@ INDI\n1 NAME A /T/\n1 EVEN\n2 TYPE Military Service\n2 DATE 1916\n' + TRLR);
  const recs = ctx.recommendationsFor('I1');
  assert.ok(recs.some((rec) => /Military/.test(rec.title)));
});

test('recommendations never affect the research score', () => {
  const ctx = makeContext(HEAD + '0 @I1@ INDI\n1 NAME A /T/\n1 BIRT\n2 DATE 1880\n' + TRLR);
  const recs = ctx.recommendationsFor('I1');
  assert.ok(Array.isArray(recs));
  assert.equal(typeof ctx.recommendationsFor, 'function');
  // The module has no access to scoring; verify no score is returned with a rec.
  for (const rec of recs) assert.equal(rec.score, undefined);
});

test('the intelligence summary counts across the tree', () => {
  const ctx = makeContext(HEAD
    + '0 @I1@ INDI\n1 NAME A /T/\n1 BIRT\n2 DATE 1842\n1 BIRT\n2 DATE 1845\n'
    + '0 @I2@ INDI\n1 NAME B /T/\n1 BIRT\n2 DATE 1880\n1 MARR\n2 DATE 1910\n' + TRLR);
  const summary = ctx.researchIntelligenceSummary();
  assert.equal(summary.people, 2);
  assert.equal(summary.conflicts, 1);
  assert.equal(summary.gaps, 1);
});
