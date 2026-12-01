// ---------------------------------------------------------------------------
// 26. Media classification tool (Maintenance > Find Media/Attachment Classifications)
// ---------------------------------------------------------------------------
// For every attachment linked to a person, look at the sources recorded against
// the events (and the person) that carry it, read each source's title, author
// and text, and match those words against the keyword rules in module 25. The
// result is a suggestion, never a silent change: the tool shows the current and
// suggested classification, the keyword that matched and why, and the user
// decides which to apply.
//
// Everything here reads the open tree and state.mediaTypes only; it writes a
// classification only when the user approves it, and keeps a snapshot of the
// previous values so the change can be undone.

let mediaClassificationLoaded = false;
let mediaClassificationRuleState = { rules: [], deleted: [] };

function mediaClassificationRulesCurrent() {
  return mediaClassificationRuleState.rules.length || mediaClassificationRuleState.deleted.length
    ? mediaClassificationRuleState.rules
    : defaultMediaClassificationRules;
}

function loadMediaClassificationRules() {
  let saved = null;
  try { saved = readSelection(mediaClassificationStorageKey); } catch { saved = null; }
  const record = saved && typeof saved === 'object' ? saved : {};
  const overrides = (Array.isArray(record.rules) ? record.rules : []).map(mediaClassificationNormalizeRule).filter(Boolean);
  const deleted = (Array.isArray(record.deleted) ? record.deleted : []).map(String);
  // Store overrides only for rules that differ from the built-in defaults, so a
  // saved record stays small and a future default change still applies.
  const defaults = new Map(defaultMediaClassificationRules.map((rule) => [rule.id, rule]));
  mediaClassificationRuleState = {
    rules: overrides.filter((rule) => !defaults.has(rule.id) || JSON.stringify(defaults.get(rule.id)) !== JSON.stringify(rule)),
    deleted
  };
  mediaClassificationLoaded = true;
  return mediaClassificationRuleState;
}

function saveMediaClassificationRules() {
  let saved = false;
  try {
    saved = storeSelection(mediaClassificationStorageKey, {
      version: 1,
      rules: mediaClassificationRuleState.rules,
      deleted: mediaClassificationRuleState.deleted
    }) !== false;
  } catch { saved = false; }
  return saved;
}

// The rule set as shown in Administration: defaults merged with overrides.
function mediaClassificationAllRules() {
  if (!mediaClassificationLoaded) loadMediaClassificationRules();
  return mediaClassificationEffectiveRules({
    rules: mediaClassificationRuleState.rules,
    deleted: mediaClassificationRuleState.deleted
  });
}

// Saves one rule: a default id is stored as an override, a new rule is appended.
function mediaClassificationSaveRule(rule) {
  if (!mediaClassificationLoaded) loadMediaClassificationRules();
  const clean = mediaClassificationNormalizeRule(rule);
  if (!clean) return false;
  const defaults = new Set(defaultMediaClassificationRules.map((entry) => entry.id));
  const existing = mediaClassificationRuleState.rules.findIndex((entry) => entry.id === clean.id);
  if (existing >= 0) mediaClassificationRuleState.rules[existing] = clean;
  else if (!defaults.has(clean.id) || JSON.stringify(defaultMediaClassificationRules.find((entry) => entry.id === clean.id)) !== JSON.stringify(clean)) {
    mediaClassificationRuleState.rules.push(clean);
  }
  mediaClassificationRuleState.deleted = mediaClassificationRuleState.deleted.filter((id) => id !== clean.id);
  return saveMediaClassificationRules();
}

function mediaClassificationDeleteRule(ruleId) {
  if (!mediaClassificationLoaded) loadMediaClassificationRules();
  const id = String(ruleId || '');
  if (!id) return false;
  mediaClassificationRuleState.rules = mediaClassificationRuleState.rules.filter((rule) => rule.id !== id);
  if (defaultMediaClassificationRules.some((rule) => rule.id === id) && !mediaClassificationRuleState.deleted.includes(id)) {
    mediaClassificationRuleState.deleted.push(id);
  }
  return saveMediaClassificationRules();
}

function mediaClassificationSetRuleEnabled(ruleId, enabled) {
  if (!mediaClassificationLoaded) loadMediaClassificationRules();
  const rule = mediaClassificationAllRules().find((entry) => entry.id === ruleId);
  if (!rule) return false;
  return mediaClassificationSaveRule({ ...rule, enabled: Boolean(enabled) });
}

// ---------- Building the suggestions ----------

// The text that describes an attachment: every source cited by the person or by
// an event that carries the file, plus the file's own name. The GEDCOM has no
// source description field beyond TITL/AUTH, so the title, author and (when the
// source text lives in a TEXT/NOTE field) that text are all used.
function mediaClassificationSourceText(path, links) {
  const parts = [];
  const sources = new Set();
  for (const link of links) {
    for (const sourceId of link.sourceIds || []) sources.add(sourceId);
    if (link.kind === 'event' && link.text) parts.push(link.text);
  }
  const sourceNames = [];
  for (const sourceId of sources) {
    const source = state.sources.get(sourceId);
    if (!source) { sourceNames.push(sourceId); continue; }
    const fields = [source.title, source.author, source.text, source.description].filter(Boolean).join(' ');
    parts.push(fields);
    sourceNames.push(source.title || sourceId);
  }
  parts.push(path);
  return { text: parts.join(' '), sourceNames: [...new Set(sourceNames)].filter(Boolean) };
}

// Every attachment in the tree, with the events and people that link it.
function mediaClassificationLinks() {
  const byPath = new Map();
  const add = (path, link) => {
    if (!path) return;
    if (!byPath.has(path)) byPath.set(path, []);
    byPath.get(path).push(link);
  };
  for (const person of state.people.values()) {
    for (const path of person.mediaPaths || []) add(path, { kind: 'person', personId: person.id, sourceIds: person.sourceIds || [] });
    for (const event of person.events || []) {
      const text = [event.title, event.detail, event.place, ...(event.notes || [])].filter(Boolean).join(' ');
      for (const path of event.mediaPaths || []) add(path, { kind: 'event', personId: person.id, eventType: event.type, label: eventNames[event.type] || event.type, sourceIds: event.sources || [], text });
    }
  }
  for (const family of state.families.values()) {
    for (const event of [family.marriage, family.divorce]) {
      for (const path of event?.mediaPaths || []) add(path, { kind: 'event', familyId: family.id, sourceIds: event.sources || [], text: event.place || '' });
    }
  }
  return byPath;
}

// The current classification of a media path, using the same keys the Media
// Library writes (relative path, or a normalised absolute one).
function mediaClassificationCurrent(path) {
  const direct = state.mediaTypes.get(path);
  if (direct) return direct;
  const normalized = normalizeMediaPath(path);
  return state.mediaTypes.get(normalized) || '';
}

function mediaTypeLabelOf(value) {
  const match = mediaTypeOptions.find(([id]) => id === value);
  return match ? match[1] : value ? value : 'Unclassified';
}

// Runs the scan. Each row records everything the review screen needs, so the
// dialog can be filtered and re-rendered without rescanning the tree.
function mediaClassificationScan(rules = mediaClassificationAllRules()) {
  const links = mediaClassificationLinks();
  const rows = [];
  for (const [path, entries] of links) {
    const current = mediaClassificationCurrent(path);
    if (current === 'portrait') continue;
    const { text, sourceNames } = mediaClassificationSourceText(path, entries);
    const suggestion = mediaClassificationFor(text, rules);
    if (!suggestion) continue;
    if (current === suggestion.classification) continue;
    rows.push({
      path,
      current,
      currentLabel: mediaTypeLabelOf(current),
      suggested: suggestion.classification,
      suggestedLabel: mediaTypeLabelOf(suggestion.classification),
      keyword: suggestion.rule.keyword,
      ruleId: suggestion.rule.id,
      reason: suggestion.rule.description || `Matched "${suggestion.rule.keyword}".`,
      sourceName: sourceNames.join('; ') || 'No source recorded',
      people: [...new Set(entries.map((entry) => entry.personId).filter(Boolean))].map((id) => state.people.get(id)?.name || id),
      selected: true
    });
  }
  rows.sort((left, right) => left.path.localeCompare(right.path));
  return rows;
}

let mediaClassificationRows = [];
let mediaClassificationReview = { selected: new Set(), scanLabel: '' };

// Applies a classification to a set of media paths, remembering the previous
// value of each before it is overwritten so the whole batch can be undone.
function mediaClassificationApply(changes) {
  const previous = [];
  let applied = 0;
  for (const { path, classification } of changes) {
    if (!path || !mediaClassificationIds.includes(classification)) continue;
    // Use the key the Media Library already holds for this file, or the
    // normalised spelling it would create, so the library reads the new value.
    const key = state.mediaTypes.has(path) ? path : normalizeMediaPath(path) || path;
    const before = state.mediaTypes.get(key) || '';
    state.mediaTypes.set(key, classification);
    previous.push({ path: key, classification: before });
    applied += 1;
  }
  if (!applied) return { applied: 0, previous };
  saveMediaTypes();
  mediaClassificationUndoStack.push(previous);
  if (state.mediaLibraryMode) renderMediaLibrary();
  return { applied, previous };
}

// The last batch is kept so Undo can restore every file it changed.
const mediaClassificationUndoStack = [];

function mediaClassificationUndo() {
  const previous = mediaClassificationUndoStack.pop();
  if (!previous) return 0;
  for (const { path, classification } of previous) {
    if (classification) state.mediaTypes.set(path, classification);
    else state.mediaTypes.delete(path);
  }
  saveMediaTypes();
  renderMediaLibrary();
  return previous.length;
}
// ---------- Review dialog ----------

// How much of a source name the review table shows before it is cut. Long
// newspaper titles were pushing the other columns out of view. The short form is
// always 50-60 characters, then an ellipsis.
const mediaClassificationSourceMin = 50;
const mediaClassificationSourceMax = 60;

// Builds the display pieces of a source name: a short form for the table and the
// full value, which is never discarded. Returns DOM nodes so the two forms can be
// swapped without rebuilding the cell.
function mediaClassificationSourceParts(fullText) {
  const text = String(fullText || '').trim();
  const short = document.createElement('span');
  short.className = 'media-classification-source-short';
  const long = document.createElement('span');
  long.className = 'media-classification-source-full';
  long.hidden = true;
  if (text.length <= mediaClassificationSourceMax) {
    short.textContent = text;
    return [short];
  }
  // Aim for a word boundary inside the 50-60 character window, so the cut reads
  // naturally and never drops below 50 characters.
  const stretch = text.slice(mediaClassificationSourceMin, mediaClassificationSourceMax);
  const gap = stretch.lastIndexOf(' ');
  const cut = gap >= 0 ? mediaClassificationSourceMin + gap : 55;
  short.textContent = `${text.slice(0, cut).trimEnd()}…`;
  long.textContent = text;
  return [short, long];
}

// Swaps one cell between its short and full form. The full value stays in the DOM
// either way, so nothing is lost and the tooltip still shows it.
function mediaClassificationToggleSource(path) {
  const cell = document.querySelector(`[data-media-classification-source="${CSS.escape(path)}"]`);
  if (!cell) return;
  const expanded = cell.dataset.expanded === 'true';
  const short = cell.querySelector('.media-classification-source-short');
  const long = cell.querySelector('.media-classification-source-full');
  if (long) {
    cell.dataset.expanded = String(!expanded);
    if (short) short.hidden = !expanded;
    long.hidden = expanded;
  }
}

function mediaClassificationDialog() {
  return document.querySelector('#mediaClassificationDialog');
}

// Opens the review screen. Every match starts selected, as requested; the
// researcher can untick rows, change the classification a row will apply, then
// approve the selection or everything.
function openMediaClassificationDialog() {
  if (!state.people.size) {
    showToast('Open a GEDCOM first: classifications come from the sources in the open tree.');
    return;
  }
  if (!mediaClassificationLoaded) loadMediaClassificationRules();
  mediaClassificationRows = mediaClassificationScan();
  mediaClassificationReview = { selected: new Set(mediaClassificationRows.map((row) => row.path)), scanLabel: '' };
  renderMediaClassificationDialog();
  const dialog = mediaClassificationDialog();
  if (dialog && !dialog.open) dialog.showModal();
}

function renderMediaClassificationDialog() {
  const host = document.querySelector('#mediaClassificationContent');
  const summary = document.querySelector('#mediaClassificationSummary');
  const applySelected = document.querySelector('#mediaClassificationApplySelected');
  const applyAll = document.querySelector('#mediaClassificationApplyAll');
  const undo = document.querySelector('#mediaClassificationUndo');
  if (!host) return;
  const rows = mediaClassificationRows;
  host.replaceChildren();
  if (summary) {
    summary.textContent = rows.length
      ? `${rows.length.toLocaleString()} attachment${rows.length === 1 ? '' : 's'} with a different suggested classification · ${mediaClassificationReview.selected.size.toLocaleString()} selected`
      : 'No classification changes suggested. Portraits, matching classifications and attachments without a keyword match are not listed.';
  }
  if (applySelected) applySelected.disabled = !mediaClassificationReview.selected.size;
  if (applyAll) applyAll.disabled = !rows.length;
  if (undo) undo.disabled = !mediaClassificationUndoStack.length;

  if (!rows.length) {
    const empty = document.createElement('p');
    empty.className = 'media-classification-empty';
    empty.textContent = 'Nothing to review. Portraits are always excluded. Only other keyword matches with a different current classification are shown.';
    host.append(empty);
    return;
  }

  const table = document.createElement('div');
  table.className = 'media-classification-table';
  const head = document.createElement('div');
  head.className = 'media-classification-row media-classification-head';
  for (const label of ['', 'Preview', 'File', 'Current', 'Suggested', 'Matched keyword', 'Reason', 'Source']) {
    const cell = document.createElement('span');
    cell.textContent = label;
    head.append(cell);
  }
  table.append(head);

  for (const row of rows) {
    const item = document.createElement('label');
    item.className = 'media-classification-row';
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = mediaClassificationReview.selected.has(row.path);
    check.dataset.mediaClassificationSelect = row.path;
    // A checkbox inside a label: the row's own text is not a link, so this is safe.
    item.append(check);
    const preview = document.createElement('span');
    preview.className = 'media-classification-preview';
    preview.append(mediaLibraryThumbnail({ file: resolveMediaFile(row.path), path: row.path }));
    item.append(preview);

    const file = document.createElement('span');
    file.className = 'media-classification-file';
    file.textContent = row.path.split('/').pop();
    file.title = `${row.path}${row.people.length ? ` · ${row.people.join(', ')}` : ''}`;

    const current = document.createElement('span');
    current.className = 'media-classification-current';
    current.textContent = row.currentLabel;

    const select = document.createElement('select');
    select.dataset.mediaClassificationTarget = row.path;
    select.setAttribute('aria-label', `Classification to apply to ${row.path}`);
    for (const [id, label] of mediaTypeOptions) {
      if (id === 'unclassified') continue;
      select.append(new Option(label, id, false, id === row.suggested));
    }
    select.value = row.suggested;

    const keyword = document.createElement('span');
    keyword.className = 'media-classification-keyword';
    keyword.textContent = row.keyword;

    const reason = document.createElement('span');
    reason.className = 'media-classification-reason';
    reason.textContent = row.reason;

    const source = document.createElement('span');
    source.className = 'media-classification-source';
    // Long source titles made the table unreadable, so the column shows the first
    // 55 characters with an ellipsis. The full value is kept in the title (hover)
    // and may be expanded in place by clicking.
    source.append(...mediaClassificationSourceParts(row.sourceName));
    source.title = row.sourceName;
    source.dataset.mediaClassificationSource = row.path;
    source.dataset.expanded = 'false';
    source.setAttribute('role', 'button');
    source.tabIndex = 0;
    source.setAttribute('aria-label', `${row.sourceName}. Click to show the full source name.`);

    item.append(file, current, select, keyword, reason, source);
    table.append(item);
  }
  host.append(table);
}

// The changes the user approved: selected rows, or every row, using whatever
// classification each row's dropdown currently shows.
function mediaClassificationApprovedChanges(onlySelected) {
  const changes = [];
  for (const row of mediaClassificationRows) {
    if (onlySelected && !mediaClassificationReview.selected.has(row.path)) continue;
    const select = document.querySelector(`[data-media-classification-target="${CSS.escape(row.path)}"]`);
    changes.push({ path: row.path, classification: select ? select.value : row.suggested });
  }
  return changes;
}

function mediaClassificationApprove(onlySelected) {
  const changes = mediaClassificationApprovedChanges(onlySelected);
  const { applied } = mediaClassificationApply(changes);
  if (!applied) {
    showToast('Nothing to update.');
    return;
  }
  // Applied rows leave the review list so what remains is still outstanding.
  const appliedPaths = new Set(changes.map((change) => change.path));
  mediaClassificationRows = mediaClassificationRows.filter((row) => !appliedPaths.has(row.path));
  for (const path of appliedPaths) mediaClassificationReview.selected.delete(path);
  renderMediaClassificationDialog();
  showToast(`${applied.toLocaleString()} classification${applied === 1 ? '' : 's'} updated. Use Undo to put them back.`);
}

function mediaClassificationRequestUndo() {
  const restored = mediaClassificationUndo();
  showToast(restored ? `${restored.toLocaleString()} classification${restored === 1 ? '' : 's'} restored.` : 'There is nothing to undo.');
  renderMediaClassificationDialog();
}
