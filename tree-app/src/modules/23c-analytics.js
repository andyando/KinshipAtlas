// ---------------------------------------------------------------------------
// 23c. Research analytics engine
// ---------------------------------------------------------------------------
// One shared, cached analysis pass per person. Everything that needs to reason
// about a person's facts (conflicts, timeline gaps, recommendations) reads this
// instead of walking events itself, so a tree is never scanned twice for the same
// question.
//
// Analytics only: this module returns plain data. It renders nothing.
//
// Cache design
//   * Keyed by personId.
//   * Entry is rebuilt only when that person's events change. The fingerprint is
//     checked only after a parsed person or family map changes, never on a
//     normal cache hit. Explicit mutation invalidation drops the affected entry.
//   * Bounded: the cache is an LRU capped at analyticsCacheLimit entries, so a
//     100,000-person tree cannot grow it without limit.
//   * Instrumented: hits, misses, rebuilds and timings are counted for the
//     diagnostics panel.

const analyticsCacheLimit = 5000;
const analyticsVersion = 1;

let analyticsCache = new Map();       // personId -> { fingerprint, value, at }
const analyticsStats = {
  hits: 0,
  misses: 0,
  rebuilds: 0,
  evictions: 0,
  totalMs: 0,
  samples: 0,
  lastInvalidation: ''
};

// The event types the engine understands, mapped to a stable fact key.
const analyticsFactTypes = {
  BIRT: 'birth', DEAT: 'death', MARR: 'marriage', DIV: 'divorce',
  OCCU: 'occupation', RESI: 'residence', EDUC: 'education', GRAD: 'graduation',
  MILT: 'military', IMMI: 'immigration', EMIG: 'emigration', NATU: 'naturalisation',
  BURI: 'burial', CREM: 'cremation', CENS: 'census', BAPM: 'baptism', CHR: 'christening',
  CONF: 'confirmation', WILL: 'will', PROB: 'probate', BIO: 'biography', AWARD: 'award'
};

// A typed EVEN resolves through its TYPE, because several life event types share
// the EVEN tag (Military, Biography, Award, Other).
function analyticsFactKey(event) {
  if (!event) return '';
  if (event.type === 'EVEN') {
    const detail = String(event.detail || '').toLocaleLowerCase();
    if (/biograph/.test(detail)) return 'biography';
    if (/award|certificate|honour|medal/.test(detail)) return 'award';
    if (/military|service/.test(detail)) return 'military';
    if (/travel|voyage|passenger/.test(detail)) return 'travel';
    if (/election|petition/.test(detail)) return 'petition';
    return 'custom';
  }
  return analyticsFactTypes[event.type] || String(event.type || '').toLocaleLowerCase();
}

// The first four-digit year in a GEDCOM date, or null. "BET 1880 AND 1890" and
// "ABT 1880" both yield a year; a bare range yields its first year, which is
// enough for gap detection and never used as an exact date.
function analyticsYear(date) {
  const match = String(date || '').match(/\b(\d{4})\b/);
  if (!match) return null;
  const year = Number(match[1]);
  return year >= 1000 && year <= 2100 ? year : null;
}

function analyticsDateRange(date) {
  const text = String(date || '').trim().toUpperCase().replace(/^(?:ABOUT|ABT\.?)\s+/, 'ABT ');
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const bounds = (value) => {
    const match = value.trim().match(/^(?:(\d{1,2})\s+)?(?:(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\s+)?(\d{4})$/);
    if (!match) return null;
    const year = Number(match[3]);
    const month = match[2] ? months.indexOf(match[2]) : null;
    const day = match[1] ? Number(match[1]) : null;
    if (year < 1000 || year > 2100 || day !== null && (month === null || day < 1 || day > new Date(Date.UTC(year, month + 1, 0)).getUTCDate())) return null;
    return {
      from: Date.UTC(year, month ?? 0, day ?? 1),
      to: day !== null ? Date.UTC(year, month, day)
        : month !== null ? Date.UTC(year, month + 1, 0) : Date.UTC(year, 11, 31)
    };
  };
  const range = text.match(/^(?:BET|FROM)\s+(.+?)\s+(?:AND|TO)\s+(.+)$/);
  if (range) {
    const first = bounds(range[1]); const last = bounds(range[2]);
    return first && last && first.from <= last.to ? { from: first.from, to: last.to } : null;
  }
  const qualifier = text.match(/^(ABT|CAL|EST|BEF|AFT)\s+(.+)$/);
  const value = bounds(qualifier ? qualifier[2] : text);
  if (!value || !qualifier) return value;
  if (qualifier[1] === 'BEF') return { from: -Infinity, to: value.from - 86400000 };
  if (qualifier[1] === 'AFT') return { from: value.to + 86400000, to: Infinity };
  return { from: Date.UTC(new Date(value.from).getUTCFullYear() - 1, 0, 1), to: Date.UTC(new Date(value.to).getUTCFullYear() + 1, 11, 31) };
}

// A place reduced to its last comma-separated part, which is the country or state.
function analyticsCountry(place) {
  const parts = String(place || '').split(',').map((part) => part.trim()).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : '';
}

// A short, stable fingerprint of everything the analysis depends on. Changing an
// event's date or place changes it; adding an event changes it.
function analyticsFingerprint(person, events) {
  if (!person) return '';
  return JSON.stringify([analyticsVersion, person.id, person.name, person.sourceIds, person.mediaPaths,
    events.map((event) => [event.type, event.detail, event.date, event.place, event.value,
      event.notes, event.mediaPaths, event.sources, event.title, event.notable, event.familyId, event.spouseId])]);
}

function analyticsInvalidate(personId) {
  if (typeof familyEventGraph !== 'undefined') familyEventGraph = null;
  if (typeof timelineInvalidate === 'function') timelineInvalidate();
  if (typeof researchSummaryInvalidate === 'function') researchSummaryInvalidate(personId ? `person:${personId}` : 'tree-change', personId);
  if (personId) {
    analyticsCache.delete(personId);
    const relatedPeople = new Set(typeof researchSummaryRelatedPeople === 'function' ? researchSummaryRelatedPeople(personId) : []);
    const person = state.people.get(personId);
    if (person && typeof familiesForPerson === 'function') {
      for (const family of familiesForPerson(person)) {
        for (const spouseId of [family.husbandId, family.wifeId]) {
          if (spouseId && spouseId !== personId) {
            relatedPeople.add(spouseId);
          }
        }
      }
    }
    if (typeof researchSummaryInvalidate === 'function') {
      for (const relatedId of relatedPeople) researchSummaryInvalidate(`family-of:${personId}`, relatedId);
    }
    analyticsStats.lastInvalidation = `${personId} @ ${new Date().toISOString()}`;
    return;
  }
  analyticsCache.clear();
  analyticsStats.lastInvalidation = `all @ ${new Date().toISOString()}`;
}

function analyticsClearStats() {
  analyticsStats.hits = 0;
  analyticsStats.misses = 0;
  analyticsStats.rebuilds = 0;
  analyticsStats.evictions = 0;
  analyticsStats.totalMs = 0;
  analyticsStats.samples = 0;
}

function analyticsStatsSnapshot() {
  return {
    entries: analyticsCache.size,
    limit: analyticsCacheLimit,
    hits: analyticsStats.hits,
    misses: analyticsStats.misses,
    rebuilds: analyticsStats.rebuilds,
    evictions: analyticsStats.evictions,
    averageMs: analyticsStats.samples ? Math.round((analyticsStats.totalMs / analyticsStats.samples) * 100) / 100 : 0,
    lastInvalidation: analyticsStats.lastInvalidation
  };
}

// Builds the analysis for one person. Pure: reads the person, returns data.
function analyticsBuild(person, events) {
  const normalizedFacts = [];
  const eventsByType = new Map();
  const eventsByYear = new Map();
  const eventsByLocation = new Map();
  const eventsByCountry = new Map();
  const eventsBySource = new Map();
  const timeline = [];

  for (const event of events) {
    const key = analyticsFactKey(event);
    const year = analyticsYear(event.date);
    const place = String(event.place || '').trim();
    const country = analyticsCountry(place);
    const fact = {
      key,
      type: event.type,
      detail: event.detail || '',
      date: event.date || '',
      year,
      dateRange: analyticsDateRange(event.date),
      place,
      country,
      value: event.value || '',
      notes: event.notes || [],
      title: event.title || '',
      sources: event.sources || [],
      mediaPaths: event.mediaPaths || [],
      ordinal: event.ordinal,
      familyId: event.familyId || '',
      spouseId: event.spouseId || '',
      notable: Boolean(event.notable)
    };
    normalizedFacts.push(fact);
    for (const source of new Set(fact.sources)) {
      if (!eventsBySource.has(source)) eventsBySource.set(source, []);
      eventsBySource.get(source).push(fact);
    }

    if (!eventsByType.has(key)) eventsByType.set(key, []);
    eventsByType.get(key).push(fact);
    if (year !== null) {
      if (!eventsByYear.has(year)) eventsByYear.set(year, []);
      eventsByYear.get(year).push(fact);
      timeline.push(fact);
    }
    if (place) {
      if (!eventsByLocation.has(place)) eventsByLocation.set(place, []);
      eventsByLocation.get(place).push(fact);
    }
    if (country) {
      if (!eventsByCountry.has(country)) eventsByCountry.set(country, []);
      eventsByCountry.get(country).push(fact);
    }
  }

  // Chronological timeline: dated events first, oldest first, then undated.
  timeline.sort((left, right) => left.year - right.year || (left.ordinal || 0) - (right.ordinal || 0));
  const undated = normalizedFacts.filter((fact) => fact.year === null);

  const birth = normalizedFacts.find((fact) => fact.key === 'birth') || null;
  const death = normalizedFacts.find((fact) => fact.key === 'death') || null;
  const years = timeline.map((fact) => fact.year);

  return {
    personId: person.id,
    personName: person.name || '',
    eventCount: events.length,
    normalizedFacts,
    eventsByType,
    eventsByYear,
    eventsByLocation,
    eventsByCountry,
    eventsBySource,
    timeline,
    undated,
    birth,
    death,
    firstYear: years.length ? years[0] : null,
    lastYear: years.length ? years[years.length - 1] : null,
    sourceIds: [...new Set([...(person.sourceIds || []), ...eventsBySource.keys()])],
    hasSources: (person.sourceIds || []).length > 0 || eventsBySource.size > 0,
    hasMedia: (person.mediaPaths || []).length > 0 || normalizedFacts.some((fact) => fact.mediaPaths.length > 0),
    cacheTimestamp: Date.now()
  };
}

// The cached analysis for one person. Rebuilds only when their fingerprint moves.
function researchAnalytics(personOrId) {
  const person = typeof personOrId === 'string' ? state.people.get(personOrId) : personOrId;
  if (!person) return null;
  const cached = analyticsCache.get(person.id);
  const sameTree = cached?.tree === (state.fileName || '');
  const sameReferences = sameTree && cached.person === person && cached.families === state.families;
  const events = sameReferences ? null : [...(person.events || []), ...marriageEventsFor(person)].filter(Boolean);
  const fingerprint = sameReferences ? cached.fingerprint : analyticsFingerprint(person, events);
  if (sameTree && cached.fingerprint === fingerprint) {
    analyticsStats.hits += 1;
    // Refresh recency for the LRU.
    analyticsCache.delete(person.id);
    cached.person = person;
    cached.families = state.families;
    analyticsCache.set(person.id, cached);
    return cached.value;
  }
  analyticsStats.misses += 1;
  analyticsStats.rebuilds += 1;
  const started = Date.now();
  const value = analyticsBuild(person, events);
  value.recommendationInputs = {
    birth: value.birth, death: value.death,
    eventsByType: value.eventsByType, sourceIds: value.sourceIds, hasSources: value.hasSources
  };
  analyticsStats.totalMs += Date.now() - started;
  analyticsStats.samples += 1;
  analyticsCache.set(person.id, {
    fingerprint, value, person, families: state.families, sources: state.sources,
    tree: state.fileName || '', at: Date.now()
  });
  // Bounded LRU: drop the oldest entry when over the cap.
  while (analyticsCache.size > analyticsCacheLimit) {
    const oldest = analyticsCache.keys().next().value;
    analyticsCache.delete(oldest);
    analyticsStats.evictions += 1;
  }
  return value;
}

// Convenience: analysis for every person, lazily, without building the whole tree
// unless the caller really iterates it.
function* researchAnalyticsAll() {
  for (const person of state.people.values()) yield researchAnalytics(person);
}
