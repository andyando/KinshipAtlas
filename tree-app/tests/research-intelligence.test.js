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

function makeContext(gedcom) {
  const storage = new Map();
  const ctx = vm.createContext({
    state: {}, console, Map, Set, JSON, Math, Date, String, Number, Object, Array, Boolean, Error,
    readSelection: (k) => (storage.has(k) ? JSON.parse(storage.get(k)) : null),
    storeSelection: (k, v) => { storage.set(k, JSON.stringify(v)); return true; },
    showToast() { }, document: { querySelector: () => null, querySelectorAll: () => [] }
  });
  const constants = read('01-state.js');
  vm.runInContext(constants.slice(0, constants.indexOf('  const countryFlagAliases'))
    + read('03-gedcom-primitives.js') + read('05-gedcom-parse.js')
    + read('23c-analytics.js') + read('23d-research-intelligence.js'), ctx);
  ctx.state = ctx.parseGedcom(gedcom);
  ctx.state.fileName = 'test.ged';
  return ctx;
}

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

test('analytics cache is bounded', () => {
  // 5,100 real people: each is analysed once, so the cache must evict down to its cap.
  const people = [];
  for (let i = 0; i < 5100; i += 1) people.push(`0 @P${i}@ INDI\n1 NAME P${i} /T/\n1 BIRT\n2 DATE 1800\n`);
  const ctx = makeContext(HEAD + people.join('') + TRLR);
  for (const id of ctx.state.people.keys()) ctx.researchAnalytics(id);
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
  // Simulate a reload: drop the in-memory status map and reload from storage.
  ctx.conflictStatusMap = new Map();
  ctx.conflictStatusLoadedKey = '';
  assert.equal(ctx.conflictsFor('I1').length, 0, 'status survives the reload');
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
