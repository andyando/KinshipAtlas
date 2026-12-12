'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const { performance } = require('node:perf_hooks');

const read = (name) => fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', name), 'utf8');
const rendering = read('10-rendering.js');
const analytics = read('23c-analytics.js');
const history = read('23g-historical-events.js');
const slice = (source, start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
const person = (id, events = [], extra = {}) => ({ id, name: `Example ${id}`, events, parentFamilyIds: [], spouseFamilyIds: [], ...extra });
const event = (type, date = '', extra = {}) => ({ type, date, ordinal: 0, ...extra });

function harness(people, families = [], context = [], matched = []) {
  const state = { people: new Map(people.map((item) => [item.id, item])), families: new Map(families.map((item) => [item.id, item])) };
  const ctx = vm.createContext({ state, console,
    eventTitle: (item) => item.title || item.type,
    historicalApprovedContext: (id) => context.filter((item) => item.link.personId === id && item.link.status === 'approved'),
    historicalLinksFor: (id) => context.filter((item) => item.link.personId === id).map((item) => item.link),
    historicalRelevantTimeline: () => matched,
    document: { querySelector: () => null }
  });
  vm.runInContext(
    `const reportMonthNames = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];`
    + slice(rendering, '  function reportDateKey(', '  // Specific roles')
    + slice(rendering, '  let personFamilyIndex', '  function marriageEventsFor')
    + slice(analytics, 'const analyticsFactTypes', '// The first four-digit year')
    + slice(analytics, 'function analyticsDateRange(', '// A place reduced')
    + slice(history, 'function historicalEventValidDate(', 'function historicalEventNormalize(')
    + read('23h-timeline.js')
    + '\nthis.api = { timelineFor, timelineFiltered, timelineInvalidate, timelineHistoricalPeriod, timelineRelationshipEvents, timelineCache };', ctx);
  return { ...ctx.api, state };
}

test('relationship events include only requested relatives and possible lifetime overlaps', () => {
  const p = person('P', [event('BIRT', 'ABT 1900'), event('DEAT', '1950')], { parentFamilyIds: ['FP'] });
  const parent = person('A', [event('BIRT', '1870'), event('DEAT', '1920')]);
  const sibling = person('S', [event('BIRT', '1901'), event('DEAT', '1960')]);
  const half = person('H', [event('BIRT', '1902')]);
  const partner = person('W', [event('BIRT', '1903'), event('DEAT', '1949')]);
  const child = person('C', [event('BIRT', 'BET 1949 AND 1951'), event('DEAT', '1951'), event('DEAT', '')]);
  const api = harness([p, parent, sibling, half, partner, child], [
    { id: 'FP', husbandId: 'A', childIds: ['P', 'S'] },
    { id: 'FH', husbandId: 'A', childIds: ['H'] },
    { id: 'FW', husbandId: 'P', wifeId: 'W', childIds: ['C'] }
  ]);
  const rows = api.timelineRelationshipEvents(p);
  assert.deepEqual(Array.from(rows, (row) => `${row.person.id}:${row.event.type}`).sort(),
    ['A:DEAT', 'C:BIRT', 'H:BIRT', 'S:BIRT', 'W:DEAT']);
  assert.equal(api.timelineRelationshipEvents(person('U', [event('DEAT', '1950')])).length, 0);
  assert.equal(api.timelineRelationshipEvents(person('U', [event('BIRT', 'BEF 1900')])).length, 0);
});

test('timeline preserves uncertain and undated personal events, chronological precision and priority', () => {
  const p = person('P', [event('OCCU', '18 JAN 1871'), event('BIRT', 'ABT 1842'), event('EVEN', '', { title: 'Custom' })]);
  const child = person('C', [event('BIRT', '18 JAN 1871')]);
  const historic = { id: 'h', title: 'Fictional context', startDate: '1871-01-18', endDate: '1871-02-01' };
  const api = harness([p, child], [{ id: 'F', husbandId: 'P', childIds: ['C'] }],
    [{ event: historic, link: { id: 'L', personId: 'P', status: 'approved' } }]);
  const model = api.timelineFor(p);
  assert.deepEqual(Array.from(model.rows, (row) => row.date), ['ABT 1842', '18 JAN 1871', '18 JAN 1871', '1871-01-18', '1871-02-01', '']);
  assert.deepEqual(Array.from(model.rows.slice(1, 4), (row) => row.kind), ['life', 'family', 'historical']);
  assert.equal(model.rows.at(-1).title, 'Custom');
  assert.equal(model.byYear.get(1871).length, 4);
  assert.equal(model.rows[3].sort, 18710118);
});

test('family milestones deduplicate shared marriages and include parents, half siblings, spouse and children', () => {
  const p = person('P', [], { parentFamilyIds: ['FP'] });
  const people = [p, person('M', [event('DEAT', '1907')]), person('S', [event('DEAT', '1920')]),
    person('C', [event('BIRT', '1901')]), person('H', [event('BIRT', '1880')])];
  const families = [
    { id: 'FP', husbandId: 'M', childIds: ['P'] },
    { id: 'FH', husbandId: 'M', childIds: ['H'], marriage: event('MARR', '1875') },
    { id: 'FS', husbandId: 'P', wifeId: 'S', childIds: ['C'], marriage: event('MARR', '1900'), divorce: event('DIV', '1910') }
  ];
  const api = harness(people, families);
  const model = api.timelineFor(p);
  assert.equal(model.rows.filter((row) => row.familyId === 'FS' && row.event.type === 'MARR').length, 1);
  assert.equal(model.byId.get('family:FS:MARR').kind, 'life');
  assert.ok(model.relations.get('H').has('siblings'));
  for (const [id, role] of [['M', 'parents'], ['S', 'spouses'], ['C', 'children']]) {
    assert.ok(model.rows.some((row) => row.ownerId === id && row.roles.has(role)));
  }
  const options = { filter: 'family', roles: new Set(['children']), scale: 'all', anchor: 1900 };
  assert.deepEqual(Array.from(api.timelineFiltered(model, options), (row) => row.ownerId), ['C']);
});

test('historical rows are approved only, handle missing boundaries and never write personal data or links', () => {
  const p = person('P', [event('BIRT', '1880')]);
  const context = ['approved', 'suggested', 'hidden', 'rejected'].map((status) => ({
    event: { id: status, title: status, startDate: '', endDate: '1900-11' },
    link: { id: status, personId: 'P', status, commentary: 'Researcher commentary' }
  }));
  context.push({ event: { id: 'unknown', title: 'Undated', startDate: '', endDate: '' }, link: { id: 'U', personId: 'P', status: 'approved' } });
  const before = JSON.stringify([p, context]);
  const api = harness([p], [], context);
  const rows = api.timelineFor(p).rows.filter((row) => row.kind === 'historical');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].date, '1900-11');
  assert.equal(rows[0].sort, 19001100);
  assert.equal(rows[1].year, null);
  assert.equal(JSON.stringify([p, context]), before);
});

test('timeline adds Life Events historical matches without duplicates or approval changes', () => {
  const p = person('P', [event('BIRT', '1880')]);
  const approved = { id: 'approved', title: 'Approved context', startDate: '1900', endDate: '1901' };
  const suggestion = { id: 'suggestion', title: 'Relevant context', startDate: '1910', endDate: '1910' };
  const context = [{ event: approved, link: { id: 'L', eventId: approved.id, personId: 'P', status: 'approved' } }];
  const matches = [
    { event: approved, date: '1900', boundary: 'start', status: 'approved' },
    { event: suggestion, date: '1910', boundary: 'date', status: 'suggested' }
  ];
  const before = JSON.stringify([p, context, matches]);
  const api = harness([p], [], context, matches);
  const model = api.timelineFor(p);
  const options = { filter: 'historical', roles: new Set(), scale: 'all', anchor: 1880 };
  const rows = api.timelineFiltered(model, options);
  assert.equal(rows.length, 3);
  assert.equal(rows.filter((row) => row.event.id === approved.id && row.date === '1900').length, 1);
  assert.equal(rows.find((row) => row.event.id === suggestion.id).status, 'suggested');
  assert.equal(rows.find((row) => row.event.id === suggestion.id).link, null);
  assert.equal(api.timelineFiltered(model, { ...options, filter: 'approved' }).length, 2);
  assert.equal(JSON.stringify([p, context, matches]), before);
});

test('sibling weddings show the partner from that family without guessing for individual marriages', () => {
  const p = person('P', [], { parentFamilyIds: ['FP'] });
  const sibling = person('S', [event('MARR', '1890')]);
  const api = harness([p, sibling, person('A'), person('B')], [
    { id: 'FP', childIds: ['P', 'S'] },
    { id: 'FA', husbandId: 'S', wifeId: 'A', marriage: event('MARR', '1900') },
    { id: 'FB', husbandId: 'B', wifeId: 'S', marriage: event('MARR', '1910') }
  ]);
  const model = api.timelineFor(p);
  assert.equal(model.byId.get('family:FA:MARR').partnerId, 'A');
  assert.deepEqual(Array.from(model.byId.get('family:FA:MARR').relatedIds), ['S', 'A']);
  assert.equal(model.byId.get('family:FB:MARR').partnerId, 'B');
  assert.deepEqual(Array.from(model.byId.get('family:FB:MARR').relatedIds), ['S', 'B']);
  assert.equal(model.rows.find((row) => row.event === sibling.events[0]).partnerId, undefined);
});

test('filters cache results and scales include possible overlap rather than inventing exact dates', () => {
  const p = person('P', [event('BIRT', '1850'), event('RESI', 'BET 1890 AND 1910'), event('EVEN')]);
  const api = harness([p]);
  const model = api.timelineFor(p);
  const options = { filter: 'life', roles: new Set(), scale: '5', anchor: 1900 };
  const rows = api.timelineFiltered(model, options);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].date, 'BET 1890 AND 1910');
  assert.equal(api.timelineFiltered(model, options), rows);
  assert.equal(api.timelineFiltered(model, { ...options, scale: 'all' }).length, 3);
  for (const scale of ['5', '10', '20', '50']) {
    assert.equal(api.timelineFiltered(model, { ...options, scale }).length, 1);
  }
});

test('cache invalidation refreshes edits and family/tree changes, with bounded person caches', () => {
  const people = Array.from({ length: 30 }, (_, i) => person(`P${i}`, [event('BIRT', '1900')]));
  const api = harness(people);
  const original = api.timelineFor(people[0]);
  people[0].events.push(event('OCCU', '1920'));
  api.timelineInvalidate();
  assert.equal(api.timelineFor(people[0]).rows.length, 2);
  assert.notEqual(api.timelineFor(people[0]), original);
  for (const p of people) api.timelineFor(p);
  assert.equal(api.timelineCache.size, 20);
  api.state.families = new Map([['F', { id: 'F', husbandId: 'P0', marriage: event('MARR', '1930') }]]);
  assert.equal(api.timelineFor(people[0]).rows.length, 3);
  const beforeTreeChange = api.timelineFor(people[0]);
  api.state.fileName = 'another-tree.ged';
  assert.notEqual(api.timelineFor(people[0]), beforeTreeChange);
});

test('period placement recognises migrations and does not infer retirement from age', () => {
  const p = person('P', [event('BIRT', '1840'), event('IMMI', '1880')]);
  const api = harness([p]);
  assert.equal(api.timelineHistoricalPeriod(p, { startDate: '1850' }), 'childhood');
  assert.equal(api.timelineHistoricalPeriod(p, { startDate: '1885' }), 'migration');
  assert.equal(api.timelineHistoricalPeriod(person('Q', [event('BIRT', '1840')]), { startDate: '1905' }), '');
  assert.equal(api.timelineHistoricalPeriod(p, { startDate: '1830' }), '');
});

test('100,000-person timeline preprocesses once, uses family indexes and caches large filtered collections', (t) => {
  const people = Array.from({ length: 100000 }, (_, i) => person(`P${i}`));
  people[0].events = Array.from({ length: 5000 }, (_, i) => event('RESI', `${1800 + i % 200}`, { ordinal: i }));
  people[0].events.indexOf = () => { throw new Error('Quadratic event lookup'); };
  const families = Array.from({ length: 50000 }, (_, i) => ({ id: `F${i}`, husbandId: `P${i * 2}`, wifeId: `P${i * 2 + 1}`, childIds: [] }));
  const context = Array.from({ length: 300 }, (_, i) => ({
    event: { id: `H${i}`, title: `Synthetic context ${i}`, startDate: `${1800 + i % 200}` },
    link: { id: `L${i}`, personId: 'P0', status: 'approved' }
  }));
  const api = harness(people, families, context);
  api.state.people.values = () => { throw new Error('Full-tree people traversal'); };
  const start = performance.now();
  const model = api.timelineFor(people[0]);
  const elapsed = performance.now() - start;
  assert.equal(model.rows.length, 5300);
  assert.ok(elapsed < 2000, `Preprocessing took ${elapsed.toFixed(1)}ms, exceeding 2000ms`);
  api.state.families.values = () => { throw new Error('Repeated full-family traversal'); };
  const options = { filter: 'historical', roles: new Set(), scale: 'all', anchor: 1800 };
  const rows = api.timelineFiltered(model, options);
  const cachedStart = performance.now();
  for (let i = 0; i < 1000; i++) {
    assert.equal(api.timelineFor(people[0]), model);
    assert.equal(api.timelineFiltered(model, options), rows);
  }
  const cachedElapsed = performance.now() - cachedStart;
  assert.ok(cachedElapsed < 500, `1000 cached reads took ${cachedElapsed.toFixed(1)}ms, exceeding 500ms`);
  assert.equal(rows.length, 300);
  t.diagnostic(`Synthetic: 100,000 people, 50,000 families, 5,300 timeline rows; preprocess ${elapsed.toFixed(1)}ms, 1,000 cached reads ${cachedElapsed.toFixed(1)}ms.`);
});
