// ---------------------------------------------------------------------------
// 22b. Recent activity log
// ---------------------------------------------------------------------------
// A bounded, structured audit trail for the Welcome dashboard. Two families of
// entry live here:
//
//   GEDCOM activity  - what changed in the tree (people, events, sources, media)
//   Research activity - what was done in the Research Centre (tasks, backlog,
//                       brick walls, notable events, biographies)
//
// A GEDCOM has no reliable global timestamp (CHAN/_MODI is optional and often
// absent), so changes are recorded as the app makes them rather than inferred by
// scanning the file. The log is capped and de-duplicated per entity, so it can
// never grow without bound and rendering it never rescans the tree.
//
// One entry looks like:
//   {
//     type: 'media-added',          // stable id, see activityTypes
//     family: 'gedcom',             // 'gedcom' | 'research'
//     entityId: 'I123/photo.jpg',   // the thing that changed
//     entityType: 'media',          // media | person | event | source | task | ...
//     title: 'Portrait of Alex Example',  // what to show in the list
//     personId: 'I123',             // optional
//     sourceId: 'S12',              // optional
//     thumbnail: 'photo.jpg',       // optional media path
//     timestamp: 1720000000000,     // epoch ms
//     metadata: {}                  // anything extra the caller needs
//   }

const activityLimit = 200;

// Every activity type, with the family it belongs to and the label shown in the
// dashboard list. Adding a type here is all the UI needs to display it.
const activityTypes = {
  'person-created': { family: 'gedcom', label: 'Person Created' },
  'person-updated': { family: 'gedcom', label: 'Person Updated' },
  'event-added': { family: 'gedcom', label: 'Life Event Added' },
  'event-updated': { family: 'gedcom', label: 'Life Event Updated' },
  'source-added': { family: 'gedcom', label: 'Source Added' },
  'source-updated': { family: 'gedcom', label: 'Source Updated' },
  'media-added': { family: 'gedcom', label: 'Media Added' },
  'task-added': { family: 'research', label: 'Research Task Added' },
  'task-completed': { family: 'research', label: 'Research Task Completed' },
  'task-reopened': { family: 'research', label: 'Research Task Reopened' },
  'backlog-added': { family: 'research', label: 'Research Backlog Added' },
  'backlog-removed': { family: 'research', label: 'Research Backlog Removed' },
  'brick-wall-added': { family: 'research', label: 'Brick Wall Marked' },
  'brick-wall-removed': { family: 'research', label: 'Brick Wall Resolved' },
  'notable-event-added': { family: 'research', label: 'Notable Event Added' },
  'biography-added': { family: 'research', label: 'Biography Added' },
  'note-added': { family: 'research', label: 'Research Note Added' },
  'opportunity-resolved': { family: 'research', label: 'Research Opportunity Resolved' },
  'journal-added': { family: 'research', label: 'Journal Entry Added' },
  'journal-updated': { family: 'research', label: 'Journal Entry Updated' },
  'journal-deleted': { family: 'research', label: 'Journal Entry Deleted' },
  'hypothesis-added': { family: 'research', label: 'Hypothesis Added' },
  'hypothesis-updated': { family: 'research', label: 'Hypothesis Updated' },
  'hypothesis-verified': { family: 'research', label: 'Hypothesis Verified' },
  'hypothesis-rejected': { family: 'research', label: 'Hypothesis Rejected' }
};

// Newest first. Kept in insertion order: a new entry is unshifted to the front,
// so the array is always ordered and nothing is sorted per render.
let activityLog = [];
let activityLoadedKey = '';

// History is per GEDCOM, keyed by file name, so two trees never share a trail.
// It is stored through the app's selections layer (localStorage plus the helper's
// kinship-selections.json), never inside the GEDCOM file itself.
const activityStorageKey = 'kinship-atlas:activity-log:v1';

function activityTreeKey() {
  return state.fileName || '(no tree)';
}

// Loads the trail for the tree that is open, once per tree. Returns the entries.
function activityLoad() {
  const key = activityTreeKey();
  if (activityLoadedKey === key) return activityLog;
  activityLoadedKey = key;
  activityLog = [];
  let saved = null;
  try { saved = readSelection(activityStorageKey); } catch { saved = null; }
  const trees = saved && typeof saved === 'object' && saved.trees && typeof saved.trees === 'object' ? saved.trees : {};
  const rows = Array.isArray(trees[key]) ? trees[key] : [];
  // Keep only well-formed entries of a known type, newest first by timestamp.
  activityLog = rows
    .filter((entry) => entry && activityTypes[entry.type] && entry.entityId)
    .sort((left, right) => (Number(right.timestamp) || 0) - (Number(left.timestamp) || 0))
    .slice(0, activityLimit);
  return activityLog;
}

// Persists the whole log for this tree. Bounded by activityLimit, so the stored
// value can never grow without limit.
function activitySave() {
  let saved = null;
  try { saved = readSelection(activityStorageKey); } catch { saved = null; }
  const trees = saved && typeof saved === 'object' && saved.trees && typeof saved.trees === 'object' ? { ...saved.trees } : {};
  trees[activityTreeKey()] = activityLog.map((entry) => ({ ...entry }));
  const record = { version: 1, trees };
  let ok = false;
  try { ok = storeSelection(activityStorageKey, record) !== false; } catch { ok = false; }
  return ok;
}

function activityRecord(entry) {
  if (!entry || !activityTypes[entry.type]) return;
  const entityId = entry.entityId || entry.personId || '';
  const timestamp = Number(entry.timestamp) || Date.now();
  // De-duplicate by type + entity: editing a person twice keeps one row, at the
  // newer time, instead of filling the log with repeats.
  if (entityId) {
    activityLog = activityLog.filter((item) => !(item.type === entry.type && item.entityId === entityId));
  }
  activityLog.unshift({
    type: entry.type,
    family: activityTypes[entry.type].family,
    entityId,
    entityType: entry.entityType || '',
    title: String(entry.title || entityId),
    personId: entry.personId || '',
    sourceId: entry.sourceId || '',
    thumbnail: entry.thumbnail || '',
    timestamp,
    metadata: entry.metadata || {}
  });
  if (activityLog.length > activityLimit) activityLog.length = activityLimit;
  // Persist immediately: the trail must survive a refresh or a close, not just a
  // re-render. Saves are small (bounded at 200 entries) and happen only on change.
  activitySave();
}

function activityReset() {
  activityLog = [];
  activityLoadedKey = '';
  activitySave();
}

// Recent entries, newest first, optionally filtered by family or type set.
function activityRecent({ family = '', types = null, limit = 5 } = {}) {
  // Reading always goes through the loader so a freshly opened tree shows its own
  // history rather than whatever was in memory.
  activityLoad();
  const rows = [];
  for (const entry of activityLog) {
    if (family && entry.family !== family) continue;
    if (types && !types.includes(entry.type)) continue;
    rows.push(entry);
    if (rows.length >= limit) break;
  }
  return rows;
}

function activityEntries(types) {
  return activityRecent({ types, limit: activityLimit });
}

// ---- GEDCOM activity helpers (thin, so call sites stay readable) ----

function activityPerson(personId, { created = false } = {}) {
  const person = state.people.get(personId);
  if (!person) return;
  activityRecord({
    type: created ? 'person-created' : 'person-updated',
    entityType: 'person',
    entityId: personId,
    personId,
    title: person.name,
    metadata: { lifespan: typeof lifespan === 'function' ? (lifespan(person) || '') : '' }
  });
}

function activityEvent(personId, label, { updated = false, eventKey = '' } = {}) {
  const person = state.people.get(personId);
  if (!person) return;
  activityRecord({
    type: updated ? 'event-updated' : 'event-added',
    entityType: 'event',
    entityId: `${personId}:${eventKey || label}`,
    personId,
    title: label,
    metadata: { person: person.name }
  });
  // A biography is its own research milestone, not just another life event.
  if (!updated && /biograph/i.test(label)) {
    activityRecord({
      type: 'biography-added',
      entityType: 'event',
      entityId: `bio:${personId}`,
      personId,
      title: 'Biography',
      metadata: { person: person.name }
    });
  }
}

function activitySource(source) {
  if (!source) return;
  activityRecord({
    type: 'source-added',
    entityType: 'source',
    entityId: source.id,
    sourceId: source.id,
    title: source.title || source.id,
    metadata: { author: source.author || '' }
  });
}

// Media is identified by its path, which is stable across a session.
function activityMedia(path, { personId = '', mediaType = '', title = '' } = {}) {
  const clean = String(path || '').trim();
  if (!clean) return;
  const person = personId ? state.people.get(personId) : null;
  activityRecord({
    type: 'media-added',
    entityType: 'media',
    entityId: clean,
    personId: personId || '',
    thumbnail: clean,
    title: title || clean.split(/[\\/]/).pop() || clean,
    metadata: { mediaType: mediaType || (state.mediaTypes.get(clean) || ''), person: person ? person.name : '' }
  });
}

// ---- Research activity helpers ----

function activityResearch(type, personId, title, metadata = {}) {
  const person = state.people.get(personId) || null;
  activityRecord({
    type,
    entityType: type.startsWith('task') ? 'task' : type.startsWith('backlog') ? 'backlog' : type.startsWith('brick') ? 'brick-wall' : 'research',
    entityId: `${personId}:${title}:${type}`,
    personId,
    title: title || (person ? person.name : personId),
    metadata: { person: person ? person.name : personId, ...metadata }
  });
}
