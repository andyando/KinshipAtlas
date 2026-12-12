'use strict';
// Biography Builder: the narrative engine must describe only recorded facts and
// never invent dates, places or relationships. These tests run the real module
// (src/modules/23f-biography.js) in a throwaway VM context with the helpers it
// expects to see from the rest of the app.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const moduleSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', '23f-biography.js'), 'utf8');
const analyticsSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', '23c-analytics.js'), 'utf8');
const dateRangeSource = analyticsSource.slice(analyticsSource.indexOf('function analyticsDateRange('), analyticsSource.indexOf('// A place reduced'));
const renderingSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', '10-rendering.js'), 'utf8');
const reportDateSource = renderingSource.slice(renderingSource.indexOf('  function reportDateKey('), renderingSource.indexOf('  // Specific roles'));
const familySource = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', '23i-family-events.js'), 'utf8');
const familyBiographySource = familySource.slice(familySource.indexOf('function familyEventBiographyEntry('), familySource.indexOf('function familyEventTimelineDetails('));
const familyDateSource = familySource.slice(familySource.indexOf('function familyEventDate('), familySource.indexOf('function openFamilyEventDetails('));

const person = (id, extra = {}) => ({
  id, name: `Person ${id}`, givenName: 'Person', surname: 'Test', sex: '', events: [],
  parentFamilyIds: [], spouseFamilyIds: [], sourceIds: [], mediaPaths: [],
  ...extra
});
const evt = (type, extra = {}) => ({ type, date: '', place: '', value: '', detail: '', title: '', notes: [], sources: [], mediaPaths: [], ordinal: 0, ...extra });

// Builds a harness holding the state the engine reads and the helper functions
// it calls. Only the helpers the engine actually uses are provided; anything it
// calls that is missing would fail the test, which is what we want.
function harness({ people = [], families = [], sources = [], journal = [], hypotheses = [], historicalContext = [], historicalTimeline = null, familyContext = [], settings = null, relationshipEvents = [] } = {}) {
  const state = {
    people: new Map(people.map((entry) => [entry.id, entry])),
    families: new Map(families.map((entry) => [entry.id, entry])),
    sources: new Map(sources.map((entry) => [entry.id, entry])),
    fileName: 'test.ged'
  };
  const savedSelections = new Map();
  const context = vm.createContext({
    state,
    readSelection: (key) => (savedSelections.has(key) ? JSON.parse(JSON.stringify(savedSelections.get(key))) : null),
    storeSelection: (key, value) => { savedSelections.set(key, JSON.parse(JSON.stringify(value))); return true; },
    console,
    Date,
    Math,
    JSON,
    // Journal + hypotheses
    journalEntries: () => journal,
    hypothesesFor: () => hypotheses,
    historicalApprovedContext: (personId) => historicalContext.filter((item) => item.link.personId === personId && item.link.status === 'approved'),
    familyEventsFor: (personId) => familyContext.filter((item) => item.link.personId === personId),
    timelineRelationshipEvents: () => relationshipEvents,
    journalEntryTypes: [{ id: 'note', label: 'Research Note' }, { id: 'discovery', label: 'Discovery' }],
    hypothesisStatuses: [{ id: 'open', label: 'Open' }, { id: 'likely', label: 'Likely' },
    { id: 'verified', label: 'Verified' }, { id: 'rejected', label: 'Rejected' }],
    // Kinship graph helpers
    parentsOf: (id) => {
      const p = state.people.get(id);
      const ids = new Set();
      for (const fid of p?.parentFamilyIds || []) {
        const family = state.families.get(fid);
        if (family) [family.husbandId, family.wifeId].forEach((parent) => { if (parent && parent !== id) ids.add(parent); });
      }
      return [...ids];
    },
    siblingsOf: (id) => {
      const p = state.people.get(id);
      const out = new Set();
      for (const family of state.families.values()) {
        if (!(family.childIds || []).includes(id)) continue;
        for (const child of family.childIds) if (child !== id && state.people.has(child)) out.add(child);
      }
      return [...out];
    },
    partnersOf: (id) => {
      const out = [];
      for (const family of state.families.values()) {
        if (family.husbandId !== id && family.wifeId !== id) continue;
        const partner = family.husbandId === id ? family.wifeId : family.husbandId;
        if (partner && state.people.has(partner)) out.push({ id: partner, family });
      }
      return out;
    },
    childrenOf: (id) => {
      const p = state.people.get(id);
      const out = new Set();
      for (const fid of p?.spouseFamilyIds || []) {
        const family = state.families.get(fid);
        if (family) (family.childIds || []).forEach((child) => { if (state.people.has(child)) out.add(child); });
      }
      return [...out];
    },
    // Marriages live in FAM records
    marriageEventsFor: (p) => {
      const result = [];
      for (const family of state.families.values()) {
        if (family.husbandId !== p.id && family.wifeId !== p.id) continue;
        const spouseId = family.husbandId === p.id ? family.wifeId : family.husbandId;
        for (const familyEvent of [family.marriage, family.divorce]) {
          if (!familyEvent) continue;
          result.push({ ...familyEvent, familyId: family.id, spouseId });
        }
      }
      return result;
    },
    createHeroFrameRenderer: null,
    mediaUrl: (file) => `media:${file}`,
    initials: (name) => (name || '?').slice(0, 1)
  });
  if (historicalTimeline) context.historicalRelevantTimeline = () => historicalTimeline;
  // The analytics fact key is defined in module 23c; provide the same mapping so
  // the test exercises the same behaviour the assembled app sees.
  context.analyticsFactKey = (event) => {
    const map = {
      BIRT: 'birth', DEAT: 'death', MARR: 'marriage', DIV: 'divorce', OCCU: 'occupation',
      RESI: 'residence', EDUC: 'education', GRAD: 'graduation', MILT: 'military', IMMI: 'immigration',
      EMIG: 'emigration', NATU: 'naturalisation', BURI: 'burial', CREM: 'cremation', CENS: 'census',
      BAPM: 'baptism', CHR: 'christening', CONF: 'confirmation', WILL: 'will', PROB: 'probate', RETI: 'retirement'
    };
    if (event.type === 'EVEN') {
      const d = String(event.detail || '').toLowerCase();
      if (/biograph/.test(d)) return 'biography';
      if (/award|certificate|honour|medal/.test(d)) return 'award';
      if (/military|service/.test(d)) return 'military';
      if (/travel|voyage|passenger/.test(d)) return 'travel';
      return 'custom';
    }
    return map[event.type] || String(event.type || '').toLowerCase();
  };
  vm.runInContext(`const reportMonthNames = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];`
    + reportDateSource + dateRangeSource + familyDateSource + familyBiographySource + moduleSource + `
    this.api = { biographyBuild, biographyDatePhrase, biographyLifespan, biographyTimeline,
      biographyNormalizeSettings, biographyPlainText };`, context);
  if (settings) savedSelections.set('kinship-atlas:biography-settings:v1', settings);
  // The person records as the engine sees them (same objects, not copies).
  const api = context.api;
  api.person = (id) => state.people.get(id);
  return api;
}

test('relationship milestones appear separately only in detailed biographies, including timeline-origin', () => {
  const relationshipEvents = [{ title: 'Child: Person C — Birth', event: { date: '1900', place: 'Example town' } }];
  const api = harness({ people: [person('P')], relationshipEvents });
  for (const options of [{ style: 'detailed' }, { style: 'detailed', approvedHistoricalOnly: true, timelineModel: { rows: [], byKind: new Map() } }]) {
    const section = api.biographyBuild(api.person('P'), options).sections.find((item) => item.id === 'relationship-events');
    assert.equal(section.entries[0].title, relationshipEvents[0].title);
    assert.equal(section.entries[0].date, '1900');
    assert.equal(section.entries[0].relationshipEvent, true);
  }
  assert.ok(!api.biographyBuild(api.person('P'), { style: 'standard' }).sections.some((item) => item.id === 'relationship-events'));
});

test('biography and timeline include only explicitly approved historical context', () => {
  const context = (status) => ({ link: { personId: 'P', status, commentary: `${status} commentary` },
    event: { title: `${status} event`, startDate: '1900' } });
  const api = harness({ people: [person('P', { events: [evt('BIRT', { date: '1880' })] })],
    historicalContext: ['approved', 'suggested', 'hidden', 'rejected'].map(context) });
  const bio = api.biographyBuild(api.person('P'));
  const section = bio.sections.find((item) => item.id === 'historical-context');
  assert.equal(section.entries.length, 1);
  assert.equal(section.entries[0].title, 'approved event');
  assert.match(section.entries[0].text, /approved commentary/);
  assert.ok(bio.timeline.some((row) => row.label === 'Historical context: approved event'));
  assert.ok(!JSON.stringify(bio).includes('suggested event'));
  assert.ok(!JSON.stringify(bio).includes('hidden event'));
  assert.ok(!JSON.stringify(bio).includes('rejected event'));
});

test('detailed biographies show the same matched events as labelled unapproved suggestions', () => {
  const event = { id: 'event-1', title: 'Example event', startDate: '1900', citations: [] };
  const unrelated = { id: 'other', title: 'Unrelated event', startDate: '1950', citations: [] };
  const timeline = [{ event, date: '1900', boundary: 'start', status: 'suggested', reason: 'matches birthplace country label', sourceIds: ['example-source'] }];
  const api = harness({
    people: [person('P', { events: [evt('BIRT', { date: '1880' }), evt('DEAT', { date: '1940' })] })],
    historicalTimeline: timeline,
    historicalContext: [{ event: unrelated, link: { personId: 'P', status: 'approved', commentary: '' } }]
  });

  const detailed = api.biographyBuild(api.person('P'), { style: 'detailed' });
  assert.match(detailed.sections.find((section) => section.id === 'historical-suggestions').paragraphs[0], /unapproved/);
  assert.equal(detailed.timeline.find((row) => row.historical).label, 'Historical context: Example event — start');
  assert.ok(!JSON.stringify(detailed).includes('Unrelated event'));
  const standard = api.biographyBuild(api.person('P'), { style: 'standard' });
  assert.ok(!JSON.stringify(standard).includes('Example event'));
  assert.ok(JSON.stringify(standard).includes('Unrelated event'));
});

test('timeline-generated detailed biographies retain all approvals and chronology but never matched suggestions', () => {
  const p = person('P', { events: [evt('BIRT', { date: '1880' }), evt('DEAT', { date: '1940' })] });
  const context = (status) => ({ event: { id: status, title: `${status} context`, startDate: '1900', tags: ['Migration'] },
    link: { personId: 'P', status, periods: ['occupation'], commentary: `${status} commentary` } });
  const api = harness({ people: [p], historicalContext: ['approved', 'suggested', 'rejected', 'hidden'].map(context),
    historicalTimeline: [{ event: { id: 'matched', title: 'Matched suggestion', startDate: '1890' }, date: '1890', status: 'suggested' }] });
  const model = { rows: [
    { kind: 'family', ownerId: 'P', year: 1905, date: 'ABT 1905', title: 'Family milestone', event: { place: 'Exampleland' } },
    { kind: 'life', year: null, date: '', title: 'Undated award', event: {} },
    { kind: 'historical', year: 1910, date: '1910', title: 'Matched suggestion in timeline', event: {}, status: 'suggested' },
    { kind: 'historical', year: 1900, date: '1900', title: 'Approved timeline boundary', event: {}, status: 'approved' }
  ] };
  const bio = api.biographyBuild(p, { style: 'detailed', approvedHistoricalOnly: true, timelineModel: model });
  const text = JSON.stringify(bio);
  assert.match(text, /approved commentary/);
  assert.match(text, /Historical themes: Migration/);
  assert.match(text, /Family milestone/);
  assert.match(text, /Undated award/);
  assert.match(text, /Approved timeline boundary/);
  assert.ok(!/Matched suggestion|suggested context|hidden context|rejected context/.test(text));
  assert.ok(!bio.sections.some((section) => section.id === 'historical-suggestions'));
  assert.match(bio.sections.find((section) => section.id === 'occupation').paragraphs.join(' '), /Chronological overlap does not establish/);
});

test('researcher-selected periods and possible lifetime overlap use approved context and preserve evidence', () => {
  const event = { title: 'Fictional event', startDate: '1900', endDate: '1902',
    citations: [{ sourceId: 'example-source', fields: ['startDate', 'endDate'], notes: 'Year precision.', conflicts: [] }] };
  const context = (status, periods, item = event) => ({ event: item, link: { personId: 'P', status, periods, commentary: 'A possible influence.' } });
  const api = harness({
    people: [person('P', { events: [evt('BIRT', { date: 'ABT 1880' }), evt('DEAT', { date: '1940' })] })],
    historicalContext: [context('approved', ['occupation']), context('suggested', ['education'], { ...event, title: 'Suggestion' })]
  });
  const bio = api.biographyBuild(api.person('P'));
  const occupation = bio.sections.find((section) => section.id === 'occupation');
  assert.match(occupation.paragraphs.join(' '), /researcher associated/);
  assert.match(occupation.entries[0].text, /example-source.*Year precision/);
  assert.equal(occupation.entries[0].date, '1900 – 1902');
  assert.equal(bio.sections.find((section) => section.id === 'historical-lifetime').entries[0].title, 'Other — Fictional event');
  assert.ok(!JSON.stringify(bio).includes('Suggestion'));

  const conflicting = { ...event, citations: [{ ...event.citations[0], conflicts: [{ field: 'endDate', value: '1905' }] }] };
  const withConflict = harness({ people: [api.person('P')], historicalContext: [context('approved', [], conflicting)] });
  const conflictBio = withConflict.biographyBuild(withConflict.person('P'));
  assert.ok(!conflictBio.sections.some((section) => section.id === 'historical-lifetime'));
  assert.match(conflictBio.sections.find((section) => section.id === 'historical-context').entries[0].text, /endDate: 1905/);
  const unknown = harness({ people: [person('P', { events: [evt('BIRT', { date: '1880' })] })], historicalContext: [context('approved', [])] });
  assert.ok(!unknown.biographyBuild(unknown.person('P')).sections.some((section) => section.id === 'historical-lifetime'));
});

test('a fully recorded person produces the expected narrative facts', () => {
  const api = harness({
    people: [
      person('P', {
        name: 'John Smith', givenName: 'John', surname: 'Smith', sex: 'M',
        parentFamilyIds: ['FPA'], spouseFamilyIds: ['FMA'],
        events: [evt('BIRT', { date: '1842', place: 'Melbourne, Victoria, Australia' }),
        evt('OCCU', { value: 'Carpenter', date: '1885' }),
        evt('DEAT', { date: '1912', place: 'Ballarat, Victoria, Australia' })]
      }),
      person('F', { name: 'William Smith', sex: 'M' }),
      person('M', { name: 'Mary Brown', sex: 'F' }),
      person('S', { name: 'Sarah Jones', sex: 'F' })
    ],
    families: [
      { id: 'FPA', husbandId: 'F', wifeId: 'M', childIds: ['P'], marriage: null, sourceIds: [] },
      {
        id: 'FMA', husbandId: 'P', wifeId: 'S',
        childIds: ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7'], sourceIds: [],
        marriage: evt('MARR', { date: '1865' })
      }
    ]
  });
  // Children must exist to be counted.
  const childPerson = api.person('P');
  const biography = api.biographyBuild(childPerson);
  const overview = biography.sections.find((section) => section.id === 'overview');
  assert.ok(overview, 'an Overview section is present');
  const text = overview.paragraphs.join(' ');
  assert.match(text, /John Smith was born in Melbourne, Victoria, Australia in 1842/);
  assert.match(text, /child of William Smith and Mary Brown/);
  assert.equal(biography.header.lifespan, '1842–1912');
  assert.match(overview.paragraphs.join(' '), /John died in Ballarat, Victoria, Australia in 1912/);
});

test('missing dates and places are omitted, never invented', () => {
  const api = harness({ people: [person('P', { name: 'Anonymous Person', givenName: 'Anonymous', events: [evt('BIRT')] })] });
  const biography = api.biographyBuild({ ...person('P', { name: 'Anonymous Person', givenName: 'Anonymous', events: [evt('BIRT')] }) });
  const text = biography.sections.flatMap((section) => section.paragraphs || []).join(' ');
  assert.doesNotMatch(text, /\b1[6-9]\d\d\b|\b20\d\d\b/, 'no year is fabricated');
  assert.doesNotMatch(text, /born in \d{4}/, 'no birth year is fabricated');
  assert.equal(biography.header.lifespan, '');
  assert.equal(biography.header.primaryLocation, '');
});

test('the timeline lists only dated key events, oldest first', () => {
  const api = harness({});
  const timeline = api.biographyTimeline({
    events: [
      evt('DEAT', { date: '1912', place: 'Ballarat' }),
      evt('BIRT', { date: '1842', place: 'Melbourne' }),
      evt('MARR', { date: '1865' }),
      evt('RESI', { date: '1870', place: 'Ballarat' }),
      evt('CUSTOM', { date: '1875' }), // unknown fact key -> not in timeline
      evt('BIRT') // undated -> not in timeline
    ]
  });
  assert.equal(JSON.stringify(timeline.map((row) => row.year)), JSON.stringify([1842, 1865, 1870, 1912]));
  assert.equal(timeline[0].label, 'Birth');
  assert.equal(timeline[3].label, 'Death');
});

test('relationship summaries count children and name parents, spouses and siblings', () => {
  const api = harness({
    people: [
      person('P', { name: 'Child One', givenName: 'Child', parentFamilyIds: ['PF'], spouseFamilyIds: ['SF'] }),
      person('F', { name: 'Father Name' }),
      person('M', { name: 'Mother Name' }),
      person('SIB', { name: 'Sibling Name' }),
      person('SP', { name: 'Spouse Name' }),
      person('CH1', { name: 'Kid A' }),
      person('CH2', { name: 'Kid B' }),
      person('CH3', { name: 'Kid C' })
    ],
    families: [
      { id: 'PF', husbandId: 'F', wifeId: 'M', childIds: ['P', 'SIB'], marriage: null, sourceIds: [] },
      { id: 'SF', husbandId: 'P', wifeId: 'SP', childIds: ['CH1', 'CH2', 'CH3'], marriage: null, sourceIds: [] }
    ]
  });
  const biography = api.biographyBuild(person('P', {
    name: 'Child One', givenName: 'Child', parentFamilyIds: ['PF'], spouseFamilyIds: ['SF']
  }));
  const family = biography.sections.find((section) => section.id === 'family');
  assert.ok(family, 'a Family section is present');
  const labels = family.lists.map((list) => list.label);
  assert.ok(labels.includes('Parents'));
  assert.ok(labels.includes('Spouses'));
  assert.ok(labels.includes('Children'));
  assert.ok(labels.includes('Siblings'));
  const children = family.lists.find((list) => list.label === 'Children');
  assert.match(children.summary, /3 known children/);
  const parents = family.lists.find((list) => list.label === 'Parents');
  assert.deepEqual(parents.items.sort(), ['Father Name', 'Mother Name']);
});

test('only significant journal entries and active hypotheses are included, separated from facts', () => {
  const api = harness({
    people: [person('P', { name: 'Researched Person', givenName: 'Researched' })],
    journal: [
      { id: 'j1', personId: 'P', date: '2025-01-01', type: 'note', title: 'Routine check', notes: 'Checked a census', tags: [], timestamp: 1 },
      { id: 'j2', personId: 'P', date: '2025-02-01', type: 'discovery', title: 'Possible migration', notes: 'Research suggests possible migration through Liverpool.', tags: ['significant'], timestamp: 2 }
    ],
    hypotheses: [
      { id: 'h1', personId: 'P', title: 'Possible son of Johann Magnus', description: 'Birthplace remains unconfirmed.', confidence: 40, status: 'open', timestamp: 1 },
      { id: 'h2', personId: 'P', title: 'A rejected idea', confidence: 10, status: 'rejected', timestamp: 2 },
      { id: 'h3', personId: 'P', title: 'A settled fact', confidence: 99, status: 'verified', timestamp: 3 }
    ]
  });
  const biography = api.biographyBuild(person('P', { name: 'Researched Person', givenName: 'Researched' }));
  const research = biography.sections.find((section) => section.id === 'research');
  assert.ok(research, 'a Research Notes section is present');
  const researchText = research.entries.map((entry) => entry.text).join(' ');
  assert.match(researchText, /Liverpool/, 'a significant entry is included');
  assert.doesNotMatch(researchText, /Routine check/, 'an unmarked entry is excluded');
  const hyp = biography.sections.find((section) => section.id === 'hypotheses');
  assert.ok(hyp, 'a hypotheses section is present');
  assert.equal(hyp.entries.length, 1, 'only the open hypothesis is listed');
  assert.match(hyp.entries[0].title, /Johann Magnus/);
  assert.match(hyp.paragraphs.join(' '), /not established facts/, 'hypotheses are labelled as theories');
});

test('sections with no content are dropped entirely', () => {
  const api = harness({ people: [person('P', { name: 'Plain Person', givenName: 'Plain' })] });
  const biography = api.biographyBuild(person('P', { name: 'Plain Person', givenName: 'Plain' }));
  const ids = biography.sections.map((section) => section.id);
  for (const absent of ['education', 'military', 'achievements', 'community', 'research', 'hypotheses']) {
    assert.ok(!ids.includes(absent), `${absent} should be absent`);
  }
});

test('source count includes person and event citations and shows only a number', () => {
  const api = harness({ sources: [{ id: 'S1', title: 'Census 1881' }, { id: 'S2', title: 'Birth certificate' }, { id: 'S3', title: 'Marriage record' }] });
  const subject = person('P', {
    name: 'Cited Person', givenName: 'Cited', sourceIds: ['S1'],
    events: [evt('BIRT', { date: '1860', sources: ['S2', 'S1'] })]
  });
  const biography = api.biographyBuild(subject);
  assert.equal(biography.sources.count, 2, 'S1 and S2 are distinct sources');
});

test('the four styles share their data but differ in length', () => {
  const api = harness({});
  const all = (style) => api.biographyBuild(person('P', {
    name: 'Stylistic Person', givenName: 'Stylistic',
    events: [evt('BIRT', { date: '1860', place: 'London, England' }), evt('OCCU', { value: 'Printer' })]
  }), { style });
  const brief = all('brief');
  const standard = all('standard');
  const book = all('book');
  assert.ok(brief.sections.length <= standard.sections.length, 'brief is shorter than standard');
  assert.ok(book.sections.length >= standard.sections.length, 'book is at least as long as standard');
  assert.equal(brief.header.lifespan, standard.header.lifespan, 'the same data underlies every style');
});

test('date phrases preserve recorded precision and never add a day or month', () => {
  const api = harness({});
  assert.equal(api.biographyDatePhrase('1842'), '1842');
  assert.equal(api.biographyDatePhrase('MAR 1842'), 'March 1842');
  assert.equal(api.biographyDatePhrase('ABT 1842'), 'about 1842');
  assert.equal(api.biographyDatePhrase('12 MAR 1842'), '12 March 1842');
  assert.equal(api.biographyDatePhrase('BEF 1900'), 'before 1900');
  assert.equal(api.biographyDatePhrase(''), '');
});

test('shared family references use existing biography sections and sources; undated exports and descendant associations remain honest', () => {
  const subject = person('P', { events: [evt('BIRT', { date: '1900' })] });
  const event = { id: 'fe-business', title: 'Synthetic family business', category: 'Business', startDate: '1800', endDate: '',
    primaryPersonId: 'M', description: '', notes: '', primaryComments: '', sources: ['S1'], media: [] };
  const link = { personId: 'P', relationshipType: 'Descendant', participationStatus: 'Associated', notes: '' };
  const api = harness({ people: [subject, person('M')], sources: [{ id: 'S1', title: 'Synthetic business source' }],
    familyContext: [{ event, link }, { event: { ...event, id: 'fe-undated', title: 'Unknown date gathering', category: 'Custom', startDate: '' }, link }] });
  const biography = api.biographyBuild(subject, { style: 'detailed' });
  assert.equal(biography.sections.find((section) => section.id === 'occupation').entries[0].familyEvent, true);
  assert.ok(!biography.sections.some((section) => section.id === 'family-events'), 'no separate biography system/chapter');
  assert.equal(biography.sources.count, 1, 'shared sources deduplicated');
  assert.equal(biography.timeline.at(-1).year, null);
  const text = api.biographyPlainText(biography);
  assert.match(text, /Undated Family Event: Unknown date gathering/);
  assert.match(text, /does not establish personal participation or inherited influence/);
  assert.ok(!/Infinity|undefined/.test(text));
  assert.equal(subject.events.length, 1, 'shared references never become GEDCOM facts');
});
