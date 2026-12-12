// Shared private records and participant references; never expanded into GEDCOM life events.
const familyEventsKey = 'kinship-atlas:family-events:v1';
const familyEventCategories = ['Business', 'Property', 'Migration', 'Settlement', 'Military', 'Agriculture', 'Community',
  'Religion', 'Education', 'Financial', 'Family Milestone', 'Family Gathering', 'Organisation', 'Custom'];
const familyEventRoles = ['Founder', 'Owner', 'Parent', 'Spouse', 'Child', 'Grandchild', 'Sibling', 'Descendant', 'Participant', 'Associated'];
const familyEventStatuses = ['Confirmed', 'Associated'];
const familyEventRuleNames = ['parents', 'spouses', 'siblings', 'children', 'grandchildren', 'allDescendants'];
let familyEventStore = null;
let familyEventLookup = null;
let familyEventGraph = null;
const familyEventEmptyTree = { categories: [...familyEventCategories], events: [], links: {} };

function familyEventTreeKey() { return researchJournalTreeKey(); }
function familyEventModified(event) { return new Date(Math.max(Date.now(), Date.parse(event.modifiedDate) + 1)).toISOString(); }
function familyEventId() { return `fe-${crypto.randomUUID()}`; }
function familyEventText(value, field) {
  if (typeof value !== 'string') throw new Error(`${field} must be text.`);
  return value.trim();
}
function familyEventStrings(value, field) {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || !item.trim())) throw new Error(`${field} must contain nonempty references.`);
  return [...new Set(value.map((item) => item.trim()))];
}
function familyEventNormalize(raw, categories) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid Family Event record.');
  const result = {};
  for (const field of ['id', 'title', 'shortTitle', 'description', 'category', 'startDate', 'endDate', 'location', 'notes',
    'primaryPersonId', 'primaryRole', 'primaryComments', 'primaryRelationship', 'createdDate', 'modifiedDate']) {
    result[field] = familyEventText(raw[field], field);
  }
  if (!/^fe-[a-z0-9-]+$/.test(result.id) || !result.title || !result.primaryPersonId || !categories.includes(result.category) || !familyEventRoles.includes(result.primaryRole)) {
    throw new Error('A Family Event needs an ID, title, category, primary person and valid primary role.');
  }
  if (!historicalEventValidDate(result.startDate, true) || !historicalEventValidDate(result.endDate, true)) throw new Error('Use YYYY, YYYY-MM or YYYY-MM-DD dates.');
  if (result.endDate && !result.startDate) throw new Error('An end date requires a start date.');
  if (result.endDate && timelineDate(result.endDate, true).range.to < timelineDate(result.startDate, true).range.from) throw new Error('End date precedes start date.');
  if (![result.createdDate, result.modifiedDate].every((value) => Number.isFinite(Date.parse(value)))) throw new Error('Invalid creation/modification date.');
  if (Date.parse(result.modifiedDate) < Date.parse(result.createdDate)) throw new Error('Modification date precedes creation.');
  result.sources = familyEventStrings(raw.sources, 'Sources');
  result.media = familyEventStrings(raw.media, 'Media');
  result.primaryImage = raw.primaryImage === undefined ? '' : familyEventText(raw.primaryImage, 'Primary card image');
  if (result.primaryImage && (!result.media.includes(result.primaryImage) || !isRenderableImage(result.primaryImage))) {
    throw new Error('The primary card image must be a linked, browser-displayable image.');
  }
  if (!raw.rules || typeof raw.rules !== 'object' || Array.isArray(raw.rules)) throw new Error('Participant rules are required.');
  result.rules = {};
  for (const name of familyEventRuleNames) {
    if (typeof raw.rules[name] !== 'boolean') throw new Error(`Invalid participant rule: ${name}.`);
    result.rules[name] = raw.rules[name];
  }
  for (const name of ['manualIds', 'excludedIds']) result.rules[name] = familyEventStrings(raw.rules[name], name);
  if (result.rules.excludedIds.includes(result.primaryPersonId)) throw new Error('The primary person cannot be excluded.');
  return result;
}

// Compact tuples avoid repeating event IDs, dates and default notes in large participant snapshots.
function familyEventDecode(event, tuple) {
  return { id: `${event.id}:${tuple[0]}`, familyEventId: event.id, personId: tuple[0],
    relationshipType: familyEventRoles[tuple[1]], participationStatus: familyEventStatuses[tuple[2]],
    notes: tuple[3] || '', createdDate: tuple[4] || event.createdDate, modifiedDate: tuple[5] || tuple[4] || event.createdDate };
}
function familyEventEncode(link, event) {
  const role = familyEventRoles.indexOf(link.relationshipType), status = familyEventStatuses.indexOf(link.participationStatus);
  if (!link.personId || role < 0 || status < 0 || typeof link.notes !== 'string'
    || ![link.createdDate, link.modifiedDate].every((value) => typeof value === 'string' && Number.isFinite(Date.parse(value)))) throw new Error('Invalid participant link.');
  const tuple = [link.personId, role, status];
  if (link.notes || link.createdDate !== event.createdDate || link.modifiedDate !== link.createdDate) tuple.push(link.notes);
  if (link.createdDate !== event.createdDate || link.modifiedDate !== link.createdDate) tuple.push(link.createdDate);
  if (link.modifiedDate !== link.createdDate) tuple.push(link.modifiedDate);
  return tuple;
}
function familyEventValidateTree(raw) {
  if (!raw || !Array.isArray(raw.events) || !raw.links || typeof raw.links !== 'object' || Array.isArray(raw.links)) throw new Error('Invalid Family Event repository.');
  const categories = familyEventStrings(raw.categories, 'Categories');
  if (!familyEventCategories.every((item) => categories.includes(item))) throw new Error('Default Family Event categories are missing.');
  const events = raw.events.map((event) => familyEventNormalize(event, categories));
  const ids = new Set(events.map((event) => event.id));
  if (ids.size !== events.length || Object.keys(raw.links).some((id) => !ids.has(id))) throw new Error('Duplicate events or orphaned Family Event links.');
  const links = {};
  for (const event of events) {
    const rows = raw.links[event.id];
    if (!Array.isArray(rows)) throw new Error(`Missing participants for ${event.title}.`);
    const people = new Set();
    links[event.id] = rows.map((tuple) => {
      if (!Array.isArray(tuple) || tuple.length < 3 || tuple.length > 6 || typeof tuple[0] !== 'string' || !tuple[0]
        || !Number.isInteger(tuple[1]) || !Number.isInteger(tuple[2]) || people.has(tuple[0])) throw new Error('Invalid or duplicate participant.');
      people.add(tuple[0]);
      const decoded = familyEventDecode(event, tuple);
      if (decoded.notes !== (tuple[3] || '') || (tuple[3] !== undefined && typeof tuple[3] !== 'string')) throw new Error('Invalid participant notes.');
      return familyEventEncode(decoded, event);
    });
    if (!people.has(event.primaryPersonId)) throw new Error('Primary person must be linked to the Family Event.');
    if (familyEventRoles[links[event.id].find((tuple) => tuple[0] === event.primaryPersonId)[1]] !== event.primaryRole) throw new Error('Primary person role does not match the participant link.');
  }
  return { categories, events, links };
}
function familyEventsRead() {
  if (familyEventStore) return familyEventStore;
  const raw = readSelection(familyEventsKey);
  if (raw === null || raw === undefined) return familyEventStore = { version: 1, updatedAt: 0, trees: {} };
  if (raw.version !== 1 || !Number.isFinite(raw.updatedAt) || !raw.trees || typeof raw.trees !== 'object' || Array.isArray(raw.trees)) throw new Error('Family Events storage is invalid; nothing was overwritten.');
  const trees = {};
  for (const [key, tree] of Object.entries(raw.trees)) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('Invalid Family Events tree key.');
    trees[key] = familyEventValidateTree(tree);
  }
  return familyEventStore = { version: 1, updatedAt: raw.updatedAt, trees };
}
function familyEventsTree() {
  return familyEventsRead().trees[familyEventTreeKey()] || familyEventEmptyTree;
}
function familyEventsIndex() {
  const tree = familyEventsTree(), key = familyEventTreeKey();
  if (familyEventLookup?.tree === tree && familyEventLookup.key === key) return familyEventLookup;
  const byPerson = new Map(), byId = new Map(tree.events.map((event) => [event.id, event]));
  for (const event of tree.events) for (const tuple of tree.links[event.id]) {
    if (!byPerson.has(tuple[0])) byPerson.set(tuple[0], []);
    byPerson.get(tuple[0]).push({ event, tuple });
  }
  return familyEventLookup = { tree, key, byId, byPerson };
}
function familyEventsFor(personId) {
  return (familyEventsIndex().byPerson.get(personId) || []).map(({ event, tuple }) => ({ event, link: familyEventDecode(event, tuple) }));
}
function familyEventsPersist(tree) {
  const validated = familyEventValidateTree(tree), saved = familyEventsRead(), key = familyEventTreeKey();
  if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('Invalid tree key.');
  const updated = { version: 1, updatedAt: Math.max(Date.now(), saved.updatedAt + 1), trees: { ...saved.trees, [key]: validated } };
  const selections = typeof helperSelections !== 'undefined' && helperSelections ? { ...helperSelections, [familyEventsKey]: updated } : { [familyEventsKey]: updated };
  if (new Blob([JSON.stringify({ selections })]).size > 5 * 1024 * 1024) throw new Error('Family Events exceed the local helper 5 MB selections limit. No changes were saved; reduce the selection or export a backup.');
  if (storeSelection(familyEventsKey, updated) === false) throw new Error('Family Events could not be saved.');
  familyEventStore = updated;
  familyEventLookup = null;
  timelineInvalidate();
}
function familyEventNetwork() {
  if (familyEventGraph?.families === state.families && familyEventGraph.people === state.people) return familyEventGraph;
  const parents = new Map(), children = new Map(), spouses = new Map();
  const add = (map, id, related) => {
    if (!id || !related || id === related) return;
    if (!map.has(id)) map.set(id, new Set());
    map.get(id).add(related);
  };
  for (const family of state.families.values()) {
    add(spouses, family.husbandId, family.wifeId); add(spouses, family.wifeId, family.husbandId);
    for (const child of family.childIds || []) for (const parent of [family.husbandId, family.wifeId]) {
      add(parents, child, parent); add(children, parent, child);
    }
  }
  return familyEventGraph = { families: state.families, people: state.people, parents, children, spouses };
}
function familyEventPreview(primaryPersonId, rules, primaryRole = 'Participant') {
  if (!state.people.has(primaryPersonId) || !familyEventRoles.includes(primaryRole)) throw new Error('Choose an existing primary person and role.');
  const graph = familyEventNetwork(), selected = new Map(), generations = new Set();
  const excluded = new Set(rules.excludedIds || []);
  if (excluded.has(primaryPersonId)) throw new Error('The primary person cannot be excluded.');
  const add = (id, role, depth) => {
    if (!state.people.has(id) || excluded.has(id) || selected.has(id)) return;
    selected.set(id, { personId: id, relationshipType: role, participationStatus: id === primaryPersonId ? 'Confirmed' : 'Associated',
      notes: '', depth });
    generations.add(depth);
  };
  add(primaryPersonId, primaryRole, 0);
  if (rules.parents) for (const id of graph.parents.get(primaryPersonId) || []) add(id, 'Parent', -1);
  if (rules.spouses) for (const id of graph.spouses.get(primaryPersonId) || []) add(id, 'Spouse', 0);
  if (rules.siblings) for (const parent of graph.parents.get(primaryPersonId) || [])
    for (const id of graph.children.get(parent) || []) add(id, 'Sibling', 0);
  const visited = new Set([primaryPersonId]), queue = [[primaryPersonId, 0]];
  if (rules.children || rules.grandchildren || rules.allDescendants) for (let cursor = 0; cursor < queue.length; cursor++) {
    const [id, depth] = queue[cursor];
    if (!rules.allDescendants && depth >= (rules.grandchildren ? 2 : 1)) continue;
    for (const child of graph.children.get(id) || []) {
      if (visited.has(child) || !state.people.has(child)) continue;
      visited.add(child); queue.push([child, depth + 1]);
      if (rules.allDescendants || (depth === 0 && rules.children) || (depth === 1 && rules.grandchildren)) {
        add(child, depth === 0 ? 'Child' : depth === 1 ? 'Grandchild' : 'Descendant', depth + 1);
      }
    }
  }
  for (const id of rules.manualIds || []) {
    if (!state.people.has(id)) throw new Error('A selected participant is unavailable. Remove it or choose a person from this tree.');
    add(id, 'Participant', 0);
  }
  const breakdown = Object.fromEntries(familyEventRoles.map((role) => [role, 0]));
  for (const row of selected.values()) breakdown[row.relationshipType]++;
  return { rows: [...selected.values()], total: selected.size, breakdown, generations: generations.size,
    primaryPersonId, primaryRole, treeKey: familyEventTreeKey(), rulesSignature: familyEventRuleSignature(rules), people: state.people, families: state.families,
    descendants: [...selected.values()].filter((row) => row.depth > 0).length };
}
function familyEventRuleSignature(rules) {
  return JSON.stringify([...familyEventRuleNames.map((name) => rules[name]), [...(rules.manualIds || [])].sort(), [...(rules.excludedIds || [])].sort()]);
}
function familyEventSave(raw, preview, confirmed, expectedModified = null) {
  if (!confirmed) throw new Error('Preview and confirm the participants before saving.');
  const tree = familyEventsTree(), event = familyEventNormalize(raw, tree.categories);
  if (!preview || preview.primaryPersonId !== event.primaryPersonId || preview.primaryRole !== event.primaryRole
    || preview.treeKey !== familyEventTreeKey() || preview.rulesSignature !== familyEventRuleSignature(event.rules)
    || preview.people !== state.people || preview.families !== state.families) throw new Error('Preview is stale. Recalculate participants before saving.');
  const old = tree.events.find((item) => item.id === event.id);
  if ((old?.modifiedDate || null) !== expectedModified) throw new Error('This Family Event changed. Reopen it before saving.');
  if (old && event.createdDate !== old.createdDate) throw new Error('Creation date cannot be changed.');
  if (old) event.modifiedDate = familyEventModified(old);
  const previous = new Map((old ? tree.links[old.id] : []).map((tuple) => [tuple[0], familyEventDecode(old, tuple)]));
  const links = preview.rows.map((row) => {
    const retained = previous.get(row.personId);
    const createdDate = retained?.createdDate || (old ? event.modifiedDate : event.createdDate);
    return familyEventEncode({ ...row, ...(retained || {}), createdDate,
      modifiedDate: retained && row.personId === event.primaryPersonId && retained.relationshipType !== event.primaryRole
        ? event.modifiedDate : retained?.modifiedDate || createdDate,
      ...(row.personId === event.primaryPersonId ? { relationshipType: event.primaryRole } : {}) }, event);
  });
  familyEventsPersist({ ...tree, events: old ? tree.events.map((item) => item.id === event.id ? event : item) : [...tree.events, event],
    links: { ...tree.links, [event.id]: links } });
  return event;
}
function familyEventDelete(id, expectedModified) {
  const tree = familyEventsTree(), event = tree.events.find((item) => item.id === id);
  if (!event || event.modifiedDate !== expectedModified) throw new Error('Family Event changed or is unavailable.');
  const links = { ...tree.links }; delete links[id];
  familyEventsPersist({ ...tree, events: tree.events.filter((item) => item.id !== id), links });
}
function familyEventImport(raw, confirmed = false) {
  if (!confirmed) throw new Error('Review and confirm the Family Event import first.');
  if (!raw || raw.app !== 'Kinship Atlas Family Events' || raw.version !== 1) throw new Error('Not a Family Events backup.');
  const imported = familyEventValidateTree(raw.tree), tree = familyEventsTree(), ids = new Set(tree.events.map((event) => event.id));
  if (imported.events.some((event) => ids.has(event.id))) throw new Error('Import contains existing event IDs. No records were overwritten.');
  familyEventsPersist({ events: [...tree.events, ...imported.events], links: { ...tree.links, ...imported.links },
    categories: [...new Set([...tree.categories, ...imported.categories])] });
}
function familyEventAnalysis() {
  const tree = familyEventsTree(), people = new Set(), categories = new Map(), decades = new Map();
  let links = 0, missingSources = 0, unavailable = 0;
  const largest = [];
  for (const event of tree.events) {
    const count = tree.links[event.id].length; links += count;
    for (const tuple of tree.links[event.id]) { people.add(tuple[0]); if (!state.people.has(tuple[0])) unavailable++; }
    if (!event.sources.length) missingSources++;
    categories.set(event.category, (categories.get(event.category) || 0) + 1);
    const decade = event.startDate ? `${Math.floor(Number(event.startDate.slice(0, 4)) / 10) * 10}s` : 'Undated';
    decades.set(decade, (decades.get(decade) || 0) + 1);
    largest.push({ event, count });
  }
  return { total: tree.events.length, linkedPeople: people.size, links, missingSources, unavailable,
    average: tree.events.length ? links / tree.events.length : 0, categories, decades, largest: largest.sort((a, b) => b.count - a.count) };
}

function familyEventNode(tag, className = '', text = '') { return timelineElement(tag, className, text); }
function familyEventButton(text, action) {
  const fail = (error) => { console.error('Family Event action failed.', error); showToast(error.message); };
  const button = timelineButton(text, () => {
    try { Promise.resolve(action()).catch(fail); } catch (error) { fail(error); }
  });
  if (text === 'Add Family Event') button.prepend(createButtonIcon('calendarPlus'));
  return button;
}
function familyEventDetailButton(text, action) {
  const button = familyEventButton(text, action);
  button.className = 'dialog-button';
  return button;
}
function familyEventRefresh() {
  if (state.selectedId) renderDetails();
  if (state.timelineMode) renderTimelineView();
  if (state.reportsMode) renderReports();
  if (typeof administrationModeIsOn === 'function' && administrationModeIsOn()) renderAdministration();
  if (typeof favouritesModeIsOn === 'function' && favouritesModeIsOn()) renderFavourites();
}
function familyEventDialog(title) {
  const dialog = familyEventNode('dialog', 'dialog family-event-dialog');
  const header = familyEventNode('div', 'dialog-header');
  header.append(familyEventNode('h2', '', title), familyEventButton('Close', () => dialog.close()));
  dialog.append(header);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  return dialog;
}
function familyEventField(form, name, label, value = '', multiline = false) {
  const wrapper = familyEventNode('label', 'family-event-field', label);
  const input = familyEventNode(multiline ? 'textarea' : 'input');
  input.name = name; input.value = value;
  if (!multiline) input.type = 'text';
  wrapper.append(input); form.append(wrapper);
  return input;
}
function familyEventSelect(form, name, label, choices, value) {
  const wrapper = familyEventNode('label', 'family-event-field', label), select = familyEventNode('select');
  select.name = name;
  for (const choice of choices) {
    const option = familyEventNode('option', '', choice); option.value = choice; select.append(option);
  }
  select.value = value; wrapper.append(select); form.append(wrapper); return select;
}
function familyEventPersonField(form, name, label, value) {
  let selectedId = value;
  const input = familyEventField(form, name, label, state.people.get(value)?.name || (value ? 'Unavailable person' : ''));
  const list = familyEventNode('div', 'event-reference-results');
  input.autocomplete = 'off'; form.append(list);
  Object.defineProperty(input, 'personId', { get: () => selectedId });
  const update = () => {
    selectedId = ''; list.replaceChildren();
    const query = input.value.trim().toLocaleLowerCase();
    if (!query) return;
    let count = 0;
    for (const person of state.people.values()) {
      if (!query || !person.name.toLocaleLowerCase().includes(query)) continue;
      const dates = (person.events || []).filter((event) => event.type === 'BIRT' || event.type === 'DEAT')
        .map((event) => `${event.type === 'BIRT' ? 'Born' : 'Died'} ${event.date || 'date unknown'}${event.place ? `, ${event.place}` : ''}`);
      list.append(familyEventButton([person.name, ...dates].join(' | '), () => {
        selectedId = person.id; input.value = person.name; list.replaceChildren();
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }));
      if (++count >= 30) break;
    }
    if (query && !count) list.append(familyEventNode('p', '', 'No matching people. Choose a person from this tree.'));
  };
  input.addEventListener('input', update);
  return input;
}
function familyEventPeopleField(form, name, label, values) {
  let selected = [...values];
  const group = familyEventNode('fieldset'); group.append(familyEventNode('legend', '', label));
  const input = familyEventPersonField(group, name, 'Search people by name', ''), list = familyEventNode('div', 'event-reference-list');
  const draw = () => {
    list.replaceChildren();
    for (const id of selected) {
      const item = familyEventNode('div', 'event-reference-item', state.people.get(id)?.name || 'Unavailable person');
      item.append(familyEventButton('Remove person', () => {
        selected = selected.filter((value) => value !== id); draw();
        group.dispatchEvent(new Event('input', { bubbles: true }));
      })); list.append(item);
    }
  };
  group.append(familyEventButton('Add selected person', () => {
    if (!input.personId) throw new Error('Search by name and choose a person first.');
    selected = [...new Set([...selected, input.personId])]; draw();
    group.dispatchEvent(new Event('input', { bubbles: true }));
  }), list); form.append(group); draw();
  return { ids: () => [...selected] };
}
function eventAttachmentPicker(form, paths = [], primaryImage = null,
  cardHint = 'Choose one attached image for this shared Family Event card in the Life Events of every participant. Removing its attachment link clears the card image.') {
  let linked = [...paths];
  let selectedImage = primaryImage || '';
  const pending = [], group = familyEventNode('fieldset', 'event-reference-picker');
  group.append(familyEventNode('legend', '', 'Attachments and media'));
  const list = familyEventNode('div', 'event-reference-list');
  const search = familyEventField(group, 'attachmentSearch', 'Search existing attachments');
  const results = familyEventNode('div', 'event-reference-results'); results.hidden = true;
  const noImage = familyEventNode('input'); noImage.type = 'radio'; noImage.name = 'primaryCardImage'; noImage.value = '';
  noImage.addEventListener('change', () => { selectedImage = ''; });
  const imageChoice = (item, reference, name) => {
    if (primaryImage === null || !isRenderableImage(name)) return;
    const label = familyEventNode('label', 'family-event-rule', `Use ${name} as primary card image`);
    const input = familyEventNode('input'); input.type = 'radio'; input.name = 'primaryCardImage';
    input.value = name; input.checked = selectedImage === reference;
    input.addEventListener('change', () => { selectedImage = reference; });
    label.prepend(input); item.append(label);
  };
  const draw = () => {
    list.replaceChildren();
    noImage.checked = selectedImage === '';
    for (const path of linked) {
      const name = path.split(/[\\/]/).at(-1), item = familyEventNode('div', 'event-reference-item', name);
      imageChoice(item, path, name);
      item.append(familyEventButton('Remove attachment link', () => {
        linked = linked.filter((value) => value !== path); if (selectedImage === path) selectedImage = ''; draw();
      }));
      list.append(item);
    }
    for (const entry of pending) {
      const item = familyEventNode('div', 'event-reference-item', `${entry.file.name} (${entry.savedName ? 'uploaded' : 'new'})`);
      imageChoice(item, entry, entry.file.name);
      item.append(familyEventButton('Remove new attachment', () => {
        if (selectedImage === entry) selectedImage = '';
        pending.splice(pending.indexOf(entry), 1); draw();
        if (entry.savedName) showToast('The uploaded file remains in the media folder; only this draft link was removed.');
      })); list.append(item);
    }
  };
  const searchFiles = () => {
    results.replaceChildren(); const query = search.value.trim().toLocaleLowerCase(); let count = 0;
    for (const path of treeMaintenanceMediaEntries()) {
      const name = path.split(/[\\/]/).at(-1);
      if (linked.includes(path) || !name.toLocaleLowerCase().includes(query)) continue;
      results.append(familyEventButton(name, () => { linked.push(path); draw(); searchFiles(); }));
      if (++count >= 30) break;
    }
    if (!count) results.append(familyEventNode('p', '', 'No matching attachments in the selected media folder.'));
  };
  const file = familyEventNode('input'); file.type = 'file'; file.multiple = true; file.name = 'newAttachments';
  file.accept = 'image/*,.pdf,.txt,.md,.html,.htm,.doc,.docx,.rtf,.odt,.xls,.xlsx,.csv';
  file.hidden = true;
  file.addEventListener('change', () => familyEventRun(() => {
    const files = [...file.files]; file.value = '';
    if (files.some((item) => !isSupportedMediaFile(item))) throw new Error('Choose supported photos, PDFs or documents.');
    for (const item of files) if (!pending.some((entry) => entry.file.name === item.name && entry.file.size === item.size)) pending.push({ file: item, savedName: null });
    draw();
  }));
  group.append(familyEventButton('Choose existing attachment', async () => {
    await refreshMediaFolderForScan(); results.hidden = false; searchFiles();
  }), results, familyEventButton('Add attachments', () => {
    if (!['folder', 'helper'].includes(mediaSaveMode())) throw new Error('Choose a writable media folder or start the local helper before adding attachments.');
    file.click();
  }), file, list, familyEventNode('p', 'event-reference-hint', 'New files are copied to your selected media folder when you save. Existing files stay in place; removing a link does not delete a file.'));
  if (primaryImage !== null) {
    const label = familyEventNode('label', 'family-event-rule', 'No primary card image'); label.prepend(noImage);
    group.append(label, familyEventNode('p', 'event-reference-hint', cardHint));
  }
  search.addEventListener('input', () => { results.hidden = false; searchFiles(); }); form.append(group); draw();
  return { paths: () => [...new Set([...linked, ...pending.map((entry) => entry.savedName).filter(Boolean)])],
    primaryImage: () => typeof selectedImage === 'string' ? selectedImage : selectedImage.savedName || '',
    save: async () => {
      const mode = mediaSaveMode(), directory = state.mediaDirectoryHandle;
      for (const entry of pending) if (!entry.savedName) {
        try { entry.savedName = await storeMediaFile(entry.file, mode, directory, ''); }
        catch (error) { throw new Error(`Could not save ${entry.file.name}: ${error.message}`); }
      }
      draw(); return [...new Set([...linked, ...pending.map((entry) => entry.savedName)])];
    } };
}
function familyEventSourcePicker(form, ids) {
  let linked = [...ids];
  const drafts = [], group = familyEventNode('fieldset', 'event-reference-picker');
  group.append(familyEventNode('legend', '', 'Sources'));
  const search = familyEventField(group, 'sourceSearch', 'Search existing sources by title');
  const results = familyEventNode('div', 'event-reference-results'), list = familyEventNode('div', 'event-reference-list');
  const draw = () => {
    list.replaceChildren();
    for (const id of linked) {
      const item = familyEventNode('div', 'event-reference-item', state.sources.get(id)?.title || 'Unavailable source');
      item.append(familyEventButton('Remove source link', () => { linked = linked.filter((value) => value !== id); draw(); }));
      list.append(item);
    }
    for (const title of drafts) {
      const item = familyEventNode('div', 'event-reference-item', `${title} (new)`);
      item.append(familyEventButton('Remove new source', () => { drafts.splice(drafts.indexOf(title), 1); draw(); })); list.append(item);
    }
  };
  const searchSources = (browse = false) => {
    results.replaceChildren(); const query = search.value.trim().toLocaleLowerCase(); let count = 0;
    if (!query && !browse) return;
    for (const source of state.sources.values()) {
      if (linked.includes(source.id) || !(source.title || '').toLocaleLowerCase().includes(query)) continue;
      results.append(familyEventButton(source.title || 'Untitled source', () => { linked.push(source.id); draw(); searchSources(); }));
      if (++count >= 30) break;
    }
    if (!count) results.append(familyEventNode('p', '', 'No matching sources. You can create a new source below.'));
  };
  search.addEventListener('input', () => searchSources());
  group.append(familyEventButton('Choose existing source', () => searchSources(true)), results);
  const title = familyEventField(group, 'newSourceTitle', 'New source title');
  group.append(familyEventButton('Add new source', () => {
    const value = title.value.replace(/\s+/g, ' ').trim();
    if (!value) throw new Error('Enter a title for the new source.');
    if (!drafts.some((item) => item.toLocaleLowerCase() === value.toLocaleLowerCase())) drafts.push(value); title.value = ''; draw();
  }), list, familyEventNode('p', 'event-reference-hint', 'New source records are created in the GEDCOM only when you confirm and save this event.'));
  form.append(group); draw();
  return { collect: () => {
    const reserved = new Set(state.gedcomRecords.map((record) => record.xref)), sources = [...linked], newSources = [];
    for (const title of drafts) {
      const existing = [...state.sources.values()].find((source) => (source.title || '').trim().toLocaleLowerCase() === title.toLocaleLowerCase());
      if (existing) { sources.push(existing.id); continue; }
      let number = 1; while (reserved.has(`S${number}`)) number++;
      const id = `S${number}`; reserved.add(id); sources.push(id); newSources.push({ id, title });
    }
    return { sources: [...new Set(sources)], newSources };
  } };
}
function familyEventNew(personId) {
  const now = new Date().toISOString();
  return { id: familyEventId(), title: '', shortTitle: '', description: '', category: 'Family Milestone', startDate: '', endDate: '',
    location: '', notes: '', sources: [], media: [], primaryImage: '', primaryPersonId: personId || '', primaryRole: 'Participant',
    primaryComments: '', primaryRelationship: '', createdDate: now, modifiedDate: now,
    rules: { ...Object.fromEntries(familyEventRuleNames.map((name) => [name, false])), manualIds: [], excludedIds: [] } };
}
function openFamilyEventEditor(personId = state.selectedId, eventId = '', duplicate = false) {
  const original = eventId ? familyEventsIndex().byId.get(eventId) : null;
  if (eventId && !original) throw new Error('Family Event is unavailable.');
  const base = original ? JSON.parse(JSON.stringify(original)) : familyEventNew(personId);
  if (duplicate) { base.id = familyEventId(); base.title += ' (copy)'; base.createdDate = new Date().toISOString(); }
  const dialog = familyEventDialog(original ? duplicate ? 'Duplicate Family Event' : 'Edit Family Event' : 'Create Family Event');
  dialog.dataset.familyEventEditor = base.id;
  const form = familyEventNode('form', 'family-event-form');
  for (const [name, label] of [['title', 'Title'], ['shortTitle', 'Short Title'], ['startDate', 'Start Date (YYYY, YYYY-MM or YYYY-MM-DD)'],
    ['endDate', 'End Date (optional)'], ['location', 'Location']]) familyEventField(form, name, label, base[name]);
  familyEventSelect(form, 'category', 'Category', familyEventsTree().categories, base.category);
  for (const [name, label] of [['description', 'Description'], ['notes', 'Notes'], ['primaryComments', 'Primary Person Comments'],
    ['primaryRelationship', 'Primary Person Relationship To Event']]) familyEventField(form, name, label, base[name], true);
  const primary = familyEventPersonField(form, 'primaryPersonId', 'Primary person (search by name)', base.primaryPersonId);
  familyEventSelect(form, 'primaryRole', 'Primary Person Role', familyEventRoles, base.primaryRole);
  const sources = familyEventSourcePicker(form, base.sources), media = eventAttachmentPicker(form, base.media, base.primaryImage);
  const rules = familyEventNode('fieldset'); rules.append(familyEventNode('legend', '', 'Participant rules'));
  const labels = ['Include Parents', 'Include Spouse(s)', 'Include Siblings', 'Include Children', 'Include Grandchildren', 'Apply To All Descendants'];
  familyEventRuleNames.forEach((name, index) => {
    const label = familyEventNode('label', 'family-event-rule', labels[index]), input = familyEventNode('input');
    input.type = 'checkbox'; input.name = name; input.checked = base.rules[name]; label.prepend(input); rules.append(label);
  });
  const manual = familyEventPeopleField(rules, 'manualPerson', 'Additional participants', base.rules.manualIds);
  const excluded = familyEventPeopleField(rules, 'excludedPerson', 'Excluded participants', base.rules.excludedIds);
  form.append(rules);
  const previewPanel = familyEventNode('div', 'family-event-preview');
  const confirmation = familyEventNode('label', 'family-event-rule', 'I confirm the reviewed participant selection.');
  const confirmed = familyEventNode('input'); confirmed.type = 'checkbox'; confirmed.name = 'confirmParticipants'; confirmed.disabled = true; confirmation.prepend(confirmed);
  const errorPanel = familyEventNode('p', 'form-error'); errorPanel.setAttribute('role', 'alert');
  let preview = null, fingerprint = '', graphSnapshot = null;
  const treeKey = familyEventTreeKey();
  const readRules = () => ({ ...Object.fromEntries(familyEventRuleNames.map((name) => [name, form.elements.namedItem(name).checked])),
    manualIds: manual.ids(), excludedIds: excluded.ids() });
  const signature = () => JSON.stringify([primary.personId, form.elements.namedItem('primaryRole').value, readRules()]);
  const makePreview = familyEventButton('Preview participants / Refresh descendants', () => {
    preview = familyEventPreview(primary.personId, readRules(), form.elements.namedItem('primaryRole').value);
    if (original) {
      const retained = new Map(familyEventsTree().links[original.id].map((tuple) => [tuple[0], familyEventDecode(original, tuple)]));
      preview.rows = preview.rows.map((row) => ({ ...row, ...(retained.has(row.personId) ? {
        relationshipType: row.personId === primary.personId ? form.elements.namedItem('primaryRole').value : retained.get(row.personId).relationshipType,
        participationStatus: retained.get(row.personId).participationStatus, notes: retained.get(row.personId).notes } : {}) }));
      preview.breakdown = Object.fromEntries(familyEventRoles.map((role) => [role, 0]));
      for (const row of preview.rows) preview.breakdown[row.relationshipType]++;
    }
    fingerprint = signature(); graphSnapshot = [state.people, state.families];
    confirmed.checked = false; confirmed.disabled = false; previewPanel.replaceChildren();
    previewPanel.append(familyEventNode('strong', '', `${preview.total.toLocaleString()} people selected; ${preview.generations} generations affected.`));
    if (original && !duplicate) {
      const before = new Set(familyEventsTree().links[original.id].map((tuple) => tuple[0])), after = new Set(preview.rows.map((row) => row.personId));
      previewPanel.append(familyEventNode('p', 'family-event-notice', `${[...after].filter((id) => !before.has(id)).length} links added; ${
        [...before].filter((id) => !after.has(id)).length} links removed by this reviewed selection.`));
    }
    const list = familyEventNode('ul');
    for (const role of ['Parent', 'Spouse', 'Sibling', 'Child', 'Grandchild', 'Descendant']) list.append(familyEventNode('li', '', `${role}: ${preview.breakdown[role]}`));
    list.append(familyEventNode('li', '', `All selected descendants: ${preview.descendants}`)); previewPanel.append(list);
    const members = familyEventNode('ul');
    for (const row of preview.rows.slice(0, 100)) members.append(familyEventNode('li', '', `${state.people.get(row.personId)?.name} (${row.relationshipType}; ${row.participationStatus})`));
    if (preview.total > 100) members.append(familyEventNode('li', '', 'First 100 shown. All reviewed rule matches will be linked; participants can be browsed in pages after saving.'));
    previewPanel.append(members);
  });
  const save = familyEventNode('button', 'button button-primary', 'Confirm and save Family Event'); save.type = 'submit'; save.disabled = true;
  const invalidatePreview = () => {
    if (preview && signature() !== fingerprint) { preview = null; confirmed.checked = false; confirmed.disabled = true; }
    save.disabled = !preview || !confirmed.checked;
  };
  form.addEventListener('input', invalidatePreview); form.addEventListener('change', invalidatePreview);
  confirmed.addEventListener('change', () => { save.disabled = !preview || !confirmed.checked; });
  form.addEventListener('submit', async (event) => {
    event.preventDefault(); errorPanel.textContent = '';
    try {
      if (familyEventTreeKey() !== treeKey || !preview || signature() !== fingerprint
        || graphSnapshot[0] !== state.people || graphSnapshot[1] !== state.families) throw new Error('Tree or participant rules changed. Preview the participants again.');
      save.disabled = true; form.inert = true;
      const citations = sources.collect();
      const updated = { ...base, rules: readRules(), sources: citations.sources, media: media.paths(), primaryImage: media.primaryImage(), modifiedDate: new Date().toISOString() };
      for (const name of ['title', 'shortTitle', 'description', 'category', 'startDate', 'endDate', 'location', 'notes',
        'primaryRole', 'primaryComments', 'primaryRelationship']) updated[name] = form.elements.namedItem(name).value.trim();
      updated.primaryPersonId = primary.personId;
      familyEventNormalize(updated, familyEventsTree().categories);
      updated.media = await media.save();
      updated.primaryImage = media.primaryImage();
      if (!dialog.isConnected || familyEventTreeKey() !== treeKey || signature() !== fingerprint) throw new Error('The editor or participants changed during upload. Saved attachments remain in the media folder; reopen or preview again to link them.');
      familyEventSave(updated, preview, confirmed.checked, original && !duplicate ? original.modifiedDate : null);
      if (citations.newSources.length) { commitNewSources(citations.newSources); reparseGedcomRecords(); markGedcomDirty(); }
      dialog.close(); familyEventRefresh(); showToast('Family Event saved. Personal facts were not changed.');
    } catch (error) {
      console.error('Family Event save failed.', error); errorPanel.textContent = error.message;
      if (!dialog.isConnected) showToast(error.message);
    }
    finally { form.inert = false; save.disabled = !preview || !confirmed.checked; }
  });
  form.append(makePreview, previewPanel, confirmation, save, errorPanel); dialog.append(form); showModalFocused(dialog);
}
function familyEventCard(event) {
  const card = familyEventNode('div', 'event-item family-event-card'); card.dataset.familyEvent = event.id;
  const icon = familyEventNode('span', 'event-icon'); icon.append(createButtonIcon('tree'));
  const body = familyEventNode('span');
  const button = familyEventNode('button', 'family-event-open'); button.type = 'button';
  button.append(familyEventNode('strong', 'event-label', event.shortTitle || event.title),
    familyEventNode('span', 'family-event-badge', 'Family Event'),
    familyEventNode('span', 'event-detail', familyEventDate(event)));
  if (event.primaryImage) {
    const file = resolveMediaFile(event.primaryImage);
    if (file && isImageFile(file)) {
      const thumbnail = familyEventNode('span', 'event-media-thumb'), image = familyEventNode('img');
      image.src = mediaUrl(file); image.alt = `Primary card image: ${file.name}`; image.loading = 'lazy';
      image.addEventListener('error', () => thumbnail.replaceWith(familyEventNode('span', 'event-media-missing', 'Primary card image could not be loaded.')));
      thumbnail.append(image); button.append(thumbnail);
    } else button.append(familyEventNode('span', 'event-media-missing', 'Primary card image unavailable in the selected media folder.'));
  }
  body.append(button);
  if (event.location) {
    const place = familyEventNode('span', 'event-place-row');
    place.append(familyEventNode('span', 'family-event-location', event.location));
    const map = makePlaceMapButton(event.location); if (map) place.append(map);
    const detail = familyEventNode('span', 'event-detail'); detail.append(place); body.append(detail);
  }
  card.append(icon, body);
  card.addEventListener('click', () => familyEventRun(() => openFamilyEventDetails(event.id)));
  return card;
}
function familyEventRun(action) {
  try { return action(); } catch (error) { console.error('Family Events failed.', error); showToast(error.message); return null; }
}
function familyEventDate(event) { return [event.startDate || 'Undated', event.endDate].filter(Boolean).join(' - '); }
function openFamilyEventDetails(id) {
  const event = familyEventsIndex().byId.get(id);
  if (!event) throw new Error('Family Event is unavailable.');
  const dialog = familyEventDialog(event.title); dialog.dataset.familyEventDetails = id;
  dialog.classList.add('app-dialog');
  dialog.querySelector('.dialog-header button').className = 'dialog-button dialog-button-quiet';
  const body = familyEventNode('div', 'family-event-detail-body historical-event-dialog-body');
  const fields = familyEventNode('dl', 'historical-event-detail-fields');
  for (const [label, value] of [['Category', event.category], ['Date range', familyEventDate(event)],
    ['Location', event.location], ['Description', event.description], ['Notes', event.notes],
    ['Primary Person', state.people.get(event.primaryPersonId)?.name || 'Unavailable person'], ['Primary Role', event.primaryRole],
    ['Primary Comments', event.primaryComments], ['Relationship To Event', event.primaryRelationship]]) {
    const description = familyEventNode('dd', '', value || 'Not recorded');
    if (label === 'Location' && value) {
      const map = makePlaceMapButton(value); if (map) description.append(map);
    }
    fields.append(familyEventNode('dt', '', label), description);
  }
  body.append(fields, familyEventNode('p', 'family-event-notice', 'Shared Family Event. A family association does not establish personal participation or inherited influence.'));
  for (const source of event.sources) body.append(familyEventNode('p', '', `Source: ${state.sources.get(source)?.title || 'Unavailable source'}`));
  if (!event.sources.length) body.append(familyEventNode('p', '', 'No sources recorded.'));
  const media = renderEventMedia({ mediaPaths: event.media }, { imageGallery: true }); if (media) body.append(media);
  const actions = familyEventNode('div', 'dialog-actions family-event-detail-actions');
  actions.append(eventFavouriteButton('family', id),
    familyEventDetailButton('Edit Family Event', () => { dialog.close(); openFamilyEventEditor(event.primaryPersonId, id); }),
    familyEventDetailButton('View Participants / Manage Links', () => openFamilyEventParticipants(id)),
    familyEventDetailButton('View Family Timeline', () => openFamilyEventReport(event.primaryPersonId, 'Timeline')),
    familyEventDetailButton('Open Primary Person', () => { if (!state.people.has(event.primaryPersonId)) throw new Error('Primary person is unavailable.'); dialog.close(); setFocus(event.primaryPersonId); }));
  body.append(actions);
  const remove = familyEventNode('label', 'family-event-rule', 'Confirm deletion of this shared event and all its links (not people, sources or media).');
  const checked = familyEventNode('input'); checked.type = 'checkbox'; remove.prepend(checked);
  const deleteButton = familyEventDetailButton('Delete Family Event', () => {
    if (!checked.checked) throw new Error('Confirm deletion first.');
    familyEventDelete(id, event.modifiedDate); dialog.close(); familyEventRefresh();
  });
  deleteButton.classList.add('dialog-button-danger');
  body.append(remove, deleteButton); dialog.append(body); showModalFocused(dialog);
}
function openFamilyEventParticipants(id) {
  const dialog = familyEventDialog('Family Event participants'); dialog.dataset.familyEventParticipants = id;
  const tools = familyEventNode('div', 'family-event-actions'), body = familyEventNode('div');
  const search = familyEventField(tools, 'participantSearch', 'Find linked person by name');
  const additional = familyEventPersonField(tools, 'additionalPerson', 'Add participant (search by name)', '');
  let page = 0;
  const draw = () => {
    const tree = familyEventsTree(), event = familyEventsIndex().byId.get(id);
    if (!event) throw new Error('Family Event was deleted.');
    const tuples = tree.links[id], query = search.value.trim().toLocaleLowerCase();
    const rows = query ? tuples.filter((row) => (state.people.get(row[0])?.name || 'Unavailable person').toLocaleLowerCase().includes(query)) : tuples;
    page = Math.max(0, Math.min(page, Math.ceil(rows.length / 100) - 1)); body.replaceChildren();
    const breakdown = new Map();
    for (const tuple of tuples) breakdown.set(familyEventRoles[tuple[1]], (breakdown.get(familyEventRoles[tuple[1]]) || 0) + 1);
    body.append(familyEventNode('p', 'family-event-notice', `${tuples.length} linked people. ${[...breakdown].map(([role, count]) => `${role}: ${count}`).join('; ')}`));
    const updateLink = (personId, update) => {
      const current = familyEventsTree(), latest = current.events.find((item) => item.id === id);
      if (!latest || latest.modifiedDate !== event.modifiedDate) throw new Error('Event changed; reopen participant management.');
      const timestamp = familyEventModified(latest);
      const updated = { ...latest, modifiedDate: timestamp, rules: { ...latest.rules } };
      if (personId === latest.primaryPersonId && update?.relationshipType) updated.primaryRole = update.relationshipType;
      let changed = current.links[id];
      if (update === null) {
        if (personId === latest.primaryPersonId) throw new Error('The primary person cannot be removed.');
        changed = changed.filter((tuple) => tuple[0] !== personId);
        updated.rules.excludedIds = [...new Set([...updated.rules.excludedIds, personId])];
        updated.rules.manualIds = updated.rules.manualIds.filter((value) => value !== personId);
      } else changed = changed.map((tuple) => tuple[0] === personId ? familyEventEncode({ ...familyEventDecode(latest, tuple), ...update, modifiedDate: timestamp }, updated) : tuple);
      familyEventsPersist({ ...current, events: current.events.map((item) => item.id === id ? updated : item), links: { ...current.links, [id]: changed } });
      draw(); familyEventRefresh();
    };
    for (const tuple of rows.slice(page * 100, (page + 1) * 100)) {
      const link = familyEventDecode(event, tuple), row = familyEventNode('div', 'family-event-participant');
      const heading = familyEventNode('strong', '', state.people.get(link.personId)?.name || 'Unavailable person');
      const role = familyEventSelect(row, 'role', 'Relationship Type', familyEventRoles, link.relationshipType);
      const status = familyEventSelect(row, 'status', 'Participation Status', familyEventStatuses, link.participationStatus);
      const notes = familyEventField(row, 'notes', 'Link Notes', link.notes);
      row.append(heading, familyEventButton('Save link', () => updateLink(link.personId, { relationshipType: role.value, participationStatus: status.value, notes: notes.value })),
        familyEventButton('Remove participant', () => updateLink(link.personId, null)),
        familyEventButton('Open Person', () => { if (!state.people.has(link.personId)) throw new Error('Person is unavailable.'); dialog.close(); setFocus(link.personId); }));
      body.append(row);
    }
    body.append(familyEventNode('p', '', `${rows.length} matches; page ${page + 1}`),
      familyEventButton('Previous page', () => { page--; draw(); }), familyEventButton('Next page', () => { page++; draw(); }));
  };
  tools.append(familyEventButton('Add participant', () => {
    const tree = familyEventsTree(), event = familyEventsIndex().byId.get(id), personId = additional.personId;
    if (!state.people.has(personId) || tree.links[id].some((row) => row[0] === personId)) throw new Error('Choose an existing person not already linked.');
    if (!event) throw new Error('Family Event was deleted.');
    const now = familyEventModified(event), updated = { ...event, modifiedDate: now, rules: { ...event.rules,
      manualIds: [...new Set([...event.rules.manualIds, personId])], excludedIds: event.rules.excludedIds.filter((value) => value !== personId) } };
    const tuple = familyEventEncode({ personId, relationshipType: 'Participant', participationStatus: 'Associated', notes: '', createdDate: now, modifiedDate: now }, updated);
    familyEventsPersist({ ...tree, events: tree.events.map((item) => item.id === id ? updated : item), links: { ...tree.links, [id]: [...tree.links[id], tuple] } });
    draw(); familyEventRefresh();
  }), familyEventButton('Recalculate / Refresh Descendants', () => { dialog.close(); openFamilyEventEditor(state.selectedId, id); }));
  search.addEventListener('input', () => familyEventRun(() => { page = 0; draw(); }));
  dialog.append(tools, body); draw(); showModalFocused(dialog);
}
function familyEventDownload(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type })), anchor = familyEventNode('a');
  anchor.href = url; anchor.download = name; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function familyEventsPanel(report = false, personId = '', reportType = 'Family History') {
  const panel = familyEventNode('section', 'administration-panel family-event-panel');
  const notice = 'Private family research. Associations are references, not proof of personal involvement. Events are stored once; no GEDCOM life events are duplicated.';
  if (report) panel.append(familyEventNode('h2', '', `${reportType} - Family Events`), familyEventNode('p', 'family-event-notice', notice));
  else panel.append(administrationPanelHeading('Family Events', notice));
  const tools = familyEventNode('div', 'family-event-actions'), body = familyEventNode('div');
  const search = familyEventField(tools, 'eventSearch', 'Search Family Events');
  const category = familyEventSelect(tools, 'eventCategory', 'Filter category', ['All', ...familyEventsTree().categories], 'All');
  const type = report ? familyEventSelect(tools, 'reportType', 'Report view', ['Family History', 'Timeline', 'Research', 'Family Narrative', 'Ancestor Profiles'], reportType) : null;
  let page = 0;
  const draw = () => {
    let entries = familyEventsTree().events;
    const query = search.value.trim().toLocaleLowerCase();
    if (personId) {
      const ids = new Set([personId]);
      if (type?.value === 'Ancestor Profiles') {
        const graph = familyEventNetwork(), queue = [personId];
        for (let cursor = 0; cursor < queue.length; cursor++) for (const parent of graph.parents.get(queue[cursor]) || []) if (!ids.has(parent)) { ids.add(parent); queue.push(parent); }
      }
      const linked = new Set();
      for (const id of ids) for (const { event } of familyEventsFor(id)) linked.add(event.id);
      entries = entries.filter((event) => linked.has(event.id));
    }
    entries = entries.filter((event) => (!query || `${event.title} ${event.description} ${event.location}`.toLocaleLowerCase().includes(query))
      && (category.value === 'All' || event.category === category.value));
    if (report) panel.querySelector('h2').textContent = `${type.value} - Family Events`;
    entries = entries.slice().sort((a, b) => (a.startDate || '9999').localeCompare(b.startDate || '9999') || a.title.localeCompare(b.title));
    if (!report) entries = administrationSorted('family-events', entries, {
      title: (event) => event.title, category: (event) => event.category,
      startDate: (event) => event.startDate, endDate: (event) => event.endDate,
      primaryPerson: (event) => state.people.get(event.primaryPersonId)?.name || 'Unavailable person',
      participants: (event) => familyEventsTree().links[event.id].length,
      location: (event) => event.location, modifiedDate: (event) => event.modifiedDate
    });
    page = Math.max(0, Math.min(page, Math.ceil(entries.length / 100) - 1)); body.replaceChildren();
    const table = familyEventNode('table', 'family-event-table'), head = familyEventNode('thead'), row = familyEventNode('tr');
    if (!report) table.dataset.administrationSortGroup = 'family-events';
    for (const [key, label] of [['title', 'Title'], ['category', 'Category'], ['startDate', 'Start Date'], ['endDate', 'End Date'],
      ['primaryPerson', 'Primary Person'], ['participants', 'Participants'], ['location', 'Location'], ['modifiedDate', 'Modified Date'], ['', 'Actions']]) {
      const cell = familyEventNode('th');
      cell.scope = 'col';
      if (!report && key) {
        cell.append(administrationSortButton('family-events', key, label, () => { page = 0; draw(); }));
        const selected = administrationSortStates.get('family-events');
        if (selected?.column === key) cell.setAttribute('aria-sort', selected.direction > 0 ? 'ascending' : 'descending');
      } else cell.textContent = label;
      row.append(cell);
    }
    head.append(row); table.append(head); const tbody = familyEventNode('tbody');
    for (const event of entries.slice(page * 100, (page + 1) * 100)) {
      const row = familyEventNode('tr'); row.dataset.familyEventRow = event.id;
      for (const value of [event.title, event.category, event.startDate || 'Undated', event.endDate,
        state.people.get(event.primaryPersonId)?.name || 'Unavailable person', String(familyEventsTree().links[event.id].length), event.location, event.modifiedDate]) row.append(familyEventNode('td', '', value));
      const actions = familyEventNode('td');
      actions.append(familyEventButton('Open', () => openFamilyEventDetails(event.id)), familyEventButton('Participants / Linked People', () => openFamilyEventParticipants(event.id)));
      if (!report) {
        const remove = familyEventButton('Delete', () => openFamilyEventDetails(event.id));
        remove.classList.add('delete-action');
        actions.append(familyEventButton('Edit', () => openFamilyEventEditor(event.primaryPersonId, event.id)),
          familyEventButton('Duplicate', () => openFamilyEventEditor(event.primaryPersonId, event.id, true)), remove);
      }
      row.append(actions); tbody.append(row);
      if (report) {
        const detailsRow = familyEventNode('tr'), cell = familyEventNode('td'); cell.colSpan = 9;
        cell.append(familyEventNode('p', '', `${event.description || 'No description recorded.'} Primary role: ${event.primaryRole}. ${event.notes}`),
          familyEventNode('p', '', `Sources: ${event.sources.map((id) => state.sources.get(id)?.title || 'Unavailable source').join('; ') || 'None'}. Attachments: ${event.media.map((path) => path.split(/[\\/]/).at(-1)).join('; ') || 'None'}.`));
        const media = renderEventMedia({ mediaPaths: event.media }); if (media) cell.append(media);
        detailsRow.append(cell); tbody.append(detailsRow);
      }
    }
    table.append(tbody); const scroll = familyEventNode('div', 'family-event-table-scroll'); scroll.append(table); body.append(scroll);
    if (!entries.length) body.append(familyEventNode('p', 'timeline-empty', 'No Family Events match.'));
    body.append(familyEventNode('p', '', `${entries.length} events; page ${page + 1}`),
      familyEventButton('Previous page', () => { page--; draw(); }), familyEventButton('Next page', () => { page++; draw(); }));
  };
  search.addEventListener('input', () => familyEventRun(() => { page = 0; draw(); }));
  category.addEventListener('change', () => familyEventRun(() => { page = 0; draw(); }));
  type?.addEventListener('change', () => familyEventRun(() => { page = 0; draw(); }));
  if (!report) {
    tools.append(familyEventButton('Add Family Event', () => openFamilyEventEditor()),
      familyEventButton('Export Family Events (private backup)', () => familyEventDownload('family-events.json', JSON.stringify({ app: 'Kinship Atlas Family Events', version: 1, treeKey: familyEventTreeKey(), tree: familyEventsTree() }, null, 2), 'application/json')));
    const file = familyEventNode('input'); file.type = 'file'; file.accept = '.json,application/json'; file.hidden = true;
    file.addEventListener('change', async () => {
      const selected = file.files[0]; file.value = '';
      if (!selected) return;
      try {
        const raw = JSON.parse(await selected.text());
        if (raw.app !== 'Kinship Atlas Family Events' || raw.version !== 1) throw new Error('Not a Family Events backup.');
        const imported = familyEventValidateTree(raw.tree), key = familyEventTreeKey();
        const review = familyEventDialog('Preview Family Event Import'), check = familyEventNode('input'); check.type = 'checkbox';
        const label = familyEventNode('label', 'family-event-rule', 'I confirm importing these shared events with their original people references.'); label.prepend(check);
        review.append(familyEventNode('p', 'family-event-notice', `${imported.events.length} events; ${
          imported.events.reduce((sum, event) => sum + imported.links[event.id].length, 0)} links. Backup tree: ${raw.treeKey || 'Unknown'}. Destination: ${key}. People are not automatically matched or reassigned.`));
        const unavailablePeople = imported.events.reduce((sum, event) => sum + imported.links[event.id].reduce((count, row) => count + Number(!state.people.has(row[0])), 0), 0);
        const unavailableSources = imported.events.reduce((sum, event) => sum + event.sources.filter((id) => !state.sources.has(id)).length, 0);
        review.append(familyEventNode('p', 'family-event-notice', `${unavailablePeople} person references are unavailable in this tree; ${
          unavailableSources} source references are unavailable. They will be retained, not silently matched or removed.`));
        for (const event of imported.events.slice(0, 100)) review.append(familyEventNode('p', '', event.title));
        if (imported.events.length > 100) review.append(familyEventNode('p', '', 'First 100 event titles shown; confirmation imports all reviewed records. Browse all events and participants in paged lists after import.'));
        const importButton = familyEventButton('Import reviewed backup', () => {
          if (!check.checked || familyEventTreeKey() !== key) throw new Error('Confirm this import in the same tree.');
          familyEventImport(raw, true); review.close(); familyEventRefresh();
        });
        importButton.disabled = true; check.addEventListener('change', () => importButton.disabled = !check.checked);
        review.append(label, importButton); showModalFocused(review);
      }
      catch (error) { console.error('Family Event import failed.', error); showToast(error.message); }
    });
    tools.append(familyEventButton('Import Family Events', () => file.click()), file);
    const custom = familyEventField(tools, 'customCategory', 'New category');
    tools.append(familyEventButton('Add category', () => {
      const tree = familyEventsTree(), value = custom.value.trim();
      if (!value || tree.categories.some((name) => name.toLocaleLowerCase() === value.toLocaleLowerCase())) throw new Error('Choose a new nonempty category.');
      familyEventsPersist({ ...tree, categories: [...tree.categories, value] }); familyEventRefresh();
    }));
    const removeCategory = familyEventButton('Remove custom category', () => {
      const tree = familyEventsTree(), value = custom.value.trim();
      if (!tree.categories.includes(value) || familyEventCategories.includes(value) || tree.events.some((event) => event.category === value)) throw new Error('Only unused custom categories can be removed.');
      familyEventsPersist({ ...tree, categories: tree.categories.filter((name) => name !== value) }); familyEventRefresh();
    });
    removeCategory.classList.add('administration-danger');
    tools.append(removeCategory);
  }
  panel.append(tools, body); draw(); return panel;
}
function openFamilyEventReport(personId = state.selectedId, type = 'Family History') {
  const dialog = familyEventDialog('Private Family Event report');
  dialog.append(familyEventsPanel(true, personId, type)); showModalFocused(dialog);
}
function openFamilyEventAnalysis() {
  const result = familyEventAnalysis(), dialog = familyEventDialog('Family Event Analysis');
  const body = familyEventNode('div', 'family-event-detail-body');
  for (const [label, value] of [['Total Family Events', result.total], ['People Linked / Associated', result.linkedPeople],
    ['Participant Links', result.links], ['Events Missing Sources', result.missingSources],
    ['Average Participants Per Event', result.average.toFixed(1)], ['Unavailable Person References', result.unavailable]]) body.append(familyEventNode('p', '', `${label}: ${value}`));
  for (const [label, rows] of [['Events By Category', result.categories], ['Events By Decade', result.decades]]) {
    body.append(familyEventNode('h3', '', label));
    for (const [name, count] of rows) body.append(familyEventNode('p', '', `${name}: ${count}`));
  }
  body.append(familyEventNode('h3', '', 'Largest / Most Referenced Family Events'));
  for (const { event, count } of result.largest.slice(0, 100)) body.append(familyEventButton(`${event.title}: ${count} linked people`, () => openFamilyEventDetails(event.id)));
  body.append(familyEventNode('p', 'family-event-notice', 'Linked people are not automatically proven to have been affected by the event.'));
  dialog.append(body); showModalFocused(dialog);
}
function familyEventBiographyEntry(event, link) {
  const birth = reportDateKey(state.people.get(link.personId)?.events.find((item) => item.type === 'BIRT')?.date)?.year;
  const beforeBirth = birth && event.startDate && Number(event.startDate.slice(0, 4)) < birth;
  return { title: event.title, date: familyEventDate(event), familyEvent: true, mediaPaths: event.media,
    text: `${event.description || 'Shared family event recorded.'} Linked as ${link.relationshipType} (${link.participationStatus}). Primary person: ${
      state.people.get(event.primaryPersonId)?.name || 'Unavailable person'}.${beforeBirth ? ' This event began before the recorded birth; the link does not establish personal participation or inherited influence.' : ''}${
      event.notes ? ` Research notes: ${event.notes}` : ''}${link.notes ? ` Participant notes: ${link.notes}` : ''}${
      event.primaryComments ? ` Primary person comments: ${event.primaryComments}` : ''} Sources: ${event.sources.map((id) => state.sources.get(id)?.title || 'Unavailable source').join('; ') || 'None recorded'}. Attachments: ${event.media.map((path) => path.split(/[\\/]/).at(-1)).join('; ') || 'None'}.` };
}
function familyEventTimelineDetails(row, panel) {
  const event = row.event, fields = familyEventNode('dl', 'timeline-summary-grid');
  panel.append(familyEventNode('h4', '', event.title), familyEventNode('span', 'family-event-badge', 'Family Event'));
  for (const [label, value] of [['Date Range', familyEventDate(event)], ['Location', event.location], ['Category', event.category],
    ['Description', event.description], ['Relationship Type', row.link.relationshipType], ['Participation Status', row.link.participationStatus],
    ['Primary Person', state.people.get(event.primaryPersonId)?.name || 'Unavailable person'], ['Participants', familyEventsTree().links[event.id].length],
    ['Notes', event.notes], ['Participant Notes', row.link.notes]]) {
    const description = familyEventNode('dd', '', String(value || 'Not recorded'));
    if (label === 'Location' && value) {
      const map = makePlaceMapButton(String(value)); if (map) description.append(map);
    }
    fields.append(familyEventNode('dt', '', label), description);
  }
  panel.append(fields, familyEventNode('p', 'family-event-notice', 'Association with a shared event is not proof of personal participation or inherited influence.'));
  for (const id of event.sources) panel.append(familyEventNode('p', '', `Source: ${state.sources.get(id)?.title || 'Unavailable source'}`));
  if (!event.sources.length) panel.append(familyEventNode('p', '', 'No sources recorded.'));
  const media = renderEventMedia({ mediaPaths: event.media }); if (media) panel.append(media);
  panel.append(familyEventButton('Open Family Event', () => openFamilyEventDetails(event.id)),
    familyEventButton('View Participants', () => openFamilyEventParticipants(event.id)),
    familyEventButton('View Family Timeline', () => openFamilyEventReport(row.link.personId, 'Timeline')),
    familyEventButton('Open Primary Person', () => { if (!state.people.has(event.primaryPersonId)) throw new Error('Primary person is unavailable.'); setFocus(event.primaryPersonId); }));
}
