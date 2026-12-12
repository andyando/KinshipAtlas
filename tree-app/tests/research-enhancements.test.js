'use strict';
// The 2026-11-28 enhancements: living-person rules, naturalisation targeting,
// individual task acceptance, the Biography/Award events, the media category
// rename with migration, keyword classification rules, and the Administration
// centre that now owns the Historic City Names List and the media folder.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const readme = fs.readFileSync(path.join(root, '..', 'README.md'), 'utf8');

function slice(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `missing ${startMarker}`);
  return source.slice(start, end);
}

// The pure scoring rules, loaded from app.js into a sandbox.
function coreHarness() {
  const context = vm.createContext({ window: {}, console });
  vm.runInContext(slice('function defaultResearchConfig() {', '// ---------- Storage'), context);
  vm.runInContext(`
    this.api = {
      researchFacts, researchScoreFor, researchMatchesOpportunity, researchSuggestedTasks,
      researchIsPotentiallyLiving, researchQueueScoreFor, researchNaturalisationApplies,
      researchDeathOpportunities, researchLivingAgeYears, defaultResearchConfig
    };`, context);
  return context.api;
}

// The keyword-rule module, loaded from app.js into a sandbox.
function ruleHarness() {
  const context = vm.createContext({ window: {}, console });
  // Module 25 is one contiguous block in app.js: the storage key, the
  // classification ids, the default rules, the matcher helpers and the
  // normalisers. The tool module's banner marks where it ends.
  vm.runInContext(slice('const mediaClassificationStorageKey =', '// ---------- Building the suggestions ----------'), context);
  vm.runInContext(`
    this.api = {
      mediaClassificationMatches, mediaClassificationFor, mediaClassificationMatchesFor,
      mediaClassificationNormalizeRule, mediaClassificationEffectiveRules, mediaClassificationImportRules,
      mediaClassificationIds, defaultMediaClassificationRules
    };`, context);
  return context.api;
}

const person = (overrides = {}) => ({
  id: 'I1', name: 'Test Person', givenName: 'Test', surname: 'Person', sex: 'M',
  sourceIds: [], mediaPaths: [], events: [], ...overrides
});

// ---------- Part 1: living people ----------

test('a person with no death and a recent birth is potentially living', () => {
  const api = coreHarness();
  const recent = api.researchFacts(person({ events: [{ type: 'BIRT', date: '1945' }] }));
  assert.equal(api.researchIsPotentiallyLiving(recent, 2026), true, '81 years old with no death');
  const old = api.researchFacts(person({ events: [{ type: 'BIRT', date: '1910' }] }));
  assert.equal(api.researchIsPotentiallyLiving(old, 2026), false, '116 years old: death research allowed');
  const dead = api.researchFacts(person({ events: [{ type: 'BIRT', date: '1945' }, { type: 'DEAT', date: '2020' }] }));
  assert.equal(api.researchIsPotentiallyLiving(dead, 2026), false, 'a recorded death is never living');
  const unknown = api.researchFacts(person());
  assert.equal(api.researchIsPotentiallyLiving(unknown, 2026), false, 'no birth year means no assumption');
});

test('the living window is exactly 90 years', () => {
  const api = coreHarness();
  assert.equal(api.researchLivingAgeYears, 90);
  const at90 = api.researchFacts(person({ events: [{ type: 'BIRT', date: '1936' }] }));
  const at91 = api.researchFacts(person({ events: [{ type: 'BIRT', date: '1935' }] }));
  assert.equal(api.researchIsPotentiallyLiving(at90, 2026), true);
  assert.equal(api.researchIsPotentiallyLiving(at91, 2026), false);
});

test('death criteria are removed from the denominator, not scored as zero', () => {
  const api = coreHarness();
  const config = api.defaultResearchConfig();
  // Everything documented except a death.
  const facts = api.researchFacts(person({
    sourceIds: ['S1'], mediaPaths: ['p.jpg'],
    events: [
      { type: 'BIRT', date: '1945', place: 'Sydney, Australia' },
      { type: 'MARR', date: '1970' }, { type: 'OCCU' }, { type: 'RESI' }
    ]
  }), { relations: { parents: ['P'], children: ['C'], partners: ['W'] }, profileImage: true, biography: 'A life.' });
  const living = api.researchScoreFor(facts, config, { referenceYear: 2026 });
  assert.equal(living.living, true);
  assert.equal(living.normalized, true);
  assert.equal(living.score, 100, 'a fully documented living person is complete, not penalised');
  assert.equal(living.possible, 76, 'death event (15) and death location (5) leave the denominator, over the 96 that can be earned');
  // The same facts with a death recorded score the same way, over a larger total.
  const withDeath = { ...facts, death: true, deathDate: '2020', deathPlace: 'Sydney' };
  const deceased = api.researchScoreFor(withDeath, config, { referenceYear: 2026 });
  assert.equal(deceased.possible, 96);
  assert.equal(deceased.normalized, false);
});

test('a living person generates no death-related opportunity or task', () => {
  const api = coreHarness();
  const facts = api.researchFacts(person({ events: [{ type: 'BIRT', date: '1990' }] }));
  for (const id of ['missing-death', 'missing-death-place', 'missing-burial', 'missing-probate', 'missing-obituary']) {
    assert.equal(api.researchDeathOpportunities.has(id), true, `${id} is a death category`);
    assert.equal(api.researchMatchesOpportunity(facts, id, { referenceYear: 2026 }), false, `${id} is suppressed`);
  }
  const tasks = api.researchSuggestedTasks(facts, { limit: 20, referenceYear: 2026 }).map((task) => task.label);
  for (const forbidden of ['Find Death Record', 'Find Death Location', 'Find burial record', 'Look for probate', 'Search for an obituary']) {
    assert.ok(!tasks.includes(forbidden), `no "${forbidden}" for a living person`);
  }
  // The same person, old enough that a death is expected, does get them.
  const old = api.researchFacts(person({ events: [{ type: 'BIRT', date: '1850' }] }));
  assert.equal(api.researchMatchesOpportunity(old, 'missing-death', { referenceYear: 2026 }), true);
  assert.ok(api.researchSuggestedTasks(old, { limit: 20, referenceYear: 2026 }).some((task) => task.label === 'Find Death Record'));
});

test('a living person is not pushed up the queue for having no death record', () => {
  const api = coreHarness();
  const config = api.defaultResearchConfig();
  const livingFacts = api.researchFacts(person({ events: [{ type: 'BIRT', date: '1990' }] }));
  const deadFacts = api.researchFacts(person({ events: [{ type: 'BIRT', date: '1850' }] }));
  const livingScore = api.researchQueueScoreFor(livingFacts, { config, researchScore: 50, referenceYear: 2026 });
  const deadScore = api.researchQueueScoreFor(deadFacts, { config, researchScore: 50, referenceYear: 2026 });
  assert.ok(livingScore < deadScore, 'the missing death does not add queue weight to a living person');
});

// ---------- Part 2: naturalisation ----------

test('naturalisation is only suggested when the recorded countries differ', () => {
  const api = coreHarness();
  const moved = api.researchFacts(person({
    events: [
      { type: 'BIRT', date: '1871', place: 'Breslau, Germany' },
      { type: 'DEAT', date: '1954', place: 'Sydney, Australia' }
    ]
  }), { countryOf: (place) => (/australia/i.test(place) ? 'Australia' : /germany|preussen/i.test(place) ? 'Germany' : '') });
  assert.equal(api.researchNaturalisationApplies(moved), true);
  assert.equal(api.researchMatchesOpportunity(moved, 'missing-naturalisation'), true);

  const stayed = api.researchFacts(person({
    events: [
      { type: 'BIRT', date: '1882', place: 'Sydney, Australia' },
      { type: 'DEAT', date: '1954', place: 'Melbourne, Australia' }
    ]
  }), { countryOf: () => 'Australia' });
  assert.equal(api.researchNaturalisationApplies(stayed), false, 'born and died in the same country');

  const noDeathPlace = api.researchFacts(person({
    events: [
      { type: 'BIRT', date: '1845', place: 'Leeds, England' },
      { type: 'DEAT', date: '1901' }
    ]
  }), { countryOf: (place) => (/england/i.test(place) ? 'England' : '') });
  assert.equal(api.researchNaturalisationApplies(noDeathPlace), false, 'no death country, no suggestion');
});

test('naturalisation does not contribute to the Research Score', () => {
  const api = coreHarness();
  const config = api.defaultResearchConfig();
  const criteria = Object.keys(api.researchScoreFor(api.researchFacts(person()), config).criteria);
  assert.ok(!criteria.some((key) => /natural/i.test(key)), 'no naturalisation criterion exists');
  assert.equal(Object.values(config.weights).reduce((total, value) => total + value, 0), 100);
});

// ---------- Part 4: individual suggestion acceptance ----------

test('accepting one suggestion adds only that task and removes it from the list', () => {
  const accept = slice('function researchAcceptSuggestions(personId, ids = null)', '// ---------- Rendering helpers ----------');
  assert.match(accept, /const wanted = ids \? new Set\(ids\) : null/, 'the ids to accept are honoured');
  assert.match(accept, /if \(wanted && !wanted\.has\(suggestion\.id\)\) continue/, 'other suggestions are skipped');
  assert.match(accept, /record\.ignoredSuggestions = .*filter\(\(id\) => !\(wanted \? wanted\.has\(id\) : true\)\)/, 'an accepted suggestion stops being pending');
  // Missing Information is the only suggestion surface: one card per gap, each a
  // single click that creates the task. There is no separate suggestions panel.
  const gaps = slice('function researchMissingInformation(facts', 'function researchGapDetail(type, facts)');
  assert.match(gaps, /researchTaskFromOpportunity: type\.id/, 'each gap card has its own Add Task');
  assert.match(gaps, /researchAddAllGaps/, 'Add All To Tasks creates one task per gap');
  assert.match(gaps, /research-gap-card-detail/, 'each card says what is missing');
  assert.match(gaps, /Suggested action:/, 'each card names the recommended action');
  assert.ok(!source.includes('Clear suggestions'), 'the separate suggestions panel is gone');
  assert.match(source, /ignoredSuggestions/, 'dismissed suggestions stay dismissed');
});

// ---------- Part 3: the timeline is hidden ----------

test('the activity timeline is not rendered, but the data is kept', () => {
  const workspace = slice('function renderResearchWorkspace(container)', 'function renderResearchPreview(container)');
  assert.ok(!workspace.includes('Activity Timeline'), 'nothing renders the timeline');
  // The record still stores and appends activity.
  assert.match(source, /activity: \[\]/, 'a new record keeps an activity array');
  assert.match(slice('function researchLog(record, text)', '// ---------- Tree analysis'), /record\.activity = /, 'researchLog still records');
});

// ---------- Parts 5 and 6: event types ----------

test('Biography is a life event with a long-text editor and a TITL headline', () => {
  assert.match(source, /\{ key: 'BIO', label: 'Biography', tag: 'EVEN', type: 'Biography'/, 'Biography is registered');
  assert.match(source, /mode: 'longtext'/, 'it uses the long-text mode');
  assert.ok(html.includes('id="lifeEventLongText"'), 'a multi-line area exists');
  assert.match(html, /<textarea id="lifeEventLongText"[^>]*rows="12"/, 'the area is tall');
  assert.ok(html.includes('id="lifeEventTitleText"'), 'a title field exists');
  // Long text is written as NOTE plus CONT lines and read back.
  assert.match(slice('function longTextNoteLines(text)', 'function setLifeEventLongNote'), /3 CONT/, 'paragraphs become CONT lines');
  const parser = vm.createContext({});
  vm.runInContext(slice('const eventNames = {', 'const countryFlagAliases')
    + fs.readFileSync(path.join(root, 'src', 'modules', '03-gedcom-primitives.js'), 'utf8')
    + fs.readFileSync(path.join(root, 'src', 'modules', '05-gedcom-parse.js'), 'utf8'), parser);
  const parsed = parser.parseGedcom([
    '0 HEAD', '0 @I1@ INDI', '1 NAME Sample /Example/', '1 EVEN', '2 TYPE Biography',
    '2 TITL Example life story', '2 NOTE First paragraph', '3 CONT Second paragraph',
    '2 OBJE', '3 FILE story.pdf', '3 TITL Attached document title', '0 TRLR'
  ].join('\n'));
  assert.equal(parsed.people.get('I1').events[0].title, 'Example life story',
    'the parser reads the event headline, not an attached document title');
});

test('Biography contributes to the Research Score', () => {
  const workspace = slice('function researchBiographyText(person)', '// True when a recorded media path');
  assert.match(workspace, /\^biography\$/i, 'a Biography event is recognised');
  assert.match(workspace, /event\.title/, 'its title counts');
});

test('Award/Certificate/Honour/Medal is a life event', () => {
  assert.match(source, /key: 'AWARD', label: 'Award\/Certificate\/Honour\/Medal'/, 'the event exists');
});

test('Petition is renamed to Election/Petition throughout', () => {
  assert.ok(!html.includes('>Petition<'), 'no standalone Petition label remains in the page');
  assert.match(source, /\['petition', 'Election\/Petition'\]/, 'the media classification is renamed');
  assert.ok(!/\[.petition., .Petition.\]/.test(source), 'the old media label is gone');
});

// ---------- Part 7: media category rename and migration ----------

test('the media category rename keeps stored ids and migrates older labels', () => {
  assert.match(source, /\['certificate', 'Award\/Certificate\/Honour\/Medal'\]/, 'Certificate is renamed');
  const aliases = slice('const mediaTypeLabelAliases = {', 'const mediaTypeStorageKey');
  assert.match(aliases, /'election\/petition': 'petition'/, 'an older Election/Petition label maps to the id');
  assert.match(aliases, /'award\/certificate\/honour\/medal': 'certificate'/, 'an older Award label maps to the id');
  assert.match(slice('function loadMediaTypes(storageKey)', 'function saveMediaTypes'), /mediaTypeLabelAliases\[/, 'loading applies the aliases');
});

// ---------- Part 8: keyword rules ----------

test('keyword matching is whole-word, case-insensitive and priority-ordered', () => {
  const api = ruleHarness();
  assert.equal(api.mediaClassificationMatches('obituary', 'The Obituary of John Smith'), true);
  assert.equal(api.mediaClassificationMatches('medal', 'a medallion'), false, 'whole words only');
  assert.equal(api.mediaClassificationMatches('death', 'deaths-head butterfly'), false);
  const obituary = api.mediaClassificationFor('Obituary: death notice for John Smith');
  assert.equal(obituary.classification, 'death');
  // Both "obituary" and "death notice" have priority 100 and map to Death; the
  // documented tie-break picks the longer keyword, which is the safer match.
  assert.equal(obituary.rule.keyword, 'death notice', 'the longest keyword wins a priority tie');
  assert.equal(api.mediaClassificationFor('Obituary for John Smith').rule.keyword, 'obituary');
  const military = api.mediaClassificationFor('Military service file');
  assert.equal(military.rule.keyword, 'military service', 'the longer phrase beats the single word');
  assert.equal(api.mediaClassificationFor('Membership certificate for Example Society').classification, 'membership');
  // A generic word still matches; text with no keyword at all does not.
  assert.equal(api.mediaClassificationFor('a photograph of a farm').classification, 'family-photo');
  assert.equal(api.mediaClassificationFor('a scanned page of handwriting'), null, 'no match means no suggestion');
});

test('the built-in dictionary maps the documented keywords', () => {
  const api = ruleHarness();
  const map = new Map(api.defaultMediaClassificationRules.map((rule) => [rule.keyword, rule.classification]));
  assert.equal(map.get('obituary'), 'death');
  assert.equal(map.get('death notice'), 'death');
  assert.equal(map.get('birth certificate'), 'birth');
  assert.equal(map.get('military service'), 'military-records');
  assert.equal(map.get('medal'), 'certificate');
  assert.equal(map.get('census'), 'census');
});

test('a rule can only target a classification the library has', () => {
  const api = ruleHarness();
  assert.ok(api.mediaClassificationIds.includes('certificate'));
  assert.equal(api.mediaClassificationNormalizeRule({ keyword: 'x', classification: 'not-a-class' }), null);
  assert.equal(api.mediaClassificationNormalizeRule({ keyword: '', classification: 'death' }), null);
  const rule = api.mediaClassificationNormalizeRule({ keyword: ' Obituary ', classification: 'Death', priority: '250', enabled: false, description: 'x' });
  assert.equal(rule.keyword, 'Obituary');
  assert.equal(rule.classification, 'death');
  assert.equal(rule.priority, 250);
  assert.equal(rule.enabled, false);
});

test('saved rules override defaults and a deleted default stays deleted', () => {
  const api = ruleHarness();
  const effective = api.mediaClassificationEffectiveRules({
    rules: [{ id: 'obituary', keyword: 'obituary', classification: 'certificate', priority: 100, enabled: true }],
    deleted: ['census']
  });
  const byId = new Map(effective.map((rule) => [rule.id, rule]));
  assert.equal(byId.get('obituary').classification, 'certificate', 'the override wins');
  assert.equal(byId.has('census'), false, 'a deleted default is gone');
  assert.ok(byId.size >= api.defaultMediaClassificationRules.length - 1);
});

test('importing rules accepts a list or { rules } and reports rejects', () => {
  const api = ruleHarness();
  const ok = api.mediaClassificationImportRules(JSON.stringify([
    { keyword: 'burial', classification: 'death' },
    { keyword: 'nonsense', classification: 'not-real' }
  ]));
  assert.equal(ok.rules.length, 1);
  assert.equal(ok.rejected, 1);
  const wrapped = api.mediaClassificationImportRules(JSON.stringify({ rules: [{ keyword: 'map', classification: 'map-plan' }] }));
  assert.equal(wrapped.rules.length, 1);
  assert.match(api.mediaClassificationImportRules('not json').error, /valid JSON/);
  assert.match(api.mediaClassificationImportRules('{"nope":1}').error, /list of rules/);
});

test('the classification tool reads source text and keeps an undo snapshot', () => {
  const tool = slice('function mediaClassificationSourceText(path, links)', '// ---------- Review dialog ----------');
  assert.match(tool, /state\.sources\.get\(sourceId\)/, 'source records are read');
  assert.match(tool, /source\.title, source\.author, source\.text, source\.description/, 'title, author and text are used');
  assert.match(tool, /mediaClassificationUndoStack\.push\(previous\)/, 'the previous values are kept for Undo');
  assert.match(tool, /const before = state\.mediaTypes\.get\(key\) \|\| ''/, 'the previous value is read before writing');
});

test('classification review omits current classifications that already match the suggestion', () => {
  const context = vm.createContext({
    state: {
      people: new Map([['I1', person({ mediaPaths: ['correct.jpg', 'change.jpg', 'new.jpg', 'no-rule.jpg', 'PROTECTED.JPG'] })]]),
      families: new Map(), sources: new Map(),
      mediaTypes: new Map([['correct.jpg', 'portrait'], ['change.jpg', 'birth'], ['protected.jpg', 'portrait']])
    },
    normalizeMediaPath: (path) => path.toLowerCase(),
    mediaTypeOptions: [['portrait', 'Portrait'], ['birth', 'Birth']],
    mediaClassificationFor: (text) => text.includes('no-rule') ? null
      : text.includes('PROTECTED') ? { classification: 'birth', rule: { id: 'birth', keyword: 'birth' } }
      : { classification: 'portrait', rule: { id: 'portrait', keyword: 'portrait', description: 'Portrait' } }
  });
  vm.runInContext(slice('function mediaClassificationSourceText(path, links)', 'let mediaClassificationRows ='), context);
  const rows = vm.runInContext('mediaClassificationScan([])', context);
  assert.deepEqual(Array.from(rows, (row) => row.path), ['change.jpg', 'new.jpg']);
});

// ---------- Parts 9 and 10: Administration ----------

test('Administration is a Settings entry and a page', () => {
  assert.ok(html.includes('id="administrationMenuButton"'), 'the menu entry exists');
  assert.match(html, /Administration/, 'it is labelled Administration');
  assert.ok(html.includes('id="administrationView"'), 'the page exists');
  assert.match(source, /function setAdministrationMode\(on\)/, 'it has its own mode');
  assert.match(source, /window\.KinshipAdministration = \{/, 'it has a public surface');
});

test('the Historic City Names List and the media folder moved into Administration', () => {
  assert.ok(!html.includes('id="gazetteerTopMenuButton"'), 'the old menu entry is gone');
  assert.match(html, /id="mediaButton"[^>]*hidden/, 'the old media menu entry is hidden');
  const admin = slice('const administrationSections = [', 'function renderAdministration()');
  assert.match(admin, /Historic City Names List/, 'the gazetteer is an Administration section');
  assert.match(admin, /Change Media Folder/, 'the media folder is an Administration section');
  assert.match(source, /return createHistoricalGazetteerPanel\(\)/, 'the gazetteer is embedded in the Administration page');
  assert.doesNotMatch(source, /administrationOpenGazetteer/, 'there is no separate open-list action');
  assert.match(source, /administrationChooseMediaFolder/, 'it reaches the media picker');
  assert.ok(!source.includes("querySelector('#gazetteerTopMenuButton').addEventListener"), 'no listener is left on the removed entry');
});

test('the rule administration offers add, edit, delete, enable, import and export', () => {
  const admin = slice('function administrationKeywordsPanel()', '// ---------- Historic City Names List ----------');
  for (const hook of ['administrationAddRule', 'administrationEditRule', 'administrationDeleteRule', 'administrationImportRules', 'administrationExportRules']) {
    assert.ok(admin.includes(hook), `${hook} is offered`);
  }
  assert.match(admin, /administrationRuleEnabled/, 'each rule has an Enabled toggle');
  assert.match(source, /mediaClassificationSetRuleEnabled/, 'the toggle writes through');
});

test('documentation and version history are updated', () => {
  assert.match(readme, /Administration/, 'README documents Administration');
  assert.match(readme, /Find Media\/Attachment Classifications|Media\/Attachment Classifications/, 'README documents the classification tool');
  const version = fs.readFileSync(path.join(root, 'version.js'), 'utf8');
  assert.match(version, /Election\/Petition|Award\/Certificate/, 'the release notes mention the renames');
});
