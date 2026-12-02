// ---------------------------------------------------------------------------
// 23d. Research intelligence (conflicts, timeline gaps, recommendations)
// ---------------------------------------------------------------------------
// All three read the cached analytics from 23c. Nothing here walks a person's
// events itself, so adding a fourth consumer later costs nothing extra.
//
// These produce plain data. Rendering lives in the Research Centre and the person
// record; this module never touches the DOM.

// Conflict statuses a user can set. Stored per conflict key, per GEDCOM.
const conflictStatuses = ['open', 'resolved', 'ignored'];
const conflictStorageKey = 'kinship-atlas:conflict-status:v1';

// A gap shorter than this is normal life, not a research gap.
const defaultGapThresholdYears = 15;

let conflictStatusLoadedKey = '';
let conflictStatusMap = new Map();   // conflictKey -> 'resolved' | 'ignored'

function conflictTreeKey() {
  return state.fileName || '(no tree)';
}

function conflictStatusLoad() {
  const key = conflictTreeKey();
  if (conflictStatusLoadedKey === key) return conflictStatusMap;
  conflictStatusLoadedKey = key;
  conflictStatusMap = new Map();
  let saved = null;
  try { saved = readSelection(conflictStorageKey); } catch { saved = null; }
  const trees = saved && typeof saved === 'object' && saved.trees && typeof saved.trees === 'object' ? saved.trees : {};
  const rows = trees[key] && typeof trees[key] === 'object' ? trees[key] : {};
  for (const [id, status] of Object.entries(rows)) {
    if (conflictStatuses.includes(status)) conflictStatusMap.set(id, status);
  }
  return conflictStatusMap;
}

function conflictStatusSave() {
  let saved = null;
  try { saved = readSelection(conflictStorageKey); } catch { saved = null; }
  const trees = saved && typeof saved === 'object' && saved.trees && typeof saved.trees === 'object' ? { ...saved.trees } : {};
  trees[conflictTreeKey()] = Object.fromEntries(conflictStatusMap);
  try { storeSelection(conflictStorageKey, { version: 1, trees }); } catch { /* storage full */ }
}

function conflictStatusOf(conflictId) {
  return conflictStatusLoad().get(conflictId) || 'open';
}

function conflictStatusSet(conflictId, status) {
  conflictStatusLoad();
  if (!conflictStatuses.includes(status)) return false;
  if (status === 'open') conflictStatusMap.delete(conflictId);
  else conflictStatusMap.set(conflictId, status);
  conflictStatusSave();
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
  { key: 'occupation', label: 'Occupation', field: 'value', normalize: (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() },
  { key: 'education', label: 'Education', field: 'value', normalize: (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() },
  { key: 'military', label: 'Military service', field: 'value', normalize: (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() },
  { key: 'custom', label: 'Custom event', field: 'value', normalize: (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() }
];

// Every unresolved conflict for one person, from cached analytics.
function conflictsFor(personOrId) {
  const analysis = typeof researchAnalytics === 'function' ? researchAnalytics(personOrId) : null;
  if (!analysis) return [];
  const conflicts = [];
  for (const rule of conflictRules) {
    const facts = analysis.eventsByType.get(rule.key) || [];
    if (facts.length < 2) continue;
    // Group by the normalised value; two different non-empty values are a conflict.
    const groups = new Map();
    for (const fact of facts) {
      const raw = fact[rule.field] || '';
      const normalized = rule.normalize(raw);
      if (!normalized) continue;
      if (!groups.has(normalized)) groups.set(normalized, { normalized, raw, facts: [] });
      groups.get(normalized).facts.push(fact);
    }
    if (groups.size < 2) continue;
    const values = [...groups.values()];
    const id = conflictId(analysis.personId, `${rule.key}:${rule.field}`, values.map((group) => group.raw));
    const status = conflictStatusOf(id);
    if (status === 'resolved' || status === 'ignored') continue;
    conflicts.push({
      id,
      personId: analysis.personId,
      personName: analysis.personName,
      type: rule.key,
      label: rule.label,
      values: values.map((group) => ({
        value: group.raw,
        count: group.facts.length,
        sources: [...new Set(group.facts.flatMap((fact) => fact.sources || []))],
        events: group.facts.map((fact) => ({ type: fact.type, date: fact.date, place: fact.place, ordinal: fact.ordinal }))
      })),
      status
    });
  }
  return conflicts;
}

// The timeline gaps for one person, using the analytics timeline.
function gapsFor(personOrId, threshold = defaultGapThresholdYears) {
  const analysis = typeof researchAnalytics === 'function' ? researchAnalytics(personOrId) : null;
  if (!analysis || analysis.timeline.length < 2) return [];
  const gaps = [];
  for (let index = 1; index < analysis.timeline.length; index += 1) {
    const previous = analysis.timeline[index - 1];
    const current = analysis.timeline[index];
    const length = current.year - previous.year;
    if (length < threshold) continue;
    gaps.push({
      personId: analysis.personId,
      personName: analysis.personName,
      years: length,
      from: { year: previous.year, type: previous.type, label: previous.key, place: previous.place },
      to: { year: current.year, type: current.type, label: current.key, place: current.place },
      // What a researcher would look for in a gap of that length.
      suggestions: gapSuggestions(length)
    });
  }
  return gaps;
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

// Recommendations from country movement, military service and source coverage.
// These are suggestions only and never touch the Research Score.
function recommendationsFor(personOrId) {
  const analysis = typeof researchAnalytics === 'function' ? researchAnalytics(personOrId) : null;
  if (!analysis) return [];
  const recommendations = [];
  const birthCountry = analysis.birth?.country || '';
  const deathCountry = analysis.death?.country || '';
  const hasMilitary = (analysis.eventsByType.get('military') || []).length > 0;
  const hasImmigration = (analysis.eventsByType.get('immigration') || []).length > 0
    || (analysis.eventsByType.get('emigration') || []).length > 0;

  if (birthCountry && deathCountry && birthCountry !== deathCountry) {
    recommendations.push({
      id: `${analysis.personId}:migration`,
      personId: analysis.personId,
      personName: analysis.personName,
      title: `Migration from ${birthCountry} to ${deathCountry}`,
      reason: `Born in ${birthCountry}, died in ${deathCountry}.`,
      recordTypes: ['Passenger Lists', 'Immigration', 'Naturalisation', 'Probate', 'Newspapers'],
      sources: ['FamilySearch', 'FindMyPast', 'National Archives', 'Trove']
    });
  }
  if (hasMilitary) {
    recommendations.push({
      id: `${analysis.personId}:military`,
      personId: analysis.personId,
      personName: analysis.personName,
      title: 'Military service records',
      reason: 'A military event is recorded; service files often name next of kin and birthplace.',
      recordTypes: ['Military Archives', 'War Records', 'Newspapers'],
      sources: ['National Archives', 'FindMyPast', 'British Newspaper Archive']
    });
  }
  if (birthCountry && !hasImmigration && deathCountry && birthCountry !== deathCountry) {
    recommendations.push({
      id: `${analysis.personId}:naturalisation`,
      personId: analysis.personId,
      personName: analysis.personName,
      title: 'Naturalisation and citizenship',
      reason: 'A move between countries is recorded but no immigration event is.',
      recordTypes: ['Naturalisation', 'Passenger Lists'],
      sources: ['National Archives', 'FamilySearch']
    });
  }
  if (!analysis.hasSources && analysis.eventCount > 0) {
    recommendations.push({
      id: `${analysis.personId}:sources`,
      personId: analysis.personId,
      personName: analysis.personName,
      title: 'Attach sources to existing facts',
      reason: 'This person has recorded events but nothing cites a source.',
      recordTypes: ['Civil Registration', 'Census', 'Parish Registers'],
      sources: ['FamilySearch', 'FindMyPast', 'State Archives']
    });
  }
  return recommendations;
}

// Tree-wide counts for the dashboard, computed from cached analytics only. The
// per-person work is the same pass the individual screens use, so opening the
// dashboard does not double the cost of opening a person.
function researchIntelligenceSummary() {
  let conflicts = 0;
  let gaps = 0;
  let recommendations = 0;
  let people = 0;
  for (const person of state.people.values()) {
    const analysis = researchAnalytics(person);
    if (!analysis) continue;
    people += 1;
    conflicts += conflictsFor(person).length;
    gaps += gapsFor(person).length;
    recommendations += recommendationsFor(person).length;
  }
  return { people, conflicts, gaps, recommendations };
}
