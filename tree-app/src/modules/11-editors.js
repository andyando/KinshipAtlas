  // ---------------------------------------------------------------------------
  // 11. Editors and dialogs (person, life events, relationships, deletion)
  // ---------------------------------------------------------------------------

  function appendGedcomFieldRow(field = { level: 1, tag: 'NOTE', value: '' }) {
    const row = document.createElement('div');
    row.className = 'gedcom-field-row';
    const level = document.createElement('input');
    level.className = 'gedcom-level-input';
    level.type = 'number';
    level.min = '1';
    level.max = '99';
    level.value = String(field.level);
    level.setAttribute('aria-label', 'GEDCOM level');
    const tag = document.createElement('input');
    tag.className = 'gedcom-tag-input';
    tag.type = 'text';
    tag.maxLength = 32;
    tag.value = field.tag;
    tag.setAttribute('aria-label', 'GEDCOM tag');
    const value = document.createElement('textarea');
    value.className = 'gedcom-value-input';
    value.rows = 1;
    value.value = field.value;
    value.setAttribute('aria-label', 'GEDCOM field value');
    const remove = makeButton('×', 'gedcom-field-remove');
    remove.setAttribute('aria-label', 'Remove GEDCOM field');
    row.append(level, tag, value, remove);
    elements.personFieldsEditor.append(row);
    return row;
  }

  function openPersonEditor(person) {
    state.pendingEditPersonId = person.id;
    elements.personEditorError.hidden = true;
    elements.personFieldsEditor.replaceChildren();
    for (const field of person.fields) appendGedcomFieldRow(field);
    elements.personEditorDialog.showModal();
  }

  function openPersonSummaryEditor(person) {
    state.pendingPersonSummaryId = person.id;
    elements.personSummaryError.hidden = true;
    elements.personSummaryGivenName.value = person.givenName;
    elements.personSummarySurname.value = person.surname;
    elements.personSummarySex.querySelector('[data-custom-sex]')?.remove();
    if (person.sex && !['F', 'M', 'X', 'U'].includes(person.sex)) {
      const option = document.createElement('option');
      option.value = person.sex;
      option.textContent = `Recorded value · ${person.sex}`;
      option.dataset.customSex = 'true';
      elements.personSummarySex.append(option);
    }
    elements.personSummarySex.value = person.sex;
    elements.personSummaryBirthDate.value = person.events.find((event) => event.type === 'BIRT')?.date || '';
    elements.personSummaryBirthDatePicker.value = datePickerValue(elements.personSummaryBirthDate.value);
    elements.personSummaryBirthPlace.value = person.events.find((event) => event.type === 'BIRT')?.place || '';
    elements.personSummaryDeathDate.value = person.events.find((event) => event.type === 'DEAT')?.date || '';
    elements.personSummaryDeathDatePicker.value = datePickerValue(elements.personSummaryDeathDate.value);
    elements.personSummaryDeathPlace.value = person.events.find((event) => event.type === 'DEAT')?.place || '';
    elements.personSummaryDialog.showModal();
  }

  function updatePrimaryName(lines, givenName, surname) {
    const nameIndex = gedcomLineIndexOf(lines, 'NAME');
    const nameValue = `${givenName}${surname ? `${givenName ? ' ' : ''}/${surname}/` : ''}`;
    if (nameIndex < 0) {
      lines.push(`1 NAME ${nameValue}`);
      if (givenName) lines.push(`2 GIVN ${givenName}`);
      if (surname) lines.push(`2 SURN ${surname}`);
      return;
    }

    lines[nameIndex] = `1 NAME${nameValue ? ` ${nameValue}` : ''}`;
    let end = nameIndex + 1;
    while (end < lines.length) {
      const field = parseGedcomField(lines[end]);
      if (field && field.level <= 1) break;
      end += 1;
    }
    let hasGivenName = false;
    let hasSurname = false;
    for (let index = nameIndex + 1; index < end; index += 1) {
      const field = parseGedcomField(lines[index]);
      if (field?.level !== 2) continue;
      if (field.tag === 'GIVN') {
        lines[index] = `2 GIVN${givenName ? ` ${givenName}` : ''}`;
        hasGivenName = true;
      } else if (field.tag === 'SURN') {
        lines[index] = `2 SURN${surname ? ` ${surname}` : ''}`;
        hasSurname = true;
      }
    }
    let insertAt = nameIndex + 1;
    if (givenName && !hasGivenName) {
      lines.splice(insertAt, 0, `2 GIVN ${givenName}`);
      insertAt += 1;
      end += 1;
    }
    if (surname && !hasSurname) lines.splice(Math.min(insertAt, end), 0, `2 SURN ${surname}`);
  }

  function updateEventField(lines, eventTag, fieldTag, value) {
    let eventIndex = gedcomLineIndexOf(lines, eventTag);
    if (eventIndex < 0) {
      if (!value) return;
      lines.push(`1 ${eventTag}`, `2 ${fieldTag} ${value}`);
      return;
    }

    let eventEnd = eventIndex + 1;
    while (eventEnd < lines.length) {
      const field = parseGedcomField(lines[eventEnd]);
      if (field && field.level <= 1) break;
      eventEnd += 1;
    }
    const fieldIndexes = [];
    for (let index = eventIndex + 1; index < eventEnd; index += 1) {
      const eventField = parseGedcomField(lines[index]);
      if (eventField?.level === 2 && eventField.tag === fieldTag) fieldIndexes.push(index);
    }
    if (fieldIndexes.length) {
      if (value) {
        lines[fieldIndexes[0]] = `2 ${fieldTag} ${value}`;
        for (const index of fieldIndexes.slice(1).reverse()) lines.splice(index, 1);
      } else {
        for (const index of fieldIndexes.reverse()) lines.splice(index, 1);
      }
    } else if (value) {
      lines.splice(eventIndex + 1, 0, `2 ${fieldTag} ${value}`);
    }
  }

  // Marriage is a family event: it is saved as MARR inside the FAM record that links HUSB and WIFE.
  // Military has no individual-level GEDCOM tag, so it is stored as EVEN with a TYPE.
  const lifeEventTypes = [
    { key: 'RESI', label: 'Residence', tag: 'RESI', aliases: ['Address'], descLabel: 'Address / notes', mode: 'note' },
    { key: 'MARR', label: 'Marriage', tag: 'MARR', aliases: ['Marrage'], family: true, descLabel: '', mode: 'family' },
    { key: 'DIV', label: 'Divorce', tag: 'DIV', family: true, descLabel: '', mode: 'family' },
    { key: 'NATU', label: 'Naturalization', tag: 'NATU', aliases: ['NaturalizationCertificate', 'NaturalizationDeclaration', 'NaturalizationPetition'], descLabel: 'Notes', mode: 'note' },
    { key: 'BAPM', label: 'Baptism', tag: 'BAPM', descLabel: 'Church / notes', mode: 'note' },
    { key: 'EDUC', label: 'Education', tag: 'EDUC', descLabel: 'School or qualification', mode: 'value' },
    { key: 'OCCU', label: 'Occupation', tag: 'OCCU', descLabel: 'Occupation', mode: 'value' },
    { key: 'EMPLOYMENT', label: 'Employment', tag: 'EVEN', type: 'Employment', descLabel: 'Employer / role / details', mode: 'value' },
    { key: 'NAME', label: 'Name', tag: 'EVEN', type: 'Name', aliases: ['Name Change'], descLabel: 'Name / change details', mode: 'value' },
    { key: 'MILT', label: 'Military', tag: 'EVEN', type: 'Military Service', aliases: ['MilitaryId', 'Enlistment', 'Internment'], descLabel: 'Unit / rank / notes', mode: 'value' },
    { key: 'MEMBERSHIP', label: 'Membership', tag: 'EVEN', type: 'Membership', descLabel: 'Organisation / membership details', mode: 'value' },
    { key: 'PROPERTY', label: 'Property', tag: 'EVEN', type: 'Property', aliases: ['Property Audit'], descLabel: 'Property / details', mode: 'value' },
    { key: 'POLICE', label: 'Police Record/Court Papers', tag: 'EVEN', type: 'Police Record/Court Papers', aliases: ['Police Record'], descLabel: 'Record / court details', mode: 'value' },
    { key: 'RELI', label: 'Religious', tag: 'EVEN', type: 'Religious', descLabel: 'Description / notes', mode: 'value' },
    { key: 'EMIG', label: 'Departure', tag: 'EMIG', type: 'Departure', descLabel: 'Notes', mode: 'note' },
    { key: 'IMMI', label: 'Arrival', tag: 'IMMI', type: 'Arrival', descLabel: 'Notes', mode: 'note' },
    { key: 'TRAVEL', label: 'Travel', tag: 'EVEN', type: 'Travel', aliases: ['Destination', 'Origin'], descLabel: 'Details', mode: 'value' },
    { key: 'OBIT', label: 'Obituary', tag: 'EVEN', type: 'Obituary', aliases: ['Obituary - The Chemist and Druggist', 'Newspaper Report of death - The Advocate'], titled: true, notes: true, descLabel: 'Description', mode: 'value' },
    { key: 'BURI', label: 'Burial', tag: 'BURI', descLabel: 'Cemetery / notes', mode: 'note' },
    { key: 'CREM', label: 'Cremation', tag: 'CREM', descLabel: 'Cemetery / notes', mode: 'note' },
    { key: 'BIRT', label: 'Birth', tag: 'BIRT', descLabel: 'Notes', mode: 'note' },
    { key: 'DEAT', label: 'Death', tag: 'DEAT', aliases: ['CauseOfDeath'], descLabel: 'Notes', mode: 'note' },
    { key: 'ADOP', label: 'Adoption', tag: 'ADOP', descLabel: 'Family / notes', mode: 'note' },
    { key: 'BARM', label: 'Bar Mitzvah', tag: 'BARM', descLabel: 'Synagogue / notes', mode: 'note' },
    { key: 'BASM', label: 'Bas Mitzvah', tag: 'BASM', descLabel: 'Synagogue / notes', mode: 'note' },
    { key: 'BLES', label: 'Blessing', tag: 'BLES', descLabel: 'Where / notes', mode: 'note' },
    { key: 'CHR', label: 'Christening', tag: 'CHR', descLabel: 'Church / notes', mode: 'note' },
    { key: 'CHRA', label: 'Adult Christening', tag: 'CHRA', descLabel: 'Church / notes', mode: 'note' },
    { key: 'CONF', label: 'Confirmation', tag: 'CONF', descLabel: 'Church / notes', mode: 'note' },
    { key: 'FCOM', label: 'First Communion', tag: 'FCOM', descLabel: 'Church / notes', mode: 'note' },
    { key: 'CENS', label: 'Census', tag: 'CENS', descLabel: 'Household / notes', mode: 'note' },
    { key: 'GRAD', label: 'Graduation', tag: 'GRAD', descLabel: 'School or qualification', mode: 'value' },
    { key: 'RETI', label: 'Retirement', tag: 'RETI', descLabel: 'Occupation / notes', mode: 'note' },
    { key: 'ORDN', label: 'Ordination', tag: 'ORDN', descLabel: 'Church / notes', mode: 'note' },
    { key: 'PROB', label: 'Probate', tag: 'PROB', descLabel: 'Court / will details', mode: 'value' },
    { key: 'WILL', label: 'Will', tag: 'WILL', descLabel: 'Bequest / notes', mode: 'value' },
    { key: 'SSN', label: 'Social Security Number', tag: 'SSN', descLabel: 'Number', mode: 'value' },
    // Biography is a life story, not a single note line: it is stored as an EVEN
    // with a TYPE, an optional TITL headline and a long CONT-split NOTE (see
    // biographyEventLines). The editor shows a multi-line text area for it.
    { key: 'BIO', label: 'Biography', tag: 'EVEN', type: 'Biography', descLabel: 'Biography', mode: 'longtext' },
    // Honours and awards have no standard GEDCOM tag, so they are typed EVENs.
    { key: 'AWARD', label: 'Award/Certificate/Honour/Medal', tag: 'EVEN', type: 'Award/Certificate/Honour/Medal', aliases: ['Medal', 'Honour'], descLabel: 'Description', mode: 'value' },
    { key: 'OTHER', label: 'Other', tag: 'EVEN', custom: true, descLabel: 'Description / notes', mode: 'value' }
  ];

  const religionOptions = [
    ['Buddhism', 'religionWheel'], ['Catholic (Christian Branch)', 'religion'],
    ['Chinese Traditional Religions', 'religionYinYang'], ['Christianity', 'religion'],
    ['Hinduism', 'religionOm'], ['Islam', 'religionCrescent'], ['Jainism', 'religionWheel'],
    ['Judaism', 'religionStar'], ['Orthodox (Christian Branch)', 'religionOrthodox'],
    ['Other', 'religionGlobe'], ['Protestant (Christian Branch)', 'religion'],
    ['Sikhism', 'religionKhanda'], ['Spiritism', 'religionSpirit']
  ];

  function religionDateRange(value) {
    const text = String(value || '').trim().toUpperCase().replace(/^(?:ABT\.?|ABOUT|CAL|EST)\s+/, '')
      .replace(/\b(JANUARY|FEBRUARY|MARCH|APRIL|JUNE|JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER)\b/g, (month) => month.slice(0, 3))
      .replace(/,/g, ' ').replace(/\s+/g, ' ');
    const range = text.match(/^(?:BET|FROM)\s+(.+?)\s+(?:AND|TO)\s+(.+)$/);
    if (range) {
      const from = religionDateRange(range[1]);
      const to = religionDateRange(range[2]);
      return from && to && from[0] <= to[1] ? [from[0], to[1]] : null;
    }
    const bound = text.match(/^(BEF|AFT)\s+(.+)$/);
    if (bound) {
      const date = religionDateRange(bound[2]);
      return !date ? null : bound[1] === 'BEF' ? [-Infinity, date[0] - 1] : [date[1] + 1, Infinity];
    }
    const exact = datePickerValue(text);
    if (exact) {
      const date = Number(exact.replaceAll('-', ''));
      return [date, date];
    }
    const partial = text.match(/^(?:([A-Z]{3})\s+)?(\d{4})$/);
    if (!partial) return null;
    const year = Number(partial[2]) * 10000;
    if (!partial[1]) return [year + 101, year + 1231];
    const month = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'].indexOf(partial[1]) + 1;
    return month ? [year + month * 100 + 1, year + month * 100 + 31] : null;
  }

  function personReligions(person) {
    const selections = person.events.filter((event) => lifeEventConfigFor(event)?.key === 'RELI' && event.religion)
      .map((event) => ({ option: religionOptions.find(([label]) => label.toLocaleLowerCase() === event.religion.toLocaleLowerCase()),
        range: religionDateRange(event.date) }));
    const dated = selections.filter((entry) => entry.range);
    const latest = dated.length
      ? dated.filter((entry) => !dated.some((other) => other.range[0] > entry.range[1]))
      : selections;
    return [...new Map(latest.filter((entry) => entry.option)
      .map(({ option }) => [option[0], { label: option[0], icon: option[1] }])).values()];
  }

  // The extra GEDCOM subfields each event type can hold, on top of the fields
  // every event shares (date, place, description, sources, media). Used only by
  // the type-change preview: a typed EVEN (Military, Award, Other) keeps extra
  // 2-level tags such as REGI, RANK or _SERN, which the editor does not show but
  // the GEDCOM may carry. A target type that can hold the same tag keeps it.
  // TITL is deliberately absent: the dialog shows the value as the Description
  // unless the event is a Biography, so it is never reported as lost data.
  const lifeEventExtraFields = {
    MILT: ['REGI', 'RANK', '_SERN'],
    RELI: ['RELI'],
    TRAVEL: ['_DEPARTURE'],
    MARR: ['TYPE'],
    DIV: ['TYPE']
  };
  const lifeEventTypeLabel = (config) => (config ? config.label : 'this event');
  const lifeEventExtraFieldsFor = (config) => (config ? lifeEventExtraFields[config.key] || [] : []);

  // Works out what a change of type keeps, drops and adds. Shared fields are
  // always kept; a field only the old type supports is lost, and a field only
  // the new type supports is offered as an empty addition.
  function lifeEventTypeChangeSummary(fromConfig, toConfig) {
    const fromExtras = lifeEventExtraFieldsFor(fromConfig);
    const toExtras = lifeEventExtraFieldsFor(toConfig);
    const fromCustom = Boolean(fromConfig?.custom);
    const toCustom = Boolean(toConfig?.custom);
    const common = ['Date', 'Place', 'Description', 'Sources', 'Attachments'];
    if (fromConfig?.tag === 'MARR' || toConfig?.tag === 'MARR') common.push('Marriage type');
    const preserved = [...common];
    // The description and its storage differ between a note event and a value
    // event, but the text itself is carried across, so it is never listed as lost.
    if (fromCustom || toCustom) preserved.push('Event name');
    const removed = fromExtras.filter((tag) => !toExtras.includes(tag)).map((tag) => lifeEventExtraFieldLabel(tag));
    const added = toExtras.filter((tag) => !fromExtras.includes(tag)).map((tag) => lifeEventExtraFieldLabel(tag));
    return {
      same: Boolean(fromConfig && toConfig && fromConfig.key === toConfig.key),
      familyChanged: Boolean(fromConfig?.family) !== Boolean(toConfig?.family),
      preserved,
      removed,
      added
    };
  }

  function lifeEventExtraFieldLabel(tag) {
    return ({ REGI: 'Regiment', RANK: 'Rank', _SERN: 'Service number', TITL: 'Title', TYPE: 'Type detail', RELI: 'Religion', _DEPARTURE: 'Place of departure' })[tag] || tag;
  }

  function lifeEventConfigFor(event) {
    if (event.familyId) return lifeEventTypes.find((entry) => entry.family && entry.tag === event.type);
    if (event.type === 'EVEN') {
      const detail = (event.detail || '').trim().toLocaleLowerCase();
      return lifeEventTypes.find((entry) => entry.type && entry.type.toLocaleLowerCase() === detail) ||
        lifeEventTypes.find((entry) => entry.custom);
    }
    return lifeEventTypes.find((entry) => entry.tag === event.type && !entry.custom && !entry.family && entry.tag !== 'EVEN') ||
      { key: event.type, label: eventNames[event.type] || event.type, tag: event.type, descLabel: 'Notes', mode: 'note' };
  }

  const lifeEventFields = () => ({
    dialog: document.querySelector('#lifeEventDialog'),
    title: document.querySelector('#lifeEventTitle'),
    type: document.querySelector('#lifeEventType'),
    typeHint: document.querySelector('#lifeEventTypeHint'),
    typeChange: document.querySelector('#lifeEventTypeChange'),
    customField: document.querySelector('#lifeEventCustomTypeField'),
    custom: document.querySelector('#lifeEventCustomType'),
    date: document.querySelector('#lifeEventDate'),
    dateField: document.querySelector('#lifeEventDateField'),
    picker: document.querySelector('#lifeEventDatePicker'),
    place: document.querySelector('#lifeEventPlace'),
    placeLabel: document.querySelector('#lifeEventPlaceLabel'),
    departureField: document.querySelector('#lifeEventDepartureField'),
    departure: document.querySelector('#lifeEventDeparture'),
    descLabel: document.querySelector('#lifeEventDescriptionLabel'),
    descField: document.querySelector('#lifeEventDescriptionField'),
    desc: document.querySelector('#lifeEventDescription'),
    // Long-text events (Biography) use these instead of the single-line desc.
    longTextField: document.querySelector('#lifeEventLongTextField'),
    longTextLabel: document.querySelector('#lifeEventLongTextLabel'),
    longText: document.querySelector('#lifeEventLongText'),
    titleField: document.querySelector('#lifeEventTitleField'),
    titleLabel: document.querySelector('#lifeEventTitleLabel'),
    titleText: document.querySelector('#lifeEventTitleText'),
    spouseField: document.querySelector('#lifeEventSpouseField'),
    spouse: document.querySelector('#lifeEventSpouse'),
    newGivenField: document.querySelector('#lifeEventNewSpouseGivenField'),
    newGiven: document.querySelector('#lifeEventNewSpouseGiven'),
    newSurnameField: document.querySelector('#lifeEventNewSpouseSurnameField'),
    newSurname: document.querySelector('#lifeEventNewSpouseSurname'),
    marriageTypeField: document.querySelector('#lifeEventMarriageTypeField'),
    marriageType: document.querySelector('#lifeEventMarriageType'),
    religionField: document.querySelector('#lifeEventReligionField'),
    religion: document.querySelector('#lifeEventReligion'),
    deleteHint: document.querySelector('#lifeEventDeleteHint'),
    error: document.querySelector('#lifeEventError'),
    remove: document.querySelector('#lifeEventDelete'),
    notable: document.querySelector('#lifeEventNotable'),
    notableHint: document.querySelector('#lifeEventNotableHint'),
    typeChangeDialog: document.querySelector('#lifeEventTypeChangeDialog'),
    typeChangeSummary: document.querySelector('#lifeEventTypeChangeSummary'),
    typeChangeConfirm: document.querySelector('#lifeEventTypeChangeContinue'),
    submit: document.querySelector('#lifeEventForm button[type="submit"]'),
    mediaHeading: document.querySelector('#lifeEventMediaHeading'),
    mediaAdd: document.querySelector('#lifeEventMediaAdd'),
    mediaInput: document.querySelector('#lifeEventMediaInput'),
    mediaList: document.querySelector('#lifeEventMediaList'),
    mediaHint: document.querySelector('#lifeEventMediaHint'),
    sourceList: document.querySelector('#lifeEventSourceList'),
    sourceAdd: document.querySelector('#lifeEventSourceAdd')
  });

  function eventMediaLines(names) {
    return names.flatMap((name) => {
      const extension = (name.match(/\.([^.\\/]+)$/)?.[1] || '').toLocaleLowerCase();
      return ['2 OBJE', `3 FILE ${name}`, ...(extension ? [`4 FORM ${extension}`] : [])];
    });
  }

  function mediaLinkedText(names) {
    return names.length ? ` ${names.length} media item${names.length === 1 ? '' : 's'} linked to the event.` : '';
  }

  // Each "2 SOUR" citation in an event block, with its deeper lines (PAGE, DATA, _APID, ...).
  function readEventCitations(lines, start) {
    const citations = [];
    const end = lifeEventBlockEnd(lines, start);
    for (let index = start + 1; index < end; index += 1) {
      const field = parseGedcomField(lines[index]);
      if (field?.level !== 2 || field.tag !== 'SOUR') continue;
      let stop = index + 1;
      while (stop < end && (parseGedcomField(lines[stop])?.level ?? 3) > 2) stop += 1;
      const block = lines.slice(index, stop);
      const pageIndex = gedcomLineIndexOf(block, 'PAGE', 3);
      let page = '';
      if (pageIndex >= 0) {
        page = parseGedcomField(block[pageIndex]).value;
        for (let offset = pageIndex + 1; offset < block.length; offset += 1) {
          const part = parseGedcomField(block[offset]);
          if (!part || part.level <= 3) break;
          if (part.level === 4 && part.tag === 'CONC') page += part.value;
          else if (part.level === 4 && part.tag === 'CONT') page += ` ${part.value}`;
        }
      }
      citations.push({ index, lines: block, sourceId: gedcomPointer(field.value), text: gedcomPointer(field.value) ? '' : field.value.trim(), page: page.replace(/\s+/g, ' ').trim() });
      index = stop - 1;
    }
    return citations;
  }

  function lifeEventBlockFor(pending) {
    if (pending.familyId) {
      const record = findGedcomRecord('FAM', pending.familyId);
      const lines = record?.lines || [];
      const start = gedcomLineIndexOf(lines, pending.config.tag);
      return start < 0 ? null : { lines, start };
    }
    if (pending.ordinal === null) return null;
    const lines = findGedcomRecord('INDI', pending.personId)?.lines || [];
    const start = findLifeEventStart(lines, pending.ordinal);
    return start < 0 ? null : { lines, start };
  }

  function sourceOptionLabel(source) {
    const title = cleanEventDisplayText(source.title) || 'Untitled source';
    return `${title.length > 90 ? `${title.slice(0, 87)}…` : title} (${source.id})`;
  }

  function addLifeEventSourceRow(citation = { originalIndex: -1, sourceId: '', page: '', text: '' }) {
    const fields = lifeEventFields();
    const row = document.createElement('div');
    row.className = 'life-event-source-row';
    row.dataset.originalIndex = String(citation.originalIndex);
    const select = document.createElement('select');
    select.className = 'life-event-source-select';
    select.setAttribute('aria-label', 'Source');
    if (citation.text) {
      select.append(new Option(`Text citation: ${citation.text.slice(0, 80)}`, '__text__'));
      select.disabled = true;
    } else {
      select.append(new Option('Choose a source…', ''), new Option('＋ New source…', '__new__'));
      const sources = [...state.sources.values()].sort((a, b) =>
        (cleanEventDisplayText(a.title) || '\uffff').localeCompare(cleanEventDisplayText(b.title) || '\uffff') || a.id.localeCompare(b.id));
      for (const source of sources) select.append(new Option(sourceOptionLabel(source), source.id));
      if (citation.sourceId && !state.sources.has(citation.sourceId)) {
        select.append(new Option(`Missing source record (${citation.sourceId})`, citation.sourceId));
      }
      select.value = citation.sourceId || '';
    }
    const page = document.createElement('input');
    page.type = 'text';
    page.className = 'life-event-source-page';
    page.maxLength = 240;
    page.placeholder = 'Page / citation detail';
    page.setAttribute('aria-label', 'Page or citation detail');
    page.autocomplete = 'off';
    page.value = citation.page || '';
    page.disabled = Boolean(citation.text);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'life-event-source-remove';
    remove.textContent = '×';
    remove.title = 'Remove this source from the event (the source record is kept)';
    remove.setAttribute('aria-label', 'Remove this source from the event');
    const newTitle = document.createElement('input');
    newTitle.type = 'text';
    newTitle.className = 'life-event-source-new';
    newTitle.maxLength = 240;
    newTitle.placeholder = 'New source title, e.g. 1881 England Census';
    newTitle.setAttribute('aria-label', 'New source title');
    newTitle.autocomplete = 'off';
    newTitle.hidden = true;
    select.addEventListener('change', () => {
      newTitle.hidden = select.value !== '__new__';
      if (!newTitle.hidden) newTitle.focus();
    });
    remove.addEventListener('click', () => {
      const next = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      syncLifeEventSourceEmpty();
      (next?.querySelector('select:not(:disabled), input') || fields.sourceAdd).focus();
    });
    row.append(select, page, remove, newTitle);
    const extraLines = citation.lines ? citation.lines.slice(1).map(parseGedcomField).filter((entry) => entry?.level === 3 && entry.tag !== 'PAGE').length : 0;
    if (extraLines) {
      const extra = document.createElement('span');
      extra.className = 'life-event-source-extra';
      extra.textContent = `${extraLines} other citation detail${extraLines === 1 ? '' : 's'} (e.g. data, quality or record ID) will be kept.`;
      row.append(extra);
    }
    fields.sourceList.querySelector('.life-event-media-empty')?.remove();
    fields.sourceList.append(row);
    return row;
  }

  function syncLifeEventSourceEmpty() {
    const list = lifeEventFields().sourceList;
    if (list.querySelector('.life-event-source-row')) return;
    if (!list.querySelector('.life-event-media-empty')) {
      const empty = document.createElement('span');
      empty.className = 'life-event-media-empty';
      empty.textContent = 'No sources cited for this event.';
      list.append(empty);
    }
  }

  function initLifeEventSources() {
    const pending = state.pendingLifeEvent;
    const fields = lifeEventFields();
    fields.sourceList.replaceChildren();
    const block = lifeEventBlockFor(pending);
    pending.citations = block ? readEventCitations(block.lines, block.start) : [];
    pending.citations.forEach((citation, originalIndex) => addLifeEventSourceRow({ ...citation, originalIndex }));
    syncLifeEventSourceEmpty();
  }

  // Reads the source rows. New sources get reserved IDs; their records are only added by commitNewSources().
  function collectLifeEventCitations() {
    const pending = state.pendingLifeEvent;
    const clean = (text) => text.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    const reserved = new Set(state.gedcomRecords.filter((record) => record.tag === 'SOUR').map((record) => record.xref));
    const newSources = new Map();
    const lines = [];
    for (const row of lifeEventFields().sourceList.querySelectorAll('.life-event-source-row')) {
      const original = pending.citations?.[Number(row.dataset.originalIndex)] || null;
      const select = row.querySelector('.life-event-source-select');
      const page = clean(row.querySelector('.life-event-source-page').value);
      if (original?.text) { lines.push(...original.lines); continue; }
      let sourceId = select.value;
      if (sourceId === '__new__') {
        const title = clean(row.querySelector('.life-event-source-new').value);
        if (!title) return { error: 'Enter a title for the new source, or choose an existing source.' };
        const key = title.toLocaleLowerCase();
        const existing = [...state.sources.values()].find((source) => cleanEventDisplayText(source.title).toLocaleLowerCase() === key);
        if (existing) sourceId = existing.id;
        else if (newSources.has(key)) sourceId = newSources.get(key).id;
        else {
          let number = 1;
          while (reserved.has(`S${number}`)) number += 1;
          sourceId = `S${number}`;
          reserved.add(sourceId);
          newSources.set(key, { id: sourceId, title });
        }
      }
      if (!sourceId) {
        if (!page) continue;
        return { error: 'Choose a source for each citation detail, or remove the empty source row.' };
      }
      if (original) {
        const block = [...original.lines];
        if (sourceId !== original.sourceId) block[0] = `2 SOUR @${sourceId}@`;
        if (page !== original.page) {
          const pageIndex = gedcomLineIndexOf(block, 'PAGE', 3);
          if (pageIndex >= 0) {
            let stop = pageIndex + 1;
            while (stop < block.length && (parseGedcomField(block[stop])?.level ?? 4) > 3) stop += 1;
            block.splice(pageIndex, stop - pageIndex, ...(page ? [`3 PAGE ${page}`] : []));
          } else if (page) block.splice(1, 0, `3 PAGE ${page}`);
        }
        lines.push(...block);
      } else {
        lines.push(`2 SOUR @${sourceId}@`, ...(page ? [`3 PAGE ${page}`] : []));
      }
    }
    return {
      lines, newSources: [...newSources.values()],
      changed: lines.join('\n') !== (pending.citations || []).flatMap((citation) => citation.lines).join('\n')
    };
  }

  function commitNewSources(sources) {
    for (const source of sources) {
      addRecordBeforeTrailer({ xref: source.id, tag: 'SOUR', lines: [`0 @${source.id}@ SOUR`, `1 TITL ${source.title}`] });
    }
  }

  // Swaps the event's existing citation blocks for the edited ones, keeping them where they were.
  function replaceEventCitations(lines, start, citationLines) {
    const current = readEventCitations(lines, start);
    const insertAt = current[0]?.index ?? lifeEventBlockEnd(lines, start);
    for (const citation of [...current].reverse()) lines.splice(citation.index, citation.lines.length);
    lines.splice(insertAt, 0, ...citationLines);
  }

  function sourcesChangedText(citations) {
    return citations.newSources.length
      ? ` ${citations.newSources.length} new source record${citations.newSources.length === 1 ? '' : 's'} created.` : '';
  }

  const lifeEventPreviewUrls = [];
  function releaseLifeEventPreviewUrls() {
    lifeEventPreviewUrls.splice(0).forEach((url) => URL.revokeObjectURL(url));
  }

  function availableLifeEventMedia(pending) {
    const person = state.people.get(pending.personId);
    const paths = [...mediaPathsForPerson(pending.personId),
      ...(person?.events || []).flatMap((event) => event.mediaPaths || [])];
    return [...new Set(paths)].filter((path) =>
      !pending.existingMedia.includes(path) && !(pending.linkedMedia || []).includes(path));
  }

  function renderLifeEventMedia() {
    const fields = lifeEventFields();
    const pending = state.pendingLifeEvent;
    if (!pending) return;
    releaseLifeEventPreviewUrls();
    const existing = [...pending.existingMedia, ...(pending.linkedMedia || [])];
    const selector = document.querySelector('#lifeEventExistingMedia');
    const previous = selector.value;
    selector.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Select attached media…';
    selector.append(placeholder);
    for (const path of availableLifeEventMedia(pending)) {
      const option = document.createElement('option');
      option.value = path;
      option.textContent = path;
      selector.append(option);
    }
    selector.value = [...selector.options].some((option) => option.value === previous) ? previous : '';
    selector.disabled = selector.options.length === 1;
    document.querySelector('#lifeEventLinkMedia').disabled = selector.disabled;
    const added = pending.newMedia;
    const makeItem = (name, thumbContent, className = '', href = '') => {
      const item = document.createElement('div');
      item.className = `life-event-media-item${className ? ` ${className}` : ''}`;
      item.title = name;
      const thumb = document.createElement(href ? 'a' : 'span');
      thumb.className = 'life-event-media-thumb';
      if (href) {
        thumb.href = href;
        thumb.target = '_blank';
        thumb.rel = 'noopener';
        thumb.setAttribute('aria-label', `Open ${name}`);
      }
      thumb.append(thumbContent);
      const caption = document.createElement('span');
      caption.className = 'life-event-media-name';
      caption.textContent = name;
      item.append(thumb, caption);
      return item;
    };
    // Classification dropdown, matching the Media page so a file uploaded here
    // is filed the same way as one classified there.
    const makeClassify = (mediaKey, label) => mediaClassifyControl(mediaKey, label);
    const makeRemoveButton = (dataKey, index, icon, label) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'life-event-media-remove';
      if (dataKey === 'deleteEventMedia') button.classList.add('delete-action');
      button.dataset[dataKey] = String(index);
      button.textContent = icon;
      button.title = label;
      button.setAttribute('aria-label', label);
      return button;
    };
    const previewFor = (file, url) => {
      if (!isImageFile(file)) return 'PDF';
      const image = document.createElement('img');
      image.src = url;
      image.alt = '';
      image.loading = 'lazy';
      return image;
    };

    const items = [];
    let missing = 0;
    existing.forEach((path, index) => {
      const file = state.mediaIndex ? resolveMediaFile(path) : null;
      const name = file?.name || path.split(/[\\/]/).pop() || path;
      let item;
      if (file) {
        item = makeItem(name, previewFor(file, mediaUrl(file)), '', mediaUrl(file));
      } else {
        missing += 1;
        item = makeItem(name, state.mediaIndex ? 'Not found' : 'Not linked', 'is-missing');
      }
      item.append(index < pending.existingMedia.length
        ? makeRemoveButton('deleteEventMedia', index, '🗑', `Remove or delete ${name}`)
        : makeRemoveButton('removeLinkedMedia', index - pending.existingMedia.length, '×', `Don't link ${name}`));
      // Existing files are classified by their media-folder path.
      item.append(makeClassify(path, name));
      items.push(item);
    });
    added.forEach((entry, index) => {
      const url = URL.createObjectURL(entry.file);
      lifeEventPreviewUrls.push(url);
      const item = makeItem(entry.file.name, previewFor(entry.file, url), 'is-new');
      const badge = document.createElement('span');
      badge.className = 'life-event-media-badge';
      badge.textContent = 'New';
      item.append(badge, makeRemoveButton('removeNewMedia', index, '×', `Don't upload ${entry.file.name}`));
      // New files are classified by filename until they are saved to the folder.
      item.append(makeClassify(entry.file.name, entry.file.name));
      items.push(item);
    });
    if (!items.length) {
      const empty = document.createElement('span');
      empty.className = 'life-event-media-empty';
      empty.textContent = 'No media linked to this event.';
      items.push(empty);
    }
    fields.mediaList.replaceChildren(...items);
    fields.mediaHeading.textContent = `Media (${existing.length + added.length})`;

    const mode = mediaSaveMode();
    fields.mediaAdd.disabled = mode === 'none' || mode === 'unsupported';
    fields.mediaAdd.title = mode === 'folder'
      ? 'Choose photos or PDFs to save to the selected media folder'
      : mode === 'helper'
        ? `Choose photos or PDFs; saved by the local helper to ${state.mediaHelper.folder}`
        : 'Select a media folder before uploading files';
    const hints = [];
    if (pending.mediaNotice) hints.push(pending.mediaNotice);
    if (mode === 'none') hints.push('Select a media folder with the Media button before uploading files.');
    if (mode === 'unsupported') hints.push('This browser cannot save files. Use Chrome or Edge, or run the local helper, to upload media.');
    if (missing && !state.mediaIndex) hints.push('Link the media folder to preview attached files.');
    if (added.length) hints.push('New files are saved to the media folder and linked to this event when you click Save.');
    fields.mediaHint.textContent = hints.join(' ');
    fields.mediaHint.hidden = !hints.length;
  }

  function addLifeEventMediaFiles(files) {
    const pending = state.pendingLifeEvent;
    if (!pending) return;
    const fields = lifeEventFields();
    const rejected = files.filter((file) => !isSupportedMediaFile(file));
    for (const file of files) {
      if (!isSupportedMediaFile(file)) continue;
      if (pending.newMedia.some((entry) => entry.file.name === file.name && entry.file.size === file.size)) continue;
      pending.newMedia.push({ file, savedName: null });
    }
    fields.error.hidden = !rejected.length;
    if (rejected.length) fields.error.textContent = `${rejected.map((file) => file.name).join(', ')} ${rejected.length === 1 ? 'is' : 'are'} not a photo or PDF.`;
    renderLifeEventMedia();
  }

  // Mirrors saveLifeEvent's input checks so files are not uploaded for an event that cannot be saved.
  function lifeEventInputError() {
    const pending = state.pendingLifeEvent;
    const fields = lifeEventFields();
    const clean = (text) => text.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    const config = pending.ordinal === null
      ? lifeEventTypes.find((entry) => entry.key === fields.type.value) || lifeEventTypes[0]
      : pending.config;
    if (config.family || (pending.individualMarriage && fields.type.value === 'MARR' && fields.spouse.value)) {
      const spouseId = fields.spouse.value;
      if (spouseId === '__new__' && !clean(fields.newGiven.value).replaceAll('/', ' ').trim()) return 'Enter the new spouse\'s given name.';
      if (!spouseId && config.tag !== 'MARR' && !pending.familyId) return 'Choose a spouse from the list, or enter a new spouse.';
      if (pending.familyId && (config.tag !== 'MARR' || spouseId === pending.originalSpouseId)) return '';
      if (spouseId && spouseId !== '__new__' && !state.people.has(spouseId)) return 'The selected spouse could not be found.';
      const familyKey = config.tag === 'DIV' ? 'divorce' : 'marriage';
      const existingFamily = spouseId && spouseId !== '__new__' && [...state.families.values()].find((family) =>
        (family.husbandId === pending.personId && family.wifeId === spouseId) ||
        (family.wifeId === pending.personId && family.husbandId === spouseId));
      if (existingFamily?.[familyKey]) return `A ${config.label.toLocaleLowerCase()} with this person is already recorded. Click it in the Life events list to edit it.`;
      return '';
    }
    if (config.custom && !clean(fields.custom.value)) return 'Enter a name for this event, such as Census or Probate.';
    if (pending.ordinal === null && !clean(fields.date.value) && !clean(fields.place.value) && !clean(fields.desc.value)
      && !((config.mode === 'longtext' || config.notes) && String(fields.longText?.value || '').trim())
      && !((config.mode === 'longtext' || config.titled) && clean(fields.titleText?.value || ''))
      && !(config.key === 'TRAVEL' && clean(fields.departure.value))) {
      return config.key === 'TRAVEL' ? 'Enter a date, departure, arrival or details for this event.'
        : 'Enter a date, place or description for this event.';
    }
    return '';
  }

  // Returns the saved names of all new files, or null when any could not be saved.
  async function uploadLifeEventMedia() {
    const pending = state.pendingLifeEvent;
    const fields = lifeEventFields();
    const waiting = pending.newMedia.filter((entry) => !entry.savedName);
    if (waiting.length) {
      const mode = mediaSaveMode();
      if (mode !== 'folder' && mode !== 'helper') {
        fields.error.textContent = 'Select a media folder before saving new media, or remove the new files.';
        fields.error.hidden = false;
        return null;
      }
      const directoryHandle = state.mediaDirectoryHandle;
      const submitText = fields.submit.textContent;
      fields.submit.disabled = true;
      fields.submit.textContent = 'Saving media…';
      const failed = [];
      for (const entry of waiting) {
        try {
          entry.savedName = await storeMediaFile(entry.file, mode, directoryHandle, pending.personId);
        } catch {
          failed.push(entry.file.name);
        }
      }
      fields.submit.disabled = false;
      fields.submit.textContent = submitText;
      if (state.pendingLifeEvent !== pending) return null;
      if (failed.length) {
        fields.error.textContent = `${failed.join(', ')} could not be saved to the media folder. Remove ${failed.length === 1 ? 'it' : 'them'} or try again.`;
        fields.error.hidden = false;
        return null;
      }
    }
    return [...new Set([...(pending.linkedMedia || []), ...pending.newMedia.map((entry) => entry.savedName)])];
  }

  let pendingEventMediaDelete = null;
  let pendingMediaLibraryDelete = null;
  let pendingPersonDelete = null;

  function openEventMediaRemoveDialog(path) {
    if (!path || !state.pendingLifeEvent) return;
    const file = state.mediaIndex ? resolveMediaFile(path) : null;
    const name = file?.name || path.split(/[\\/]/).pop() || path;
    pendingEventMediaDelete = { path, name, eventState: state.pendingLifeEvent };
    document.querySelector('#eventMediaRemoveName').textContent = name;
    const deleteButton = document.querySelector('#eventMediaDeleteFile');
    const detail = document.querySelector('#eventMediaDeleteFileDetail');
    const canDelete = canDeleteMediaFile(file);
    deleteButton.disabled = !canDelete;
    detail.textContent = canDelete
      ? 'Deletes the image or PDF from the media folder and removes every link to it in this tree.'
      : !file
        ? 'Unavailable: the file was not found in the linked media folder.'
        : 'Unavailable: select the media folder with write access (Chrome or Edge), or use the local helper, to delete files.';
    document.querySelector('#eventMediaRemoveDialog').showModal();
  }

  function openMediaLibraryDeleteDialog(entry) {
    if (!entry?.file || !canDeleteMediaFile(entry.file)) return;
    const linkedPeople = [...entry.people.values()].map(({ person }) => person.name);
    pendingMediaLibraryDelete = {
      path: entry.path,
      key: entry.key,
      name: entry.file.name,
      personId: entry.people.keys().next().value || state.selectedId || state.people.keys().next().value
    };
    document.querySelector('#mediaLibraryDeleteName').textContent = entry.file.name;
    document.querySelector('#mediaLibraryDeleteText').textContent =
      `This file will be permanently deleted from the media folder and cannot be recovered from Kinship Atlas.${linkedPeople.length ? ` It is linked to ${linkedPeople.join(', ')}; all links to it in this GEDCOM will be removed.` : ' No person links are recorded for this file.'}`;
    document.querySelector('#mediaLibraryDeleteDialog').showModal();
  }

  function setLifeEventMediaNotice(message) {
    if (!state.pendingLifeEvent) return;
    state.pendingLifeEvent.mediaNotice = message;
    renderLifeEventMedia();
  }

  async function submitLifeEvent() {
    const pending = state.pendingLifeEvent;
    const fields = lifeEventFields();
    if (!pending || pending.saving) return;
    // The star is a button; its pressed state is the source of truth.
    pending.notable = Boolean(fields.notable?.getAttribute?.('aria-pressed') === 'true');
    const citations = collectLifeEventCitations();
    if (citations.error) {
      fields.error.textContent = citations.error;
      fields.error.hidden = false;
      return;
    }
    if (pending.newMedia.length) {
      const inputError = lifeEventInputError();
      if (inputError) {
        fields.error.textContent = inputError;
        fields.error.hidden = false;
        return;
      }
    }
    pending.saving = true;
    try {
      const mediaNames = await uploadLifeEventMedia();
      if (mediaNames && state.pendingLifeEvent === pending) await saveLifeEvent(false, mediaNames);
    } finally {
      pending.saving = false;
    }
  }

  // The Notable star: a toggle button whose aria-pressed state is the value.
  // Filled star when on, hollow star when off; the label stays put so the button
  // never changes width and the row stays aligned.
  function syncLifeEventNotable(on) {
    const fields = lifeEventFields();
    const star = fields.notable;
    if (!star) return;
    star.setAttribute('aria-pressed', on ? 'true' : 'false');
    star.classList.toggle('is-on', Boolean(on));
    const glyph = star.querySelector('.life-event-notable-star');
    if (glyph) glyph.textContent = on ? '★' : '☆';
  }

  function lifeEventNotableOn() {
    return lifeEventFields().notable?.getAttribute?.('aria-pressed') === 'true';
  }

  function syncNewSpouseFields() {
    const fields = lifeEventFields();
    const isNew = !fields.spouseField.hidden && !fields.spouse.disabled && fields.spouse.value === '__new__';
    fields.newGivenField.hidden = !isNew;
    fields.newSurnameField.hidden = !isNew;
  }

  // A live one-line warning under the type selector while editing an existing
  // event, so the loss is visible before Save is even pressed.
  function syncLifeEventTypeChangeNote() {
    const pending = state.pendingLifeEvent;
    const fields = lifeEventFields();
    if (!fields.typeChange) return;
    if (!pending || pending.ordinal === null || pending.typeChangeConfirmed) { fields.typeChange.hidden = true; fields.typeChange.textContent = ''; return; }
    const target = lifeEventTypes.find((entry) => entry.key === fields.type.value) || null;
    const original = pending.originalConfig || null;
    const summary = lifeEventTypeChangeSummary(original, target);
    if (!target || summary.same || summary.familyChanged) { fields.typeChange.hidden = true; fields.typeChange.textContent = ''; return; }
    fields.typeChange.hidden = false;
    fields.typeChange.textContent = summary.removed.length
      ? `Changing to ${target.label} will remove: ${summary.removed.join(', ')}. You will be asked to confirm before saving.`
      : `Changing to ${target.label} keeps all the data this event holds. You will be asked to confirm before saving.`;
  }

  // Renders the Event Type Change Summary and resolves with true (Continue) or
  // false (Cancel). Nothing is written until the user confirms.
  function confirmLifeEventTypeChange(fromConfig, toConfig, summary) {
    const fields = lifeEventFields();
    const dialog = fields.typeChangeDialog;
    if (!dialog) return Promise.resolve(window.confirm(`Change ${lifeEventTypeLabel(fromConfig)} to ${lifeEventTypeLabel(toConfig)}?`));
    const list = (heading, values, className, emptyText) => {
      const block = document.createElement('section');
      block.className = `life-event-type-change-block ${className}`;
      const title = document.createElement('h3');
      title.textContent = heading;
      const ul = document.createElement('ul');
      if (values.length) for (const value of values) { const li = document.createElement('li'); li.textContent = value; ul.append(li); }
      else { const li = document.createElement('li'); li.className = 'is-empty'; li.textContent = emptyText; ul.append(li); }
      block.append(title, ul);
      return block;
    };
    const heading = document.createElement('p');
    heading.className = 'life-event-type-change-heading';
    heading.textContent = `Event Type Change Summary: ${lifeEventTypeLabel(fromConfig)} → ${lifeEventTypeLabel(toConfig)}`;
    const warning = summary.removed.length
      ? `The following data will be lost: ${summary.removed.join(', ')}.`
      : 'No data will be lost by this change.';
    const warn = document.createElement('p');
    warn.className = 'life-event-type-change-warning';
    warn.textContent = warning;
    fields.typeChangeSummary.replaceChildren(
      heading,
      list('Data Preserved', summary.preserved, 'is-preserved', 'Nothing'),
      list('Data Removed', summary.removed, 'is-removed', 'Nothing — every field is supported by the new type.'),
      list('New Fields', summary.added, 'is-added', 'The new type adds no extra fields.'),
      warn
    );
    return new Promise((resolve) => {
      // One resolver only: the dialog's own close event, with the answer carried in
      // returnValue. Continue sets 'continue' before closing; Cancel and Escape
      // leave it empty. Two competing resolvers previously raced and could resolve
      // false after the user had already confirmed, silently discarding the change.
      const onClose = () => resolve(dialog.returnValue === 'continue');
      dialog.addEventListener('close', onClose, { once: true });
      dialog.returnValue = '';
      showModalFocused(dialog);
      fields.typeChangeConfirm.focus();
    });
  }

  // Rebuilds one event block in GEDCOM lines under a different tag/type, carrying
  // the shared data (date, place, sources, media) and the description. Subfields
  // the target type cannot hold are dropped only after the user confirmed.
  function convertLifeEventBlock(lines, start, fromConfig, toConfig) {
    const clean = (text) => String(text || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    const end = lifeEventBlockEnd(lines, start);
    const block = lines.slice(start, end);
    const first = parseGedcomField(block[0]) || { value: '' };
    const kept = { DATE: null, PLAC: null, TITL: null, NOTE: [], TYPE: null, citations: [], media: [] };
    for (let index = 1; index < block.length; index += 1) {
      const field = parseGedcomField(block[index]);
      if (!field) continue;
      if (field.level === 2) {
        if (['DATE', 'PLAC', 'TITL', 'TYPE'].includes(field.tag)) {
          if (kept[field.tag] === null) kept[field.tag] = field.value;
          continue;
        }
        if (field.tag === 'NOTE') { kept.NOTE.push(field.value); continue; }
        if (field.tag === 'SOUR' || field.tag === 'OBJE') {
          let stop = index + 1;
          while (stop < block.length && (parseGedcomField(block[stop])?.level ?? 3) > 2) stop += 1;
          const chunk = block.slice(index, stop);
          (field.tag === 'SOUR' ? kept.citations : kept.media).push(chunk);
          index = stop - 1;
        }
      }
    }
    const keepExtras = new Set(lifeEventExtraFieldsFor(toConfig));
    const dropExtras = new Set(lifeEventExtraFieldsFor(fromConfig));
    for (const tag of [...keepExtras]) if (dropExtras.has(tag)) keepExtras.delete(tag);
    const preservedExtras = [];
    for (let index = 1; index < block.length; index += 1) {
      const field = parseGedcomField(block[index]);
      if (field?.level !== 2) continue;
      if (!keepExtras.has(field.tag)) continue;
      preservedExtras.push(block[index]);
    }
    // The description: a value event keeps it on the event line, a note event in
    // NOTE, a long-text event in a long NOTE. The text follows the new type, and
    // the old prose is never dropped: any text the target's own place cannot hold
    // is written as a NOTE instead.
    const lineDesc = clean(first.value);
    const noteDesc = kept.NOTE.join(' ').trim();
    const originalDesc = (fromConfig.mode === 'value' ? lineDesc : noteDesc) || lineDesc;
    const out = [];
    out.push(`1 ${toConfig.tag}${toConfig.mode === 'value' && originalDesc ? ` ${originalDesc}` : ''}`);
    // A typed EVEN keeps its TYPE: the target's fixed name (Military Service,
    // Biography, Award…), or the old custom name when the target is "Other".
    const typeLine = toConfig.custom ? clean(kept.TYPE) : (toConfig.tag === 'EVEN' ? toConfig.type : '');
    if (typeLine) out.push(`2 TYPE ${typeLine}`);
    if ((toConfig.mode === 'longtext' || toConfig.titled) && kept.TITL) out.push(`2 TITL ${kept.TITL}`);
    if (kept.DATE) out.push(`2 DATE ${kept.DATE}`);
    if (kept.PLAC) out.push(`2 PLAC ${kept.PLAC}`);
    if (toConfig.mode === 'note' && originalDesc) out.push(`2 NOTE ${originalDesc}`);
    // Anything the target cannot hold in place — a value event's notes, a note
    // event's carried-over value — becomes a plain NOTE for the same event.
    if (toConfig.mode === 'value' && noteDesc) out.push(`2 NOTE ${noteDesc}`);
    if (toConfig.mode === 'note' && lineDesc && lineDesc !== originalDesc) out.push(`2 NOTE ${lineDesc}`);
    if (toConfig.mode === 'longtext' && originalDesc) out.push(...longTextNoteLines(originalDesc));
    // Only extra subfields the target type supports survive.
    for (const line of preservedExtras) {
      const field = parseGedcomField(line);
      if (!field) continue;
      if (['TITL', 'TYPE'].includes(field.tag)) continue;
      out.push(line);
    }
    out.push(...kept.citations.flat(), ...kept.media.flat());
    return out;
  }

  function normalizeLifeEventName(value) {
    return String(value || '').trim().replace(/\s+/g, ' ').replace(/[\u2010-\u2015]/g, '-').toLocaleLowerCase();
  }

  function planOtherLifeEventMigrations(records, configs = lifeEventTypes, options = {}) {
    const normalize = normalizeLifeEventName;
    const targets = new Map();
    for (const config of configs.filter((entry) => !entry.custom)) {
      for (const name of [config.label, config.type, config.key, ...(config.aliases || [])].filter(Boolean)) {
        const key = normalize(name);
        if (!targets.has(key)) targets.set(key, new Set());
        targets.get(key).add(config);
      }
    }
    const plan = { changes: [], matched: 0, unmatched: 0, ambiguous: 0, familyReview: 0 };
    for (const record of records) {
      if (record.tag !== 'INDI' && !(options.reclassify && record.tag === 'FAM')) continue;
      const lines = [...record.lines];
      const conversions = [];
      for (let start = 1; start < lines.length; start += 1) {
        const first = parseGedcomField(lines[start]);
        if (first?.level !== 1 || first.tag !== 'EVEN') continue;
        const end = lifeEventBlockEnd(lines, start);
        const typeIndexes = [];
        for (let index = start + 1; index < end; index += 1) {
          const field = parseGedcomField(lines[index]);
          if (field?.level === 2 && field.tag === 'TYPE') typeIndexes.push(index);
        }
        if (typeIndexes.length !== 1) {
          if (typeIndexes.length > 1) plan.ambiguous += 1;
          else plan.unmatched += 1;
          start = end - 1;
          continue;
        }
        const typeIndex = typeIndexes[0];
        const name = parseGedcomField(lines[typeIndex]).value;
        const current = lifeEventConfigFor({ type: 'EVEN', detail: name });
        const webAddress = options.reclassify && ['webaddress', 'web address'].includes(normalize(name)) && name !== 'Web Address';
        if (current?.key !== 'OTHER' && !(options.reclassify && current?.tag !== 'EVEN')) {
          start = end - 1;
          continue;
        }
        const matches = webAddress ? [lifeEventTypes.find((entry) => entry.custom)] : [...(targets.get(normalize(name)) || [])];
        const typeContinued = (parseGedcomField(lines[typeIndex + 1] || '')?.level ?? 0) > 2;
        if (matches.length !== 1 || typeContinued) {
          if (matches.length > 1 || typeContinued) plan.ambiguous += 1;
          else plan.unmatched += 1;
          start = end - 1;
          continue;
        }
        const config = matches[0];
        const individualMarriageTypo = options.reclassify && config.key === 'MARR' && normalize(name) === 'marrage' && record.tag === 'INDI';
        const familyMarriage = options.reclassify && record.tag === 'FAM' && config.family
          && !lines.some((line) => { const field = parseGedcomField(line); return field?.level === 1 && field.tag === config.tag; });
        if ((config.family && !individualMarriageTypo && !familyMarriage) || (record.tag === 'FAM' && !familyMarriage)) {
          plan.familyReview += 1;
          start = end - 1;
          continue;
        }
        const originalBlock = lines.slice(start, end);
        const block = [...originalBlock];
        const carryValue = first.value && config.mode !== 'value';
        if (carryValue && block.slice(1).some((line) => {
          const field = parseGedcomField(line);
          return field?.level === 2 && ['CONC', 'CONT'].includes(field.tag);
        })) {
          plan.ambiguous += 1;
          start = end - 1;
          continue;
        }
        if (config.tag === 'EVEN') block[typeIndex - start] = `2 TYPE ${webAddress ? 'Web Address' : config.type}`;
        else block.splice(typeIndex - start, 1);
        block[0] = `1 ${config.tag}${!carryValue && first.value ? ` ${first.value}` : ''}`;
        if (carryValue) block.push(`2 NOTE ${first.value}`);
        if (options.reclassify && !webAddress && normalize(name) !== normalize(config.type || config.label)) {
          if (config.titled && !block.some((line) => { const field = parseGedcomField(line); return field?.level === 2 && field.tag === 'TITL'; })) {
            block.push(`2 TITL ${name}`);
          } else block.push(`2 NOTE Original event name: ${name}`);
        }
        if (options.reclassify && config.key === 'TRAVEL' && normalize(name) === 'origin'
            && !block.some((line) => parseGedcomField(line)?.tag === '_DEPARTURE')) {
          const placeIndex = block.findIndex((line) => { const field = parseGedcomField(line); return field?.level === 2 && field.tag === 'PLAC'; });
          if (placeIndex >= 0) block[placeIndex] = block[placeIndex].replace(/^2\s+PLAC\b/, '2 _DEPARTURE');
        }
        lines.splice(start, end - start, ...block);
        conversions.push({ from: name, to: webAddress ? 'Other: Web Address' : config.label, key: config.key, start, before: originalBlock, after: [...block] });
        plan.matched += 1;
        start += block.length - 1;
      }
      if (conversions.length) plan.changes.push({
        record, original: [...record.lines], lines, conversions
      });
    }
    return plan;
  }

  function applyOtherLifeEventMigrations(plan, records) {
    const current = new Set(records);
    for (const change of plan.changes) {
      if (!current.has(change.record) || change.record.lines.length !== change.original.length
          || change.record.lines.some((line, index) => line !== change.original[index])) {
        throw new Error('The GEDCOM changed after the scan. Close this review and scan again.');
      }
    }
    for (const change of plan.changes) change.record.lines = [...change.lines];
    return plan.matched;
  }

  function planLifeEventReclassification(records) {
    return planOtherLifeEventMigrations(records, lifeEventTypes, { reclassify: true });
  }

  function lifeEventRecordPeople(record) {
    if (record.tag === 'INDI') return [record.xref];
    return [...new Set(record.lines.map(parseGedcomField)
      .filter((field) => field?.level === 1 && ['HUSB', 'WIFE'].includes(field.tag))
      .map((field) => gedcomPointer(field.value)).filter(Boolean))];
  }

  function analyzeLifeEventTypes(records, configs = lifeEventTypes) {
    const nativeTags = new Set(Object.keys(eventNames));
    const types = new Map();
    const unknown = new Map();
    const people = new Set();
    const result = { totalEvents: 0, individualEvents: 0, familyEvents: 0, otherEvents: 0 };
    const resolve = (tag, detail) => tag === 'EVEN'
      ? configs.find((config) => config.type && normalizeLifeEventName(config.type) === normalizeLifeEventName(detail)) || configs.find((config) => config.custom)
      : configs.find((config) => config.tag === tag && tag !== 'EVEN') || { key: tag, label: eventNames[tag] || tag };
    const suggestions = new Map();
    for (const config of configs.filter((entry) => !entry.custom)) {
      for (const label of [config.label, config.key, config.type, ...(config.aliases || [])].filter(Boolean)) {
        const key = normalizeLifeEventName(label);
        if (!suggestions.has(key)) suggestions.set(key, new Set());
        suggestions.get(key).add(config.label);
      }
    }
    for (const record of records) {
      if (!['INDI', 'FAM'].includes(record.tag)) continue;
      const owners = lifeEventRecordPeople(record);
      for (let start = 1; start < record.lines.length; start += 1) {
        const first = parseGedcomField(record.lines[start]);
        if (first?.level !== 1 || !nativeTags.has(first.tag)) continue;
        const end = lifeEventBlockEnd(record.lines, start);
        const fields = record.lines.slice(start + 1, end).map(parseGedcomField).filter((field) => field?.level === 2 && field.tag === 'TYPE');
        const detail = fields.length === 1 ? fields[0].value : '';
        const config = resolve(first.tag, detail);
        result.totalEvents += 1;
        result[record.tag === 'INDI' ? 'individualEvents' : 'familyEvents'] += 1;
        types.set(config.label, (types.get(config.label) || 0) + 1);
        if (config.custom) {
          result.otherEvents += 1;
          owners.forEach((id) => people.add(id));
          const name = fields.length > 1 ? '(multiple TYPE fields)' : detail || '(no TYPE given)';
          if (!unknown.has(name)) unknown.set(name, { name, count: 0, people: new Set() });
          const group = unknown.get(name);
          group.count += 1;
          owners.forEach((id) => group.people.add(id));
        }
        start = end - 1;
      }
    }
    return { ...result, otherPeople: people.size,
      eventsByType: [...types].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
      unknown: [...unknown.values()].map((group) => {
        const matches = [...(suggestions.get(normalizeLifeEventName(group.name)) || [])];
        return { name: group.name, count: group.count, people: group.people.size,
          suggested: ['webaddress', 'web address'].includes(normalizeLifeEventName(group.name)) ? 'Other: Web Address'
            : matches.length === 1 ? matches[0] : 'Keep as Other / manual review' };
      }).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)) };
  }

  function applyLifeEventConfig(config) {
    const fields = lifeEventFields();
    const longText = config.mode === 'longtext';
    fields.descLabel.textContent = config.descLabel;
    // A long-text event (Biography) uses a multi-line area and an optional title,
    // and keeps place/date available for the dates a life story spans.
    fields.descField.hidden = Boolean(config.family) || longText;
    if (fields.longTextField) fields.longTextField.hidden = !(longText || config.notes);
    if (fields.longTextLabel) fields.longTextLabel.textContent = config.notes ? 'Notes' : 'Biography';
    if (fields.titleField) fields.titleField.hidden = !(longText || config.titled);
    if (fields.titleLabel) fields.titleLabel.textContent = config.titled ? 'Event name (optional)' : 'Title';
    fields.customField.hidden = !config.custom;
    fields.spouseField.hidden = !config.family && !(state.pendingLifeEvent?.individualMarriage && config.tag === 'MARR');
    fields.marriageTypeField.hidden = config.tag !== 'MARR';
    fields.religionField.hidden = config.key !== 'RELI';
    fields.departureField.hidden = config.key !== 'TRAVEL';
    fields.dateField.classList.toggle('life-event-wide', config.key === 'TRAVEL');
    fields.placeLabel.textContent = config.key === 'TRAVEL' ? 'Place of arrival' : 'Place';
    syncNewSpouseFields();
  }

  // Spouse list for a new family event. People the person is already married to
  // (an existing spouse family) are listed first so their marriage can be dated
  // on the family that already links them, instead of creating a second family.
  function populateSpouseOptions(person, allowNew = true) {
    const fields = lifeEventFields();
    fields.spouse.replaceChildren();
    const unknown = document.createElement('option');
    unknown.value = '';
    unknown.textContent = 'Unknown / not recorded';
    fields.spouse.append(unknown);
    const create = document.createElement('option');
    create.value = '__new__';
    create.textContent = '＋ New person…';
    if (allowNew) fields.spouse.append(create);
    const existingSpouses = existingSpousesOf(person.id);
    const existingIds = new Set(existingSpouses.map((entry) => entry.id));
    if (existingSpouses.length) {
      const group = document.createElement('optgroup');
      group.label = 'Existing spouse';
      for (const spouse of existingSpouses) {
        const option = document.createElement('option');
        option.value = spouse.id;
        const birth = yearFrom(spouse.person.events.find((entry) => entry.type === 'BIRT')?.date);
        const married = yearFrom(spouse.marriage?.date);
        option.textContent = `${spouse.person.name}${birth ? ` (b. ${birth})` : ''}${married ? ` · married ${married}` : ''}`;
        group.append(option);
      }
      fields.spouse.append(group);
    }
    const others = [...state.people.values()]
      .filter((entry) => entry.id !== person.id && !existingIds.has(entry.id))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (others.length) {
      const group = document.createElement('optgroup');
      group.label = existingSpouses.length ? 'Another person' : 'People in this tree';
      for (const other of others) {
        const option = document.createElement('option');
        option.value = other.id;
        const birth = yearFrom(other.events.find((entry) => entry.type === 'BIRT')?.date);
        option.textContent = `${other.name}${birth ? ` (b. ${birth})` : ''}`;
        group.append(option);
      }
      fields.spouse.append(group);
    }
    fields.spouse.disabled = false;
    fields.spouse.value = '';
  }

  // Spouses already linked to a person through a family record, with that
  // family so its existing marriage date can be shown next to the name.
  function existingSpousesOf(personId) {
    const result = [];
    const seen = new Set();
    for (const family of state.families.values()) {
      const spouseId = family.husbandId === personId ? family.wifeId : family.wifeId === personId ? family.husbandId : '';
      if (!spouseId || spouseId === personId || seen.has(spouseId)) continue;
      const spouse = state.people.get(spouseId);
      if (!spouse) continue;
      seen.add(spouseId);
      result.push({ id: spouseId, person: spouse, familyId: family.id, marriage: family.marriage });
    }
    return result.sort((a, b) => a.person.name.localeCompare(b.person.name));
  }

  function openLifeEventEditor(person, event) {
    const fields = lifeEventFields();
    const editing = Boolean(event);
    const clearLongText = () => {
      if (fields.longText) fields.longText.value = '';
      if (fields.titleText) fields.titleText.value = '';
    };
    state.pendingLifeEvent = {
      personId: person.id, ordinal: editing ? event.ordinal : null, familyId: event?.familyId || null, original: null,
      existingMedia: editing ? [...(event.mediaPaths || [])] : [], newMedia: [], linkedMedia: [], typeChangeConfirmed: false,
      notable: Boolean(editing && event.notable),
      individualMarriage: Boolean(editing && !event.familyId && event.type === 'MARR'),
      // The type the event had when the editor opened. It must be kept separately
      // from `config`, which the selector overwrites on every change: the type
      // change is detected by comparing the selection with this original.
      originalConfig: editing ? lifeEventConfigFor(event) : null
    };
    fields.error.hidden = true;
    // Notable Event marker: stored as 2 _NOTABLE Y inside the event block.
    syncLifeEventNotable(Boolean(editing && event.notable));
    fields.title.textContent = editing ? 'Edit life event' : 'Add life event';
    fields.remove.hidden = !editing;
    fields.remove.disabled = false;
    fields.remove.textContent = 'Delete life event';
    delete fields.remove.dataset.confirm;
    fields.deleteHint.hidden = true;
    fields.religion.replaceChildren(new Option('Select religion (optional)', ''),
      ...religionOptions.map(([label]) => new Option(label, label)));
    if (event?.religion && !religionOptions.some(([label]) => label === event.religion)) {
      fields.religion.add(new Option(`${event.religion} (recorded value)`, event.religion));
    }
    fields.religion.value = event?.religion || '';
    fields.departure.value = event?.departure || '';
    fields.type.replaceChildren();
    clearLongText();
    fields.marriageType.value = '';
    fields.newGiven.value = '';
    fields.newSurname.value = '';
    if (editing) {
      const config = lifeEventConfigFor(event);
      state.pendingLifeEvent.config = config;
      state.pendingLifeEvent.originalConfig = config;
      // The type stays editable, so a wrongly chosen type can be corrected. A
      // family event (Marriage, Divorce) is tied to its family record and is not
      // offered as a conversion target; it shows its own type only.
      const typeChoices = config.family ? [config] : [...lifeEventTypes].sort((a, b) => a.label.localeCompare(b.label));
      for (const choice of typeChoices) {
        const option = document.createElement('option');
        option.value = choice.key;
        option.textContent = choice.label;
        fields.type.append(option);
      }
      fields.type.value = config.key;
      fields.type.disabled = Boolean(config.family);
      if (fields.typeHint) {
        fields.typeHint.hidden = Boolean(config.family);
        fields.typeHint.textContent = config.family
          ? ''
          : 'Changing the event type keeps the date, place, description and attachments. You will be shown any data that would be lost before it is saved.';
      }
      syncLifeEventTypeChangeNote();
      const longText = config.mode === 'longtext';
      const original = {
        date: event.date, place: event.place, departure: event.departure || '',
        desc: config.mode === 'value' ? event.value : event.notes.join(' '),
        // A long-text event keeps its story separately from the one-line note.
        longText: longText || config.notes ? event.notes.join('\n') : '',
        title: longText || config.titled ? event.title || '' : '',
        custom: config.custom ? event.detail : '',
        marriageType: config.tag === 'MARR' ? event.detail : '',
        religion: event.religion || '',
        notable: Boolean(event.notable)
      };
      state.pendingLifeEvent.original = original;
      fields.date.value = original.date;
      fields.place.value = original.place;
      fields.desc.value = longText ? '' : original.desc;
      if (longText || config.notes || config.titled) {
        if (fields.longText) fields.longText.value = original.longText;
        if (fields.titleText) fields.titleText.value = original.title;
      }
      fields.custom.value = original.custom;
      fields.marriageType.value = original.marriageType;
      if (config.family) {
        populateSpouseOptions(person, false);
        if (event.spouseId && !state.people.has(event.spouseId)) {
          fields.spouse.add(new Option('Recorded spouse unavailable', event.spouseId));
        }
        fields.spouse.value = event.spouseId || '';
        state.pendingLifeEvent.originalSpouseId = event.spouseId || '';
        fields.spouse.disabled = config.tag !== 'MARR';
      } else if (state.pendingLifeEvent.individualMarriage) {
        populateSpouseOptions(person, false);
        state.pendingLifeEvent.originalSpouseId = '';
      }
      applyLifeEventConfig(config);
    } else {
      for (const config of [...lifeEventTypes].sort((a, b) => a.label.localeCompare(b.label))) {
        const option = document.createElement('option');
        option.value = config.key;
        option.textContent = config.label;
        fields.type.append(option);
      }
      fields.type.disabled = false;
      if (fields.typeHint) fields.typeHint.hidden = true;
      syncLifeEventTypeChangeNote();
      clearLongText();
      fields.date.value = '';
      fields.place.value = '';
      fields.desc.value = '';
      fields.custom.value = '';
      populateSpouseOptions(person);
      const firstOption = [...lifeEventTypes].sort((a, b) => a.label.localeCompare(b.label))[0];
      state.pendingLifeEvent.config = firstOption;
      applyLifeEventConfig(firstOption);
    }
    fields.picker.value = datePickerValue(fields.date.value);
    fields.mediaInput.value = '';
    initLifeEventSources();
    renderLifeEventMedia();
    fields.dialog.showModal();
  }

  async function saveMarriage(deleteEvent, config, mediaNames = [], citations = { lines: [], newSources: [], changed: false }) {
    const pending = state.pendingLifeEvent;
    const fields = lifeEventFields();
    const tag = config.tag;
    const noun = config.label.toLocaleLowerCase();
    const familyKey = tag === 'DIV' ? 'divorce' : 'marriage';
    const showError = (message) => { fields.error.textContent = message; fields.error.hidden = false; return false; };
    const clean = (text) => text.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    const date = clean(fields.date.value);
    const place = clean(fields.place.value);
    const marriageType = tag === 'MARR' ? clean(fields.marriageType.value) : '';
    const findRecord = (recordTag, xref) => state.gedcomRecords.find((record) => record.tag === recordTag && record.xref === xref);
    const marriageLines = () => {
      const lines = [date || place || marriageType ? `1 ${tag}` : `1 ${tag} Y`];
      if (date) lines.push(`2 DATE ${date}`);
      if (place) lines.push(`2 PLAC ${place}`);
      if (marriageType) lines.push(`2 TYPE ${marriageType}`);
      return [...lines, ...citations.lines, ...eventMediaLines(mediaNames)];
    };

    if (pending.familyId || pending.individualMarriage) {
      const familyRecord = pending.familyId ? findRecord('FAM', pending.familyId) : findRecord('INDI', pending.personId);
      const lines = familyRecord ? [...familyRecord.lines] : [];
      const start = pending.familyId ? gedcomLineIndexOf(lines, tag) : findLifeEventStart(lines, pending.ordinal);
      if (start < 0) return showError(`This ${noun} could not be found in the GEDCOM.`);
      const spouseId = fields.spouse.value;
      const moving = !deleteEvent && tag === 'MARR' && spouseId !== pending.originalSpouseId;
      let destination = null;
      let selectedRecord = null;
      let spouseRecord = null;
      let familyId = '';
      let selectedRole = '';
      if (moving) {
        const selected = state.people.get(pending.personId);
        selectedRecord = findRecord('INDI', pending.personId);
        if (!selected || !selectedRecord) return showError('This person record could not be found in the current GEDCOM.');
        if (spouseId) {
          const spouse = state.people.get(spouseId);
          spouseRecord = findRecord('INDI', spouseId);
          if (!spouse || !spouseRecord || spouseId === selected.id) return showError('The selected spouse record could not be found.');
          const family = [...state.families.values()].find((item) =>
            (item.husbandId === selected.id && item.wifeId === spouseId) ||
            (item.wifeId === selected.id && item.husbandId === spouseId));
          if (family?.marriage) return showError('A marriage with this person is already recorded. Click it in the Life events list to edit it.');
          if (family) {
            destination = findRecord('FAM', family.id);
            if (!destination) return showError('The existing family record could not be found.');
            familyId = family.id;
          }
        }
        if (!destination) {
          familyId = nextGedcomXref('F', 'FAM');
          const spouseSex = spouseId ? state.people.get(spouseId).sex : '';
          selectedRole = selected.sex === 'F' ? 'WIFE' : selected.sex === 'M' ? 'HUSB' : spouseSex === 'M' ? 'WIFE' : 'HUSB';
        }
      }
      if (deleteEvent) {
        lines.splice(start, lifeEventBlockEnd(lines, start) - start);
      } else {
        const original = pending.original;
        if (date !== original.date) setLifeEventSubfield(lines, start, 'DATE', date);
        if (place !== original.place) setLifeEventSubfield(lines, start, 'PLAC', place);
        if (citations.changed) replaceEventCitations(lines, start, citations.lines);
        if (marriageType !== original.marriageType) setLifeEventSubfield(lines, start, 'TYPE', marriageType);
        if (pending.individualMarriage) {
          const description = clean(fields.desc.value);
          if (description !== original.desc) setLifeEventNote(lines, start, description);
          const notable = lifeEventNotableOn();
          if (notable !== Boolean(original.notable)) setLifeEventSubfield(lines, start, '_NOTABLE', notable ? 'Y' : '');
        }
        lines.splice(lifeEventBlockEnd(lines, start), 0, ...eventMediaLines(mediaNames));
      }
      if (moving) {
        const block = lines.splice(start, lifeEventBlockEnd(lines, start) - start);
        if (destination) {
          destination.lines = [...destination.lines, ...block];
        } else {
          addRecordBeforeTrailer({ xref: familyId, tag: 'FAM',
            lines: [`0 @${familyId}@ FAM`, `1 ${selectedRole} @${pending.personId}@`,
              ...(spouseId ? [`1 ${selectedRole === 'HUSB' ? 'WIFE' : 'HUSB'} @${spouseId}@`] : []), ...block] });
        }
        familyRecord.lines = lines;
        for (const record of [selectedRecord, spouseRecord].filter(Boolean)) {
          const linked = record.lines.some((line) => {
            const entry = parseGedcomField(line);
            return entry?.level === 1 && entry.tag === 'FAMS' && splitXref(entry.value) === familyId;
          });
          if (!linked) record.lines = [...record.lines, `1 FAMS @${familyId}@`];
        }
      }
      if (!moving) familyRecord.lines = lines;
    } else {
      const selected = state.people.get(pending.personId);
      const selectedRecord = findRecord('INDI', pending.personId);
      if (!selected || !selectedRecord) return showError('This person record could not be found in the current GEDCOM.');
      let spouseId = fields.spouse.value;
      const newGiven = clean(fields.newGiven.value).replaceAll('/', ' ').trim();
      const newSurname = clean(fields.newSurname.value).replaceAll('/', ' ').trim();
      const creatingSpouse = spouseId === '__new__';
      if (creatingSpouse && !newGiven) return showError('Enter the new spouse\'s given name.');
      if (!spouseId && tag !== 'MARR') return showError('Choose a spouse from the list, or enter a new spouse.');
      if (creatingSpouse) spouseId = '';
      if (spouseId && !state.people.has(spouseId)) return showError('The selected spouse could not be found.');
      const spouseSex = spouseId ? state.people.get(spouseId)?.sex : '';
      const selectedRole = selected.sex === 'F' ? 'WIFE' : selected.sex === 'M' ? 'HUSB' : spouseSex === 'M' ? 'WIFE' : 'HUSB';

      if (spouseId) {
        const existingFamily = [...state.families.values()].find((family) =>
          (family.husbandId === selected.id && family.wifeId === spouseId) ||
          (family.wifeId === selected.id && family.husbandId === spouseId));
        if (existingFamily) {
          if (existingFamily[familyKey]) return showError(`A ${noun} with this person is already recorded. Click it in the Life events list to edit it.`);
          const familyRecord = findRecord('FAM', existingFamily.id);
          if (!familyRecord) return showError('The existing family record could not be found.');
          familyRecord.lines = [...familyRecord.lines, ...marriageLines()];
          // Keep both spouses pointing at the family they now share a marriage in.
          for (const spouseXref of [selected.id, spouseId]) {
            const spouseRecord = findRecord('INDI', spouseXref);
            if (!spouseRecord) continue;
            const linked = spouseRecord.lines.some((line) => {
              const entry = parseGedcomField(line);
              return entry?.level === 1 && entry.tag === 'FAMS' && splitXref(entry.value) === existingFamily.id;
            });
            if (!linked) spouseRecord.lines = [...spouseRecord.lines, `1 FAMS @${existingFamily.id}@`];
          }
          commitNewSources(citations.newSources);
          refreshAfterGedcomMutation(pending.personId);
          fields.dialog.close();
          showToast(`${config.label} recorded on the family that already links ${selected.name} and ${personName(spouseId)}.${mediaLinkedText(mediaNames)}${sourcesChangedText(citations)}`);
          return true;
        }
      } else if (creatingSpouse) {
        spouseId = nextGedcomXref('I', 'INDI');
        addRecordBeforeTrailer({
          xref: spouseId, tag: 'INDI',
          lines: [`0 @${spouseId}@ INDI`, `1 NAME ${newGiven}${newSurname ? ` /${newSurname}/` : ''}`, `2 GIVN ${newGiven}`, ...(newSurname ? [`2 SURN ${newSurname}`] : [])]
        });
        // New people get their media subfolder immediately as well.
        await ensurePersonMediaFolders();
      }
      const spouseRecord = spouseId ? findRecord('INDI', spouseId) : null;
      if (spouseId && !spouseRecord) return showError('The spouse record could not be found.');
      const familyId = nextGedcomXref('F', 'FAM');
      addRecordBeforeTrailer({
        xref: familyId, tag: 'FAM',
        lines: [`0 @${familyId}@ FAM`, `1 ${selectedRole} @${pending.personId}@`,
          ...(spouseId ? [`1 ${selectedRole === 'HUSB' ? 'WIFE' : 'HUSB'} @${spouseId}@`] : []), ...marriageLines()]
      });
      selectedRecord.lines = [...selectedRecord.lines, `1 FAMS @${familyId}@`];
      if (spouseRecord) spouseRecord.lines = [...spouseRecord.lines, `1 FAMS @${familyId}@`];
    }
    commitNewSources(citations.newSources);
    refreshAfterGedcomMutation(pending.personId);
    fields.dialog.close();
    showToast(`${deleteEvent ? `${config.label} removed from the family record.` : pending.familyId ? `${config.label} updated.` : `${config.label} added.`}${mediaLinkedText(mediaNames)}${sourcesChangedText(citations)}`);
    return true;
  }

  function lifeEventBlockEnd(lines, start) {
    let end = start + 1;
    while (end < lines.length) {
      const field = parseGedcomField(lines[end]);
      if (field && field.level <= 1) break;
      end += 1;
    }
    return end;
  }

  function findLifeEventStart(lines, ordinal) {
    let count = 0;
    for (let index = 1; index < lines.length; index += 1) {
      const field = parseGedcomField(lines[index]);
      if (field?.level !== 1 || !eventTags.has(field.tag)) continue;
      if (count === ordinal) return index;
      count += 1;
    }
    return -1;
  }

  function setLifeEventSubfield(lines, start, fieldTag, value) {
    const end = lifeEventBlockEnd(lines, start);
    let found = -1;
    for (let index = start + 1; index < end; index += 1) {
      const field = parseGedcomField(lines[index]);
      if (field?.level === 2 && field.tag === fieldTag) { found = index; break; }
    }
    if (found >= 0) {
      if (value) lines[found] = `2 ${fieldTag} ${value}`;
      else lines.splice(found, 1);
    } else if (value) {
      lines.splice(start + 1, 0, `2 ${fieldTag} ${value}`);
    }
  }

  function setLifeEventNote(lines, start, value) {
    let index = start + 1;
    let insertAt = -1;
    while (index < lifeEventBlockEnd(lines, start)) {
      const field = parseGedcomField(lines[index]);
      if (field?.level === 2 && field.tag === 'NOTE' && !field.value.startsWith('@')) {
        if (insertAt < 0) insertAt = index;
        let removeTo = index + 1;
        while (removeTo < lines.length && (parseGedcomField(lines[removeTo])?.level || 0) >= 3) removeTo += 1;
        lines.splice(index, removeTo - index);
      } else {
        index += 1;
      }
    }
    if (value) lines.splice(insertAt < 0 ? lifeEventBlockEnd(lines, start) : insertAt, 0, `2 NOTE ${value}`);
  }

  // GEDCOM has no multi-line value: the first line goes on the NOTE and each
  // further line is a 3 CONT, so a long biography round-trips without losing
  // its paragraph breaks. An empty line becomes a bare CONT.
  function longTextNoteLines(text) {
    const parts = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    const lines = [`2 NOTE ${parts[0]}`];
    for (const part of parts.slice(1)) lines.push(part ? `3 CONT ${part}` : '3 CONT');
    return lines;
  }

  // Replaces the event's own NOTE (with its CONT lines) with a long-text NOTE,
  // leaving source-citation NOTEs and every other sub-record alone.
  function setLifeEventLongNote(lines, start, value) {
    let index = start + 1;
    let insertAt = -1;
    while (index < lifeEventBlockEnd(lines, start)) {
      const field = parseGedcomField(lines[index]);
      if (field?.level === 2 && field.tag === 'NOTE' && !field.value.startsWith('@')) {
        if (insertAt < 0) insertAt = index;
        let removeTo = index + 1;
        while (removeTo < lines.length && (parseGedcomField(lines[removeTo])?.level || 0) >= 3) removeTo += 1;
        lines.splice(index, removeTo - index);
      } else {
        index += 1;
      }
    }
    if (value) {
      const noteLines = longTextNoteLines(value);
      lines.splice(insertAt < 0 ? lifeEventBlockEnd(lines, start) : insertAt, 0, ...noteLines);
    }
  }

  async function saveLifeEvent(deleteEvent = false, mediaNames = []) {
    const pending = state.pendingLifeEvent;
    const fields = lifeEventFields();
    const personRecord = state.gedcomRecords.find((record) => record.tag === 'INDI' && record.xref === pending?.personId);
    const showError = (message) => { fields.error.textContent = message; fields.error.hidden = false; return false; };
    if (!personRecord) return showError('This person record could not be found in the current GEDCOM.');
    const clean = (text) => text.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    // Editing an existing event: the selector may name a different type now. The
    // event's original type comes from `originalConfig`, never from `config`,
    // which the selector has already replaced.
    const originalConfig = pending.ordinal === null ? null : (pending.originalConfig || lifeEventConfigFor({
      type: personRecord.events.find((entry) => entry.ordinal === pending.ordinal)?.type
    }));
    // Individual MARR/DIV events share type keys with family events, but not their storage.
    const selectedConfig = originalConfig?.key === fields.type.value
      ? originalConfig : lifeEventTypes.find((entry) => entry.key === fields.type.value) || null;
    const config = pending.ordinal === null
      ? selectedConfig || lifeEventTypes[0]
      : (deleteEvent ? originalConfig || pending.config : selectedConfig || pending.config);
    const typeChange = !deleteEvent && pending.ordinal !== null && selectedConfig && selectedConfig.key !== originalConfig?.key;
    if (typeChange) {
      const summary = lifeEventTypeChangeSummary(originalConfig, config);
      // Family events live on a FAM record; a marriage converted to an individual
      // event (or the reverse) would move records, so it is refused instead.
      if (summary.familyChanged) {
        fields.type.value = originalConfig?.key || '';
        return showError('A marriage or divorce is stored on the family record and cannot be converted to an individual event. Delete it and add the new event instead.');
      }
      if (!deleteEvent && !pending.typeChangeConfirmed) {
        const proceed = await confirmLifeEventTypeChange(originalConfig, config, summary);
        // Escape / Cancel / backdrop all mean "leave the type alone and save nothing".
        if (proceed !== true) {
          // Cancel: the selector goes back to the stored type and nothing is written.
          fields.type.value = originalConfig?.key || '';
          state.pendingLifeEvent.config = originalConfig;
          syncLifeEventTypeChangeNote();
          return false;
        }
        pending.typeChangeConfirmed = true;
        state.pendingLifeEvent.config = config;
        // The preview dialog is modal; the editor is not closed, so nothing else changes.
      }
    }
    if (deleteEvent) mediaNames = [];
    const citations = deleteEvent ? { lines: [], newSources: [], changed: false } : collectLifeEventCitations();
    if (citations.error) return showError(citations.error);
    if (config.family && !typeChange) return await saveMarriage(deleteEvent, config, mediaNames, citations);
    if (!deleteEvent && !typeChange && pending.individualMarriage && config.tag === 'MARR' && fields.spouse.value) {
      return await saveMarriage(false, config, mediaNames, citations);
    }
    const date = clean(fields.date.value);
    const place = clean(fields.place.value);
    const longText = config.mode === 'longtext';
    // A biography keeps its line breaks; everything else is folded to one line.
    const longValue = longText || config.notes ? String(fields.longText?.value || '').replace(/\r\n?/g, '\n').trim() : '';
    const titleValue = longText || config.titled ? clean(fields.titleText?.value || '') : '';
    const description = longText ? '' : clean(fields.desc.value);
    const customType = clean(fields.custom.value);
    const religion = config.key === 'RELI' ? clean(fields.religion.value) : '';
    const departure = config.key === 'TRAVEL' ? clean(fields.departure.value) : '';
    const notable = Boolean(fields.notable?.getAttribute?.('aria-pressed') === 'true');
    const lines = [...personRecord.lines];

    if (deleteEvent) {
      const start = findLifeEventStart(lines, pending.ordinal);
      if (start < 0) return showError('This event could not be found in the GEDCOM.');
      lines.splice(start, lifeEventBlockEnd(lines, start) - start);
    } else if (pending.ordinal === null) {
      if (config.custom && !customType) return showError('Enter a name for this event, such as Census or Probate.');
      if (!date && !place && !description && !longValue && !titleValue && !religion && !departure) {
        return showError(config.key === 'RELI' ? 'Select a religion or enter a date, place or description for this event.'
          : config.key === 'TRAVEL' ? 'Enter a date, departure, arrival or details for this event.'
          : 'Enter a date, place or description for this event.');
      }
      const eventLines = [`1 ${config.tag}${config.mode === 'value' && description ? ` ${description}` : ''}`];
      // Only typed EVEN records (Military, Religious, Biography, Award, Other) carry a TYPE.
      const typeText = config.custom ? customType : config.tag === 'EVEN' ? config.type : '';
      if (typeText) eventLines.push(`2 TYPE ${typeText}`);
      if (religion) eventLines.push(`2 RELI ${religion}`);
      if (titleValue) eventLines.push(`2 TITL ${titleValue}`);
      if (date) eventLines.push(`2 DATE ${date}`);
      if (place) eventLines.push(`2 PLAC ${place}`);
      if (departure) eventLines.push(`2 _DEPARTURE ${departure}`);
      if (notable) eventLines.push('2 _NOTABLE Y');
      if (config.mode === 'note' && description) eventLines.push(`2 NOTE ${description}`);
      if ((longText || config.notes) && longValue) eventLines.push(...longTextNoteLines(longValue));
      lines.push(...eventLines, ...citations.lines, ...eventMediaLines(mediaNames));
    } else {
      if (config.custom && !customType && config.key !== 'OTHER') return showError('Enter a name for this event, such as Census or Probate.');
      const start = findLifeEventStart(lines, pending.ordinal);
      if (start < 0) return showError('This event could not be found in the GEDCOM.');
      // The values the editor opened with. Declared before the conversion branch:
      // it compares against them, and reading them earlier used to throw a
      // ReferenceError (temporal dead zone) that silently aborted the conversion.
      const original = pending.original;
      if (typeChange) {
        // Rewrite the whole block under the new type, keeping the shared data and
        // folding in anything the user typed, then apply the edited fields on top.
        const converted = convertLifeEventBlock(lines, start, originalConfig, config);
        // Source rows and new media still need saving; the converted block already
        // carries the existing citations and media, so append only new media.
        const mediaAlreadyThere = new Set(converted.map((line) => parseGedcomField(line)).filter((field) => field?.tag === 'FILE').map((field) => field.value));
        const freshMedia = eventMediaLines(mediaNames).filter((line) => {
          const field = parseGedcomField(line);
          return !(field?.tag === 'FILE' && mediaAlreadyThere.has(field.value));
        });
        lines.splice(start, lifeEventBlockEnd(lines, start) - start, ...converted, ...freshMedia);
        const newStart = start;
        if (citations.changed) replaceEventCitations(lines, newStart, citations.lines);
        if (date !== original.date) setLifeEventSubfield(lines, newStart, 'DATE', date);
        if (place !== original.place) setLifeEventSubfield(lines, newStart, 'PLAC', place);
        if (config.key === 'RELI') setLifeEventSubfield(lines, newStart, 'RELI', religion);
        if (config.key === 'TRAVEL') setLifeEventSubfield(lines, newStart, '_DEPARTURE', departure);
        const newType = lifeEventTypes.find((entry) => entry.key === config.key) || config;
        if (newType.mode === 'note' && description !== original.desc) setLifeEventNote(lines, newStart, description);
        if (newType.mode === 'value' && description !== original.desc) {
          lines[newStart] = `1 ${parseGedcomField(lines[newStart]).tag}${description ? ` ${description}` : ''}`;
        }
        if (longText || config.titled) {
          if (titleValue !== original.title) setLifeEventSubfield(lines, newStart, 'TITL', titleValue);
        }
        if (longText || config.notes) {
          if (longValue !== original.longText) setLifeEventLongNote(lines, newStart, longValue);
        }
        personRecord.lines = lines;
        commitNewSources(citations.newSources);
        refreshAfterGedcomMutation(pending.personId);
        activityEvent(pending.personId, newType.label, { updated: true, eventKey: `${start}` });
        fields.dialog.close();
        showToast(`Life event converted to ${newType.label}.${mediaLinkedText(mediaNames)}${sourcesChangedText(citations)}`);
        return true;
      }
      if (config.custom && !customType) return showError('Enter a name for this event, such as Census or Probate.');
      // Only changed fields are written so sources, notes and other sub-records are preserved.
      if (citations.changed) replaceEventCitations(lines, start, citations.lines);
      if (config.mode === 'value' && description !== original.desc) {
        lines[start] = `1 ${parseGedcomField(lines[start]).tag}${description ? ` ${description}` : ''}`;
      }
      if (config.custom && customType !== original.custom) setLifeEventSubfield(lines, start, 'TYPE', customType);
      if (date !== original.date) setLifeEventSubfield(lines, start, 'DATE', date);
      if (place !== original.place) setLifeEventSubfield(lines, start, 'PLAC', place);
      if (config.key === 'RELI' && religion !== original.religion) setLifeEventSubfield(lines, start, 'RELI', religion);
      if (config.key === 'TRAVEL' && departure !== original.departure) setLifeEventSubfield(lines, start, '_DEPARTURE', departure);
    if (notable !== Boolean(original.notable)) setLifeEventSubfield(lines, start, '_NOTABLE', notable ? 'Y' : '');
      if (config.mode === 'note' && description !== original.desc) setLifeEventNote(lines, start, description);
      if (longText || config.titled) {
        if (titleValue !== original.title) setLifeEventSubfield(lines, start, 'TITL', titleValue);
      }
      if (longText || config.notes) {
        if (longValue !== original.longText) setLifeEventLongNote(lines, start, longValue);
      }
      lines.splice(lifeEventBlockEnd(lines, start), 0, ...eventMediaLines(mediaNames));
    }
    personRecord.lines = lines;
    commitNewSources(citations.newSources);
    refreshAfterGedcomMutation(pending.personId);
    if (!deleteEvent) activityEvent(pending.personId, config.label, {
      updated: pending.ordinal !== null,
      eventKey: `${pending.ordinal === null ? 'new' : pending.ordinal}`
    });
    // Marking an event notable is a research milestone in its own right.
    if (!deleteEvent && notable && typeof activityResearch === 'function') {
      activityResearch('notable-event-added', pending.personId, config.label);
    }
    for (const source of citations.newSources || []) {
      activitySource({ id: source.id, title: source.title });
    }
    fields.dialog.close();
    showToast(`${deleteEvent ? 'Life event deleted.' : pending.ordinal === null ? 'Life event added.' : 'Life event updated.'}${mediaLinkedText(mediaNames)}${sourcesChangedText(citations)}`);
    return true;
  }

  // ---------- Research journal editors ----------
  // Both editors are simple prompt-free dialogs built on demand, so the person
  // record stays free of form markup until the user actually adds something.
  function openJournalEntryEditor(personId, entry) {
    if (typeof journalEntries !== 'function') return;
    const dialog = document.querySelector('#journalEntryDialog');
    if (!dialog) return;
    const form = dialog.querySelector('form');
    const editing = Boolean(entry);
    dialog.querySelector('#journalEntryTitle').textContent = editing ? 'Edit journal entry' : 'Add journal entry';
    form.querySelector('#journalEntryId').value = entry?.id || journalEntryId();
    form.querySelector('#journalEntryPerson').value = personId;
    const type = form.querySelector('#journalEntryType');
    type.replaceChildren();
    for (const item of journalEntryTypes) type.append(new Option(item.label, item.id));
    type.value = entry?.type || 'note';
    form.querySelector('#journalEntryDate').value = entry ? entry.date : new Date().toISOString().slice(0, 10);
    form.querySelector('#journalEntryName').value = entry?.title || '';
    form.querySelector('#journalEntryNotes').value = entry?.notes || '';
    form.querySelector('#journalEntryTags').value = (entry?.tags || []).join(', ');
    form.querySelector('#journalEntryError').hidden = true;
    form.dataset.editing = editing ? 'true' : 'false';
    dialog.returnValue = '';
    showModalFocused(dialog);
  }

  function saveJournalEntryFromForm(event) {
    event.preventDefault();
    const form = document.querySelector('#journalEntryDialog form');
    const personId = form.querySelector('#journalEntryPerson').value;
    const title = form.querySelector('#journalEntryName').value.trim();
    const notes = form.querySelector('#journalEntryNotes').value.trim();
    const errorBox = form.querySelector('#journalEntryError');
    if (!title && !notes) {
      errorBox.textContent = 'Enter a title or some notes.';
      errorBox.hidden = false;
      return;
    }
    const saved = journalSaveEntry(personId, {
      id: form.querySelector('#journalEntryId').value,
      personId,
      date: form.querySelector('#journalEntryDate').value,
      type: form.querySelector('#journalEntryType').value,
      title,
      notes,
      tags: form.querySelector('#journalEntryTags').value.split(',').map((tag) => tag.trim()).filter(Boolean)
    });
    if (!saved) {
      errorBox.textContent = 'The entry could not be saved.';
      errorBox.hidden = false;
      return;
    }
    document.querySelector('#journalEntryDialog').close();
    refreshResearchJournalViews(personId);
    showToast(form.dataset.editing === 'true' ? 'Journal entry updated.' : 'Journal entry added.');
  }

  function openHypothesisEditor(personId, hypothesis) {
    if (typeof hypothesisSave !== 'function') return;
    const dialog = document.querySelector('#hypothesisDialog');
    if (!dialog) return;
    const form = dialog.querySelector('form');
    dialog.querySelector('#hypothesisTitle').textContent = hypothesis ? 'Edit hypothesis' : 'Add hypothesis';
    form.querySelector('#hypothesisId').value = hypothesis?.id || hypothesisId();
    form.querySelector('#hypothesisPerson').value = personId;
    form.querySelector('#hypothesisName').value = hypothesis?.title || '';
    form.querySelector('#hypothesisDescription').value = hypothesis?.description || '';
    form.querySelector('#hypothesisConfidence').value = String(hypothesis?.confidence ?? 50);
    form.querySelector('#hypothesisSupporting').value = hypothesis?.supporting || '';
    form.querySelector('#hypothesisContradicting').value = hypothesis?.contradicting || '';
    const status = form.querySelector('#hypothesisStatus');
    status.replaceChildren();
    for (const item of hypothesisStatuses) status.append(new Option(item.label, item.id));
    status.value = hypothesis?.status || 'open';
    form.querySelector('#hypothesisError').hidden = true;
    showModalFocused(dialog);
  }

  function saveHypothesisFromForm(event) {
    event.preventDefault();
    const form = document.querySelector('#hypothesisDialog form');
    const personId = form.querySelector('#hypothesisPerson').value;
    const title = form.querySelector('#hypothesisName').value.trim();
    const errorBox = form.querySelector('#hypothesisError');
    if (!title) {
      errorBox.textContent = 'Give the hypothesis a title.';
      errorBox.hidden = false;
      return;
    }
    const saved = hypothesisSave(personId, {
      id: form.querySelector('#hypothesisId').value,
      personId,
      title,
      description: form.querySelector('#hypothesisDescription').value.trim(),
      confidence: Number(form.querySelector('#hypothesisConfidence').value),
      supporting: form.querySelector('#hypothesisSupporting').value.trim(),
      contradicting: form.querySelector('#hypothesisContradicting').value.trim(),
      status: form.querySelector('#hypothesisStatus').value
    });
    if (!saved) {
      errorBox.textContent = 'The hypothesis could not be saved.';
      errorBox.hidden = false;
      return;
    }
    document.querySelector('#hypothesisDialog').close();
    refreshResearchJournalViews(personId);
    showToast('Hypothesis saved.');
  }

  function savePersonSummary() {
    const personId = state.pendingPersonSummaryId;
    const personRecord = state.gedcomRecords.find((record) => record.tag === 'INDI' && record.xref === personId);
    if (!personRecord) {
      elements.personSummaryError.textContent = 'This person record could not be found in the current GEDCOM.';
      elements.personSummaryError.hidden = false;
      return false;
    }
    const givenName = elements.personSummaryGivenName.value.replace(/[\/\r\n]+/g, ' ').trim();
    const surname = elements.personSummarySurname.value.replace(/[\/\r\n]+/g, ' ').trim();
    const birthDate = elements.personSummaryBirthDate.value.replace(/[\r\n]+/g, ' ').trim();
    const birthPlace = elements.personSummaryBirthPlace.value.replace(/[\r\n]+/g, ' ').trim();
    const deathDate = elements.personSummaryDeathDate.value.replace(/[\r\n]+/g, ' ').trim();
    const deathPlace = elements.personSummaryDeathPlace.value.replace(/[\r\n]+/g, ' ').trim();
    const sex = elements.personSummarySex.value;
    const lines = [...personRecord.lines];
    updatePrimaryName(lines, givenName, surname);
    const sexIndexes = [];
    for (let index = 1; index < lines.length; index += 1) {
      const field = parseGedcomField(lines[index]);
      if (field?.level === 1 && field.tag === 'SEX') sexIndexes.push(index);
    }
    if (sexIndexes.length) {
      if (sex) lines[sexIndexes[0]] = `1 SEX ${sex}`;
      for (const index of sexIndexes.slice(sex ? 1 : 0).reverse()) lines.splice(index, 1);
    } else if (sex) {
      lines.push(`1 SEX ${sex}`);
    }
    updateEventField(lines, 'BIRT', 'DATE', birthDate);
    updateEventField(lines, 'BIRT', 'PLAC', birthPlace);
    updateEventField(lines, 'DEAT', 'DATE', deathDate);
    updateEventField(lines, 'DEAT', 'PLAC', deathPlace);
    personRecord.lines = lines;
    refreshAfterGedcomMutation(personId);
    state.pendingPersonSummaryId = null;
    elements.personSummaryDialog.close();
    return true;
  }

  function reparseGedcomRecords() {
    const parsed = parseGedcom(serializeGedcomRecords(state.gedcomRecords));
    state.people = parsed.people;
    state.families = parsed.families;
    state.sources = parsed.sources;
    state.gedcomRecords = parsed.gedcomRecords;
    refreshDirectoryFilters(false);
    for (const [id, paths] of state.additionalMedia) {
      const person = state.people.get(id);
      if (person) for (const path of paths) if (!person.mediaPaths.includes(path)) person.mediaPaths.push(path);
    }
    for (const id of state.primaryMedia.keys()) {
      if (!mediaPathsForPerson(id).includes(state.primaryMedia.get(id))) state.primaryMedia.delete(id);
    }
    state.mediaLibraryCache = null;
    state.mediaLibraryCacheKey = '';
    elements.peopleCount.textContent = state.people.size.toLocaleString();
  }

  function refreshAfterGedcomMutation(personId, { added = false } = {}) {
    // A person that did not exist before the change is newly added; otherwise the
    // change is an update. Checked before re-parsing so "added" is accurate.
    const isNew = !state.people.has(personId);
    reparseGedcomRecords();
    state.history = [];
    state.historyIndex = -1;
    markGedcomDirty();
    if (state.people.has(personId) && typeof activityPerson === 'function') {
      activityPerson(personId, { created: added || isNew });
    }
    // The analysis for this person is now stale; drop just their cache entry so a
    // large tree is never re-analysed because one person changed.
    if (typeof analyticsInvalidate === 'function') analyticsInvalidate(personId);
    setFocus(state.people.has(personId) ? personId : state.people.keys().next().value, true);
  }

