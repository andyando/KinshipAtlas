// ---------------------------------------------------------------------------
// 24. Research Centre: the page (dashboard, opportunities, backlog, board)
// ---------------------------------------------------------------------------
// The Research Centre turns the open tree into a research plan. It is
// opportunity-driven: opening the page shows counts and summaries only, and a
// list of people appears only when the researcher drills into a category,
// searches, or opens the backlog.
//
//   Dashboard      recent work, the research backlog strip, statistics and
//                  "What should I research next?"
//   Opportunities  opportunity cards with counts; clicking a card lists
//                  the people affected, one page at a time.
//   Backlog        only the people the researcher added, with filters and sorting.
//   Board          a person-based kanban: one card per person, never per task.
//   Brick walls    flagged ancestors with notes and a research strategy.
//   Source settings live in Settings > Administration and share this catalogue.
//   Workspace      everything about one person: scores, gaps, tasks, notes,
//                  sources, links and history.
//   Completed      finished research, kept for the record.
//   Statistics     averages and counts for the whole tree.
//
// Scores, opportunities, suggested tasks and source links are defined once in
// 23-research-core.js and shared with the Node tests. This module owns the DOM,
// storage (through the selections framework, keyed by person id only) and the
// page itself.

// ---------- Storage
// One record per installation, holding the app-level settings plus a section
// per tree (keyed by file name), so two trees never share notes or backlog
// entries. Records refer to people by id only.

const researchStorageKey = 'kinship-atlas:research-centre:v1';
const researchSortOptions = new Set(['queue-desc', 'queue-asc', 'score-asc', 'score-desc', 'priority', 'added-desc', 'updated-desc', 'surname', 'given', 'birth', 'death', 'missing-desc']);

// ---------- Records ----------

let researchMode = false;
let researchLoaded = false;
let researchTab = 'dashboard';
let researchRecords = new Map();
let researchCustomSources = [];
let researchDisabledSources = new Set();
let researchPriorityOverrides = new Map();
let researchConfig = defaultResearchConfig();
let researchSort = 'queue-desc';
let researchFilters = { search: '', status: '', priority: '', favourites: false, brickWall: false };
let researchDrill = { typeId: '', shown: 0 };
let researchWorkspaceId = '';
let researchCache = { token: '', value: null };

// ---- Research queue: findings -------------------------------------------------
// A finding (conflict, gap, recommendation) can be pushed into the person's
// research record so it appears on their board. Deduplicated on
// personId + findingType + findingId, so clicking twice adds nothing.
function researchQueueFindingKey(finding) {
  return `${finding.personId}|${finding.findingType}|${finding.findingId}`;
}

function researchIsFindingQueued(finding) {
  if (!finding) return false;
  const record = researchRecord(finding.personId);
  if (!record) return false;
  const key = researchQueueFindingKey(finding);
  return (record.queuedFindings || []).some((entry) => researchQueueFindingKey(entry) === key);
}

function researchQueueFinding(finding) {
  if (!finding || !finding.personId) return false;
  let record = researchRecord(finding.personId);
  if (!record) record = researchAddToBacklog(finding.personId);
  if (!record) return false;
  if (researchIsFindingQueued(finding)) return false;
  const confidence = typeof researchConfidenceFor === 'function' ? researchConfidenceFor(finding.personId) : null;
  record.queuedFindings = [...(record.queuedFindings || []), {
    personId: finding.personId,
    personName: finding.personName || '',
    findingType: finding.findingType,
    findingId: finding.findingId,
    severity: finding.severity || '',
    confidenceScore: confidence ? confidence.score : 0,
    country: finding.country || '',
    createdDate: new Date().toISOString()
  }].slice(-500);
  researchLog(record, `Added to research queue: ${finding.label || finding.title || finding.findingType}.`);
  if (typeof activityResearch === 'function') activityResearch('task-added', finding.personId, finding.label || finding.title || finding.findingType);
  saveResearchCentre();
  researchInvalidate();
  if (typeof researchSummaryInvalidate === 'function') researchSummaryInvalidate('queue-change');
  return true;
}

function researchUnqueueFinding(finding) {
  if (!finding) return false;
  const record = researchRecord(finding.personId);
  if (!record) return false;
  const key = researchQueueFindingKey(finding);
  const before = (record.queuedFindings || []).length;
  record.queuedFindings = (record.queuedFindings || []).filter((entry) => researchQueueFindingKey(entry) !== key);
  if (record.queuedFindings.length === before) return false;
  saveResearchCentre();
  researchInvalidate();
  if (typeof researchSummaryInvalidate === 'function') researchSummaryInvalidate('queue-change');
  return true;
}

function researchBlankRecord(personId) {
  return {
    personId, addedDate: new Date().toISOString(), updatedDate: new Date().toISOString(),
    status: 'backlog', priority: 'medium', researchScore: 0, queueScore: 0,
    notes: '', strategy: '', brickWall: false, researchTasks: [], activity: [],
    // Suggestion ids the researcher dismissed (the dismiss-all action). Kept so a
    // dismissed suggestion does not reappear on the next render.
    ignoredSuggestions: [],
    // Research findings pushed into the queue from the intelligence panels.
    // Deduplicated by personId + findingType + findingId.
    queuedFindings: []
  };
}

// Accepts every shape a research record could have been saved in and returns a
// clean record, so a hand-edited or older selections file cannot throw.
function researchNormalizeRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const personId = researchCleanId(raw.personId ?? raw.id);
  if (!personId) return null;
  const record = researchBlankRecord(personId);
  const status = String(raw.status || '').toLowerCase().replace(/\s+/g, '-');
  if (researchStatuses.includes(status)) record.status = status;
  const priority = String(raw.priority || '').toLowerCase();
  if (researchPriorities.includes(priority)) record.priority = priority;
  if (typeof raw.addedDate === 'string' && raw.addedDate) record.addedDate = raw.addedDate;
  if (typeof raw.updatedDate === 'string' && raw.updatedDate) record.updatedDate = raw.updatedDate;
  record.researchScore = researchClamp(Number(raw.researchScore) || 0);
  record.queueScore = researchClamp(Number(raw.queueScore) || 0);
  record.notes = typeof raw.notes === 'string' ? raw.notes : '';
  record.strategy = typeof raw.strategy === 'string' ? raw.strategy : '';
  record.brickWall = Boolean(raw.brickWall) || record.status === 'brick-wall';
  if (record.brickWall && record.status !== 'brick-wall' && record.status !== 'completed') record.status = 'brick-wall';
  record.researchTasks = (Array.isArray(raw.researchTasks) ? raw.researchTasks : [])
    .map((task, index) => {
      if (!task || typeof task !== 'object') return null;
      const label = String(task.label || task.text || '').trim();
      if (!label) return null;
      return {
        id: String(task.id || `task-${index}`), label,
        done: Boolean(task.done),
        createdDate: typeof task.createdDate === 'string' ? task.createdDate : '',
        doneDate: typeof task.doneDate === 'string' ? task.doneDate : '',
        opportunity: typeof task.opportunity === 'string' ? task.opportunity : '',
        detail: typeof task.detail === 'string' ? task.detail : '',
        eventType: typeof task.eventType === 'string' ? task.eventType : ''
      };
    })
    .filter(Boolean);
  record.activity = (Array.isArray(raw.activity) ? raw.activity : [])
    .filter((entry) => entry && typeof entry === 'object' && entry.text)
    .slice(-200)
    .map((entry) => ({ date: typeof entry.date === 'string' ? entry.date : '', text: String(entry.text) }));
  record.ignoredSuggestions = (Array.isArray(raw.ignoredSuggestions) ? raw.ignoredSuggestions : [])
    .filter((id) => typeof id === 'string');
  // Queued findings survive a reload; anything malformed is dropped rather than
  // rendered. Bounded so a long-lived record cannot grow without limit.
  record.queuedFindings = (Array.isArray(raw.queuedFindings) ? raw.queuedFindings : [])
    .filter((entry) => entry && typeof entry === 'object' && entry.personId && entry.findingId && entry.findingType)
    .slice(-500)
    .map((entry) => ({
      personId: String(entry.personId),
      personName: String(entry.personName || ''),
      findingType: String(entry.findingType),
      findingId: String(entry.findingId),
      severity: String(entry.severity || ''),
      confidenceScore: Number(entry.confidenceScore) || 0,
      country: String(entry.country || ''),
      createdDate: typeof entry.createdDate === 'string' ? entry.createdDate : ''
    }));
  return record;
}

function researchNormalizeSource(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
  const name = String(raw.name || '').trim();
  if (!id || !name) return null;
  return {
    id, name,
    url: String(raw.url || '').trim(),
    searchUrl: String(raw.searchUrl || '').trim(),
    profileUrl: String(raw.profileUrl || '').trim(),
    countries: Array.isArray(raw.countries) ? raw.countries.map(String) : ['Global'],
    regions: Array.isArray(raw.regions) ? raw.regions.map(String) : [],
    eventTypes: Array.isArray(raw.eventTypes) ? raw.eventTypes.map((entry) => String(entry).toLowerCase()) : ['all'],
    categories: Array.isArray(raw.categories) ? raw.categories.map(String) : ['Custom'],
    access: ['free', 'paid', 'mixed'].includes(raw.access) ? raw.access : 'mixed',
    priority: Number.isFinite(Number(raw.priority)) ? Number(raw.priority) : 50,
    description: String(raw.description || ''),
    custom: true
  };
}

function researchTreeSection() {
  return state.fileName || '(no tree)';
}

function loadResearchCentre() {
  let saved = null;
  try { saved = readSelection(researchStorageKey); } catch { saved = null; }
  researchConfig = researchNormalizeConfig(saved?.config);
  researchSort = researchSortOptions.has(saved?.sort) ? saved.sort : 'queue-desc';
  const trees = saved && typeof saved === 'object' && saved.trees && typeof saved.trees === 'object' ? saved.trees : {};
  const list = Array.isArray(trees[researchTreeSection()]) ? trees[researchTreeSection()] : [];
  researchRecords = new Map();
  for (const raw of list) {
    const record = researchNormalizeRecord(raw);
    if (record && !researchRecords.has(record.personId)) researchRecords.set(record.personId, record);
  }
  researchCustomSources = (Array.isArray(saved?.sources?.custom) ? saved.sources.custom : []).map(researchNormalizeSource).filter(Boolean);
  researchDisabledSources = new Set((Array.isArray(saved?.sources?.disabled) ? saved.sources.disabled : []).map((id) => String(id).toLowerCase()));
  researchPriorityOverrides = new Map();
  const overrides = saved?.sources?.priority && typeof saved.sources.priority === 'object' ? saved.sources.priority : {};
  for (const [id, value] of Object.entries(overrides)) {
    const priority = Number(value);
    if (Number.isFinite(priority)) researchPriorityOverrides.set(String(id).toLowerCase(), priority);
  }
  researchLoaded = true;
  if (typeof researchIntelligenceSourcesChanged === 'function') researchIntelligenceSourcesChanged(researchSourcePreferencesSignature());
  let migratedNotes = false;
  let migrationFailed = false;
  for (const record of researchRecords.values()) {
    if (!record.notes) continue;
    if (journalMigrateWorkspaceNotes(record.personId, record.notes)) {
      record.notes = '';
      migratedNotes = true;
    } else migrationFailed = true;
  }
  if (migratedNotes && !saveResearchCentre()) {
    showToast('Shared journal saved, but the old Workspace notes could not be cleared. The migration will safely retry next time.');
  }
  if (migrationFailed) showToast('Some Workspace notes could not be moved to the shared journal. The original notes have been retained.');
  researchInvalidate();
  syncResearchCentreControls();
}

function saveResearchCentre() {
  if (typeof researchIntelligenceSourcesChanged === 'function') researchIntelligenceSourcesChanged(researchSourcePreferencesSignature());
  let saved = null;
  try { saved = readSelection(researchStorageKey); } catch { saved = null; }
  const trees = saved && typeof saved === 'object' && saved.trees && typeof saved.trees === 'object' ? { ...saved.trees } : {};
  trees[researchTreeSection()] = [...researchRecords.values()].map((record) => ({ ...record }));
  const record = {
    version: 1,
    config: researchConfig,
    sort: researchSort,
    sources: {
      custom: researchCustomSources.map((source) => ({ ...source })),
      disabled: [...researchDisabledSources],
      priority: Object.fromEntries(researchPriorityOverrides)
    },
    trees
  };
  let ok = false;
  try { ok = storeSelection(researchStorageKey, record) !== false; } catch { ok = false; }
  return ok;
}

function researchRecordsMap() {
  if (!researchLoaded) loadResearchCentre();
  return researchRecords;
}

function researchRecord(personId) {
  return researchRecordsMap().get(researchCleanId(personId)) || null;
}

function researchIsInBacklog(personId) {
  return Boolean(researchRecord(personId));
}

function researchLog(record, text) {
  record.activity = [...(record.activity || []), { date: new Date().toISOString(), text }].slice(-200);
  record.updatedDate = new Date().toISOString();
}

// ---------- Tree analysis (cached) ----------

// Text that counts as a recorded biography. A Biography event counts as soon as
// it exists, because its title and story are the biography; any other event note
// with real text counts too.
function researchBiographyText(person) {
  const notes = [];
  for (const event of person?.events || []) {
    const kind = String(event.type || '').toUpperCase();
    if (kind === 'EVEN' && /^biography$/i.test(event.detail || '')) {
      if (event.title) notes.push(event.title);
      if (researchHasText((event.notes || []).join(' '))) notes.push(event.notes.join(' '));
      continue;
    }
    for (const note of event.notes || []) if (researchHasText(note)) notes.push(note);
  }
  for (const field of person?.fields || []) {
    if (String(field.tag).toUpperCase() === 'NOTE' && researchHasText(field.value)) notes.push(field.value);
  }
  return notes.join(' ').slice(0, 2000);
}

// True when a recorded media path looks like a picture the browser can draw.
function researchIsImagePath(path) {
  return /\.(avif|bmp|gif|jpe?g|png|webp)$/i.test(String(path || ''));
}

function researchProfileImagePath(person) {
  const preferred = state.primaryMedia.get(person.id);
  if (preferred && researchIsImagePath(preferred)) return preferred;
  return person.mediaPaths.find((path) => researchIsImagePath(path)) || '';
}

// A cheap change signature for the whole tree. Any edit, favourite change or
// media selection changes it, which is what drops the cached analysis.
function researchTreeSignature() {
  let events = 0;
  for (const person of state.people.values()) events += person.events.length;
  return [
    state.fileName, state.people.size, state.families.size, state.sources.size,
    state.primaryMedia.size, state.mediaTypes.size, state.gedcomDirty ? 1 : 0, events,
    typeof favouriteCount === 'function' ? favouriteCount() : 0,
    researchRecords.size
  ].join('|');
}

function researchInvalidate() {
  researchCache = { token: '', value: null };
}

// Facts for one person, reusing the tree's kinship graph. The country resolver
// is the app's own place lookup, so the naturalisation rule reads the same
// country names the flags and reports do.
function researchFactsFor(person, graph) {
  const relations = {
    parents: [...(graph?.parents.get(person.id) || [])],
    children: [...(graph?.children.get(person.id) || [])],
    partners: [...(graph?.partners.get(person.id) || [])]
  };
  const profileImage = researchProfileImagePath(person);
  return researchFacts(person, {
    relations,
    biography: researchBiographyText(person),
    profileImage: Boolean(profileImage),
    countryOf: researchCountryName
  });
}

// A place's country, using the app's own flag alias table, or '' when the place
// names no known country. A bare country name ("Germany", "Scotland") is matched
// literally, because the qualified place lookup only understands fuller places.
function researchCountryName(place) {
  const flag = typeof countryFlagForPlace === 'function' ? countryFlagForPlace(place) : null;
  return flag?.country || researchRawCountryAlias(place);
}

// The app's flag table is a list of [alias, flagCode, countryName] tuples and the
// place lookup expects places to arrive already qualified. A bare country name
// in a bare "Germany" field therefore has to be matched against the table
// literally, taking the country name from the third element.
function researchRawCountryAlias(place) {
  const text = String(place || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!text) return '';
  const table = Array.isArray(typeof countryFlagAliases !== 'undefined' ? countryFlagAliases : null)
    ? countryFlagAliases
    : [];
  const match = table.find(([alias]) => String(alias || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === text);
  return match ? match[2] || '' : '';
}

function researchHistoricalQueueBoost(person, facts) {
  for (const { event } of historicalApprovedContext(person.id)) {
    if (!biographyPossibleLifetimeOverlap(event, person.events)) continue;
    const impacts = [event.category, ...event.impactTypes].join(' ');
    if ((!facts.military && researchMilitaryApplies(facts) && /military|war/i.test(impacts))
        || (!facts.immigration && researchImmigrationApplies(facts) && /migration/i.test(impacts))) return 5;
  }
  return 0;
}

// The whole-tree analysis the Research Centre draws from. Everything that needs
// every person is computed here once and reused until the tree changes:
//   scores      Map personId -> { research, queue, band, facts }
//   counts      Map opportunityId -> number of people affected
//   statistics  averages and totals
//   next        the highest queue scores, already sorted and limited
function researchAnalysis() {
  const token = researchTreeSignature();
  if (researchCache.value && researchCache.token === token) return researchCache.value;
  const config = researchConfig;
  const graph = kinshipGraph();
  const scores = new Map();
  const counts = new Map(researchOpportunityTypes.map((type) => [type.id, 0]));
  const records = researchRecordsMap();
  const historicalPeople = new Set();
  if (typeof historicalLinksRead === 'function') {
    const trees = historicalLinksRead().trees;
    const key = researchJournalTreeKey();
    const links = Object.prototype.hasOwnProperty.call(trees, key) ? trees[key] : {};
    for (const [id, personLinks] of Object.entries(links)) {
      if (personLinks.some((link) => link.status === 'approved')) historicalPeople.add(id);
    }
  }
  let scoreTotal = 0;
  let queueTotal = 0;
  let noSources = 0;
  let noImages = 0;
  let noBirth = 0;
  let noDeath = 0;
  let noMarriage = 0;
  let noBiography = 0;
  let noOccupation = 0;
  let noResidence = 0;
  let livingCount = 0;
  const ranked = [];

  for (const person of state.people.values()) {
    const facts = researchFactsFor(person, graph);
    const living = researchIsPotentiallyLiving(facts);
    const { score } = researchScoreFor(facts, config);
    const record = records.get(person.id) || null;
    const openTasks = record ? record.researchTasks.filter((task) => !task.done).length : 0;
    const recentActivity = record && record.updatedDate
      ? (Date.now() - Date.parse(record.updatedDate)) < 30 * 86400000
      : false;
    const historicalBoost = historicalPeople.has(person.id) ? researchHistoricalQueueBoost(person, facts) : 0;
    const queue = researchQueueScoreFor(facts, {
      config,
      researchScore: score,
      favourite: typeof isFavourite === 'function' && isFavourite(person.id),
      brickWall: Boolean(record?.brickWall),
      openTasks,
      priority: record?.priority || '',
      recentActivity,
      status: record?.status || 'none', historicalBoost
    });
    scores.set(person.id, { research: score, queue, historicalBoost, band: researchScoreBand(score), facts, record, living });
    scoreTotal += score;
    queueTotal += queue;
    if (living) livingCount += 1;
    if (!facts.sources) noSources += 1;
    if (!facts.profileImage) noImages += 1;
    if (!facts.birth) noBirth += 1;
    // A person who may still be alive is not counted as missing a death.
    if (!facts.death && !living) noDeath += 1;
    if (!facts.married) noMarriage += 1;
    if (!facts.biography) noBiography += 1;
    if (!facts.occupation) noOccupation += 1;
    if (!facts.residence) noResidence += 1;
    for (const type of researchOpportunityTypes) {
      if (researchMatchesOpportunity(facts, type.id)) counts.set(type.id, counts.get(type.id) + 1);
    }
    ranked.push({ personId: person.id, research: score, queue });
  }

  ranked.sort((left, right) => right.queue - left.queue || left.research - right.research);
  const brickWalls = [...records.values()].filter((record) => record.brickWall || record.status === 'brick-wall').length;
  const value = {
    token,
    scores,
    counts,
    ranked,
    next: ranked.slice(0, config.nextLimit),
    statistics: {
      people: state.people.size,
      averageResearch: state.people.size ? Math.round(scoreTotal / state.people.size) : 0,
      averageQueue: state.people.size ? Math.round(queueTotal / state.people.size) : 0,
      noSources, noImages, noBirth, noDeath, noMarriage, noBiography, noOccupation, noResidence,
      brickWalls, livingCount,
      backlog: [...records.values()].filter((record) => record.status === 'backlog').length,
      inProgress: [...records.values()].filter((record) => record.status === 'in-progress').length,
      waiting: [...records.values()].filter((record) => record.status === 'waiting').length,
      completed: [...records.values()].filter((record) => record.status === 'completed').length,
      active: [...records.values()].filter((record) => record.status !== 'completed').length
    }
  };
  researchCache = { token, value };
  return value;
}

// The people matching one opportunity, computed on demand: the dashboard only
// ever shows counts, so a 100,000-person tree is never turned into a list until
// the researcher asks for it.
function researchOpportunityPeople(typeId, limit = Infinity) {
  const type = researchOpportunityTypes.find((entry) => entry.id === typeId);
  if (!type) return [];
  const graph = kinshipGraph();
  const matches = [];
  for (const person of state.people.values()) {
    if (matches.length >= limit) break;
    const facts = researchFactsFor(person, graph);
    if (researchMatchesOpportunity(facts, typeId)) matches.push(person);
  }
  matches.sort((left, right) => left.name.localeCompare(right.name, undefined, { sensitivity: 'base' }));
  return matches;
}

// ---------- Sources (catalogue + preferences) ----------

// The catalogue the page works with: the data file, then any sources the
// researcher added, with saved priority overrides applied.
function researchSourcePreferencesSignature() {
  return JSON.stringify([researchCustomSources, [...researchDisabledSources].sort(),
    [...researchPriorityOverrides].sort(([left], [right]) => left.localeCompare(right))]);
}

function researchSources() {
  const base = researchSourceCatalogue().map((source) => ({
    ...source,
    countries: Array.isArray(source.countries) ? source.countries : [],
    regions: Array.isArray(source.regions) ? source.regions : [],
    eventTypes: Array.isArray(source.eventTypes) ? source.eventTypes : ['all'],
    categories: Array.isArray(source.categories) ? source.categories : []
  }));
  const custom = researchCustomSources.map((source) => ({ ...source }));
  const seen = new Set();
  const merged = [];
  for (const source of [...base, ...custom]) {
    const key = String(source.id).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const override = researchPriorityOverrides.get(key);
    merged.push({ ...source, priority: Number.isFinite(override) ? override : source.priority, disabled: researchDisabledSources.has(key) });
  }
  return merged;
}

function researchSourcesForPerson(personId) {
  const person = state.people.get(personId);
  if (!person) return [];
  const facts = researchFactsFor(person, kinshipGraph());
  const country = researchCountryForFacts(facts);
  // The recommended event type follows the first major gap in the record.
  // A person who may still be alive is never pointed at death records.
  const living = researchIsPotentiallyLiving(facts);
  let eventType = '';
  if (!facts.birth) eventType = 'birth';
  else if (!facts.death && !living) eventType = 'death';
  else if (!facts.obituary && !facts.burial && !living) eventType = 'obituary';
  return researchRecommendSources(person, facts, {
    sources: researchSources().filter((source) => !source.disabled),
    country,
    eventType,
    limit: 6
  });
}

function researchSearchLinksFor(personId) {
  const person = state.people.get(personId);
  if (!person) return [];
  const facts = researchFactsFor(person, kinshipGraph());
  const context = researchSearchContext(facts, person, researchCountryForFacts(facts));
  return researchSources()
    .filter((source) => !source.disabled)
    .map((source) => ({ source, url: researchSourceUrl(source, context) }))
    .filter((entry) => entry.url);
}

// ---------- Backlog actions ----------

// Adds a person to the research backlog, capturing both scores at that moment
// so the researcher can see how the profile looked when work began. Suggested
// tasks are offered in the workspace; nothing is created until accepted.
function researchAddToBacklog(personId, { status = 'backlog' } = {}) {
  const person = state.people.get(researchCleanId(personId));
  if (!person) return null;
  const records = researchRecordsMap();
  const existing = records.get(person.id);
  if (existing) return existing;
  const analysis = researchAnalysis();
  const entry = analysis.scores.get(person.id);
  const record = researchBlankRecord(person.id);
  record.status = researchStatuses.includes(status) ? status : 'backlog';
  record.priority = status === 'brick-wall' ? 'high' : 'medium';
  record.brickWall = record.status === 'brick-wall';
  record.researchScore = entry?.research ?? 0;
  record.queueScore = entry?.queue ?? 0;
  researchLog(record, 'Added to the research backlog.');
  records.set(person.id, record);
  if (typeof activityResearch === 'function') {
    activityResearch(record.brickWall ? 'brick-wall-added' : 'backlog-added', person.id, person.name);
  }
  const saved = saveResearchCentre();
  researchInvalidate();
  syncResearchCentreControls();
  const suffix = saved ? '' : ' This browser could not remember it after closing.';
  showToast(`${person.name} added to the research backlog.${suffix}`);
  return record;
}

// Removes a person from the active backlog. Completed history is kept: the
// researcher can still find them under Completed research.
function researchRemoveFromBacklog(personId) {
  const records = researchRecordsMap();
  const record = records.get(researchCleanId(personId));
  if (!record) return false;
  const person = state.people.get(record.personId);
  records.delete(record.personId);
  saveResearchCentre();
  researchInvalidate();
  if (researchWorkspaceId === record.personId) researchWorkspaceId = '';
  if (typeof activityResearch === 'function') activityResearch('backlog-removed', record.personId, person?.name || record.personId);
  syncResearchCentreControls();
  showToast(`${person?.name || 'This person'} removed from the research backlog.`);
  return true;
}

function researchSetStatus(personId, status) {
  const record = researchRecord(personId);
  if (!record || !researchStatuses.includes(status) || record.status === status) return false;
  record.status = status;
  if (status === 'brick-wall') record.brickWall = true;
  researchLog(record, `Status changed to ${researchStatusLabels[status]}.`);
  saveResearchCentre();
  researchInvalidate();
  renderResearchCentre();
  return true;
}

function researchSetPriority(personId, priority) {
  const record = researchRecord(personId);
  if (!record || !researchPriorities.includes(priority) || record.priority === priority) return false;
  record.priority = priority;
  researchLog(record, `Priority set to ${researchPriorityLabels[priority]}.`);
  saveResearchCentre();
  researchInvalidate();
  renderResearchCentre();
  return true;
}

function researchSetNotes(personId, notes) {
  const record = researchRecord(personId);
  if (!record) return false;
  if (record.notes === notes) return true;
  record.notes = String(notes || '');
  record.updatedDate = new Date().toISOString();
  saveResearchCentre();
  return true;
}

function researchSetStrategy(personId, strategy) {
  const record = researchRecord(personId);
  if (!record) return false;
  if (record.strategy === strategy) return true;
  record.strategy = String(strategy || '');
  record.updatedDate = new Date().toISOString();
  saveResearchCentre();
  return true;
}

function researchToggleBrickWall(personId) {
  const record = researchRecord(personId);
  const person = state.people.get(researchCleanId(personId));
  if (!record || !person) return false;
  record.brickWall = !record.brickWall;
  if (record.brickWall && record.status !== 'completed') record.status = 'brick-wall';
  if (typeof activityResearch === 'function') {
    activityResearch(record.brickWall ? 'brick-wall-added' : 'brick-wall-removed', record.personId,
      (state.people.get(record.personId) || {}).name || record.personId);
  }
  if (!record.brickWall && record.status === 'brick-wall') record.status = 'backlog';
  researchLog(record, record.brickWall ? 'Flagged as a brick wall.' : 'Brick wall flag removed.');
  saveResearchCentre();
  researchInvalidate();
  syncResearchCentreControls();
  if (researchMode) renderResearchCentre();
  showToast(record.brickWall ? `${person.name} flagged as a brick wall.` : `${person.name} is no longer a brick wall.`);
  return record.brickWall;
}

function researchToggleTask(personId, taskId) {
  const record = researchRecord(personId);
  if (!record) return false;
  const task = record.researchTasks.find((entry) => entry.id === taskId);
  if (!task) return false;
  task.done = !task.done;
  task.doneDate = task.done ? new Date().toISOString() : '';
  researchLog(record, `${task.done ? 'Completed' : 'Reopened'} task: ${task.label}.`);
  if (typeof activityResearch === 'function') {
    activityResearch(task.done ? 'task-completed' : 'task-reopened', personId, task.label);
  }
  saveResearchCentre();
  researchInvalidate();
  renderResearchCentre();
  return task.done;
}

// A stable key for a task label, so the same gap suggested twice is recognised
// as one task. The em dash separates the action from the gap description and is
// ignored, as is case and punctuation: "Find an occupation — missing occupations"
// and "Find an occupation" compare equal.
function researchTaskKey(label) {
  return String(label || '').split('—')[0].toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// Every task a person already has that was created for a particular gap. Older
// tasks carry only the label, so the label's action words are matched too.
function researchTaskForOpportunity(record, type) {
  if (!record) return null;
  const action = researchTaskKey(researchSuggestionMap[type.id] || type.task);
  const label = String(type.label || '').toLocaleLowerCase();
  return (record.researchTasks || []).find((task) => task.opportunity === type.id
    || (action && researchTaskKey(task.label) === action)
    || (task.label || '').toLocaleLowerCase().includes(label)) || null;
}

// Adds a task for one gap. The gap id is stored on the task so the Missing
// Information list and the task list can never disagree, and a duplicate is
// refused rather than silently created.
function researchAddTask(personId, label, opportunity = '') {
  const record = researchRecord(personId);
  const text = String(label || '').trim();
  if (!record || !text) return false;
  const key = researchTaskKey(text);
  const duplicate = (record.researchTasks || []).some((task) => (opportunity && task.opportunity === opportunity)
    || (key && researchTaskKey(task.label) === key && !task.done));
  if (duplicate) return false;
  const type = opportunity ? researchOpportunityTypes.find((entry) => entry.id === opportunity) : null;
  const conflicts = opportunity === 'conflicting-facts' ? conflictsFor(personId) : [];
  record.researchTasks.push({
    id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    label: text, done: false, createdDate: new Date().toISOString(), doneDate: '',
    opportunity: opportunity || '',
    detail: conflicts.length ? conflicts.map(researchConflictDescription).join('\n') : type?.task || '',
    eventType: conflicts[0]?.values[0]?.events[0]?.type || type?.sourceEvent || ''
  });
  researchLog(record, `Added task: ${text}.`);
  if (typeof activityResearch === 'function') activityResearch('task-added', personId, text);
  saveResearchCentre();
  researchInvalidate();
  renderResearchCentre();
  return true;
}

function researchDeleteTask(personId, taskId) {
  const record = researchRecord(personId);
  if (!record) return false;
  const before = record.researchTasks.length;
  record.researchTasks = record.researchTasks.filter((task) => task.id !== taskId);
  if (record.researchTasks.length === before) return false;
  saveResearchCentre();
  researchInvalidate();
  renderResearchCentre();
  return true;
}

// Accepts the suggested tasks (all of them, or the ids given) for one person.
// Accepting one suggestion removes it from the list that renders, because the
// task now exists; the counts follow automatically from researchInvalidate.
function researchAcceptSuggestions(personId, ids = null) {
  const record = researchRecord(personId);
  const person = state.people.get(researchCleanId(personId));
  if (!record || !person) return 0;
  const facts = researchFactsFor(person, kinshipGraph());
  const suggestions = researchSuggestedTasks(facts, { limit: 8, brickWall: record.brickWall });
  const wanted = ids ? new Set(ids) : null;
  let added = 0;
  const existing = new Set(record.researchTasks.map((task) => task.label.toLowerCase()));
  for (const suggestion of suggestions) {
    if (wanted && !wanted.has(suggestion.id)) continue;
    if (existing.has(suggestion.label.toLowerCase())) continue;
    record.researchTasks.push({
      id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      label: suggestion.label, done: false, createdDate: new Date().toISOString(), doneDate: '',
      // The detail (and any event type the suggestion already carries) is kept on
      // the task so the card can say what is missing and offer to open the event,
      // instead of only repeating the label.
      opportunity: suggestion.opportunity,
      detail: suggestion.detail || '',
      eventType: suggestion.eventType || ''
    });
    added += 1;
  }
  if (added) {
    // A task accepted from the list is no longer a pending suggestion.
    record.ignoredSuggestions = (record.ignoredSuggestions || []).filter((id) => !(wanted ? wanted.has(id) : true));
    researchLog(record, added === 1 ? 'Accepted 1 suggested task.' : `Accepted ${added} suggested tasks.`);
    saveResearchCentre();
    researchInvalidate();
    renderResearchCentre();
  }
  return added;
}

// ---------- Research tasks ----------

// A task card: what to do, its status, the sources worth trying, ready-made
// search links and a button that opens the event the task is about. The event
// type comes from the opportunity the task was created for.
function researchTaskCard(task, personId, facts) {
  // Defensive defaults: a task saved by an older version (or a hand-written one)
  // may have no id or label, and a card must still render and behave.
  if (!task.id) task.id = `task-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  if (!task.label) task.label = 'Research task';
  const item = document.createElement('li');
  item.className = `research-task-card${task.done ? ' is-done' : ''}`;
  const head = document.createElement('div');
  head.className = 'research-task-card-head';
  const label = document.createElement('label');
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = task.done;
  box.dataset.researchTaskToggle = task.id;
  box.dataset.personId = personId;
  const name = document.createElement('span');
  name.className = 'research-task-name';
  name.textContent = task.label;
  label.append(box, name);
  const status = document.createElement('span');
  status.className = `research-task-status${task.done ? ' is-done' : ''}`;
  status.textContent = task.done ? 'Done' : 'Open';
  // The priority shown is the task's own when it was set, otherwise the person's
  // backlog priority, which is what actually orders the research.
  const record = typeof researchRecord === 'function' ? researchRecord(personId) : null;
  const priorityKey = task.priority || record?.priority || 'medium';
  const priority = document.createElement('span');
  priority.className = `research-flag research-flag-${priorityKey}`;
  priority.textContent = `Priority: ${researchPriorityLabels[priorityKey] || priorityKey}`;
  head.append(label, priority, status);
  item.append(head);

  // Only tasks created from an opportunity carry a gap; hand-written tasks have
  // no metadata line at all (the label already says what to do).
  if (task.opportunity) {
    const meta = document.createElement('p');
    meta.className = 'research-task-meta';
    meta.textContent = `Gap: ${researchOpportunityLabel(task.opportunity)}`;
    if (task.detail && task.opportunity !== 'conflicting-facts') meta.textContent += ` — ${task.detail}`;
    item.append(meta);
  }

  // Suggested sources and pre-filled links for this task's record type.
  const eventType = researchTaskEventType(task);
  const conflicts = task.opportunity === 'conflicting-facts' ? conflictsFor(personId, { includeClosed: true }) : [];
  if (task.opportunity === 'conflicting-facts') {
    const conflictDetails = document.createElement('div');
    conflictDetails.className = 'research-task-conflicts';
    for (const conflict of conflicts) {
      const description = document.createElement('p');
      description.textContent = researchConflictDescription(conflict);
      conflictDetails.append(description);
      const event = conflict.values[0]?.events[0];
      if (event) conflictDetails.append(researchButton('Open Relevant Event', {
        className: 'button button-secondary research-task-open-event',
        title: `Open ${conflict.label}`,
        data: {
          researchOpenEvent: task.id, personId, eventType: event.type,
          eventOrdinal: Number.isInteger(event.ordinal) ? String(event.ordinal) : '',
          familyId: event.familyId || ''
        }
      }));
    }
    if (!conflicts.length) {
      const description = document.createElement('p');
      description.textContent = task.detail || 'No current conflicting values were found. Review the person record and previous research notes.';
      conflictDetails.append(description);
    }
    item.append(conflictDetails);
  }
  const guidance = researchTaskGuidance(task, personId, eventType);
  const guidanceBlock = document.createElement('div');
  guidanceBlock.className = 'research-task-guidance';
  for (const row of guidance) {
    const reason = document.createElement('p');
    reason.textContent = `${row.title} — ${row.reason}`;
    const records = document.createElement('p');
    records.textContent = `Suggested record types: ${row.recordTypes.join(', ')}`;
    guidanceBlock.append(reason, records);
  }
  if (!guidance.length) {
    const context = document.createElement('p');
    context.textContent = `${state.people.get(personId)?.name || personId}: ${task.detail || task.label}. Review existing events, citations and journal entries before searching; record the coverage and outcome in the Research Journal.`;
    guidanceBlock.append(context);
  }
  item.append(guidanceBlock);
  const sources = researchSourcesForTask(task, eventType, personId);
  if (sources.length) {
    const sourceBlock = document.createElement('div');
    sourceBlock.className = 'research-task-sources';
    const heading = document.createElement('span');
    heading.className = 'research-task-sources-label';
    heading.textContent = 'Suggested sources';
    sourceBlock.append(heading);
    for (const source of sources) {
      const link = document.createElement('a');
      link.href = researchSourceUrl(source, researchSearchContext(facts, state.people.get(personId) || {}, researchCountryForFacts(facts)));
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.className = 'research-task-source';
      link.textContent = source.name;
      link.title = source.description || source.name;
      sourceBlock.append(link);
    }
    item.append(sourceBlock);
  }

  const actions = document.createElement('div');
  actions.className = 'research-task-actions';
  // The button label is part of the specification, so it keeps its title case.
  if (eventType && !conflicts.length) {
    actions.append(researchButton('Open Relevant Event', {
      className: 'button button-secondary research-task-open-event',
      title: researchTaskEventTitle(task, eventType),
      data: { researchOpenEvent: task.id, personId, eventType }
    }));
  }
  actions.append(researchButton('Delete', {
    className: 'button button-secondary research-task-delete',
    title: 'Delete this task',
    data: { researchTaskDelete: task.id, personId }
  }));
  item.append(actions);
  return item;
}

function researchConflictDescription(conflict) {
  return `${conflict.label}: ${conflict.values.map((value) => value.value).join(' vs ')}`;
}

function researchTaskGuidance(task, personId, eventType) {
  const rows = recommendationsFor(personId);
  const type = analyticsFactTypes[eventType]
    || lifeEventTypes.find((entry) => entry.key === eventType || entry.tag === eventType)?.key || eventType;
  const suffixes = {
    immigration: ['migration', 'naturalisation', 'journey-records'],
    emigration: ['migration', 'naturalisation', 'journey-records'],
    naturalisation: ['migration', 'naturalisation', 'journey-records'],
    travel: ['migration', 'journey-records'], occupation: ['occupation-records'],
    military: ['military'], census: ['timeline-records'],
    residence: ['timeline-records', 'migration']
  };
  const wanted = task.opportunity === 'timeline-gaps' ? ['timeline-records']
    : task.opportunity === 'missing-sources' || task.opportunity === 'conflicting-facts' ? ['sources', 'event-citations', 'hypothesis-evidence']
      : suffixes[type] || [];
  const matching = rows.filter((row) => wanted.includes(row.id.slice(personId.length + 1)));
  if (matching.length) return matching;
  return rows.filter((row) => ['sources', 'event-citations', 'journal-review', 'hypothesis-evidence']
    .includes(row.id.slice(personId.length + 1)));
}

// The human name of an opportunity id.
function researchOpportunityLabel(opportunityId) {
  const type = researchOpportunityTypes.find((entry) => entry.id === opportunityId);
  return type ? type.label : opportunityId;
}

// Which life event a task is about, so "Open Relevant Event" knows where to go.
// Only tasks whose gap maps onto a real GEDCOM event get a button; the others
// (sources, media, parents) have no event to open.
function researchTaskEventType(task) {
  // explicit metadata wins, then the opportunity the task was created for,
  // then the task's own label ("/Find an occupation" -> OCCU), so every task that
  // names a record type gets the button, however it was created or saved.
  const byLabel = researchTaskEventTypeFromLabel(task.label);
  if (task.eventType && researchTaskEventKeyValid(task.eventType)) return task.eventType;
  const opportunity = researchOpportunityTypes.find((entry) => entry.id === task.opportunity);
  if (opportunity?.sourceEvent) return opportunity.sourceEvent;
  return byLabel;
}

function researchTaskEventKeyValid(eventType) {
  return Boolean(lifeEventTypes.find((entry) => entry.key === eventType || entry.tag === eventType));
}

// Matches the words a task label uses ("Find an occupation", "Add a profile
// image", "Open the marriage event") to the life event it is about. Profile
// images are media, not an event, so they report 'profile-image'.
const researchTaskEventLabelPatterns = [
  [/profile image|portrait/i, 'profile-image'],
  [/\bbirth\b/i, 'BIRT'], [/\bdeath\b/i, 'DEAT'], [/marriage/i, 'MARR'], [/divorce/i, 'DIV'],
  [/occupation/i, 'OCCU'], [/biograph|life story/i, 'BIO'], [/residence|address/i, 'RESI'],
  [/burial|cemetery|grave/i, 'BURI'], [/census/i, 'CENS'], [/military|service record/i, 'MILT'],
  [/immigration|arrival|passenger/i, 'IMMI'], [/emigration|departure/i, 'EMIG'],
  [/naturali[sz]ation/i, 'NATU'], [/probate|will\b/i, 'PROB'], [/obituary/i, 'DEAT'],
  [/education|school/i, 'EDUC'], [/baptism|christening/i, 'BAPM']
];

function researchTaskEventTypeFromLabel(label) {
  const text = String(label || '');
  if (!text) return '';
  for (const [pattern, key] of researchTaskEventLabelPatterns) if (pattern.test(text)) return key;
  return '';
}

function researchTaskEventTitle(task, eventType) {
  if (eventType === 'profile-image') return 'Open the media / profile image screen';
  const config = lifeEventTypes.find((entry) => entry.key === eventType || entry.tag === eventType);
  return config ? `Open the ${config.label} event` : `Open the ${eventType} event`;
}

// The sources worth trying for one task, by record type and the person's country.
// Falls back to the general recommendation list when the task names no event.
function researchSourcesForTask(task, eventType, personId = researchWorkspaceId) {
  const person = state.people.get(personId);
  if (!person) return [];
  const facts = researchFactsFor(person, kinshipGraph());
  const country = researchCountryForFacts(facts);
  const sources = researchSources().filter((source) => !source.disabled);
  // "all" is a wildcard in the source catalogue, so asking for it would return
  // the general list for tasks that do name a record type. Pass the event only
  // when there is one; otherwise undefined keeps the mixed recommendation.
  return researchRecommendSources(person, facts, { sources, country, eventType: analyticsFactTypes[eventType] || eventType || undefined, limit: 4 });
}

// ---------- Rendering helpers ----------

function researchElements() {
  return {
    view: document.querySelector('#researchCentreView'),
    content: document.querySelector('#researchCentreContent'),
    tabs: document.querySelector('#researchCentreTabs'),
    title: document.querySelector('#researchCentreTitle'),
    subtitle: document.querySelector('#researchCentreSubtitle'),
    fileName: document.querySelector('#researchCentreFileName')
  };
}

// The circular Research Score indicator. The band class only selects a colour
// from styles.css; the ring itself is a conic gradient of the arc.
function researchScoreRing(score, { size = 46, label = true, title = '' } = {}) {
  const value = researchClamp(Math.round(Number(score) || 0));
  const band = researchScoreBand(value);
  const ring = document.createElement('span');
  ring.className = `research-ring research-ring-${band.key}${size >= 72 ? ' research-ring-large' : ''}`;
  ring.style.setProperty('--research-ring-angle', `${value * 3.6}deg`);
  ring.setAttribute('role', 'img');
  ring.setAttribute('aria-label', `Research Score ${value}%`);
  if (title) ring.title = title;
  if (label) {
    const text = document.createElement('span');
    text.className = 'research-ring-value';
    text.textContent = `${value}%`;
    ring.append(text);
  }
  return ring;
}

// The Research Score badge on the person record: a compact ring that opens that
// person's Research Centre workspace. Works while no tree is open (the score is
// then simply 0%) and is rebuilt on every details render, so it always agrees
// with the rest of the page.
function researchScoreBadge(personId) {
  if (!personId) return null;
  const entry = researchAnalysis().scores.get(personId);
  const score = entry?.research ?? 0;
  const queue = entry?.queue ?? 0;
  const band = researchScoreBand(score);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `detail-research-score research-ring-${band.key}`;
  button.dataset.researchScoreOpen = personId;
  button.title = `Research Score ${score}% (${band.label}). Research Queue Score ${queue}. Open this person's research workspace.`;
  button.setAttribute('aria-label', `Research Score ${score}%. Open the research workspace`);
  const ring = researchScoreRing(score, { size: 30 });
  ring.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span');
  label.className = 'detail-research-score-label';
  label.textContent = 'Research';
  button.append(ring, label);
  return button;
}

// A small labelled number, used for both scores wherever they appear together.
function researchScorePair(personId, { compact = false } = {}) {
  const entry = researchAnalysis().scores.get(personId);
  const wrap = document.createElement('span');
  wrap.className = `research-score-pair${compact ? ' is-compact' : ''}`;
  const research = document.createElement('span');
  research.className = 'research-score-chip';
  research.title = 'Research Score: how complete this profile is';
  research.append(document.createTextNode('Research '), strongText(`${entry?.research ?? 0}%`));
  const queue = document.createElement('span');
  queue.className = 'research-score-chip research-score-chip-queue';
  queue.title = 'Research Queue Score: how urgently this person should be researched';
  queue.append(document.createTextNode('Queue '), strongText(`${entry?.queue ?? 0}`));
  wrap.append(research, queue);
  if (entry?.record?.brickWall) {
    const brick = document.createElement('span');
    brick.className = 'research-flag research-flag-brick';
    brick.textContent = 'Brick wall';
    wrap.append(brick);
  }
  if (entry?.record?.priority && entry.record.priority !== 'medium') {
    const priority = document.createElement('span');
    priority.className = `research-flag research-flag-${entry.record.priority}`;
    priority.textContent = researchPriorityLabels[entry.record.priority];
    wrap.append(priority);
  }
  return wrap;
}

function strongText(text) {
  const strong = document.createElement('strong');
  strong.textContent = String(text);
  return strong;
}

function researchButton(label, { icon = '', className = 'button button-secondary', title = '', data = {}, onClick = null } = {}) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  if (title) button.title = title;
  for (const [key, value] of Object.entries(data)) button.dataset[key] = value;
  if (icon) setButtonContent(button, icon, label);
  else button.textContent = label;
  if (onClick) button.addEventListener('click', onClick);
  return button;
}

function researchSection(title, note = '') {
  const section = document.createElement('section');
  section.className = 'research-section';
  const heading = document.createElement('div');
  heading.className = 'research-section-heading';
  const h = document.createElement('h2');
  h.textContent = title;
  heading.append(h);
  if (note) {
    const p = document.createElement('p');
    p.textContent = note;
    heading.append(p);
  }
  section.append(heading);
  return section;
}

function researchEmptyState(title, note, icon = 'book') {
  const box = document.createElement('div');
  box.className = 'research-empty';
  const badge = document.createElement('span');
  badge.className = 'research-empty-icon';
  badge.setAttribute('aria-hidden', 'true');
  badge.append(createButtonIcon(icon));
  const h = document.createElement('h2');
  h.textContent = title;
  const p = document.createElement('p');
  p.textContent = note;
  box.append(badge, h, p);
  return box;
}

// A person card used by drill-downs, the backlog and the "next" panel. It is
// deliberately short: name, lifespan, scores and the two actions.
function researchPersonCard(person, { showActions = true } = {}) {
  const card = document.createElement('article');
  card.className = 'research-person-card';
  card.dataset.researchPerson = person.id;
  const head = document.createElement('div');
  head.className = 'research-person-head';
  head.append(researchScoreRing(researchAnalysis().scores.get(person.id)?.research ?? 0, { size: 40 }));
  const text = document.createElement('div');
  text.className = 'research-person-text';
  const name = document.createElement('button');
  name.type = 'button';
  name.className = 'research-person-name';
  name.textContent = person.name;
  name.dataset.researchOpenPerson = person.id;
  name.title = `Open ${person.name} in the tree`;
  const life = document.createElement('span');
  life.className = 'research-person-life';
  life.textContent = [lifespan(person) || 'Dates not recorded', person.id ? `@${person.id}@` : ''].filter(Boolean).join(' · ');
  text.append(name, life);
  head.append(text);
  card.append(head, researchScorePair(person.id, { compact: true }));
  if (showActions) {
    const actions = document.createElement('div');
    actions.className = 'research-person-actions';
    // A person who is not in the backlog gets the add action here; only someone
    // already in it has a workspace to open.
    if (researchIsInBacklog(person.id)) {
      actions.append(researchButton('Open workspace', {
        className: 'button button-secondary research-card-action',
        data: { researchWorkspace: person.id }
      }));
    } else {
      actions.append(researchButton('Add to backlog', {
        className: 'button button-secondary research-card-action',
        data: { researchBacklogAdd: person.id }
      }));
    }
    actions.append(researchButton('Open in tree', {
      className: 'button button-secondary research-card-action',
      data: { researchOpenPerson: person.id }
    }));
    card.append(actions);
  }
  return card;
}

// Paged list: the drill-down shows one page of people, never the whole tree.
const researchPageSize = 40;

function researchPagedList(container, people, { emptyTitle, emptyNote, shown, decorateCard } = {}) {
  if (!people.length) {
    container.append(researchEmptyState(emptyTitle || 'Nobody found', emptyNote || 'No people match this category in the open tree.'));
    return;
  }
  const limit = Math.max(researchPageSize, shown || researchPageSize);
  const visible = people.slice(0, limit);
  const grid = document.createElement('div');
  grid.className = 'research-person-grid';
  for (const person of visible) {
    const card = researchPersonCard(person);
    if (decorateCard) decorateCard(card, person);
    grid.append(card);
  }
  container.append(grid);
  if (people.length > visible.length) {
    const more = document.createElement('div');
    more.className = 'research-more-row';
    more.append(researchButton(`Show ${Math.min(researchPageSize, people.length - visible.length)} more`, {
      className: 'button button-secondary',
      data: { researchMore: String(visible.length) },
      title: `${people.length.toLocaleString()} people in total`
    }));
    const count = document.createElement('span');
    count.className = 'research-more-count';
    count.textContent = `Showing ${visible.length.toLocaleString()} of ${people.length.toLocaleString()}`;
    more.append(count);
    container.append(more);
  }
}

// ---------- Dashboard ----------

function renderResearchOpportunityCards(container) {
  const analysis = researchAnalysis();
  const heading = researchSection('Research Opportunities', 'Counts only: open a category to see the people it affects.');
  const opportunityGrid = document.createElement('div');
  opportunityGrid.className = 'research-opportunity-grid';
  const shownOpportunities = researchOpportunityTypes.filter((type) => type.group === 'Intelligence' || (analysis.counts.get(type.id) || 0) > 0);
  if (!shownOpportunities.length) {
    opportunityGrid.append(researchEmptyState('No gaps found', 'Every person in this tree has the recorded facts the Research Centre looks for.', 'saved'));
  }
  for (const type of shownOpportunities) {
    const count = analysis.counts.get(type.id) || 0;
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'research-opportunity';
    tile.dataset.researchDrill = type.id;
    tile.title = `Show the ${count.toLocaleString()} people affected`;
    const label = document.createElement('span');
    label.className = 'research-opportunity-label';
    label.textContent = type.label;
    const value = document.createElement('strong');
    value.className = 'research-opportunity-count';
    value.textContent = count.toLocaleString();
    tile.append(label, value);
    opportunityGrid.append(tile);
  }
  heading.append(opportunityGrid);
  container.append(heading);
}

function renderResearchDashboard(container) {
  const analysis = researchAnalysis();
  const stats = analysis.statistics;
  // Only developer diagnostics are shown here; findings live in Opportunities.
  container.append(researchIntelligencePanels());

  // Recent journal entries: work already done, newest first.
  if (typeof journalRecent === 'function') {
    const journalSection = researchSection('Recent Journal Entries', 'The latest research notes across this tree.');
    const recent = journalRecent(10);
    if (!recent.length) {
      journalSection.append(researchEmptyState('No journal entries', 'Open a person’s record and add a journal entry to record what you have already checked.', 'note'));
    } else {
      const list = document.createElement('ul');
      list.className = 'research-journal-list';
      for (const { personId, entry } of recent) {
        const item = document.createElement('li');
        item.className = 'research-journal-item';
        const person = state.people.get(personId);
        const who = document.createElement('button');
        who.type = 'button';
        who.className = 'research-notable-person';
        who.textContent = person ? person.name : personId;
        who.addEventListener('click', () => { if (person) researchOpenWorkspace(personId); });
        const meta = document.createElement('span');
        meta.className = 'research-journal-meta';
        const typeLabel = (journalEntryTypes.find((t) => t.id === entry.type) || {}).label || entry.type;
        meta.textContent = `${entry.date || ''} · ${typeLabel}${entry.title ? ` · ${entry.title}` : ''}`;
        item.append(who, meta);
        list.append(item);
      }
      journalSection.append(list);
    }
    container.append(journalSection);
  }

  // Recent Notable Events: the latest few marked events, with a link to the tab.
  const notable = notableEventsSorted(notableEventsAll()).slice(0, 8);
  const notableSection = researchSection('Recent Notable Events', 'The most recent life events marked as notable across this tree.');
  if (notable.length) {
    const list = document.createElement('ul');
    list.className = 'research-notable-recent';
    for (const row of notable) {
      const item = document.createElement('li');
      const personButton = document.createElement('button');
      personButton.type = 'button';
      personButton.className = 'research-notable-person';
      personButton.textContent = row.person.name;
      personButton.addEventListener('click', () => importantNavigateToPerson(row.person.id));
      const text = document.createElement('span');
      text.className = 'research-notable-recent-text';
      text.textContent = `${row.typeLabel}${row.event.date ? ` · ${row.event.date}` : ''}${row.description ? ` — ${row.description.slice(0, 90)}` : ''}`;
      item.append(personButton, text);
      list.append(item);
    }
    notableSection.append(list);
  } else {
    notableSection.append(researchEmptyState('No notable events yet', 'Mark a life event as notable in its editor to see it here.', 'star'));
  }
  const notableAll = researchButton('View all Notable Events', { className: 'button button-secondary', data: { researchTab: 'notable' } });
  notableSection.append(notableAll);
  container.append(notableSection);

  const backlog = researchSection('Research Backlog', 'People you chose to research, not everyone who is incomplete.');
  const backlogRow = document.createElement('div');
  backlogRow.className = 'research-stat-row';
  const backlogTiles = [
    { label: 'Active targets', value: stats.active, tab: 'backlog' },
    { label: 'In progress', value: stats.inProgress, tab: 'board' },
    { label: 'Waiting', value: stats.waiting, tab: 'board' },
    { label: 'Brick walls', value: stats.brickWalls, tab: 'brick-walls' },
    { label: 'Completed', value: stats.completed, tab: 'completed' }
  ];
  for (const tile of backlogTiles) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'research-stat-tile';
    button.dataset.researchTab = tile.tab;
    const value = document.createElement('strong');
    value.textContent = tile.value.toLocaleString();
    const label = document.createElement('span');
    label.textContent = tile.label;
    button.append(value, label);
    backlogRow.append(button);
  }
  backlog.append(backlogRow);
  container.append(backlog);

  const next = researchSection('What should I research next?', 'The highest queue scores in this tree.');
  const nextList = document.createElement('ol');
  nextList.className = 'research-next-list';
  if (!analysis.next.length) {
    next.append(researchEmptyState('Nothing to prioritise', 'Open a GEDCOM to score the people in it.', 'search'));
  }
  for (const entry of analysis.next) {
    const person = state.people.get(entry.personId);
    if (!person) continue;
    const item = document.createElement('li');
    item.className = 'research-next-item';
    const rank = document.createElement('span');
    rank.className = 'research-next-rank';
    rank.textContent = String(nextList.children.length + 1);
    const body = document.createElement('div');
    body.className = 'research-next-body';
    const name = document.createElement('button');
    name.type = 'button';
    name.className = 'research-next-name';
    name.textContent = person.name;
    name.dataset.researchOpenPerson = person.id;
    const meta = document.createElement('span');
    meta.className = 'research-next-meta';
    meta.textContent = `${researchPriorityRecommendation(entry.queue, researchConfig.urgentThreshold)} · Queue ${entry.queue} · Research ${entry.research}%`;
    const boost = analysis.scores.get(entry.personId)?.historicalBoost || 0;
    if (boost) meta.textContent += ` · Historical research lead +${boost}`;
    body.append(name, meta);
    const ring = researchScoreRing(entry.research, { size: 40 });
    item.append(rank, body, ring);
    nextList.append(item);
  }
  next.append(nextList);
  container.append(next);
}

function researchStatisticsSection(analysis) {
  const stats = analysis.statistics;
  const section = researchSection('Research Statistics', 'Averages across every person in the open tree.');
  const grid = document.createElement('dl');
  grid.className = 'research-statistics';
  const tiles = [
    { label: 'Average research score', value: `${stats.averageResearch}%` },
    { label: 'Average queue score', value: String(stats.averageQueue) },
    { label: 'People with no sources', value: stats.noSources },
    { label: 'People missing images', value: stats.noImages },
    { label: 'People missing birth', value: stats.noBirth },
    { label: 'People missing death', value: stats.noDeath },
    { label: 'People missing marriage', value: stats.noMarriage },
    { label: 'People missing biography', value: stats.noBiography },
    { label: 'People missing occupation', value: stats.noOccupation },
    { label: 'People missing residence', value: stats.noResidence },
    { label: 'Brick walls', value: stats.brickWalls },
    { label: 'Backlog', value: stats.active },
    { label: 'Completed research', value: stats.completed }
  ];
  for (const tile of tiles) {
    const wrapper = document.createElement('div');
    wrapper.className = 'research-statistic';
    const term = document.createElement('dt');
    term.textContent = tile.label;
    const value = document.createElement('dd');
    value.textContent = typeof tile.value === 'number' ? tile.value.toLocaleString() : tile.value;
    wrapper.append(term, value);
    grid.append(wrapper);
  }
  section.append(grid);
  return section;
}

// ---------- Opportunities (drill-down) ----------

function renderResearchOpportunities(container) {
  if (researchDrill.typeId) {
    const type = researchOpportunityTypes.find((entry) => entry.id === researchDrill.typeId);
    if (type) {
      const section = researchSection(type.label, 'Only the people affected by this category are listed, page by page.');
      const back = researchButton('All opportunities', {
        className: 'button button-secondary research-back-inline',
        data: { researchDrillBack: 'true' }
      });
      back.prepend(createButtonIcon('backCircle'));
      section.querySelector('.research-section-heading').append(back);
      if (type.id === 'conflicting-facts' || type.id === 'timeline-gaps') {
        section.append(researchIntelligencePanels(type.id === 'conflicting-facts' ? 'conflicts' : 'gaps'));
        container.append(section);
        return;
      }
      const people = researchOpportunityPeople(type.id);
      researchPagedList(section, people, {
        shown: researchDrill.shown,
        emptyTitle: 'Nobody affected',
        emptyNote: `No one in this tree is missing ${type.label.replace(/^Missing /, '').toLowerCase()}.`
      });
      container.append(section);
      return;
    }
    researchDrill = { typeId: '', shown: 0 };
  }
  renderResearchOpportunityCards(container);
}

// ---------- Backlog ----------

function researchBacklogPeople() {
  const analysis = researchAnalysis();
  const rows = [];
  for (const record of researchRecordsMap().values()) {
    const person = state.people.get(record.personId);
    if (!person) continue;
    if (record.status === 'completed' && researchTab === 'backlog') continue;
    if (researchTab === 'completed' && record.status !== 'completed') continue;
    if (researchTab === 'brick-walls' && !(record.brickWall || record.status === 'brick-wall')) continue;
    const entry = analysis.scores.get(record.personId);
    const facts = entry?.facts || researchFactsFor(person, kinshipGraph());
    let missing = 0;
    for (const type of researchOpportunityTypes) if (researchMatchesOpportunity(facts, type.id)) missing += 1;
    rows.push({ person, record, facts, missing, research: entry?.research ?? record.researchScore, queue: entry?.queue ?? record.queueScore, band: researchScoreBand(entry?.research ?? 0) });
  }
  const filters = researchFilters;
  const query = normalizeDirectoryName(filters.search.trim());
  let shown = rows.filter((row) => {
    if (filters.status && row.record.status !== filters.status) return false;
    if (filters.priority && row.record.priority !== filters.priority) return false;
    if (filters.favourites && !(typeof isFavourite === 'function' && isFavourite(row.person.id))) return false;
    if (filters.brickWall && !row.record.brickWall) return false;
    if (query && !normalizeDirectoryName(`${row.person.name} ${row.person.givenName} ${row.person.surname} ${row.person.id}`).includes(query)) return false;
    return true;
  });
  const direction = researchSort.endsWith('-asc') ? 1 : -1;
  const byName = (a, b) => a.person.name.localeCompare(b.person.name, undefined, { sensitivity: 'base' });
  const birthYear = (row) => researchYear(row.record.birthDate || row.person.events?.find((event) => event.type === 'BIRT')?.date || '');
  const deathYear = (row) => researchYear(row.person.events?.find((event) => event.type === 'DEAT')?.date || '');
  const priorityRank = (row) => researchPriorities.length - researchPriorities.indexOf(row.record.priority);
  const missingCount = (row) => row.missing;
  shown.sort((left, right) => {
    switch (researchSort) {
      case 'queue-asc': return left.queue - right.queue || byName(left, right);
      case 'queue-desc': return right.queue - left.queue || byName(left, right);
      case 'score-asc': return left.research - right.research || byName(left, right);
      case 'score-desc': return right.research - left.research || byName(left, right);
      case 'priority': return priorityRank(right) - priorityRank(left) || right.queue - left.queue || byName(left, right);
      case 'added-desc': return String(right.record.addedDate).localeCompare(String(left.record.addedDate)) || byName(left, right);
      case 'updated-desc': return String(right.record.updatedDate).localeCompare(String(left.record.updatedDate)) || byName(left, right);
      case 'surname': return direction * (left.person.surname || '').localeCompare(right.person.surname || '', undefined, { sensitivity: 'base' }) || byName(left, right);
      case 'given': return direction * (left.person.givenName || '').localeCompare(right.person.givenName || '', undefined, { sensitivity: 'base' }) || byName(left, right);
      case 'birth': return (birthYear(left) ?? 9999) - (birthYear(right) ?? 9999) || byName(left, right);
      case 'death': return (deathYear(left) ?? 9999) - (deathYear(right) ?? 9999) || byName(left, right);
      case 'missing-desc': return missingCount(right) - missingCount(left) || right.queue - left.queue;
      default: return byName(left, right);
    }
  });
  return shown;
}

// A backlog card: the person, their scores, open task count and priority.
function researchBacklogCard(row, { draggable = false } = {}) {
  const { person, record } = row;
  const card = document.createElement('article');
  card.className = 'research-backlog-card';
  card.dataset.researchPerson = person.id;
  if (draggable) {
    card.draggable = true;
    card.dataset.researchDrag = person.id;
  }
  const head = document.createElement('div');
  head.className = 'research-backlog-head';
  head.append(researchScoreRing(row.research, { size: 40 }));
  const text = document.createElement('div');
  text.className = 'research-backlog-text';
  const name = document.createElement('button');
  name.type = 'button';
  name.className = 'research-backlog-name';
  name.textContent = person.name;
  name.dataset.researchWorkspace = person.id;
  name.title = `Open ${person.name}'s research workspace`;
  const life = document.createElement('span');
  life.className = 'research-backlog-life';
  life.textContent = lifespan(person) || 'Dates not recorded';
  text.append(name, life);
  head.append(text);
  card.append(head);
  card.append(researchScorePair(person.id, { compact: true }));
  const openTasks = record.researchTasks.filter((task) => !task.done).length;
  const meta = document.createElement('p');
  meta.className = 'research-backlog-meta';
  meta.textContent = [
    `${openTasks} open task${openTasks === 1 ? '' : 's'}`,
    researchStatusLabels[record.status] || record.status,
    researchPriorityLabels[record.priority] || record.priority
  ].join(' · ');
  card.append(meta);
  if (record.notes) {
    const note = document.createElement('p');
    note.className = 'research-backlog-note';
    note.textContent = record.notes.length > 140 ? `${record.notes.slice(0, 137)}…` : record.notes;
    card.append(note);
  }
  const actions = document.createElement('div');
  actions.className = 'research-backlog-actions';
  actions.append(researchButton('Workspace', {
    className: 'button button-secondary research-card-action',
    data: { researchWorkspace: person.id }
  }));
  actions.append(researchButton('Remove', {
    className: 'button button-secondary research-card-action',
    title: `Remove ${person.name} from the research backlog`,
    data: { researchRemoveFromBacklog: person.id }
  }));
  card.append(actions);
  return card;
}

function researchToolbar({ sorts = true } = {}) {
  const bar = document.createElement('div');
  bar.className = 'research-toolbar';
  const searchLabel = document.createElement('label');
  searchLabel.className = 'research-search';
  searchLabel.append(document.createTextNode('Search people '));
  const search = document.createElement('input');
  search.type = 'search';
  search.id = 'researchCentreSearch';
  search.placeholder = 'Name, place or GEDCOM ID';
  search.autocomplete = 'off';
  search.value = researchFilters.search;
  searchLabel.append(search);
  bar.append(searchLabel);

  const statusLabel = document.createElement('label');
  statusLabel.className = 'research-filter';
  statusLabel.append(document.createTextNode('Status '));
  const status = document.createElement('select');
  status.id = 'researchCentreStatusFilter';
  status.append(new Option('All statuses', ''));
  for (const key of researchStatuses) status.append(new Option(researchStatusLabels[key], key));
  status.value = researchFilters.status;
  statusLabel.append(status);
  bar.append(statusLabel);

  const priorityLabel = document.createElement('label');
  priorityLabel.className = 'research-filter';
  priorityLabel.append(document.createTextNode('Priority '));
  const priority = document.createElement('select');
  priority.id = 'researchCentrePriorityFilter';
  priority.append(new Option('All priorities', ''));
  for (const key of researchPriorities) priority.append(new Option(researchPriorityLabels[key], key));
  priority.value = researchFilters.priority;
  priorityLabel.append(priority);
  bar.append(priorityLabel);

  if (sorts) {
    const sortLabel = document.createElement('label');
    sortLabel.className = 'research-filter';
    sortLabel.append(document.createTextNode('Sort by '));
    const sort = document.createElement('select');
    sort.id = 'researchCentreSort';
    const options = [
      ['queue-desc', 'Queue Score: highest first'], ['queue-asc', 'Queue Score: lowest first'],
      ['score-asc', 'Research Score: lowest first'], ['score-desc', 'Research Score: highest first'],
      ['priority', 'Priority'], ['added-desc', 'Recently added'], ['updated-desc', 'Recently updated'],
      ['surname', 'Surname'], ['given', 'First name'], ['birth', 'Birth year'], ['death', 'Death year'],
      ['missing-desc', 'Most missing information']
    ];
    for (const [value, label] of options) sort.append(new Option(label, value));
    sort.value = researchSort;
    sortLabel.append(sort);
    bar.append(sortLabel);
  }

  const favourites = document.createElement('label');
  favourites.className = 'research-check';
  const favouriteInput = document.createElement('input');
  favouriteInput.type = 'checkbox';
  favouriteInput.id = 'researchCentreFavouritesFilter';
  favouriteInput.checked = researchFilters.favourites;
  favourites.append(favouriteInput, document.createTextNode(' Only favourites'));
  bar.append(favourites);

  const brick = document.createElement('label');
  brick.className = 'research-check';
  const brickInput = document.createElement('input');
  brickInput.type = 'checkbox';
  brickInput.id = 'researchCentreBrickFilter';
  brickInput.checked = researchFilters.brickWall;
  brick.append(brickInput, document.createTextNode(' Only brick walls'));
  bar.append(brick);

  const count = document.createElement('span');
  count.className = 'research-toolbar-count';
  bar.append(count);
  return bar;
}

function renderResearchBacklog(container) {
  const isCompleted = researchTab === 'completed';
  const isBrickWalls = researchTab === 'brick-walls';
  const section = researchSection(
    isCompleted ? 'Completed Research' : isBrickWalls ? 'Research Brick Walls' : 'Research Backlog',
    isCompleted
      ? 'Research that is finished, kept for the record.'
      : isBrickWalls
        ? 'Ancestors you have marked as brick walls, with their notes and strategy.'
        : 'Only the people you add here are listed. Incomplete people are never added automatically.'
  );
  const bar = researchToolbar();
  section.append(bar);
  if (!researchRecordsMap().size) {
    section.append(researchEmptyState('The backlog is empty', 'Open a person record and choose Add To Research Backlog to start a research plan.'));
    container.append(section);
    return;
  }
  const rows = researchBacklogPeople();
  const count = bar.querySelector('.research-toolbar-count');
  if (count) count.textContent = `${rows.length.toLocaleString()} ${rows.length === 1 ? 'person' : 'people'}`;
  if (!rows.length) {
    section.append(researchEmptyState(
      isCompleted ? 'Nothing completed yet' : isBrickWalls ? 'No brick walls flagged' : 'No backlog entries match these filters',
      isCompleted ? 'Move a person to Completed on the Research Board when their research is finished.' : 'Adjust the filters above, or add people from their person record.'
    ));
    container.append(section);
    return;
  }
  const grid = document.createElement('div');
  grid.className = 'research-person-grid';
  for (const row of rows) {
    const card = researchBacklogCard(row);
    if (isBrickWalls) {
      const strategy = document.createElement('p');
      strategy.className = 'research-backlog-strategy';
      strategy.textContent = row.record.strategy ? `Strategy: ${row.record.strategy}` : 'No research strategy recorded yet. Open the workspace to write one.';
      card.append(strategy);
    }
    grid.append(card);
  }
  section.append(grid);
  container.append(section);
}

// ---------- Research Board (person-based kanban) ----------

const researchBoardColumns = [
  { status: 'backlog', title: 'Backlog' },
  { status: 'in-progress', title: 'In Progress' },
  { status: 'waiting', title: 'Waiting' },
  { status: 'brick-wall', title: 'Brick Wall' },
  { status: 'completed', title: 'Completed' }
];

function researchBoardRows(status) {
  const analysis = researchAnalysis();
  const rows = [];
  for (const record of researchRecordsMap().values()) {
    const person = state.people.get(record.personId);
    if (!person) continue;
    const column = record.status === 'brick-wall' || (record.brickWall && record.status !== 'completed') ? 'brick-wall' : record.status;
    if (column !== status) continue;
    const entry = analysis.scores.get(record.personId);
    rows.push({ person, record, research: entry?.research ?? record.researchScore, queue: entry?.queue ?? record.queueScore });
  }
  rows.sort((left, right) => right.queue - left.queue || left.person.name.localeCompare(right.person.name));
  return rows;
}

// One card per person, never one per task: moving a person moves their whole
// workspace, and the tasks stay inside it.
function renderResearchBoard(container) {
  const section = researchSection('Research Board', 'One card per person. Drag a card to move that person between columns.');
  const board = document.createElement('div');
  board.className = 'research-board';
  for (const column of researchBoardColumns) {
    const rows = researchBoardRows(column.status);
    const lane = document.createElement('section');
    lane.className = `research-board-column research-board-column-${column.status}`;
    lane.dataset.researchColumn = column.status;
    const head = document.createElement('header');
    head.className = 'research-board-column-head';
    const title = document.createElement('h3');
    title.textContent = column.title;
    const count = document.createElement('span');
    count.className = 'research-board-count';
    count.textContent = rows.length.toLocaleString();
    head.append(title, count);
    lane.append(head);
    const body = document.createElement('div');
    body.className = 'research-board-cards';
    if (!rows.length) {
      const empty = document.createElement('p');
      empty.className = 'research-board-empty';
      empty.textContent = 'Nobody here yet';
      body.append(empty);
    }
    for (const row of rows) body.append(researchBacklogCard(row, { draggable: true }));
    lane.append(body);
    board.append(lane);
  }
  section.append(board);
  container.append(section);
}

// ---------- Research Workspace ----------

function renderResearchWorkspace(container) {
  const record = researchRecord(researchWorkspaceId);
  const person = state.people.get(researchWorkspaceId);
  if (!person) {
    researchWorkspaceId = '';
    container.append(researchEmptyState('No research workspace open', 'Choose a person from the backlog or the board to open their workspace.'));
    return;
  }
  const analysis = researchAnalysis();
  const entry = analysis.scores.get(person.id);
  const facts = entry?.facts || researchFactsFor(person, kinshipGraph());
  const research = entry?.research ?? record?.researchScore ?? 0;
  const queue = entry?.queue ?? record?.queueScore ?? 0;
  const inBacklog = Boolean(record);

  const section = researchSection(person.name, inBacklog
    ? 'Everything about this person’s research in one place.'
    : 'This person is not in the backlog yet. Add them to record notes, tasks and sources.');
  const back = researchButton(inBacklog ? 'Back to backlog' : 'Back to opportunities', {
    className: 'button button-secondary research-back-inline',
    data: { researchWorkspaceClose: 'true' }
  });
  section.querySelector('.research-section-heading').append(back);

  // Overview: ring, scores, recommendation and the record's own state.
  const overview = document.createElement('div');
  overview.className = 'research-workspace-overview';
  overview.append(researchScoreRing(research, { size: 84, title: `${person.name} research score` }));
  const overviewText = document.createElement('div');
  overviewText.className = 'research-workspace-overview-text';
  const name = document.createElement('h3');
  name.textContent = person.name;
  const life = document.createElement('p');
  life.className = 'research-workspace-life';
  life.textContent = [lifespan(person) || 'Dates not recorded', `GEDCOM @${person.id}@`].filter(Boolean).join(' · ');
  const queueLine = document.createElement('p');
  queueLine.className = 'research-workspace-queue';
  queueLine.textContent = `Research Queue Score ${queue} · ${researchPriorityRecommendation(queue, researchConfig.urgentThreshold)}`;
  overviewText.append(name, life, queueLine);
  // A potentially living person is scored only on what can be known, and the
  // workspace says so, so an absent death is never mistaken for a gap.
  if (researchIsPotentiallyLiving(facts)) {
    const livingNote = document.createElement('p');
    livingNote.className = 'research-workspace-living';
    livingNote.textContent = 'Possibly living: no death is recorded and the birth year is recent. Death, burial, probate and obituary research is not suggested, and the Research Score leaves those criteria out.';
    overviewText.append(livingNote);
  }
  overview.append(overviewText);
  const controls = document.createElement('div');
  controls.className = 'research-workspace-controls';
  if (inBacklog) {
    const statusLabel = document.createElement('label');
    statusLabel.className = 'research-filter';
    statusLabel.append(document.createTextNode('Status '));
    const status = document.createElement('select');
    status.dataset.researchStatusFor = person.id;
    for (const key of researchStatuses) status.append(new Option(researchStatusLabels[key], key));
    status.value = record.status;
    statusLabel.append(status);
    const priorityLabel = document.createElement('label');
    priorityLabel.className = 'research-filter';
    priorityLabel.append(document.createTextNode('Priority '));
    const priority = document.createElement('select');
    priority.dataset.researchPriorityFor = person.id;
    for (const key of researchPriorities) priority.append(new Option(researchPriorityLabels[key], key));
    priority.value = record.priority;
    priorityLabel.append(priority);
    controls.append(statusLabel, priorityLabel);
    controls.append(researchButton(record.brickWall ? 'Remove brick wall flag' : 'Flag as brick wall', {
      className: 'button button-secondary',
      data: { researchBrickToggle: person.id }
    }));
  }
  controls.append(researchButton('Open in tree', {
    className: 'button button-secondary',
    data: { researchOpenPerson: person.id }
  }));
  if (inBacklog) {
    controls.append(researchButton('Remove from backlog', {
      className: 'button button-secondary research-danger',
      data: { researchRemoveFromBacklog: person.id }
    }));
  } else {
    controls.append(researchButton('Add to backlog', {
      className: 'button button-primary',
      data: { researchBacklogAdd: person.id }
    }));
  }
  overview.append(controls);
  section.append(overview);

  // Research tasks. A person outside the backlog has no record yet, so the task
  // list is empty and the form is not offered until they are added.
  const recordTasks = record?.researchTasks || [];
  const tasks = researchSection('Research Tasks', 'One checklist per person.');
  const taskList = document.createElement('ul');
  taskList.className = 'research-task-list';
  if (!recordTasks.length) {
    const none = document.createElement('li');
    none.className = 'research-gap-none';
    none.textContent = inBacklog
      ? 'No tasks yet. Accept the suggestions below or add your own.'
      : 'Add this person to the backlog to keep a task list.';
    taskList.append(none);
  }
  for (const task of recordTasks) {
    taskList.append(researchTaskCard(task, person.id, facts));
  }
  tasks.append(taskList);
  if (inBacklog) {
    const addForm = document.createElement('form');
    addForm.className = 'research-task-add';
    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = 'Add a research task';
    input.dataset.researchTaskInput = person.id;
    input.setAttribute('aria-label', 'New research task');
    addForm.append(input, researchButton('Add task', { className: 'button button-primary', data: { researchTaskAdd: person.id } }));
    addForm.addEventListener('submit', (event) => event.preventDefault());
    taskList.append(addForm);
  }

  section.append(tasks);

  // Notes and the brick-wall strategy.
  const notes = researchSection('Research Notes', 'The same journal and hypotheses as the Person Record. Saved with this tree, not in the GEDCOM.');
  notes.append(renderResearchJournal(person));
  if (record?.notes) {
    const retained = document.createElement('p');
    retained.className = 'journal-entry-notes';
    retained.textContent = `Original Workspace notes (not yet migrated):\n${record.notes}`;
    notes.append(retained);
  }
  if (record?.brickWall) {
    const strategyArea = document.createElement('textarea');
    strategyArea.className = 'research-notes';
    strategyArea.rows = 4;
    strategyArea.dataset.researchStrategy = person.id;
    strategyArea.value = record.strategy;
    strategyArea.placeholder = 'Research strategy for this brick wall';
    const label = document.createElement('label');
    label.className = 'research-notes-label';
    label.append(document.createTextNode('Research strategy'), strategyArea);
    notes.append(label);
  }
  section.append(notes);

  // Missing information, below the notes: a responsive card grid, one card per
  // gap, each naming the gap, the record that would fill it and the action.
  section.append(researchMissingInformation(facts, { canAddTask: inBacklog, personId: person.id }));

  // Suggested sources and quick search links.
  const sources = researchSection('Suggested Sources', 'Recommended from the source library for this person’s country and missing records.');
  const recommended = researchSourcesForPerson(person.id);
  if (!recommended.length) {
    sources.append(researchEmptyState('No recommendation', 'Open Settings > Administration > Research Sources and add a source for this country, or check the library is loaded.', 'book'));
  } else {
    const list = document.createElement('ul');
    list.className = 'research-source-list';
    const context = researchSearchContext(facts, person, researchCountryForFacts(facts));
    for (const source of recommended) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = researchSourceUrl(source, context);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = source.name;
      link.title = source.description || source.name;
      item.append(link);
      const access = document.createElement('span');
      access.className = `research-source-access research-source-access-${source.access}`;
      access.textContent = source.access;
      item.append(access);
      list.append(item);
    }
    sources.append(list);
  }
  section.append(sources);

  const links = researchSection('Research Links', 'Pre-filled searches built from the name, years and places in this record.');
  const linksList = document.createElement('div');
  linksList.className = 'research-link-buttons';
  const searchLinks = researchSearchLinksFor(person.id);
  if (!searchLinks.length) {
    const none = document.createElement('p');
    none.className = 'research-gap-none';
    none.textContent = 'No source library available.';
    linksList.append(none);
  }
  for (const { source, url } of searchLinks) {
    const link = document.createElement('a');
    link.className = 'button button-secondary research-link-button';
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = `Search ${source.name}`;
    link.title = url;
    linksList.append(link);
  }
  links.append(linksList);
  section.append(links);

  // The activity timeline is deliberately not rendered: it added clutter to the
  // workspace. The record keeps `activity` (and researchLog still appends to it)
  // so the history is available for a future view, but nothing shows it here.

  const completed = recordTasks.filter((task) => task.done);
  if (completed.length) {
    const done = researchSection('Completed Tasks', 'Finished work on this person.');
    const list = document.createElement('ul');
    list.className = 'research-task-list';
    for (const task of completed) {
      const item = document.createElement('li');
      item.className = 'research-task is-done';
      item.textContent = task.label;
      list.append(item);
    }
    done.append(list);
    section.append(done);
  }

  container.append(section);
}

// Missing information as cards: one card per gap with the gap's name, the record
// that would fill it and a suggested action. The grid auto-fills with as many
// columns as the width allows, so a short profile needs one row and a thin
// window needs one column.
function researchMissingInformation(facts, { canAddTask = true, personId = '' } = {}) {
  // A gap that already has a research task is no longer missing from the task
  // list: it leaves Missing Information the moment it is converted, so the same
  // task cannot be created twice from this screen.
  const record = personId ? researchRecord(personId) : null;
  const missing = researchOpportunityTypes
    .filter((type) => researchMatchesOpportunity(facts, type.id))
    .filter((type) => !researchTaskForOpportunity(record, type));
  const section = researchSection('Missing Information', `${missing.length} ${missing.length === 1 ? 'gap' : 'gaps'} in this profile, each with a suggested action.`);
  if (!missing.length) {
    // "Display: No unresolved gaps currently tracked." — the exact wording the
    // requirement asks for when every gap has become a task.
    section.append(researchEmptyState('Nothing missing', 'No unresolved gaps currently tracked. Every gap in this profile is covered or has a research task.'));
    return section;
  }
  const grid = document.createElement('div');
  grid.className = 'research-gap-grid';
  // Missing Information is now the only place suggestions live, so it owns the
  // bulk action: create a task for every unresolved gap in one click.
  if (canAddTask) {
    const bar = document.createElement('div');
    bar.className = 'research-gap-actions-bar';
    bar.append(researchButton('Add All To Tasks', {
      className: 'button button-primary',
      title: `Create a research task for all ${missing.length} missing item${missing.length === 1 ? '' : 's'}`,
      data: { researchAddAllGaps: 'true' }
    }));
    section.append(bar);
  }
  for (const type of missing) {
    const card = document.createElement('article');
    card.className = `research-gap-card research-gap-card-${type.group.toLowerCase()}`;
    const head = document.createElement('div');
    head.className = 'research-gap-card-head';
    const title = document.createElement('h3');
    title.textContent = type.label;
    const group = document.createElement('span');
    group.className = 'research-gap-card-group';
    group.textContent = type.group;
    head.append(title, group);
    const detail = document.createElement('p');
    detail.className = 'research-gap-card-detail';
    detail.textContent = researchGapDetail(type, facts);
    const actionLine = document.createElement('p');
    actionLine.className = 'research-gap-card-action-line';
    actionLine.textContent = `Suggested action: ${researchSuggestionMap[type.id] || type.task}`;
    card.append(head, detail, actionLine);
    // The action is always offered: for a preview it adds the person to the
    // backlog first, so a task can never be lost.
    const actions = document.createElement('div');
    actions.className = 'research-gap-card-actions';
    actions.append(researchButton('Add Task', {
      className: 'button button-primary research-gap-action',
      title: canAddTask
        ? `Add "${researchSuggestionMap[type.id] || type.task}" to this person's task list`
        : `Add this person to the backlog, with "${researchSuggestionMap[type.id] || type.task}" as a task`,
      data: { researchTaskFromOpportunity: type.id }
    }));
    card.append(actions);
    grid.append(card);
  }
  section.append(grid);
  return section;
}

// One sentence saying what the record is missing, in the terms a researcher
// would use when going to look for it.
function researchGapDetail(type, facts) {
  const years = [researchYear(facts.birthDate), researchYear(facts.deathDate)].filter(Boolean);
  const span = years.length ? (years.length === 2 ? ` (${years[0]}-${years[1]})` : ` (${years[0]})`) : '';
  const place = facts.birthPlace || facts.deathPlace || '';
  switch (type.id) {
    case 'missing-birth': return `No birth event is recorded${span}.`;
    case 'missing-birth-place': return 'The birth event has no place; a register or baptism entry would give one.';
    case 'missing-death': return 'No death event is recorded, so a death register, burial index or obituary may confirm the date.';
    case 'missing-death-place': return 'The death event has no place; a burial record or notice would give one.';
    case 'missing-marriage': return 'No marriage event or spouse is linked; a marriage register would link the couple.';
    case 'missing-parents': return 'No parents are linked, so this family line stops here.';
    case 'missing-children': return 'No children are linked to this person.';
    case 'missing-sources': return 'Nothing in this profile cites a source, so the facts cannot be verified.';
    case 'missing-media': return 'No photograph, document or other file is attached.';
    case 'missing-profile-image': return 'No profile image is set, so the record shows initials.';
    case 'missing-occupation': return 'No occupation is recorded; census and directory entries often name one.';
    case 'missing-biography': return 'No biography or note is recorded for this person.';
    case 'missing-residence': return `No residence events are recorded${place ? ` in ${place}` : ''}; electoral rolls and census returns place a family at an address.`;
    case 'missing-burial': return 'No burial or cremation event is recorded, so the grave is not identified.';
    case 'missing-immigration': return 'No immigration or emigration event is recorded, so a move between countries is undocumented.';
    case 'missing-naturalisation': return 'No naturalisation event is recorded; citizenship files often give an exact place of origin.';
    case 'missing-census': return 'No census entry is recorded, so household and address details are missing.';
    case 'missing-military': return 'No military service is recorded; service files can confirm age, birthplace and next of kin.';
    case 'missing-probate': return 'No will or probate record is recorded, so the estate and heirs are unknown.';
    case 'missing-obituary': return 'No obituary is recorded; newspaper notices often name surviving relatives.';
    default: return type.task;
  }
}

// ---------- App wiring ----------

// A person outside the backlog is previewed with the same layout; the add
// action at the top turns the preview into a real workspace.
function renderResearchPreview(container) {
  renderResearchWorkspace(container);
}

// ---------- Source settings (shown in Administration) ----------

function renderResearchSources(container) {
  const section = document.createElement('section');
  section.className = 'administration-panel';
  section.dataset.administrationSortGroup = 'research-sources';
  section.append(administrationPanelHeading('Research Sources', 'A data-driven library: add, disable or re-prioritise a source without changing the application.'));
  const sources = researchSources();
  if (!sources.length) {
    section.append(researchEmptyState('No sources loaded', 'The source catalogue (data/research-sources.js) could not be read, so no recommendations can be made.'));
    container.append(section);
    return;
  }
  const summary = document.createElement('p');
  summary.className = 'research-sources-summary';
  const disabledCount = sources.filter((source) => source.disabled).length;
  summary.textContent = `${sources.length.toLocaleString()} sources · ${disabledCount.toLocaleString()} disabled`;
  section.append(summary);
  const table = document.createElement('div');
  table.className = 'research-source-table';
  const rendered = [];
  const sortRows = () => {
    const values = {
      name: (item) => item.source.name, access: (item) => item.source.access,
      description: (item) => item.source.description || '',
      countries: (item) => (item.source.countries || []).join(', ') || 'Global',
      eventTypes: (item) => (item.source.eventTypes || []).join(', '),
      priority: (item) => item.source.priority, enabled: (item) => Number(!item.source.disabled)
    };
    for (const item of administrationSorted('research-sources', rendered, values)) table.append(item.row);
  };
  const sortBar = document.createElement('div');
  sortBar.className = 'administration-sort-bar';
  const sortLabel = document.createElement('span');
  sortLabel.textContent = 'Sort by:';
  sortBar.append(sortLabel);
  for (const [key, label] of [['name', 'Name'], ['access', 'Access'], ['description', 'Description'], ['countries', 'Countries'],
    ['eventTypes', 'Event types'], ['priority', 'Priority'], ['enabled', 'Enabled']]) {
    sortBar.append(administrationSortButton('research-sources', key, label, sortRows));
  }
  section.append(sortBar);
  for (const source of sources) {
    const row = document.createElement('article');
    row.className = `research-source-row${source.disabled ? ' is-disabled' : ''}`;
    const head = document.createElement('div');
    head.className = 'research-source-head';
    const name = document.createElement('a');
    name.href = source.url || '#';
    name.target = '_blank';
    name.rel = 'noopener noreferrer';
    name.textContent = source.name;
    name.className = 'research-source-name';
    head.append(name);
    const access = document.createElement('span');
    access.className = `research-source-access research-source-access-${source.access}`;
    access.textContent = source.access;
    head.append(access);
    if (source.custom) {
      const tag = document.createElement('span');
      tag.className = 'research-flag';
      tag.textContent = 'Custom';
      head.append(tag);
    }
    row.append(head);
    const description = document.createElement('p');
    description.className = 'research-source-description';
    description.textContent = source.description || '';
    row.append(description);
    const meta = document.createElement('p');
    meta.className = 'research-source-meta';
    meta.textContent = [
      (source.countries || []).join(', ') || 'Global',
      (source.eventTypes || []).join(', '),
      `Priority ${source.priority}`
    ].join(' · ');
    row.append(meta);
    const actions = document.createElement('div');
    actions.className = 'research-source-actions';
    actions.append(researchButton(source.disabled ? 'Enable' : 'Disable', {
      className: 'button button-secondary administration-small research-card-action',
      data: { researchSourceToggle: source.id }
    }));
    const priority = document.createElement('input');
    priority.type = 'number';
    priority.min = '0';
    priority.max = '100';
    priority.value = String(source.priority);
    priority.className = 'research-source-priority';
    priority.dataset.researchSourcePriority = source.id;
    priority.setAttribute('aria-label', `Priority for ${source.name}`);
    actions.append(priority);
    if (source.custom) {
      actions.append(researchButton('Remove', {
        className: 'button button-secondary administration-small administration-danger research-card-action',
        data: { researchSourceRemove: source.id }
      }));
    }
    row.append(actions);
    table.append(row);
    rendered.push({ source, row });
  }
  sortRows();
  section.append(table);

  const addForm = document.createElement('form');
  addForm.className = 'research-source-add administration-rule-form';
  addForm.addEventListener('submit', (event) => event.preventDefault());
  const formHeading = document.createElement('h3');
  formHeading.textContent = 'Add a source';
  addForm.append(formHeading);
  const fields = [
    ['id', 'Source ID', 'text', 'my-archive'],
    ['name', 'Name', 'text', 'My local archive'],
    ['url', 'Website URL', 'url', 'https://'],
    ['searchUrl', 'Search URL template', 'text', 'https://example.org/search?q={FULLNAME}'],
    ['countries', 'Countries (comma separated)', 'text', 'Australia, Global'],
    ['eventTypes', 'Event types (comma separated)', 'text', 'birth, death, all'],
    ['priority', 'Priority (0-100)', 'number', '50']
  ];
  for (const [key, label, type, placeholder] of fields) {
    const field = document.createElement('label');
    field.className = 'research-source-field administration-field';
    field.append(document.createTextNode(label));
    const input = document.createElement('input');
    input.type = type;
    input.name = key;
    input.placeholder = placeholder;
    if (type === 'number') { input.min = '0'; input.max = '100'; input.value = placeholder; }
    field.append(input);
    addForm.append(field);
  }
  const actions = document.createElement('div');
  actions.className = 'administration-form-actions';
  actions.append(researchButton('Add source', { className: 'button button-primary', data: { researchSourceAdd: 'true' } }));
  addForm.append(actions);
  section.append(addForm);
  container.append(section);
}

function refreshResearchSourceSettings() {
  if (administrationModeIsOn()) renderAdministration();
  if (researchMode) renderResearchCentre();
}

function researchAddSourceFromForm(form) {
  if (!form) return false;
  const data = new FormData(form);
  const source = researchNormalizeSource({
    id: data.get('id'),
    name: data.get('name'),
    url: data.get('url'),
    searchUrl: data.get('searchUrl'),
    countries: String(data.get('countries') || '').split(',').map((entry) => entry.trim()).filter(Boolean),
    eventTypes: String(data.get('eventTypes') || '').split(',').map((entry) => entry.trim()).filter(Boolean),
    priority: Number(data.get('priority')) || 50,
    description: 'Added from Administration.'
  });
  if (!source) { showToast('A source needs an ID and a name.'); return false; }
  if (researchCustomSources.some((entry) => entry.id === source.id)) {
    showToast(`A source with the id "${source.id}" already exists.`);
    return false;
  }
  researchCustomSources.push(source);
  saveResearchCentre();
  refreshResearchSourceSettings();
  showToast(`${source.name} added to the source library.`);
  return true;
}

// "Open Relevant Event": goes to the tree with the person selected and opens the
// editor for the event the task is about. A profile-image task opens the media
// section of that person instead, since there is no event to edit.
function researchOpenEvent(personId, eventType, { ordinal = null, familyId = '' } = {}) {
  const id = researchCleanId(personId);
  const person = state.people.get(id);
  if (!person) return false;
  // Every other full-page view is closed first, so the tree can be shown.
  if (researchMode) setResearchCentreMode(false);
  setFocus(id, false);
  const config = lifeEventTypes.find((entry) => entry.key === eventType || entry.tag === eventType) || null;
  const match = familyId ? marriageEventsFor(person).find((event) => event.familyId === familyId && event.type === eventType)
    : eventType === 'profile-image' ? null
      : person.events.find((entry) => (ordinal === null || entry.ordinal === ordinal)
        && (entry.type === eventType || (config && entry.type === config.tag)));
  if (match) {
    openLifeEventEditor(person, match);
    return true;
  }
  // No event of that type yet: select the person and say so. For a profile image
  // the media section of the record is where a portrait is chosen.
  setTimeout(() => {
    const card = document.querySelector('.event-item[data-event-ordinal], .event-item[data-family-id]');
    card?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, 60);
  showToast(eventType === 'profile-image'
    ? `${person.name}: choose a profile image from the media section of their record.`
    : `No ${config?.label || eventType} event yet: add one from ${person.name}'s record.`);
  return true;
}

const researchTabs = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'opportunities', label: 'Opportunities' },
  { id: 'backlog', label: 'Backlog' },
  { id: 'board', label: 'Research Board' },
  { id: 'brick-walls', label: 'Brick Walls' },
  { id: 'workspace', label: 'Workspace' },
  { id: 'preview', label: 'Person' },
  { id: 'completed', label: 'Completed' },
  { id: 'notable', label: 'Notable Events' },
  { id: 'statistics', label: 'Statistics' }
];

// ---------- Notable Events ----------

// Every life event a user marked notable, across the whole tree, with the person
// and research record it belongs to. Read straight from the parsed events, so it
// is always in step with the GEDCOM that is open (including after a reload).
let notableEventFilters = { person: '', from: '', to: '', type: '', favourites: false, backlog: false, brickWall: false, categories: [] };
let notableEventSort = { key: 'date', direction: 'desc' };

// The category filters offered above the table. Each names the event types it
// matches, so several can be on at once and a row only needs to match one.
const notableEventCategories = [
  { id: 'biography', label: 'Biography', types: ['BIO'] },
  { id: 'awards', label: 'Awards', types: ['AWARD'], matches: /award|certificate|honour|medal/i },
  { id: 'military', label: 'Military', types: ['MILT'], matches: /military|service/i },
  { id: 'immigration', label: 'Immigration', types: ['IMMI', 'EMIG', 'NATU'], matches: /immigration|arrival|departure|emigration|naturalisation|naturalization/i },
  { id: 'education', label: 'Education', types: ['EDUC', 'GRAD'], matches: /education|graduation|school/i },
  { id: 'occupation', label: 'Occupation', types: ['OCCU', 'RETI'], matches: /occupation|retirement/i }
];

// Which category a row belongs to, judged on the resolved event type first and
// the type's label second (a typed EVEN such as "Military Service").
function notableEventCategoryIds(row) {
  const event = row.event;
  // A typed EVEN (Military Service, Biography, Award…) must be resolved by its
  // TYPE, not by its tag: several life event types share the tag 'EVEN', so
  // matching on the tag alone would make every one of them look like the first
  // entry in the list. Match the tag only for single-purpose events.
  const byType = event.type === 'EVEN'
    ? lifeEventTypes.find((entry) => entry.type && entry.type.toLocaleLowerCase() === String(event.detail || '').toLocaleLowerCase()) || null
    : lifeEventTypes.find((entry) => entry.key === event.type || entry.tag === event.type) || null;
  const label = `${row.typeLabel} ${event.detail || ''}`;
  return notableEventCategories.filter((category) => (category.types.includes(event.type) && event.type !== 'EVEN')
    || (byType && category.types.includes(byType.key))
    || (category.matches && category.matches.test(label))).map((category) => category.id);
}

function notableEventsAll() {
  const records = researchRecordsMap();
  const rows = [];
  for (const person of state.people.values()) {
    for (const event of person.events || []) {
      if (!event.notable && !event.notableFlag) continue;
      const record = records.get(person.id) || null;
      rows.push({
        person, event, record,
        date: event.date || '',
        year: researchYear(event.date),
        typeLabel: notableEventTypeLabel(event),
        description: notableEventDescription(event),
        categoryIds: notableEventCategoryIds({ person, event, typeLabel: notableEventTypeLabel(event) }),
        favourites: Boolean(record?.favourite),
        backlog: Boolean(record),
        brickWall: Boolean(record?.brickWall)
      });
    }
  }
  return rows;
}

function notableEventTypeLabel(event) {
  const config = lifeEventTypes.find((entry) => entry.key === event.type || entry.tag === event.type)
    || lifeEventTypes.find((entry) => entry.type && entry.type.toLocaleLowerCase() === String(event.detail || '').toLocaleLowerCase());
  if (event.type === 'EVEN' && event.detail) return event.detail;
  return config?.label || eventNames[event.type] || event.type || 'Event';
}

function notableEventDescription(event) {
  const text = [event.value, event.title, ...(event.notes || [])].filter(Boolean).join(' — ');
  return text || event.place || '';
}

function notableEventsFiltered(rows = notableEventsAll()) {
  const f = notableEventFilters;
  const from = f.from ? Number(f.from) : null;
  const to = f.to ? Number(f.to) : null;
  const categories = Array.isArray(f.categories) ? f.categories : [];
  return rows.filter((row) => (!f.person || row.person.id === f.person)
    && (!f.type || row.typeLabel === f.type)
    && (from === null || (row.year && row.year >= from))
    && (to === null || (row.year && row.year <= to))
    && (!f.favourites || row.favourites)
    && (!f.backlog || row.backlog)
    && (!f.brickWall || row.brickWall)
    // Multiple categories are additive: a row matching any one of them is shown.
    && (!categories.length || categories.some((id) => row.categoryIds.includes(id))));
}

function notableEventsSorted(rows) {
  const { key, direction } = notableEventSort;
  const factor = direction === 'asc' ? 1 : -1;
  const compare = (a, b) => {
    if (key === 'person') return a.person.name.localeCompare(b.person.name) * factor;
    if (key === 'type') return a.typeLabel.localeCompare(b.typeLabel) * factor;
    if (key === 'description') return a.description.localeCompare(b.description) * factor;
    // Date: rows without a year always sort last.
    if (!a.year && !b.year) return a.date.localeCompare(b.date);
    if (!a.year) return 1;
    if (!b.year) return -1;
    return (a.year - b.year) * factor;
  };
  return [...rows].sort(compare);
}

function notableEventThumbnail(row) {
  const thumb = document.createElement('span');
  thumb.className = 'research-notable-thumb';
  const path = row.event.mediaPaths?.[0] || row.person.mediaPaths?.[0] || '';
  // resolveMediaFile + mediaUrl is the app's own path->image chain. This used to
  // call a non-existent mediaUrlForPath(), which threw on the first row and left
  // the whole Notable Events tab blank.
  const file = path && typeof resolveMediaFile === 'function' ? resolveMediaFile(path) : null;
  const url = file && typeof mediaUrl === 'function'
    ? (typeof mediaThumbnailUrl === 'function' ? (mediaThumbnailUrl(file) || mediaUrl(file)) : mediaUrl(file))
    : '';
  if (url) {
    const image = document.createElement('img');
    image.src = url;
    image.alt = '';
    image.decoding = 'sync';
    thumb.append(image);
  } else {
    thumb.textContent = (row.person.givenName || row.person.name || '?').slice(0, 1).toLocaleUpperCase();
  }
  return thumb;
}

// Intelligence drill-downs use the same paged person cards as other categories.
let researchIntelligenceClosed = false;

function researchIntelligencePanels(category = '') {
  const fragment = document.createDocumentFragment();
  if (typeof researchIntelligenceSummary !== 'function') return fragment;

  const groups = [
    { key: 'conflicts', title: 'Conflicting Facts', note: 'Potentially contradictory values; review the source evidence before drawing conclusions. Occupations are excluded.', rows: () => researchIntelligenceRows('conflicts', { includeClosed: researchIntelligenceClosed }) },
    { key: 'gaps', title: 'Timeline Gaps', note: `At least ${researchGapThreshold()} years between recorded life events. Approximate date ranges are respected.`, rows: () => researchIntelligenceRows('gaps') }
  ];

  for (const group of groups) {
    if (category !== group.key) continue;
    const rows = group.rows();
    const section = document.createElement('div');
    const note = document.createElement('p');
    note.textContent = group.note;
    section.append(note);
    section.dataset.intelligenceCategory = group.key;
    if (group.key === 'gaps') {
      const label = document.createElement('label');
      label.textContent = 'Gap threshold (years) ';
      const input = document.createElement('input');
      input.type = 'number'; input.min = '1'; input.max = '200'; input.step = '1';
      input.value = String(researchGapThreshold());
      input.setAttribute('aria-label', 'Timeline gap threshold in years');
      input.addEventListener('change', () => {
        if (!researchGapThresholdSet(Number(input.value))) { input.value = String(researchGapThreshold()); return; }
        renderResearchCentre();
      });
      label.append(input); section.append(label);
    }
    if (group.key === 'conflicts') {
      const label = document.createElement('label');
      const toggle = document.createElement('input');
      toggle.type = 'checkbox'; toggle.checked = researchIntelligenceClosed;
      toggle.addEventListener('change', () => { researchIntelligenceClosed = toggle.checked; renderResearchCentre(); });
      label.append(toggle, document.createTextNode(' Include resolved and ignored conflicts'));
      section.append(label);
    }
    if (!rows.length) {
      section.append(researchEmptyState('Nothing to review', 'No ' + group.title.toLocaleLowerCase() + ' found in this tree.'));
      fragment.append(section);
      continue;
    }
    const byPerson = new Map();
    for (const row of rows) {
      if (!state.people.has(row.personId)) continue;
      if (!byPerson.has(row.personId)) byPerson.set(row.personId, []);
      byPerson.get(row.personId).push(row);
    }
    researchPagedList(section, [...byPerson.keys()].map((id) => state.people.get(id)), {
      shown: researchDrill.shown,
      decorateCard: (card, person) => {
        const findings = document.createElement('ul');
        findings.className = 'research-intel-list';
        for (const row of byPerson.get(person.id)) {
          const item = document.createElement('li');
          item.className = 'research-intel-item';
          const detail = document.createElement('span');
          detail.className = 'research-intel-detail';
          if (group.key === 'conflicts') detail.textContent = researchConflictDescription(row);
          else detail.textContent = `${row.years} year gap: ${row.from.year} → ${row.to.year} · try ${row.suggestions.slice(0, 3).join(', ')}`;
          item.append(detail);
          if (group.key === 'gaps') {
            const context = document.createElement('p');
            context.textContent = `Start event: ${row.from.label} (${row.from.year}) ${row.from.place || ''} · End event: ${row.to.label} (${row.to.year}) ${row.to.place || ''} · Suggested missing records: ${row.suggestions.join(', ')}`;
            item.append(context);
          }
          findings.append(item);
        }
        card.insertBefore(findings, card.querySelector('.research-person-actions'));
      }
    });
    fragment.append(section);
  }
  if (!category && window.KINSHIP_ANALYTICS_DEBUG === true) {
    const diagnostics = researchSection('Analytics diagnostics', 'Developer-only cache metrics; enable with window.KINSHIP_ANALYTICS_DEBUG = true.');
    const stats = analyticsStatsSnapshot();
    const metrics = document.createElement('p');
    metrics.className = 'research-intel-detail';
    const summaryStats = researchSummaryCacheSnapshot();
    metrics.textContent = `Cache entries: ${stats.entries} · Cache hits: ${stats.hits} · Cache misses: ${stats.misses} · Rebuild count: ${stats.rebuilds} · Average analysis time: ${stats.averageMs} ms · Last invalidation: ${stats.lastInvalidation || 'None'} · Summary builds: ${summaryStats.builds} · People summarised: ${summaryStats.personBuilds}`;
    diagnostics.append(metrics);
    fragment.append(diagnostics);
  }
  return fragment;
}

// The Notable Events table: thumbnail, person, date, type, description and an
// action that opens the event itself.
function renderResearchNotable(container) {
  const section = researchSection('Notable Events', 'Every life event marked as notable, from all people in this tree.');
  const all = notableEventsAll();
  const rows = notableEventsSorted(notableEventsFiltered(all));
  const filters = document.createElement('div');
  filters.className = 'research-notable-filters';
  const personSelect = document.createElement('select');
  personSelect.setAttribute('aria-label', 'Filter by person');
  personSelect.append(new Option('All people', ''));
  for (const row of [...all].sort((a, b) => a.person.name.localeCompare(b.person.name))) {
    if (!personSelect.querySelector(`option[value="${CSS.escape(row.person.id)}"]`)) personSelect.append(new Option(row.person.name, row.person.id));
  }
  personSelect.value = notableEventFilters.person;
  personSelect.addEventListener('change', () => { notableEventFilters.person = personSelect.value; renderResearchCentre(); });
  const typeSelect = document.createElement('select');
  typeSelect.setAttribute('aria-label', 'Filter by event type');
  typeSelect.append(new Option('All event types', ''));
  for (const label of [...new Set(all.map((row) => row.typeLabel))].sort()) typeSelect.append(new Option(label, label));
  typeSelect.value = notableEventFilters.type;
  typeSelect.addEventListener('change', () => { notableEventFilters.type = typeSelect.value; renderResearchCentre(); });
  const dateInput = (value, label, key) => {
    const input = document.createElement('input');
    input.type = 'number'; input.min = '1000'; input.max = '2100'; input.placeholder = label; input.value = value || '';
    input.setAttribute('aria-label', label);
    input.addEventListener('change', () => { notableEventFilters[key] = input.value; renderResearchCentre(); });
    return input;
  };
  const toggle = (key, label) => {
    const wrap = document.createElement('label');
    wrap.className = 'research-notable-filter-toggle';
    const box = document.createElement('input');
    box.type = 'checkbox'; box.checked = Boolean(notableEventFilters[key]);
    box.addEventListener('change', () => { notableEventFilters[key] = box.checked; renderResearchCentre(); });
    wrap.append(box, document.createTextNode(` ${label}`));
    return wrap;
  };
  filters.append(personSelect, typeSelect, dateInput(notableEventFilters.from, 'From year', 'from'), dateInput(notableEventFilters.to, 'To year', 'to'),
    toggle('favourites', 'Favourites'), toggle('backlog', 'Backlog'), toggle('brickWall', 'Brick wall'));
  section.append(filters);

  // Sort By: the four orderings the tab offers, applied immediately.
  const sortRow = document.createElement('div');
  sortRow.className = 'research-notable-sortrow';
  const sortLabel = document.createElement('label');
  sortLabel.className = 'research-notable-sort-label';
  sortLabel.textContent = 'Sort by';
  const sortSelect = document.createElement('select');
  sortSelect.setAttribute('aria-label', 'Sort notable events');
  const sortOptions = [
    { id: 'newest', label: 'Newest First' },
    { id: 'oldest', label: 'Oldest First' },
    { id: 'type', label: 'Event Type' },
    { id: 'person', label: 'Person Name' }
  ];
  for (const option of sortOptions) sortSelect.append(new Option(option.label, option.id));
  const currentSort = notableEventSort.key === 'date'
    ? (notableEventSort.direction === 'asc' ? 'oldest' : 'newest')
    : notableEventSort.key;
  sortSelect.value = currentSort;
  sortSelect.addEventListener('change', () => {
    notableEventSort = sortSelect.value === 'newest' ? { key: 'date', direction: 'desc' }
      : sortSelect.value === 'oldest' ? { key: 'date', direction: 'asc' }
        : { key: sortSelect.value, direction: 'asc' };
    renderResearchCentre();
  });
  sortLabel.append(sortSelect);
  sortRow.append(sortLabel);

  // Category filters, additive, with a live count and a Clear action.
  const activeCategories = Array.isArray(notableEventFilters.categories) ? notableEventFilters.categories : [];
  const chipRow = document.createElement('div');
  chipRow.className = 'research-notable-chips';
  for (const category of notableEventCategories) {
    const chip = document.createElement('button');
    chip.type = 'button';
    const on = activeCategories.includes(category.id);
    chip.className = `research-notable-chip${on ? ' is-on' : ''}`;
    chip.textContent = category.label;
    chip.setAttribute('aria-pressed', String(on));
    chip.addEventListener('click', () => {
      const set = new Set(Array.isArray(notableEventFilters.categories) ? notableEventFilters.categories : []);
      if (set.has(category.id)) set.delete(category.id); else set.add(category.id);
      notableEventFilters.categories = [...set];
      renderResearchCentre();
    });
    chipRow.append(chip);
  }
  const count = document.createElement('span');
  count.className = 'research-notable-filtercount';
  count.textContent = activeCategories.length ? `${activeCategories.length} filter${activeCategories.length === 1 ? '' : 's'} active` : 'No filters active';
  chipRow.append(count);
  if (activeCategories.length) {
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'research-notable-clear';
    clear.textContent = 'Clear filters';
    clear.addEventListener('click', () => { notableEventFilters.categories = []; renderResearchCentre(); });
    chipRow.append(clear);
  }
  sortRow.append(chipRow);
  section.append(sortRow);

  if (!rows.length) {
    section.append(researchEmptyState('No notable events', all.length
      ? 'No notable event matches these filters. Use Clear filters to see them all.'
      : 'Open a life event on any person and switch on "Notable Event" to list it here.', 'star'));
    container.append(section);
    return;
  }

  const table = document.createElement('table');
  table.className = 'research-notable-table';
  const head = document.createElement('thead');
  const headRow = document.createElement('tr');
  const column = (key, label) => {
    const th = document.createElement('th');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'research-notable-sort';
    const active = notableEventSort.key === key;
    button.textContent = `${label}${active ? (notableEventSort.direction === 'asc' ? ' ▲' : ' ▼') : ''}`;
    button.setAttribute('aria-sort', active ? (notableEventSort.direction === 'asc' ? 'ascending' : 'descending') : 'none');
    button.addEventListener('click', () => {
      notableEventSort = active ? { key, direction: notableEventSort.direction === 'asc' ? 'desc' : 'asc' } : { key, direction: 'asc' };
      renderResearchCentre();
    });
    th.append(button);
    return th;
  };
  headRow.append(column('person', 'Person Name'), column('date', 'Event Date'), column('type', 'Event Type'), column('description', 'Description'), document.createElement('th'));
  const thumbHead = document.createElement('th');
  thumbHead.textContent = 'Thumbnail';
  headRow.insertBefore(thumbHead, headRow.firstChild);
  headRow.lastChild.textContent = 'Actions';
  head.append(headRow);
  const body = document.createElement('tbody');
  for (const row of rows) {
    const tr = document.createElement('tr');
    const thumbCell = document.createElement('td');
    thumbCell.append(notableEventThumbnail(row));
    const personCell = document.createElement('td');
    const personButton = document.createElement('button');
    personButton.type = 'button';
    personButton.className = 'research-notable-person';
    personButton.textContent = row.person.name;
    personButton.title = `Open ${row.person.name} in the tree`;
    personButton.addEventListener('click', () => importantNavigateToPerson(row.person.id));
    personCell.append(personButton);
    const dateCell = document.createElement('td');
    dateCell.textContent = row.event.date || '—';
    const typeCell = document.createElement('td');
    typeCell.textContent = row.typeLabel;
    const descCell = document.createElement('td');
    descCell.textContent = row.description || '—';
    const actionsCell = document.createElement('td');
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'button button-secondary research-notable-open';
    open.textContent = 'Open Event';
    open.addEventListener('click', () => researchOpenEvent(row.person.id, row.event.type === 'EVEN' ? row.event.detail : row.event.type));
    actionsCell.append(open);
    tr.append(thumbCell, personCell, dateCell, typeCell, descCell, actionsCell);
    body.append(tr);
  }
  table.append(head, body);
  section.append(table);
  container.append(section);
}

// Person Name click: the tree, with that person selected.
function importantNavigateToPerson(personId) {
  if (!state.people.has(personId)) return;
  if (researchMode) setResearchCentreMode(false);
  setFocus(personId, false);
}

function renderResearchTabs() {
  const ui = researchElements();
  if (!ui.tabs) return;
  ui.tabs.replaceChildren();
  for (const tab of researchTabs) {
    // The Workspace tab exists only while someone is in the backlog; the Person
    // tab only while a person outside the backlog is being previewed.
    if (tab.id === 'workspace' && !(researchWorkspaceId && researchIsInBacklog(researchWorkspaceId))) continue;
    if (tab.id === 'preview' && !(researchWorkspaceId && !researchIsInBacklog(researchWorkspaceId))) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `research-tab${researchTab === tab.id ? ' is-active' : ''}`;
    button.dataset.researchTab = tab.id;
    button.textContent = tab.label;
    button.setAttribute('aria-selected', String(researchTab === tab.id));
    button.setAttribute('role', 'tab');
    ui.tabs.append(button);
  }
}

function renderResearchCentre() {
  const ui = researchElements();
  if (!ui.view || !ui.content) return;
  if (ui.fileName) ui.fileName.textContent = state.fileName || 'No tree loaded';
  if (!state.people.size) {
    renderResearchTabs();
    ui.content.replaceChildren(researchEmptyState('Open a GEDCOM first', 'The Research Centre scores the tree that is open. Open a GEDCOM to see its research opportunities.'));
    return;
  }
  if ((researchTab === 'workspace' || researchTab === 'preview') && !researchWorkspaceId) researchTab = 'backlog';
  renderResearchTabs();
  const container = document.createDocumentFragment();
  // The switch is wrapped so a renderer that throws still replaces the content and
  // reports the fault, instead of silently leaving the previous tab on screen.
  try {
    switch (researchTab) {
      case 'opportunities': renderResearchOpportunities(container); break;
      case 'backlog': case 'completed': case 'brick-walls': renderResearchBacklog(container); break;
      case 'board': renderResearchBoard(container); break;
      case 'workspace': renderResearchWorkspace(container); break;
      case 'preview': renderResearchPreview(container); break;
      case 'statistics': container.append(researchStatisticsSection(researchAnalysis())); break;
      case 'notable': renderResearchNotable(container); break;
      default: renderResearchDashboard(container);
    }
  } catch (error) {
    console.error('Research Centre tab failed to render:', researchTab, error);
    container.append(researchEmptyState('This tab could not be shown',
      `${researchTab} failed to render: ${error && error.message ? error.message : error}`));
  }
  ui.content.replaceChildren(container);
  syncResearchCentreControls();
}

function researchSetTab(tab) {
  // The Workspace and Person tabs need a person chosen; the plain tabs never do.
  if (tab === 'workspace' && !(researchWorkspaceId && researchIsInBacklog(researchWorkspaceId))) tab = 'backlog';
  if (tab === 'preview' && !(researchWorkspaceId && !researchIsInBacklog(researchWorkspaceId))) tab = 'opportunities';
  if (!researchTabs.some((entry) => entry.id === tab)) return;
  researchTab = tab;
  if (tab !== 'opportunities') researchDrill = { typeId: '', shown: 0 };
  renderResearchCentre();
  const ui = researchElements();
  // The tabs and heading are frozen; the scrolling pane is the content box.
  if (ui.content) ui.content.scrollTop = 0;
}

// ---------- Page mode ----------

function setResearchCentreMode(on) {
  if (on && state.timelineMode) setTimelineMode(false);
  const ui = researchElements();
  if (!ui.view) return;
  if (on && !state.people.size) {
    showToast('Open a GEDCOM first: the Research Centre works on the tree that is open.');
    return;
  }
  if (on) {
    setTreeWelcomeMode(false);
    // Every other full-page view owns the shell's visibility, so each is closed
    // first: that is what makes the shell reappear for this page.
    if (state.reportsMode) setReportsMode(false);
    if (state.mediaLibraryMode) setMediaLibraryMode(false);
    if (state.mapMode) setMapMode(false);
    if (state.pedigreeMode) setPedigreeMode(false);
    if (state.treeMaintenanceMode) setTreeMaintenanceMode(false);
    if (favouritesModeIsOn()) setFavouritesMode(false);
  }
  researchMode = Boolean(on);
  ui.view.hidden = !on;
  elements.appShell.hidden = Boolean(on);
  if (on) {
    if (!researchLoaded) loadResearchCentre();
    renderResearchCentre();
    ui.view.scrollTop = 0;
  }
  syncViewSwitch();
  syncResearchCentreControls();
}

function researchCentreModeIsOn() {
  return researchMode;
}

// Keeps the View dropdown and the person record's backlog button in step.
function syncResearchCentreControls() {
  const count = researchRecordsMap().size;
  const option = document.querySelector('#viewSwitch option[value="research"]');
  if (option) {
    option.textContent = count ? `Research Centre (${count.toLocaleString()})` : 'Research Centre';
    const label = document.querySelector('#viewPanel [data-view="research"] span');
    if (label) label.textContent = option.textContent;
  }
  for (const button of document.querySelectorAll('[data-research-backlog-toggle]')) {
    const personId = button.dataset.researchBacklogToggle;
    const on = researchIsInBacklog(personId);
    button.setAttribute('aria-pressed', String(on));
    button.classList.toggle('is-in-backlog', on);
    button.title = on ? 'Remove this person from the research backlog' : 'Add this person to the research backlog';
    const label = button.querySelector('.research-backlog-toggle-label');
    if (label) label.textContent = on ? 'Remove From Research Backlog' : 'Add To Research Backlog';
  }
}

// Opens the Research Centre on one person: their workspace if they are already
// in the backlog, otherwise a preview of that person with the add action.
function researchOpenWorkspace(personId) {
  if (!state.people.has(personId)) return;
  researchWorkspaceId = personId;
  researchTab = researchIsInBacklog(personId) ? 'workspace' : 'preview';
  setResearchCentreMode(true);
}

// Opens a person in the tree, leaving the Research Centre cleanly.
function researchOpenPerson(personId) {
  if (!state.people.has(personId)) return;
  setResearchCentreMode(false);
  if (state.mapMode) setMapMode(false);
  setFocus(personId, true);
  renderDetails();
}

// ---------- Events (delegated, so a re-render cannot leave a stale listener) ----------

document.addEventListener('click', (event) => {
  const target = event.target;
  const tab = target.closest?.('[data-research-tab]');
  if (tab) { event.preventDefault(); researchSetTab(tab.dataset.researchTab); return; }
  const drill = target.closest?.('[data-research-drill]');
  if (drill) {
    event.preventDefault();
    researchDrill = { typeId: drill.dataset.researchDrill, shown: researchPageSize };
    if (researchTab !== 'opportunities') researchTab = 'opportunities';
    renderResearchCentre();
    return;
  }
  if (target.closest?.('[data-research-drill-back]')) {
    event.preventDefault();
    researchDrill = { typeId: '', shown: 0 };
    renderResearchCentre();
    return;
  }
  const more = target.closest?.('[data-research-more]');
  if (more) {
    event.preventDefault();
    researchDrill.shown = Number(more.dataset.researchMore) + researchPageSize;
    renderResearchCentre();
    return;
  }
  const openPerson = target.closest?.('[data-research-open-person]');
  if (openPerson) { event.preventDefault(); researchOpenPerson(openPerson.dataset.researchOpenPerson); return; }
  // The badge on the person record opens the Research Centre on that person.
  const scoreBadge = target.closest?.('[data-research-score-open]');
  if (scoreBadge) {
    event.preventDefault();
    researchOpenWorkspace(scoreBadge.dataset.researchScoreOpen);
    return;
  }
  const workspace = target.closest?.('[data-research-workspace]');
  if (workspace) {
    event.preventDefault();
    researchWorkspaceId = workspace.dataset.researchWorkspace;
    researchTab = 'workspace';
    renderResearchCentre();
    return;
  }
  const addToBacklog = target.closest?.('[data-research-backlog-add]');
  if (addToBacklog) {
    event.preventDefault();
    const personId = addToBacklog.dataset.researchBacklogAdd;
    if (researchAddToBacklog(personId)) {
      researchWorkspaceId = personId;
      researchTab = 'workspace';
    }
    renderDetails();
    renderResearchCentre();
    return;
  }
  if (target.closest?.('[data-research-workspace-close]')) {
    event.preventDefault();
    researchWorkspaceId = '';
    researchSetTab('backlog');
    return;
  }
  const remove = target.closest?.('[data-research-remove-from-backlog]');
  if (remove) { event.preventDefault(); researchRemoveFromBacklog(remove.dataset.researchRemoveFromBacklog); renderResearchCentre(); return; }
  const brick = target.closest?.('[data-research-brick-toggle]');
  if (brick) { event.preventDefault(); researchToggleBrickWall(brick.dataset.researchBrickToggle); return; }
  const acceptAll = target.closest?.('[data-research-accept-all]');
  if (acceptAll) {
    event.preventDefault();
    const added = researchAcceptSuggestions(acceptAll.dataset.researchAcceptAll);
    showToast(added ? `${added} suggested task${added === 1 ? '' : 's'} added.` : 'No new suggested tasks to add.');
    return;
  }
  // One suggestion at a time: it becomes a task and leaves the suggestion list.
  const acceptOne = target.closest?.('[data-research-accept-suggestion]');
  if (acceptOne) {
    event.preventDefault();
    const added = researchAcceptSuggestions(acceptOne.dataset.personId, [acceptOne.dataset.researchAcceptSuggestion]);
    showToast(added ? 'Suggested task added.' : 'That task is already in the list.');
    return;
  }
  // Dismiss all: every pending suggestion is dismissed and remembered, so it does
  // not come back on the next render.
  if (target.closest?.('[data-research-ignore-suggestions]')) {
    event.preventDefault();
    const personId = target.closest('[data-research-ignore-suggestions]').dataset.researchIgnoreSuggestions;
    const record = researchRecord(personId);
    if (record) {
      const person = state.people.get(record.personId);
      const facts = person ? researchFactsFor(person, kinshipGraph()) : null;
      const pending = facts ? researchSuggestedTasks(facts, { limit: 8, brickWall: record.brickWall }).map((suggestion) => suggestion.id) : [];
      record.ignoredSuggestions = [...new Set([...(record.ignoredSuggestions || []), ...pending])];
      researchLog(record, 'Suggestions cleared.');
      saveResearchCentre();
      renderResearchCentre();
    }
    return;
  }
  // Add All To Tasks: one task per unresolved missing-information item.
  const addAllGaps = target.closest?.('[data-research-add-all-gaps]');
  if (addAllGaps) {
    event.preventDefault();
    const personId = researchWorkspaceId;
    const person = personId ? state.people.get(personId) : null;
    const facts = person ? researchFactsFor(person, kinshipGraph()) : null;
    if (!facts) return;
    if (!researchRecord(personId) && researchAddToBacklog(personId)) {
      researchWorkspaceId = personId;
      researchTab = 'workspace';
    }
    const gaps = researchOpportunityTypes
      .filter((type) => researchMatchesOpportunity(facts, type.id))
      .filter((type) => !researchTaskForOpportunity(researchRecord(personId), type));
    let added = 0;
    for (const type of gaps) {
      const label = `${researchSuggestionMap[type.id] || type.task} — ${type.label.toLowerCase()}`;
      if (researchAddTask(personId, label, type.id)) added += 1;
    }
    showToast(added
      ? `${added} task${added === 1 ? '' : 's'} added. Missing information now shows no unresolved gaps.`
      : 'Every missing item already has a task.');
    renderDetails();
    renderResearchCentre();
    return;
  }
  const taskFromOpportunity = target.closest?.('[data-research-task-from-opportunity]');
  if (taskFromOpportunity) {
    event.preventDefault();
    const typeId = taskFromOpportunity.dataset.researchTaskFromOpportunity;
    const personId = researchWorkspaceId;
    const type = researchOpportunityTypes.find((entry) => entry.id === typeId);
    // The task names what is missing and what to do, never a placeholder.
    const label = type
      ? `${researchSuggestionMap[typeId] || type.task} — ${type.label.toLowerCase()}`
      : 'Research a missing record';
    // A person outside the backlog has no record yet: add them first so the task
    // has somewhere to live, then carry on in their workspace.
    if (!researchRecord(personId) && researchAddToBacklog(personId)) {
      researchWorkspaceId = personId;
      researchTab = 'workspace';
    }
    if (researchAddTask(personId, label, typeId)) showToast(`Task added: ${label}`);
    else if (researchTaskForOpportunity(researchRecord(personId), type || { id: typeId, label: '' }))
      showToast('That missing item already has a research task.');
    renderDetails();
    renderResearchCentre();
    return;
  }
  const taskAdd = target.closest?.('[data-research-task-add]');
  if (taskAdd) {
    event.preventDefault();
    const personId = taskAdd.dataset.researchTaskAdd;
    const input = document.querySelector(`[data-research-task-input="${CSS.escape(personId)}"]`);
    if (input && researchAddTask(personId, input.value)) input.value = '';
    return;
  }
  const taskDelete = target.closest?.('[data-research-task-delete]');
  if (taskDelete) {
    event.preventDefault();
    researchDeleteTask(taskDelete.dataset.personId, taskDelete.dataset.researchTaskDelete);
    return;
  }
  // "Open Relevant Event" leaves the Research Centre and opens that person's
  // record with the event the task is about selected.
  const openEvent = target.closest?.('[data-research-open-event]');
  if (openEvent) {
    event.preventDefault();
    researchOpenEvent(openEvent.dataset.personId, openEvent.dataset.eventType, {
      ordinal: openEvent.dataset.eventOrdinal ? Number(openEvent.dataset.eventOrdinal) : null,
      familyId: openEvent.dataset.familyId || ''
    });
    return;
  }
  const sourceToggle = target.closest?.('[data-research-source-toggle]');
  if (sourceToggle) {
    event.preventDefault();
    const id = String(sourceToggle.dataset.researchSourceToggle).toLowerCase();
    if (researchDisabledSources.has(id)) researchDisabledSources.delete(id);
    else researchDisabledSources.add(id);
    saveResearchCentre();
    refreshResearchSourceSettings();
    return;
  }
  const sourceRemove = target.closest?.('[data-research-source-remove]');
  if (sourceRemove) {
    event.preventDefault();
    const id = String(sourceRemove.dataset.researchSourceRemove).toLowerCase();
    researchCustomSources = researchCustomSources.filter((source) => source.id !== id);
    saveResearchCentre();
    refreshResearchSourceSettings();
    return;
  }
  const sourceAdd = target.closest?.('[data-research-source-add]');
  if (sourceAdd) {
    event.preventDefault();
    researchAddSourceFromForm(sourceAdd.closest('form'));
    return;
  }
  const backlogToggle = target.closest?.('[data-research-backlog-toggle]');
  if (backlogToggle) {
    event.preventDefault();
    event.stopPropagation();
    const personId = backlogToggle.dataset.researchBacklogToggle;
    const wasInBacklog = researchIsInBacklog(personId);
    if (wasInBacklog) researchRemoveFromBacklog(personId);
    else researchAddToBacklog(personId);
    renderDetails();
    // Adding someone to the backlog is the start of working on them, so open
    // their workspace. Removing them must not yank the user into the Centre.
    if (!wasInBacklog && researchIsInBacklog(personId)) researchOpenWorkspace(personId);
    else if (researchMode) renderResearchCentre();
    return;
  }
});

document.addEventListener('change', (event) => {
  const target = event.target;
  if (!target) return;
  if (target.id === 'researchCentreStatusFilter') { researchFilters.status = target.value; renderResearchCentre(); return; }
  if (target.id === 'researchCentrePriorityFilter') { researchFilters.priority = target.value; renderResearchCentre(); return; }
  if (target.id === 'researchCentreFavouritesFilter') { researchFilters.favourites = target.checked; renderResearchCentre(); return; }
  if (target.id === 'researchCentreBrickFilter') { researchFilters.brickWall = target.checked; renderResearchCentre(); return; }
  if (target.id === 'researchCentreSort') {
    researchSort = researchSortOptions.has(target.value) ? target.value : 'queue-desc';
    saveResearchCentre();
    renderResearchCentre();
    return;
  }
  if (target.matches?.('[data-research-task-toggle]')) {
    researchToggleTask(target.dataset.personId, target.dataset.researchTaskToggle);
    return;
  }
  if (target.matches?.('[data-research-status-for]')) {
    researchSetStatus(target.dataset.researchStatusFor, target.value);
    return;
  }
  if (target.matches?.('[data-research-priority-for]')) {
    researchSetPriority(target.dataset.researchPriorityFor, target.value);
    return;
  }
  if (target.matches?.('[data-research-source-priority]')) {
    const id = String(target.dataset.researchSourcePriority).toLowerCase();
    const value = Number(target.value);
    if (Number.isFinite(value)) {
      researchPriorityOverrides.set(id, researchClamp(value, 0, 100));
      saveResearchCentre();
      refreshResearchSourceSettings();
    }
  }
});

document.addEventListener('input', (event) => {
  const target = event.target;
  if (!target) return;
  if (target.id === 'researchCentreSearch') {
    researchFilters.search = target.value;
    const focused = document.activeElement === target;
    const position = target.selectionStart;
    renderResearchCentre();
    if (focused) {
      const again = document.querySelector('#researchCentreSearch');
      if (again) { again.focus(); try { again.setSelectionRange(position, position); } catch { /* not selectable */ } }
    }
    return;
  }
  if (target.matches?.('[data-research-strategy]')) {
    const record = researchRecord(target.dataset.researchStrategy);
    if (record) { record.strategy = target.value; record.updatedDate = new Date().toISOString(); }
  }
});

// Notes are saved when the field loses focus, so typing does not write to
// storage on every keystroke.
document.addEventListener('focusout', (event) => {
  const target = event.target;
  if (!target?.matches) return;
  if (target.matches('[data-research-strategy]')) {
    const record = researchRecord(target.dataset.researchStrategy);
    if (record) { record.strategy = target.value; saveResearchCentre(); }
  }
});

// Drag a board card to move that person between columns.
document.addEventListener('dragstart', (event) => {
  const card = event.target.closest?.('[data-research-drag]');
  if (!card) return;
  event.dataTransfer?.setData('text/plain', card.dataset.researchDrag);
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  card.classList.add('is-dragging');
});

document.addEventListener('dragend', (event) => {
  event.target.closest?.('[data-research-drag]')?.classList.remove('is-dragging');
  for (const lane of document.querySelectorAll('.research-board-column')) lane.classList.remove('is-drop-target');
});

document.addEventListener('dragover', (event) => {
  const lane = event.target.closest?.('[data-research-column]');
  if (!lane) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  for (const other of document.querySelectorAll('.research-board-column')) other.classList.toggle('is-drop-target', other === lane);
});

document.addEventListener('drop', (event) => {
  const lane = event.target.closest?.('[data-research-column]');
  if (!lane) return;
  event.preventDefault();
  const personId = event.dataTransfer?.getData('text/plain');
  for (const other of document.querySelectorAll('.research-board-column')) other.classList.remove('is-drop-target');
  if (personId) researchSetStatus(personId, lane.dataset.researchColumn);
});

// The page's own controls.
const researchViewElement = document.querySelector('#researchCentreView');
if (researchViewElement) {
  researchViewElement.querySelector('#researchCentreBackButton')?.addEventListener('click', () => setResearchCentreMode(false));
}

// Public surface, matching the other view modules.
window.KinshipResearch = {
  open: () => setResearchCentreMode(true),
  close: () => setResearchCentreMode(false),
  refresh: renderResearchCentre,
  addToBacklog: researchAddToBacklog,
  removeFromBacklog: researchRemoveFromBacklog,
  isInBacklog: researchIsInBacklog,
  score: (personId) => researchAnalysis().scores.get(personId) || null,
  // Exposed so the page's own rules can be checked from the console, and by the
  // browser QA, without reaching into module scope.
  matches: (facts, typeId) => researchMatchesOpportunity(facts, typeId),
  suggestedTasks: (facts) => researchSuggestedTasks(facts, { limit: 20 }),
  isLiving: (facts) => researchIsPotentiallyLiving(facts),
  opportunities: () => [...researchAnalysis().counts.entries()],
  sources: researchSources,
  searchLinks: researchSearchLinksFor,
  recommendedSources: researchSourcesForPerson,
  invalidate: researchInvalidate
};

loadResearchCentre();
