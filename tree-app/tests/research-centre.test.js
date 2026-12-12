'use strict';
// Research Centre: the pure rules in module 23 (Research Score weights, Queue
// Score factors, opportunity matching, suggested tasks, source ranking and the
// generated search URLs) plus the storage normalisers in module 24. The same
// source is sliced out of app.js and run against small stubs, the way the other
// view tests work.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

function slice(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `missing ${startMarker}`);
  return source.slice(start, end);
}

const coreBody = slice('function defaultResearchConfig() {', '// ---------- Storage');
const pageBody = slice('let researchMode = false;', '// ---------- Backlog actions ----------');

function harness() {
  const context = vm.createContext({
    window: {},
    state: { people: new Map(), families: new Map(), sources: new Map(), primaryMedia: new Map(), mediaTypes: new Map(), fileName: 'tree.ged' },
    readSelection: () => null,
    storeSelection: () => true,
    console
  });
  vm.runInContext(`${coreBody}\n${pageBody}
    this.api = {
      defaultResearchConfig, researchNormalizeConfig, researchScoreBand, researchScoreFor,
      researchQueueScoreFor, researchPriorityRecommendation, researchFacts, researchYear,
      researchHistoricalQueueBoost,
      researchMatchesOpportunity, researchSuggestedTasks, researchIsRecent, researchClamp,
      researchFillUrlTemplate, researchSearchContext, researchSourceUrl, researchRecommendSources,
      researchSuggestion, researchCleanId, researchNormalizeRecord, researchNormalizeSource,
      researchOpportunityTypes, researchScoreBands
    };`, context);
  context.api.setHistoricalContext = (events, overlaps) => {
    context.historicalApprovedContext = () => events;
    context.biographyPossibleLifetimeOverlap = () => overlaps;
  };
  return context.api;
}

test('historical queue leads are bounded and require possible overlap and a missing record', () => {
  const api = harness();
  const p = fullPerson();
  const facts = fullFacts(api, p);
  api.setHistoricalContext([{ event: { category: 'War', impactTypes: ['Military'] } }], false);
  assert.equal(api.researchHistoricalQueueBoost(p, facts), 0);
  api.setHistoricalContext([{ event: { category: 'War', impactTypes: ['Military'] } }], true);
  assert.equal(api.researchHistoricalQueueBoost(p, facts), 5);
  assert.equal(api.researchHistoricalQueueBoost(p, { ...facts, military: true }), 0);
  const baseline = api.researchQueueScoreFor(facts);
  assert.equal(api.researchQueueScoreFor(facts, { historicalBoost: 50 }), Math.min(100, baseline + 5));
});

test('conflict task details and event types survive normalisation', () => {
  const { researchNormalizeRecord } = harness();
  const record = researchNormalizeRecord({
    personId: 'I1',
    researchTasks: [{
      id: 'conflict-task', label: 'Resolve conflicting facts', opportunity: 'conflicting-facts',
      detail: 'Birth place: Example town vs Example village', eventType: 'BIRT'
    }]
  });
  assert.equal(record.researchTasks[0].detail, 'Birth place: Example town vs Example village');
  assert.equal(record.researchTasks[0].eventType, 'BIRT');
});

test('conflict event links select the requested individual event or shared family event', () => {
  const firstBirth = { type: 'BIRT', ordinal: 0, date: '1880' };
  const secondBirth = { type: 'BIRT', ordinal: 4, date: '1885' };
  const firstMarriage = { type: 'MARR', ordinal: -1, familyId: 'F1', date: '1900' };
  const secondMarriage = { type: 'MARR', ordinal: -1, familyId: 'F2', date: '1920' };
  const person = { id: 'I1', name: 'Alex Example', events: [firstBirth, secondBirth] };
  const opened = [];
  const context = vm.createContext({
    researchMode: false, state: { people: new Map([['I1', person]]) },
    researchCleanId: (id) => id, setFocus: () => {},
    lifeEventTypes: [{ key: 'BIRT', tag: 'BIRT' }, { key: 'MARR', tag: 'MARR' }],
    marriageEventsFor: () => [firstMarriage, secondMarriage],
    openLifeEventEditor: (who, event) => opened.push({ who, event })
  });
  vm.runInContext(slice('function researchOpenEvent(', 'const researchTabs ='), context);
  assert.equal(context.researchOpenEvent('I1', 'BIRT', { ordinal: 4 }), true);
  assert.equal(opened[0].who, person);
  assert.equal(opened[0].event, secondBirth);
  assert.equal(context.researchOpenEvent('I1', 'MARR', { ordinal: -1, familyId: 'F2' }), true);
  assert.equal(opened[1].event, secondMarriage);
});

// A person with everything filled in; tests remove what they are testing.
function fullPerson(overrides = {}) {
  return {
    id: 'I1', name: 'John Smith', givenName: 'John', surname: 'Smith', sex: 'M',
    sourceIds: ['S1'],
    mediaPaths: ['photos/john.jpg'],
    events: [
      { type: 'BIRT', date: '4 MAR 1845', place: 'Leeds, Yorkshire, England', notes: ['Baptised at St Peter.'] },
      { type: 'DEAT', date: '2 JAN 1901', place: 'Leeds, Yorkshire, England' },
      { type: 'MARR', date: '1869', place: 'Leeds' },
      { type: 'OCCU', date: '1881', place: 'Leeds' },
      { type: 'RESI', date: '1881', place: 'Leeds' }
    ],
    ...overrides
  };
}

const fullRelations = { parents: ['P1', 'P2'], children: ['C1'], partners: ['W1'] };

function fullFacts(api, person = fullPerson(), relations = fullRelations) {
  return api.researchFacts(person, { relations, profileImage: true, biography: 'A short biography.' });
}

test('a complete profile scores 100% now that every weight is earnable, and the weights total 100', () => {
  const api = harness();
  const config = api.defaultResearchConfig();
  const weightTotal = Object.values(config.weights).reduce((total, value) => total + value, 0);
  const queueTotal = Object.values(config.queue).reduce((total, value) => total + value, 0);
  assert.equal(weightTotal, 100);
  assert.equal(queueTotal, 100);
  const result = api.researchScoreFor(fullFacts(api), config);
  assert.equal(result.score, 100);
  assert.equal(result.criteria.birthEvent, 15);
  assert.equal(result.criteria.childrenLinked, 5);
  assert.equal(result.normalized, false, 'a deceased person is scored on every criterion');
});

test('an empty record scores only the unearned criteria, and every missing fact is an opportunity', () => {
  const api = harness();
  const person = { id: 'I2', name: 'Jane Doe', givenName: 'Jane', surname: 'Doe', events: [] };
  const facts = api.researchFacts(person, { relations: { parents: [], children: [], partners: [] } });
  const result = api.researchScoreFor(facts, api.defaultResearchConfig());
  assert.equal(result.score, 0);
  for (const type of api.researchOpportunityTypes) {
    // Naturalisation and immigration are only offered when the recorded
    // countries show a move; an empty record shows none.
    if (type.id === 'missing-naturalisation' || type.id === 'missing-immigration') continue;
    // The intelligence categories are derived from recorded facts: an empty record
    // has no conflicts, no timeline gaps and no recommendations to make.
    if (type.id === 'conflicting-facts' || type.id === 'timeline-gaps' || type.id === 'research-recommendations') continue;
    assert.equal(api.researchMatchesOpportunity(facts, type.id), true, `${type.id} should match an empty record`);
  }
  assert.equal(api.researchMatchesOpportunity(facts, 'missing-naturalisation'), false, 'no move, no naturalisation suggestion');
  assert.equal(api.researchMatchesOpportunity(facts, 'missing-immigration'), false, 'no countries, no immigration suggestion');
});

test('immigration is only offered when birth and death countries differ', () => {
  const api = harness();
  const countries = { 'Hamburg, Germany': 'Germany', 'Melbourne, Australia': 'Australia' };
  const countryOf = (place) => countries[place] || '';
  const record = (birthPlace, deathPlace) => api.researchFacts({
    id: 'I9',
    events: [
      { type: 'BIRT', date: '1860', place: birthPlace },
      { type: 'DEAT', date: '1930', place: deathPlace }
    ]
  }, { countryOf });
  assert.equal(api.researchMatchesOpportunity(record('Hamburg, Germany', 'Melbourne, Australia'), 'missing-immigration'), true, 'a move between countries is suggested');
  assert.equal(api.researchMatchesOpportunity(record('Hamburg, Germany', 'Hamburg, Germany'), 'missing-immigration'), false, 'same country is not');
  assert.equal(api.researchMatchesOpportunity(record('Hamburg, Germany', ''), 'missing-immigration'), false, 'no death country is not');
});

test('each opportunity is driven by its own fact', () => {
  const api = harness();
  const facts = fullFacts(api);
  assert.equal(api.researchMatchesOpportunity(facts, 'missing-birth'), false);
  assert.equal(api.researchMatchesOpportunity(facts, 'missing-birth-place'), false);
  assert.equal(api.researchMatchesOpportunity(facts, 'missing-death'), false);
  assert.equal(api.researchMatchesOpportunity(facts, 'missing-sources'), false);
  assert.equal(api.researchMatchesOpportunity(facts, 'missing-profile-image'), false);
  assert.equal(api.researchMatchesOpportunity(facts, 'missing-biography'), false);
  assert.equal(api.researchMatchesOpportunity(facts, 'missing-marriage'), false);
  // Facts this profile does not record.
  assert.equal(api.researchMatchesOpportunity(facts, 'missing-census'), true);
  assert.equal(api.researchMatchesOpportunity(facts, 'missing-burial'), true);
  // A year alone is not a place.
  const yearOnly = api.researchFacts({ id: 'I3', events: [{ type: 'BIRT', date: '1850', place: '1850' }] });
  assert.equal(api.researchMatchesOpportunity(yearOnly, 'missing-birth-place'), true);
});

test('a spouse family counts as a marriage even without a MARR event', () => {
  const api = harness();
  const person = { id: 'I4', events: [] };
  const married = api.researchFacts(person, { relations: { parents: [], children: [], partners: ['W1'] } });
  const single = api.researchFacts(person, { relations: { parents: [], children: [], partners: [] } });
  assert.equal(api.researchMatchesOpportunity(married, 'missing-marriage'), false);
  assert.equal(api.researchMatchesOpportunity(single, 'missing-marriage'), true);
});

test('the queue score rewards low completeness, favourites, brick walls and priority', () => {
  const api = harness();
  const config = api.defaultResearchConfig();
  const person = { id: 'I5', events: [] };
  const facts = api.researchFacts(person, { relations: { parents: [], children: [], partners: [] } });
  const bare = api.researchQueueScoreFor(facts, { config, researchScore: 0 });
  const favoured = api.researchQueueScoreFor(facts, { config, researchScore: 0, favourite: true });
  const brick = api.researchQueueScoreFor(facts, { config, researchScore: 0, brickWall: true });
  const critical = api.researchQueueScoreFor(facts, { config, researchScore: 0, priority: 'critical' });
  assert.ok(bare > 0 && bare <= 100);
  assert.equal(favoured, Math.min(100, bare + config.queue.favourite));
  assert.ok(brick > bare);
  assert.ok(critical > bare);
  // A complete, documented profile drops far down the queue.
  const complete = api.researchQueueScoreFor(fullFacts(api), { config, researchScore: 96 });
  assert.ok(complete < bare, `${complete} should be below ${bare}`);
  // The result never leaves 0-100.
  assert.equal(api.researchQueueScoreFor(facts, { config, researchScore: 0, favourite: true, brickWall: true, priority: 'critical', recentActivity: true, openTasks: 9, status: 'backlog' }), 100);
});

test('the recommendation wording follows the threshold', () => {
  const api = harness();
  assert.equal(api.researchPriorityRecommendation(95, 80), 'Research Immediately');
  assert.equal(api.researchPriorityRecommendation(70, 80), 'Research Soon');
  assert.equal(api.researchPriorityRecommendation(55, 80), 'Schedule Research');
  assert.equal(api.researchPriorityRecommendation(35, 80), 'Review Later');
  assert.equal(api.researchPriorityRecommendation(5, 80), 'Low Priority');
});

test('suggested tasks follow the missing facts, in catalogue order, capped at six', () => {
  const api = harness();
  const person = { id: 'I6', events: [] };
  const facts = api.researchFacts(person);
  const tasks = api.researchSuggestedTasks(facts);
  assert.equal(tasks.length, 6);
  assert.equal(tasks[0].label, 'Find Birth Record');
  assert.equal(tasks[1].label, 'Find Birth Location');
  const one = api.researchSuggestedTasks({ ...facts, birth: true, birthPlace: 'Leeds', married: true, death: true, deathPlace: 'Leeds', parents: 2, children: 1 }, {});
  assert.ok(one.every((task) => !['Find Birth Record', 'Find Death Record', 'Identify parents'].includes(task.label)));
});

test('url templates fill from the search context and fall back to the plain url', () => {
  const api = harness();
  const person = fullPerson();
  const facts = fullFacts(api);
  const context = api.researchSearchContext(facts, person, 'England');
  assert.equal(context.FIRSTNAME, 'John');
  assert.equal(context.SURNAME, 'Smith');
  assert.equal(context.BIRTHYEAR, 1845);
  assert.equal(context.DEATHYEAR, 1901);

  const freeBmd = { url: 'https://www.freebmd.org.uk/', searchUrl: 'https://www.freebmd.org.uk/cgi/search.pl?surname={SURNAME}&given={FIRSTNAME}&start={BIRTHYEAR}&end={BIRTHYEAR}' };
  assert.equal(
    api.researchSourceUrl(freeBmd, context),
    'https://www.freebmd.org.uk/cgi/search.pl?surname=Smith&given=John&start=1845&end=1845'
  );
  // A source with no placeholders lands on its search page.
  const scotlandspeople = { url: 'https://www.scotlandspeople.gov.uk/search-our-records', searchUrl: 'https://www.scotlandspeople.gov.uk/search-our-records' };
  assert.equal(api.researchSourceUrl(scotlandspeople, context), scotlandspeople.url);
  // A placeholder with no value collapses its separator instead of leaving "&&".
  const partial = api.researchFillUrlTemplate('https://example.org/s?a={FIRSTNAME}&b={PLACE}', { FIRSTNAME: 'Ann', SURNAME: '' });
  assert.equal(partial, 'https://example.org/s?a=Ann&b=');
  // Nothing available at all returns empty, so the caller uses the plain url.
  assert.equal(api.researchFillUrlTemplate('https://example.org/s?q={FULLNAME}', {}), '');
});

test('source recommendations respect the country, the event type, disabled sources and priority', () => {
  const api = harness();
  const sources = [
    { id: 'familysearch', name: 'FamilySearch', countries: ['Global'], eventTypes: ['all'], priority: 100 },
    { id: 'trove', name: 'Trove', countries: ['Australia'], eventTypes: ['newspaper', 'obituary'], priority: 96 },
    { id: 'ryerson', name: 'Ryerson Index', countries: ['Australia'], eventTypes: ['death', 'obituary'], priority: 94 },
    { id: 'freebmd', name: 'FreeBMD', countries: ['England and Wales', 'England', 'Wales'], eventTypes: ['birth', 'death', 'marriage'], priority: 95 },
    { id: 'archion', name: 'Archion', countries: ['Germany'], eventTypes: ['birth'], priority: 95 }
  ];
  const australia = api.researchRecommendSources({}, {}, { sources, country: 'Australia', eventType: 'obituary' });
  assert.deepEqual(JSON.parse(JSON.stringify(australia.map((entry) => entry.id))), ['trove', 'ryerson', 'familysearch']);
  // A country-specific source outranks a global one of similar priority; a
  // disabled one never appears.
  const england = api.researchRecommendSources({}, {}, { sources, country: 'England', eventType: 'birth' });
  assert.deepEqual(JSON.parse(JSON.stringify(england.map((entry) => entry.id))), ['freebmd', 'familysearch']);
  const disabled = api.researchRecommendSources({}, {}, { sources, country: 'England', eventType: 'birth', disabled: ['FREEBMD'] });
  assert.deepEqual(JSON.parse(JSON.stringify(disabled.map((entry) => entry.id))), ['familysearch']);
  // An obituary search still accepts a source that indexes deaths.
  const germany = api.researchRecommendSources({}, {}, { sources, country: 'Germany', eventType: 'death' });
  assert.ok(!germany.some((entry) => entry.id === 'archion'), 'a birth-only source is not offered for a death search');
});

test('the stored record is normalised: unknown values, wrapped ids and old task shapes', () => {
  const api = harness();
  const record = api.researchNormalizeRecord({
    personId: '@I1465@',
    status: 'In Progress',
    priority: 'urgent',
    addedDate: '2026-01-02T00:00:00Z',
    researchScore: 62,
    queueScore: 120,
    researchTasks: [{ text: 'Find Birth Location', done: 1 }, { label: '' }, null, { label: 'Attach sources' }],
    activity: [{ date: '2026-01-02T00:00:00Z', text: 'Added.' }, {}]
  });
  assert.equal(record.personId, 'I1465');
  assert.equal(record.status, 'in-progress');
  assert.equal(record.priority, 'medium', 'an unknown priority falls back to medium');
  assert.equal(record.queueScore, 100, 'the queue score is clamped to 0-100');
  assert.equal(record.researchTasks.length, 2);
  assert.equal(record.researchTasks[0].label, 'Find Birth Location');
  assert.equal(record.researchTasks[0].done, true);
  assert.equal(record.activity.length, 1);
  assert.equal(api.researchNormalizeRecord({ personId: '' }), null);
  assert.equal(api.researchNormalizeRecord(null), null);
});

test('a brick wall flag keeps a backlog record in the brick wall column', () => {
  const api = harness();
  const record = api.researchNormalizeRecord({ personId: 'I7', status: 'backlog', brickWall: true });
  assert.equal(record.brickWall, true);
  assert.equal(record.status, 'brick-wall');
  const completed = api.researchNormalizeRecord({ personId: 'I8', status: 'completed', brickWall: true });
  assert.equal(completed.status, 'completed', 'finished research stays completed');
});

test('custom sources are normalised and unusable ones are dropped', () => {
  const api = harness();
  const source = api.researchNormalizeSource({ id: 'My Archive!', name: 'My Archive', url: 'https://example.org', countries: 'Germany', priority: '70' });
  assert.equal(source.id, 'my-archive');
  assert.ok(Array.isArray(source.countries));
  assert.equal(source.priority, 70);
  assert.equal(source.custom, true);
  assert.equal(api.researchNormalizeSource({ name: 'No id' }), null);
  assert.equal(api.researchNormalizeSource({ id: 'x' }), null);
});

test('saved configuration merges over the defaults and ignores bad values', () => {
  const api = harness();
  const config = api.researchNormalizeConfig({ weights: { birthEvent: 20, bogus: 50, deathEvent: -1 }, queue: { favourite: 12 }, urgentThreshold: 70, nextLimit: 5 });
  assert.equal(config.weights.birthEvent, 20);
  assert.equal(config.weights.deathEvent, 15, 'a negative weight is ignored');
  assert.equal(config.weights.sources, 10, 'untouched weights keep their default');
  assert.equal(config.weights.bogus, undefined);
  assert.equal(config.queue.favourite, 12);
  assert.equal(config.urgentThreshold, 70);
  assert.equal(config.nextLimit, 5);
});

test('score bands, years and recent records', () => {
  const api = harness();
  assert.equal(api.researchScoreBand(0).key, 'red');
  assert.equal(api.researchScoreBand(25).key, 'red');
  assert.equal(api.researchScoreBand(26).key, 'orange');
  assert.equal(api.researchScoreBand(51).key, 'yellow');
  assert.equal(api.researchScoreBand(76).key, 'light-green');
  assert.equal(api.researchScoreBand(91).key, 'green');
  assert.equal(api.researchScoreBand(100).key, 'green');
  assert.equal(api.researchYear('ABT 1845'), 1845);
  assert.equal(api.researchYear('unknown'), null);
  // 1900 is 126 years before the reference year: too old to be a recent record.
  assert.equal(api.researchIsRecent({ birthDate: '1900', deathDate: '' }, 2026), false);
  assert.equal(api.researchIsRecent({ birthDate: '1950', deathDate: '' }, 2026), true);
  assert.equal(api.researchIsRecent({ birthDate: '', deathDate: '2005' }, 2026), true);
  assert.equal(api.researchIsRecent({ birthDate: '1700', deathDate: '1750' }, 2026), false);
});

test('a queue score of 100 is still labelled the highest recommendation', () => {
  const api = harness();
  const facts = api.researchFacts({ id: 'I9', events: [] });
  const score = api.researchQueueScoreFor(facts, { researchScore: 0, favourite: true, brickWall: true, priority: 'critical', openTasks: 3, recentActivity: true });
  assert.equal(score, 100);
  assert.equal(api.researchPriorityRecommendation(score, 80), 'Research Immediately');
  const suggestion = api.researchSuggestion(facts, { brickWall: true });
  assert.match(suggestion, /Brick wall/);
});
