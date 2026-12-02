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
//     derived from the person's event count plus a cheap serialisation of the
//     facts that matter, so an edit to one person never invalidates the tree.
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

// A place reduced to its last comma-separated part, which is the country or state.
function analyticsCountry(place) {
  const parts = String(place || '').split(',').map((part) => part.trim()).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : '';
}

// A short, stable fingerprint of everything the analysis depends on. Changing an
// event's date or place changes it; adding an event changes it.
function analyticsFingerprint(person) {
  if (!person) return '';
  const parts = [analyticsVersion, person.id, person.name || ''];
  for (const event of person.events || []) {
    parts.push(`${event.type}|${event.detail || ''}|${event.date || ''}|${event.place || ''}|${(event.notes || []).length}|${(event.mediaPaths || []).length}`);
  }
  return parts.join('~');
}

function analyticsInvalidate(personId) {
  if (personId) {
    analyticsCache.delete(personId);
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
function analyticsBuild(person) {
  const events = [...(person.events || [])].filter(Boolean);
  const normalizedFacts = [];
  const eventsByType = new Map();
  const eventsByYear = new Map();
  const eventsByLocation = new Map();
  const eventsByCountry = new Map();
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
      place,
      country,
      value: event.value || '',
      notes: event.notes || [],
      title: event.title || '',
      sources: event.sources || [],
      mediaPaths: event.mediaPaths || [],
      ordinal: event.ordinal,
      notable: Boolean(event.notable)
    };
    normalizedFacts.push(fact);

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
    timeline,
    undated,
    birth,
    death,
    firstYear: years.length ? years[0] : null,
    lastYear: years.length ? years[years.length - 1] : null,
    hasSources: normalizedFacts.some((fact) => fact.sources.length > 0),
    hasMedia: (person.mediaPaths || []).length > 0 || normalizedFacts.some((fact) => fact.mediaPaths.length > 0),
    cacheTimestamp: Date.now()
  };
}

// The cached analysis for one person. Rebuilds only when their fingerprint moves.
function researchAnalytics(personOrId) {
  const person = typeof personOrId === 'string' ? state.people.get(personOrId) : personOrId;
  if (!person) return null;
  const fingerprint = analyticsFingerprint(person);
  const cached = analyticsCache.get(person.id);
  if (cached && cached.fingerprint === fingerprint) {
    analyticsStats.hits += 1;
    // Refresh recency for the LRU.
    analyticsCache.delete(person.id);
    analyticsCache.set(person.id, cached);
    return cached.value;
  }
  analyticsStats.misses += 1;
  analyticsStats.rebuilds += 1;
  const started = Date.now();
  const value = analyticsBuild(person);
  analyticsStats.totalMs += Date.now() - started;
  analyticsStats.samples += 1;
  analyticsCache.set(person.id, { fingerprint, value, at: Date.now() });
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
