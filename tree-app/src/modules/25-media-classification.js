// ---------------------------------------------------------------------------
// 25. Media classification rules (keyword -> classification)
// ---------------------------------------------------------------------------
// A configurable dictionary used by the Maintenance > Find Media/Attachment
// Classifications tool. Each rule maps a keyword or phrase to one of the media
// classifications already in use, so a rule can never invent a classification
// the Media Library does not understand.
//
// Rules are data, not code: they are edited in Settings > Administration, saved
// with the app's selections framework, and can be imported and exported as JSON.
// The built-in defaults are always present; a saved rule overrides a default with
// the same id, and a saved rule marked deleted hides a default.
//
// Shape of one rule:
//   { id, keyword, classification, priority, enabled, description }
// Matching is case-insensitive on whole words, so "medal" does not match
// "medallion" by accident and "death" does not match "deaths-head".

const mediaClassificationStorageKey = 'kinship-atlas:media-classification-rules:v1';

// Classifications a rule may target. These ids match mediaTypeOptions exactly.
const mediaClassificationIds = [
  'birth', 'building-house', 'census', 'certificate', 'death', 'directory', 'document',
  'electoral-roll', 'family-photo', 'letter', 'map-plan', 'membership', 'military-records', 'newspaper',
  'other', 'petition', 'portrait', 'travel', 'wedding', 'will-probate'
];

// The starting dictionary. Priorities are deliberately spread so the more
// specific phrase always wins over the general one ("death notice" over "death").
const defaultMediaClassificationRules = [
  { id: 'obituary', keyword: 'obituary', classification: 'death', priority: 100, enabled: true, description: 'An obituary is a death notice.' },
  { id: 'death-notice', keyword: 'death notice', classification: 'death', priority: 100, enabled: true, description: 'Newspaper death notice.' },
  { id: 'funeral-notice', keyword: 'funeral notice', classification: 'death', priority: 95, enabled: true, description: 'Funeral announcement.' },
  { id: 'in-memoriam', keyword: 'in memoriam', classification: 'death', priority: 95, enabled: true, description: 'Memorial notice.' },
  { id: 'cemetery', keyword: 'cemetery', classification: 'death', priority: 80, enabled: true, description: 'Cemetery record.' },
  { id: 'headstone', keyword: 'headstone', classification: 'death', priority: 85, enabled: true, description: 'Grave photograph or transcription.' },
  { id: 'death-certificate', keyword: 'death certificate', classification: 'death', priority: 98, enabled: true, description: 'Civil death registration.' },
  { id: 'probate', keyword: 'probate', classification: 'will-probate', priority: 90, enabled: true, description: 'Probate grant.' },
  { id: 'last-will', keyword: 'last will', classification: 'will-probate', priority: 92, enabled: true, description: 'Will document.' },
  { id: 'birth-certificate', keyword: 'birth certificate', classification: 'birth', priority: 98, enabled: true, description: 'Civil birth registration.' },
  { id: 'baptism', keyword: 'baptism', classification: 'birth', priority: 88, enabled: true, description: 'Baptism register entry.' },
  { id: 'christening', keyword: 'christening', classification: 'birth', priority: 88, enabled: true, description: 'Christening register entry.' },
  { id: 'marriage-certificate', keyword: 'marriage certificate', classification: 'wedding', priority: 98, enabled: true, description: 'Civil marriage registration.' },
  { id: 'marriage', keyword: 'marriage', classification: 'wedding', priority: 70, enabled: true, description: 'Marriage record or photograph.' },
  { id: 'wedding', keyword: 'wedding', classification: 'wedding', priority: 72, enabled: true, description: 'Wedding photograph or record.' },
  { id: 'census', keyword: 'census', classification: 'census', priority: 90, enabled: true, description: 'Census return.' },
  { id: 'electoral', keyword: 'electoral', classification: 'electoral-roll', priority: 88, enabled: true, description: 'Electoral roll.' },
  { id: 'military', keyword: 'military', classification: 'military-records', priority: 80, enabled: true, description: 'Military service record.' },
  { id: 'military service', keyword: 'military service', classification: 'military-records', priority: 92, enabled: true, description: 'Military service file.' },
  { id: 'war-service', keyword: 'war service', classification: 'military-records', priority: 90, enabled: true, description: 'Wartime service record.' },
  { id: 'enlistment', keyword: 'enlistment', classification: 'military-records', priority: 88, enabled: true, description: 'Enlistment papers.' },
  { id: 'medal', keyword: 'medal', classification: 'certificate', priority: 85, enabled: true, description: 'A medal is an award.' },
  { id: 'award', keyword: 'award', classification: 'certificate', priority: 80, enabled: true, description: 'Award or honour.' },
  { id: 'certificate', keyword: 'certificate', classification: 'certificate', priority: 60, enabled: true, description: 'Generic certificate.' },
  { id: 'membership', keyword: 'membership', classification: 'membership', priority: 90, enabled: true, description: 'Membership record or certificate.' },
  { id: 'newspaper', keyword: 'newspaper', classification: 'newspaper', priority: 70, enabled: true, description: 'Newspaper page or cutting.' },
  { id: 'letter', keyword: 'letter', classification: 'letter', priority: 70, enabled: true, description: 'Correspondence.' },
  { id: 'portrait', keyword: 'portrait', classification: 'portrait', priority: 85, enabled: true, description: 'Studio or formal portrait.' },
  { id: 'photograph', keyword: 'photograph', classification: 'family-photo', priority: 50, enabled: true, description: 'Generic photograph.' },
  { id: 'map', keyword: 'map', classification: 'map-plan', priority: 60, enabled: true, description: 'Map or plan.' },
  { id: 'directory', keyword: 'directory', classification: 'directory', priority: 70, enabled: true, description: 'Trade or street directory.' },
  { id: 'petition', keyword: 'petition', classification: 'petition', priority: 80, enabled: true, description: 'Petition or election record.' },
  { id: 'election', keyword: 'election', classification: 'petition', priority: 78, enabled: true, description: 'Election record.' },

  // Travel. Long-haul journeys, emigration voyages and holidays rarely have their
  // own event, so the documents that mark them are classified together here.
  { id: 'passenger-list', keyword: 'passenger list', classification: 'travel', priority: 96, enabled: true, description: 'Passenger manifest or list.' },
  { id: 'passenger-manifest', keyword: 'passenger manifest', classification: 'travel', priority: 96, enabled: true, description: 'Passenger manifest.' },
  { id: 'passenger', keyword: 'passenger', classification: 'travel', priority: 90, enabled: true, description: 'Passenger record.' },
  { id: 'passport', keyword: 'passport', classification: 'travel', priority: 94, enabled: true, description: 'Passport.' },
  { id: 'visa', keyword: 'visa', classification: 'travel', priority: 92, enabled: true, description: 'Visa or travel permit.' },
  { id: 'itinerary', keyword: 'itinerary', classification: 'travel', priority: 92, enabled: true, description: 'Travel itinerary.' },
  { id: 'travel-diary', keyword: 'travel diary', classification: 'travel', priority: 94, enabled: true, description: 'Diary kept while travelling.' },
  { id: 'travel', keyword: 'travel', classification: 'travel', priority: 80, enabled: true, description: 'Travel document or photograph.' },
  { id: 'trip', keyword: 'trip', classification: 'travel', priority: 75, enabled: true, description: 'Trip record or photograph.' },
  { id: 'holiday', keyword: 'holiday', classification: 'travel', priority: 78, enabled: true, description: 'Holiday photograph or document.' },
  { id: 'vacation', keyword: 'vacation', classification: 'travel', priority: 78, enabled: true, description: 'Holiday photograph or document.' },
  { id: 'voyage', keyword: 'voyage', classification: 'travel', priority: 85, enabled: true, description: 'Sea voyage record.' },
  { id: 'journey', keyword: 'journey', classification: 'travel', priority: 75, enabled: true, description: 'Journey account.' },
  { id: 'cruise', keyword: 'cruise', classification: 'travel', priority: 88, enabled: true, description: 'Cruise document or photograph.' },
  { id: 'expedition', keyword: 'expedition', classification: 'travel', priority: 85, enabled: true, description: 'Expedition record.' },
  { id: 'flight', keyword: 'flight', classification: 'travel', priority: 72, enabled: true, description: 'Flight record or ticket.' },
  { id: 'ticket', keyword: 'ticket', classification: 'travel', priority: 65, enabled: true, description: 'Travel ticket.' },
  { id: 'boarding-pass', keyword: 'boarding pass', classification: 'travel', priority: 88, enabled: true, description: 'Boarding pass.' },
  { id: 'arrival', keyword: 'arrival', classification: 'travel', priority: 70, enabled: true, description: 'Arrival record.' },
  { id: 'departure', keyword: 'departure', classification: 'travel', priority: 70, enabled: true, description: 'Departure record.' },
  { id: 'tour', keyword: 'tour', classification: 'travel', priority: 60, enabled: true, description: 'Tour document or photograph.' }
];

let mediaClassificationRules = null;

// A rule's keyword is matched on whole words, case-insensitively. Everything
// else in the text is ignored, so a keyword in a long source description still
// matches without the rule having to spell out the surrounding words.
function mediaClassificationMatches(keyword, text) {
  const needle = String(keyword || '').trim().toLocaleLowerCase();
  if (!needle) return false;
  const haystack = ` ${String(text || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
  // A multi-word keyword may contain punctuation in the source; collapse both
  // sides to single spaces before the whole-word test.
  const phrase = ` ${needle.replace(/[^a-z0-9]+/g, ' ').trim()} `;
  return haystack.includes(phrase);
}

// Every enabled rule that matches, best first: highest priority, then the
// longest keyword (so "military service" beats "military").
function mediaClassificationMatchesFor(text, rules = mediaClassificationRules || defaultMediaClassificationRules) {
  return rules
    .filter((rule) => rule.enabled !== false)
    .filter((rule) => mediaClassificationMatches(rule.keyword, text))
    .sort((left, right) => (Number(right.priority) || 0) - (Number(left.priority) || 0)
      || String(right.keyword).length - String(left.keyword).length);
}

// The single classification a piece of text suggests, with the rule that
// decided it, or null when nothing matches.
function mediaClassificationFor(text, rules = mediaClassificationRules || defaultMediaClassificationRules) {
  const matches = mediaClassificationMatchesFor(text, rules);
  if (!matches.length) return null;
  const rule = matches[0];
  return { classification: rule.classification, rule, matches };
}

// Accepts anything a saved or imported rule might look like and returns a clean
// rule, or null when it could not be used. A rule that names a classification
// the library does not have is rejected rather than silently ignored.
function mediaClassificationNormalizeRule(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const keyword = String(raw.keyword || '').trim();
  const classification = String(raw.classification || '').trim().toLocaleLowerCase();
  if (!keyword || !mediaClassificationIds.includes(classification)) return null;
  return {
    id: String(raw.id || keyword.toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-')).slice(0, 60),
    keyword,
    classification,
    priority: Number.isFinite(Number(raw.priority)) ? Math.min(1000, Math.max(0, Math.round(Number(raw.priority)))) : 50,
    enabled: raw.enabled !== false,
    description: String(raw.description || '').slice(0, 300)
  };
}

// The effective rule set: defaults, then saved overrides by id, minus anything a
// saved record deleted. Sorted for display by priority then keyword.
function mediaClassificationEffectiveRules(saved = null) {
  const record = saved && typeof saved === 'object' ? saved : {};
  const overrides = new Map();
  for (const raw of Array.isArray(record.rules) ? record.rules : []) {
    const rule = mediaClassificationNormalizeRule(raw);
    if (rule) overrides.set(rule.id, rule);
  }
  const deleted = new Set(Array.isArray(record.deleted) ? record.deleted.map(String) : []);
  const merged = new Map();
  for (const rule of defaultMediaClassificationRules) {
    if (deleted.has(rule.id)) continue;
    merged.set(rule.id, overrides.get(rule.id) || { ...rule });
  }
  for (const [id, rule] of overrides) {
    if (!merged.has(id)) merged.set(id, rule);
  }
  return [...merged.values()].sort((left, right) => right.priority - left.priority
    || left.keyword.localeCompare(right.keyword, undefined, { sensitivity: 'base' }));
}

// Parses an imported rule file. Accepts either a bare array or { rules: [...] },
// and reports how many entries could not be used.
function mediaClassificationImportRules(text) {
  let parsed;
  try { parsed = JSON.parse(String(text || '')); } catch { return { rules: [], rejected: 0, error: 'The file is not valid JSON.' }; }
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.rules) ? parsed.rules : null;
  if (!list) return { rules: [], rejected: 0, error: 'The file must contain a list of rules.' };
  const rules = [];
  let rejected = 0;
  for (const entry of list) {
    const rule = mediaClassificationNormalizeRule(entry);
    if (rule) rules.push(rule);
    else rejected += 1;
  }
  return { rules, rejected, error: '' };
}
