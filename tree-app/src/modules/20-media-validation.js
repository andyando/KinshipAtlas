// ---------------------------------------------------------------------------
// 20. Media validation (missing files, invalid paths, broken links)
// ---------------------------------------------------------------------------
// Checks every media path recorded in the GEDCOM against the files in the
// linked media folder and sorts the findings into three kinds:
//
//   missing  a path that points at a file the media folder does not contain
//   invalid  a path the app cannot safely link to the folder: empty, a web or
//            network address, or an absolute path outside the media folder
//   broken   a reference that resolves to no file in the folder (a FILE line
//            the app's own media resolver cannot open)
//
// The path check only reads; scanning also adopts new person-folder attachments.
// Confirmed cleanup removes the reported FILE references
// through the usual GEDCOM save path; it never deletes files on disk.

const mediaValidationKinds = {
  missing: { label: 'Missing files', description: 'Recorded in the GEDCOM and a supported attachment type, but not found in the media folder.', icon: 'folder' },
  invalid: { label: 'Invalid paths', description: 'A path the app cannot link to a file in the media folder.', icon: 'info' },
  unsupported: { label: 'Unsupported types', description: 'A file type Kinship Atlas does not handle yet. These are listed for reference and are never counted as missing files.', icon: 'document' },
  broken: { label: 'Unchecked links', description: 'No media folder is linked, so nothing can confirm these files exist.', icon: 'duplicateRelation' }
};

let mediaValidationFindings = [];
let mediaValidationBusy = false;
let mediaValidationSummaryText = '';

function mediaValidationElements() {
  const dialog = document.querySelector('#mediaValidationDialog');
  return {
    dialog,
    summary: dialog.querySelector('#mediaValidationSummary'),
    summaryBox: dialog.querySelector('#mediaValidationSummaryBox'),
    search: dialog.querySelector('#mediaValidationSearch'),
    list: dialog.querySelector('#mediaValidationList'),
    status: dialog.querySelector('#mediaValidationStatus'),
    count: dialog.querySelector('#mediaValidationCount'),
    scan: dialog.querySelector('#mediaValidationScanButton'),
    deleteAll: dialog.querySelector('#mediaValidationDeleteAllButton')
  };
}

// True for a path that cannot be a file in the media folder, with the reason.
// A web address is recognised by its scheme. A rooted path ("C:\...",
// "\\server\share", "/home/...") still works when its last part names a file
// the media folder holds, which is what repointGedcomFiles and
// resolveMediaFile do; only a rooted path that names nothing in the folder is
// invalid.
function mediaValidationPathProblem(path, knownNames) {
  const raw = String(path || '').trim().replace(/^"(.*)"$/, '$1').trim();
  if (!raw) return 'The path is empty, so no file can be opened.';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) || /^www\./i.test(raw)) return 'The path is a web address, not a file in the media folder.';
  const windowsRooted = /^[a-z]:[\\/]/i.test(raw);
  const uncRooted = /^\\\\[^\\]+\\/.test(raw);
  const posixRooted = /^\/(?!\/)/.test(raw) && !/^\/media\//i.test(raw);
  if (!windowsRooted && !uncRooted && !posixRooted) return '';
  const segments = raw.replace(/\\/g, '/').split('/').filter(Boolean);
  const fileName = segments.at(-1) || '';
  if (!fileName) return 'The path names a folder, not a file.';
  if (knownNames.has(fileName.toLocaleLowerCase())) return '';
  return 'The path points outside the media folder and no file with that name is in it.';
}

// The last path segment, used as a finding's file name. A recorded path may be
// quoted or use backslashes, so it is split the same way the resolver does.
function mediaValidationFileName(path) {
  const segments = String(path || '').trim().replace(/^"|"$/g, '').replace(/\\/g, '/').split('/');
  return segments[segments.length - 1] || '';
}

// Every file name the media folder holds, lower-cased: the folder handle's
// index when the folder is open in this tab, otherwise the helper's listing.
function mediaValidationKnownNames() {
  const names = new Set();
  for (const [name, files] of state.mediaIndex?.byName || []) {
    if (files?.length) names.add(String(name).toLocaleLowerCase());
  }
  for (const relativePath of state.folderMediaFiles?.keys() || []) {
    const name = relativePath.split('/').at(-1);
    if (name) names.add(name.toLocaleLowerCase());
  }
  return names;
}

// One reference per actual FILE line, including empty paths and shared media
// records. Keeping its location lets cleanup remove only the reported link.
function mediaValidationReferences() {
  const references = [];
  const recordPeople = (record) => {
    if (record.tag === 'INDI') return state.people.has(record.xref) ? [record.xref] : [];
    const family = record.tag === 'FAM' ? state.families.get(record.xref) : null;
    return family ? [...new Set([family.husbandId, family.wifeId, ...(family.childIds || [])].filter((id) => state.people.has(id)))] : [];
  };
  const objectPeople = new Map();
  for (const record of state.gedcomRecords) {
    const ids = recordPeople(record);
    for (const line of record.lines) {
      const field = parseGedcomField(line);
      if (field?.tag !== 'OBJE') continue;
      const pointer = splitXref(field.value);
      if (!pointer) continue;
      if (!objectPeople.has(pointer)) objectPeople.set(pointer, new Set());
      for (const id of ids) objectPeople.get(pointer).add(id);
    }
  }
  for (const record of state.gedcomRecords) {
    if (record.tag === 'HEAD') continue;
    const people = new Set(recordPeople(record));
    if (record.tag === 'OBJE') {
      for (const id of objectPeople.get(record.xref) || []) people.add(id);
    }
    const personIds = [...people];
    const names = personIds.map((id) => state.people.get(id).name).join(', ');
    const owner = record.tag === 'OBJE'
      ? `Media @${record.xref}@${names ? ` · ${names}` : ''}`
      : names || `${record.tag} @${record.xref || ''}@`;
    let event = '';
    for (let lineIndex = 1; lineIndex < record.lines.length; lineIndex += 1) {
      const line = record.lines[lineIndex];
      const field = parseGedcomField(line);
      if (!field) continue;
      if (field.level === 1) event = eventTags.has(field.tag) ? field.tag : '';
      if (field.tag !== 'FILE') continue;
      if (mediaOrganiseHelpers().isGedcomFileReference(field.value)) continue;
      references.push({
        path: field.value.trim(), owner, recordId: personIds[0] || '', personIds,
        event, gedcomRecord: record, lineIndex, line
      });
    }
  }
  return references;
}

// The scan itself: read-only, and usable without the dialog. A recorded path is
// judged once, in this order:
//   invalid  the path itself cannot be a file in the media folder
//   missing  the path is usable but the linked folder holds no such file
//   broken   no media folder is linked, so nothing can confirm the file exists;
//            the path is reported as a link that cannot be checked
function scanMediaValidation() {
  if (!state.people.size) throw new Error('Open a GEDCOM first.');
  const linked = treeMaintenanceIsMediaLinked();
  const knownNames = mediaValidationKnownNames();
  const byPath = new Map();
  for (const reference of mediaValidationReferences()) {
    const key = normalizeMediaPath(reference.path);
    const mapKey = key || `\u0000empty:${reference.recordId}:${reference.event}`;
    if (!byPath.has(mapKey)) byPath.set(mapKey, { reference, references: [] });
    byPath.get(mapKey).references.push(reference);
  }
  const findings = [];
  for (const entry of byPath.values()) {
    const path = entry.reference.path;
    const problem = mediaValidationPathProblem(path, knownNames);
    let kind = '';
    let detail = '';
    if (problem) { kind = 'invalid'; detail = problem; }
    else if (resolveMediaFile(path)) { continue; }
    // An unsupported type is never a missing file: the app simply does not
    // handle it, so it is reported separately and only for reference.
    else if (!isSupportedAttachment(path)) { kind = 'unsupported'; detail = 'This file type is not supported yet, so it is not counted as missing.'; }
    else if (linked) { kind = 'missing'; detail = 'The media folder has no file at this path.'; }
    else { kind = 'broken'; detail = 'No media folder is linked, so this reference cannot be checked.'; }
    // One row per reference, so every person affected is named.
    for (const reference of entry.references) {
      findings.push({
        kind,
        detail,
        reference,
        path: reference.path,
        fileName: mediaValidationFileName(reference.path) || reference.path,
        typeLabel: attachmentKindLabel(reference.path),
        owner: reference.owner,
        event: reference.event
      });
    }
  }
  findings.sort((left, right) => (left.fileName + left.path).localeCompare(right.fileName + right.path));
  const counts = { missing: 0, invalid: 0, unsupported: 0, broken: 0 };
  for (const finding of findings) counts[finding.kind] += 1;
  return {
    linked,
    findings,
    counts: {
      ...counts,
      records: new Set(findings.map((finding) => finding.reference.recordId)).size,
      distinctPaths: byPath.size,
      total: findings.length
    }
  };
}

function renderMediaValidation() {
  const ui = mediaValidationElements();
  const filter = normalizeDirectoryName(ui.search.value.trim());
  const counts = { missing: 0, invalid: 0, unsupported: 0, broken: 0 };
  for (const finding of mediaValidationFindings) counts[finding.kind] += 1;
  ui.deleteAll.disabled = mediaValidationBusy || !(counts.missing + counts.invalid);
  const findings = filter
    ? mediaValidationFindings.filter((finding) => normalizeDirectoryName(`${finding.path} ${finding.owner}`).includes(filter))
    : mediaValidationFindings;
  ui.summaryBox.hidden = false;
  ui.summaryBox.replaceChildren();
  for (const [kind, meta] of Object.entries(mediaValidationKinds)) {
    const tile = document.createElement('div');
    tile.className = `media-validation-tile${counts[kind] ? ' is-flagged' : ''}`;
    const label = document.createElement('span');
    label.className = 'media-validation-tile-label';
    label.textContent = meta.label;
    const value = document.createElement('strong');
    value.className = 'media-validation-tile-value';
    value.textContent = counts[kind].toLocaleString();
    tile.append(label, value);
    tile.title = meta.description;
    ui.summaryBox.append(tile);
  }
  ui.count.textContent = mediaValidationFindings.length
    ? `${findings.length.toLocaleString()} of ${mediaValidationFindings.length.toLocaleString()} shown`
    : '';
  ui.list.replaceChildren();
  if (!mediaValidationFindings.length) {
    const empty = document.createElement('div');
    empty.className = 'duplicate-finder-empty';
    empty.textContent = 'No problems found: every recorded media path points at a file in the media folder.';
    ui.list.append(empty);
    return;
  }
  if (!findings.length) {
    const empty = document.createElement('div');
    empty.className = 'duplicate-finder-empty';
    empty.textContent = 'No finding matches this filter.';
    ui.list.append(empty);
    return;
  }
  for (const kind of Object.keys(mediaValidationKinds)) {
    const group = findings.filter((finding) => finding.kind === kind);
    if (!group.length) continue;
    const section = document.createElement('section');
    const heading = document.createElement('h4');
    heading.className = 'media-validation-heading';
    heading.textContent = `${mediaValidationKinds[kind].label} · ${group.length}`;
    section.append(heading);
    for (const finding of group) section.append(mediaValidationRow(finding));
    ui.list.append(section);
  }
}

function mediaValidationRow(finding) {
  const row = document.createElement('div');
  row.className = 'media-validation-row';
  const file = document.createElement('span');
  file.className = 'media-validation-file';
  file.textContent = finding.fileName;
  file.title = finding.path;
  const where = document.createElement('span');
  where.className = 'media-validation-where';
  const event = finding.event ? eventNames[finding.event] || finding.event : '';
  where.textContent = `${finding.owner}${event ? ` · ${event}` : ''}`;
  const path = document.createElement('code');
  path.className = 'media-validation-path';
  path.textContent = finding.path || '(empty path)';
  const detail = document.createElement('span');
  detail.className = 'media-validation-detail';
  detail.textContent = `${finding.typeLabel} · ${finding.detail}`;
  const open = document.createElement('button');
  open.className = 'dialog-button dialog-button-quiet media-validation-open';
  open.type = 'button';
  open.textContent = 'Open person';
  open.dataset.mediaValidationPerson = finding.reference.recordId;
  open.disabled = !state.people.has(finding.reference.recordId);
  open.addEventListener('click', () => {
    const id = finding.reference.recordId;
    mediaValidationElements().dialog.close();
    setTreeMaintenanceMode(false);
    setFocus(id, true);
  });
  const actions = document.createElement('span');
  actions.className = 'media-validation-actions';
  actions.append(open);
  if (finding.kind === 'missing' || finding.kind === 'invalid') {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'dialog-button dialog-button-danger';
    remove.textContent = 'Delete link';
    remove.disabled = mediaValidationBusy;
    remove.addEventListener('click', () => deleteMediaValidationLinks([finding]));
    actions.append(remove);
  }
  row.append(file, where, path, detail, actions);
  return row;
}

function removeMediaValidationLinks(findings) {
  const current = scanMediaValidation().findings;
  const targets = findings.filter((finding) => finding.kind === 'missing' || finding.kind === 'invalid');
  if (!targets.length) throw new Error('No missing-file or invalid-path links were selected.');
  const records = new Map();
  for (const finding of targets) {
    const reference = finding.reference;
    if (!current.some((item) => (item.kind === 'missing' || item.kind === 'invalid')
      && item.reference.gedcomRecord === reference.gedcomRecord
      && item.reference.lineIndex === reference.lineIndex && item.reference.line === reference.line)) {
      throw new Error('The tree or media folder has changed. Scan media again before deleting links.');
    }
    if (!records.has(reference.gedcomRecord)) records.set(reference.gedcomRecord, new Set());
    records.get(reference.gedcomRecord).add(reference.lineIndex);
  }
  let removed = 0;
  for (const [record, indices] of records) {
    for (const index of [...indices].sort((a, b) => b - a)) {
      removed += removeMediaReferences(record.lines, 1, record.lines.length, (value, lineIndex) => lineIndex === index, () => false, 1);
    }
  }
  const emptyObjects = new Set([...records.keys()].filter((record) => record.tag === 'OBJE'
    && !record.lines.some((line) => parseGedcomField(line)?.tag === 'FILE')).map((record) => record.xref));
  if (emptyObjects.size) {
    for (const record of state.gedcomRecords) {
      removeMediaReferences(record.lines, 1, record.lines.length, () => false, (pointer) => emptyObjects.has(pointer));
    }
    state.gedcomRecords = state.gedcomRecords.filter((record) => !(record.tag === 'OBJE' && emptyObjects.has(record.xref)));
  }
  // Saved extra links must not resurrect a reference removed from the GEDCOM.
  // Keep the extra link if another GEDCOM occurrence still uses the same path.
  const parsed = parseGedcom(serializeGedcomRecords(state.gedcomRecords));
  let additionalChanged = false;
  for (const finding of targets) {
    const key = normalizeMediaPath(finding.path);
    for (const id of finding.reference.personIds) {
      if (parsed.people.get(id)?.mediaPaths.some((path) => normalizeMediaPath(path) === key)) continue;
      const paths = state.additionalMedia.get(id);
      if (!paths) continue;
      const kept = paths.filter((path) => normalizeMediaPath(path) !== key);
      if (kept.length === paths.length) continue;
      if (kept.length) state.additionalMedia.set(id, kept);
      else state.additionalMedia.delete(id);
      additionalChanged = true;
    }
  }
  reparseGedcomRecords();
  markGedcomDirty();
  if (additionalChanged) saveAdditionalMedia();
  savePrimaryMedia();
  render();
  return removed;
}

async function deleteMediaValidationLinks(findings = mediaValidationFindings) {
  if (mediaValidationBusy) return;
  const targets = findings.filter((finding) => finding.kind === 'missing' || finding.kind === 'invalid');
  if (!targets.length) { showToast('No missing-file or invalid-path links to delete.'); return; }
  if (!window.confirm(`Delete ${targets.length} broken file link${targets.length === 1 ? '' : 's'} from the GEDCOM?\n\nOnly the listed missing-file and invalid-path references are removed. A shared media reference affects everyone using it. Files on disk, unsupported types and unchecked links are kept. The GEDCOM is saved afterwards.`)) return;
  mediaValidationBusy = true;
  setMediaValidationBusy(true, 'Deleting broken links…');
  try {
    if (state.mediaDirectoryHandle || state.mediaHelper) await refreshMediaFolderForScan();
    const removed = removeMediaValidationLinks(targets);
    const saved = await saveGedcomFile({ interactive: true });
    showToast(saved
      ? `Removed ${removed} broken file link${removed === 1 ? '' : 's'} and saved the GEDCOM. Files on disk were kept.`
      : `Removed ${removed} broken file link${removed === 1 ? '' : 's'} in this tab, but the GEDCOM is not saved. Use Save to GEDCOM to keep the changes.`);
  } catch (error) {
    console.error('Media link deletion failed:', error);
    showToast(`Media links could not be deleted or saved: ${error.message || error}`);
  } finally {
    mediaValidationBusy = false;
    setMediaValidationBusy(false);
    await runMediaValidation();
  }
}

function setMediaValidationBusy(on, text = 'Checking media paths…') {
  const ui = mediaValidationElements();
  ui.scan.disabled = Boolean(on);
  ui.deleteAll.disabled = Boolean(on) || !mediaValidationFindings.some((finding) => finding.kind === 'missing' || finding.kind === 'invalid');
  for (const button of ui.list.querySelectorAll('button')) {
    button.disabled = Boolean(on) || (button.classList.contains('media-validation-open') && !state.people.has(button.dataset.mediaValidationPerson));
  }
  ui.dialog.setAttribute('aria-busy', on ? 'true' : 'false');
  ui.list.classList.toggle('is-busy', Boolean(on));
  if (!on) {
    ui.status.replaceChildren();
    return;
  }
  const spinner = document.createElement('span');
  spinner.className = 'media-scan-spinner media-organise-spinner';
  spinner.setAttribute('aria-hidden', 'true');
  ui.status.replaceChildren(spinner, document.createTextNode(text));
}

async function runMediaValidation() {
  const ui = mediaValidationElements();
  if (mediaValidationBusy) return;
  mediaValidationBusy = true;
  mediaValidationSummaryText = '';
  setButtonContent(ui.scan, 'scanFace', 'Scanning…');
  setMediaValidationBusy(true);
  try {
    // Let the spinner paint before the synchronous scan runs.
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (state.mediaDirectoryHandle || state.mediaHelper) await refreshMediaFolderForScan();
    const adopted = await adoptMediaInPersonFolders({ refresh: false });
    const result = scanMediaValidation();
    mediaValidationFindings = result.findings;
    const total = result.counts.total;
    const parts = [
      result.counts.missing ? `${result.counts.missing.toLocaleString()} missing file${result.counts.missing === 1 ? '' : 's'}` : '',
      result.counts.invalid ? `${result.counts.invalid.toLocaleString()} invalid path${result.counts.invalid === 1 ? '' : 's'}` : '',
      result.counts.broken ? `${result.counts.broken.toLocaleString()} unchecked link${result.counts.broken === 1 ? '' : 's'}` : '',
      result.counts.unsupported ? `${result.counts.unsupported.toLocaleString()} unsupported type${result.counts.unsupported === 1 ? '' : 's'} (not counted as missing)` : ''
    ].filter(Boolean);
    ui.summary.textContent = !result.linked
      ? 'No media folder is linked, so the recorded paths are only checked for validity. Link a media folder to find missing files.'
      : parts.length
        ? `${total.toLocaleString()} finding${total === 1 ? '' : 's'}: ${parts.join(', ')}.`
        : 'No problems found: every recorded path is a supported type and every file is in the media folder.';
    ui.status.textContent = result.linked
      ? `Checked against ${treeMaintenanceMediaEntries().size.toLocaleString()} file${treeMaintenanceMediaEntries().size === 1 ? '' : 's'} in the media folder.`
      : '';
    mediaValidationSummaryText = ui.status.textContent;
    if (adopted) mediaValidationSummaryText += ` Added ${adopted} new attachment${adopted === 1 ? '' : 's'} from person folders.`;
    renderMediaValidation();
    // Only real problems feed the workspace card: an unsupported type is not
    // something the user can fix here.
    treeMaintenanceStats.mediaValidation = result.counts.missing + result.counts.invalid + result.counts.broken;
  } catch (error) {
    mediaValidationFindings = [];
    ui.summary.textContent = error?.message || 'The media paths could not be checked.';
    ui.list.replaceChildren();
    ui.summaryBox.hidden = true;
    ui.deleteAll.disabled = true;
    treeMaintenanceStats.mediaValidation = null;
  } finally {
    mediaValidationBusy = false;
    setMediaValidationBusy(false);
    // The busy state clears the status line, so the checked-file count is put
    // back afterwards.
    if (mediaValidationSummaryText) ui.status.textContent = mediaValidationSummaryText;
    setButtonContent(ui.scan, 'scanFace', 'Scan media');
    if (state.treeMaintenanceMode) renderTreeMaintenance();
  }
}

function openMediaValidationDialog() {
  const ui = mediaValidationElements();
  if (!ui.dialog) return;
  mediaValidationFindings = [];
  mediaValidationSummaryText = '';
  ui.search.value = '';
  ui.list.replaceChildren();
  ui.summaryBox.hidden = true;
  ui.summaryBox.replaceChildren();
  ui.count.textContent = '';
  ui.status.replaceChildren();
  ui.summary.textContent = 'Checks every media path recorded in the GEDCOM against the files in the linked media folder.';
  if (!state.people.size) ui.summary.textContent = 'Open a GEDCOM first.';
  setButtonContent(ui.scan, 'scanFace', 'Scan media');
  ui.scan.disabled = false;
  ui.deleteAll.disabled = true;
  showModalFocused(ui.dialog);
}

window.KinshipMediaValidation = {
  scan: scanMediaValidation,
  open: openMediaValidationDialog,
  findings: () => mediaValidationFindings
};

const mediaValidationDialog = document.querySelector('#mediaValidationDialog');
if (mediaValidationDialog) {
  mediaValidationDialog.querySelector('#closeMediaValidation').addEventListener('click', () => mediaValidationDialog.close());
  mediaValidationDialog.querySelector('#mediaValidationScanButton').addEventListener('click', runMediaValidation);
  mediaValidationDialog.querySelector('#mediaValidationDeleteAllButton').addEventListener('click', () => deleteMediaValidationLinks());
  mediaValidationDialog.querySelector('#mediaValidationSearch').addEventListener('input', renderMediaValidation);
}
