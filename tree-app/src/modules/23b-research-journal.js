// ---------------------------------------------------------------------------
// 23b. Research journal and hypotheses
// ---------------------------------------------------------------------------
// Two per-person records that are NOT facts:
//
//   Journal     - work already done ("checked FamilySearch, nothing found")
//   Hypotheses  - theories not yet proven ("Alex may be Robin's child", 60%)
//
// Tasks stay in the Research Centre record (future work). These two live in their
// own store so the journal can grow without bloating the research record, and so a
// journal survives even for a person who is not in the backlog.
//
// Persistence follows the activity log: one selections key, split by GEDCOM file
// name, never written into the GEDCOM itself. Both lists are per person and
// bounded, so a large tree cannot make them unbounded.

const researchJournalStorageKey = 'kinship-atlas:research-journal:v1';

// The journal entry types, in the order the editor offers them.
const journalEntryTypes = [
  { id: 'note', label: 'Research Note' },
  { id: 'search', label: 'Search Attempt' },
  { id: 'evidence', label: 'Evidence Review' },
  { id: 'archive', label: 'Archive Visit' },
  { id: 'source-review', label: 'Source Review' },
  { id: 'discovery', label: 'Discovery' },
  { id: 'brick-wall', label: 'Brick Wall Analysis' },
  { id: 'general', label: 'General Note' }
];

const hypothesisStatuses = [
  { id: 'open', label: 'Open' },
  { id: 'likely', label: 'Likely' },
  { id: 'verified', label: 'Verified' },
  { id: 'rejected', label: 'Rejected' }
];

// personId -> { journal: [entry], hypotheses: [hypothesis] }
let researchJournal = new Map();
let researchJournalLoadedKey = '';

function researchJournalTreeKey() {
  return state.fileName || '(no tree)';
}

function journalEntryId() {
  return `jnl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function hypothesisId() {
  return `hyp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

// One journal entry, normalised from anything a saved file might hold.
function journalNormalizeEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  const personId = String(raw.personId || '').trim();
  if (!id || !personId) return null;
  const type = journalEntryTypes.some((entry) => entry.id === raw.type) ? raw.type : 'note';
  return {
    id,
    personId,
    date: String(raw.date || '').slice(0, 10),
    type,
    title: String(raw.title || '').slice(0, 200),
    notes: String(raw.notes || '').slice(0, 8000),
    tags: Array.isArray(raw.tags) ? raw.tags.map((tag) => String(tag).slice(0, 40)).filter(Boolean).slice(0, 20) : [],
    sources: Array.isArray(raw.sources) ? raw.sources.map((id) => String(id).slice(0, 40)).filter(Boolean).slice(0, 40) : [],
    timestamp: Number(raw.timestamp) || Date.now()
  };
}

function hypothesisNormalize(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  const personId = String(raw.personId || '').trim();
  if (!id || !personId) return null;
  const confidence = Number(raw.confidence);
  return {
    id,
    personId,
    title: String(raw.title || '').slice(0, 200),
    description: String(raw.description || '').slice(0, 8000),
    confidence: Number.isFinite(confidence) ? Math.min(100, Math.max(0, Math.round(confidence))) : 50,
    supporting: String(raw.supporting || '').slice(0, 4000),
    contradicting: String(raw.contradicting || '').slice(0, 4000),
    status: hypothesisStatuses.some((entry) => entry.id === raw.status) ? raw.status : 'open',
    timestamp: Number(raw.timestamp) || Date.now()
  };
}

function researchJournalLoad() {
  const key = researchJournalTreeKey();
  if (researchJournalLoadedKey === key) return researchJournal;
  researchJournalLoadedKey = key;
  researchJournal = new Map();
  let saved = null;
  try { saved = readSelection(researchJournalStorageKey); } catch { saved = null; }
  const trees = saved && typeof saved === 'object' && saved.trees && typeof saved.trees === 'object' ? saved.trees : {};
  const people = trees[key] && typeof trees[key] === 'object' ? trees[key] : {};
  for (const [personId, record] of Object.entries(people)) {
    const journal = (Array.isArray(record?.journal) ? record.journal : []).map(journalNormalizeEntry).filter(Boolean);
    const hypotheses = (Array.isArray(record?.hypotheses) ? record.hypotheses : []).map(hypothesisNormalize).filter(Boolean);
    const workspaceNotesMigrated = record?.workspaceNotesMigrated === true;
    if (journal.length || hypotheses.length || workspaceNotesMigrated) {
      researchJournal.set(personId, { journal, hypotheses, workspaceNotesMigrated });
    }
  }
  return researchJournal;
}

function researchJournalSave() {
  let saved = null;
  try { saved = readSelection(researchJournalStorageKey); } catch { saved = null; }
  const trees = saved && typeof saved === 'object' && saved.trees && typeof saved.trees === 'object' ? { ...saved.trees } : {};
  const people = {};
  for (const [personId, record] of researchJournal) {
    if (!record.journal.length && !record.hypotheses.length && !record.workspaceNotesMigrated) continue;
    people[personId] = {
      journal: record.journal.map((entry) => ({ ...entry })),
      hypotheses: record.hypotheses.map((entry) => ({ ...entry })),
      workspaceNotesMigrated: record.workspaceNotesMigrated === true
    };
  }
  trees[researchJournalTreeKey()] = people;
  let ok = false;
  try { ok = storeSelection(researchJournalStorageKey, { version: 1, trees }) !== false; } catch { ok = false; }
  return ok;
}

// The record for a person, created on demand when something is added.
function researchJournalFor(personId, { create = false } = {}) {
  researchJournalLoad();
  const existing = researchJournal.get(personId);
  if (existing || !create) return existing || null;
  const blank = { journal: [], hypotheses: [] };
  researchJournal.set(personId, blank);
  return blank;
}

function journalMigrateWorkspaceNotes(personId, notes) {
  const record = researchJournalFor(personId, { create: true });
  if (record.workspaceNotesMigrated || !notes) return true;
  const previous = record.journal;
  const entries = [];
  const timestamp = Date.now();
  for (let offset = 0; offset < notes.length;) {
    let end = Math.min(offset + 8000, notes.length);
    if (end < notes.length && /[\uD800-\uDBFF]/.test(notes[end - 1])) end--;
    entries.push(journalNormalizeEntry({
      id: journalEntryId(), personId, type: 'note', date: '',
      title: offset ? 'Workspace notes (continued)' : 'Workspace notes',
      notes: notes.slice(offset, end), timestamp
    }));
    offset = end;
  }
  record.journal = [...previous, ...entries];
  // Keep the marker even if every migrated entry is later deleted. A failed
  // cleanup of the old store must not resurrect deliberately removed notes.
  record.workspaceNotesMigrated = true;
  if (!researchJournalSave()) {
    record.journal = previous;
    record.workspaceNotesMigrated = false;
    return false;
  }
  if (typeof researchIntelligenceResearchChanged === 'function') researchIntelligenceResearchChanged(personId);
  return true;
}

// ---- Journal entries ----

function journalEntries(personId) {
  const record = researchJournalFor(personId);
  if (!record) return [];
  // Newest entry date first, then most recently written.
  return [...record.journal].sort((left, right) => String(right.date).localeCompare(String(left.date))
    || right.timestamp - left.timestamp);
}

function journalSaveEntry(personId, entry) {
  const record = researchJournalFor(personId, { create: true });
  const normalized = journalNormalizeEntry({ ...entry, personId });
  if (!record || !normalized) return null;
  const previous = [...record.journal];
  const index = record.journal.findIndex((item) => item.id === normalized.id);
  if (index >= 0) record.journal[index] = normalized;
  else record.journal.push(normalized);
  if (!researchJournalSave()) { record.journal = previous; return null; }
  if (typeof researchIntelligenceResearchChanged === 'function') researchIntelligenceResearchChanged(personId);
  if (typeof activityResearch === 'function') {
    activityResearch(index >= 0 ? 'journal-updated' : 'journal-added', personId, normalized.title || normalized.type);
  }
  return normalized;
}

function journalDeleteEntry(personId, entryId) {
  const record = researchJournalFor(personId);
  if (!record) return false;
  const before = record.journal.length;
  const previous = record.journal;
  const removed = record.journal.find((item) => item.id === entryId);
  record.journal = record.journal.filter((item) => item.id !== entryId);
  if (record.journal.length === before) return false;
  if (!researchJournalSave()) { record.journal = previous; return false; }
  if (typeof researchIntelligenceResearchChanged === 'function') researchIntelligenceResearchChanged(personId);
  if (typeof activityResearch === 'function' && removed) {
    activityResearch('journal-deleted', personId, removed.title || removed.type);
  }
  return true;
}

// Every journal entry in the tree, newest first, for the Research Centre panel.
function journalRecent(limit = 10) {
  researchJournalLoad();
  const rows = [];
  for (const [personId, record] of researchJournal) {
    for (const entry of record.journal) rows.push({ personId, entry });
  }
  return rows.sort((left, right) => String(right.entry.date).localeCompare(String(left.entry.date))
    || right.entry.timestamp - left.entry.timestamp).slice(0, limit);
}

// ---- Hypotheses ----

function hypothesesFor(personId) {
  const record = researchJournalFor(personId);
  if (!record) return [];
  return [...record.hypotheses].sort((left, right) => right.timestamp - left.timestamp);
}

function hypothesisSave(personId, hypothesis) {
  const record = researchJournalFor(personId, { create: true });
  const normalized = hypothesisNormalize({ ...hypothesis, personId });
  if (!record || !normalized) return null;
  const index = record.hypotheses.findIndex((item) => item.id === normalized.id);
  const previous = index >= 0 ? record.hypotheses[index] : null;
  const previousHypotheses = [...record.hypotheses];
  if (index >= 0) record.hypotheses[index] = normalized;
  else record.hypotheses.push(normalized);
  if (!researchJournalSave()) { record.hypotheses = previousHypotheses; return null; }
  if (typeof researchIntelligenceResearchChanged === 'function') researchIntelligenceResearchChanged(personId);
  if (typeof activityResearch === 'function') {
    // A status change is its own milestone; otherwise it is an add or an update.
    let type = index >= 0 ? 'hypothesis-updated' : 'hypothesis-added';
    if (normalized.status !== (previous?.status || '')) {
      if (normalized.status === 'verified') type = 'hypothesis-verified';
      else if (normalized.status === 'rejected') type = 'hypothesis-rejected';
    }
    activityResearch(type, personId, normalized.title || 'Hypothesis');
  }
  return normalized;
}

function hypothesisDelete(personId, id) {
  const record = researchJournalFor(personId);
  if (!record) return false;
  const before = record.hypotheses.length;
  const previous = record.hypotheses;
  record.hypotheses = record.hypotheses.filter((item) => item.id !== id);
  if (record.hypotheses.length === before) return false;
  if (!researchJournalSave()) { record.hypotheses = previous; return false; }
  if (typeof researchIntelligenceResearchChanged === 'function') researchIntelligenceResearchChanged(personId);
  if (typeof activityResearch === 'function') activityResearch('hypothesis-updated', personId, 'Hypothesis removed');
  return true;
}

// Counts for the dashboard, computed from the loaded (cached) store only.
function journalSummary() {
  researchJournalLoad();
  let entries = 0;
  let hypotheses = 0;
  let open = 0;
  for (const record of researchJournal.values()) {
    entries += record.journal.length;
    hypotheses += record.hypotheses.length;
    open += record.hypotheses.filter((item) => item.status === 'open' || item.status === 'likely').length;
  }
  return { entries, hypotheses, open };
}
