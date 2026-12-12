// Timeline rows reference existing records; approval and GEDCOM data are never changed here.
const timelinePriority = { life: 0, family: 1, historical: 2, research: 3 };
const timelineCache = new Map();
let timelinePeople = null;
let timelineFamilies = null;
let timelineTreeKey = '';
const timelineState = { personId: '', filter: 'all', roles: new Set(['parents', 'spouses', 'children', 'siblings']),
  scale: 'all', anchor: null, page: 0, selected: '', showFamilyEvents: true };
const timelinePageSize = 100;

function timelineInvalidate() {
  timelineCache.clear();
}

function timelineDate(date, historical = false) {
  let sortableDate = date;
  if (historical && date && historicalEventValidDate(date, true)) {
    const [year, month, day] = date.split('-');
    sortableDate = [day, month ? reportMonthNames[Number(month) - 1] : '', year].filter(Boolean).join(' ');
  }
  const key = reportDateKey(sortableDate);
  const range = analyticsDateRange(sortableDate);
  return { year: key?.year ?? null, sort: key?.key ?? Infinity, range };
}

function timelineRelations(person) {
  const relations = new Map();
  const relate = (id, role) => {
    if (!id || id === person.id || !state.people.has(id)) return;
    if (!relations.has(id)) relations.set(id, new Set());
    relations.get(id).add(role);
  };
  for (const familyId of person.parentFamilyIds || []) {
    const family = state.families.get(familyId);
    if (!family) continue;
    for (const id of [family.husbandId, family.wifeId]) {
      relate(id, 'parents');
      const parent = state.people.get(id);
      if (parent) for (const other of familiesForPerson(parent)) {
        for (const sibling of other.childIds || []) relate(sibling, 'siblings');
      }
    }
    for (const id of family.childIds || []) relate(id, 'siblings');
  }
  for (const family of familiesForPerson(person)) {
    relate(family.husbandId === person.id ? family.wifeId : family.husbandId, 'spouses');
    for (const id of family.childIds || []) relate(id, 'children');
  }
  return relations;
}

function timelineRelationshipEvents(person) {
  const dates = (type) => (person.events || []).filter((event) => event.type === type && event.date)
    .map((event) => analyticsDateRange(event.date));
  const births = dates('BIRT');
  const deaths = dates('DEAT');
  if (!births.length || births.some((range) => !range || !Number.isFinite(range.from))
    || deaths.some((range) => !range || !Number.isFinite(range.to))) return [];
  const from = Math.min(...births.map((range) => range.from));
  const to = deaths.length ? Math.max(...deaths.map((range) => range.to)) : Date.now();
  if (from > to) return [];
  const result = [];
  const labels = { parents: 'Parent', spouses: 'Spouse or partner', children: 'Child', siblings: 'Sibling' };
  for (const [id, roles] of timelineRelations(person)) {
    const related = state.people.get(id);
    for (const event of related.events || []) {
      const eligible = [...roles].filter((role) => event.type === 'DEAT'
        || event.type === 'BIRT' && (role === 'children' || role === 'siblings'));
      const range = analyticsDateRange(event.date);
      if (!eligible.length || !range || range.to < from || range.from > to) continue;
      result.push({ person: related, event, roles: eligible,
        title: `${eligible.map((role) => labels[role]).join(' / ')}: ${related.name} — ${event.type === 'BIRT' ? 'Birth' : 'Death'}`,
        sortDate: Math.max(range.from, from) });
    }
  }
  return result.sort((a, b) => a.sortDate - b.sortDate || a.title.localeCompare(b.title));
}

function timelineBuild(person) {
  const rows = new Map();
  const eventIndexes = new Map();
  const add = (kind, owner, event, role = '', familyId = '') => {
    if (!familyId && !eventIndexes.has(owner.id)) eventIndexes.set(owner.id, new Map((owner.events || []).map((item, index) => [item, index])));
    const id = familyId ? `family:${familyId}:${event.type}` : `person:${owner.id}:${event.ordinal}:${eventIndexes.get(owner.id).get(event)}`;
    const existing = rows.get(id);
    if (existing) {
      if (role) existing.roles.add(role);
      if (!existing.relatedIds.includes(owner.id)) existing.relatedIds.push(owner.id);
      return;
    }
    rows.set(id, { id, kind, event, ownerId: owner.id, relatedIds: [owner.id], roles: new Set(role ? [role] : []),
      familyId, title: eventTitle(event), date: event.date || '', ...timelineDate(event.date) });
  };
  for (const event of person.events || []) add('life', person, event);
  for (const family of familiesForPerson(person)) {
    for (const event of [family.marriage, family.divorce].filter(Boolean)) add('life', person, event, '', family.id);
  }
  const relations = timelineRelations(person);
  for (const [id, roles] of relations) {
    const related = state.people.get(id);
    for (const role of roles) {
      for (const event of related.events || []) if (['BIRT', 'DEAT', 'MARR'].includes(event.type)) add('family', related, event, role);
      for (const family of familiesForPerson(related)) {
        if (family.marriage) {
          add('family', related, family.marriage, role, family.id);
          if (role === 'siblings') {
            const row = rows.get(`family:${family.id}:MARR`);
            row.partnerId = family.husbandId === row.ownerId ? family.wifeId : family.husbandId;
            if (row.partnerId && !row.relatedIds.includes(row.partnerId)) row.relatedIds.push(row.partnerId);
          }
        }
      }
    }
  }
  const links = new Map(historicalLinksFor(person.id).map((link) => [link.eventId, link]));
  const addHistorical = (event, link, boundary, date, status) => {
    const id = `historical:${event.id}:${boundary === 'date' ? 'start' : boundary}`;
    rows.set(id, { id, kind: 'historical', event, link, status, ownerId: person.id, relatedIds: [person.id], roles: new Set(),
      title: `${event.title}${event.startDate && event.endDate && event.startDate !== event.endDate ? ` (${boundary})` : ''}`,
      date: date || '', ...timelineDate(date, true) });
  };
  for (const { event, link } of historicalApprovedContext(person.id)) {
    const boundaries = [['startDate', 'start'], ['endDate', 'end']].filter(([field]) => event[field]);
    if (!boundaries.length) boundaries.push(['startDate', 'start']);
    for (const [field, boundary] of boundaries) {
      if (field === 'endDate' && event.startDate && event.endDate === event.startDate) continue;
      addHistorical(event, link, boundary, event[field], 'approved');
    }
  }
  for (const item of historicalRelevantTimeline(person)) {
    addHistorical(item.event, links.get(item.event.id) || null, item.boundary, item.date, item.status);
  }
  if (typeof familyEventsFor === 'function') for (const { event, link } of familyEventsFor(person.id)) {
    const dates = timelineDate(event.startDate, true), end = event.endDate ? timelineDate(event.endDate, true) : dates;
    const id = `shared-family:${event.id}`;
    rows.set(id, { id, kind: 'family', sharedFamilyEvent: true, event, link, title: event.title,
      ownerId: event.primaryPersonId, relatedIds: [event.primaryPersonId], roles: new Set(), date: familyEventDate(event), ...dates,
      range: dates.range && end.range ? { from: dates.range.from, to: end.range.to } : dates.range });
  }
  const ordered = [...rows.values()].sort((a, b) => a.sort - b.sort
    || timelinePriority[a.kind] - timelinePriority[b.kind] || a.id.localeCompare(b.id));
  const byId = new Map(ordered.map((row) => [row.id, row]));
  const byYear = new Map();
  const byKind = new Map(Object.keys(timelinePriority).map((kind) => [kind, []]));
  for (const row of ordered) {
    byKind.get(row.kind).push(row);
    if (!byYear.has(row.year)) byYear.set(row.year, []);
    byYear.get(row.year).push(row);
  }
  return { person, rows: ordered, byId, byYear, byKind, filtered: new Map(), relations };
}

function timelineFor(person) {
  const treeKey = typeof researchJournalTreeKey === 'function' ? researchJournalTreeKey() : state.fileName || '';
  if (timelinePeople !== state.people || timelineFamilies !== state.families || timelineTreeKey !== treeKey) {
    timelineInvalidate();
    timelinePeople = state.people;
    timelineFamilies = state.families;
    timelineTreeKey = treeKey;
  }
  if (!timelineCache.has(person.id)) {
    if (timelineCache.size >= 20) timelineCache.delete(timelineCache.keys().next().value);
    timelineCache.set(person.id, timelineBuild(person));
  }
  return timelineCache.get(person.id);
}

function timelineFiltered(model, options = timelineState) {
  const key = JSON.stringify([options.filter, [...options.roles].sort(), options.scale, options.anchor, options.showFamilyEvents]);
  if (model.filtered.has(key)) return model.filtered.get(key);
  const size = options.scale === 'all' ? null : Number(options.scale);
  const candidates = options.filter === 'all' ? model.rows : model.byKind.get(options.filter === 'approved' ? 'historical' : options.filter === 'shared-family' ? 'family' : options.filter) || [];
  const rows = candidates.filter((row) => {
    if (options.filter === 'approved' && row.status !== 'approved') return false;
    if (options.filter === 'shared-family' && !row.sharedFamilyEvent) return false;
    if (row.sharedFamilyEvent && options.showFamilyEvents === false) return false;
    if (row.kind === 'family' && !row.sharedFamilyEvent && ![...row.roles].some((role) => options.roles.has(role))) return false;
    if (!size) return true;
    if (row.range) return row.range.from < Date.UTC(options.anchor + size, 0, 1) && row.range.to >= Date.UTC(options.anchor, 0, 1);
    return row.year !== null && row.year >= options.anchor && row.year < options.anchor + size;
  });
  if (model.filtered.size >= 20) model.filtered.delete(model.filtered.keys().next().value);
  model.filtered.set(key, rows);
  return rows;
}

function timelineHistoricalPeriod(person, event, events = person.events) {
  const year = Number((event.startDate || event.endDate || '').slice(0, 4));
  const birth = person.events.find((item) => item.type === 'BIRT');
  const birthYear = reportDateKey(birth?.date)?.year;
  if (!year || !birthYear) return '';
  const deathYear = reportDateKey(person.events.find((item) => item.type === 'DEAT')?.date)?.year;
  if (year < birthYear || (deathYear && year > deathYear)) return '';
  const periodFor = (item) => ({ immigration: 'migration', emigration: 'migration', travel: 'migration', naturalisation: 'migration', graduation: 'education' })[analyticsFactKey(item)] || analyticsFactKey(item);
  const nearest = events.filter((item) => reportDateKey(item.date)?.year <= year)
    .slice().sort((a, b) => (reportDateKey(b.date)?.key || 0) - (reportDateKey(a.date)?.key || 0))
    .find((item) => ['education', 'occupation', 'military', 'migration', 'marriage', 'retirement', 'death'].includes(periodFor(item)));
  if (year - birthYear < 18) return year === birthYear ? 'birth' : 'childhood';
  return nearest ? periodFor(nearest) : '';
}

function timelineElement(tag, className = '', text = '') {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function timelineButton(label, action) {
  const button = timelineElement('button', 'button button-secondary', label);
  button.type = 'button';
  button.addEventListener('click', action);
  return button;
}

function timelineSummary(model) {
  const container = document.querySelector('#timelineSummary');
  container.replaceChildren();
  const person = model.person;
  const life = model.rows.filter((row) => row.kind === 'life');
  const birth = person.events.find((event) => event.type === 'BIRT');
  const death = person.events.find((event) => event.type === 'DEAT');
  const countries = [...new Set(life.map((row) => countryFlagForPlace(row.event.place)?.country || analyticsCountry(row.event.place)).filter(Boolean))];
  const occupations = [...new Set(life.filter((row) => analyticsFactKey(row.event) === 'occupation').map((row) => row.event.value).filter(Boolean))];
  const summary = timelineElement('dl', 'timeline-summary-grid');
  for (const [label, value] of [
    ['Full name', person.name], ['Birth', birth?.date || 'Unknown'], ['Death', death?.date || 'Unknown'],
    ['Lifespan', biographyLifespan(birth?.date || '', death?.date || '') || 'Unknown'],
    ['Life events', life.length], ['Family events', model.rows.filter((row) => row.kind === 'family').length],
    ['Historical events', new Set(model.rows.filter((row) => row.kind === 'historical').map((row) => row.event.id)).size],
    ['Countries', countries.join(', ') || 'Unknown'], ['Occupations', occupations.join('; ') || 'Not recorded'],
    ['Migrations', life.filter((row) => ['migration', 'immigration', 'emigration', 'travel'].includes(analyticsFactKey(row.event))).length]
  ]) summary.append(timelineElement('dt', '', label), timelineElement('dd', '', String(value)));
  container.append(summary);
  for (const [title, rows] of [
    ['Historical events during lifetime (source-checked possible overlap)', [...new Map(model.rows.filter((row) => row.kind === 'historical'
      && biographyPossibleLifetimeOverlap(row.event, person.events)).map((row) => [row.event.id, row])).values()]],
    ['Family milestones', model.rows.filter((row) => row.kind === 'family' || (row.kind === 'life' && row.event.type === 'MARR'))]
  ]) {
    const details = timelineElement('details', 'timeline-milestones');
    details.append(timelineElement('summary', '', `${title} (${rows.length})`));
    const list = timelineElement('ul');
    for (const row of rows.slice(0, 100)) list.append(timelineElement('li', '', `${row.date || 'Undated'}: ${row.title}${row.kind === 'family' ? ` - ${row.relatedIds.map((id) => state.people.get(id)?.name || 'Unavailable person').join(' and ')}` : ''}`));
    if (rows.length > 100) list.append(timelineElement('li', '', 'More milestones are available in the paged timeline.'));
    if (!rows.length) list.append(timelineElement('li', '', 'None recorded.'));
    details.append(list);
    container.append(details);
  }
}

function timelineDetails(row) {
  const panel = document.querySelector('#timelineDetails');
  panel.replaceChildren(timelineElement('h3', '', 'Event details'));
  if (!row) { panel.append(timelineElement('p', '', 'Select an event to inspect its evidence.')); return; }
  if (row.sharedFamilyEvent) { familyEventTimelineDetails(row, panel); return; }
  panel.append(timelineElement('h4', '', row.title));
  const fields = timelineElement('dl', 'timeline-summary-grid');
  const add = (label, value) => fields.append(timelineElement('dt', '', label), timelineElement('dd', '', value || 'Not recorded'));
  add('Date', row.date);
  add('Place', row.event.place || [row.event.city, row.event.stateProvince, row.event.country].filter(Boolean).join(', '));
  if (row.kind === 'historical') {
    add('Historical significance', row.event.historicalSignificance);
    add('Description', row.event.description);
    add('Status', row.status === 'approved' ? 'Approved' : 'Suggested');
    add(row.status === 'approved' ? 'Approved commentary' : 'Commentary (not approved)', row.link?.commentary);
    add('Research notes', row.link?.researchNotes);
    add('Themes', [...(row.event.tags || []), ...(row.event.impactTypes || [])].join(', '));
    panel.append(fields, timelineElement('p', 'timeline-context-notice', `${row.status === 'approved' ? 'Approved' : 'Suggested'} historical context, not a personal fact. Date conflicts and uncertainty remain in the citations.`));
    const sources = new Map(historicalSourcesList().map((source) => [source.id, source]));
    panel.append(timelineElement('h4', '', 'Sources and citations'));
    for (const citation of row.event.citations || []) panel.append(historicalCitationDescription(citation, sources.get(citation.sourceId)));
    if (!(row.event.citations || []).length) panel.append(timelineElement('p', '', 'No citations recorded.'));
    panel.append(timelineButton('Open Historical Event', () => openHistoricalEventDetails(row.event.id)));
  } else {
    add('Related person', row.relatedIds.map((id) => state.people.get(id)?.name || 'Unavailable person').join('; '));
    add('Relationship', row.kind === 'life' ? 'Selected person' : [...row.roles].join(', '));
    if (row.event.type === 'MARR' && row.roles.has('siblings')) add('Spouse / partner',
      row.partnerId ? state.people.get(row.partnerId)?.name || 'Unavailable person' : '');
    add('Description', row.event.value || row.event.detail);
    add('Notes', (row.event.notes || []).join('\n'));
    if (row.kind === 'family') add('Context', `${row.title} of ${state.people.get(row.ownerId)?.name || 'a related person'}`);
    panel.append(fields, timelineElement('h4', '', 'Sources'));
    for (const id of row.event.sources || []) panel.append(timelineElement('p', '', state.sources.get(id)?.title || `Unavailable source: ${id}`));
    if (!(row.event.sources || []).length) panel.append(timelineElement('p', '', 'No event sources recorded.'));
    const media = renderEventMedia(row.event);
    if (media) panel.append(media);
    else panel.append(timelineElement('p', '', 'No media attached.'));
    for (const id of row.relatedIds) if (state.people.has(id)) panel.append(timelineButton(`Open Person: ${state.people.get(id).name}`, () => setFocus(id)));
  }
}

function renderTimelineView() {
  const view = document.querySelector('#timelineView');
  if (!state.timelineMode || !view) return;
  const person = state.people.get(state.selectedId);
  const list = document.querySelector('#timelineList');
  if (!person) {
    list.replaceChildren(timelineElement('p', '', 'Select a person to view their timeline.'));
    document.querySelector('#timelineSummary').replaceChildren();
    document.querySelector('#timelineStatus').textContent = 'No person selected.';
    timelineDetails(null);
    return;
  }
  try {
    const model = timelineFor(person);
    if (timelineState.personId !== person.id) {
      timelineState.personId = person.id;
      timelineState.page = 0;
      timelineState.selected = '';
      list.scrollTop = 0;
      timelineState.anchor = reportDateKey(person.events.find((event) => event.type === 'BIRT')?.date)?.year
        ?? model.rows.find((row) => row.year !== null)?.year ?? new Date().getFullYear();
      timelineSummary(model);
    } else if (view.timelineModel !== model) timelineSummary(model);
    view.timelineModel = model;
    const rows = timelineFiltered(model);
    const pages = Math.max(1, Math.ceil(rows.length / timelinePageSize));
    timelineState.page = Math.min(timelineState.page, pages - 1);
    const visible = rows.slice(timelineState.page * timelinePageSize, (timelineState.page + 1) * timelinePageSize);
    list.replaceChildren();
    let year = undefined;
    for (const row of visible) {
      if (row.year !== year) {
        year = row.year;
        list.append(timelineElement('h3', 'timeline-year', year === null ? 'Undated / date not understood' : String(year)));
      }
      const button = timelineElement('button', `timeline-event timeline-${row.kind}`);
      if (row.sharedFamilyEvent) button.classList.add('family-event-card');
      button.type = 'button';
      button.dataset.timelineEvent = row.id;
      button.setAttribute('aria-pressed', String(row.id === timelineState.selected));
      button.append(createButtonIcon(row.kind === 'historical' ? 'book' : row.kind === 'family' ? 'tree' : 'document'),
        timelineElement('strong', '', row.title), timelineElement('span', '', row.date || 'Date unknown'),
        timelineElement('span', 'timeline-event-kind', row.kind === 'historical' ? row.status === 'approved' ? 'Approved Historical Context' : 'Historical Context' : row.kind === 'family' ? `Family: ${[...row.roles].join(', ')}` : row.kind === 'research' ? 'Research Event' : 'Life Event'));
      if (row.kind === 'family') button.append(timelineElement('span', '', row.relatedIds.map((id) => state.people.get(id)?.name || 'Unavailable person').join('; ')));
      if (row.sharedFamilyEvent) button.append(timelineElement('span', 'family-event-badge', `Family Event - ${row.link.relationshipType} (${row.link.participationStatus})`));
      button.addEventListener('click', () => {
        timelineState.selected = row.id;
        for (const item of list.querySelectorAll('[data-timeline-event]')) item.setAttribute('aria-pressed', String(item === button));
        timelineDetails(row);
      });
      list.append(button);
    }
    if (!visible.length) list.append(timelineElement('p', 'timeline-empty', 'No events match these filters and this time period.'));
    const selected = visible.find((row) => row.id === timelineState.selected) || visible[0];
    timelineState.selected = selected?.id || '';
    if (selected) list.querySelector('[data-timeline-event]')?.setAttribute('aria-pressed', String(visible[0].id === selected.id));
    timelineDetails(selected);
    document.querySelector('#timelineStatus').textContent = `${rows.length} events - page ${timelineState.page + 1} of ${pages}${timelineState.scale === 'all' ? ' - Entire Lifetime, including family milestones' : ` - ${timelineState.anchor} to ${timelineState.anchor + Number(timelineState.scale) - 1}`}`;
    document.querySelector('#timelinePrevious').disabled = timelineState.page === 0;
    document.querySelector('#timelineNext').disabled = timelineState.page + 1 >= pages;
  } catch (error) {
    console.error('Timeline could not be rendered.', error);
    list.replaceChildren(timelineElement('p', 'form-error', `Timeline could not be loaded: ${error.message || error}`));
  }
}

function setTimelineMode(on) {
  if (on && !state.people.size) { showToast('Open a GEDCOM first.'); return; }
  if (on) {
    state.timelineMode = true;
    setTreeWelcomeMode(false);
    if (state.mapMode) setMapMode(false);
    if (state.pedigreeMode) setPedigreeMode(false);
    if (state.reportsMode) setReportsMode(false);
    if (state.mediaLibraryMode) setMediaLibraryMode(false);
    if (favouritesModeIsOn()) setFavouritesMode(false);
    if (researchCentreModeIsOn()) setResearchCentreMode(false);
    if (state.treeMaintenanceMode) setTreeMaintenanceMode(false);
    if (administrationModeIsOn()) setAdministrationMode(false);
  }
  state.timelineMode = Boolean(on);
  document.querySelector('#timelineView').hidden = !on;
  document.querySelector('.main-panel').classList.toggle('timeline-mode', Boolean(on));
  elements.canvas.hidden = Boolean(on);
  elements.viewport.hidden = false;
  elements.appShell.hidden = false;
  document.querySelector('.main-panel .main-heading').hidden = false;
  document.querySelector('.graph-footer').hidden = Boolean(on);
  document.querySelector('#viewEyebrow').textContent = on ? 'TIMELINE' : 'RELATIONSHIP MAP';
  if (on) document.querySelector('#generationLabel').textContent = 'UNIFIED CHRONOLOGY';
  syncViewSwitch();
  if (on) render();
}

function timelineJump(target) {
  const person = state.people.get(state.selectedId);
  if (!person) return;
  const model = timelineFor(person);
  const row = model.rows.find((item) => target === 'historical' ? item.kind === 'historical'
    : item.kind === 'life' && item.event.type === ({ birth: 'BIRT', marriage: 'MARR', death: 'DEAT' })[target]);
  if (target !== 'present' && (!row || row.year === null)) { showToast('No dated event is available for this jump.'); return; }
  timelineState.anchor = target === 'present' ? new Date().getFullYear() : row.year;
  timelineState.filter = 'all';
  document.querySelector('#timelineFilter').value = 'all';
  timelineState.roles = new Set(['parents', 'spouses', 'children', 'siblings']);
  document.querySelectorAll('[data-timeline-role]').forEach((input) => { input.checked = true; });
  if (target === 'present' && timelineState.scale === 'all') {
    timelineState.scale = '20';
    document.querySelector('#timelineScale').value = '20';
  }
  timelineState.page = timelineState.scale === 'all' ? Math.floor(model.rows.indexOf(row) / timelinePageSize) : 0;
  timelineState.selected = row?.id || '';
  renderTimelineView();
  document.querySelector('#timelineList').querySelector(`[data-timeline-event="${CSS.escape(timelineState.selected)}"]`)?.focus();
}

const timelineView = typeof document === 'undefined' ? null : document.querySelector('#timelineView');
if (timelineView) {
  timelineView.addEventListener('change', (event) => {
    const input = event.target;
    if (input.id === 'timelineFilter') timelineState.filter = input.value;
    if (input.id === 'timelineScale') timelineState.scale = input.value;
    if (input.id === 'timelineShowFamilyEvents') timelineState.showFamilyEvents = input.checked;
    if (input.dataset.timelineRole) {
      if (input.checked) timelineState.roles.add(input.dataset.timelineRole);
      else timelineState.roles.delete(input.dataset.timelineRole);
    }
    timelineState.page = 0;
    renderTimelineView();
  });
  timelineView.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.timelineJump) timelineJump(button.dataset.timelineJump);
    if (button.dataset.timelineZoom) {
      const scales = ['5', '10', '20', '50', 'all'];
      timelineState.scale = scales[Math.max(0, Math.min(scales.length - 1, scales.indexOf(timelineState.scale) + Number(button.dataset.timelineZoom)))];
      document.querySelector('#timelineScale').value = timelineState.scale;
      timelineState.page = 0;
      renderTimelineView();
    }
    if (button.dataset.timelinePeriod) {
      timelineState.anchor += Number(button.dataset.timelinePeriod) * (timelineState.scale === 'all' ? 20 : Number(timelineState.scale));
      if (timelineState.scale === 'all') { timelineState.scale = '20'; document.querySelector('#timelineScale').value = '20'; }
      timelineState.page = 0;
      renderTimelineView();
    }
    if (button.id === 'timelinePrevious' || button.id === 'timelineNext') {
      timelineState.page += button.id === 'timelineNext' ? 1 : -1;
      renderTimelineView();
      document.querySelector('#timelineList').scrollTop = 0;
    }
    if (button.id === 'timelineBiography') openBiographyBuilder(state.selectedId, { fromTimeline: true });
  });
}
