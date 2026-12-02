// ---------------------------------------------------------------------------
// 23. Research Centre core (research and queue scores, opportunities, sources)
// ---------------------------------------------------------------------------
// These helpers take plain person/family facts and the source catalogue, and
// return numbers, lists and URLs. They hold no state and touch no DOM, so the
// browser page (module 24) and the Node tests share exactly one implementation
// of the Research Score, the Queue Score, the opportunities, the suggested
// tasks and the search links.

// ---------- Configuration (weights, thresholds, categories) ----------

function defaultResearchConfig() {
  return {
    // Research Score weights, as percentages that sum to 100.
    weights: {
      birthEvent: 15, deathEvent: 15, marriageEvent: 10, parentsLinked: 10, childrenLinked: 5,
      birthLocation: 5, deathLocation: 5, sources: 10, media: 5, profileImage: 5, biography: 5,
      occupation: 3, residence: 3, researchTasks: 4
    },
    // Research Queue Score factors, as points that sum to 100.
    queue: {
      lowResearchScore: 25, favourite: 10, brickWall: 15, missingBirth: 8, missingDeath: 8,
      missingParents: 6, missingSources: 8, missingProfileImage: 3, missingBiography: 3,
      openTasks: 4, highPriority: 6, recentActivity: 2, backlogStatus: 2
    },
    // Extra points for a recorded priority.
    queueBoost: { critical: 15, high: 10, medium: 4, low: 0 },
    // A queue score at or above this is labelled "Research Immediately".
    urgentThreshold: 80,
    // People counted in "What should I research next?".
    nextLimit: 8
  };
}

// Colour bands for the research score ring. The classes live in styles.css so a
// theme can restyle them; nothing here decides a colour.
const researchScoreBands = [
  { max: 25, key: 'red', label: 'Very incomplete' },
  { max: 50, key: 'orange', label: 'Incomplete' },
  { max: 75, key: 'yellow', label: 'Partly complete' },
  { max: 90, key: 'light-green', label: 'Nearly complete' },
  { max: 100, key: 'green', label: 'Complete' }
];

const researchPriorities = ['critical', 'high', 'medium', 'low'];
const researchPriorityLabels = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' };
const researchStatuses = ['backlog', 'in-progress', 'waiting', 'completed', 'brick-wall'];
const researchStatusLabels = {
  backlog: 'Backlog', 'in-progress': 'In Progress', waiting: 'Waiting', completed: 'Completed', 'brick-wall': 'Brick Wall'
};

// The opportunity catalogue, in the order the page lists it. Each entry names
// the group it belongs to and the source event type its search links target.
const researchOpportunityTypes = [
  { id: 'missing-birth', label: 'Missing Birth Events', short: 'Birth updates', group: 'Events', sourceEvent: 'birth', task: 'Find the birth record' },
  { id: 'missing-birth-place', label: 'Missing Birth Locations', short: 'Birth places', group: 'Places', sourceEvent: 'birth', task: 'Find the birth place' },
  { id: 'missing-death', label: 'Missing Death Events', short: 'Death updates', group: 'Events', sourceEvent: 'death', task: 'Find the death record' },
  { id: 'missing-death-place', label: 'Missing Death Locations', short: 'Death places', group: 'Places', sourceEvent: 'death', task: 'Find the death place' },
  { id: 'missing-marriage', label: 'Missing Marriage Events', short: 'Marriages', group: 'Events', sourceEvent: 'marriage', task: 'Find the marriage record' },
  { id: 'missing-parents', label: 'Missing Parents', short: 'Parents', group: 'Relationships', sourceEvent: '', task: 'Identify the parents' },
  { id: 'missing-children', label: 'Missing Children', short: 'Children', group: 'Relationships', sourceEvent: '', task: 'Identify the children' },
  { id: 'missing-sources', label: 'Missing Sources', short: 'Sources', group: 'Evidence', sourceEvent: '', task: 'Attach sources' },
  { id: 'missing-media', label: 'Missing Media', short: 'Media', group: 'Evidence', sourceEvent: '', task: 'Attach documents or photographs' },
  { id: 'missing-profile-image', label: 'Missing Profile Images', short: 'Profile images', group: 'Evidence', sourceEvent: '', task: 'Add a profile image' },
  { id: 'missing-occupation', label: 'Missing Occupations', short: 'Occupations', group: 'Facts', sourceEvent: 'occupation', task: 'Find an occupation' },
  { id: 'missing-biography', label: 'Missing Biographies', short: 'Biographies', group: 'Facts', sourceEvent: '', task: 'Write a short biography' },
  { id: 'missing-residence', label: 'Missing Residence Records', short: 'Residences', group: 'Facts', sourceEvent: 'residence', task: 'Find a residence record' },
  { id: 'missing-burial', label: 'Missing Burial Information', short: 'Burials', group: 'Facts', sourceEvent: 'burial', task: 'Find the burial or cemetery record' },
  { id: 'missing-immigration', label: 'Missing Immigration Events', short: 'Immigration', group: 'Migrations', sourceEvent: 'immigration', task: 'Locate immigration records' },
  { id: 'missing-naturalisation', label: 'Missing Naturalisation Events', short: 'Naturalisation', group: 'Migrations', sourceEvent: 'naturalisation', task: 'Find the naturalisation record' },
  { id: 'missing-census', label: 'Missing Census Records', short: 'Census', group: 'Records', sourceEvent: 'census', task: 'Find a census entry' },
  { id: 'conflicting-facts', label: 'Conflicting Facts', short: 'Conflicts', group: 'Intelligence', sourceEvent: '', task: 'Resolve conflicting facts' },
  { id: 'timeline-gaps', label: 'Timeline Gaps', short: 'Gaps', group: 'Intelligence', sourceEvent: '', task: 'Fill the gap in the timeline' },
  { id: 'research-recommendations', label: 'Research Recommendations', short: 'Recommendations', group: 'Intelligence', sourceEvent: '', task: 'Follow the suggested research' },
  { id: 'missing-military', label: 'Missing Military Service', short: 'Military', group: 'Records', sourceEvent: 'military', task: 'Check for military service' },
  { id: 'missing-probate', label: 'Missing Probate Records', short: 'Probate', group: 'Records', sourceEvent: 'probate', task: 'Look for a will or probate' },
  { id: 'missing-obituary', label: 'Missing Obituaries', short: 'Obituaries', group: 'Records', sourceEvent: 'obituary', task: 'Search newspapers for an obituary' }
];

// Task wording for each opportunity, used by the suggested-task list.
const researchSuggestionMap = {
  'missing-birth': 'Find Birth Record',
  'missing-birth-place': 'Find Birth Location',
  'missing-death': 'Find Death Record',
  'missing-death-place': 'Find Death Location',
  'missing-marriage': 'Find Marriage Record',
  'missing-parents': 'Identify parents',
  'missing-sources': 'Attach sources',
  'missing-census': 'Search census records',
  'missing-immigration': 'Locate immigration record',
  'missing-naturalisation': 'Find naturalisation record',
  'missing-profile-image': 'Add profile image',
  'missing-biography': 'Add biography',
  'missing-occupation': 'Find occupation',
  'missing-residence': 'Find residence records',
  'missing-burial': 'Find burial record',
  'missing-military': 'Check military service',
  'missing-probate': 'Look for probate',
  'missing-obituary': 'Search for an obituary',
  'missing-media': 'Attach a document or photograph'
};

// ---------- Small helpers ----------

function researchClamp(value, min = 0, max = 100) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

// Fresh, unshared copy of the default configuration, merged with anything a
// saved preference supplied. Unknown keys are ignored, so an old record can
// never break the page.
function researchNormalizeConfig(saved) {
  const config = defaultResearchConfig();
  const merge = (target, source) => {
    if (!source || typeof source !== 'object') return target;
    for (const key of Object.keys(target)) {
      const value = Number(source[key]);
      if (Number.isFinite(value) && value >= 0) target[key] = value;
    }
    return target;
  };
  if (saved && typeof saved === 'object') {
    merge(config.weights, saved.weights);
    merge(config.queue, saved.queue);
    merge(config.queueBoost, saved.queueBoost);
    const threshold = Number(saved.urgentThreshold);
    if (Number.isFinite(threshold)) config.urgentThreshold = researchClamp(threshold, 0, 100);
    const limit = Number(saved.nextLimit);
    if (Number.isFinite(limit) && limit > 0) config.nextLimit = Math.min(50, Math.round(limit));
  }
  return config;
}

function researchScoreBand(score) {
  const value = researchClamp(Math.round(Number(score) || 0));
  return researchScoreBands.find((band) => value <= band.max) || researchScoreBands[researchScoreBands.length - 1];
}

/**
 * The first four-digit year in a date string, as a number, or null.
 * @param {string|number|null|undefined} value A GEDCOM date such as "4 MAR 1845".
 * @returns {number|null} The year, or null when no year is recorded.
 */
function researchYear(value) {
  const match = /(\d{4})/.exec(String(value || ''));
  return match ? Number(match[1]) : null;
}

// Text containing at least one letter, so a year alone never counts as a place
// or a biography.
function researchHasText(value) {
  return /[a-z]/i.test(String(value || ''));
}

// Ids are stored without @ signs, matching state.people keys.
function researchCleanId(value) {
  return String(value ?? '').trim().replace(/^@|@$/g, '');
}

// ---------- Living people ----------

// Someone is treated as potentially living when no death is recorded and their
// birth year is within this many years of the current year. Research must not
// assume a death that may not have happened yet; a birth far enough in the past
// is treated as likely deceased, so death research is offered normally.
const researchLivingAgeYears = 90;

// True when no death exists and the birth is recent enough that the person may
// still be alive. `referenceYear` is injectable so tests do not depend on today.
// A person with no birth year is not assumed living: there is no evidence of
// age, so the death checks stay as they were.
function researchIsPotentiallyLiving(facts, referenceYear = new Date().getFullYear()) {
  if (facts?.death || researchHasText(facts?.deathDate)) return false;
  const birthYear = researchYear(facts?.birthDate);
  if (!birthYear) return false;
  return referenceYear - birthYear <= researchLivingAgeYears;
}

// Opportunity categories that make no sense for a person who may still be
// alive: nothing is missing about a death that has not happened yet.
const researchDeathOpportunities = new Set([
  'missing-death', 'missing-death-place', 'missing-burial', 'missing-probate', 'missing-obituary'
]);

// Someone born after this year is very unlikely to have a military service
// record worth chasing (and may not have been old enough to serve), so military
// research is never suggested for them. A birth on or before the year still
// qualifies: 1930 is inside the last conflict, after it is not.
const researchMilitaryLatestBirthYear = 1930;

// True when military service is worth researching for this person: only when a
// birth year is known and it is not after the cutoff. A person with no birth
// year is not assumed to be modern, so the check stays as it was for them.
function researchMilitaryApplies(facts) {
  const birthYear = researchYear(facts?.birthDate);
  if (!birthYear) return true;
  return birthYear <= researchMilitaryLatestBirthYear;
}

// Immigration is only worth suggesting when the person's recorded life crosses a
// border: born in one country and died in another. Someone born and dying in the
// same country was not necessarily an immigrant at all, and someone with no
// death country has no evidence of a move. Same-country or unknown cases are
// skipped, so the opportunity and task do not appear for them. The countries
// come from the person's own recorded places, never from a guess.
function researchImmigrationApplies(facts) {
  const birthCountry = String(facts?.birthCountry || '').trim().toLocaleLowerCase();
  const deathCountry = String(facts?.deathCountry || '').trim().toLocaleLowerCase();
  if (!birthCountry || !deathCountry) return false;
  return birthCountry !== deathCountry;
}

// Score criteria that only apply once a death is recorded or the person is old
// enough that a death is expected. These drop out of the denominator for a
// potentially living person instead of counting as zero.
const researchDeathCriteria = new Set(['deathEvent', 'deathLocation']);

// ---------- Facts ----------

// Everything the scores and opportunities need, read once per person:
//   { personId, sex, events, birth, death, birthPlace, deathPlace,
//     birthCountry, deathCountry, married, parents, children, partners,
//     sources, media, profileImage, biography, occupation, residence, burial,
//     immigration, naturalisation, census, military, probate, obituary }
// `relations` may be supplied from the tree's kinship graph so that large trees
// are not rescanned for every person. `countries` lets the caller opt into place
// to country resolution; the core keeps that as a plain callback so it stays
// testable without the app's place tables.
function researchFacts(person, { relations = null, biography = '', profileImage = null, media = null, countryOf = null } = {}) {
  const events = {};
  for (const event of person?.events || []) {
    if (!event) continue;
    const tag = String(event.type || '').toUpperCase();
    if (!events[tag]) events[tag] = [];
    events[tag].push(event);
  }
  // The first recorded value of one field (the date by default) across the
  // given event tags.
  const firstValue = (tags, field = 'date') => {
    for (const tag of tags || []) {
      for (const event of events[tag] || []) {
        const value = field ? event[field] : '';
        if (value && String(value).trim()) return value;
      }
    }
    return '';
  };
  const hasEvent = (tags) => (tags || []).some((tag) => (events[tag] || []).length > 0);
  const parents = relations ? relations.parents || [] : [];
  const children = relations ? relations.children || [] : [];
  const partners = relations ? relations.partners || [] : [];
  return {
    personId: person?.id || '',
    sex: person?.sex || '',
    events: { ...events },
    birthDate: firstValue(['BIRT']),
    birthPlace: firstValue(['BIRT'], 'place'),
    deathDate: firstValue(['DEAT']),
    deathPlace: firstValue(['DEAT'], 'place'),
    // Resolved only when the caller passes a resolver: it is a text search per place.
    birthCountry: typeof countryOf === 'function' ? countryOf(firstValue(['BIRT'], 'place')) : '',
    deathCountry: typeof countryOf === 'function' ? countryOf(firstValue(['DEAT'], 'place')) : '',
    birth: hasEvent(['BIRT']),
    death: hasEvent(['DEAT']),
    married: hasEvent(['MARR']) || partners.length > 0,
    parents: parents.length,
    children: children.length,
    partners: partners.length,
    sources: person?.sourceIds?.length || 0,
    media: media === null ? (person?.mediaPaths?.length || 0) : media,
    profileImage: Boolean(profileImage),
    biography: researchHasText(biography),
    occupation: hasEvent(['OCCU']),
    residence: hasEvent(['RESI']),
    burial: hasEvent(['BURI', 'CREM']),
    immigration: hasEvent(['IMMI', 'EMIG']),
    naturalisation: hasEvent(['NATU']),
    census: hasEvent(['CENS']),
    military: hasEvent(['MILT']) || (events.EVEN || []).some((event) => /military/i.test(event.detail || '')),
    probate: hasEvent(['PROB', 'WILL']),
    obituary: false
  };
}

// ---------- Scores ----------

// Research Score: profile completeness, 0-100, rounded to a whole percent.
// Returns the score plus the points earned by each criterion, so a page can
// explain the number without recalculating it.
//
// For a potentially living person the death criteria are not applicable: they
// are removed from both the earned points and the total possible points, and the
// remaining criteria are re-normalised, so the score is a true percentage of
// what can be known rather than being dragged down by an absent death.
// `options.referenceYear` lets a test pin the "current year".
function researchScoreFor(facts, config = defaultResearchConfig(), options = {}) {
  const w = config.weights;
  const living = researchIsPotentiallyLiving(facts, options.referenceYear);
  const criteria = {
    birthEvent: w.birthEvent,
    deathEvent: w.deathEvent,
    marriageEvent: w.marriageEvent,
    parentsLinked: w.parentsLinked,
    childrenLinked: w.childrenLinked,
    birthLocation: w.birthLocation,
    deathLocation: w.deathLocation,
    sources: w.sources,
    media: w.media,
    profileImage: w.profileImage,
    biography: w.biography,
    occupation: w.occupation,
    residence: w.residence,
    researchTasks: 0
  };
  const earned = {
    birthEvent: facts.birth ? w.birthEvent : 0,
    deathEvent: facts.death ? w.deathEvent : 0,
    marriageEvent: facts.married ? w.marriageEvent : 0,
    parentsLinked: facts.parents > 0 ? w.parentsLinked : 0,
    childrenLinked: facts.children > 0 ? w.childrenLinked : 0,
    birthLocation: researchHasText(facts.birthPlace) ? w.birthLocation : 0,
    deathLocation: researchHasText(facts.deathPlace) ? w.deathLocation : 0,
    sources: facts.sources > 0 ? w.sources : 0,
    media: facts.media > 0 ? w.media : 0,
    profileImage: facts.profileImage ? w.profileImage : 0,
    biography: facts.biography ? w.biography : 0,
    occupation: facts.occupation ? w.occupation : 0,
    residence: facts.residence ? w.residence : 0,
    researchTasks: 0
  };
  let possible = 0;
  let points = 0;
  for (const key of Object.keys(criteria)) {
    if (living && researchDeathCriteria.has(key)) continue;
    possible += criteria[key];
    points += earned[key];
  }
  const percent = possible > 0 ? (points / possible) * 100 : 0;
  return { score: researchClamp(Math.round(percent)), criteria: earned, possible, earnedPoints: points, living, normalized: living };
}

// Research Queue Score: how soon this person should be researched, 0-100.
// `options` carries what is not in the person record:
//   { config, researchScore, favourite, brickWall, openTasks, priority,
//     recentActivity, status }
function researchQueueScoreFor(facts, options = {}) {
  const config = options.config || defaultResearchConfig();
  const q = config.queue;
  const researchScore = Number.isFinite(options.researchScore)
    ? options.researchScore
    : researchScoreFor(facts, config, { referenceYear: options.referenceYear }).score;
  const status = options.status || 'none';
  const priority = options.priority || '';
  // A person who may still be alive is never pushed up the queue for having no
  // death record: there is nothing to find yet.
  const living = researchIsPotentiallyLiving(facts, options.referenceYear);
  const raw =
    (q.lowResearchScore * (100 - researchScore)) / 100 +
    (options.favourite ? q.favourite : 0) +
    (options.brickWall || status === 'brick-wall' ? q.brickWall : 0) +
    (facts.birth ? 0 : q.missingBirth) +
    (facts.death || living ? 0 : q.missingDeath) +
    (facts.parents > 0 ? 0 : q.missingParents) +
    (facts.sources > 0 ? 0 : q.missingSources) +
    (facts.profileImage ? 0 : q.missingProfileImage) +
    (facts.biography ? 0 : q.missingBiography) +
    (options.openTasks ? q.openTasks : 0) +
    (priority === 'critical' || priority === 'high' ? q.highPriority : 0) +
    (options.recentActivity ? q.recentActivity : 0) +
    (status === 'backlog' || status === 'in-progress' || status === 'waiting' ? q.backlogStatus : 0) +
    (Number(config.queueBoost[priority]) || 0);
  return researchClamp(Math.round(raw));
}

// The instruction the dashboard shows beside a queue score.
function researchPriorityRecommendation(queueScore, threshold = 80) {
  const value = Number(queueScore) || 0;
  if (value >= threshold) return 'Research Immediately';
  if (value >= threshold - 15) return 'Research Soon';
  if (value >= 50) return 'Schedule Research';
  if (value >= 30) return 'Review Later';
  return 'Low Priority';
}

// One line explaining which facts push a person up the queue.
function researchSuggestion(facts, options = {}) {
  if (options.brickWall) return 'Brick wall: needs a research strategy.';
  if (researchIsPotentiallyLiving(facts, options.referenceYear)) {
    return 'Possibly living: death records are not expected, so only the documented facts are checked.';
  }
  const missing = [];
  if (!facts.birth) missing.push('birth event');
  if (!facts.death) missing.push('death event');
  if (!facts.parents) missing.push('parents');
  if (!facts.sources) missing.push('sources');
  if (!facts.profileImage) missing.push('profile image');
  if (!facts.biography) missing.push('biography');
  if (!missing.length) return 'Profile is well documented; look for corroborating records.';
  return `Missing ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? ` and ${missing.length - 3} more` : ''}.`;
}

// ---------- Opportunities ----------

// True when the person matches one opportunity category.
// A potentially living person never matches a death category, and naturalisation
// is only offered when the recorded countries show a move between them.
// `options.referenceYear` lets a test pin the "current year".
function researchMatchesOpportunity(facts, typeId, options = {}) {
  const living = researchIsPotentiallyLiving(facts, options.referenceYear);
  if (living && researchDeathOpportunities.has(typeId)) return false;
  switch (typeId) {
    case 'missing-birth': return !facts.birth;
    case 'missing-birth-place': return !researchHasText(facts.birthPlace);
    case 'missing-death': return !facts.death;
    case 'missing-death-place': return !researchHasText(facts.deathPlace);
    case 'missing-marriage': return !facts.married;
    case 'missing-parents': return facts.parents === 0;
    case 'missing-children': return facts.children === 0;
    case 'missing-sources': return facts.sources === 0;
    case 'missing-media': return facts.media === 0;
    case 'missing-profile-image': return !facts.profileImage;
    case 'missing-occupation': return !facts.occupation;
    case 'missing-biography': return !facts.biography;
    case 'missing-residence': return !facts.residence;
    case 'missing-burial': return !facts.burial;
    case 'missing-immigration': return !facts.immigration && researchImmigrationApplies(facts);
    case 'missing-naturalisation': return !facts.naturalisation && researchNaturalisationApplies(facts);
    case 'missing-census': return !facts.census;
    case 'missing-military': return !facts.military && researchMilitaryApplies(facts);
    case 'missing-probate': return !facts.probate;
    // GEDCOM has no obituary event, so anyone without burial information is a
    // candidate for an obituary search.
    case 'missing-obituary': return !facts.obituary && !facts.burial;
    // Research intelligence, answered from the cached analytics rather than facts.
    // Guarded: these read the open tree, which a pure facts-only caller may not have.
    case 'conflicting-facts':
    case 'timeline-gaps':
    case 'research-recommendations': {
      if (typeof state === 'undefined' || !facts?.personId) return false;
      if (typeId === 'conflicting-facts') return typeof conflictsFor === 'function' && conflictsFor(facts.personId).length > 0;
      if (typeId === 'timeline-gaps') return typeof gapsFor === 'function' && gapsFor(facts.personId).length > 0;
      return typeof recommendationsFor === 'function' && recommendationsFor(facts.personId).length > 0;
    }
    default: return false;
  }
}

// Naturalisation is only worth suggesting for someone recorded as moving
// between countries: born in one, died in another. Most immigrants never
// naturalised, so the bare absence of a NATU record is not a research gap. The
// countries come from the person's own recorded places (facts.birthCountry and
// facts.deathCountry), never from a guess.
function researchNaturalisationApplies(facts) {
  const birthCountry = String(facts?.birthCountry || '').trim().toLocaleLowerCase();
  const deathCountry = String(facts?.deathCountry || '').trim().toLocaleLowerCase();
  if (!birthCountry || !deathCountry) return false;
  return birthCountry !== deathCountry;
}

// Suggested tasks for a person entering the backlog: one task per missing
// area, most important first, at most `limit`. A potentially living person gets
// no death-related suggestions, and every task carries a stable id so the
// workspace can accept them one at a time.
function researchSuggestedTasks(facts, { limit = 6, brickWall = false, referenceYear } = {}) {
  const tasks = [];
  for (const type of researchOpportunityTypes) {
    if (!researchMatchesOpportunity(facts, type.id, { referenceYear })) continue;
    const label = researchSuggestionMap[type.id];
    if (!label) continue;
    // The task carries what is missing, what to do about it and which event
    // editor (if any) is the relevant place to look.
    tasks.push({
      id: type.id,
      label,
      opportunity: type.id,
      detail: type.task || '',
      eventType: type.sourceEvent || ''
    });
    if (tasks.length >= limit) break;
  }
  if (brickWall && !tasks.length) {
    tasks.push({
      id: 'brick-wall',
      label: 'Write a research strategy',
      opportunity: '',
      detail: 'Record what has been tried, what evidence is still missing and where to search next.',
      eventType: ''
    });
  }
  return tasks;
}

// Recently born, recently died or still living: these are the people where new
// records are most likely to appear.
function researchIsRecent(facts, referenceYear = new Date().getFullYear()) {
  const birth = researchYear(facts.birthDate);
  const death = researchYear(facts.deathDate);
  if (death && referenceYear - death <= 30) return true;
  if (birth && referenceYear - birth <= 110 && !death) return true;
  return false;
}

// ---------- Search URLs and source recommendations ----------

// Fills a source's url template from a search context. An empty placeholder is
// replaced with nothing; separators left dangling by that are tidied, and when
// no value at all was available an empty string is returned so the caller can
// fall back to the source's plain url.
function researchFillUrlTemplate(template, context = {}) {
  const values = {};
  for (const [key, value] of Object.entries(context || {})) values[key.toUpperCase()] = String(value ?? '').trim();
  const used = new Set();
  const filled = String(template || '').replace(/\{([A-Z]+)\}/g, (match, key) => {
    const value = values[key] || '';
    if (value) used.add(key);
    return value;
  });
  if (!used.size) return '';
  return filled
    .replace(/\?&/g, '?')
    .replace(/&&+/g, '&')
    .replace(/[?&]$/, '');
}

// The search context for one person: name parts, years and the country/place
// to search in. Empty values simply drop out of the generated URL.
function researchSearchContext(facts, person = {}, country = '') {
  const given = String(person?.givenName || '').trim();
  const surname = String(person?.surname || '').trim();
  const fullName = [given, surname].filter(Boolean).join(' ') || String(person && person.name || '').trim();
  const birthYear = researchYear(facts && facts.birthDate) || '';
  const deathYear = researchYear(facts && facts.deathDate) || '';
  return {
    FIRSTNAME: given,
    SURNAME: surname,
    GIVEN: given,
    FULLNAME: fullName,
    BIRTHYEAR: birthYear,
    DEATHYEAR: deathYear,
    YEAR: birthYear || deathYear,
    PLACE: String((facts && facts.birthPlace) || country || '').trim(),
    COUNTRY: country
  };
}

// The launch URL for one source: its search template filled from the context,
// or its plain url when nothing could be filled in.
function researchSourceUrl(source, context = {}) {
  if (!source) return '';
  return researchFillUrlTemplate(source.searchUrl, context) || source.url || '';
}

// Sources ranked for one person: a country match first, then an event-type
// match, then priority. A source disabled in the library never appears, and a
// country-specific source is dropped for a person from another country.
function researchRecommendSources(person, facts, { sources = [], country = '', eventType = '', disabled = [], limit = 6 } = {}) {
  const isDisabled = new Set(disabled.map((id) => String(id).toLowerCase()));
  const wantedCountry = String(country || '').trim().toLowerCase();
  const wantedEvent = String(eventType || '').trim().toLowerCase();
  const scored = [];
  for (const source of sources) {
    if (!source || !source.id || isDisabled.has(String(source.id).toLowerCase())) continue;
    const countries = (source.countries || []).map((entry) => String(entry).toLowerCase());
    const global = countries.includes('global');
    const countryMatch = Boolean(wantedCountry) && countries.includes(wantedCountry);
    if (wantedCountry && !countryMatch && !global) continue;
    const events = (source.eventTypes || []).map((entry) => String(entry).toLowerCase());
    const eventMatch = Boolean(wantedEvent) && events.includes(wantedEvent);
    if (wantedEvent && !eventMatch && !events.includes('all') && !(wantedEvent === 'obituary' && events.includes('death'))) continue;
    const rank = (countryMatch ? 300 : 0) + (eventMatch ? 200 : 0) + (Number(source.priority) || 0) + (global ? 10 : 0);
    scored.push({ source, rank });
  }
  scored.sort((left, right) => right.rank - left.rank || String(left.source.name).localeCompare(String(right.source.name)));
  return scored.slice(0, limit).map((entry) => entry.source);
}

// Reads the source catalogue from the page. Data-driven: a missing file simply
// yields no sources, and nothing else assumes one exists.
function researchSourceCatalogue() {
  const catalogue = window.KINSHIP_RESEARCH_SOURCES;
  const list = Array.isArray(catalogue?.sources) ? catalogue.sources : [];
  return list.filter((source) => source && typeof source.id === 'string' && typeof source.name === 'string');
}

// The country a person should be searched in, taken from the recorded places
// through the app's own flag alias table.
function researchCountryForFacts(facts) {
  const birth = typeof countryFlagForPlace === 'function' ? countryFlagForPlace(facts.birthPlace) : null;
  const death = typeof countryFlagForPlace === 'function' ? countryFlagForPlace(facts.deathPlace) : null;
  return birth?.country || death?.country || '';
}
