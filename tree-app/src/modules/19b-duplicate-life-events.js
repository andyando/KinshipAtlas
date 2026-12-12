// Duplicate life events: same owner, type and date, followed by conservative text matching.
const duplicateLifeEventThreshold = 80;
const duplicateLifeEventHighThreshold = 95;

function duplicateLifeEventText(value, place = false) {
  const words = String(value || '').normalize('NFKD').replace(/\p{M}/gu, '')
    .toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/);
  const aliases = place ? { vic: 'victoria', nsw: 'new south wales', qld: 'queensland', tas: 'tasmania' }
    : { cert: 'certificate', univ: 'university', dept: 'department', regt: 'regiment' };
  return words.map((word) => Object.hasOwn(aliases, word) ? aliases[word] : word).join(' ');
}

function duplicateLifeEventDate(value) {
  let date = String(value || '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (!/\d/.test(date)) return '';
  const iso = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) {
    const month = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][Number(iso[2]) - 1];
    if (month && Number(iso[3]) >= 1 && Number(iso[3]) <= 31) date = `${Number(iso[3])} ${month} ${iso[1]}`;
  }
  return date.replace(/^0(\d) ([A-Z]{3} \d{4})$/, '$1 $2');
}

function duplicateLifeEventSimilarity(left, right) {
  if (left === right) return 1;
  if (!left || !right) return 0;
  if (JSON.stringify(left.match(/\d+/g)) !== JSON.stringify(right.match(/\d+/g))) return 0;
  const dice = (a, b) => {
    let common = 0;
    for (const token of a) if (b.has(token)) common += 1;
    return 2 * common / (a.size + b.size || 1);
  };
  const pairs = (text) => new Set(Array.from({ length: Math.max(0, text.length - 1) }, (_, index) => text.slice(index, index + 2)));
  return Math.max(dice(new Set(left.split(' ')), new Set(right.split(' '))), dice(pairs(left), pairs(right)));
}

function duplicateLifeEventRead(record, start, end, typedConfigs) {
  const lines = record.lines.slice(start, end);
  const first = parseGedcomField(lines[0]);
  const fields = new Map();
  const extras = [];
  const identity = [lines[0]];
  for (let index = 1; index < lines.length; index += 1) {
    const field = parseGedcomField(lines[index]);
    if (field?.level !== 2) { identity.push(lines[index]); continue; }
    let stop = index + 1;
    while (stop < lines.length && (parseGedcomField(lines[stop])?.level ?? 3) > 2) stop += 1;
    let text = field.value;
    for (const line of lines.slice(index + 1, stop)) {
      const continuation = parseGedcomField(line);
      if (continuation?.level === 3 && ['CONC', 'CONT'].includes(continuation.tag)) {
        text += `${continuation.tag === 'CONT' ? '\n' : ''}${continuation.value}`;
      }
    }
    if (!fields.has(field.tag)) fields.set(field.tag, []);
    fields.get(field.tag).push(text);
    if (!['SOUR', 'OBJE'].includes(field.tag)) identity.push(...lines.slice(index, stop));
    if (!['DATE', 'TYPE', 'PLAC', 'TITL', 'NOTE', 'SOUR', 'OBJE', '_NOTABLE'].includes(field.tag)) {
      extras.push(...lines.slice(index, stop));
    }
    index = stop - 1;
  }
  const one = (tag) => (fields.get(tag) || []).join('\n');
  const date = one('DATE');
  const dateKey = fields.get('DATE')?.length === 1 ? duplicateLifeEventDate(date) : '';
  const detail = one('TYPE');
  const config = first.tag === 'EVEN' ? typedConfigs.get(duplicateLifeEventText(detail)) : null;
  const typeKey = first.tag === 'EVEN' ? config?.key || 'OTHER' : first.tag;
  const name = [first.tag !== 'EVEN' || !config ? detail : '', one('TITL')].filter(Boolean).join(' / ');
  const description = /^[YN]$/i.test(first.value.trim()) ? '' : first.value;
  const values = { place: one('PLAC'), name, description, notes: one('NOTE') };
  const normalized = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, duplicateLifeEventText(value, key === 'place')]));
  return {
    record, start, end, lines, identity, typeKey, date, dateKey, values, normalized,
    label: config?.label || (first.tag === 'EVEN' ? 'Other' : eventNames[first.tag] || first.tag),
    extras: duplicateLifeEventText(extras.join('\n')),
    ambiguous: (fields.get('TYPE')?.length || 0) > 1
  };
}

function duplicateLifeEventScore(left, right) {
  if (left.typeKey === 'RESI' && right.typeKey === 'RESI' && !left.date && !right.date
      && !left.ambiguous && !right.ambiguous && left.identity.length === right.identity.length
      && left.identity.every((line, index) => line === right.identity[index])) {
    return { confidence: 100, similarities: {}, exactUndated: true };
  }
  if (left.typeKey === 'RESI' && right.typeKey === 'RESI' && left.dateKey && left.dateKey === right.dateKey
      && !left.ambiguous && !right.ambiguous && left.extras === right.extras
      && left.normalized.place === right.normalized.place && left.normalized.name === right.normalized.name
      && ((left.normalized.description && !left.normalized.notes && !right.normalized.description
        && left.normalized.description === right.normalized.notes)
        || (right.normalized.description && !right.normalized.notes && !left.normalized.description
          && right.normalized.description === left.normalized.notes))) {
    return { confidence: 95, similarities: { place: 100, description: 100, notes: 100 },
      reviewNote: 'Identical Residence text is stored as a description on one event and a note on the other. Review the full records before deleting.' };
  }
  if (left.typeKey !== right.typeKey || !left.dateKey || left.dateKey !== right.dateKey
      || left.ambiguous || right.ambiguous || left.extras !== right.extras) return null;
  if (left.typeKey === 'MILT') {
    const branches = (event) => [...new Set(Object.values(event.normalized).join(' ')
      .match(/\b(?:army|navy|airforce|raf|raaf|ran|usaf|usn|usmc|infantry|artillery|cavalry)\b/g) || [])].sort().join(' ');
    if (branches(left) !== branches(right)) return null;
  }
  const weights = { place: 30, name: 25, description: 30, notes: 15 };
  const minimum = { place: 0.75, name: 0.8, description: 0.8, notes: 0.65 };
  const similarities = {};
  let total = 0;
  let weight = 0;
  for (const [field, importance] of Object.entries(weights)) {
    const a = left.normalized[field];
    const b = right.normalized[field];
    if (!a && !b) continue;
    const similarity = duplicateLifeEventSimilarity(a, b);
    if (a && b && similarity < minimum[field]) return null;
    similarities[field] = Math.round(similarity * 100);
    total += similarity * importance;
    weight += importance;
  }
  if (!weight && !['BIRT', 'DEAT', 'BURI', 'CREM'].includes(left.typeKey)) return null;
  const rawScore = weight ? 100 * total / weight : 100;
  if (rawScore < duplicateLifeEventThreshold) return null;
  return { confidence: Math.round(rawScore), similarities };
}

function scanDuplicateLifeEvents(records) {
  const result = { sourceRecords: records, snapshots: new Map(), candidates: [], events: 0, undated: 0, comparisons: 0, limitedBuckets: 0 };
  const typedConfigs = new Map();
  for (const config of lifeEventTypes.filter((entry) => entry.type)) {
    for (const alias of [config.type, config.label, config.key]) typedConfigs.set(duplicateLifeEventText(alias), config);
  }
  for (const record of records) {
    if (!['INDI', 'FAM'].includes(record.tag)) continue;
    const personIds = record.tag === 'INDI' ? [record.xref] : [...new Set(record.lines.map(parseGedcomField)
      .filter((field) => field?.level === 1 && ['HUSB', 'WIFE'].includes(field.tag)).map((field) => splitXref(field.value)).filter(Boolean))];
    if (!personIds.length) continue;
    const buckets = new Map();
    for (let start = 1; start < record.lines.length; start += 1) {
      const field = parseGedcomField(record.lines[start]);
      if (field?.level !== 1 || !eventTags.has(field.tag)) continue;
      const end = lifeEventBlockEnd(record.lines, start);
      const event = duplicateLifeEventRead(record, start, end, typedConfigs);
      result.events += 1;
      start = end - 1;
      if (!event.dateKey && (event.typeKey !== 'RESI' || event.date)) { result.undated += 1; continue; }
      const key = JSON.stringify([event.typeKey, event.dateKey]);
      if (!buckets.has(key)) buckets.set(key, { anchors: [], exact: new Map(), comparisons: 0, limited: false });
      const bucket = buckets.get(key);
      const fingerprint = JSON.stringify(event.dateKey ? [event.normalized, event.extras, event.ambiguous] : event.identity);
      let keeper = bucket.exact.get(fingerprint);
      let score = keeper ? duplicateLifeEventScore(keeper, event) : null;
      if (!score) {
        keeper = null;
        for (const anchor of event.dateKey ? bucket.anchors : []) {
          // Exact hashing continues after the fuzzy budget, without quadratic dense-group scans.
          if (bucket.comparisons >= 10000) {
            if (!bucket.limited) { bucket.limited = true; result.limitedBuckets += 1; }
            break;
          }
          bucket.comparisons += 1;
          result.comparisons += 1;
          const match = duplicateLifeEventScore(anchor, event);
          if (match && (!score || match.confidence > score.confidence)) { keeper = anchor; score = match; }
        }
      }
      if (score) {
        if (!result.snapshots.has(record)) result.snapshots.set(record, [...record.lines]);
        result.candidates.push({ id: `duplicate-event-${result.candidates.length}`, keeper, event, personIds, ...score });
      } else {
        bucket.anchors.push(event);
        bucket.exact.set(fingerprint, event);
      }
    }
  }
  result.candidates.sort((a, b) => b.confidence - a.confidence || a.event.start - b.event.start);
  return result;
}

function deleteSelectedDuplicateLifeEvents(scan, selectedIds, records) {
  if (scan.sourceRecords !== records) throw new Error('The tree changed. Scan again before deleting.');
  const ids = new Set(selectedIds);
  const candidates = new Map(scan.candidates.map((candidate) => [candidate.id, candidate]));
  const selected = [...ids].map((id) => {
    const candidate = candidates.get(id);
    if (!candidate || candidate.confidence < duplicateLifeEventThreshold
        || !duplicateLifeEventScore(candidate.keeper, candidate.event)) throw new Error('A selection is not a detected high-confidence duplicate. Scan again.');
    return candidate;
  });
  const affected = new Map();
  const current = new Set(records);
  const retained = new Map();
  for (const candidate of selected) {
    if (!retained.has(candidate.keeper.record)) retained.set(candidate.keeper.record, new Set());
    retained.get(candidate.keeper.record).add(candidate.keeper.start);
  }
  for (const candidate of selected) {
    const record = candidate.event.record;
    if (retained.get(record)?.has(candidate.event.start)) {
      throw new Error('A retained event cannot also be selected for deletion.');
    }
    if (!affected.has(record)) {
      const original = scan.snapshots.get(record);
      if (!current.has(record) || !original || original.length !== record.lines.length
          || record.lines.some((line, index) => line !== original[index])) throw new Error('An affected record changed after scanning. Scan again before deleting.');
      affected.set(record, []);
    }
    affected.get(record).push(candidate.event);
  }
  for (const [record, events] of affected) {
    const lines = [...record.lines];
    for (const event of events.sort((a, b) => b.start - a.start)) lines.splice(event.start, event.end - event.start);
    record.lines = lines;
  }
  return { removed: selected.length, personIds: [...new Set(selected.flatMap((candidate) => candidate.personIds))] };
}

let duplicateLifeEventReview = null;

function duplicateLifeEventSelectionSummary(review) {
  const candidates = review.scan.candidates.filter((candidate) => review.selected.has(candidate.id));
  const people = new Set(candidates.flatMap((candidate) => candidate.personIds));
  return `Duplicates selected: ${candidates.length.toLocaleString()}. Events to be removed: ${candidates.length.toLocaleString()}. People affected: ${people.size.toLocaleString()}.`;
}

function renderDuplicateLifeEventReview() {
  const review = duplicateLifeEventReview;
  const dialog = document.querySelector('#duplicateLifeEventsDialog');
  const scan = review.scan;
  const list = dialog.querySelector('#duplicateLifeEventsList');
  if (review.error) {
    dialog.querySelector('#duplicateLifeEventsSummary').textContent = 'Scan failed. Results are unavailable; scan again before selecting any deletions.';
    dialog.querySelector('#duplicateLifeEventsSummary').classList.remove('maintenance-result-success');
    list.replaceChildren();
    dialog.querySelector('#duplicateLifeEventsSelected').textContent = '';
    dialog.querySelector('#duplicateLifeEventsScanNotes').textContent = '';
    dialog.querySelector('#duplicateLifeEventsPage').textContent = '';
    for (const id of ['Delete', 'SelectAll', 'Clear', 'Previous', 'Next']) dialog.querySelector(`#duplicateLifeEvents${id}`).disabled = true;
    return;
  }
  const people = new Set(scan.candidates.flatMap((candidate) => candidate.personIds));
  const high = scan.candidates.filter((candidate) => candidate.confidence >= duplicateLifeEventHighThreshold).length;
  dialog.querySelector('#duplicateLifeEventsSummary').textContent = `Duplicate candidates found: ${scan.candidates.length.toLocaleString()}. People affected: ${people.size.toLocaleString()}. High confidence (95%+): ${high.toLocaleString()}.`;
  dialog.querySelector('#duplicateLifeEventsSummary').classList.toggle('maintenance-result-success', !scan.candidates.length);
  const groups = new Map();
  for (const candidate of scan.candidates) {
    const personId = candidate.personIds[0];
    if (!groups.has(personId)) groups.set(personId, []);
    groups.get(personId).push(candidate);
  }
  const ordered = [...groups.values()].flat();
  const pages = Math.max(1, Math.ceil(ordered.length / 40));
  review.page = Math.min(review.page, pages - 1);
  list.replaceChildren();
  let personId = null;
  for (const candidate of ordered.slice(review.page * 40, (review.page + 1) * 40)) {
    if (personId !== candidate.personIds[0]) {
      personId = candidate.personIds[0];
      const heading = document.createElement('h3');
      heading.textContent = state.people.get(personId)?.name || personId;
      list.append(heading);
    }
    const card = document.createElement('article');
    card.className = 'duplicate-life-event-card';
    const label = document.createElement('label');
    label.className = 'duplicate-life-event-selection';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = review.selected.has(candidate.id);
    checkbox.dataset.duplicateEventId = candidate.id;
    checkbox.setAttribute('aria-label', `Delete Event B: ${candidate.event.label}, ${candidate.event.date}, ${state.people.get(personId)?.name || personId}`);
    checkbox.onchange = () => {
      if (checkbox.checked) review.selected.add(candidate.id); else review.selected.delete(candidate.id);
      updateDuplicateLifeEventSelections();
    };
    const confidence = document.createElement('strong');
    confidence.textContent = `Confidence: ${candidate.confidence}% - ${candidate.confidence >= duplicateLifeEventHighThreshold ? 'High' : 'Medium-high'}`;
    label.append(checkbox, confidence);
    const explanation = document.createElement('p');
    explanation.className = 'duplicate-life-event-explanation';
    explanation.textContent = [candidate.exactUndated ? 'Exact undated Residence match (event fields identical; review sources and attachments)' : 'Same event type',
      ...(candidate.exactUndated ? [] : ['Same date']), ...Object.entries(candidate.similarities)
      .map(([field, similarity]) => `${({ name: 'Event name', place: 'Place', description: 'Description', notes: 'Notes' })[field]} similarity ${similarity}%`),
      ...(candidate.reviewNote ? [candidate.reviewNote] : [])].join(' | ');
    card.append(label, explanation);
    if (candidate.event.record.tag === 'FAM') {
      const shared = document.createElement('p');
      shared.textContent = `Shared family event: affects ${candidate.personIds.map((id) => state.people.get(id)?.name || id).join(' and ')}.`;
      card.append(shared);
    }
    const comparison = document.createElement('div');
    comparison.className = 'duplicate-life-event-comparison';
    for (const [event, title] of [[candidate.keeper, 'Retain Event A'], [candidate.event, 'Delete Event B only if checked']]) {
      const panel = document.createElement('section');
      const heading = document.createElement('h4');
      heading.textContent = title;
      const text = document.createElement('p');
      text.className = 'duplicate-life-event-text';
      text.textContent = [`${event.label} | ${event.date}`, ...Object.entries(event.values)
        .filter(([, value]) => value).map(([field, value]) => `${({ name: 'Event name', place: 'Place', description: 'Description', notes: 'Notes' })[field]}: ${value}`)].join('\n');
      const raw = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'All event fields (GEDCOM, citations and attachments)';
      const pre = document.createElement('pre');
      pre.textContent = event.lines.join('\n');
      raw.append(summary, pre);
      panel.append(heading, text, raw);
      comparison.append(panel);
    }
    card.append(comparison);
    list.append(card);
  }
  dialog.querySelector('#duplicateLifeEventsPage').textContent = `Page ${review.page + 1} of ${pages}`;
  dialog.querySelector('#duplicateLifeEventsPrevious').disabled = review.page === 0;
  dialog.querySelector('#duplicateLifeEventsNext').disabled = review.page + 1 >= pages;
  dialog.querySelector('#duplicateLifeEventsScanNotes').textContent = `${scan.events.toLocaleString()} events checked; ${scan.undated.toLocaleString()} without a usable date skipped. Undated Residence events require identical event fields; sources and attachments remain available for review. `
    + (scan.limitedBuckets ? `${scan.limitedBuckets.toLocaleString()} very large type/date groups reached the fuzzy comparison limit; remaining events in those groups were checked for exact matches only. Review these groups manually.` : 'Only candidates scoring 80% or higher are shown. No events have been automatically deleted.');
  updateDuplicateLifeEventSelections();
}

function updateDuplicateLifeEventSelections() {
  const review = duplicateLifeEventReview;
  const dialog = document.querySelector('#duplicateLifeEventsDialog');
  dialog.querySelector('#duplicateLifeEventsSelected').textContent = duplicateLifeEventSelectionSummary(review);
  dialog.querySelector('#duplicateLifeEventsDelete').disabled = review.busy || !review.selected.size;
  dialog.querySelector('#duplicateLifeEventsSelectAll').disabled = review.busy || !review.scan.candidates.length;
  dialog.querySelector('#duplicateLifeEventsClear').disabled = review.busy || !review.selected.size;
}

async function runDuplicateLifeEventScan() {
  const review = duplicateLifeEventReview;
  const dialog = document.querySelector('#duplicateLifeEventsDialog');
  review.busy = true;
  review.error = '';
  dialog.querySelector('#duplicateLifeEventsStatus').textContent = 'Scanning life events...';
  dialog.querySelectorAll('button, input').forEach((element) => { element.disabled = true; });
  try {
    await new Promise((resolve) => setTimeout(resolve, 0));
    review.scan = scanDuplicateLifeEvents(state.gedcomRecords);
    review.selected.clear();
    review.page = 0;
    dialog.querySelector('#duplicateLifeEventsStatus').textContent = review.scan.candidates.length
      ? 'Review both events and their citations before selecting any deletions.' : 'No likely duplicate life events found.';
  } catch (error) {
    console.error('Duplicate life event scan failed:', error);
    review.error = String(error.message || error);
    review.selected.clear();
    dialog.querySelector('#duplicateLifeEventsStatus').textContent = `Scan failed: ${error.message || error}`;
  } finally {
    review.busy = false;
    dialog.querySelectorAll('button, input').forEach((element) => { element.disabled = false; });
    renderDuplicateLifeEventReview();
  }
}

function openDuplicateLifeEventsDialog() {
  const dialog = document.querySelector('#duplicateLifeEventsDialog');
  duplicateLifeEventReview = {
    scan: { candidates: [], events: 0, undated: 0, limitedBuckets: 0 }, selected: new Set(), page: 0, busy: false, error: ''
  };
  dialog.oncancel = (event) => { if (duplicateLifeEventReview.busy) event.preventDefault(); };
  dialog.querySelector('#duplicateLifeEventsScan').onclick = runDuplicateLifeEventScan;
  dialog.querySelector('#duplicateLifeEventsSelectAll').onclick = () => {
    duplicateLifeEventReview.selected = new Set(duplicateLifeEventReview.scan.candidates.map((candidate) => candidate.id));
    renderDuplicateLifeEventReview();
  };
  dialog.querySelector('#duplicateLifeEventsClear').onclick = () => { duplicateLifeEventReview.selected.clear(); renderDuplicateLifeEventReview(); };
  for (const [id, delta] of [['Previous', -1], ['Next', 1]]) {
    dialog.querySelector(`#duplicateLifeEvents${id}`).onclick = () => { duplicateLifeEventReview.page += delta; renderDuplicateLifeEventReview(); };
  }
  dialog.querySelector('#duplicateLifeEventsDelete').onclick = () => {
    const confirm = document.querySelector('#duplicateLifeEventsConfirmDialog');
    confirm.querySelector('#duplicateLifeEventsConfirmSummary').textContent = duplicateLifeEventSelectionSummary(duplicateLifeEventReview);
    confirm.querySelector('#duplicateLifeEventsConfirmDelete').onclick = deleteReviewedDuplicateLifeEvents;
    showModalFocused(confirm);
  };
  renderDuplicateLifeEventReview();
  showModalFocused(dialog);
  runDuplicateLifeEventScan();
}

async function deleteReviewedDuplicateLifeEvents() {
  const review = duplicateLifeEventReview;
  if (review.busy || !review.selected.size) return;
  const dialog = document.querySelector('#duplicateLifeEventsDialog');
  document.querySelector('#duplicateLifeEventsConfirmDialog').close();
  review.busy = true;
  dialog.querySelectorAll('button, input').forEach((element) => { element.disabled = true; });
  try {
    const result = deleteSelectedDuplicateLifeEvents(review.scan, review.selected, state.gedcomRecords);
    reparseGedcomRecords();
    state.history = [];
    state.historyIndex = -1;
    analyticsInvalidate();
    markGedcomDirty();
    render();
    if (researchMode) renderResearchCentre();
    if (state.treeMaintenanceMode) renderTreeMaintenance();
    const saved = await saveGedcomFile({ interactive: true });
    review.scan = scanDuplicateLifeEvents(state.gedcomRecords);
    review.selected.clear();
    review.page = 0;
    dialog.querySelector('#duplicateLifeEventsStatus').textContent = saved
      ? `Deleted ${result.removed.toLocaleString()} selected duplicate event${result.removed === 1 ? '' : 's'} and saved the GEDCOM. Retained events and files on disk were kept.`
      : `Deleted ${result.removed.toLocaleString()} selected duplicate event${result.removed === 1 ? '' : 's'} in this tab, but the GEDCOM is not saved. Use Save to GEDCOM to keep these changes.`;
    showToast(dialog.querySelector('#duplicateLifeEventsStatus').textContent);
  } catch (error) {
    console.error('Duplicate life event deletion failed:', error);
    dialog.querySelector('#duplicateLifeEventsStatus').textContent = `Deletion or saving failed: ${error.message || error}. Any unsaved changes remain in this tab.`;
    showToast(dialog.querySelector('#duplicateLifeEventsStatus').textContent);
  } finally {
    review.busy = false;
    dialog.querySelectorAll('button, input').forEach((element) => { element.disabled = false; });
    renderDuplicateLifeEventReview();
  }
}
