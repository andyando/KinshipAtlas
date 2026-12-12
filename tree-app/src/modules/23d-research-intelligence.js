// ---------------------------------------------------------------------------
// 23d. Research intelligence (conflicts, timeline gaps, recommendations)
// ---------------------------------------------------------------------------
// All three read the cached analytics from 23c. Nothing here walks a person's
// events itself, so adding a fourth consumer later costs nothing extra.
//
// These produce plain data. Rendering lives in the Research Centre and the person
// record; this module never touches the DOM.

// Conflict statuses a user can set. Stored per conflict key, per GEDCOM.
// 'investigating' sits between open and resolved: the user has acknowledged the
// finding and is working on it, so it should not count as untouched work.
const conflictStatuses = ['open', 'investigating', 'resolved', 'ignored'];
const conflictStorageKey = 'kinship-atlas:conflict-status:v2';

// A gap shorter than this is normal life, not a research gap.
const defaultGapThresholdYears = 80;
const gapThresholdStorageKey = 'kinship-atlas:timeline-gap-threshold:v1';
let gapThresholdTree = '';
let gapThresholdValue = defaultGapThresholdYears;
const gapCandidateCache = new WeakMap();

function researchGapThreshold() {
  const tree = conflictTreeKey();
  if (gapThresholdTree !== tree) {
    const value = readSelection(gapThresholdStorageKey)?.trees?.[tree];
    gapThresholdValue = defaultGapThresholdYears;
    if (value !== undefined) {
      if (Number.isInteger(value) && value >= 1 && value <= 200) gapThresholdValue = value;
      else showToast('The saved timeline gap threshold is invalid; using 80 years.');
    }
    gapThresholdTree = tree;
  }
  return gapThresholdValue;
}

function researchGapThresholdSet(years) {
  if (!Number.isInteger(years) || years < 1 || years > 200) {
    showToast('Choose a timeline gap threshold between 1 and 200 years.');
    return false;
  }
  try {
    const saved = readSelection(gapThresholdStorageKey);
    const trees = { ...(saved?.trees || {}), [conflictTreeKey()]: years };
    if (storeSelection(gapThresholdStorageKey, { version: 1, trees }) === false) throw new Error('Preferences could not be saved.');
    gapThresholdTree = conflictTreeKey();
    gapThresholdValue = years;
    researchSummaryInvalidate('gap-threshold');
    return true;
  } catch (error) {
    console.error('Unable to save the timeline gap threshold.', error);
    showToast('Unable to save the timeline gap threshold. The previous value has been kept.');
    return false;
  }
}

let conflictStatusLoadedKey = '';
let conflictStatusMap = new Map();   // findingKey -> { status, updatedDate, updatedByAction }

function conflictTreeKey() {
  return state.fileName || '(no tree)';
}

function conflictStatusLoad() {
  const key = conflictTreeKey();
  if (conflictStatusLoadedKey === key) return conflictStatusMap;
  conflictStatusLoadedKey = key;
  conflictStatusMap = new Map();
  let saved = null;
  try { saved = readSelection(conflictStorageKey); } catch (error) {
    conflictStatusLoadedKey = '';
    showToast('Unable to load conflict statuses.');
    throw error;
  }
  const trees = saved && typeof saved === 'object' && saved.trees && typeof saved.trees === 'object' ? saved.trees : {};
  const rows = trees[key] && typeof trees[key] === 'object' ? trees[key] : {};
  for (const [id, value] of Object.entries(rows)) {
    // v1 stored a bare status string; v2 stores an object. Accept both so an
    // existing selections file keeps working.
    const status = typeof value === 'string' ? value : value?.status;
    if (!conflictStatuses.includes(status)) continue;
    conflictStatusMap.set(id, {
      status,
      updatedDate: (typeof value === 'object' && value?.updatedDate) || '',
      updatedByAction: (typeof value === 'object' && value?.updatedByAction) || ''
    });
  }
  return conflictStatusMap;
}

function conflictStatusSave() {
  try {
    const saved = readSelection(conflictStorageKey);
    const trees = saved && typeof saved === 'object' && saved.trees && typeof saved.trees === 'object' ? { ...saved.trees } : {};
    trees[conflictTreeKey()] = Object.fromEntries(conflictStatusMap);
    if (storeSelection(conflictStorageKey, { version: 2, trees }) !== false) return true;
  } catch (error) {
    console.error('Unable to save conflict statuses.', error);
  }
  showToast('Unable to save conflict statuses. The previous status has been kept.');
  return false;
}

function conflictStatusOf(findingId) {
  return conflictStatusLoad().get(findingId)?.status || 'open';
}

// Sets a status with its audit fields. 'open' removes the record entirely, so a
// reopened finding behaves exactly like one never touched.
function conflictStatusSet(findingId, status, action = '') {
  conflictStatusLoad();
  if (!conflictStatuses.includes(status)) throw new Error('Choose a valid conflict status.');
  const previous = new Map(conflictStatusMap);
  if (status === 'open') conflictStatusMap.delete(findingId);
  else conflictStatusMap.set(findingId, {
    status,
    updatedDate: new Date().toISOString(),
    updatedByAction: action || status
  });
  if (!conflictStatusSave()) { conflictStatusMap = previous; return false; }
  if (typeof researchSummaryInvalidate === 'function') researchSummaryInvalidate('finding-status', findingId.split(':')[0]);
  return true;
}

// A conflict id must survive a reload: it is derived from the person and the fact
// key, not from a position, so re-ordering events does not resurrect a resolved one.
function conflictId(personId, key, values) {
  const stamp = values.map((value) => String(value).trim().toLocaleLowerCase()).sort().join('|');
  return `${personId}:${key}:${stamp}`.slice(0, 300);
}

// Which facts can contradict each other, and how two values are compared.
// Only facts with a real, checkable value take part; an empty value is never a
// conflict, which is what keeps false positives down.
const conflictRules = [
  { key: 'birth', label: 'Birth date', field: 'date', normalize: (value) => analyticsYear(value) },
  { key: 'birth', label: 'Birth place', field: 'place', normalize: (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() },
  { key: 'death', label: 'Death date', field: 'date', normalize: (value) => analyticsYear(value) },
  { key: 'death', label: 'Death place', field: 'place', normalize: (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() },
  { key: 'marriage', label: 'Marriage date', field: 'date', normalize: (value) => analyticsYear(value) },
  { key: 'marriage', label: 'Marriage place', field: 'place', normalize: (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() },
  { key: 'education', label: 'Education', field: 'value', normalize: (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() },
  { key: 'custom', label: 'Custom event', field: 'value', normalize: (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() }
];

// Every unresolved conflict for one person, from cached analytics.
// 'resolved' and 'ignored' findings are hidden; 'investigating' stays visible
// because the user is still working on it.
const conflictHiddenStatuses = ['resolved', 'ignored'];

const conflictCandidateCache = new WeakMap();
const normalizeConflictText = (value) => String(value || '').normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function buildConflictCandidates(analysis) {
  const conflicts = [];
  for (const rule of conflictRules) {
    const facts = analysis.eventsByType.get(rule.key) || [];
    if (facts.length < 2) continue;
    // Group by the normalised value; two different non-empty values are a conflict.
    const contexts = new Map();
    for (const fact of facts) {
      const context = rule.key === 'marriage' ? fact.familyId || fact.spouseId || fact.year || 'undated'
        : ['education', 'custom'].includes(rule.key)
          ? `${rule.key === 'custom' ? normalizeConflictText(fact.detail) : ''}:${normalizeConflictText(fact.date)}:${normalizeConflictText(fact.place)}`
          : '';
      if (['education', 'custom'].includes(rule.key) && !fact.year) continue;
      if (!contexts.has(context)) contexts.set(context, new Map());
      const groups = contexts.get(context);
      const raw = fact[rule.field] || '';
      const range = rule.field === 'date' ? analyticsDateRange(raw) : null;
      const normalized = rule.field === 'date' ? range && `${range.from}:${range.to}` : normalizeConflictText(raw);
      if (!normalized) continue;
      if (!groups.has(normalized)) groups.set(normalized, { normalized, range, raw, facts: [] });
      groups.get(normalized).facts.push(fact);
    }
    for (const [context, groups] of contexts) {
    if (groups.size < 2) continue;
    const values = [...groups.values()];
    const disjoint = values.some((left, index) => values.slice(index + 1).some((right) =>
      rule.field === 'date' ? left.range.to < right.range.from || right.range.to < left.range.from
        : rule.field === 'place' ? !left.normalized.startsWith(`${right.normalized} `) && !right.normalized.startsWith(`${left.normalized} `)
          && !left.normalized.endsWith(` ${right.normalized}`) && !right.normalized.endsWith(` ${left.normalized}`)
          : true));
    if (!disjoint) continue;
    const id = conflictId(analysis.personId, `${rule.key}:${rule.field}${context ? `:${context}` : ''}`, values.map((group) => group.raw));
    conflicts.push({
      id,
      findingType: 'conflict',
      personId: analysis.personId,
      personName: analysis.personName,
      type: rule.key,
      label: rule.label,
      severity: 'high',
      origin: 'conflict',
      values: values.map((group) => ({
        value: group.raw,
        count: group.facts.length,
        sources: [...new Set(group.facts.flatMap((fact) => fact.sources || []))],
        events: group.facts.map((fact) => ({ type: fact.type, date: fact.date, place: fact.place, ordinal: fact.ordinal, familyId: fact.familyId }))
      })),
      status: 'open'
    });
    }
  }
  return conflicts;
}

function conflictsFor(personOrId, { includeClosed = false } = {}) {
  const analysis = researchAnalytics(personOrId);
  if (!analysis) return [];
  if (!conflictCandidateCache.has(analysis)) conflictCandidateCache.set(analysis, buildConflictCandidates(analysis));
  return conflictCandidateCache.get(analysis).map((conflict) => ({ ...conflict, status: conflictStatusOf(conflict.id) }))
    .filter((conflict) => includeClosed || !conflictHiddenStatuses.includes(conflict.status));
}

// Severity bands for a timeline gap. A 15-year gap is a normal stretch of adult
// life; 40 years is almost certainly missing records.
function gapSeverityFor(years) {
  if (years >= 40) return 'high';
  if (years >= 25) return 'medium';
  return 'low';
}

const gapSeverityLabels = { high: 'High', medium: 'Medium', low: 'Low' };
const gapSeverityIcons = { high: '🔴', medium: '🟠', low: '🟡' };
// Sort order for the three bands, highest first.
const gapSeverityRank = { high: 3, medium: 2, low: 1 };

// The timeline gaps for one person, using the analytics timeline.
function buildGapCandidates(analysis, threshold) {
  const deaths = (analysis.eventsByType.get('death') || []).map((fact) => fact.dateRange?.to).filter(Number.isFinite);
  const deathLimit = deaths.length ? Math.max(...deaths) : Infinity;
  const timeline = analysis.timeline.filter((fact) => fact.dateRange && Number.isFinite(fact.dateRange.from)
    && Number.isFinite(fact.dateRange.to) && fact.dateRange.from <= deathLimit
    && !['burial', 'cremation', 'probate'].includes(fact.key));
  const gaps = [];
  let previous = timeline[0];
  for (let index = 1; index < timeline.length; index += 1) {
    const current = timeline[index];
    const fromYear = new Date(previous.dateRange.to).getUTCFullYear();
    const toYear = new Date(current.dateRange.from).getUTCFullYear();
    const length = toYear - fromYear;
    if (length < threshold) {
      if (current.dateRange.to >= previous.dateRange.to) previous = current;
      continue;
    }
    const severity = gapSeverityFor(length);
    const id = `${analysis.personId}:gap:${fromYear}-${toYear}:${previous.key}-${current.key}`.slice(0, 300);
    gaps.push({
      id,
      findingType: 'gap',
      personId: analysis.personId,
      personName: analysis.personName,
      years: length,
      severity,
      origin: 'gap',
      country: analysis.birth?.country || analysis.death?.country || '',
      birthYear: analysis.birth?.year || null,
      from: { year: fromYear, type: previous.type, label: previous.key, place: previous.place, sources: previous.sources },
      to: { year: toYear, type: current.type, label: current.key, place: current.place, sources: current.sources },
      // What a researcher would look for in a gap of that length.
      suggestions: gapSuggestions(length),
      status: 'open'
    });
    previous = current;
  }
  return gaps;
}

function gapsFor(personOrId, threshold = researchGapThreshold()) {
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 200) throw new Error('Timeline gap threshold must be between 1 and 200 years.');
  const analysis = researchAnalytics(personOrId);
  if (!analysis) return [];
  let cached = gapCandidateCache.get(analysis);
  if (!cached || cached.threshold !== threshold) {
    cached = { threshold, rows: buildGapCandidates(analysis, threshold) };
    gapCandidateCache.set(analysis, cached);
  }
  return cached.rows.map((gap) => ({ ...gap, status: conflictStatusOf(gap.id) }));
}

// Which record types are worth trying for a gap of a given length. Longer gaps
// suggest more, and travel is only suggested once a gap is long enough to contain
// a journey worth documenting.
function gapSuggestions(years) {
  const base = ['Education', 'Occupation', 'Residence'];
  if (years >= 10) base.push('Military');
  if (years >= 15) base.push('Immigration', 'Travel');
  if (years >= 20) base.push('Newspapers', 'Government Records');
  return base;
}

// Country-aware research guidance. Keyed by a lower-case country fragment so
// "England", "United Kingdom" and "Scotland" all reach the UK guide.
const countryResearchGuides = [
  { match: /germany|deutschland|prussia|preussen/, label: 'Germany', recordTypes: ['Church Books', 'Civil Registration', 'Address Books', 'Military Records'], sources: ['Archives Portal Europe', 'FamilySearch'] },
  { match: /australia|new south wales|victoria|queensland|tasmania|south australia|western australia/, label: 'Australia', recordTypes: ['Birth Death Marriage Index', 'Electoral Rolls', 'Trove', 'National Archives'], sources: ['Trove', 'National Archives', 'State Archives'] },
  { match: /england|scotland|wales|united kingdom|ireland/, label: 'United Kingdom', recordTypes: ['Census', 'GRO', 'Parish Registers'], sources: ['FindMyPast', 'British Newspaper Archive', 'FamilySearch'] },
  { match: /new zealand/, label: 'New Zealand', recordTypes: ['Birth Death Marriage Index', 'Electoral Rolls', 'Papers Past'], sources: ['FamilySearch', 'Archives New Zealand'] },
  { match: /canada/, label: 'Canada', recordTypes: ['Census', 'Civil Registration', 'Land Records'], sources: ['FamilySearch', 'Library and Archives Canada'] },
  { match: /united states|usa/, label: 'United States', recordTypes: ['Census', 'Vital Records', 'Military Pensions', 'Newspapers'], sources: ['FamilySearch', 'FindMyPast'] }
];

function countryGuideFor(country) {
  const text = String(country || '').toLocaleLowerCase();
  if (!text) return null;
  return countryResearchGuides.find((guide) => guide.match.test(text)) || null;
}

// Research Difficulty: how hard this person is to research next, from what is
// already known. Deliberately independent of confidence and of the queue score.
//   easy     - birth and death both dated and placed
//   moderate - one of the two is incomplete
//   difficult- sparse data to work from
function researchDifficultyFor(analysis) {
  if (!analysis) return 'difficult';
  const birthKnown = Boolean(analysis.birth?.year && analysis.birth?.place);
  const deathKnown = Boolean(analysis.death?.year && analysis.death?.place);
  if (birthKnown && deathKnown) return 'easy';
  if (analysis.eventCount === 0) return 'difficult';
  if (birthKnown || deathKnown || analysis.eventCount >= 3) return 'moderate';
  return 'difficult';
}

const researchDifficultyLabels = { easy: 'Easy', moderate: 'Moderate', difficult: 'Difficult' };

// Recommendations from country movement, military service and source coverage.
// These are suggestions only and never touch the Research Score or the Queue
// Score. Each carries an id so it can be suppressed or queued like any finding.
const recommendationCache = new WeakMap();
const recommendationRevisions = new Map();
let recommendationCatalogue = null;
let recommendationSourceList = [];
let recommendationSourcesDirty = true;
let recommendationSourceRevision = 0;
let recommendationHistoricalRevision = 0;
let recommendationSourceSignature = '';
const recommendationSourceQueries = new Map();

function researchIntelligenceSourcesChanged(signature) {
  if (signature === recommendationSourceSignature) return;
  recommendationSourceSignature = signature;
  recommendationSourceRevision += 1;
  recommendationSourcesDirty = true;
  recommendationSourceQueries.clear();
  researchSummaryInvalidate('source-library');
}

function researchIntelligenceResearchChanged(personId) {
  recommendationRevisions.set(personId, (recommendationRevisions.get(personId) || 0) + 1);
  researchSummaryInvalidate('journal-or-hypothesis', personId);
}

function researchIntelligenceHistoricalChanged(personId) {
  if (personId) researchIntelligenceResearchChanged(personId);
  else {
    recommendationHistoricalRevision += 1;
    researchSummaryInvalidate('historical-events');
  }
}

function recommendationSources(country, eventType) {
  const catalogue = window.KINSHIP_RESEARCH_SOURCES;
  if (recommendationSourcesDirty || recommendationCatalogue !== catalogue) {
    recommendationCatalogue = catalogue;
    recommendationSourceList = (typeof researchSources === 'function' ? researchSources() : researchSourceCatalogue())
      .filter((source) => !source.disabled);
    recommendationSourcesDirty = false;
    recommendationSourceQueries.clear();
  }
  const key = `${country.toLocaleLowerCase()}:${eventType}`;
  if (!recommendationSourceQueries.has(key)) {
    const sources = researchRecommendSources(null, {}, { sources: recommendationSourceList, country, eventType });
    recommendationSourceQueries.set(key, sources.map((source) => ({ id: source.id, name: source.name, url: source.url })));
    if (recommendationSourceQueries.size > 256) recommendationSourceQueries.delete(recommendationSourceQueries.keys().next().value);
  }
  return recommendationSourceQueries.get(key);
}

function recommendationCountry(fact) {
  if (!fact) return '';
  const flag = typeof countryFlagForPlace === 'function' ? countryFlagForPlace(fact.place) : null;
  const country = flag?.country || fact.country || '';
  if (country === 'Ireland') return country;
  const guide = countryGuideFor(country);
  return guide?.label || (flag ? country : '');
}

function buildRecommendations(analysis, inputs) {
  const recommendations = [];
  const birthCountry = recommendationCountry(analysis.birth);
  const deathCountry = recommendationCountry(analysis.death);
  const hasMilitary = (analysis.eventsByType.get('military') || []).length > 0;
  const hasImmigration = (analysis.eventsByType.get('immigration') || []).length > 0
    || (analysis.eventsByType.get('emigration') || []).length > 0;
  const difficulty = researchDifficultyFor(analysis);
  const push = (entry) => recommendations.push({
    findingType: 'recommendation',
    origin: 'recommendation',
    severity: difficulty === 'easy' ? 'low' : difficulty === 'moderate' ? 'medium' : 'high',
    difficulty,
    country: birthCountry || deathCountry || '',
    birthYear: analysis.birth?.year || null,
    personId: analysis.personId,
    personName: analysis.personName,
    status: 'open',
    ...entry
  });

  if (birthCountry && deathCountry && birthCountry !== deathCountry) {
    const from = countryGuideFor(birthCountry);
    const to = countryGuideFor(deathCountry);
    push({
      id: `${analysis.personId}:migration`,
      title: `Migration from ${analysis.birth.country || birthCountry} to ${analysis.death.country || deathCountry}`,
      reason: `Recorded birth and death places are in ${birthCountry} and ${deathCountry}; investigate whether and when a move occurred.`,
      country: deathCountry, countries: [birthCountry, deathCountry],
      recordTypes: [...new Set(['Passenger Lists', 'Immigration', 'Naturalisation', 'Probate', 'Newspapers', ...(to?.recordTypes || [])])],
      sources: [...new Set(['FamilySearch', 'FindMyPast', 'National Archives', 'Trove', ...(from?.sources || []), ...(to?.sources || [])])]
    });
  }
  if (hasMilitary) {
    push({
      id: `${analysis.personId}:military`,
      title: 'Military service records',
      reason: 'A military event is recorded; service files often name next of kin and birthplace.',
      recordTypes: ['Military Archives', 'War Records', 'Newspapers'],
      sources: ['National Archives', 'FindMyPast', 'British Newspaper Archive']
    });
  }
  if (birthCountry && !hasImmigration && !analysis.eventsByType.has('naturalisation') && deathCountry && birthCountry !== deathCountry) {
    push({
      id: `${analysis.personId}:naturalisation`,
      title: 'Naturalisation and citizenship',
      reason: 'Birth and death places suggest a possible move, but no immigration or emigration event is recorded.',
      country: deathCountry,
      recordTypes: ['Naturalisation', 'Passenger Lists'],
      sources: ['National Archives', 'FamilySearch']
    });
  }
  if (!analysis.hasSources && analysis.eventCount > 0) {
    push({
      id: `${analysis.personId}:sources`,
      title: 'Attach sources to existing facts',
      reason: 'This person has recorded events but nothing cites a source.',
      recordTypes: ['Civil Registration', 'Census', 'Parish Registers'],
      sources: ['FamilySearch', 'FindMyPast', 'State Archives']
    });
  }
  const uncited = analysis.normalizedFacts.filter((fact) => !fact.sources.length);
  if (analysis.hasSources && uncited.length) push({
    id: `${analysis.personId}:event-citations`, title: 'Cite individual events',
    reason: `${uncited.length} events have no event-level citations; person-level citations may already cover them.`,
    recordTypes: ['Civil Registration', 'Census', 'Parish Registers']
  });
  if (inputs.gaps.length) push({
    id: `${analysis.personId}:timeline-records`, title: 'Fill timeline gaps',
    reason: `${inputs.gaps.length} timeline gaps are at least ${inputs.threshold} years; the longest is ${Math.max(...inputs.gaps.map((gap) => gap.years))} years.`,
    recordTypes: [...new Set(inputs.gaps.flatMap((gap) => gap.suggestions))]
  });
  const occupations = analysis.eventsByType.get('occupation') || [];
  if (occupations.length) push({
    id: `${analysis.personId}:occupation-records`, title: 'Occupation and directory records',
    reason: `${occupations.length} occupational events are recorded; directories and employment records may add dates and places.`,
    recordTypes: ['Directories', 'Employment Records', 'Trade Records', 'Newspapers']
  });
  const journeys = ['immigration', 'emigration', 'travel'].flatMap((type) => analysis.eventsByType.get(type) || []);
  if (journeys.length && !(birthCountry && deathCountry && birthCountry !== deathCountry)) push({
    id: `${analysis.personId}:journey-records`, title: 'Document recorded journeys',
    reason: `${journeys.length} immigration, emigration or travel events are recorded.`,
    recordTypes: ['Passenger Lists', 'Immigration', 'Naturalisation']
  });
  const openHypotheses = inputs.hypotheses.filter((hypothesis) => !['verified', 'rejected'].includes(hypothesis.status));
  if (openHypotheses.length) push({
    id: `${analysis.personId}:hypothesis-evidence`, title: 'Test open hypotheses',
    reason: `${openHypotheses.length} open hypotheses need supporting and contradictory evidence reviewed; suggestions are not conclusions.`,
    recordTypes: ['Civil Registration', 'Census', 'Newspapers']
  });
  if (inputs.journal.length) push({
    id: `${analysis.personId}:journal-review`, title: 'Review previous research before repeating searches',
    reason: `${inputs.journal.length} journal entries are available. Check recorded search coverage and unresolved questions first.`,
    recordTypes: ['Research Journal', 'Source Citations']
  });
  // Country guidance even when nothing else applies: knowing where to look is the
  // most useful thing to say about a bare record.
  const guide = countryGuideFor(birthCountry || deathCountry);
  if (guide && recommendations.length === 0) {
    push({
      id: `${analysis.personId}:country`,
      title: `${guide.label} records`,
      reason: `Search the ${guide.label} collections for this person.`,
      recordTypes: guide.recordTypes,
      sources: guide.sources
    });
  }
  return recommendations.map((entry) => {
    const historicalRules = [
      { pattern: /:military$/, impacts: /military|war/i, records: ['Military Archives', 'War Records'] },
      { pattern: /:(?:migration|naturalisation|journey-records)$/, impacts: /migration|settlement/i, records: ['Passenger Lists', 'Immigration'] },
      { pattern: /:occupation-records$/, impacts: /occupation|economic|industrial/i, records: ['Employment Records', 'Newspapers'] }
    ];
    const rule = historicalRules.find((candidate) => candidate.pattern.test(entry.id));
    const context = rule ? (inputs.historicalContext || []).filter(({ event }) =>
      rule.impacts.test([event.category, ...(event.impactTypes || [])].join(' '))) : [];
    if (context.length) {
      entry.reason += ` Approved historical context: ${context.map(({ event }) => event.title).join(', ')}. These are research leads, not evidence of personal impact.`;
      entry.recordTypes = [...new Set([...(entry.recordTypes || []), ...rule.records])];
    }
    const eventType = /military/.test(entry.id) ? 'military' : /migration|naturalisation|journey/.test(entry.id) ? 'immigration'
      : /occupation/.test(entry.id) ? 'occupation' : 'census';
    const suggestedSources = entry.id.endsWith(':journal-review') ? []
      : [...new Map((entry.countries || [entry.country]).flatMap((country) => recommendationSources(country, eventType))
        .map((source) => [source.id, source])).values()];
    return { ...entry, sources: suggestedSources.map((source) => source.name), suggestedSources };
  });
}

function recommendationsFor(personOrId) {
  const analysis = researchAnalytics(personOrId);
  if (!analysis) return [];
  const revision = recommendationRevisions.get(analysis.personId) || 0;
  const threshold = researchGapThreshold();
  const catalogue = window.KINSHIP_RESEARCH_SOURCES;
  let cached = recommendationCache.get(analysis);
  if (!cached || cached.revision !== revision || cached.threshold !== threshold || cached.catalogue !== catalogue
      || cached.sourceRevision !== recommendationSourceRevision || cached.historicalRevision !== recommendationHistoricalRevision) {
    const inputs = {
      ...analysis.recommendationInputs, threshold,
      gaps: gapsFor(analysis.personId, threshold),
      journal: journalEntries(analysis.personId), hypotheses: hypothesesFor(analysis.personId),
      historicalContext: typeof historicalApprovedContext === 'function' ? historicalApprovedContext(analysis.personId) : []
    };
    cached = { revision, threshold, catalogue, sourceRevision: recommendationSourceRevision,
      historicalRevision: recommendationHistoricalRevision, rows: buildRecommendations(analysis, inputs) };
    recommendationCache.set(analysis, cached);
  }
  return cached.rows.map((row) => ({ ...row, status: conflictStatusOf(row.id) }));
}

// Research Confidence: how reliable and complete a person's profile is, 0-100.
// This is NOT the Research Score and NOT the Queue Score; it answers a different
// question ("can I trust this profile?") and never feeds either of them.
// Reads the analytics cache only - it never walks GEDCOM events itself.
const confidenceWeights = {
  birthDate: 10, birthPlace: 10, deathDate: 10, deathPlace: 10,
  parents: 10, spouse: 5, children: 5,
  sources: 20, media: 5,
  noConflicts: 10, noMajorGaps: 15
};

function confidenceBandFor(score) {
  if (score >= 90) return { id: 'high', label: 'High Confidence' };
  if (score >= 70) return { id: 'good', label: 'Good Confidence' };
  if (score >= 50) return { id: 'moderate', label: 'Moderate Confidence' };
  return { id: 'low', label: 'Needs Research' };
}

// `options.person` supplies relationship counts, which the analytics engine does
// not model. `options.conflictCount` and `options.majorGaps` let a caller that has
// already computed those avoid repeating the work.
function researchConfidenceFor(personOrId, options = {}) {
  const analysis = typeof researchAnalytics === 'function' ? researchAnalytics(personOrId) : null;
  if (!analysis) return null;
  const person = options.person || (typeof state !== 'undefined' ? state.people.get(analysis.personId) : null);
  const w = confidenceWeights;
  const conflictCount = Number.isFinite(options.conflictCount) ? options.conflictCount : conflictsFor(analysis.personId).length;
  const majorGaps = Number.isFinite(options.majorGaps)
    ? options.majorGaps
    : gapsFor(analysis.personId).filter((gap) => gap.severity === 'high').length;
  const criteria = {
    birthDate: analysis.birth?.year ? w.birthDate : 0,
    birthPlace: analysis.birth?.place ? w.birthPlace : 0,
    deathDate: analysis.death?.year ? w.deathDate : 0,
    deathPlace: analysis.death?.place ? w.deathPlace : 0,
    parents: (person?.parentFamilyIds || []).length > 0 ? w.parents : 0,
    spouse: (person?.spouseFamilyIds || []).length > 0 ? w.spouse : 0,
    children: (person?.childFamilyIds || []).length > 0 || (person?.childrenIds || []).length > 0 ? w.children : 0,
    sources: analysis.hasSources ? w.sources : 0,
    media: analysis.hasMedia ? w.media : 0,
    noConflicts: conflictCount === 0 ? w.noConflicts : 0,
    noMajorGaps: majorGaps === 0 ? w.noMajorGaps : 0
  };
  let score = 0;
  for (const value of Object.values(criteria)) score += value;
  score = Math.max(0, Math.min(100, Math.round(score)));
  return { score, band: confidenceBandFor(score), criteria, personId: analysis.personId, personName: analysis.personName };
}

// ---- Summary cache --------------------------------------------------------
// The dashboard must not walk the tree on every render. One summary is built,
// cached, and invalidated explicitly when something it depends on changes.
let researchSummaryCacheValue = null;
let researchSummaryCacheKey = '';
let researchSummaryVersion = 0;
let researchSummaryData = null;
let researchSummaryPeople = null;
let researchSummaryTree = '';
let researchSummaryThreshold = null;
let researchSummaryCatalogue = null;
let researchSummaryFullDirty = true;
let researchSummaryQueueDirty = true;
const researchSummaryDirtyPeople = new Set();
const researchSummaryPersonRows = new Map();
const researchSummaryFindingMaps = { conflicts: new Map(), gaps: new Map(), recommendations: new Map() };
const researchSummaryRowsCache = new Map();
const researchSummaryStats = { builds: 0, hits: 0, fullBuilds: 0, personBuilds: 0, lastReason: '' };

function researchSummaryKey() {
  return [conflictTreeKey(), state.people.size, researchSummaryVersion].join('|');
}

function researchSummaryInvalidate(reason = '', personId = '') {
  researchSummaryCacheValue = null;
  researchSummaryCacheKey = '';
  researchSummaryVersion += 1;
  researchSummaryRowsCache.clear();
  if (personId) researchSummaryDirtyPeople.add(personId);
  else if (reason === 'queue-change') researchSummaryQueueDirty = true;
  else researchSummaryFullDirty = true;
  researchSummaryStats.lastReason = `${reason} @ ${new Date().toISOString()}`;
}

function researchSummaryCacheSnapshot() {
  return {
    cached: researchSummaryCacheValue !== null,
    builds: researchSummaryStats.builds,
    hits: researchSummaryStats.hits,
    fullBuilds: researchSummaryStats.fullBuilds,
    personBuilds: researchSummaryStats.personBuilds,
    lastReason: researchSummaryStats.lastReason
  };
}

// Builds the whole-tree summary from the analytics cache. This is the ONE place
// that iterates every person for the dashboard; everything else reads the result.
function researchSummaryBlank() {
  return {
    people: 0, conflicts: 0, gaps: 0, recommendations: 0,
    gapSeverity: { high: 0, medium: 0, low: 0 },
    statusCounts: { open: 0, investigating: 0, resolved: 0, ignored: 0 },
    confidenceBands: { high: 0, good: 0, moderate: 0, low: 0 },
    confidenceTotal: 0, confidenceCount: 0,
    queueStats: { size: 0, openTasks: 0 },
    conflictPeople: 0, gapPeople: 0, recommendationPeople: 0,
    lastUpdated: new Date().toISOString(),
    buildMs: 0
  };
}

function researchSummaryAdjust(row, direction) {
  const summary = researchSummaryData;
  const conflicts = row.conflicts.filter((finding) => !['resolved', 'ignored'].includes(finding.status));
  summary.people += direction;
  for (const [key, rows] of [['conflicts', conflicts], ['gaps', row.gaps], ['recommendations', row.recommendations]]) {
    summary[key] += direction * rows.length;
    const peopleKey = key === 'conflicts' ? 'conflictPeople' : key === 'gaps' ? 'gapPeople' : 'recommendationPeople';
    if (rows.length) summary[peopleKey] += direction;
  }
  for (const gap of row.gaps) summary.gapSeverity[gap.severity] += direction;
  for (const finding of [...row.conflicts, ...row.gaps, ...row.recommendations]) summary.statusCounts[finding.status || 'open'] += direction;
  if (row.confidence) {
    summary.confidenceBands[row.confidence.band.id] += direction;
    summary.confidenceTotal += direction * row.confidence.score;
    summary.confidenceCount += direction;
  }
}

function researchSummaryUpdatePerson(personId) {
  const previous = researchSummaryPersonRows.get(personId);
  if (previous) researchSummaryAdjust(previous, -1);
  const person = state.people.get(personId);
  if (!person) {
    researchSummaryPersonRows.delete(personId);
    for (const map of Object.values(researchSummaryFindingMaps)) map.delete(personId);
    return;
  }
  const conflicts = conflictsFor(person, { includeClosed: true });
  const gaps = gapsFor(person);
  const recommendations = recommendationsFor(person);
  const row = {
    conflicts, gaps, recommendations,
    relatedSpouseIds: [...new Set(familiesForPerson(person).flatMap((family) => [family.husbandId, family.wifeId])
      .filter((id) => id && id !== personId))],
    confidence: researchConfidenceFor(personId, {
      person, conflictCount: conflicts.filter((finding) => !['resolved', 'ignored'].includes(finding.status)).length,
      majorGaps: gaps.filter((gap) => gap.severity === 'high').length
    })
  };
  researchSummaryPersonRows.set(personId, row);
  for (const [key, map] of Object.entries(researchSummaryFindingMaps)) {
    if (row[key].length) map.set(personId, row[key]);
    else map.delete(personId);
  }
  researchSummaryAdjust(row, 1);
  researchSummaryStats.personBuilds += 1;
}

function researchSummaryRelatedPeople(personId) {
  return researchSummaryPersonRows.get(personId)?.relatedSpouseIds || [];
}

function researchSummary() {
  const tree = conflictTreeKey();
  const threshold = researchGapThreshold();
  const catalogue = window.KINSHIP_RESEARCH_SOURCES;
  const treeChanged = researchSummaryTree !== tree;
  if (!researchSummaryData || treeChanged || researchSummaryData.people !== state.people.size
      || researchSummaryThreshold !== threshold || researchSummaryCatalogue !== catalogue
      || (researchSummaryPeople !== state.people && !researchSummaryDirtyPeople.size)) {
    researchSummaryFullDirty = true;
    researchSummaryCacheValue = null;
    researchSummaryRowsCache.clear();
  }
  if (treeChanged) { recommendationRevisions.clear(); researchSummaryQueueDirty = true; }
  const key = researchSummaryKey();
  if (researchSummaryCacheValue && researchSummaryCacheKey === key) {
    researchSummaryStats.hits += 1;
    return researchSummaryCacheValue;
  }
  const started = Date.now();
  if (researchSummaryFullDirty) {
    researchSummaryData = researchSummaryBlank();
    researchSummaryPersonRows.clear();
    for (const map of Object.values(researchSummaryFindingMaps)) map.clear();
    for (const person of state.people.values()) researchSummaryUpdatePerson(person.id);
    researchSummaryStats.fullBuilds += 1;
    researchSummaryQueueDirty = true;
  } else {
    for (const personId of researchSummaryDirtyPeople) researchSummaryUpdatePerson(personId);
  }
  const summary = researchSummaryData;
  if (researchSummaryQueueDirty) {
    const records = typeof researchRecordsMap === 'function' ? researchRecordsMap() : new Map();
    summary.queueStats = { size: records.size, openTasks: 0 };
    for (const record of records.values()) summary.queueStats.openTasks += (record.researchTasks || []).filter((task) => !task.done).length;
  }
  researchSummaryFullDirty = false;
  researchSummaryQueueDirty = false;
  researchSummaryDirtyPeople.clear();
  researchSummaryPeople = state.people;
  researchSummaryTree = tree;
  researchSummaryThreshold = threshold;
  researchSummaryCatalogue = catalogue;
  summary.lastUpdated = new Date().toISOString();
  summary.averageConfidence = summary.confidenceCount ? Math.round(summary.confidenceTotal / summary.confidenceCount) : 0;
  summary.buildMs = Date.now() - started;
  researchSummaryCacheValue = summary;
  researchSummaryCacheKey = key;
  researchSummaryStats.builds += 1;
  return summary;
}

function researchIntelligenceRows(category, { includeClosed = false } = {}) {
  researchSummary();
  const key = `${category}:${includeClosed}`;
  if (!researchSummaryRowsCache.has(key)) {
    const rows = [...researchSummaryFindingMaps[category].values()].flat();
    researchSummaryRowsCache.set(key, category === 'conflicts' && !includeClosed
      ? rows.filter((row) => !['resolved', 'ignored'].includes(row.status)) : rows);
  }
  return researchSummaryRowsCache.get(key);
}

// The shape the existing dashboard callers expect. Kept as a thin adapter so no
// caller had to change when the scan moved behind a cache.
function researchIntelligenceSummary() {
  const summary = researchSummary();
  return {
    people: summary.people,
    conflicts: summary.conflicts,
    gaps: summary.gaps,
    recommendations: summary.recommendations,
    gapSeverity: summary.gapSeverity,
    statusCounts: summary.statusCounts,
    confidenceBands: summary.confidenceBands,
    averageConfidence: summary.averageConfidence,
    queueStats: summary.queueStats
  };
}
