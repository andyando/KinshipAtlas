  // ---------------------------------------------------------------------------
  // 10. Rendering (tree, roster, details, media library, reports)
  // ---------------------------------------------------------------------------

  function setLoaded(fileName, data, storageKey, gedcomText = '') {
    releaseMediaUrls();
    // Counts on the Tree Maintenance page belong to the tree that was open.
    for (const key of Object.keys(treeMaintenanceStats)) treeMaintenanceStats[key] = null;
    treeMaintenanceMediaNotes.organise = '';
    treeMaintenanceMediaNotes.duplicates = '';
    treeMaintenanceSmartState.summary = '';
    treeMaintenanceSmartState.results = [];
    state.mediaIndex = null;
    state.mediaFolderPicked = false;
    state.mediaRelativePaths = new WeakMap();
    state.mediaDirectoryHandle = null;
    state.rememberedMediaDirectoryHandle = null;
    state.mediaPersonFolders.clear();
    elements.mediaInput.value = '';
    elements.mediaButton.disabled = false;
    syncMediaButton();
    state.people = data.people;
    state.families = data.families;
    state.sources = data.sources;
    refreshDirectoryFilters(true);
    state.gedcomRecords = data.gedcomRecords;
    state.gedcomDirty = false;
    state.gedcomText = gedcomText || serializeGedcomRecords(data.gedcomRecords);
    state.gedcomSource = 'file';
    state.gedcomFileHandle = null;
    state.gedcomBaseHash = '';
    state.gedcomPickerDeclined = false;
    state.primaryMediaKey = storageKey;
    state.additionalMedia = loadAdditionalMedia(storageKey, state.people);
    state.primaryMedia = loadPrimaryMedia(storageKey, state.people);
    state.mediaTypes = loadMediaTypes(storageKey);
    state.mediaFaceAnalysis = null;
    // Face scans and classifications recorded before the first save are keyed by
    // file name; adopt them so a freshly opened tree keeps its results.
    adoptUnsavedMediaSelections();
    state.mediaLibraryCache = null;
    state.mediaLibraryCacheKey = '';
    document.querySelector('#mediaLibrarySearch').value = '';
    document.querySelector('#mediaLibraryTypeFilter').value = '';
    state.fileName = fileName;
    // The activity trail is per GEDCOM: switch to this tree's own history now that
    // the file name is known, so the dashboard shows it without a rescan.
    if (typeof activityLoad === 'function') activityLoad();
    loadPrimaryPerson();
    state.searchText = '';
    state.history = [];
    state.historyIndex = -1;
    elements.search.value = '';
    elements.search.disabled = false;
    elements.clear.disabled = false;
    elements.mapViewButton.disabled = false;
    elements.reportsButton.disabled = false;
    elements.mediaLibraryButton.disabled = false;
    document.querySelector('#viewSwitch').disabled = false;
    document.querySelector('#viewMenuButton').disabled = false;
    document.querySelector('#mediaLibraryMenuButton').disabled = false;
    document.querySelector('#treeMaintenanceMenuButton').disabled = false;
    // A different tree may have different favourites, so the page and its count
    // are rebuilt from the saved record for this file name.
    if (typeof loadFavourites === 'function') loadFavourites();
    // Research records belong to the tree too: the backlog is re-read for this
    // file name and any cached scores are dropped.
    if (typeof loadResearchCentre === 'function') loadResearchCentre();
    elements.printMapButton.disabled = false;
    elements.showSiblings.disabled = false;
    document.querySelector('#openGedcomLabel').hidden = true;
    state.zoom = 1;
    elements.zoomIn.disabled = false;
    elements.zoomOut.disabled = false;
    elements.zoomLabel.textContent = '100%';
    elements.treeLabel.textContent = fileName;
    elements.treeLabel.disabled = false;
    elements.peopleCount.textContent = state.people.size.toLocaleString();
    elements.loadStatus.textContent = 'TREE LOADED LOCALLY';
    elements.statusPip.classList.add('ready');
    syncGedcomSaveUi();
    const firstPerson = state.people.values().next().value;
    setFocus(firstPerson.id, true);
    renderRoster();
  }

  async function restoreActiveSession() {
    let session;
    try {
      session = await readActiveSession();
    } catch {
      return;
    }
    if (!session?.fileName || !session.gedcomText) return;
    try {
      const parsed = parseGedcom(session.gedcomText);
      const bundle = window.KINSHIP_PRIMARY;
      // Sessions saved before file saving existed did not record where the tree came from.
      const legacyPrimary = !session.gedcomSource && typeof bundle?.gedcomText === 'string' && bundle.gedcomName === session.fileName;
      const originalText = legacyPrimary ? bundle.gedcomText : session.gedcomText;
      const storageKey = session.primaryMediaKey
        || await primaryMediaStorageKey(new File([originalText], session.fileName, { type: 'text/plain' }), originalText);
      setLoaded(session.fileName, parsed, storageKey, session.gedcomText);
      state.gedcomSource = legacyPrimary ? 'primary' : session.gedcomSource || 'file';
      state.gedcomFileHandle = session.gedcomFileHandle || null;
      state.gedcomBaseHash = session.gedcomBaseHash || (legacyPrimary ? await sha256Hex(bundle.gedcomText) : '');
      state.gedcomDirty = Boolean(session.gedcomDirty);
      if (state.gedcomDirty) elements.loadStatus.textContent = 'UNSAVED CHANGES';
      syncGedcomSaveUi();
      await restoreMediaDirectoryHandle(session.mediaDirectoryHandle);
      if (session.selectedId && state.people.has(session.selectedId)) setFocus(session.selectedId, true);
    } catch {
      showToast('The saved browser session could not be restored. Choose the GEDCOM file again.');
    }
  }

  function markGedcomDirty() {
    state.gedcomDirty = true;
    state.gedcomText = serializeGedcomRecords(state.gedcomRecords);
    elements.loadStatus.textContent = 'UNSAVED CHANGES';
    persistActiveSession();
    syncGedcomSaveUi();
    // Edits come from a click, so the browser may still allow a permission or save-location prompt.
    saveGedcomFile({ interactive: Boolean(navigator.userActivation?.isActive), automatic: true });
  }

  async function sha256Hex(text) {
    if (!globalThis.crypto?.subtle) return '';
    const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  function gedcomSaveTarget() {
    if (state.gedcomSource === 'primary' && state.mediaHelper?.saveGedcom && state.mediaHelper.gedcomName === state.fileName) return 'primary';
    if (state.gedcomFileHandle && typeof state.gedcomFileHandle.createWritable === 'function') return 'handle';
    return typeof window.showSaveFilePicker === 'function' ? 'picker' : 'download';
  }

  function syncGedcomSaveUi() {
    const button = document.querySelector('#saveGedcomButton');
    const label = state.gedcomSaving ? 'Saving…' : 'Save to GEDCOM';
    if (button) {
      button.hidden = !state.fileName || (!state.gedcomDirty && !state.gedcomSaving);
      button.disabled = state.gedcomSaving;
      button.classList.toggle('is-dirty', state.gedcomDirty && !state.gedcomSaving);
      setButtonContent(button, 'save', label);
      button.title = state.gedcomSaving ? `Saving changes to ${state.fileName}` : `Write the unsaved changes to ${state.fileName}`;
    }
    for (const recordButton of document.querySelectorAll('[data-save-gedcom]')) {
      recordButton.hidden = !state.gedcomDirty;
      recordButton.disabled = state.gedcomSaving;
    }
  }

  function saveGedcomFile(options = {}) {
    const run = () => saveGedcomOnce(options);
    const result = state.gedcomSaveQueue.then(run, run);
    state.gedcomSaveQueue = result.catch(() => false);
    return result;
  }

  async function saveGedcomOnce({ interactive = false, automatic = false } = {}) {
    if (!state.fileName || !state.gedcomDirty || !state.gedcomRecords.length) return !state.gedcomDirty;
    const target = gedcomSaveTarget();
    if (automatic && (target === 'download' || (target === 'picker' && (!interactive || state.gedcomPickerDeclined)))) {
      showToast('Changes are not yet in a file. Click "Save to GEDCOM" at the top of the screen to save them.');
      return false;
    }
    const text = state.gedcomText || serializeGedcomRecords(state.gedcomRecords);
    state.gedcomSaving = true;
    syncGedcomSaveUi();
    let result = null;
    try {
      if (target === 'primary') result = await saveGedcomViaHelper(text, false);
      else if (target === 'handle') result = await saveGedcomViaHandle(state.gedcomFileHandle, text, interactive, false);
      else if (target === 'picker') result = await saveGedcomViaPicker(text);
      else result = saveGedcomViaDownload(text);
    } catch (error) {
      result = null;
      showToast(error?.message
        ? `The GEDCOM file could not be saved: ${error.message}`
        : 'The GEDCOM file could not be saved. Your changes are still kept in this browser.');
    } finally {
      state.gedcomSaving = false;
    }
    if (!result) {
      syncGedcomSaveUi();
      return false;
    }
    await finishGedcomSave(text);
    if (!automatic) showToast(result);
    return true;
  }

  async function saveGedcomViaHelper(text, overwrite) {
    const headers = { 'Content-Type': 'text/plain; charset=utf-8', 'X-Gedcom-Name': encodeURIComponent(state.fileName) };
    if (state.gedcomBaseHash) headers['X-Base-Sha256'] = state.gedcomBaseHash;
    if (overwrite) headers['X-Overwrite'] = '1';
    let response;
    try {
      response = await fetch('/api/gedcom-save', { method: 'POST', headers, body: text });
    } catch {
      throw new Error('Kinship Atlas.exe is not responding. Open it again, then click "Save to GEDCOM".');
    }
    if (response.status === 409 || (response.status === 400 && !state.gedcomBaseHash)) {
      const replace = window.confirm(`"${state.fileName}" in the Primary GEDCOM folder has been changed outside this tab since it was opened.\n\nReplace it with the tree shown here? The current file will be kept in Primary GEDCOM\\Backups.`);
      return replace ? saveGedcomViaHelper(text, true) : null;
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || `the helper returned ${response.status}.`);
    return `Saved to ${state.fileName}.${body.backup ? ` The previous version was kept in Primary GEDCOM\\Backups\\${body.backup}.` : ''}`;
  }

  async function saveGedcomViaHandle(handle, text, interactive, fresh) {
    let permission = await handle.queryPermission({ mode: 'readwrite' });
    if (permission !== 'granted' && interactive) permission = await handle.requestPermission({ mode: 'readwrite' }).catch(() => 'denied');
    if (permission !== 'granted') {
      showToast(`Changes are not yet saved. Click "Save to GEDCOM" and allow access to ${handle.name}.`);
      return null;
    }
    if (!fresh && state.gedcomBaseHash) {
      let current = null;
      try { current = await (await handle.getFile()).text(); } catch { }
      if (current !== null && await sha256Hex(current) !== state.gedcomBaseHash
        && !window.confirm(`"${handle.name}" has been changed outside this tab since it was opened.\n\nReplace it with the tree shown here?`)) return null;
    }
    const writable = await handle.createWritable();
    try {
      await writable.write(text);
      await writable.close();
    } catch (error) {
      await writable.abort().catch(() => {});
      throw error;
    }
    return `Saved to ${handle.name}.`;
  }

  async function saveGedcomViaPicker(text) {
    let handle;
    try {
      handle = await window.showSaveFilePicker({
        suggestedName: state.fileName,
        types: [{ description: 'GEDCOM', accept: { 'text/plain': ['.ged', '.gedcom'] } }]
      });
    } catch (error) {
      if (error?.name !== 'AbortError') throw error;
      state.gedcomPickerDeclined = true;
      showToast('Not saved. Click "Save to GEDCOM" when you are ready to choose the file.');
      return null;
    }
    const message = await saveGedcomViaHandle(handle, text, true, true);
    if (message) {
      state.gedcomFileHandle = handle;
      state.gedcomSource = 'handle';
      state.gedcomPickerDeclined = false;
    }
    return message;
  }

  function saveGedcomViaDownload(text) {
    const url = URL.createObjectURL(new File([text], state.fileName, { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = state.fileName;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return `Downloaded ${state.fileName}. This browser cannot write to files directly, so replace your original GEDCOM with the downloaded copy.`;
  }

  async function finishGedcomSave(text) {
    state.gedcomBaseHash = await sha256Hex(text);
    if (state.gedcomText === text) {
      state.gedcomDirty = false;
      elements.loadStatus.textContent = 'SAVED TO FILE';
    }
    // Card images and extra media links are stored under a key derived from the file contents.
    const newKey = await primaryMediaStorageKey(new File([text], state.fileName, { type: 'text/plain' }), text);
    if (state.primaryMediaKey && newKey !== state.primaryMediaKey) {
      moveMediaSelections(newKey);
    }
    syncGedcomSaveUi();
    await persistActiveSession();
  }

  function setFocus(personId, replaceHistory = false) {
    if (!state.people.has(personId)) return;
    state.selectedId = personId;
    setTreeWelcomeMode(false);
    if (replaceHistory && state.historyIndex >= 0) {
      state.history[state.historyIndex] = personId;
    } else {
      state.history = state.history.slice(0, state.historyIndex + 1);
      state.history.push(personId);
      state.historyIndex = state.history.length - 1;
    }
    render();
    if (state.pedigreeMode) renderPedigreeView();
    elements.back.disabled = state.historyIndex <= 0;
    elements.forward.disabled = state.historyIndex >= state.history.length - 1;
    elements.viewport.scrollTop = 0;
  }

  function addPersonControl(container, personId, relation = '', navigation = {}, compact = false) {
    const person = state.people.get(personId);
    if (!person) return;
    const node = document.createElement('div');
    node.className = `person-node${compact ? ' person-node-compact' : ''}`;
    const button = makeButton('', `person-card${person.sex === 'F' ? ' female' : ''}${relation === 'Partner' ? ' partner' : ''}${compact ? ' compact-grandchild' : ''}`);
    button.dataset.personId = personId;
    button.dataset.generation = container.dataset.generation;
    button.setAttribute('aria-current', String(personId === state.selectedId));
    const canShiftUp = navigation.up && parentsOf(personId).length > 0;
    const canShiftDown = navigation.down && childrenOf(personId).length > 0;
    if (canShiftUp || canShiftDown) button.classList.add('has-generation-shifts');
    const primaryImage = compact ? null : primaryImageFor(person);
    if (primaryImage) {
      button.classList.add('has-photo');
      const photoFrame = document.createElement('span');
      photoFrame.className = 'card-photo-frame';
      const photo = document.createElement('img');
      photo.className = 'card-photo';
      photo.src = mediaUrl(primaryImage.file);
      photo.alt = `${person.name} photo`;
      const framing = loadHeroFrameState(person.id, primaryImage.file) || { file: primaryImage.file, x: 0, y: 0, scale: 1 };
      createHeroFrameRenderer(framing).paintHero(photo);
      photoFrame.append(photo);
      button.append(photoFrame);
    }
    const birthEvent = person.events.find((event) => event.type === 'BIRT');
    const deathEvent = person.events.find((event) => event.type === 'DEAT');
    const birthPlace = birthEvent?.place || '';
    const deathPlace = deathEvent?.place || '';
    const birthCountry = countryFlagForPlace(birthPlace);
    const deathCountry = countryFlagForPlace(deathPlace);
    const relationLabel = document.createElement('span');
    relationLabel.className = 'card-relation';
    relationLabel.textContent = relation;
    const nameLine = document.createElement('span');
    nameLine.className = 'card-name-line';
    const name = document.createElement('span');
    name.className = 'card-name';
    name.textContent = person.name;
    nameLine.append(name);
    const flags = document.createElement('span');
    flags.className = 'card-country-flags';
    for (const [eventLabel, country] of [['Birth', birthCountry], ['Death', deathCountry]]) {
      if (!country) continue;
      const flag = document.createElement('span');
      flag.className = 'card-country-flag';
      const image = document.createElement('img');
      image.src = `flags/4x3/${country.file}`;
      image.alt = `${eventLabel} country: ${country.country}`;
      if (!compact) flag.title = `${eventLabel} country: ${country.country}`;
      flag.append(image);
      flags.append(flag);
    }
    if (flags.childElementCount) nameLine.append(flags);
    const years = document.createElement('span');
    years.className = 'card-years';
    years.textContent = compact
      ? [birthEvent?.date, deathEvent?.date].map((date) => yearFrom(date)).filter(Boolean).join('–')
      : lifespan(person);
    if (relation) button.append(relationLabel);
    button.append(nameLine, years);
    if (!compact && birthPlace) {
      const place = document.createElement('span');
      place.className = 'card-place';
      place.textContent = birthPlace;
      place.title = `Born in ${birthPlace}`;
      button.append(place);
    }
    node.append(button);
    for (const [direction, enabled] of [['up', canShiftUp], ['down', canShiftDown]]) {
      if (!enabled) continue;
      const shiftButton = makeButton('', `generation-shift generation-shift-${direction}`);
      shiftButton.dataset.personId = personId;
      shiftButton.dataset.treeShift = direction;
      shiftButton.setAttribute('aria-label', `Show one generation ${direction === 'up' ? 'above' : 'below'} through ${person.name}`);
      shiftButton.title = shiftButton.getAttribute('aria-label');
      setButtonContent(shiftButton, direction === 'up' ? 'caretUp' : 'caretDown', '');
      node.append(shiftButton);
    }
    container.append(node);
  }

  function appendGeneration(canvas, label, generation, people, relation = '', navigation = {}, familyGroups = null, compact = false) {
    if (!people.length) return null;
    const section = document.createElement('section');
    section.className = 'tree-generation';
    section.dataset.generation = String(generation);
    const heading = document.createElement('div');
    heading.className = 'generation-heading';
    heading.textContent = label;
    const nodes = document.createElement('div');
    nodes.className = 'generation-nodes';
    nodes.dataset.generation = String(generation);
    if (familyGroups) {
      for (const { familyId, people: members } of familyGroups) {
        const group = document.createElement('div');
        group.className = 'ancestor-couple';
        group.dataset.generation = String(generation);
        if (familyId) group.dataset.familyId = familyId;
        for (const person of members) addPersonControl(group, person.id, '', navigation);
        nodes.append(group);
      }
    } else {
      for (const person of people) addPersonControl(nodes, person.id, typeof relation === 'function' ? relation(person) : relation, navigation, compact);
    }
    section.append(heading, nodes);
    canvas.append(section);
    return nodes;
  }

  // Shown after a default tree opens: nobody is selected until the user picks someone.
  // The welcome screen is a dashboard: it answers "what should I work on next?" from
  // data already in memory (favourites, research scores, the activity log), so it
  // costs one pass over people who are already loaded and never rescans the GEDCOM.
  function renderTreeWelcome() {
    elements.canvas.replaceChildren();
    const welcome = document.createElement('div');
    welcome.className = 'welcome-state tree-welcome dashboard-welcome';
    try {
      buildTreeWelcome(welcome);
    } catch (error) {
      // Never leave the centre pane blank: a dashboard panel that fails must not
      // take the whole welcome screen with it.
      console.error('Welcome dashboard failed:', error);
      welcome.append(dashboardEmpty(`The dashboard could not be built: ${error && (error.stack || error.message) ? String(error.stack || error.message).slice(0, 240) : error}`));
    }
    elements.canvas.append(welcome);
    elements.generationLabel.textContent = 'NO PERSON SELECTED';
    elements.graphSummary.textContent = `${state.people.size.toLocaleString()} IN TREE`;
  }

  function buildTreeWelcome(welcome) {
    const intro = document.createElement('div');
    intro.className = 'dashboard-intro';
    const eyebrow = document.createElement('div');
    eyebrow.className = 'eyebrow';
    eyebrow.textContent = 'WELCOME';
    const title = document.createElement('h2');
    title.textContent = 'Welcome to your family archive';
    const note = document.createElement('p');
    note.className = 'dashboard-intro-note';
    note.textContent = `${state.fileName} is open with ${state.people.size.toLocaleString()} ${state.people.size === 1 ? 'person' : 'people'}.`;
    intro.append(eyebrow, title, note);
    welcome.append(intro);

    const analysis = typeof researchAnalysis === 'function' ? researchAnalysis() : null;
    const scores = analysis?.scores || new Map();
    const scoreFor = (id) => scores.get(id) || { research: 0, queue: 0 };

    // Home Person.
    welcome.append(dashboardHomePerson(scoreFor));

    // Recent activity: favourites first, then people with notable events to fill up.
    welcome.append(dashboardRecentActivity(scoreFor));

    // Continue research: the backlog ordered by research queue score.
    welcome.append(dashboardContinueResearch(scoreFor));

    // Recent GEDCOM activity, one panel per kind of change.
    welcome.append(dashboardGedcomActivity());

    // Recent research activity: the work done, not just the data changed.
    welcome.append(dashboardResearchActivity());
  }

  // A dashboard panel with a heading and optional trailing action.
  function dashboardPanel(titleText, noteText, action = null) {
    const panel = document.createElement('section');
    panel.className = 'dashboard-panel';
    const head = document.createElement('div');
    head.className = 'dashboard-panel-head';
    const title = document.createElement('h3');
    title.textContent = titleText;
    head.append(title);
    if (action) head.append(action);
    panel.append(head);
    if (noteText) {
      const note = document.createElement('p');
      note.className = 'dashboard-panel-note';
      note.textContent = noteText;
      panel.append(note);
    }
    return panel;
  }

  function dashboardEmpty(text) {
    const p = document.createElement('p');
    p.className = 'dashboard-empty';
    p.textContent = text;
    return p;
  }

  // The badges a person card shows: favourite, notable events, brick wall.
  function dashboardBadges(personId) {
    const badgeRow = document.createElement('span');
    badgeRow.className = 'dashboard-badges';
    const record = typeof researchRecord === 'function' ? researchRecord(personId) : null;
    if (typeof isFavourite === 'function' && isFavourite(personId)) {
      const star = document.createElement('span');
      star.className = 'dashboard-badge is-favourite';
      star.textContent = '★ Favourite';
      badgeRow.append(star);
    }
    if (typeof notableEventsAll === 'function' && notableEventsAll().some((row) => row.person.id === personId)) {
      const star = document.createElement('span');
      star.className = 'dashboard-badge is-notable';
      star.textContent = '★ Notable Event';
      badgeRow.append(star);
    }
    if (record?.brickWall || record?.status === 'brick-wall') {
      const brick = document.createElement('span');
      brick.className = 'dashboard-badge is-brickwall';
      brick.textContent = '🧱 Brick Wall';
      badgeRow.append(brick);
    }
    return badgeRow;
  }

  // Profile image for a dashboard card, falling back to initials.
  function dashboardAvatar(person) {
    const avatar = document.createElement('span');
    avatar.className = 'dashboard-avatar';
    // primaryImageFor returns { path, file }; the object URL comes from .file.
    // Passing the wrapper to mediaUrl() hit URL.createObjectURL with a plain
    // object, which threw and aborted the whole welcome dashboard.
    const image2 = typeof primaryImageFor === 'function' ? primaryImageFor(person) : null;
    const file = image2 && image2.file ? image2.file : null;
    const url = file && typeof mediaUrl === 'function'
      ? (typeof mediaThumbnailUrl === 'function' ? (mediaThumbnailUrl(file) || mediaUrl(file)) : mediaUrl(file))
      : '';
    if (url) {
      const image = document.createElement('img');
      image.src = url;
      image.alt = '';
      image.decoding = 'sync';
      const framing = loadHeroFrameState(person.id, file) || { file, x: 0, y: 0, scale: 1 };
      createHeroFrameRenderer(framing).paintHero(image);
      avatar.append(image);
    } else {
      avatar.textContent = (person.givenName || person.name || '?').slice(0, 1).toLocaleUpperCase();
    }
    return avatar;
  }

  function dashboardScoreLine(researchScore, queueScore) {
    const line = document.createElement('span');
    line.className = 'dashboard-scores';
    line.textContent = `Research ${researchScore} · Queue ${queueScore}`;
    return line;
  }

  function dashboardHomePerson(scoreFor) {
    const homeId = state.primaryPersonId;
    const person = homeId ? state.people.get(homeId) : null;
    const panel = dashboardPanel('Home Person', 'Your starting point in this tree.');
    if (!person) {
      panel.classList.add('dashboard-home-empty');
      panel.append(dashboardEmpty('No Home Person selected.'));
      const setHome = makeButton('', 'button button-secondary dashboard-action');
      setButtonContent(setHome, 'home', 'Set Home Person');
      setHome.title = 'Choose the person this tree opens on';
      setHome.addEventListener('click', () => {
        // Open the directory so a person can be chosen, and say how to make them home.
        const search = document.querySelector('#peopleSearch');
        if (search) {
          search.focus();
          search.select?.();
        }
        showToast('Find the person in the directory, open their record, then use "Set as primary person".');
      });
      panel.append(setHome);
      return panel;
    }
    const card = document.createElement('article');
    card.className = 'dashboard-card dashboard-home-card';
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', `Open ${person.name}`);
    card.append(dashboardAvatar(person));
    const body = document.createElement('div');
    body.className = 'dashboard-card-body';
    const name = document.createElement('strong');
    name.className = 'dashboard-card-name';
    name.textContent = person.name;
    const life = document.createElement('span');
    life.className = 'dashboard-card-life';
    life.textContent = (typeof lifespan === 'function' ? lifespan(person) : '') || 'Dates not recorded';
    const scores = scoreFor(person.id);
    body.append(name, life, dashboardScoreLine(scores.research || 0, scores.queue || 0), dashboardBadges(person.id));
    card.append(body);
    const open = () => setFocus(person.id, false);
    card.addEventListener('click', open);
    card.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); } });
    panel.append(card);

    const actions = document.createElement('div');
    actions.className = 'dashboard-home-actions';
    const openPerson = makeButton('', 'button button-secondary dashboard-action');
    // The icon set has tree / research / home; there is no 'user' glyph, and an
    // unknown key used to render the literal text "undefined" before the label.
    setButtonContent(openPerson, 'home', 'Open Person');
    openPerson.addEventListener('click', open);
    const openTree = makeButton('', 'button button-secondary dashboard-action');
    setButtonContent(openTree, 'tree', 'Open Tree');
    openTree.addEventListener('click', () => {
      // "Open Tree" shows the person in the wider tree view rather than their record.
      if (typeof showPrimaryPersonRelationshipMap === 'function') showPrimaryPersonRelationshipMap();
      else open();
    });
    const openWorkspace = makeButton('', 'button button-secondary dashboard-action');
    setButtonContent(openWorkspace, 'research', 'Open Research Workspace');
    openWorkspace.addEventListener('click', () => {
      if (typeof researchOpenWorkspace === 'function') researchOpenWorkspace(person.id);
      else open();
    });
    actions.append(openPerson, openTree, openWorkspace);
    panel.append(actions);
    return panel;
  }

  // Recently added favourites first (newest first), then people whose notable
  // events are most recent, de-duplicated, up to five cards.
  function dashboardRecentActivity(scoreFor) {
    const panel = dashboardPanel('Favourites & Notable Events', 'Favourites you added recently, then people with recent notable events.');
    const picked = [];
    const seen = new Set();
    if (typeof favouritesMap === 'function') {
      const favourites = [...favouritesMap().entries()]
        .sort((left, right) => String(right[1] || '').localeCompare(String(left[1] || '')));
      for (const [personId] of favourites) {
        if (seen.has(personId) || !state.people.has(personId)) continue;
        seen.add(personId);
        picked.push(state.people.get(personId));
        if (picked.length >= 5) break;
      }
    }
    if (picked.length < 5 && typeof notableEventsAll === 'function') {
      const notable = notableEventsAll().sort((left, right) => (right.year || 0) - (left.year || 0));
      for (const row of notable) {
        if (picked.length >= 5) break;
        if (seen.has(row.person.id)) continue;
        seen.add(row.person.id);
        picked.push(row.person);
      }
    }
    if (!picked.length) {
      panel.append(dashboardEmpty('No recent activity yet. Add a favourite, or mark a life event as notable, and it will appear here.'));
      return panel;
    }
    const grid = document.createElement('div');
    grid.className = 'dashboard-grid';
    for (const person of picked) {
      grid.append(dashboardPersonCard(person, scoreFor));
    }
    panel.append(grid);
    return panel;
  }

  function dashboardPersonCard(person, scoreFor) {
    const card = document.createElement('article');
    card.className = 'dashboard-card';
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', `Open ${person.name}`);
    const scores = scoreFor(person.id);
    const body = document.createElement('div');
    body.className = 'dashboard-card-body';
    const name = document.createElement('strong');
    name.className = 'dashboard-card-name';
    name.textContent = person.name;
    const life = document.createElement('span');
    life.className = 'dashboard-card-life';
    life.textContent = (typeof lifespan === 'function' ? lifespan(person) : '') || 'Dates not recorded';
    body.append(name, life, dashboardScoreLine(scores.research || 0, scores.queue || 0), dashboardBadges(person.id));
    card.append(dashboardAvatar(person), body);
    const open = () => setFocus(person.id, false);
    card.addEventListener('click', open);
    // Double-click opens the tree view, per the dashboard card behaviour.
    card.addEventListener('dblclick', () => {
      if (typeof showPrimaryPersonRelationshipMap === 'function') showPrimaryPersonRelationshipMap();
    });
    card.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); } });
    return card;
  }

  // The backlog ordered by research queue score, top three.
  function dashboardContinueResearch(scoreFor) {
    const panel = dashboardPanel('Continue Research', 'The people most worth working on next, by Research Queue Score.');
    const records = typeof researchRecordsMap === 'function' ? [...researchRecordsMap().values()] : [];
    const ranked = records
      .filter((record) => record.status !== 'completed' && state.people.has(record.personId))
      .map((record) => ({ record, person: state.people.get(record.personId), scores: scoreFor(record.personId) }))
      .sort((left, right) => (right.scores.queue || 0) - (left.scores.queue || 0))
      .slice(0, 3);
    if (!ranked.length) {
      panel.append(dashboardEmpty('No active research backlog.'));
      return panel;
    }
    const grid = document.createElement('div');
    grid.className = 'dashboard-grid';
    for (const entry of ranked) {
      const card = document.createElement('article');
      card.className = 'dashboard-card dashboard-research-card';
      const body = document.createElement('div');
      body.className = 'dashboard-card-body';
      const name = document.createElement('strong');
      name.className = 'dashboard-card-name';
      name.textContent = entry.person.name;
      const openTasks = (entry.record.researchTasks || []).filter((task) => !task.done).length;
      const scores = document.createElement('span');
      scores.className = 'dashboard-scores';
      scores.textContent = `Research ${entry.scores.research || 0} · Queue ${entry.scores.queue || 0} · ${openTasks} open task${openTasks === 1 ? '' : 's'}`;
      body.append(name, scores);
      card.append(body);
      const openWorkspace = makeButton('', 'button button-secondary dashboard-action');
      setButtonContent(openWorkspace, 'research', 'Open Workspace');
      openWorkspace.addEventListener('click', () => {
        if (typeof researchOpenWorkspace === 'function') researchOpenWorkspace(entry.person.id);
      });
      card.append(openWorkspace);
      grid.append(card);
    }
    panel.append(grid);
    return panel;
  }

  // The change log, one panel per kind, newest first, five each.
  function dashboardGedcomActivity() {
    const panel = dashboardPanel('Recent GEDCOM Activity', 'Changes made in this session, newest first.');
    const groups = [
      { type: 'person-created', title: 'Recently Added People', view: 'people' },
      { type: 'person-updated', title: 'Recently Updated People', view: 'people-updated' },
      { type: 'event-added', title: 'Recently Added Life Events', view: 'events' },
      { type: 'source-added', title: 'Recently Added Sources', view: 'sources' },
      { type: 'media-added', title: 'Recently Added Media', view: 'media' }
    ];
    const grid = document.createElement('div');
    grid.className = 'dashboard-activity-grid';
    for (const group of groups) {
      const block = document.createElement('div');
      block.className = 'dashboard-activity-block';
      const head = document.createElement('h4');
      head.textContent = group.title;
      block.append(head);
      const rows = typeof activityRecent === 'function' ? activityRecent({ types: [group.type], limit: 5 }) : [];
      if (!rows.length) {
        block.append(dashboardEmpty('Nothing yet.'));
      } else {
        const list = document.createElement('ul');
        list.className = 'dashboard-activity-list';
        for (const entry of rows) {
          const item = document.createElement('li');
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'dashboard-activity-item';
          button.textContent = entry.title || entry.entityId;
          // Media and events open the person they belong to; a person opens their record.
          const target = entry.personId || (entry.entityType === 'person' ? entry.entityId : '');
          if (target && state.people.has(target)) button.addEventListener('click', () => setFocus(target, false));
          item.append(button);
          const sub = entry.metadata?.person || entry.metadata?.mediaType || '';
          if (sub) {
            const span = document.createElement('span');
            span.className = 'dashboard-activity-sub';
            span.textContent = sub;
            item.append(span);
          }
          list.append(item);
        }
        block.append(list);
        // View All: opens the screen that owns this kind of item.
        const viewAll = document.createElement('button');
        viewAll.type = 'button';
        viewAll.className = 'button button-secondary dashboard-viewall';
        viewAll.textContent = 'View All';
        viewAll.addEventListener('click', () => dashboardViewAll(group.view));
        block.append(viewAll);
      }
      grid.append(block);
    }
    panel.append(grid);
    return panel;
  }

  // "View All" leaves the dashboard for the screen that owns those records. The
  // dashboard has no filter state of its own, so each target opens the screen in
  // its natural order rather than inventing a filter the other screens do not have.
  function dashboardViewAll(view) {
    if (view === 'people' || view === 'people-updated') {
      const search = document.querySelector('#peopleSearch');
      search?.focus();
      showToast('The directory is on the left; it lists everyone in this tree.');
      return;
    }
    if (view === 'events') {
      const first = state.primaryPersonId && state.people.has(state.primaryPersonId)
        ? state.primaryPersonId : state.people.keys().next().value;
      if (first) setFocus(first, false);
      showToast('Life events are shown on each person\u2019s record.');
      return;
    }
    if (view === 'sources') {
      if (typeof researchOpenWorkspace === 'function' && state.primaryPersonId) researchOpenWorkspace(state.primaryPersonId);
      else if (typeof setResearchCentreMode === 'function') { researchTab = 'sources'; setResearchCentreMode(true); }
      return;
    }
    if (view === 'media') {
      if (typeof setMediaLibraryMode === 'function') setMediaLibraryMode(true);
      return;
    }
  }

  // Research activity: what was actually done, as opposed to what changed.
  function dashboardResearchActivity() {
    const panel = dashboardPanel('Recent Research Activity', 'Tasks, backlog moves, brick walls and notable events, newest first.');
    const rows = typeof activityRecent === 'function' ? activityRecent({ family: 'research', limit: 10 }) : [];
    if (!rows.length) {
      panel.append(dashboardEmpty('No research activity yet. Add a task or mark a brick wall and it will appear here.'));
      return panel;
    }
    const list = document.createElement('ul');
    list.className = 'dashboard-research-list';
    for (const entry of rows) {
      const item = document.createElement('li');
      item.className = 'dashboard-research-item';
      const label = document.createElement('span');
      label.className = 'dashboard-research-type';
      label.textContent = activityTypes[entry.type]?.label || entry.type;
      const who = document.createElement('button');
      who.type = 'button';
      who.className = 'dashboard-activity-item';
      who.textContent = entry.metadata?.person || entry.title;
      if (entry.personId && state.people.has(entry.personId)) who.addEventListener('click', () => setFocus(entry.personId, false));
      item.append(label, who);
      if (entry.title && entry.title !== entry.metadata?.person) {
        const detail = document.createElement('span');
        detail.className = 'dashboard-activity-sub';
        detail.textContent = entry.title;
        item.append(detail);
      }
      list.append(item);
    }
    panel.append(list);
    return panel;
  }

  function setTreeWelcomeMode(on) {
    const changed = state.welcomeMode !== on;
    state.welcomeMode = on;
    elements.appShell.classList.toggle('welcome-mode', on);
    if (changed && !on) render();
  }

  function showTreeWelcome() {
    if (state.timelineMode) setTimelineMode(false);
    if (state.reportsMode) setReportsMode(false);
    if (state.mediaLibraryMode) setMediaLibraryMode(false);
    if (state.pedigreeMode) setPedigreeMode(false);
    if (state.mapMode) setMapMode(false);
    if (state.treeMaintenanceMode) setTreeMaintenanceMode(false);
    if (administrationModeIsOn()) setAdministrationMode(false);
    if (favouritesModeIsOn()) setFavouritesMode(false);
    if (researchCentreModeIsOn()) setResearchCentreMode(false);
    setTreeWelcomeMode(true);
    document.querySelector('#viewSwitch').value = '';
    renderRoster();
    renderTreeWelcome();
  }

  function renderGraph() {
    if (state.timelineMode) { renderTimelineView(); return; }
    const selected = state.people.get(state.selectedId);
    elements.canvas.replaceChildren();
    if (!selected) {
      if (state.people.size) renderTreeWelcome();
      return;
    }
    const descendants = generationLevels(selected.id, 'down', 2);
    const ancestors = generationLevels(selected.id, 'up', descendants.get(1)?.size ? 2 : 3);
    const partners = partnersOf(selected.id).map((item) => item.id);
    const siblingIds = new Set(state.showSiblings ? siblingsOf(selected.id) : []);
    const allIds = new Set([selected.id, ...partners, ...siblingIds]);
    for (const ids of [...ancestors.values(), ...descendants.values()]) ids.forEach((id) => allIds.add(id));
    const nodeKeys = new Set();

    const nameOrder = (ids) => sortedPeople(ids);
    // Keeps each generation grouped under (or above) the people it connects to, instead of sorting by name.
    const orderByRelatives = (ids, referenceRow, relatives) => {
      const remaining = new Set(ids);
      const ordered = [];
      for (const reference of referenceRow) {
        for (const id of relatives(reference.id)) {
          if (remaining.delete(id)) ordered.push(state.people.get(id));
        }
      }
      return [...ordered, ...nameOrder(remaining)].filter(Boolean);
    };
    const ancestorIds = (generation) => ancestors.get(generation) || new Set();
    const descendantIds = (generation) => descendants.get(generation) || new Set();
    const selectedAndPartners = nameOrder(new Set([selected.id, ...partners]));
    const coupleIds = new Set(selectedAndPartners.map((person) => person.id));
    const siblingsRow = nameOrder(new Set([...siblingIds].filter((id) => !coupleIds.has(id))));
    const rowZero = selectedAndPartners.length > 1 && selectedAndPartners[0].id === selected.id
      ? [...siblingsRow, ...selectedAndPartners]
      : [...selectedAndPartners, ...siblingsRow];
    const parentsRow = orderByRelatives(ancestorIds(-1), [selected], parentsOf);
    const grandparentsRow = orderByRelatives(ancestorIds(-2), parentsRow, parentsOf);
    const greatGrandparentsRow = orderByRelatives(ancestorIds(-3), grandparentsRow, parentsOf);
    const greatGrandparentGroups = [];
    const groupedFamilies = new Set();
    const groupedAncestors = new Set();
    for (const grandparent of grandparentsRow) {
      for (const familyId of grandparent.parentFamilyIds) {
        if (groupedFamilies.has(familyId)) continue;
        groupedFamilies.add(familyId);
        const family = state.families.get(familyId);
        if (!family) continue;
        const members = [...new Set([family.wifeId, family.husbandId])]
          .filter((id) => ancestorIds(-3).has(id)).map((id) => state.people.get(id));
        if (!members.length) continue;
        greatGrandparentGroups.push({ familyId, people: members });
        members.forEach((person) => groupedAncestors.add(person.id));
      }
    }
    for (const person of greatGrandparentsRow) {
      if (!groupedAncestors.has(person.id)) greatGrandparentGroups.push({ familyId: '', people: [person] });
    }
    const childrenRow = orderByRelatives(descendantIds(1), selectedAndPartners, childrenOf);
    const grandchildrenBase = orderByRelatives(descendantIds(2), childrenRow, childrenOf);
    const grandchildrenOrder = new Map(grandchildrenBase.map((person, index) => [person.id, { index, positions: [] }]));
    childrenRow.forEach((parent, parentIndex) => {
      for (const childId of childrenOf(parent.id)) {
        const order = grandchildrenOrder.get(childId);
        if (order) order.positions.push(parentIndex);
      }
    });
    const grandchildrenRow = [...grandchildrenBase].sort((a, b) => {
      const orderA = grandchildrenOrder.get(a.id);
      const orderB = grandchildrenOrder.get(b.id);
      const centerA = orderA.positions.length ? orderA.positions.reduce((sum, position) => sum + position, 0) / orderA.positions.length : Number.POSITIVE_INFINITY;
      const centerB = orderB.positions.length ? orderB.positions.reduce((sum, position) => sum + position, 0) / orderB.positions.length : Number.POSITIVE_INFINITY;
      return centerA - centerB || orderA.index - orderB.index;
    });
    const rows = [
      { generation: -3, label: 'Great-grandparents', people: greatGrandparentsRow, familyGroups: greatGrandparentGroups },
      { generation: -2, label: 'Grandparents', people: grandparentsRow },
      { generation: -1, label: 'Parents', people: parentsRow },
      { generation: 0, label: siblingIds.size ? 'Selected person, partners & siblings' : 'Selected person & partners', people: rowZero },
      { generation: 1, label: 'Children', people: childrenRow },
      { generation: 2, label: 'Grandchildren', people: grandchildrenRow }
    ];
    const visibleRows = rows.map((row) => {
      const people = [...row.people];
      if (!people.length && row.generation === 0) people.push(selected);
      return { ...row, people };
    }).filter((row) => row.people.length);
    const topGeneration = visibleRows[0].generation;
    const bottomGeneration = visibleRows.at(-1).generation;
    for (const row of visibleRows) {
      appendGeneration(elements.canvas, row.label, row.generation, row.people, row.generation === 0 ? (person) => siblingIds.has(person.id) ? 'Sibling' : '' : '', {
        up: row.generation === topGeneration,
        down: row.generation === bottomGeneration
      }, row.familyGroups, row.generation === 2 && row.people.length > 7);
      for (const person of row.people) nodeKeys.add(`${row.generation}|${person.id}`);
    }
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.classList.add('connector-layer');
    svg.setAttribute('aria-hidden', 'true');
    elements.canvas.prepend(svg);
    elements.generationLabel.textContent = `${visibleRows.length} GENERATIONS`;
    elements.graphSummary.textContent = `${allIds.size} PEOPLE IN VIEW · ${state.people.size.toLocaleString()} IN TREE`;
    requestAnimationFrame(() => drawConnectors(svg, nodeKeys, selected.id, partners));
  }

  // Parent-link colours are keyed by the parent couple, not the FAM record, so
  // children sharing the same two parents keep the same line colour even when
  // separate family records exist for them.
  function familyColorKey(familyId) {
    const family = state.families.get(familyId);
    const parents = family ? [family.husbandId, family.wifeId].filter(Boolean).sort().join('+') : '';
    return parents || `family:${familyId}`;
  }

  function drawConnectors(svg, nodeKeys, selectedId, partners) {
    const canvas = elements.canvas;
    const canvasRect = canvas.getBoundingClientRect();
    const zoom = Number.parseFloat(getComputedStyle(canvas).zoom) || 1;
    const width = Math.max(canvas.scrollWidth, canvas.clientWidth);
    const height = Math.max(canvas.scrollHeight, canvas.clientHeight);
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.replaceChildren();



    function cardFor(generation, id) {
      return elements.canvas.querySelector(`.person-card[data-generation="${generation}"][data-person-id="${CSS.escape(id)}"]`);
    }
    function point(card, side) {
      if (!card) return null;
      const rect = card.getBoundingClientRect();
      return {
        x: (rect.left - canvasRect.left + rect.width / 2) / zoom,
        y: (side === 'top' ? rect.top - canvasRect.top : rect.bottom - canvasRect.top) / zoom
      };
    }
    const familyColors = new Map();
    function appendPath(d, className, familyId, generation) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      path.setAttribute('class', className);
      if (className === 'parent-link') {
        // Same couple, same colour: colour follows the parent pair, not the
        // individual FAM record, so children of the same parents match.
        const groupKey = `${generation}:${familyColorKey(familyId)}`;
        if (!familyColors.has(groupKey)) {
          const hue = (familyColors.size * 137.508) % 360;
          familyColors.set(groupKey, `hsl(${hue.toFixed(1)} 62% 42%)`);
        }
        path.setAttribute('style', `stroke: ${familyColors.get(groupKey)}`);
        path.setAttribute('data-family-id', familyId);
        path.setAttribute('data-parent-generation', String(generation));
      }
      svg.append(path);
    }
    function rectPoint(card) {
      if (!card) return null;
      const rect = card.getBoundingClientRect();
      return {
        left: (rect.left - canvasRect.left) / zoom,
        right: (rect.right - canvasRect.left) / zoom,
        top: (rect.top - canvasRect.top) / zoom,
        bottom: (rect.bottom - canvasRect.top) / zoom,
        x: (rect.left - canvasRect.left + rect.width / 2) / zoom,
        y: (rect.top - canvasRect.top + rect.height / 2) / zoom
      };
    }
    function drawMarriage(first, second) {
      if (!first || !second) return;
      if (Math.abs(first.y - second.y) < 2) {
        const left = first.x < second.x ? first : second;
        const right = first.x < second.x ? second : first;
        appendPath(`M ${left.right} ${left.y} H ${right.left}`, 'marriage-link');
      } else if (Math.abs(first.x - second.x) < 2) {
        const upper = first.y < second.y ? first : second;
        const lower = first.y < second.y ? second : first;
        appendPath(`M ${upper.x} ${upper.bottom} V ${lower.top}`, 'marriage-link');
      } else {
        const left = first.x < second.x ? first : second;
        const right = first.x < second.x ? second : first;
        const junctionX = (left.right + right.left) / 2;
        appendPath(`M ${left.right} ${left.y} H ${junctionX} V ${right.y} H ${right.left}`, 'marriage-link');
      }
    }

    for (const [familyId, family] of state.families) {
      for (const generation of [-3, -2, -1, 0, 1, 2]) {
        const parentPoints = [family.husbandId, family.wifeId].filter(Boolean)
          .filter((parentId) => nodeKeys.has(`${generation}|${parentId}`))
          .map((parentId) => point(cardFor(generation, parentId), 'bottom'))
          .filter(Boolean);
        if (!parentPoints.length) continue;
        // One line from the couple's midpoint when both parents are shown.
        const couple = generation === -3
          ? elements.canvas.querySelector(`.ancestor-couple[data-family-id="${CSS.escape(familyId)}"]`) : null;
        const origin = couple ? point(couple, 'bottom') : {
          x: parentPoints.reduce((sum, item) => sum + item.x, 0) / parentPoints.length,
          y: Math.max(...parentPoints.map((item) => item.y))
        };
        for (const childId of family.childIds) {
          if (!nodeKeys.has(`${generation + 1}|${childId}`)) continue;
          const child = point(cardFor(generation + 1, childId), 'top');
          if (child) {
            const middle = (origin.y + child.y) / 2;
            appendPath(`M ${origin.x} ${origin.y} C ${origin.x} ${middle}, ${child.x} ${middle}, ${child.x} ${child.y}`, 'parent-link', familyId, generation);
          }
        }
        if (family.husbandId && family.wifeId) {
          const husband = family.husbandId && nodeKeys.has(`${generation}|${family.husbandId}`)
            ? rectPoint(cardFor(generation, family.husbandId)) : null;
          const wife = family.wifeId && nodeKeys.has(`${generation}|${family.wifeId}`)
            ? rectPoint(cardFor(generation, family.wifeId)) : null;
          if (husband && wife) drawMarriage(husband, wife);
        }
      }
    }
  }

  function renderRoster() {
    const searchTerms = normalizeDirectoryName(state.searchText.trim()).split(/\s+/).filter(Boolean);
    const matches = [...state.people.values()].filter((person) => {
      const name = normalizeDirectoryName(person.name);
      if (!searchTerms.every((term) => name.includes(term))) return false;
      if (state.surnameFilter.size && !state.surnameFilter.has(normalizeDirectoryName(person.surname || 'Unknown surname'))) return false;
      if (!matchesOccupationType(person, state.directoryFilters.occupationType)) return false;
      for (const [eventType, countryFilter, minFilter, maxFilter] of [
        ['BIRT', 'birthCountry', 'birthMin', 'birthMax'], ['DEAT', 'deathCountry', 'deathMin', 'deathMax']
      ]) {
        const event = person.events.find((item) => item.type === eventType);
        const country = countryFlagForPlace(event?.place || '')?.country || '';
        const year = Number(yearFrom(event?.date || '')) || null;
        const selectedCountry = state.directoryFilters[countryFilter];
        if (selectedCountry && country !== selectedCountry) return false;
        const rangePrefix = eventType === 'BIRT' ? 'birth' : 'death';
        const bounds = state.directoryYearBounds[rangePrefix];
        const rangeActive = bounds && (state.directoryFilters[minFilter] > bounds.min || state.directoryFilters[maxFilter] < bounds.max);
        if (rangeActive && (!year || year < state.directoryFilters[minFilter] || year > state.directoryFilters[maxFilter])) return false;
      }
      return true;
    }).sort((a, b) => {
      const surnameOrder = (a.surname || '').localeCompare(b.surname || '', undefined, { sensitivity: 'base' });
      return surnameOrder || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
    elements.peopleList.replaceChildren();
    state.directoryMatches = matches;
    elements.visibleCount.textContent = matches.length.toLocaleString();
    elements.clearSurnameFilter.hidden = !state.surnameFilter.size;
    refreshMapView();
    if (!matches.length) {
      const empty = document.createElement('div');
      empty.className = 'list-empty';
      empty.textContent = state.people.size ? 'No people match these filters.' : 'Open a GEDCOM to see people here.';
      elements.peopleList.append(empty);
      return;
    }
    const fragment = document.createDocumentFragment();
    const groups = new Map();
    for (const person of matches) {
      const surname = person.surname || 'Unknown surname';
      const surnameKey = normalizeDirectoryName(surname);
      if (!groups.has(surnameKey)) groups.set(surnameKey, { surname, people: [] });
      groups.get(surnameKey).people.push(person);
    }
    for (const [surnameKey, { surname, people }] of groups) {
      const group = document.createElement('section');
      group.className = 'surname-group';
      const expanded = state.expandedSurnames.has(surnameKey) || searchTerms.length > 0;
      const header = document.createElement('div');
      header.className = 'surname-group-header';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.className = 'surname-group-check';
      check.dataset.surnameFilter = surnameKey;
      check.checked = state.surnameFilter.has(surnameKey);
      check.title = `Show only people with the surname ${surname}`;
      check.setAttribute('aria-label', `Show only ${surname}`);
      const toggle = makeButton('', 'surname-group-toggle');
      toggle.dataset.surnameToggle = surnameKey;
      toggle.setAttribute('aria-expanded', String(expanded));
      const indicator = document.createElement('span');
      indicator.className = 'surname-group-indicator';
      indicator.textContent = expanded ? '−' : '+';
      const label = document.createElement('span');
      label.className = 'surname-group-name';
      label.textContent = surname;
      const count = document.createElement('span');
      count.className = 'surname-group-count';
      count.textContent = String(people.length);
      toggle.append(indicator, label, count);
      header.append(check, toggle);
      group.append(header);
      const groupedPeople = document.createElement('div');
      groupedPeople.className = 'surname-group-people';
      groupedPeople.hidden = !expanded;
      for (const person of people) {
        const button = makeButton('', 'person-list-button');
        button.dataset.personId = person.id;
        button.setAttribute('aria-current', String(person.id === state.selectedId));
        const avatar = document.createElement('span');
        avatar.className = `roster-avatar${person.sex === 'F' ? ' female' : person.sex ? '' : ' unknown'}`;
        avatar.textContent = initials(person.name);
        const name = document.createElement('span');
        name.className = 'roster-name';
        name.textContent = person.name;
        if (typeof isFavourite === 'function' && isFavourite(person.id)) {
          button.classList.add('is-favourite');
          const heart = document.createElement('span');
          heart.className = 'roster-favourite';
          heart.setAttribute('aria-label', 'Favourite');
          heart.title = 'Favourite';
          heart.append(createButtonIcon('heart'));
          name.append(heart);
        }
        const dates = document.createElement('span');
        dates.className = 'roster-years';
        dates.textContent = lifespan(person).replace(' — ', '–');
        button.append(avatar, name, dates);
        groupedPeople.append(button);
      }
      group.append(groupedPeople);
      fragment.append(group);
    }
    elements.peopleList.append(fragment);
  }

  function countryOptionsFor(eventType) {
    return [...new Set([...state.people.values()].map((person) => {
      const place = person.events.find((event) => event.type === eventType)?.place || '';
      return countryFlagForPlace(place)?.country || '';
    }).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  }

  function yearsFor(eventType) {
    return [...new Set([...state.people.values()].map((person) => {
      const year = Number(yearFrom(person.events.find((event) => event.type === eventType)?.date || ''));
      return year || null;
    }).filter(Boolean))].sort((a, b) => a - b);
  }

  function populateCountryFilter(select, eventType) {
    const selected = select.value;
    select.replaceChildren(new Option('All countries', ''));
    for (const country of countryOptionsFor(eventType)) select.add(new Option(country, country));
    select.disabled = !state.people.size;
    select.value = [...select.options].some((option) => option.value === selected) ? selected : '';
    state.directoryFilters[eventType === 'BIRT' ? 'birthCountry' : 'deathCountry'] = select.value;
  }

  function updateYearFilterLabel(prefix) {
    const min = state.directoryFilters[`${prefix}Min`];
    const max = state.directoryFilters[`${prefix}Max`];
    const years = yearsFor(prefix === 'birth' ? 'BIRT' : 'DEAT');
    elements[`${prefix}YearLabel`].textContent = min === years[0] && max === years.at(-1) ? 'All years' : `${min}–${max}`;
  }

  function handleYearFilterInput(prefix, changedEdge) {
    const minInput = elements[`${prefix}YearMin`];
    const maxInput = elements[`${prefix}YearMax`];
    let min = Number(minInput.value);
    let max = Number(maxInput.value);
    if (min > max) {
      if (changedEdge === 'min') max = min;
      else min = max;
    }
    minInput.value = String(min);
    maxInput.value = String(max);
    state.directoryFilters[`${prefix}Min`] = min;
    state.directoryFilters[`${prefix}Max`] = max;
    updateYearFilterLabel(prefix);
    renderRoster();
  }

  function setupYearFilter(eventType) {
    const prefix = eventType === 'BIRT' ? 'birth' : 'death';
    const minInput = elements[`${prefix}YearMin`];
    const maxInput = elements[`${prefix}YearMax`];
    const years = yearsFor(eventType);
    if (!years.length) {
      state.directoryYearBounds[prefix] = null;
      minInput.disabled = true;
      maxInput.disabled = true;
      state.directoryFilters[`${prefix}Min`] = null;
      state.directoryFilters[`${prefix}Max`] = null;
      elements[`${prefix}YearLabel`].textContent = 'No years recorded';
      return;
    }
    const min = years[0];
    const max = years.at(-1);
    state.directoryYearBounds[prefix] = { min, max };
    minInput.min = maxInput.min = String(min);
    minInput.max = maxInput.max = String(max);
    if (state.directoryFilters[`${prefix}Min`] === null) state.directoryFilters[`${prefix}Min`] = min;
    if (state.directoryFilters[`${prefix}Max`] === null) state.directoryFilters[`${prefix}Max`] = max;
    state.directoryFilters[`${prefix}Min`] = Math.max(min, Math.min(max, state.directoryFilters[`${prefix}Min`]));
    state.directoryFilters[`${prefix}Max`] = Math.max(state.directoryFilters[`${prefix}Min`], Math.min(max, state.directoryFilters[`${prefix}Max`]));
    minInput.value = String(state.directoryFilters[`${prefix}Min`]);
    maxInput.value = String(state.directoryFilters[`${prefix}Max`]);
    minInput.disabled = false;
    maxInput.disabled = false;
    updateYearFilterLabel(prefix);
  }

  function refreshDirectoryFilters(reset = false) {
    if (reset) {
      state.directoryFilters = { birthCountry: '', deathCountry: '', occupationType: '', birthMin: null, birthMax: null, deathMin: null, deathMax: null };
      state.expandedSurnames.clear();
      state.surnameFilter.clear();
      elements.birthCountryFilter.value = '';
      elements.deathCountryFilter.value = '';
      elements.occupationTypeFilter.value = '';
    }
    populateCountryFilter(elements.birthCountryFilter, 'BIRT');
    populateCountryFilter(elements.deathCountryFilter, 'DEAT');
    populateOccupationFilter();
    setupYearFilter('BIRT');
    setupYearFilter('DEAT');
  }

  function section(title, options = {}) {
    const { collapsible = true } = options;
    const wrapper = document.createElement('section');
    wrapper.className = 'detail-section';
    const heading = document.createElement('button');
    heading.type = 'button';
    heading.className = 'detail-section-title';
    const label = document.createElement('span');
    label.className = 'detail-section-label';
    label.textContent = title;
    const body = document.createElement('div');
    body.className = 'detail-section-body';
    if (collapsible) {
      const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      chevron.setAttribute('viewBox', '0 0 24 24');
      chevron.setAttribute('aria-hidden', 'true');
      chevron.setAttribute('class', 'detail-section-chevron');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', 'M6 9l6 6 6-6');
      path.setAttribute('fill', 'none');
      chevron.append(path);
      heading.append(chevron, label);
      heading.setAttribute('aria-expanded', 'true');
      heading.addEventListener('click', () => {
        const collapsed = wrapper.classList.toggle('is-collapsed');
        heading.setAttribute('aria-expanded', String(!collapsed));
        body.hidden = collapsed;
      });
      wrapper.append(heading, body);
      return { wrapper, body };
    }
    heading.append(label);
    wrapper.append(heading, body);
    return { wrapper, body };
  }

  const relationGroupTypes = { Parents: 'PARENT', Siblings: 'SIBLING', 'Partners / spouses': 'PARTNER', Children: 'CHILD' };
  const relationAddTitles = { PARENT: 'Add a parent', SIBLING: 'Add a sibling', PARTNER: 'Add a partner', CHILD: 'Add a child' };

  function addRelationGroup(parent, label, items) {
    const group = document.createElement('div');
    group.className = 'relation-group';
    const heading = document.createElement('div');
    heading.className = 'relation-label';
    heading.textContent = label;
    const list = document.createElement('div');
    list.className = 'relation-list';
    const groupType = relationGroupTypes[label];
    if (!items.length) {
      const empty = makeButton('Not recorded', 'relation-button empty relation-add');
      empty.dataset.addRelation = groupType;
      empty.title = `${relationAddTitles[groupType]} (not recorded)`;
      list.append(empty);
    } else {
      for (const item of items) {
        if (!item.id) {
          const unknown = makeButton(item.label, 'relation-button empty relation-add');
          unknown.dataset.addRelation = groupType;
          if (item.familyId) unknown.dataset.parentFamilyId = item.familyId;
          if (item.parentRole) unknown.dataset.parentRole = item.parentRole;
          unknown.title = item.parentRole
            ? `Add the missing ${item.parentRole === 'HUSB' ? 'father' : 'mother'}: create a new person or select an existing person`
            : relationAddTitles[groupType];
          list.append(unknown);
          continue;
        }
        const wrapper = document.createElement('span');
        wrapper.className = 'relation-item';
        const button = makeButton(item.label, 'relation-button');
        button.dataset.personId = item.id;
        if (item.detail) {
          const detail = document.createElement('span');
          detail.className = 'relation-detail';
          detail.textContent = item.detail;
          button.append(detail);
        }
        wrapper.append(button);
        if (item.familyId) {
          const edit = makeButton('✎', 'relation-edit');
          edit.dataset.editRelationship = groupType;
          edit.dataset.familyId = item.familyId;
          edit.dataset.otherId = item.id;
          edit.title = `Edit relationship with ${item.label}`;
          edit.setAttribute('aria-label', edit.title);
          wrapper.append(edit);
        }
        list.append(wrapper);
      }
    }
    group.append(heading, list);
    parent.append(group);
  }

  function relationshipGroups(person) {
    const parentFamilies = person.parentFamilyIds.map((id) => state.families.get(id)).filter(Boolean);
    const parents = [];
    const siblings = siblingFamiliesOf(person.id);
    for (const family of parentFamilies) {
      const present = [family.husbandId, family.wifeId].filter(Boolean);
      for (const id of present) if (state.people.has(id)) parents.push({ id, label: personName(id), familyId: family.id });
      for (const [parentRole, id] of [['HUSB', family.husbandId], ['WIFE', family.wifeId]]) {
        if (!id) parents.push({ id: '', label: 'Parent not identified', familyId: family.id, parentRole });
      }
    }
    const partners = partnersOf(person.id).map(({ id, family }) => ({
      id, label: personName(id), familyId: family.id
    }));
    const children = [];
    for (const familyId of person.spouseFamilyIds) {
      const family = state.families.get(familyId);
      if (!family) continue;
      for (const id of family.childIds) {
        if (state.people.has(id) && !children.some((child) => child.id === id)) children.push({ id, label: personName(id), familyId: family.id });
      }
    }
    return [
      ['Parents', parents], ['Siblings', [...siblings].map(([id, familyId]) => ({ id, label: personName(id), familyId }))],
      ['Partners / spouses', partners], ['Children', children]
    ];
  }

  function eventTitle(event) {
    if (event.type === 'EVEN' && event.detail) return cleanEventDisplayText(event.detail);
    return cleanEventDisplayText(eventNames[event.type] || event.type);
  }

  // Marriages live in FAM records, so they are gathered from the person's spouse families.
  let personFamilyIndex = new Map();
  let indexedFamilyMap = null;

  function familiesForPerson(person) {
    if (indexedFamilyMap !== state.families) {
      personFamilyIndex = new Map();
      for (const family of state.families.values()) {
        for (const id of new Set([family.husbandId, family.wifeId].filter(Boolean))) {
          if (!personFamilyIndex.has(id)) personFamilyIndex.set(id, []);
          personFamilyIndex.get(id).push(family);
        }
      }
      indexedFamilyMap = state.families;
    }
    return personFamilyIndex.get(person.id) || [];
  }

  function marriageEventsFor(person) {
    const result = [];
    for (const family of familiesForPerson(person)) {
      const spouseId = family.husbandId === person.id ? family.wifeId : family.husbandId;
      const spouse = spouseId && state.people.has(spouseId) ? personName(spouseId) : '';
      for (const familyEvent of [family.marriage, family.divorce]) {
        if (!familyEvent) continue;
        result.push({
          ...familyEvent, ordinal: -1, familyId: family.id, spouseId,
          value: [spouse, familyEvent.detail && `(${familyEvent.detail})`].filter(Boolean).join(' ')
        });
      }
    }
    return result;
  }

  function renderEventMedia(lifeEvent, { imageGallery = false } = {}) {
    const paths = lifeEvent.mediaPaths || [];
    if (!paths.length) return null;
    const visibleLimit = 4;
    const wrapper = document.createElement('div');
    wrapper.className = 'event-media';
    const label = document.createElement('span');
    label.className = 'event-media-label';
    label.textContent = `📎 ${paths.length} linked media`;
    wrapper.append(label);
    if (!state.mediaIndex) return wrapper;

    const strip = document.createElement('div');
    strip.className = 'event-media-strip';
    const items = [];
    let missing = 0;
    const gallery = imageGallery ? paths.map((path) => ({ path, file: resolveMediaFile(path) }))
      .filter(({ file }) => file && isImageFile(file) && isRenderableImage(file.name)) : [];
    for (const path of paths) {
      const file = resolveMediaFile(path);
      if (!file) { missing += 1; continue; }
      const link = document.createElement('a');
      link.href = mediaUrl(file);
      link.target = '_blank';
      link.rel = 'noopener';
      link.title = file.name;
      if (isImageFile(file)) {
        link.className = 'event-media-thumb';
        const image = document.createElement('img');
        image.src = mediaUrl(file);
        image.alt = file.name;
        image.loading = 'lazy';
        link.append(image);
        const index = gallery.findIndex((entry) => entry.path === path);
        if (index >= 0) link.addEventListener('click', (event) => {
          event.preventDefault();
          openAttachmentPreview({ ...gallery[index], gallery, galleryIndex: index });
        });
      } else {
        link.className = 'event-media-file';
        link.textContent = file.name;
      }
      link.hidden = items.length >= visibleLimit;
      items.push(link);
      strip.append(link);
    }
    if (items.length) wrapper.append(strip);
    if (items.length > visibleLimit) {
      const more = makeButton(`+${items.length - visibleLimit} more`, 'event-media-more');
      more.setAttribute('aria-expanded', 'false');
      more.addEventListener('click', () => {
        const expanded = more.getAttribute('aria-expanded') !== 'true';
        items.slice(visibleLimit).forEach((item) => { item.hidden = !expanded; });
        more.setAttribute('aria-expanded', String(expanded));
        more.textContent = expanded ? 'Show less' : `+${items.length - visibleLimit} more`;
      });
      strip.append(more);
    }
    if (missing) {
      const note = document.createElement('span');
      note.className = 'event-media-missing';
      note.textContent = `${missing} not found in media folder`;
      wrapper.append(note);
    }
    return wrapper;
  }

  // --- Map links for place fields -------------------------------------------
  // Every life event with a recorded place gets a small 📍 button beside the
  // place name. Clicking it opens the location on a map site in a new tab.
  // Providers can be switched in Settings; Google Maps is the default.
  const mapProviders = {
    google: {
      label: 'Google Maps',
      url: (place) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`,
    },
    osm: {
      label: 'OpenStreetMap',
      url: (place) => `https://www.openstreetmap.org/search?query=${encodeURIComponent(place)}`,
    },
    bing: {
      label: 'Bing Maps',
      url: (place) => `https://www.bing.com/maps?q=${encodeURIComponent(place)}`,
    },
    mapquest: {
      label: 'MapQuest',
      url: (place) => `https://www.mapquest.com/search/results?query=${encodeURIComponent(place)}`,
    }
  };
  const mapProviderStorageKey = 'kinship-atlas:map-provider';

  function preferredMapProvider() {
    try {
      const saved = localStorage.getItem(mapProviderStorageKey);
      if (saved && mapProviders[saved]) return saved;
    } catch { }
    return 'google';
  }

  function setPreferredMapProvider(provider) {
    if (!mapProviders[provider]) return;
    try { localStorage.setItem(mapProviderStorageKey, provider); } catch { }
  }

  // After the provider changes, every rendered place button names the new site.
  function refreshMapProviderLabels() {
    const label = mapProviders[preferredMapProvider()].label;
    for (const button of document.querySelectorAll('.event-place-map[data-map-place]')) {
      button.title = `Show "${button.dataset.mapPlace}" on ${label}${button.dataset.mapNote || ''}`;
      button.setAttribute('aria-label', button.title);
    }
  }

  // Opens a place on the map site. A right-click / long-press (contextmenu) or
  // Shift+click offers the other provider instead of just following the saved
  // preference.
  function openLocationOnMap(place) {
    const provider = preferredMapProvider();
    const target = mapProviders[provider].url(place);
    const opened = window.open(target, '_blank', 'noopener');
    if (!opened) showToast('The browser blocked the new tab. Allow pop-ups for this page and try again.');
  }

  // The 📍 button itself. When the place is empty the button is not offered.
  // The Historical Gazetteer resolves the recorded place first, so historic
  // spellings (Königsberg, Danzig, Breslau…) open the modern location
  // (Kaliningrad, Gdansk, Wroclaw) that actually exists on today's maps.
  // Region-level places (East Prussia, Co. Clare) keep their historic text.
  // The resolve call is one map read after the first lookup, so this is cheap.
  function makePlaceMapButton(place, className = 'event-place-map') {
    const clean = cleanEventDisplayText(place);
    if (!clean) return null;
    const button = makeButton('', className);
    button.type = 'button';
    const resolved = window.KinshipHistoricalGazetteer?.resolve?.(clean) || null;
    // A town hit with a modern name replaces the historic text (Königsberg →
    // Kaliningrad, Russia). Region hits keep the historic text: a region
    // centroid is not the place the record named, and the historic spelling is
    // the searchable one on the map site.
    const isTownHit = resolved && resolved.precision !== 'region'
      && (resolved.label || '') !== (resolved.historicalName || '');
    const mapPlace = isTownHit
      ? [resolved.label, resolved.country].filter(Boolean).join(', ')
      : clean;
    const historicalNote = isTownHit
      ? ` (recorded as ${resolved.historicalName} — now ${resolved.label})`
      : '';
    button.title = `Show "${mapPlace}" on ${mapProviders[preferredMapProvider()].label}${historicalNote}`;
    button.setAttribute('aria-label', button.title);
    // Kept so changing Select Map Provider can refresh the tooltip without
    // re-rendering the person.
    button.dataset.mapPlace = mapPlace;
    button.dataset.mapNote = historicalNote;
    setButtonContent(button, 'mapPin', '');
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      openLocationOnMap(mapPlace);
    });
    return button;
  }

  let showHistoricalLifeEvents = true;
  let showRelationshipLifeEvents = true;
  let showFamilyLifeEvents = true;

  function renderEvents(person) {
    const events = [...person.events, ...marriageEventsFor(person)].map((event) => {
      const range = analyticsDateRange(event.date);
      const year = Number(yearFrom(event.date));
      return { event, sortDate: range && Number.isFinite(range.from) ? range.from : year ? Date.UTC(year, 0, 1) : Infinity };
    });
    const eventSection = section('Life events');
    const toggles = document.createElement('div');
    toggles.className = 'life-event-toggles';
    const addToggle = (text, className, checked, update) => {
      const label = document.createElement('label');
      label.className = `siblings-toggle ${className}`;
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('role', 'switch');
      input.checked = checked;
      input.addEventListener('change', () => {
        update(input.checked);
        renderDetails();
        document.querySelector(`.${className} input`)?.focus();
      });
      const caption = document.createElement('span');
      caption.textContent = text;
      const status = document.createElement('span');
      status.className = 'siblings-toggle-state';
      status.setAttribute('aria-hidden', 'true');
      label.append(input, caption, status);
      toggles.append(label);
    };
    addToggle('Historical Events', 'historical-events-toggle', showHistoricalLifeEvents, (checked) => { showHistoricalLifeEvents = checked; });
    addToggle('Relationship Events', 'relationship-events-toggle', showRelationshipLifeEvents, (checked) => { showRelationshipLifeEvents = checked; });
    addToggle('Family Events', 'family-events-toggle', showFamilyLifeEvents, (checked) => { showFamilyLifeEvents = checked; });
    eventSection.body.append(toggles);
    if (showRelationshipLifeEvents) {
      for (const relationship of timelineRelationshipEvents(person)) events.push({ relationship, sortDate: relationship.sortDate });
    }
    if (showFamilyLifeEvents && typeof familyEventsFor === 'function') {
      try {
        const shared = familyEventsFor(person.id);
        for (const entry of shared.slice(0, 100)) events.push({ sharedFamily: entry, sortDate: timelineDate(entry.event.startDate, true).range?.from ?? Infinity });
        if (shared.length > 100) eventSection.body.append(familyEventButton(`View all ${shared.length} Family Events`, () => openFamilyEventReport(person.id, 'Timeline')));
      } catch (error) {
        console.error('Family life events could not be read.', error);
        eventSection.body.append(familyEventNode('p', 'form-error', error.message));
      }
    }
    if (showHistoricalLifeEvents) {
      try {
        for (const historical of historicalRelevantTimeline(person)) events.push({ historical, sortDate: Date.parse(historical.date) });
      } catch (error) {
        console.error('Historical life events could not be read.', error);
        const message = document.createElement('p');
        message.className = 'form-error';
        message.textContent = 'Historical events could not be read.';
        eventSection.body.append(message);
      }
    }
    events.sort((a, b) => a.sortDate - b.sortDate);
    if (!events.length) {
      const empty = document.createElement('div');
      empty.className = 'event-detail';
      empty.textContent = 'No events recorded.';
      eventSection.body.append(empty);
    } else {
      const list = document.createElement('div');
      list.className = 'event-list';
      for (const row of events) {
        if (row.relationship) {
          const item = document.createElement('div');
          item.className = 'event-item relationship-life-event';
          const icon = document.createElement('span');
          icon.className = 'event-icon';
          icon.append(createButtonIcon(row.relationship.event.type === 'BIRT' ? 'birth' : 'death'));
          const marker = document.createElement('span');
          marker.className = 'event-marker other';
          const body = document.createElement('span');
          const label = document.createElement('span');
          label.className = 'event-label';
          label.textContent = row.relationship.title;
          const detail = document.createElement('span');
          detail.className = 'event-detail';
          detail.textContent = [row.relationship.event.date, row.relationship.event.place].filter(Boolean).join(' — ');
          body.append(label, detail);
          item.append(icon, marker, body);
          list.append(item);
          continue;
        }
        if (row.sharedFamily) {
          list.append(familyEventCard(row.sharedFamily.event));
          continue;
        }
        if (row.historical) {
          const historical = row.historical;
          const item = document.createElement('button');
          item.type = 'button';
          item.className = 'event-item historical-life-event';
          item.title = 'View historical event details';
          item.addEventListener('click', () => openHistoricalEventDetails(historical.event.id));
          const icon = document.createElement('span');
          icon.className = 'event-icon';
          icon.append(createButtonIcon('book'));
          const marker = document.createElement('span');
          marker.className = 'event-marker other';
          const body = document.createElement('span');
          const label = document.createElement('span');
          label.className = 'event-label';
          label.textContent = `${historical.event.title} — ${historical.boundary}`;
          const detail = document.createElement('span');
          detail.className = 'event-detail';
          detail.textContent = historical.date;
          body.append(label, detail);
          if (historical.event.primaryImage) {
            const file = resolveMediaFile(historical.event.primaryImage);
            if (file && isImageFile(file)) {
              const thumbnail = document.createElement('span');
              thumbnail.className = 'event-media-thumb';
              const image = document.createElement('img');
              image.src = mediaUrl(file);
              image.alt = `Primary card image: ${file.name}`;
              image.loading = 'lazy';
              image.addEventListener('error', () => {
                const missing = document.createElement('span');
                missing.className = 'event-media-missing';
                missing.textContent = 'Primary card image could not be loaded.';
                thumbnail.replaceWith(missing);
              });
              thumbnail.append(image);
              body.append(thumbnail);
            } else {
              const missing = document.createElement('span');
              missing.className = 'event-media-missing';
              missing.textContent = 'Primary card image unavailable in the selected media folder.';
              body.append(missing);
            }
          }
          item.append(icon, marker, body);
          list.append(item);
          continue;
        }
        const event = row.event;
        const item = document.createElement('div');
        item.className = 'event-item';
        if (event.ordinal >= 0 || event.familyId) {
          item.classList.add('event-item-editable');
          if (event.familyId) { item.dataset.familyId = event.familyId; item.dataset.familyEvent = event.type; }
          else item.dataset.eventOrdinal = String(event.ordinal);
          item.tabIndex = 0;
          item.setAttribute('role', 'button');
          item.title = 'Click to edit this event';
        }
        // Create icon for the event type
        const icon = document.createElement('span');
        icon.className = 'event-icon';
        
        // Map event types to appropriate SVG icons from buttonIcons
        const eventIconMap = {
          BIRT: 'birth',
          DEAT: 'death',
          BAPM: 'religion',
          CHR: 'religion',
          CHRA: 'religion',
          BURI: 'burial',
          CREM: 'burial',
          ADOP: 'userPlus',
          BARM: 'religion',
          BASM: 'religion',
          BLES: 'religion',
          CONF: 'religion',
          FCOM: 'religion',
          ORDN: 'religion',
          CENS: 'census',
          GRAD: 'education',
          RETI: 'occupation',
          PROB: 'document',
          WILL: 'document',
          SSN: 'document',
          RESI: 'residence',
          IMMI: 'immigration',
          EMIG: 'emigration',
          NATU: 'immigration',
          MARR: 'marriage',
          DIV: 'targetClear',
          OCCU: 'occupation',
          EMPLOYMENT: 'occupation',
          MEMBERSHIP: 'membership',
          PROPERTY: 'residence',
          POLICE: 'document',
          NAME: 'nameEvent',
          OBIT: 'dove',
          EDUC: 'education',
          MILT: 'military',
          AWARD: 'award',
          TRAVEL: 'travel',
          RELI: 'religion',
          EVEN: 'calendarPlus'
        };
        // Typed EVEN records (e.g. TYPE Arrival / Departure) reuse the icon of their resolved type config.
        const evenConfig = event.type === 'EVEN' ? lifeEventConfigFor(event) : null;
        const iconType = eventIconMap[evenConfig && !evenConfig.custom ? evenConfig.key : event.type] || 'calendarPlus';
        
        // Create the SVG icon using existing createButtonIcon function
        const svg = createButtonIcon(iconType);
        icon.appendChild(svg);
        
        const marker = document.createElement('span');
        marker.className = `event-marker ${event.type === 'RESI' ? 'residence' : event.type === 'OCCU' ? 'occupation' : ['BIRT', 'DEAT'].includes(event.type) ? '' : 'other'}`;
        const body = document.createElement('div');
        const label = document.createElement('div');
        label.className = 'event-label';
        label.textContent = eventTitle(event);
        const detail = document.createElement('div');
        detail.className = 'event-detail';
        const noteText = event.notes.map(cleanEventDisplayText).filter(Boolean).join(' · ');
        const noteCharacters = Array.from(noteText);
        const notePreview = noteCharacters.length > 60 ? `${noteCharacters.slice(0, 60).join('')}…` : noteText;
        const nonPlaceParts = [event.date, event.religion, evenConfig?.titled ? event.title : '', event.value, notePreview].map(cleanEventDisplayText).filter(Boolean);
        const places = (evenConfig?.key === 'TRAVEL'
          ? [['Departure', event.departure], ['Arrival', event.place]]
          : [['', event.place]])
          .map(([label, place]) => ({ label, place: cleanEventDisplayText(place) })).filter(({ place }) => place);
        if (places.length) {
          for (const [index, { label, place }] of places.entries()) {
            // The place gets its own line with a 📍 button that opens it on a map.
            const placeRow = document.createElement('span');
            placeRow.className = 'event-place-row';
            const placeText = document.createElement('span');
            placeText.textContent = label ? `${label}: ${place}` : place;
            placeRow.append(placeText);
            const mapButton = makePlaceMapButton(place, 'event-place-map');
            if (mapButton) placeRow.append(mapButton);
            // A notable event shows a star to the right of the map icon, so the
            // person record makes it visible without opening the Research Centre.
            if (event.notable && index === places.length - 1) {
              const star = document.createElement('span');
              star.className = 'event-notable-star';
              star.textContent = '★';
              star.title = 'Notable Event';
              star.setAttribute('aria-label', 'Notable Event');
              placeRow.append(star);
            }
            detail.append(placeRow);
          }
          if (nonPlaceParts.length) {
            const rest = document.createElement('span');
            rest.className = 'event-detail-rest';
            rest.textContent = nonPlaceParts.join(' · ');
            detail.append(rest);
          }
        } else {
          const rest = document.createElement('span');
          rest.textContent = nonPlaceParts.join(' · ') || 'Details not recorded';
          if (event.notable) {
            const star = document.createElement('span');
            star.className = 'event-notable-star';
            star.textContent = '★';
            star.title = 'Notable Event';
            star.setAttribute('aria-label', 'Notable Event');
            rest.append(' ', star);
          }
          detail.append(rest);
        }
        body.append(label, detail);
        const eventMedia = renderEventMedia(event);
        if (eventMedia) body.append(eventMedia);
        item.append(icon, marker, body);
        list.append(item);
      }
      eventSection.body.append(list);
    }
    return eventSection.wrapper;
  }

  function renderKinship(person) {
    const primary = state.people.get(state.primaryPersonId);
    if (!primary) return null;
    const kinSection = section('Relationship to primary person');
    const summary = document.createElement('p');
    summary.className = 'kinship-summary';
    if (primary.id === person.id) {
      summary.textContent = `${person.name} is the primary person.`;
      kinSection.body.append(summary);
      return kinSection.wrapper;
    }
    const graph = kinshipGraph();
    const result = describeKinship(graph, primary.id, person.id);
    if (result.term) {
      const term = document.createElement('strong');
      term.className = 'kinship-term';
      term.textContent = result.term;
      summary.append(`${person.name} is ${primary.name}'s `, term, '.');
    } else {
      summary.textContent = `${person.name} is not a blood relative or close in-law of ${primary.name} in the recorded tree.`;
    }
    kinSection.body.append(summary);

    const addPeople = (label, ids) => {
      const group = document.createElement('div');
      group.className = 'relation-group';
      const heading = document.createElement('div');
      heading.className = 'relation-label';
      heading.textContent = label;
      const list = document.createElement('div');
      list.className = 'relation-list';
      for (const id of ids) {
        const button = makeButton(personName(id), 'relation-button');
        button.dataset.personId = id;
        list.append(button);
      }
      group.append(heading, list);
      kinSection.body.append(group);
    };
    if (result.ancestors?.length) addPeople(result.ancestors.length === 1 ? 'Closest common ancestor' : 'Closest common ancestors', result.ancestors);
    if (result.via) addPeople('Connected through', [result.via]);

    const path = kinshipPath(graph, primary.id, person.id);
    if (!path) {
      const none = document.createElement('div');
      none.className = 'event-detail';
      none.textContent = `No recorded family links connect ${person.name} to ${primary.name}.`;
      kinSection.body.append(none);
    } else {
      const group = document.createElement('div');
      group.className = 'relation-group';
      const heading = document.createElement('div');
      heading.className = 'relation-label';
      heading.textContent = `Recorded path (${path.length} link${path.length === 1 ? '' : 's'})`;
      const list = document.createElement('div');
      list.className = 'kinship-path';
      const start = makeButton(primary.name, 'relation-button');
      start.dataset.personId = primary.id;
      list.append(start);
      for (const step of path) {
        const sex = state.people.get(step.id)?.sex;
        const label = document.createElement('span');
        label.className = 'kinship-step';
        label.textContent = `→ ${step.type === 'parent' ? genderedTerm(sex, 'father', 'mother', 'parent')
          : step.type === 'child' ? genderedTerm(sex, 'son', 'daughter', 'child') : 'spouse/partner'}`;
        const button = makeButton(personName(step.id), 'relation-button');
        button.dataset.personId = step.id;
        list.append(label, button);
      }
      group.append(heading, list);
      kinSection.body.append(group);
    }
    const note = document.createElement('div');
    note.className = 'event-source';
    note.textContent = 'Calculated from relationships recorded in this GEDCOM; confirm against sources before relying on it.';
    kinSection.body.append(note);
    return kinSection.wrapper;
  }

  function primaryPersonStorageKey() {
    return state.fileName ? `kinship-atlas:primary-person:v1:${state.fileName}` : '';
  }

  function loadPrimaryPerson() {
    state.primaryPersonId = '';
    try {
      const saved = readSelection(primaryPersonStorageKey());
      if (saved?.id && state.people.has(saved.id)) state.primaryPersonId = saved.id;
    } catch { }
    syncPrimaryPersonBar();
  }

  function syncPrimaryPersonBar() {
    const primary = state.people.get(state.primaryPersonId);
    elements.primaryPersonBar.hidden = !primary;
    elements.primaryPersonName.textContent = primary ? primary.name : '';
    elements.primaryPersonName.title = primary ? primary.name : '';
    elements.primaryHomeButton.setAttribute('aria-current', String(Boolean(primary) && primary.id === state.selectedId));
  }

  function showPrimaryPersonRelationshipMap() {
    if (!state.people.has(state.primaryPersonId)) return;
    // The Home Person button is in the top bar, which stays visible over the
    // full-page views. Each of those hides the whole app shell, so leaving it
    // open would show the tree behind a page that is still covering it.
    if (favouritesModeIsOn()) setFavouritesMode(false);
    if (researchCentreModeIsOn()) setResearchCentreMode(false);
    if (state.mediaLibraryMode) setMediaLibraryMode(false);
    if (state.reportsMode) setReportsMode(false);
    if (state.treeMaintenanceMode) setTreeMaintenanceMode(false);
    setAdministrationMode(false);
    if (state.pedigreeMode) setPedigreeMode(false);
    if (state.mapMode) setMapMode(false);
    setFocus(state.primaryPersonId);
  }

  function togglePrimaryPerson(personId) {
    const person = state.people.get(personId);
    if (!person) return;
    const clearing = state.primaryPersonId === personId;
    state.primaryPersonId = clearing ? '' : personId;
    const saved = storeSelection(primaryPersonStorageKey(), clearing ? null : { id: person.id, name: person.name });
    syncPrimaryPersonBar();
    renderDetails();
    refreshMapView();
    const suffix = saved ? '' : ' This browser could not remember it after closing.';
    showToast(clearing ? `Primary person cleared.${suffix}` : `${person.name} is now the primary person.${suffix}`);
  }

  function showCardImageChoices() {
    const mediaSection = elements.details.querySelector('.detail-media-section');
    if (!mediaSection) return;
    const showMore = mediaSection.querySelector('.media-show-more');
    if (showMore && showMore.getAttribute('aria-expanded') !== 'true') showMore.click();
    mediaSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    mediaSection.classList.remove('is-choosing-card-image');
    void mediaSection.offsetWidth;
    mediaSection.classList.add('is-choosing-card-image');
    mediaSection.addEventListener('animationend', () => mediaSection.classList.remove('is-choosing-card-image'), { once: true });
    const current = mediaSection.querySelector('.media-primary-button.is-primary') || mediaSection.querySelector('.media-primary-button');
    current?.focus({ preventScroll: true });
    showToast('Select ☆ on an image to make it the card image.');
  }



  // --- Hero image reframing -------------------------------------------------
  // Stores how the card image sits inside its square frame, per person, in
  // browser storage and the helper-backed selections file.
  function heroFrameStorageKey(personId) {
    return `kinship-atlas:hero-frame:${personId}`;
  }

  function loadHeroFrameState(personId, fileName) {
    const saved = readSelection(heroFrameStorageKey(personId));
    // Callers pass either the file's name or the File object; a File serialises
    // to {} in JSON, so the stored side is always the name string.
    const wanted = typeof fileName === 'string' ? fileName : fileName?.name;
    // Older entries stored the File object itself, which serialises to {} in
    // JSON; those match any file so the framing still shows rather than vanishing.
    const savedFile = typeof saved?.file === 'string' ? saved.file : saved?.file?.name;
    if (saved && (!savedFile || savedFile === wanted) && typeof saved.scale === 'number') return saved;
    return null;
  }

  function saveHeroFrameState(personId, framing) {
    return storeSelection(heroFrameStorageKey(personId), framing);
  }

  // The crop fills the entire square frame by default.
  // Only framing values are stored: the original image file is never rewritten,
  // so any framing can be undone by pressing Reset.
  const HERO_CROP_SIZE = 1;
  const HERO_BASE_FIT = 1 / HERO_CROP_SIZE;

  // Panning stops when the photo's edge reaches the square: a photo painted at
  // `scale` of the square's size has half-extent scale/2 against the square's
  // cropSize/2, so the difference is how far it can move. It is never clipped on
  // screen - the image element is large enough to hold the whole photo - so the
  // square travels out to the photo edge instead of the photo being cut off.
  function heroMaxOffset(scale, cropSize = HERO_CROP_SIZE) {
    return Math.max(0, (scale - cropSize) / 2);
  }

  function createHeroFrameRenderer(framing, cropSize = HERO_CROP_SIZE) {
    const clamp = () => {
      framing.scale = Math.min(3, Math.max(1, Number(framing.scale) || 1));
      const maxOffset = heroMaxOffset(framing.scale, cropSize);
      framing.x = Math.min(maxOffset, Math.max(-maxOffset, Number(framing.x) || 0));
      framing.y = Math.min(maxOffset, Math.max(-maxOffset, Number(framing.y) || 0));
    };
    const paint = (img, scale, translateScale) => {
      if (!img) return;
      img.style.transformOrigin = 'center';
      img.style.transform = `translate(${framing.x * translateScale * 100}%, ${framing.y * translateScale * 100}%) scale(${framing.scale * scale})`;
    };
    clamp();
    return {
      // 100% is the fully zoomed-out framing.
      get zoomPercent() { return Math.round(framing.scale * 100); },
      get state() { return { ...framing }; },
      // Both views paint the photo 1/cropSize larger than the crop. Its edges
      // therefore reach past the crop (no gap) and the full photo is always
      // visible around it.
      paintHero(img) { paint(img, HERO_BASE_FIT, 1 / cropSize); },
      paintHelper(img) { paint(img, HERO_BASE_FIT, 1 / cropSize); },
      setOffset(dx, dy) {
        framing.x += dx;
        framing.y += dy;
        clamp();
      },
      zoomBy(direction) {
        // 5% steps of the displayed zoom, so the label and the buttons agree.
        framing.scale = Math.min(3, Math.max(1, framing.scale + direction * 0.05));
        clamp();
      },
      reset() { framing.x = 0; framing.y = 0; framing.scale = 1; },
      get state() { return { ...framing }; }
    };
  }

  // Bigger editor: shows the photo enlarged inside a square stage with a
  // dashed square overlay showing the crop. Drag to pan, wheel or buttons
  // to zoom. "Apply & close" persists; Cancel discards the adjustments.
  function openHeroReframeEditor(person) {
    const cardImage = primaryImageFor(person);
    if (!cardImage) return;
    const saved = loadHeroFrameState(person.id, cardImage.file);
    // 100% is the fully zoomed-out fit (the photo fills the square), so a
    // stored framing scales from there; the minimum is clamped to 1.
    // The file is recorded by name (not the File object): the state is stored
    // as JSON, and a File serialises to {}.
    const working = saved ? { ...saved } : { file: cardImage.file.name, x: 0, y: 0, scale: 1 };

    const dialog = document.createElement('dialog');
    dialog.className = 'hero-frame-editor';
    dialog.innerHTML = `
      <header>
        <h2>Reframe photo — ${person.name}</h2>
        <button type="button" class="dialog-close" aria-label="Close">&times;</button>
      </header>
      <p class="hero-frame-hint">Drag the photo or use the controls to choose what appears inside the square hero frame. The dashed square shows the exact crop.</p>
      <div class="hero-frame-stage">
        <img class="hero-frame-photo" alt="${person.name} — reframing preview">
        <div class="hero-frame-square" aria-hidden="true"></div>
      </div>
      <div class="hero-frame-controls">
        <button type="button" class="hero-frame-replace">Replace portrait</button>
        <span class="hero-frame-controls-spacer"></span>
        <button type="button" class="hero-frame-zoom" data-zoom="out" aria-label="Zoom out">−</button>
        <span class="hero-frame-zoom-value">100%</span>
        <button type="button" class="hero-frame-zoom" data-zoom="in" aria-label="Zoom in">+</button>
        <button type="button" class="hero-frame-reset">Reset</button>
      </div>
      <footer>
        <button type="button" class="button button-secondary hero-frame-cancel">Cancel</button>
        <button type="button" class="button hero-frame-apply">Apply &amp; close</button>
      </footer>`;

    const stage = dialog.querySelector('.hero-frame-stage');
    const img = dialog.querySelector('.hero-frame-photo');
    const zoomValue = dialog.querySelector('.hero-frame-zoom-value');
    const replaceButton = dialog.querySelector('.hero-frame-replace');
    const frameRenderer = createHeroFrameRenderer(working);
    img.src = mediaUrl(cardImage.file);

    const close = () => { dialog.close(); dialog.remove(); };
    replaceButton.disabled = mediaSaveMode() === 'none' || mediaSaveMode() === 'unsupported';
    replaceButton.title = replaceButton.disabled ? 'Select a writable media folder or use the local helper before replacing a portrait' : 'Upload and attach a new portrait image';
    replaceButton.addEventListener('click', () => {
      state.pendingPortraitReplacement = person.id;
      state.pendingUploadPersonId = null;
      close();
      elements.mediaUploadInput.accept = 'image/*';
      elements.mediaUploadInput.click();
    });

    const render = () => {
      frameRenderer.paintHelper(img);
      zoomValue.textContent = `${frameRenderer.zoomPercent}%`;
    };
    render();

    let dragging = null;
    stage.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      dragging = { x: event.clientX, y: event.clientY, offsetX: working.x, offsetY: working.y };
      stage.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    stage.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      const rect = stage.getBoundingClientRect();
      const desiredX = dragging.offsetX + (event.clientX - dragging.x) / (rect.width || 1);
      const desiredY = dragging.offsetY + (event.clientY - dragging.y) / (rect.height || 1);
      frameRenderer.setOffset(desiredX - working.x, desiredY - working.y);
      render();
    });
    stage.addEventListener('pointerup', () => { dragging = null; });
    stage.addEventListener('pointercancel', () => { dragging = null; });

    const zoomStep = (direction) => {
      frameRenderer.zoomBy(direction);
      render();
    };
    dialog.querySelector('[data-zoom="in"]').addEventListener('click', () => zoomStep(1));
    dialog.querySelector('[data-zoom="out"]').addEventListener('click', () => zoomStep(-1));
    stage.addEventListener('wheel', (event) => {
      event.preventDefault();
      zoomStep(event.deltaY < 0 ? 1 : -1);
    }, { passive: false });
    dialog.querySelector('.hero-frame-reset').addEventListener('click', () => {
      frameRenderer.reset();
      render();
    });

    dialog.querySelector('.hero-frame-cancel').addEventListener('click', close);
    dialog.querySelector('.dialog-close').addEventListener('click', close);
    dialog.addEventListener('click', (event) => { if (event.target === dialog) close(); });
    dialog.querySelector('.hero-frame-apply').addEventListener('click', async () => {
      const stored = saveHeroFrameState(person.id, { ...frameRenderer.state, file: cardImage.file.name });
      close();
      renderDetails();
      if (!state.mapMode && !state.reportsMode && !state.mediaLibraryMode) renderGraph();
      const synced = await syncSelectionsToHelper();
      if (stored && synced) showToast('Photo framing saved.');
      else showToast('Photo framing could not be saved. Check browser storage and kinship-selections.json.');
    });

    document.body.append(dialog);
    dialog.showModal();
  }

  function makeHeroReframeButton(person) {
    const reframe = document.createElement('button');
    reframe.type = 'button';
    reframe.className = 'detail-monogram-reframe';
    reframe.title = 'Reframe photo (move, zoom and pan inside the square)';
    reframe.setAttribute('aria-label', 'Reframe the card photo inside its square frame');
    setButtonContent(reframe, 'edit', '');
    reframe.addEventListener('click', (event) => {
      event.stopPropagation();
      openHeroReframeEditor(person);
    });
    return reframe;
  }

  function openHeroImageChooser(personId) {
    const person = state.people.get(personId);
    if (!person) return;

    if (!state.mediaIndex) {
      showToast('Link a media folder first to choose or add a card image.');
      return;
    }

    const dialog = document.createElement('dialog');
    dialog.className = 'hero-image-chooser';
    dialog.innerHTML = `
      <form method="dialog">
        <header>
          <h2>Choose card image for ${person.name}</h2>
          <button type="submit" class="dialog-close" value="close" aria-label="Close">&times;</button>
        </header>
        <div class="chooser-content"></div>
        <footer>
          <button type="submit" class="button button-secondary" value="close">Cancel</button>
        </footer>
      </form>
    `;

    const content = dialog.querySelector('.chooser-content');
    const images = [];

    for (const path of person.mediaPaths) {
      const file = resolveMediaFile(path);
      if (file && isImageFile(file)) {
        images.push({ path, file });
      }
    }

    if (images.length === 0) {
      const note = document.createElement('p');
      note.className = 'chooser-empty';
      note.textContent = 'No attached images found. Add a photo to use as the card image.';
      content.append(note);
    } else {
      const grid = document.createElement('div');
      grid.className = 'chooser-grid';
      for (const { path, file } of images) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'chooser-item';
        item.dataset.mediaPath = path;
        item.setAttribute('aria-label', `Use ${file.name} as card image`);
        const img = document.createElement('img');
        img.src = mediaUrl(file);
        img.alt = file.name;
        item.append(img);
        grid.append(item);
        item.addEventListener('click', () => {
          state.primaryMedia.set(personId, path);
          const saved = savePrimaryMedia();
          render();
          dialog.close();
          showToast(saved ? 'Card image set.' : 'Card image set for this tab; browser storage is unavailable.');
        });
      }
      content.append(grid);
    }

    const addButton = document.createElement('button');
    addButton.type = 'button';
    addButton.className = 'chooser-add-button';
    addButton.textContent = '+ Add new photo or PDF';
    addButton.addEventListener('click', () => {
      state.pendingUploadPersonId = personId;
      dialog.close();
      elements.mediaUploadInput.click();
    });
    content.append(addButton);

    document.body.append(dialog);
    dialog.showModal();

    dialog.addEventListener('close', () => dialog.remove());
  }

  function personHeaderCountries(person) {
    const birth = countryFlagForPlace(person.events.find((event) => event.type === 'BIRT')?.place);
    const death = countryFlagForPlace(person.events.find((event) => event.type === 'DEAT')?.place);
    const countries = [];
    if (birth) countries.push({ label: 'Birth country', ...birth });
    if (death && death.code !== birth?.code) countries.push({ label: 'Death country', ...death });
    return countries;
  }

  let lastDetailsPersonId = null;
  let expandedMediaPersonId = null;
  let justAddedMedia = null;

  function renderDetails() {
    const person = state.people.get(state.selectedId);
    elements.details.replaceChildren();
    // Re-renders for the same person (e.g. after an edit) keep their scroll position.
    if (state.selectedId !== lastDetailsPersonId) {
      elements.details.querySelector('.details-scroll')?.scrollTo?.(0, 0);
      lastDetailsPersonId = state.selectedId;
    }
    syncPrimaryPersonBar();
    if (!person) {
      const empty = document.createElement('div');
      empty.className = 'details-empty';
      const emblem = document.createElement('div'); emblem.className = 'details-emblem'; emblem.textContent = 'K';
      const kicker = document.createElement('div'); kicker.className = 'eyebrow'; kicker.textContent = 'PERSON RECORD';
      const title = document.createElement('h2'); title.textContent = 'No person selected';
      const note = document.createElement('p'); note.textContent = 'Details recorded in the source tree will appear here.';
      empty.append(emblem, kicker, title, note);
      elements.details.append(empty);
      return;
    }
    const hero = document.createElement('header');
    hero.className = 'detail-hero';
    const monogram = document.createElement('div'); monogram.className = 'detail-monogram';
    const cardImage = primaryImageFor(person);
    if (cardImage) {
      monogram.classList.add('has-photo');
      const crop = document.createElement('div');
      crop.className = 'detail-monogram-crop';
      const photo = document.createElement('img');
      photo.className = 'detail-monogram-photo';
      photo.src = mediaUrl(cardImage.file);
      photo.alt = `${person.name} card image`;
      const framing = loadHeroFrameState(person.id, cardImage.file) || { file: cardImage.file, x: 0, y: 0, scale: 1 };
      monogram.classList.add('hero-frame-applied');
      createHeroFrameRenderer(framing).paintHero(photo);
      photo.title = 'Click to reframe this photo';
      photo.addEventListener('click', (event) => {
        event.stopPropagation();
        openHeroReframeEditor(person);
      });
      const changeImage = document.createElement('button');
      changeImage.type = 'button';
      changeImage.className = 'detail-monogram-edit';
      changeImage.dataset.changeCardImage = person.id;
      changeImage.title = 'Choose a different card image';
      changeImage.setAttribute('aria-label', 'Choose a different card image from attached media');
      setButtonContent(changeImage, 'edit', '');
      crop.append(photo);
      monogram.append(crop, changeImage);
      monogram.append(makeHeroReframeButton(person));
    } else {
      monogram.textContent = initials(person.name);
      monogram.classList.add('detail-monogram-placeholder');
      monogram.title = 'Click to choose a card image from attached media or add a new photo';
      monogram.setAttribute('role', 'button');
      monogram.setAttribute('tabindex', '0');
      monogram.dataset.chooseHeroImage = person.id;
    }
    const kicker = document.createElement('div');
    kicker.className = 'eyebrow';
    kicker.textContent = 'PERSON RECORD';
    if (person.sex === 'M' || person.sex === 'F') {
      const sexIcon = document.createElement('span');
      sexIcon.className = 'person-sex-icon';
      sexIcon.setAttribute('aria-hidden', 'true');
      sexIcon.appendChild(createButtonIcon(person.sex === 'M' ? 'male' : 'female'));
      kicker.append(' ', sexIcon);
    }
    for (const religion of personReligions(person)) {
      const icon = document.createElement('span');
      icon.className = 'person-religion-icon';
      icon.setAttribute('role', 'img');
      icon.setAttribute('aria-label', `Recorded religion: ${religion.label}`);
      icon.title = `${religion.label} — latest dated Religious selection, or tied/undated choices where uncertain`;
      icon.append(createButtonIcon(religion.icon));
      kicker.append(icon);
    }
    const title = document.createElement('h2'); title.textContent = person.name;
    const life = document.createElement('p'); life.className = 'detail-life'; life.textContent = lifespan(person);
    const id = document.createElement('span'); id.className = 'detail-id'; id.textContent = `GEDCOM @${person.id}@`;
    // The Research Score sits with the lifespan and the GEDCOM id, and opens that
    // person's Research Centre workspace when clicked. The id element is not in
    // the document yet, so the badge joins the hero beside it below.
    const scoreBadge = typeof researchScoreBadge === 'function' ? researchScoreBadge(person.id) : null;
    const portraitRow = document.createElement('div');
    portraitRow.className = 'detail-portrait-row';
    portraitRow.append(monogram);
    const countries = personHeaderCountries(person);
    if (countries.length) {
      const countryList = document.createElement('div');
      countryList.className = 'detail-countries';
      for (const country of countries) {
        const row = document.createElement('div');
        row.className = 'detail-country';
        const flag = document.createElement('img');
        flag.src = `flags/4x3/${country.file}`;
        flag.alt = '';
        const text = document.createElement('span');
        const label = document.createElement('span');
        label.className = 'detail-country-label';
        label.textContent = country.label;
        const name = document.createElement('span');
        name.textContent = country.country;
        text.append(label, name);
        row.append(flag, text);
        countryList.append(row);
      }
      portraitRow.append(countryList);
    }
    hero.append(portraitRow, kicker, title, life, id);
    if (scoreBadge) {
      const scoreRow = document.createElement('div');
      scoreRow.className = 'detail-score-row';
      scoreRow.append(id, scoreBadge);
      hero.append(scoreRow);
    }
    const personActions = document.createElement('div');
    personActions.className = 'person-action-row';
    const iconButton = (icon, text, className = 'research-button') => {
      const button = makeButton('', className);
      setButtonContent(button, icon, text);
      return button;
    };
    const summaryEditButton = iconButton('edit', 'Edit person details');
    summaryEditButton.dataset.editPersonSummary = person.id;
    const addEventButton = iconButton('calendarPlus', 'Add Life Event');
    addEventButton.dataset.addLifeEvent = person.id;
    const addRelativeButton = iconButton('userPlus', 'Add relative');
    addRelativeButton.dataset.addRelative = person.id;
    personActions.append(summaryEditButton, addEventButton, addRelativeButton);
    if (typeof openFamilyEventEditor === 'function') {
      const addFamilyEvent = iconButton('calendarPlus', 'Add Family Event');
      addFamilyEvent.addEventListener('click', () => familyEventRun(() => openFamilyEventEditor(person.id)));
      personActions.append(addFamilyEvent);
    }
    const isPrimaryPerson = state.primaryPersonId === person.id;
    const primaryPersonButton = iconButton(isPrimaryPerson ? 'targetClear' : 'target', isPrimaryPerson ? 'Clear primary person' : 'Set as primary person', `research-button primary-person-toggle${isPrimaryPerson ? ' is-primary' : ''}`);
    primaryPersonButton.dataset.primaryPerson = person.id;
    primaryPersonButton.setAttribute('aria-pressed', String(isPrimaryPerson));
    primaryPersonButton.title = isPrimaryPerson
      ? 'Stop using this person as the primary person'
      : state.primaryPersonId ? `Replace ${personName(state.primaryPersonId)} as the primary person` : 'Show relationships to this person and add a Home Person button';
    personActions.append(primaryPersonButton);
    // Add to / Remove from favourites, beside the primary-person button and in
    // the same button style. The label changes with the person's state.
    const favourite = typeof isFavourite === 'function' && isFavourite(person.id);
    const favouriteButton = makeButton('', `research-button favourite-toggle${favourite ? ' is-favourite' : ''}`);
    favouriteButton.type = 'button';
    favouriteButton.dataset.favouriteToggle = person.id;
    favouriteButton.setAttribute('aria-pressed', String(favourite));
    favouriteButton.title = favourite ? 'Remove this person from favourites' : 'Add this person to favourites';
    favouriteButton.append(createButtonIcon('heart'));
    const favouriteLabel = document.createElement('span');
    favouriteLabel.className = 'favourite-toggle-label';
    favouriteLabel.textContent = favourite ? 'Remove Favourite' : 'Add to Favourites';
    favouriteButton.append(favouriteLabel);
    personActions.append(favouriteButton);
    // Add to / Remove from the research backlog, in the same button style. The
    // research record is kept by id only, so nothing is copied from this person.
    const inResearchBacklog = typeof researchIsInBacklog === 'function' && researchIsInBacklog(person.id);
    const researchBacklogButton = makeButton('', `research-button research-backlog-toggle${inResearchBacklog ? ' is-in-backlog' : ''}`);
    researchBacklogButton.type = 'button';
    researchBacklogButton.dataset.researchBacklogToggle = person.id;
    researchBacklogButton.setAttribute('aria-pressed', String(inResearchBacklog));
    researchBacklogButton.title = inResearchBacklog ? 'Remove this person from the research backlog' : 'Add this person to the research backlog';
    researchBacklogButton.append(createButtonIcon('book'));
    const researchBacklogLabel = document.createElement('span');
    researchBacklogLabel.className = 'research-backlog-toggle-label';
    researchBacklogLabel.textContent = inResearchBacklog ? 'Remove From Research Backlog' : 'Add To Research Backlog';
    researchBacklogButton.append(researchBacklogLabel);
    personActions.append(researchBacklogButton);
    const biographyButton = iconButton('book', 'Biography Builder');
    biographyButton.dataset.biographyBuilder = person.id;
    biographyButton.title = 'Generate a narrative biography from the recorded facts (nothing is written to the GEDCOM)';
    personActions.append(biographyButton);
    const printButton = iconButton('print', 'Print record');
    printButton.dataset.printPerson = person.id;
    printButton.title = 'Print this person record on A4 (attached media is left out)';
    personActions.append(printButton);
    const saveRecordButton = iconButton('save', 'Save to GEDCOM', 'research-button gedcom-save-record');
    saveRecordButton.dataset.saveGedcom = 'true';
    saveRecordButton.title = `Write the unsaved changes to ${state.fileName}`;
    saveRecordButton.hidden = !state.gedcomDirty;
    saveRecordButton.disabled = state.gedcomSaving;
    personActions.append(saveRecordButton);
    // Searching external records now lives in the Research Centre, which
    // recommends the same services from one source library.
    const deletePersonButton = iconButton('trash', 'Delete person', 'research-button person-delete-button');
    deletePersonButton.dataset.deletePerson = person.id;
    deletePersonButton.disabled = state.people.size < 2 || state.gedcomSaving;
    deletePersonButton.title = state.people.size < 2
      ? 'The only person in a tree cannot be deleted'
      : 'Remove this person and all links to them from the GEDCOM file';
    personActions.append(deletePersonButton);
    hero.append(personActions);
    elements.details.append(hero);
    const kinship = renderKinship(person);
    if (kinship) elements.details.append(kinship);
    const relationSection = section('Relationships');
    for (const [label, items] of relationshipGroups(person)) addRelationGroup(relationSection.body, label, items);
    elements.details.append(relationSection.wrapper);
    elements.details.append(renderEvents(person));
    const intelligence = renderConflictIndicator(person);
    if (intelligence) elements.details.append(intelligence);
    const journal = renderResearchJournal(person);
    if (journal) elements.details.append(journal);
    const media = renderMedia(person);
    if (media) elements.details.append(media);
    // The hero (card image, birth country, name, action buttons) is a fixed
    // header: everything below it scrolls in its own container instead of the
    // hero scrolling away with the rest.
    const scroll = document.createElement('div');
    scroll.className = 'details-scroll';
    while (elements.details.childNodes.length > 1) scroll.append(elements.details.childNodes[1]);
    scroll.setAttribute('aria-label', 'Person Record');
    elements.details.append(scroll);
  }

  // ---------- Research journal (work already done) ----------
  // Deliberately separate from Research Tasks, which record work still to do.
  // Entries live in the journal store, not the GEDCOM; this section only reads it.
  function renderResearchJournal(person) {
    if (typeof journalEntries !== 'function') return null;
    researchRecordsMap();
    const entries = journalEntries(person.id);
    const hypotheses = typeof hypothesesFor === 'function' ? hypothesesFor(person.id) : [];
    const journalSection = section(`Research Journal${entries.length ? ` (${entries.length})` : ''}`);
    const toolbar = document.createElement('div');
    toolbar.className = 'journal-toolbar';
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'button button-secondary journal-add';
    add.textContent = '+ Add journal entry';
    add.addEventListener('click', () => openJournalEntryEditor(person.id, null));
    // A hypothesis is a theory, so it gets its own action beside the journal entry.
    const addHypothesis = document.createElement('button');
    addHypothesis.type = 'button';
    addHypothesis.className = 'button button-secondary journal-add';
    addHypothesis.textContent = '+ Add hypothesis';
    addHypothesis.addEventListener('click', () => openHypothesisEditor(person.id, null));
    toolbar.append(add, addHypothesis);
    // Search and type filter work on the entries already loaded for this person.
    if (entries.length > 2) {
      const search = document.createElement('input');
      search.type = 'search';
      search.className = 'journal-search';
      search.placeholder = 'Search entries';
      search.setAttribute('aria-label', 'Search journal entries');
      const filter = document.createElement('select');
      filter.className = 'journal-filter';
      filter.setAttribute('aria-label', 'Filter by entry type');
      filter.append(new Option('All types', ''));
      for (const type of journalEntryTypes) filter.append(new Option(type.label, type.id));
      const list = document.createElement('div');
      list.className = 'journal-list';
      const paint = () => {
        const needle = search.value.trim().toLocaleLowerCase();
        list.replaceChildren();
        const rows = journalEntries(person.id).filter((entry) => (!filter.value || entry.type === filter.value)
          && (!needle || `${entry.title} ${entry.notes} ${entry.tags.join(' ')}`.toLocaleLowerCase().includes(needle)));
        if (!rows.length) list.append(journalEmpty('No entries match.'));
        for (const entry of rows) list.append(journalEntryRow(person.id, entry));
      };
      search.addEventListener('input', paint);
      filter.addEventListener('change', paint);
      toolbar.append(search, filter);
      journalSection.body.append(toolbar, list);
      for (const entry of entries) list.append(journalEntryRow(person.id, entry));
      // The initial paint is the unfiltered list; the handlers replace it on change.
      search.addEventListener('input', () => { if (!search.value && !filter.value) { list.replaceChildren(); for (const entry of entries) list.append(journalEntryRow(person.id, entry)); } });
    } else {
      journalSection.body.append(toolbar);
      const list = document.createElement('div');
      list.className = 'journal-list';
      if (!entries.length) list.append(journalEmpty('No research recorded yet. Add an entry to note what you have already checked.'));
      for (const entry of entries) list.append(journalEntryRow(person.id, entry));
      journalSection.body.append(list);
    }
    // Hypotheses sit under the journal: theories, not findings.
    {
      const hypHead = document.createElement('h4');
      hypHead.className = 'journal-subhead';
      hypHead.textContent = `Hypotheses${hypotheses.length ? ` (${hypotheses.length})` : ''}`;
      journalSection.body.append(hypHead);
      const hypList = document.createElement('div');
      hypList.className = 'journal-list';
      if (!hypotheses.length) hypList.append(journalEmpty('No hypotheses recorded for this person yet.'));
      for (const hypothesis of hypotheses) hypList.append(hypothesisRow(person.id, hypothesis));
      journalSection.body.append(hypList);
    }
    return journalSection.wrapper;
  }

  function refreshResearchJournalViews(personId) {
    if (state.selectedId === personId) renderDetails();
    if (researchMode && researchWorkspaceId === personId) renderResearchCentre();
  }

  function journalEmpty(text) {
    const p = document.createElement('p');
    p.className = 'journal-empty';
    p.textContent = text;
    return p;
  }

  function journalEntryRow(personId, entry) {
    const row = document.createElement('article');
    row.className = 'journal-entry';
    const head = document.createElement('div');
    head.className = 'journal-entry-head';
    const date = document.createElement('span');
    date.className = 'journal-entry-date';
    date.textContent = entry.date || '';
    const type = document.createElement('span');
    type.className = 'journal-entry-type';
    type.textContent = (journalEntryTypes.find((item) => item.id === entry.type) || {}).label || entry.type;
    head.append(date, type);
    if (entry.title) {
      const title = document.createElement('strong');
      title.className = 'journal-entry-title';
      title.textContent = entry.title;
      head.append(title);
    }
    const actions = document.createElement('span');
    actions.className = 'journal-entry-actions';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'journal-mini-button';
    edit.textContent = 'Edit';
    edit.addEventListener('click', () => openJournalEntryEditor(personId, entry));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'journal-mini-button is-danger';
    remove.textContent = 'Delete';
    remove.addEventListener('click', () => {
      if (journalDeleteEntry(personId, entry.id)) {
        refreshResearchJournalViews(personId);
        showToast('Journal entry deleted.');
      } else showToast('The journal entry could not be deleted. Your notes have been kept.');
    });
    actions.append(edit, remove);
    head.append(actions);
    row.append(head);
    if (entry.notes) {
      const notes = document.createElement('p');
      notes.className = 'journal-entry-notes';
      notes.textContent = entry.notes;
      row.append(notes);
    }
    if (entry.tags.length) {
      const tags = document.createElement('div');
      tags.className = 'journal-tags';
      for (const tag of entry.tags) {
        const chip = document.createElement('span');
        chip.className = 'journal-tag';
        chip.textContent = tag;
        tags.append(chip);
      }
      row.append(tags);
    }
    const historicalLinks = historicalResearchLinksNode(personId, 'journal', entry.id);
    if (historicalLinks) row.append(historicalLinks);
    return row;
  }

  function hypothesisRow(personId, hypothesis) {
    const row = document.createElement('article');
    row.className = 'journal-entry hypothesis-row';
    const head = document.createElement('div');
    head.className = 'journal-entry-head';
    const status = document.createElement('span');
    status.className = `hypothesis-status is-${hypothesis.status}`;
    status.textContent = (hypothesisStatuses.find((item) => item.id === hypothesis.status) || {}).label || hypothesis.status;
    const title = document.createElement('strong');
    title.className = 'journal-entry-title';
    title.textContent = hypothesis.title;
    head.append(status, title);
    const actions = document.createElement('span');
    actions.className = 'journal-entry-actions';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'journal-mini-button';
    edit.textContent = 'Edit';
    edit.addEventListener('click', () => openHypothesisEditor(personId, hypothesis));
    actions.append(edit);
    head.append(actions);
    row.append(head);
    // Confidence as a bar, so a number is readable at a glance.
    const bar = document.createElement('div');
    bar.className = 'hypothesis-confidence';
    const fill = document.createElement('span');
    fill.className = 'hypothesis-confidence-fill';
    fill.style.width = `${hypothesis.confidence}%`;
    const label = document.createElement('span');
    label.className = 'hypothesis-confidence-label';
    label.textContent = `${hypothesis.confidence}% confidence`;
    bar.append(fill, label);
    row.append(bar);
    if (hypothesis.description) {
      const text = document.createElement('p');
      text.className = 'journal-entry-notes';
      text.textContent = hypothesis.description;
      row.append(text);
    }
    const historicalLinks = historicalResearchLinksNode(personId, 'hypothesis', hypothesis.id);
    if (historicalLinks) row.append(historicalLinks);
    return row;
  }

  // A person with contradictory facts gets a warning strip above their files, so
  // the problem is visible on the record rather than only inside the Research
  // Centre. Clicking a value opens the event that carries it.
  function renderConflictIndicator(person) {
    if (typeof conflictsFor !== 'function') return null;
    const conflicts = conflictsFor(person);
    if (!conflicts.length) return null;
    const strip = document.createElement('section');
    strip.className = 'detail-section conflict-strip';
    const heading = document.createElement('div');
    heading.className = 'conflict-strip-heading';
    const warn = document.createElement('span');
    warn.className = 'conflict-strip-icon';
    warn.textContent = '⚠';
    warn.setAttribute('aria-hidden', 'true');
    const title = document.createElement('strong');
    title.textContent = 'Conflicting Facts';
    const count = document.createElement('span');
    count.className = 'conflict-strip-count';
    count.textContent = `${conflicts.length} to review`;
    heading.append(warn, title, count);
    strip.append(heading);
    const list = document.createElement('ul');
    list.className = 'conflict-strip-list';
    for (const conflict of conflicts) {
      const item = document.createElement('li');
      const label = document.createElement('span');
      label.className = 'conflict-strip-label';
      label.textContent = conflict.label;
      const values = document.createElement('span');
      values.className = 'conflict-strip-values';
      values.textContent = conflict.values.map((entry) => entry.value).join('  vs  ');
      const actions = document.createElement('span');
      actions.className = 'conflict-strip-actions';
      for (const [status, text] of [['resolved', 'Resolve'], ['ignored', 'Ignore']]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'journal-mini-button';
        button.textContent = text;
        button.addEventListener('click', () => {
          if (!conflictStatusSet(conflict.id, status)) return;
          renderDetails();
          showToast(status === 'resolved' ? 'Conflict marked resolved.' : 'Conflict ignored.');
        });
        actions.append(button);
      }
      item.append(label, values, actions);
      list.append(item);
    }
    strip.append(list);
    return strip;
  }

  function renderMedia(person) {
    const mediaSection = document.createElement('section');
    mediaSection.className = 'detail-section detail-media-section';
    const heading = document.createElement('button');
    heading.type = 'button';
    heading.className = 'detail-section-title';
    heading.setAttribute('aria-expanded', 'true');
    const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    chevron.setAttribute('viewBox', '0 0 24 24');
    chevron.setAttribute('aria-hidden', 'true');
    chevron.setAttribute('class', 'detail-section-chevron');
    const chevronPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    chevronPath.setAttribute('d', 'M6 9l6 6 6-6');
    chevronPath.setAttribute('fill', 'none');
    chevron.append(chevronPath);
    const headingLabel = document.createElement('span');
    headingLabel.className = 'detail-section-label';
    headingLabel.textContent = `Attached files (${person.mediaPaths.length})`;
    heading.append(chevron, headingLabel);
    const mediaBody = document.createElement('div');
    mediaBody.className = 'detail-section-body';
    heading.addEventListener('click', () => {
      const collapsed = mediaSection.classList.toggle('is-collapsed');
      heading.setAttribute('aria-expanded', String(!collapsed));
      mediaBody.hidden = collapsed;
    });
    mediaSection.append(heading, mediaBody);

    const actions = document.createElement('div');
    actions.className = 'media-actions';
    const saveMode = mediaSaveMode();
    if (saveMode !== 'unsupported') {
      const addButton = makeButton('Add file', 'media-add-button');
      addButton.dataset.addMediaFor = person.id;
      addButton.disabled = saveMode === 'none';
      addButton.title = saveMode === 'folder'
        ? 'Add a photo, PDF or document to the selected folder'
        : saveMode === 'helper'
          ? `Add a photo, PDF or document; saved by the local helper to ${state.mediaHelper.folder}`
          : 'Select a media folder before adding files';
      actions.append(addButton);
    }
    // Open this person's media folder in File Explorer, focused. With a media
    // folder opened in the tab this still works when the local helper reveals
    // it; through the launcher it always can.
    const openFolderButton = makeButton('Open media folder', 'media-open-folder-button');
    openFolderButton.type = 'button';
    openFolderButton.dataset.openMediaFolderFor = person.id;
    openFolderButton.title = 'Open this person\'s media folder in File Explorer';
    if (!state.mediaHelper?.reveal && !state.mediaDirectoryHandle) openFolderButton.disabled = true;
    actions.append(openFolderButton);
    mediaBody.append(actions);

    if (!person.mediaPaths.length) {
      const note = document.createElement('div');
      note.className = 'event-detail';
      note.textContent = 'No files attached yet.';
      mediaBody.append(note);
      return mediaSection;
    }

    if (!state.mediaIndex) {
      const note = document.createElement('div');
      note.className = 'event-detail';
      note.textContent = 'Link the media folder to view these files.';
      mediaBody.append(note);
      return mediaSection;
    }

    const makeRevealButton = (mediaPath) => {
      const revealButton = makeButton('📂', 'media-reveal-button');
      revealButton.dataset.revealMedia = mediaPath;
      revealButton.setAttribute('aria-label', 'Open the media folder in a new tab');
      revealButton.title = 'Open media folder in a new tab (Shift+click to change the saved path)';
      return revealButton;
    };
    const grid = document.createElement('div');
    grid.className = 'media-grid';
    mediaBody.append(grid);
    const mediaItems = [];
    const primaryImage = primaryImageFor(person);
    const linkedEvents = new Map();
    for (const lifeEvent of [...person.events, ...marriageEventsFor(person)]) {
      const year = yearFrom(lifeEvent.date);
      for (const mediaPath of lifeEvent.mediaPaths || []) {
        if (!linkedEvents.has(mediaPath)) linkedEvents.set(mediaPath, []);
        linkedEvents.get(mediaPath).push(`${eventTitle(lifeEvent)}${year ? ` ${year}` : ''}`);
      }
    }
    const mediaTitle = (file, mediaPath) => linkedEvents.has(mediaPath)
      ? `${file.name}\nLinked to: ${linkedEvents.get(mediaPath).join(', ')}`
      : file.name;
    let missing = 0;
    const markJustAdded = (item, path) => {
      if (justAddedMedia?.personId === person.id && justAddedMedia.paths.has(path)) item.classList.add('is-just-added');
    };
    for (const path of person.mediaPaths) {
      const file = resolveMediaFile(path);
      if (!file) {
        missing += 1;
        continue;
      }
      if (isImageFile(file)) {
        const item = document.createElement('div');
        item.className = 'media-image-item';
        const link = document.createElement('a');
        link.className = 'media-image-link';
        link.href = mediaUrl(file);
        link.target = '_blank';
        link.rel = 'noopener';
        link.title = mediaTitle(file, path);
        const image = document.createElement('img');
        image.loading = 'lazy';
        image.decoding = 'async';
        image.src = mediaThumbnailUrl(file) || mediaUrl(file);
        image.alt = file.name;
        link.append(image);
        const isPrimary = primaryImage?.path === path;
        const primaryButton = makeButton(isPrimary ? '★' : '☆', `media-primary-button${isPrimary ? ' is-primary' : ''}`);
        primaryButton.dataset.personId = person.id;
        primaryButton.dataset.primaryMedia = path;
        primaryButton.setAttribute('aria-pressed', String(isPrimary));
        primaryButton.setAttribute('aria-label', isPrimary ? 'Primary card image' : 'Set as primary card image');
        primaryButton.title = isPrimary ? 'Primary card image' : 'Set as primary card image';
        const unlinkButton = makeButton('🗑', 'media-remove-button');
        unlinkButton.dataset.personId = person.id;
        unlinkButton.dataset.unlinkMedia = path;
        unlinkButton.setAttribute('aria-label', 'Unlink image from this person; file will remain in the media folder');
        unlinkButton.title = 'Unlink from person (file remains in folder)';
        item.append(link, primaryButton, unlinkButton);
        // Classify the file the same way the Media page does.
        item.append(mediaClassifyControl(path, file.name));
        markJustAdded(item, path);
        item.hidden = mediaItems.length >= 4;
        mediaItems.push(item);
        grid.append(item);
      } else {
        // A document, a PDF or a TIF: an icon tile that opens the attachment
        // viewer (text and HTML inline, PDF in the browser, Word externally).
        const item = document.createElement('div');
        item.className = 'media-document-item';
        item.dataset.documentItem = path;
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'media-document-open';
        open.title = mediaTitle(file, path);
        open.append(attachmentTypeBadge(file.name, 'attachment-type-icon-small'));
        const label = document.createElement('span');
        label.className = 'media-document-name';
        label.textContent = file.name;
        const type = document.createElement('span');
        type.className = 'media-document-type';
        type.textContent = attachmentKindLabel(file.name);
        open.append(label, type);
        open.addEventListener('click', () => {
          openAttachmentPreview({ file, path, name: file.name, people: [person.name], event: [...(linkedEvents.get(path) || [])].join(', ') });
        });
        const unlinkButton = makeButton('🗑', 'media-remove-button');
        unlinkButton.dataset.personId = person.id;
        unlinkButton.dataset.unlinkMedia = path;
        unlinkButton.setAttribute('aria-label', 'Unlink this file from this person; the file remains in the media folder');
        unlinkButton.title = 'Unlink from person (file remains in folder)';
        item.append(open, unlinkButton);
        item.append(mediaClassifyControl(path, file.name));
        markJustAdded(item, path);
        item.hidden = mediaItems.length >= 4;
        mediaItems.push(item);
        grid.append(item);
      }
    }
    if (mediaItems.length > 4) {
      let expanded = expandedMediaPersonId === person.id;
      const showMoreButton = makeButton('', 'media-show-more');
      const applyExpanded = () => {
        mediaItems.slice(4).forEach((item) => { item.hidden = !expanded; });
        showMoreButton.setAttribute('aria-expanded', String(expanded));
        showMoreButton.textContent = expanded ? 'Show less' : 'Show more';
      };
      applyExpanded();
      showMoreButton.addEventListener('click', () => {
        expanded = !expanded;
        expandedMediaPersonId = expanded ? person.id : null;
        applyExpanded();
      });
      mediaBody.append(showMoreButton);
    }
    if (missing === person.mediaPaths.length) {
      const note = document.createElement('div');
      note.className = 'event-detail';
      note.textContent = 'No referenced files were found in the selected folder.';
      mediaBody.append(note);
    } else if (missing) {
      const note = document.createElement('div');
      note.className = 'event-source';
      note.textContent = `${missing} referenced file${missing === 1 ? '' : 's'} not found.`;
      mediaBody.append(note);
    }
    return mediaSection;
  }

  function computeMediaLibraryCacheKey() {
    const folderCount = state.folderMediaFiles ? state.folderMediaFiles.size : 0;
    return `${state.gedcomRecords.length}:${state.people.size}:${state.families.size}:${state.gedcomDirty ? 'dirty' : 'clean'}:${folderCount}`;
  }

  function getMediaLibraryEntries() {
    const cacheKey = computeMediaLibraryCacheKey();
    if (state.mediaLibraryCache && state.mediaLibraryCacheKey === cacheKey) {
      return state.mediaLibraryCache;
    }
    const entries = new Map();
    const entriesByFile = new Map();
    const ensureEntry = (path) => {
      if (!path) return null;
      const file = resolveMediaFile(path);
      const displayPath = file ? state.mediaRelativePaths.get(file) || file.name : path;
      const key = normalizeMediaPath(path);
      if (!key) return null;
      let entry = file ? entriesByFile.get(file) : null;
      if (!entry) entry = entries.get(key);
      if (!entry) {
        entry = { key, path: displayPath, file, aliases: new Set(), people: new Map(), events: new Set(), searchText: '' };
        entries.set(key, entry);
      }
      entry.aliases.add(key);
      if (file) entry.file = file;
      if (file) entriesByFile.set(file, entry);
      return entry;
    };
    const linkPerson = (path, personId, mediaPath = path, event = '') => {
      const entry = ensureEntry(path);
      if (!entry) return;
      const person = state.people.get(personId);
      if (person) {
        if (!entry.people.has(personId)) entry.people.set(personId, { person, path: mediaPath });
        if (event) entry.events.add(`${person.name} · ${event}`);
      }
    };
    const sourcePeople = new Map();
    const linkSourcePeople = (sourceIds, personIds) => {
      for (const sourceId of sourceIds || []) {
        if (!sourcePeople.has(sourceId)) sourcePeople.set(sourceId, new Set());
        for (const personId of personIds) if (state.people.has(personId)) sourcePeople.get(sourceId).add(personId);
      }
    };
    for (const person of state.people.values()) {
      linkSourcePeople(person.sourceIds, [person.id]);
      for (const event of person.events) linkSourcePeople(event.sources, [person.id]);
    }
    for (const family of state.families.values()) {
      const familyPeople = [family.husbandId, family.wifeId, ...(family.childIds || [])];
      linkSourcePeople(family.sourceIds, familyPeople);
      for (const event of [family.marriage, family.divorce]) linkSourcePeople(event?.sources, familyPeople);
    }
    const linkedPeopleForSource = (sourceId) => [...(sourcePeople.get(sourceId) || [])];
    const linkedFiles = mediaRecordFiles(state.gedcomRecords);

    for (const [objectId, paths] of linkedFiles) {
      for (const path of paths) ensureEntry(path);
    }

    for (const person of state.people.values()) {
      for (const path of person.mediaPaths) linkPerson(path, person.id, path);
      for (const event of person.events) {
        for (const path of event.mediaPaths || []) linkPerson(path, person.id, path, eventTitle(event));
      }
    }
    for (const family of state.families.values()) {
      const personIds = [family.husbandId, family.wifeId, ...(family.childIds || [])].filter((id) => state.people.has(id));
      for (const event of [family.marriage, family.divorce].filter(Boolean)) {
        for (const path of event.mediaPaths || []) {
          ensureEntry(path);
          for (const personId of personIds) linkPerson(path, personId, path, eventTitle(event));
        }
      }
    }

    // Files picked from the linked media folder are library items in their own
    // right, whether or not the GEDCOM references them. They carry no person
    // links, but the user still needs to see and scan them.
    for (const [relativePath, file] of state.folderMediaFiles || []) {
      const entry = ensureEntry(relativePath);
      if (entry && !entry.file) entry.file = file;
    }
    // Launcher media includes unlinked files too, not just GEDCOM attachments.
    const indexedFiles = new Set();
    for (const files of state.mediaIndex?.byName.values() || []) {
      for (const file of files) indexedFiles.add(file);
    }
    for (const file of indexedFiles) ensureEntry(state.mediaRelativePaths.get(file) || file.name);
    for (const record of state.gedcomRecords) {
      const paths = new Set();
      for (const line of record.lines.slice(1)) {
        const field = parseGedcomField(line);
        if (field?.tag === 'FILE' && field.value.trim()) paths.add(field.value.trim());
        if (field?.tag === 'OBJE') {
          const objectPaths = linkedFiles.get(splitXref(field.value)) || [];
          for (const path of objectPaths) paths.add(path);
        }
      }
      if (!paths.size) continue;
      let personIds = [];
      let eventLabel = '';
      if (record.tag === 'INDI') {
        if (state.people.has(record.xref)) personIds = [record.xref];
      } else if (record.tag === 'FAM') {
        const family = state.families.get(record.xref);
        personIds = family ? [family.husbandId, family.wifeId, ...(family.childIds || [])].filter((id) => state.people.has(id)) : [];
      } else if (record.tag === 'SOUR') {
        personIds = linkedPeopleForSource(record.xref);
      }
      for (const path of paths) {
        ensureEntry(path);
        for (const personId of personIds) linkPerson(path, personId, path, eventLabel);
      }
    }
    const result = [...entries.values()].sort((a, b) => (a.file?.name || a.path).localeCompare(b.file?.name || b.path, undefined, { sensitivity: 'base' }));
    for (const entry of result) {
      const names = [...entry.people.values()].map(({ person }) => person.name).join(' ');
      // The type wording is searchable too, so "word" finds a .docx and "html"
      // finds a page without typing its extension.
      const name = entry.file?.name || entry.path;
      entry.searchText = `${name} ${names} ${attachmentKindLabel(name)} ${attachmentBadge(name)}`.toLocaleLowerCase();
    }
    state.mediaLibraryCache = result;
    state.mediaLibraryCacheKey = cacheKey;
    return result;
  }

  function mediaEntryAnalysis(entry) {
    if (!state.mediaFaceAnalysis) state.mediaFaceAnalysis = loadMediaFaceAnalysis();
    // Results are stored under the normalised FILE path, which is exactly the
    // entry key, so no alias lookup is needed here.
    return state.mediaFaceAnalysis.images[entry.key] || null;
  }



  // Persists media types and tells the helper to save them, then repaints the
  // library so every card and badge reflects the new classification.
  async function syncMediaSelections() {
    await persistActiveSession();
    renderMediaLibrary();
    return true;
  }

  // Applies one classification to every selected media item, then redraws once.
  function applyBulkMediaClassification(entries, value) {
    if (!value || !entries.length) return 0;
    for (const entry of entries) {
      // One entry may have earlier aliases (an old path spelling); they all
      // collapse onto the entry's own key so no screen shows a stale type.
      for (const alias of entry.aliases || new Set([entry.key])) {
        if (alias !== entry.key) state.mediaTypes.delete(alias);
      }
      state.mediaTypes.set(entry.key, value);
    }
    const saved = saveMediaTypes();
    void syncMediaSelections();
    renderMediaLibrary();
    if (!saved) showToast('Classification saved for this tab only; browser storage is unavailable.');
    return entries.length;
  }

  // Shows or clears the spinner inside the Scan faces button. The label keeps
  // naming what is happening, because the button stays on screen throughout.
  function setMediaScanButtonState(running, label, button = document.querySelector('#mediaLibraryScanButton')) {
    if (!button) return;
    button.disabled = running;
    button.classList.toggle('is-scanning', running);
    button.setAttribute('aria-busy', running ? 'true' : 'false');
    if (running) {
      const spinner = document.createElement('span');
      spinner.className = 'media-scan-spinner';
      spinner.setAttribute('aria-hidden', 'true');
      button.replaceChildren(spinner, document.createTextNode(label || 'Scanning…'));
    } else setButtonContent(button, 'scanFace', 'Scan faces');
  }

  // The library scans its filtered list; Maintenance scans the entire folder.
  // Both share the same review step before applying Portrait classifications.
  async function scanMediaFaces({ allMedia = false, button } = {}) {
    if (state.mediaFaceScanRunning) return;
    const scanner = window.KinshipFaceScan;
    if (!scanner?.isAvailable()) {
      showToast('Face scanning is not available in this browser.');
      return;
    }
    if (allMedia) {
      state.mediaFaceScanRunning = true;
      setMediaScanButtonState(true, 'Reading media folder…', button);
      try {
        await refreshMediaFolderForScan();
      } catch (error) {
        console.error('Media folder face scan failed:', error);
        showToast(`Face scan could not start: ${error.message || error}`);
        return;
      } finally {
        state.mediaFaceScanRunning = false;
        setMediaScanButtonState(false, '', button);
      }
    }
    const entries = allMedia ? getMediaLibraryEntries() : visibleMediaLibraryEntries();
    const images = entries.filter((entry) => entry.file && isImageFile(entry.file));
    if (!images.length) {
      showToast(allMedia ? 'No images in the media folder to scan.' : 'No images in the current list to scan.');
      return;
    }
    state.mediaFaceScanRunning = true;
    if (!state.mediaFaceAnalysis) state.mediaFaceAnalysis = loadMediaFaceAnalysis();
    setMediaScanButtonState(true, 'Loading model…', button);
    let scanned = 0;
    // Results collected here and only committed to the cache once the run
    // completes, so a model failure never leaves half-scanned entries behind.
    const results = new Map();
    let failure = null;
    let skipped = 0;
    try {
      // One initialisation covers every image; a missing or broken model aborts
      // before any image is scanned.
      await scanner.initialise();
      setMediaScanButtonState(true, `Scanning 0/${images.length}`, button);
      for (const entry of images) {
        // An explicit Scan faces run always rechecks the files in view. Cached
        // zero-face results must never make a later click appear successful
        // without actually examining the images.
        try {
          const result = await scanner.analyse(entry.file);
          results.set(entry.key, { ...result, size: entry.file.size, lastModified: entry.file.lastModified });
        } catch (error) {
          if (error && String(error.message || error).includes('image_unreadable')) {
            results.set(entry.key, null);
            skipped += 1;
          } else {
            failure = error;
            break;
          }
        }
        scanned += 1;
        setMediaScanButtonState(true, `Scanning ${scanned}/${images.length}`, button);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    } catch (error) {
      failure = error;
    } finally {
      state.mediaFaceScanRunning = false;
      setMediaScanButtonState(false, '', button);
    }
    if (failure) {
      const modelFailed = failure.code === 'FACE_MODEL_LOAD_FAILED';
      showToast(modelFailed
        ? 'Face scan failed: the face detector model could not be loaded. Please restart Kinship Atlas and try again.'
        : failure.code === 'FACE_RUNTIME_LOAD_FAILED'
          ? 'Face scan failed: the local face detector runtime could not be loaded.'
          : 'Face scan failed before every image could be processed.');
      renderMediaLibrary();
      return;
    }
    for (const [key, result] of results) {
      if (result) state.mediaFaceAnalysis.images[key] = result;
      else delete state.mediaFaceAnalysis.images[key];
    }
    saveMediaFaceAnalysis();
    // Only images that still need the Portrait classification are offered:
    // ones already classified stay untouched so a re-scan shows nothing to do.
    const withFaces = images.filter((entry) => results.get(entry.key)?.hasFace);
    const matches = withFaces.filter((entry) => state.mediaTypes.get(entry.key) !== 'portrait');
    renderMediaLibrary();
    showToast(`Face scan finished: ${withFaces.length} of ${scanned} image${scanned === 1 ? '' : 's'} contain a face.${skipped ? ` ${skipped} unreadable image${skipped === 1 ? ' was' : 's were'} skipped.` : ''}`);
    if (!matches.length) {
      if (withFaces.length) {
        showToast('Nothing to update, all images with faces already classified as a portrait.');
      } else {
        openFaceScanResults(matches, scanned);
      }
      return;
    }
    openFaceScanResults(matches, scanned);
  }

  // Results screen for one scan run: the scanned images that contain a face and
  // are not yet Portrait, each with a tick box, plus a bulk action at the foot.
  function openFaceScanResults(matches, scannedCount) {
    const dialog = document.createElement('dialog');
    dialog.className = 'profile-review-dialog face-scan-results-dialog';
    dialog.innerHTML = `
      <header>
        <h2>Faces detected</h2>
        <button type="button" class="dialog-close" aria-label="Close">&times;</button>
      </header>
      <p class="profile-review-hint"></p>
      <div class="profile-review-list face-scan-results-list"></div>
      <footer>
        <button type="button" class="button button-quiet face-scan-toggle-selection" disabled>Select all</button>
        <button type="button" class="button button-secondary face-scan-cancel">Close</button>
        <button type="button" class="button button-primary face-scan-apply" disabled>Apply Portrait classification</button>
      </footer>`;
    const list = dialog.querySelector('.face-scan-results-list');
    const applyButton = dialog.querySelector('.face-scan-apply');
    const toggleSelectionButton = dialog.querySelector('.face-scan-toggle-selection');
    dialog.querySelector('.profile-review-hint').textContent = matches.length
      ? `${matches.length} of ${scannedCount} scanned image${scannedCount === 1 ? '' : 's'} ${matches.length === 1 ? 'contains' : 'contain'} a face. Tick the ones to classify as Portrait; nothing changes until you apply.`
      : `None of the ${scannedCount} scanned image${scannedCount === 1 ? '' : 's'} contain a face.`;
    const close = () => { dialog.close(); dialog.remove(); renderMediaLibrary(); };
    const updateApplyState = () => {
      const selectable = [...list.querySelectorAll('input[type="checkbox"]:not(:disabled)')];
      const checked = selectable.filter((input) => input.checked);
      const count = checked.length;
      applyButton.disabled = !count;
      applyButton.textContent = count ? `Apply Portrait to ${count} selected` : 'Apply Portrait classification';
      toggleSelectionButton.disabled = !selectable.length;
      toggleSelectionButton.textContent = selectable.length && checked.length === selectable.length ? 'Deselect all' : 'Select all';
    };
    for (const entry of matches) {
      const analysis = mediaEntryAnalysis(entry);
      const row = document.createElement('div');
      row.className = 'profile-review-row';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = true;
      check.dataset.mediaKey = entry.key;
      check.setAttribute('aria-label', `Select ${entry.file.name}`);
      const preview = document.createElement('img');
      preview.src = mediaUrl(entry.file);
      preview.alt = '';
      preview.className = 'profile-review-thumb';
      const text = document.createElement('span');
      const name = document.createElement('strong');
      name.textContent = entry.file.name;
      const detail = document.createElement('span');
      detail.className = 'profile-review-detail';
      const faces = analysis?.faceCount || 0;
      detail.textContent = `${faces} face${faces === 1 ? '' : 's'} detected · ${mediaTypeLabel(state.mediaTypes.get(entry.key))}`;
      text.append(name, detail);
      row.append(check, preview, text);
      list.append(row);
    }
    list.addEventListener('change', updateApplyState);
    toggleSelectionButton.addEventListener('click', () => {
      const selectable = [...list.querySelectorAll('input[type="checkbox"]:not(:disabled)')];
      const select = selectable.some((input) => !input.checked);
      selectable.forEach((input) => { input.checked = select; });
      updateApplyState();
    });
    applyButton.addEventListener('click', () => {
      const chosen = [];
      for (const check of list.querySelectorAll('input[type="checkbox"]:checked')) {
        const entry = matches.find((item) => item.key === check.dataset.mediaKey);
        if (entry) chosen.push(entry);
      }
      const applied = applyBulkMediaClassification(chosen, 'portrait');
      // The classification is done, so the review dialog closes: the Media
      // Library's own portrait view reflects the change immediately.
      if (applied) close();
      if (applied) showToast(`${applied} image${applied === 1 ? '' : 's'} classified as Portrait.`);
    });
    dialog.querySelector('.face-scan-cancel').addEventListener('click', close);
    dialog.querySelector('.dialog-close').addEventListener('click', close);
    dialog.addEventListener('click', (event) => { if (event.target === dialog) close(); });
    document.body.append(dialog);
    updateApplyState();
    dialog.showModal();
  }

  // Review only media explicitly classified as Portrait and attached directly
  // to the person. Keep the order recorded on the person record so "first"
  // means the first attached portrait, rather than a detector score or filename.
  function portraitEntriesForPerson(personId, entries) {
    const person = state.people.get(personId);
    if (!person) return [];
    const portraits = [];
    const seen = new Set();
    for (const path of person.mediaPaths) {
      const file = resolveMediaFile(path);
      if (!file || !isImageFile(file)) continue;
      const entry = entries.find((item) => item.file === file && state.mediaTypes.get(item.key) === 'portrait');
      if (entry && !seen.has(entry.key)) {
        seen.add(entry.key);
        portraits.push({ entry, path });
      }
    }
    return portraits;
  }

  // Suggest a change only when the image currently displayed for the person is
  // not itself classified as Portrait. This includes people with no resolvable
  // hero image when a Portrait is attached.
  function profileImageCandidates() {
    const entries = getMediaLibraryEntries();
    const candidates = [];
    for (const person of sortedPeople(state.people.keys())) {
      const portraits = portraitEntriesForPerson(person.id, entries);
      if (!portraits.length) continue;
      const current = primaryImageFor(person);
      const currentEntry = current ? entries.find((entry) => entry.file === current.file) : null;
      if (currentEntry && state.mediaTypes.get(currentEntry.key) === 'portrait') continue;
      candidates.push({ person, entry: portraits[0].entry, path: portraits[0].path, current });
    }
    return candidates;
  }

  function openProfileImageReview() {
    const candidates = profileImageCandidates();
    const dialog = document.createElement('dialog');
    dialog.className = 'profile-review-dialog';
    dialog.innerHTML = `
      <header>
        <h2>Profile card images</h2>
        <button type="button" class="dialog-close" aria-label="Close">&times;</button>
      </header>
      <p class="profile-review-hint">People with an attached image classified as Portrait whose current card image is not a Portrait. The first attached portrait is suggested; nothing changes until you apply it.</p>
      <div class="profile-review-list"></div>
      <footer>
        <button type="button" class="button button-secondary profile-review-toggle-selection" disabled>Select all</button>
        <button type="button" class="button button-secondary profile-review-cancel">Close</button>
        <button type="button" class="button profile-review-apply" disabled>Update selected</button>
      </footer>`;
    const list = dialog.querySelector('.profile-review-list');
    const applyButton = dialog.querySelector('.profile-review-apply');
    const toggleSelectionButton = dialog.querySelector('.profile-review-toggle-selection');
    const close = () => { dialog.close(); dialog.remove(); };
    const updateApplyState = () => {
      const selectable = [...list.querySelectorAll('input[type="checkbox"]')];
      const selected = selectable.filter((input) => input.checked);
      applyButton.disabled = !selected.length;
      applyButton.textContent = selected.length ? `Update ${selected.length} selected` : 'Update selected';
      toggleSelectionButton.disabled = !selectable.length;
      toggleSelectionButton.textContent = selectable.length && selected.length === selectable.length ? 'Deselect all' : 'Select all';
    };
    for (const { person, entry, path, current } of candidates) {
      const row = document.createElement('label');
      row.className = 'profile-review-row';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = true;
      check.dataset.profilePerson = person.id;
      check.dataset.profilePath = path;
      const preview = document.createElement('img');
      preview.src = mediaUrl(entry.file);
      preview.alt = '';
      preview.className = 'profile-review-thumb';
      const text = document.createElement('span');
      const name = document.createElement('strong');
      name.textContent = person.name;
      const detail = document.createElement('span');
      detail.className = 'profile-review-detail';
      detail.textContent = `${current ? `Current: ${current.file.name}` : 'No card image'} · suggested: ${entry.file.name}`;
      text.append(name, detail);
      row.append(check, preview, text);
      list.append(row);
    }
    if (!candidates.length) {
      const empty = document.createElement('p');
      empty.className = 'media-library-empty';
      empty.textContent = 'No people need a profile card image update.';
      list.append(empty);
    }
    list.addEventListener('change', updateApplyState);
    toggleSelectionButton.addEventListener('click', () => {
      const selectable = [...list.querySelectorAll('input[type="checkbox"]')];
      const select = selectable.some((input) => !input.checked);
      selectable.forEach((input) => { input.checked = select; });
      updateApplyState();
    });
    updateApplyState();
    applyButton.addEventListener('click', () => {
      let updated = 0;
      for (const check of list.querySelectorAll('input[type="checkbox"]:checked')) {
        state.primaryMedia.set(check.dataset.profilePerson, check.dataset.profilePath);
        updated += 1;
      }
      const saved = savePrimaryMedia();
      void syncMediaSelections();
      close();
      render();
      renderMediaLibrary();
      if (!saved) showToast('Card images updated for this tab; browser storage is unavailable.');
      else showToast(`Updated ${updated} profile card image${updated === 1 ? '' : 's'}.`);
    });
    dialog.querySelector('.profile-review-cancel').addEventListener('click', close);
    dialog.querySelector('.dialog-close').addEventListener('click', close);
    dialog.addEventListener('click', (event) => { if (event.target === dialog) close(); });
    document.body.append(dialog);
    dialog.showModal();
  }

  function mediaTypeLabel(type) {
    const match = mediaTypeOptions.find(([value]) => value === (type || 'unclassified'));
    return match ? match[1] : 'Unclassified';
  }

  const mediaLibraryPageSize = 60;

  // Search, bulk actions and face scanning work across all matching pages.
  function visibleMediaLibraryEntries(source) {
    const allEntries = source || getMediaLibraryEntries();
    const searchInput = document.querySelector('#mediaLibrarySearch');
    const search = (searchInput?.value || '').trim().toLocaleLowerCase();
    const typeInput = document.querySelector('#mediaLibraryTypeFilter');
    const selectedType = typeInput?.value || '';
    const kindInput = document.querySelector('#mediaLibraryFileKindFilter');
    const selectedKind = kindInput?.value || '';
    const sortInput = document.querySelector('#mediaLibrarySort');
    // The dropdown is the only source of truth while the page is shown; the copy
    // in state merely keeps the choice across re-renders and tree switches.
    const sort = sortInput ? sortInput.value : state.mediaLibrarySort || 'name-asc';
    const entries = allEntries.filter((entry) => {
      const type = state.mediaTypes.get(entry.key) || 'unclassified';
      if (selectedType && type !== selectedType) return false;
      // The file-kind filter is by attachment type (image, PDF, Word, text…),
      // separate from the classification filter above.
      if (selectedKind) {
        const kind = attachmentKind(entry.file?.name || entry.path || '');
        if (kind !== selectedKind) return false;
      }
      return !search || entry.searchText.includes(search);
    });
    const nameOf = (entry) => (entry.file?.name || entry.path || '').toLocaleLowerCase();
    const typeOf = (entry) => mediaTypeLabel(state.mediaTypes.get(entry.key)).toLocaleLowerCase();
    entries.sort((a, b) => {
      const direction = sort.endsWith('desc') ? -1 : 1;
      const primary = sort.startsWith('type') ? typeOf(a).localeCompare(typeOf(b)) : nameOf(a).localeCompare(nameOf(b));
      if (primary) return primary * direction;
      // Ties keep a stable, predictable order rather than the previous iteration.
      return nameOf(a).localeCompare(nameOf(b)) || String(a.key).localeCompare(String(b.key));
    });
    return entries;
  }

  function renderMediaLibrary() {
    if (!state.mediaLibraryMode) return;
    clearTimeout(state.mediaLibrarySearchDebounce);
    state.mediaLibrarySearchDebounce = 0;
    document.querySelector('#mediaLibraryFileName').textContent = state.fileName || '';
    const mediaLibrarySortSelect = document.querySelector('#mediaLibrarySort');
    if (mediaLibrarySortSelect) mediaLibrarySortSelect.value = state.mediaLibrarySort || 'name-asc';
    const allEntries = getMediaLibraryEntries();
    const entries = visibleMediaLibraryEntries(allEntries);
    if (state.mediaLibrarySelected.size) {
      const matchingKeys = new Set(entries.map((entry) => entry.key));
      for (const key of state.mediaLibrarySelected) if (!matchingKeys.has(key)) state.mediaLibrarySelected.delete(key);
    }
    const pageCount = Math.ceil(entries.length / mediaLibraryPageSize);
    state.mediaLibraryPage = Math.max(0, Math.min(state.mediaLibraryPage, pageCount - 1));
    const start = state.mediaLibraryPage * mediaLibraryPageSize;
    const total = allEntries.length;
    document.querySelector('#mediaLibraryCount').textContent = `${entries.length.toLocaleString()} of ${total.toLocaleString()} items`;
    document.querySelector('#mediaLibrarySummary').textContent = state.people.size
      ? `${total.toLocaleString()} media item${total === 1 ? '' : 's'} linked or referenced in this tree.`
      : `${total.toLocaleString()} image${total === 1 ? '' : 's'} in the chosen folder.`;
    const selectionCount = document.querySelector('#mediaLibrarySelectionCount');
    if (selectionCount) selectionCount.textContent = state.mediaLibrarySelected.size ? `${state.mediaLibrarySelected.size} selected` : '';
    const bulkApply = document.querySelector('#mediaLibraryBulkApplyButton');
    const bulkType = document.querySelector('#mediaLibraryBulkType');
    if (bulkApply) bulkApply.disabled = !state.mediaLibrarySelected.size || !bulkType.value;
    document.querySelector('#mediaLibrarySelectAllButton').disabled = !entries.length;
    // Keep the toggle button painted with its icon and pressed state after redraws.
    const selectAllButton = document.querySelector('#mediaLibrarySelectAllButton');
    if (selectAllButton && typeof setButtonContent === 'function') {
      setButtonContent(selectAllButton, 'list', 'Select/Deselect all');
      selectAllButton.setAttribute('aria-pressed', selectAllButton.dataset.pressed === 'true' ? 'true' : 'false');
    }
    for (const pager of elements.mediaLibraryView.querySelectorAll('.media-library-pagination')) {
      pager.hidden = pageCount <= 1;
      pager.querySelector('[data-media-page="-1"]').disabled = state.mediaLibraryPage === 0;
      pager.querySelector('[data-media-page="1"]').disabled = state.mediaLibraryPage >= pageCount - 1;
      pager.querySelector('.media-library-page-status').textContent = `Page ${state.mediaLibraryPage + 1} of ${pageCount}`;
    }
    if (!entries.length) {
      const empty = document.createElement('p');
      empty.className = 'media-library-empty';
      empty.textContent = total
        ? 'No media matches these filters.'
        : state.people.size
          ? 'No attached media was found in this GEDCOM.'
          : 'No images in this folder. Use “Choose media folder” to add images.';
      elements.mediaLibraryContent.replaceChildren(empty);
      return;
    }
    const fragment = document.createDocumentFragment();
    const tableMode = state.mediaLibraryView === 'table';
    elements.mediaLibraryContent.classList.toggle('is-table', tableMode);
    const pageEntries = entries.slice(start, start + mediaLibraryPageSize);
    if (tableMode) {
      const table = createMediaLibraryTable();
      const body = table.querySelector('tbody');
      for (const entry of pageEntries) body.append(createMediaLibraryRow(entry));
      fragment.append(table);
    } else {
      for (const entry of pageEntries) {
        fragment.append(createMediaLibraryCard(entry));
      }
    }
    elements.mediaLibraryContent.replaceChildren(fragment);
    // Start the small-thumbnail conversions for this page. Each one that lands
    // swaps its <img> over from the full-size source, so scrolling stays light.
    for (const entry of pageEntries) {
      if (!entry.file || !isImageFile(entry.file) || mediaThumbnailReady(entry.file)) continue;
      requestMediaThumbnail(entry.file);
    }
    if (mediaThumbnailPending.size) {
      Promise.allSettled([...mediaThumbnailPending.values()]).then(() => {
        if (state.mediaLibraryMode) renderMediaLibrary();
      });
    }
  }

  function syncMediaLibraryViewButtons() {
    const tableMode = state.mediaLibraryView === 'table';
    const cardsButton = document.querySelector('#mediaLibraryCardsButton');
    const tableButton = document.querySelector('#mediaLibraryTableButton');
    if (cardsButton) cardsButton.setAttribute('aria-pressed', String(!tableMode));
    if (tableButton) tableButton.setAttribute('aria-pressed', String(tableMode));
  }

  function setMediaLibraryView(view) {
    state.mediaLibraryView = view === 'table' ? 'table' : 'cards';
    syncMediaLibraryViewButtons();
    renderMediaLibrary();
  }

  // Keeps a row's select box and the shared selection controls in step.
  function toggleMediaLibrarySelection(entry, checked) {
    if (checked) state.mediaLibrarySelected.add(entry.key);
    else state.mediaLibrarySelected.delete(entry.key);
    const selectionCount = document.querySelector('#mediaLibrarySelectionCount');
    if (selectionCount) selectionCount.textContent = state.mediaLibrarySelected.size ? `${state.mediaLibrarySelected.size} selected` : '';
    const bulkApply = document.querySelector('#mediaLibraryBulkApplyButton');
    if (bulkApply) bulkApply.disabled = !state.mediaLibrarySelected.size || !document.querySelector('#mediaLibraryBulkType').value;
  }

  // One small thumbnail per file — the same 56px square the person record's hero
  // image uses — so the table keeps the picture without the card's height.
  function mediaLibraryThumbnail(entry) {
    if (entry.file && isImageFile(entry.file) && isRenderableImage(entry.file.name)) {
      const url = mediaUrl(entry.file);
      const link = document.createElement('a');
      link.className = 'media-library-row-thumb-link';
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.setAttribute('aria-label', `View ${entry.file.name}`);
      const image = document.createElement('img');
      image.className = 'media-library-row-thumb';
      image.loading = 'lazy';
      image.decoding = 'async';
      image.src = mediaThumbnailUrl(entry.file) || mediaUrl(entry.file);
      image.alt = entry.file.name;
      link.append(image);
      return link;
    }
    // Every non-image type gets its icon and extension in the thumbnail column,
    // so a table row reads as a document at a glance.
    const name = entry.file?.name || entry.path || '';
    const badge = attachmentTypeBadge(name, 'media-library-row-badge');
    badge.title = entry.file ? attachmentKindLabel(name) : 'File not found';
    if (!entry.file) badge.classList.add('is-missing');
    return badge;
  }

  function createMediaLibraryTable() {
    const table = document.createElement('table');
    table.className = 'media-library-table';
    table.innerHTML = `
      <thead>
        <tr>
          <th scope="col" class="media-library-col-select"><span class="sr-only">Select</span></th>
          <th scope="col" class="media-library-col-thumb"><span class="sr-only">Preview</span></th>
          <th scope="col">File</th>
          <th scope="col">Classification</th>
          <th scope="col">Linked people</th>
          <th scope="col">Faces</th>
          <th scope="col">Card image</th>
          <th scope="col">Actions</th>
        </tr>
      </thead>
      <tbody></tbody>`;
    return table;
  }

  function createMediaLibraryRow(entry) {
    const row = document.createElement('tr');
    row.className = 'media-library-row';
    row.dataset.mediaKey = entry.key;
    const analysis = mediaEntryAnalysis(entry);

    const selectCell = document.createElement('td');
    selectCell.className = 'media-library-col-select';
    const selectBox = document.createElement('input');
    selectBox.type = 'checkbox';
    selectBox.className = 'media-library-select';
    selectBox.checked = state.mediaLibrarySelected.has(entry.key);
    selectBox.setAttribute('aria-label', `Select ${entry.file?.name || entry.path}`);
    selectBox.addEventListener('change', () => {
      toggleMediaLibrarySelection(entry, selectBox.checked);
      row.classList.toggle('is-selected', selectBox.checked);
    });
    row.classList.toggle('is-selected', selectBox.checked);
    selectCell.append(selectBox);

    const thumbCell = document.createElement('td');
    thumbCell.className = 'media-library-col-thumb';
    thumbCell.append(mediaLibraryThumbnail(entry));

    const fileCell = document.createElement('td');
    fileCell.className = 'media-library-row-file';
    const heading = document.createElement('strong');
    heading.textContent = entry.file?.name || entry.path.split(/[\\/]/).pop() || entry.path;
    heading.title = entry.path;
    const pathLabel = document.createElement('span');
    pathLabel.className = 'media-library-path';
    pathLabel.textContent = entry.path;
    fileCell.append(heading, pathLabel);

    const typeCell = document.createElement('td');
    const typeSelect = document.createElement('select');
    typeSelect.className = 'media-library-type-select';
    typeSelect.dataset.mediaTypeKey = entry.key;
    typeSelect.setAttribute('aria-label', `Classify ${entry.file?.name || entry.path}`);
    const currentType = state.mediaTypes.get(entry.key) || 'unclassified';
    for (const [value, label] of mediaTypeOptions) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      option.selected = value === currentType;
      typeSelect.append(option);
    }
    typeSelect.addEventListener('change', () => {
      state.mediaTypes.set(entry.key, typeSelect.value);
      const saved = saveMediaTypes();
      if (state.mediaLibrarySelected.has(entry.key)) {
        const bulkType = document.querySelector('#mediaLibraryBulkType');
        if (bulkType) bulkType.value = typeSelect.value;
      }
      if (!saved) showToast('Classification saved for this tab only; browser storage is unavailable.');
    });
    typeCell.append(typeSelect);

    const linkedCell = document.createElement('td');
    linkedCell.className = 'media-library-row-links';
    if (entry.people.size) {
      for (const { person } of [...entry.people.values()].sort((a, b) => a.person.name.localeCompare(b.person.name))) {
        const personLink = makeButton(person.name, 'media-library-person');
        personLink.dataset.mediaPerson = person.id;
        personLink.addEventListener('click', () => {
          setMediaLibraryMode(false);
          setFocus(person.id);
        });
        linkedCell.append(personLink);
      }
    } else {
      const none = document.createElement('span');
      none.className = 'media-library-unlinked';
      none.textContent = 'Not linked';
      linkedCell.append(none);
    }

    const faceCell = document.createElement('td');
    faceCell.className = 'media-library-row-faces';
    if (analysis) {
      const faceBadge = document.createElement('span');
      faceBadge.className = `media-library-badge${analysis.hasFace ? ' is-face' : ' is-noface'}`;
      faceBadge.textContent = analysis.hasFace
        ? (analysis.faceCount === 1 ? '1 face' : `${analysis.faceCount} faces`)
        : 'No faces';
      faceBadge.title = analysis.hasFace ? `${analysis.classification} · portrait score ${Math.round((analysis.portraitScore || 0) * 100)}%` : 'Face scan found no faces';
      faceCell.append(faceBadge);
    } else {
      faceCell.textContent = '—';
    }

    const primaryCell = document.createElement('td');
    primaryCell.className = 'media-library-row-primary';
    const linkedPrimary = [...entry.people.entries()].find(([personId]) => {
      const selected = state.primaryMedia.get(personId);
      return selected && (entry.file ? resolveMediaFile(selected) === entry.file : normalizeMediaPath(selected) === entry.key);
    });
    if (linkedPrimary) {
      const badge = document.createElement('span');
      badge.className = 'media-library-primary-badge';
      badge.textContent = state.people.get(linkedPrimary[0])?.name || 'Primary';
      badge.title = 'Already this person\'s card image';
      primaryCell.append(badge);
    } else {
      primaryCell.textContent = '—';
    }

    const actionCell = document.createElement('td');
    actionCell.className = 'media-library-row-actions';
    if (entry.file && isImageFile(entry.file) && entry.people.size) {
      const primaryPerson = document.createElement('select');
      primaryPerson.className = 'media-library-primary-person';
      primaryPerson.setAttribute('aria-label', 'Person to assign this card image to');
      for (const { person } of entry.people.values()) {
        const option = document.createElement('option');
        option.value = person.id;
        option.textContent = person.name;
        primaryPerson.append(option);
      }
      const setPrimary = makeButton('Set as card image', 'media-library-primary-action');
      setPrimary.addEventListener('click', () => {
        const personId = primaryPerson.value;
        const path = entry.people.get(personId)?.path;
        if (!path) return;
        state.primaryMedia.set(personId, path);
        const saved = savePrimaryMedia();
        render();
        renderMediaLibrary();
        showToast(saved ? `${entry.file.name} is now ${state.people.get(personId)?.name}'s primary card image.` : 'Primary card image selected for this tab; browser storage is unavailable.');
      });
      actionCell.append(primaryPerson, setPrimary);
    }
    const deleteButton = makeButton('Delete', 'media-library-delete');
    deleteButton.disabled = !canDeleteMediaFile(entry.file);
    deleteButton.title = deleteButton.disabled
      ? entry.file ? 'Select a writable media folder or use the local helper to delete files.' : 'The file is unavailable in the linked media folder.'
      : 'Permanently delete this file and remove its links from the GEDCOM.';
    deleteButton.addEventListener('click', () => openMediaLibraryDeleteDialog(entry));
    actionCell.append(deleteButton);

    row.append(selectCell, thumbCell, fileCell, typeCell, linkedCell, faceCell, primaryCell, actionCell);
    return row;
  }

  function changeMediaLibraryPage(offset) {
    if (!state.mediaLibrarySearchDebounce) state.mediaLibraryPage += offset;
    renderMediaLibrary();
    const pager = elements.mediaLibraryView.querySelector('.media-library-pagination');
    const target = pager.hidden ? document.querySelector('#mediaLibrarySearch') : pager.querySelector('.media-library-page-status');
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'nearest' });
  }

  // A document's preview tile: the type icon, a short extension badge, the file
  // name and who it belongs to, with Open (the viewer) and Locate File. It uses
  // the same card shell as images, so it inherits every theme.
  function mediaLibraryDocumentTile(entry, kind, missing = false) {
    const name = entry.file?.name || entry.path.split(/[\\/]/).pop() || entry.path;
    const tile = document.createElement('div');
    tile.className = `media-library-document-tile${missing ? ' is-missing' : ''}`;
    tile.append(attachmentTypeBadge(name, 'attachment-type-icon-large'));
    const copy = document.createElement('div');
    copy.className = 'media-library-document-copy';
    // The card heading already names the file, so the tile shows what the
    // heading cannot: the type and who it belongs to.
    const type = document.createElement('span');
    type.className = 'media-library-document-type';
    type.textContent = attachmentKindLabel(name);
    copy.append(type);
    const owners = [...entry.people.values()].map(({ person }) => person.name);
    if (owners.length) {
      const linked = document.createElement('span');
      linked.className = 'media-library-document-linked';
      linked.textContent = `Linked to: ${owners.join(', ')}`;
      copy.append(linked);
    }
    tile.append(copy);
    const actions = document.createElement('div');
    actions.className = 'media-library-document-actions';
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'button button-secondary';
    open.textContent = missing ? 'Reveal expected file' : 'Open';
    open.title = missing ? 'Check where this file is expected in the media folder' : `Open ${name}`;
    open.addEventListener('click', (event) => {
      event.preventDefault();
      if (missing) { openMediaFolderInTab(entry.path); return; }
      openPersonFilePreview(entry, name, kind);
    });
    actions.append(open);
    if (!missing) {
      const locate = document.createElement('button');
      locate.type = 'button';
      locate.className = 'button button-quiet';
      locate.textContent = 'Locate File';
      locate.title = 'Open the media folder in a new tab at this file\'s place';
      locate.addEventListener('click', (event) => {
        event.preventDefault();
        openMediaFolderInTab(entry.path);
      });
      actions.append(locate);
    }
    tile.append(actions);
    return tile;
  }

  // Opens the shared attachment viewer for one Media Library entry.
  function openPersonFilePreview(entry, name, kind) {
    const people = [...entry.people.values()].map(({ person }) => person.name);
    // HTML and text preview inline; anything with no inline renderer opens in
    // its default application directly, which is what "Open" promises there.
    if (kind === 'word' || kind === 'document') {
      if (entry.file) {
        const opened = window.open(mediaUrl(entry.file), '_blank', 'noopener');
        if (!opened) showToast('The browser blocked the new tab. Allow pop-ups for this page and try again.');
        return;
      }
    }
    openAttachmentPreview({ file: entry.file, path: entry.path, name, people });
  }

  function createMediaLibraryCard(entry) {
    const card = document.createElement('article');
    card.className = 'media-library-card';
    card.dataset.mediaKey = entry.key;
    const analysis = mediaEntryAnalysis(entry);
    const selectBox = document.createElement('input');
    selectBox.type = 'checkbox';
    selectBox.className = 'media-library-select';
    selectBox.checked = state.mediaLibrarySelected.has(entry.key);
    selectBox.setAttribute('aria-label', `Select ${entry.file?.name || entry.path}`);
    selectBox.addEventListener('change', () => {
      toggleMediaLibrarySelection(entry, selectBox.checked);
      card.classList.toggle('is-selected', selectBox.checked);
    });
    card.classList.toggle('is-selected', selectBox.checked);
    const preview = document.createElement('div');
    preview.className = 'media-library-preview';
    const entryName = entry.file?.name || entry.path || '';
    const entryKind = attachmentKind(entryName);
    if (entry.file && isImageFile(entry.file)) {
      const link = document.createElement('a');
      link.href = mediaUrl(entry.file);
      link.target = '_blank';
      link.rel = 'noopener';
      link.setAttribute('aria-label', `View ${entry.file.name}`);
      const image = document.createElement('img');
      image.loading = 'lazy';
      image.decoding = 'async';
      // The downscaled thumbnail when it is ready; the full image is requested
      // as the fallback, so the preview always shows something.
      image.src = mediaThumbnailUrl(entry.file) || mediaUrl(entry.file);
      image.alt = entry.file.name;
      link.append(image);
      preview.append(link);
    } else if (entry.file) {
      // Documents and TIF/TIFF: an icon tile naming the type, which opens the
      // attachment viewer (text and HTML preview inline; Word opens externally).
      preview.append(mediaLibraryDocumentTile(entry, entryKind));
    } else if (entryKind) {
      preview.append(mediaLibraryDocumentTile(entry, entryKind, true));
    } else {
      const missing = document.createElement('span');
      missing.className = 'media-library-missing';
      missing.textContent = 'File not found';
      preview.append(missing);
    }
    // Face-scan and person-link state, both visible at a glance on the image.
    // A document tile already names its people, so the badge would repeat it.
    const badges = document.createElement('div');
    badges.className = 'media-library-badges';
    const isDocumentTile = !(entry.file && isImageFile(entry.file));
    if (entry.people.size) {
      const linkedBadge = document.createElement('span');
      linkedBadge.className = 'media-library-badge is-linked';
      linkedBadge.textContent = entry.people.size === 1 ? 'Linked to 1 person' : `Linked to ${entry.people.size} people`;
      linkedBadge.title = [...entry.people.values()].map(({ person }) => person.name).join(', ');
      if (!isDocumentTile) badges.append(linkedBadge);
    } else {
      const unlinkedBadge = document.createElement('span');
      unlinkedBadge.className = 'media-library-badge is-unlinked';
      unlinkedBadge.textContent = 'Not linked to a person';
      badges.append(unlinkedBadge);
    }
    if (analysis) {
      const faceBadge = document.createElement('span');
      faceBadge.className = `media-library-badge${analysis.hasFace ? ' is-face' : ' is-noface'}`;
      faceBadge.textContent = analysis.hasFace
        ? (analysis.faceCount === 1 ? '1 face' : `${analysis.faceCount} faces`)
        : 'No faces';
      faceBadge.title = analysis.hasFace ? `${analysis.classification} · portrait score ${Math.round((analysis.portraitScore || 0) * 100)}%` : 'Face scan found no faces';
      badges.append(faceBadge);
    }
    preview.append(badges);
    preview.append(selectBox);

    const details = document.createElement('div');
    details.className = 'media-library-details';
    const heading = document.createElement('h2');
    heading.textContent = entry.file?.name || entry.path.split(/[\\/]/).pop() || entry.path;
    heading.title = entry.path;
    const pathLabel = document.createElement('p');
    pathLabel.className = 'media-library-path';
    pathLabel.textContent = entry.path;
    details.append(heading, pathLabel);

    const typeLabel = document.createElement('label');
    typeLabel.className = 'media-library-type';
    typeLabel.textContent = 'Classify';
    const typeSelect = document.createElement('select');
    typeSelect.dataset.mediaTypeKey = entry.key;
    const currentType = state.mediaTypes.get(entry.key) || 'unclassified';
    for (const [value, label] of mediaTypeOptions) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      option.selected = value === currentType;
      typeSelect.append(option);
    }
    typeSelect.addEventListener('change', () => {
      state.mediaTypes.set(entry.key, typeSelect.value);
      const saved = saveMediaTypes();
      const cardEl = elements.mediaLibraryContent.querySelector(`[data-media-key="${entry.key}"]`);
      if (cardEl) {
        const selectEl = cardEl.querySelector('[data-media-type-key]');
        if (selectEl) selectEl.value = typeSelect.value;
      }
      // Bulk-selected rows keep the same label for the next bulk update.
      if (state.mediaLibrarySelected.has(entry.key)) {
        const bulkType = document.querySelector('#mediaLibraryBulkType');
        if (bulkType) bulkType.value = typeSelect.value;
      }
      if (!saved) showToast('Classification saved for this tab only; browser storage is unavailable.');
    });
    typeLabel.append(typeSelect);
    details.append(typeLabel);

    const linked = document.createElement('div');
    linked.className = 'media-library-links';
    const linkedLabel = document.createElement('strong');
    linkedLabel.textContent = 'Linked people';
    linked.append(linkedLabel);
    const peopleList = document.createElement('div');
    peopleList.className = 'media-library-people';
    if (entry.people.size) {
      for (const { person, path } of [...entry.people.values()].sort((a, b) => a.person.name.localeCompare(b.person.name))) {
        const personLink = makeButton(person.name, 'media-library-person');
        personLink.dataset.mediaPerson = person.id;
        personLink.dataset.mediaPath = path;
        personLink.addEventListener('click', () => {
          setMediaLibraryMode(false);
          setFocus(person.id);
        });
        peopleList.append(personLink);
        const selected = state.primaryMedia.get(person.id);
        const primary = selected && (entry.file ? resolveMediaFile(selected) === entry.file : normalizeMediaPath(selected) === entry.key);
        if (primary) {
          const badge = document.createElement('span');
          badge.className = 'media-library-primary-badge';
          badge.textContent = 'Primary card image';
          peopleList.append(badge);
        }
        if (entry.events.size) {
          const eventNote = document.createElement('span');
          eventNote.className = 'media-library-event-note';
          eventNote.textContent = [...entry.events].filter((item) => item.startsWith(`${person.name} · `)).map((item) => item.slice(person.name.length + 3)).join(', ');
          if (eventNote.textContent) peopleList.append(eventNote);
        }
      }
    } else {
      const none = document.createElement('span');
      none.className = 'media-library-unlinked';
      none.textContent = 'No person link recorded';
      peopleList.append(none);
      // A filename that plainly names one person is offered as a suggestion.
      // Nothing is linked until the user presses the button.
      const suggestions = smartMatchSuggestions(entry.file?.name || entry.path || '', 1);
      const best = suggestions[0];
      if (best) {
        const suggestion = document.createElement('div');
        suggestion.className = 'media-library-suggestion';
        const text = document.createElement('span');
        text.textContent = `Suggested match: ${best.person.name}`;
        const link = document.createElement('button');
        link.type = 'button';
        link.className = 'button button-secondary media-library-suggestion-link';
        link.textContent = 'Link';
        link.title = `Attach ${entry.file?.name || entry.path} to ${best.person.name}`;
        link.addEventListener('click', (event) => {
          event.preventDefault();
          if (!window.confirm(`Link “${entry.file?.name || entry.path}” to ${best.person.name}?`)) return;
          linkAttachmentToPerson(best.person.id, entry.path);
          showToast(`Linked ${entry.file?.name || entry.path} to ${best.person.name}.`);
        });
        suggestion.append(text, link);
        peopleList.append(suggestion);
      }
    }
    linked.append(peopleList);
    details.append(linked);

    const actions = document.createElement('div');
    actions.className = 'media-library-actions';
    if (entry.file && isImageFile(entry.file) && entry.people.size) {
      const primaryPerson = document.createElement('select');
      primaryPerson.className = 'media-library-primary-person';
      primaryPerson.setAttribute('aria-label', 'Person to assign this card image to');
      for (const { person } of entry.people.values()) {
        const option = document.createElement('option');
        option.value = person.id;
        option.textContent = person.name;
        primaryPerson.append(option);
      }
      const setPrimary = makeButton('Set as card image', 'media-library-primary-action');
      setPrimary.addEventListener('click', () => {
        const personId = primaryPerson.value;
        const path = entry.people.get(personId)?.path;
        if (!path) return;
        state.primaryMedia.set(personId, path);
        const saved = savePrimaryMedia();
        render();
        renderMediaLibrary();
        showToast(saved ? `${entry.file.name} is now ${state.people.get(personId)?.name}'s primary card image.` : 'Primary card image selected for this tab; browser storage is unavailable.');
      });
      actions.append(primaryPerson, setPrimary);
    }
    const deleteButton = makeButton('Delete file', 'media-library-delete');
    deleteButton.disabled = !canDeleteMediaFile(entry.file);
    deleteButton.title = deleteButton.disabled
      ? entry.file ? 'Select a writable media folder or use the local helper to delete files.' : 'The file is unavailable in the linked media folder.'
      : 'Permanently delete this file and remove its links from the GEDCOM.';
    deleteButton.addEventListener('click', () => openMediaLibraryDeleteDialog(entry));
    actions.append(deleteButton);
    details.append(actions);
    card.append(preview, details);
    return card;
  }

  let logoPersonId = null;
  let logoAngle = 0;

  function spinBrandMark() {
    const mark = document.querySelector('.brand-mark');
    if (!mark?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const from = logoAngle;
    const to = from + 45;
    logoAngle = to % 360;
    mark.getAnimations().forEach((animation) => animation.cancel());
    // Individual rotate/scale properties compose with the small-screen transform on .brand-mark.
    mark.style.rotate = `${logoAngle}deg`;
    mark.animate([
      { rotate: `${from}deg`, scale: '1', filter: 'drop-shadow(0 0 0 rgba(242,191,117,0))' },
      { rotate: `${from + 22.5}deg`, scale: '1.25', filter: 'drop-shadow(0 0 7px rgba(242,191,117,.85))', offset: 0.5 },
      { rotate: `${to}deg`, scale: '1', filter: 'drop-shadow(0 0 0 rgba(242,191,117,0))' }
    ], { duration: 650, easing: 'ease-in-out' });
  }

  function render() {
    if (state.welcomeMode) { renderTreeWelcome(); return; }
    if (state.reportsMode) renderReports();
    const person = state.people.get(state.selectedId);
    if (!person) {
      if (state.timelineMode) { renderTimelineView(); return; }
      logoPersonId = null;
      if (state.people.size && !state.mapMode) renderTreeWelcome();
      return;
    }
    if (person.id !== logoPersonId) { logoPersonId = person.id; spinBrandMark(); }
    elements.title.textContent = person.name;
    const birth = person.events.find((event) => event.type === 'BIRT');
    const death = person.events.find((event) => event.type === 'DEAT');
    const summary = [];
    if (birth) summary.push(`Born ${[birth.date, birth.place].filter(Boolean).join(' · ') || 'date/place not recorded'}`);
    if (death) summary.push(`Died ${[death.date, death.place].filter(Boolean).join(' · ') || 'date/place not recorded'}`);
    elements.subtitle.textContent = summary.join('   /   ') || 'Birth and death details not recorded';
    renderRoster();
    if (state.timelineMode) renderTimelineView();
    else if (state.mapMode) updateMapLabels(); else renderGraph();
    renderDetails();
  }

  function parseGedcomCoordinate(value) {
    const match = String(value || '').trim().match(/^([NSEW])?\s*(-?\d+(?:\.\d+)?)$/i);
    if (!match) return null;
    const number = Number(match[2]);
    return /^[SW]$/i.test(match[1] || '') ? -number : number;
  }

  let mapInstance = null;

  function primaryBloodlines() {
    const empty = { all: new Set(), paternal: new Set(), maternal: new Set(), descendants: new Set() };
    if (!state.people.has(state.primaryPersonId)) return empty;
    const parents = new Map();
    const children = new Map();
    const fathers = new Set();
    const mothers = new Set();
    for (const family of state.families.values()) {
      for (const childId of family.childIds) {
        const pedigree = readPedigree(childId, family.id);
        if (pedigree && pedigree !== 'birth') continue;
        for (const parentId of [family.husbandId, family.wifeId]) {
          if (!state.people.has(parentId) || !state.people.has(childId)) continue;
          if (!parents.has(childId)) parents.set(childId, new Set());
          if (!children.has(parentId)) children.set(parentId, new Set());
          parents.get(childId).add(parentId);
          children.get(parentId).add(childId);
          if (childId === state.primaryPersonId) {
            if (parentId === family.husbandId) fathers.add(parentId);
            if (parentId === family.wifeId) mothers.add(parentId);
          }
        }
      }
    }
    const walk = (seeds, edges) => {
      const visited = new Set(seeds);
      const pending = [...seeds];
      while (pending.length) {
        for (const id of edges.get(pending.pop()) || []) {
          if (!visited.has(id)) { visited.add(id); pending.push(id); }
        }
      }
      return visited;
    };
    // Descend only from each side's ancestors, never from relatives' spouses.
    const paternal = walk(walk(fathers, parents), children);
    const maternal = walk(walk(mothers, parents), children);
    const descendants = walk([state.primaryPersonId], children);
    return { all: new Set([...paternal, ...maternal, ...descendants]), paternal, maternal, descendants };
  }

  function getMapInstance() {
    if (!mapInstance && window.KinshipMap) {
      mapInstance = window.KinshipMap.create({
        container: document.querySelector('#mapView'),
        getPeople: () => state.directoryMatches || [],
        placeEventsFor: (person) => [...person.events, ...marriageEventsFor(person)],
        getSelectedId: () => state.selectedId,
        getBloodlines: primaryBloodlines,
        bloodlineIcons: {
          bloodline: createButtonIcon('tree'),
          maternal: createButtonIcon('parentLeft'),
          paternal: createButtonIcon('parentRight'),
          descendants: createButtonIcon('descendants')
        },
        onStatsChange: (stats) => { state.mapStats = stats; updateMapLabels(); },
        onSelect: (id) => setFocus(id),
        describe: (person) => lifespan(person),
        eventLabel: (event) => eventTitle(event)
      });
    }
    return mapInstance;
  }

  function updateMapLabels() {
    if (!state.mapMode || !state.mapStats) return;
    const { placed, unplaced } = state.mapStats;
    elements.generationLabel.textContent = `${placed} ON MAP`;
    elements.graphSummary.textContent = `${placed} PLACED · ${unplaced} NOT PLACED · ${(state.directoryMatches || []).length} IN DIRECTORY`;
  }

  function refreshMapView() {
    if (!state.mapMode || !mapInstance) return;
    state.mapStats = mapInstance.refresh();
    updateMapLabels();
  }

  // Inline SVG icons use currentColor, so they render the same in every browser (no emoji or icon fonts).
  const buttonIcons = {
    backCircle: '<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="m14.5 7.5-6 4.5 6 4.5z" fill="var(--paper)" stroke="none"/>',
    map: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.6 2.4 4 5.6 4 9s-1.4 6.6-4 9c-2.6-2.4-4-5.6-4-9s1.4-6.6 4-9z"/>',
    tree: '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/>',
    parentLeft: '<circle cx="6" cy="5" r="3"/><circle cx="12" cy="19" r="3"/><path d="M6 8v4h6v4M12 12h6V8"/><path d="M16 5h4"/>',
    parentRight: '<circle cx="18" cy="5" r="3"/><circle cx="12" cy="19" r="3"/><path d="M18 8v4h-6v4M12 12H6V8"/><path d="M4 5h4"/>',
    descendants: '<circle cx="12" cy="4" r="2"/><circle cx="5" cy="19" r="2"/><circle cx="19" cy="19" r="2"/><path d="M12 6v6M5 17v-5h14v5M9 9l3 3 3-3"/>',
    chart: '<path d="M3 21h18"/><rect x="5" y="11" width="3" height="7" rx=".5"/><rect x="10.5" y="5" width="3" height="13" rx=".5"/><rect x="16" y="8" width="3" height="10" rx=".5"/>',
    media: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="M21 15l-5-5L5 20"/>',
    exit: '<path d="M10 17l5-5-5-5M15 12H3"/><path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7"/>',
    restart: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>',
    update: '<path d="M20 7a9 9 0 0 0-15-1M4 17a9 9 0 0 0 15 1"/><path d="M20 3v4h-4M4 21v-4h4M12 8v8M9 13l3 3 3-3"/>',
    import: '<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M4 17v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
    save: '<path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v5h8V3"/><rect x="7" y="13" width="10" height="8"/>',
    saved: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    edit: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    calendarPlus: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5"/>',
    userPlus: '<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1"/><path d="M19 8v6M16 11h6"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/>',
    targetClear: '<circle cx="12" cy="12" r="9"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7"/>',
    print: '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    trash: '<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13"/><path d="M9 7V4h6v3"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5v.5"/>',
    sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/>',
    scanFace: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><circle cx="9" cy="10" r=".7"/><circle cx="15" cy="10" r=".7"/><path d="M8.5 14.5c1.9 2 5.1 2 7 0"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    // Organise media files: a folder with an arrow going into it.
    organise: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 13h6M12 10l3 3-3 3"/>',
    // Check media folder: a magnifier over a folder.
    checkFolder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="11" cy="12" r="2.5"/><path d="M13 14l3 3"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2z"/><path d="M4 20a2 2 0 0 0 2 1h13v-3"/><path d="M9 8h6"/>',
    // Research Centre on a page: an open book with a magnifier over it.
    research: '<path d="M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2z"/><path d="M4 20a2 2 0 0 0 2 1h13v-3"/><circle cx="12.5" cy="13" r="2.6"/><path d="M14.4 14.9l2.1 2.1"/>',
    // The app's home mark, for the Home Person button.
    home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5.5h4V20"/>',
    // Attachment type icons: a word processing page with a W, a browser window
    // with its address bar, and a generic document page.
    wordDoc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M9.5 17l1.2-4.5 1.1 3.2 1.2-3.2 1.2 4.5"/>',
    webPage: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/><path d="M6 6.5h.01M8.5 6.5h.01"/><path d="M8 13h8M8 16h5"/>',
    // Birth: a baby — round head with a hair curl, smile, and a swaddled body below.
    birth: '<circle cx="12" cy="8" r="4"/><path d="M12 4c.3-1.3 1.9-1.3 2-.1"/><path d="M10.8 9.4c.7.6 1.7.6 2.4 0"/><path d="M8 21v-2a4 4 0 0 1 8 0v2"/>',
    death: '<path d="M8 8a4 4 0 1 1 8 0v10H8V8z"/><path d="M12 8v4"/><path d="M10 10h4"/><path d="M6 21h12"/>',
    residence: '<path d="M3 11 12 4 21 11"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    marriage: '<circle cx="9" cy="12" r="4"/><circle cx="15" cy="12" r="4"/>',
    // Arrival / departure: a dart-shaped plane landing (nose down toward the runway)
    // or taking off (climbing away from it), with a ground line underneath.
    // Plane landing (plane-landing, Lucide) / taking off (plane-takeoff, Lucide).
    immigration: '<path d="M2 22h20"/><path d="M3.77 10.77 2 9l2-4.5 1.1.55c.55.28.9.84.9 1.45s.35 1.17.9 1.45L8 8.5l3-6 1.05.53a2 2 0 0 1 1.09 1.52l.72 5.4a2 2 0 0 0 1.09 1.52l4.4 2.2c.42.22.78.55 1.01.96l.6 1.03c.49.88-.06 1.98-1.06 2.1l-1.18.15c-.47.06-.95-.02-1.37-.24L4.29 11.15a2 2 0 0 1-.52-.38Z"/>',
    emigration: '<path d="M2 22h20"/><path d="M6.36 17.4 4 17l-2-4 1.1-.55a2 2 0 0 1 1.8 0l.17.1a2 2 0 0 0 1.8 0L8 12 5 6l.9-.45a2 2 0 0 1 2.09.2l4.02 3a2 2 0 0 0 2.1.2l4.19-2.06a2.41 2.41 0 0 1 1.73-.17L21 7a1.4 1.4 0 0 1 .87 1.99l-.38.76c-.23.46-.6.84-1.07 1.08L7.58 17.2a2 2 0 0 1-1.22.18Z"/>',
    burial: '<path d="M8 5h8l2 4v9l-2 1H8l-2-1V9z"/><path d="M10 5v14"/>',
    occupation: '<rect x="3" y="7" width="18" height="12" rx="2"/><path d="M9 7V5h6v2"/><path d="M3 12h18"/>',
    membership: '<rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="7.5" cy="10" r="1.8"/><path d="M4.5 16v-.5a3 3 0 0 1 6 0v.5M14 9h5m-5 3h5m-5 3h3"/>',
    dove: '<path d="M3 19c4 0 6-1 8-4C6 15 3 12 3 7c3 0 5 1 7 3C9 7 10 4 12 2c2 2 3 5 2 8l2-2a3 3 0 0 1 5 2l2 1-3 1c-1 5-6 8-12 8H3l2-3"/><circle cx="18" cy="9.5" r=".5" fill="currentColor" stroke="none"/><path d="m20 13 1 4m0-2 2-1m-2 3-2-1"/>',
    nameEvent: '<rect x="2" y="7" width="20" height="12" rx="2.5"/><circle cx="6.5" cy="13" r="2"/><path d="M8.5 11v4m3-6v6"/><circle cx="13.5" cy="13" r="2"/><path d="M16.5 2.5c1 0 1.5 .7 1.5 1.5 0-.8 .5-1.5 1.5-1.5M18 4v16m-1.5 1.5c1 0 1.5-.7 1.5-1.5 0 .8 .5 1.5 1.5 1.5"/>',
    military: '<path d="M5 3h14v5H5zM8 3v5m4-5v5m4-5v5M9 8l3 3 3-3"/><path d="m12 11 1.5 3 3.3.5-2.4 2.3.6 3.2-3-1.5L9 20l.6-3.2-2.4-2.3 3.3-.5Z"/>',
    award: '<path d="M7 3h10v5a5 5 0 0 1-10 0ZM7 5H3v2a4 4 0 0 0 4 4m10-6h4v2a4 4 0 0 1-4 4M12 13v5M8 21h8M9 18h6v3H9Z"/>',
    travel: '<path d="M3 14h18l-3 5H7ZM6 14V8h11v6M9 8V5h5v3M10 5V3M9 11h1m3 0h1M2 21c2 1.5 3 1.5 5 0 2 1.5 3 1.5 5 0 2 1.5 3 1.5 5 0 2 1.5 3 1.5 5 0"/>',
    education: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v4c0 2 3 4 6 4s6-2 6-4v-4"/>',
    census: '<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M8 8h8"/><path d="M8 12h8"/><path d="M8 16h5"/>',
    dna: '<path d="M8 3c6 4 6 14 0 18"/><path d="M16 3c-6 4-6 14 0 18"/><path d="M9 7h6"/><path d="M8 12h8"/><path d="M9 17h6"/>',
    photo: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-6 6"/>',
    document: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/>',
    religion: '<path d="M12 4v16"/><path d="M7 9h10"/>',
    religionWheel: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/><path d="M12 2v8m0 4v8M2 12h8m4 0h8M5 5l5.5 5.5m3 3L19 19M5 19l5.5-5.5m3-3L19 5"/>',
    religionYinYang: '<circle cx="12" cy="12" r="9"/><path d="M12 3a4.5 4.5 0 0 1 0 9 4.5 4.5 0 0 0 0 9 9 9 0 0 1 0-18" fill="currentColor"/><circle cx="12" cy="7.5" r="1.2" fill="var(--paper)" stroke="none"/><circle cx="12" cy="16.5" r="1.2" fill="currentColor" stroke="none"/>',
    religionOm: '<path d="M4 10c3-4 8-1 5 2 6-3 10 5 4 7-5 2-10-1-10-5m6-2c-4 1-3 5 0 4m5-6c2 2 5 1 5-2m-5-3c2 2 5 1 6-1"/><circle cx="17" cy="2.5" r=".7" fill="currentColor"/>',
    religionCrescent: '<path d="M15 3a9 9 0 1 0 5 15A8 8 0 0 1 15 3Z"/><path d="m19 4 .8 2.4h2.5l-2 1.5.7 2.3-2-1.4-2 1.4.7-2.3-2-1.5h2.5Z"/>',
    religionStar: '<path d="m12 2 9 16H3Zm0 20L3 6h18Z"/>',
    religionOrthodox: '<path d="M12 2v20M8 6h8M5 10h14M8 16l8 3"/>',
    religionGlobe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18M5 6.5h14M5 17.5h14"/>',
    religionKhanda: '<circle cx="12" cy="11" r="4.5"/><path d="M12 2 10 7l2 3 2-3Zm0 8v12M5 4C-1 12 4 18 10 20M19 4c6 8 1 14-5 16M5 4l1 5m13-5-1 5M7 18l-2 3m12-3 2 3"/>',
    religionSpirit: '<path d="M5 21V10a7 7 0 0 1 14 0v11l-3-2-4 2-4-2Z"/><circle cx="9.5" cy="10" r="1" fill="currentColor"/><circle cx="14.5" cy="10" r="1" fill="currentColor"/><path d="M10 15h4"/>',
    // Gender signs: small circle low-left, stem/arrow extends up-right (♂) or a
    // stem with crossbar below the circle (♀). Scaled to the 24x24 view box.
    male: '<circle cx="10" cy="14" r="5"/><path d="M14 10l6-6M20 4h-5M20 4v5"/>',
    female: '<circle cx="12" cy="9" r="5"/><path d="M12 14v7M9 18h6"/>',
    // Map pin: the classic location marker with a round hole.
    mapPin: '<path d="M12 21c4-4.5 7-7.9 7-11a7 7 0 1 0-14 0c0 3.1 3 6.5 7 11z"/><circle cx="12" cy="10" r="2.6"/>',
    // Triangular carets for the generation-shift buttons on tree cards.
    caretUp: '<path d="M12 5l8 12H4z" fill="currentColor" stroke="none"/>',
    caretDown: '<path d="M12 19L4 7h16z" fill="currentColor" stroke="none"/>',
    // Tree Maintenance cards: an unlinked record and a doubled link.
    orphan: '<circle cx="9" cy="9" r="3.2"/><path d="M4 20v-1.2a5 5 0 0 1 10 0V20"/><path d="M16 6h5M16 6l3-3M16 6l3 3" stroke-dasharray="2 2"/>',
    duplicateRelation: '<path d="M21 3 12 12"/><path d="M12 12 8 16"/><path d="M8 16 3.5 20.5"/><path d="M3.5 20.5c-1.4 1.4-1.4 3 0 3.9 1.4.9 3 .4 3.9-1l1.8-2.7-3-3z"/><path d="M6.2 17.7l3 3"/><path d="M9.2 14.7l3 3"/>',
    // A heart. Outline by default; a favourite fills it from currentColor.
    heart: '<path d="M12 20s-7-4.3-7-9.3A4.2 4.2 0 0 1 12 7.6 4.2 4.2 0 0 1 19 10.7c0 5-7 9.3-7 9.3z"/>'
  };

  function createButtonIcon(icon) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'button-icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.innerHTML = buttonIcons[icon];
    return svg;
  }

  function setButtonContent(button, icon, text) {
    const svg = createButtonIcon(icon);
    button.replaceChildren(svg, document.createTextNode(text));
  }

  function setMapMode(on) {
    if (on && state.timelineMode) setTimelineMode(false);
    const map = on ? getMapInstance() : mapInstance;
    if (on && !map) { showToast('The map component could not be loaded.'); return; }
    if (on) {
      setTreeWelcomeMode(false);
      setTreeMaintenanceMode(false);
      setAdministrationMode(false);
      if (favouritesModeIsOn()) setFavouritesMode(false);
      if (researchCentreModeIsOn()) setResearchCentreMode(false);
      // Coming from Reports or the Media library, the hidden main panel
      // reappears with its tree layout.
      elements.viewport.hidden = false;
      document.querySelector('.main-panel .main-heading').hidden = false;
      document.querySelector('.graph-footer').hidden = false;
    }
    state.mapMode = on;
    setButtonContent(elements.mapViewButton, on ? 'tree' : 'map', on ? 'Relationship View' : 'Map View');
    elements.mapViewButton.setAttribute('aria-pressed', String(on));
    elements.viewport.classList.toggle('map-active', on);
    elements.canvas.hidden = on;
    document.querySelector('.main-panel').classList.toggle('map-mode', on);
    document.querySelector('#viewEyebrow').textContent = on ? 'WORLD MAP' : 'RELATIONSHIP MAP';
    document.querySelector('.graph-footer-right').textContent = on ? 'CLICK A PIN TO OPEN THAT PERSON' : 'SELECT A PERSON TO RECENTER';
    if (on) {
      state.mapStats = map.show();
      updateMapLabels();
    } else {
      map?.hide();
      if (state.people.size) renderGraph();
    }
    syncViewSwitch();
  }

  function setReportsMode(on) {
    if (on && state.timelineMode) setTimelineMode(false);
    if (on && !state.people.size) return;
    if (on) setTreeWelcomeMode(false);
    if (on) setTreeMaintenanceMode(false);
    if (on) setAdministrationMode(false);
    if (on && favouritesModeIsOn()) setFavouritesMode(false);
    if (on && researchCentreModeIsOn()) setResearchCentreMode(false);
    state.reportsMode = on;
    if (on && state.mediaLibraryMode) {
      state.mediaLibraryMode = false;
      elements.mediaLibraryView.hidden = true;
      elements.mediaLibraryButton.setAttribute('aria-pressed', 'false');
    }
    elements.reportsView.hidden = !on || state.mediaLibraryMode;
    elements.appShell.hidden = on || state.mediaLibraryMode;
    setButtonContent(elements.reportsButton, on ? 'tree' : 'chart', on ? 'Back to tree' : 'Reports');
    elements.reportsButton.setAttribute('aria-pressed', String(on));
    syncViewSwitch();
    if (on) {
      renderReports();
      elements.reportsView.scrollTop = 0;
    }
  }

  function setMediaLibraryMode(on) {
    if (on && state.timelineMode) setTimelineMode(false);
    if (on && !state.people.size && !(state.folderMediaFiles && state.folderMediaFiles.size)) return;
    if (on) setTreeWelcomeMode(false);
    if (on) setTreeMaintenanceMode(false);
    if (on && favouritesModeIsOn()) setFavouritesMode(false);
    if (on && researchCentreModeIsOn()) setResearchCentreMode(false);
    if (on) setAdministrationMode(false);
    if (!on) {
      clearTimeout(state.mediaLibrarySearchDebounce);
      state.mediaLibrarySearchDebounce = 0;
    }
    state.mediaLibraryMode = on;
    if (on && state.reportsMode) {
      state.reportsMode = false;
      setButtonContent(elements.reportsButton, 'chart', 'Reports');
      elements.reportsButton.setAttribute('aria-pressed', 'false');
    }
    elements.mediaLibraryView.hidden = !on;
    elements.appShell.hidden = on || state.reportsMode;
    elements.reportsView.hidden = on || !state.reportsMode;
    elements.mediaLibraryButton.setAttribute('aria-pressed', String(on));
    syncViewSwitch();
    if (on) {
      state.mediaLibraryPage = 0;
      renderMediaLibrary();
      elements.mediaLibraryView.scrollTop = 0;
    }
  }

  // Settings > Tree Maintenance: the dashboard replaces the main panel's contents
  // (heading, graph and footer) rather than hiding the whole shell, so the roster
  // and the person details stay usable beside it. It is not a View-switch
  // destination, so syncViewSwitch() keeps reporting the underlying tree view.
  //
  // Opening it must also leave any other full-page view cleanly: Reports and the
  // Media library hide the whole app shell, and opening the dashboard from them
  // used to leave it hidden, so the dashboard was rendered but invisible. Those
  // views are closed first, which restores the shell, and the shell is also
  // forced visible here so a stale hidden flag can never blank the page again.
  function setTreeMaintenanceMode(on) {
    if (on && state.timelineMode) setTimelineMode(false);
    if (on && !state.people.size) {
      showToast('Open a GEDCOM first: tree maintenance works on the tree that is open.');
      return;
    }
    if (on) {
      setTreeWelcomeMode(false);
      if (state.reportsMode) setReportsMode(false);
      if (state.mediaLibraryMode) setMediaLibraryMode(false);
      if (state.mapMode) setMapMode(false);
      // Administration is not a full-page view, so closing the others above does
      // not touch it. Leaving it open was the navigation bug: its mode class and
      // hidden heading/footer stayed on the shared main panel, so this dashboard
      // was written into a panel whose layout still belonged to Administration.
      if (administrationModeIsOn()) setAdministrationMode(false);
      elements.appShell.hidden = false;
    }
    state.treeMaintenanceMode = Boolean(on);
    elements.treeMaintenanceView.hidden = !on;
    elements.viewport.hidden = Boolean(on);
    document.querySelector('.main-panel .main-heading').hidden = Boolean(on);
    document.querySelector('.graph-footer').hidden = Boolean(on);
    document.querySelector('.main-panel').classList.toggle('maintenance-mode', Boolean(on));
    if (on) {
      setButtonContent(document.querySelector('#treeMaintenanceBackButton'), 'tree', 'Back to tree');
      renderTreeMaintenance();
    }
  }

  // ---------- Pedigree view ----------

  // Rows of ancestors: generation 0 is the selected person, then their parents,
  // grandparents and so on. Each slot keeps its own two parents, so siblings in
  // the same generation each get their own copy of the shared parent.
  //
  // Siblings share parents: JExample4 and DExample10 ExampleFamily6 are both children of the
  // same couple. An earlier version dropped repeated ancestors so each person
  // appeared once per generation, but that blanked the second sibling's parent
  // slots (shown as "Parent not recorded") and broke their connector lines.
  // Repeating the shared ancestor in the second slot is the standard pedigree
  // treatment and keeps every child's line intact.
  function pedigreeGenerations(personId, maxGenerations = 4) {
    const rows = [[personId]];
    for (let generation = 1; generation < maxGenerations; generation += 1) {
      const next = [];
      for (const id of rows[generation - 1]) {
        if (!id) { next.push('', ''); continue; }
        const parents = parentsOf(id).slice(0, 2);
        while (parents.length < 2) parents.push('');
        next.push(...parents);
      }
      // Stop when a generation adds no recorded ancestor at all, so a tree with
      // unknown grandparents does not end in rows of empty placeholders.
      if (!next.some(Boolean)) break;
      rows.push(next);
    }
    return rows;
  }

  function pedigreeFlagFor(place) {
    return countryFlagForPlace(place);
  }

  function pedigreeCard(personId, generation, isFocus) {
    if (!personId) {
      const empty = document.createElement('div');
      empty.className = 'pedigree-card pedigree-card-empty';
      const unknown = document.createElement('div');
      unknown.className = 'pedigree-card-dates';
      unknown.textContent = 'Parent not recorded';
      empty.append(unknown);
      return empty;
    }
    const card = document.createElement(isFocus ? 'div' : 'button');
    card.className = `pedigree-card${generation >= 4 ? ' pedigree-card-compact' : ''}${isFocus ? ' is-focus' : ''}`;
    card.dataset.pedigreePerson = personId;
    if (!isFocus) {
      card.type = 'button';
      card.addEventListener('click', () => setFocus(personId));
    }
    const person = state.people.get(personId);
    if (!person) return card;
    // Square hero portraits for the selected person, parents, grandparents and
    // great-grandparents; the outermost generation stays text-only.
    const portrait = generation <= 3 ? primaryImageFor(person) : null;
    if (portrait) {
      const media = document.createElement('div');
      media.className = 'pedigree-card-media';
      const image = document.createElement('img');
      // primaryImageFor returns { path, file }; the object URL comes from the file.
      image.src = mediaUrl(portrait.file);
      image.alt = '';
      image.loading = 'lazy';
      const framing = loadHeroFrameState(person.id, portrait.file) || { file: portrait.file, x: 0, y: 0, scale: 1 };
      createHeroFrameRenderer(framing).paintHero(image);
      media.append(image);
      card.append(media);
    }
    const name = document.createElement('div');
    name.className = 'pedigree-card-name';
    name.textContent = person.name;
    if (typeof isFavourite === 'function' && isFavourite(person.id)) {
      // A small heart marks a favourited person wherever their card appears.
      const heart = document.createElement('span');
      heart.className = 'pedigree-card-favourite';
      heart.setAttribute('aria-label', 'Favourite');
      heart.title = 'Favourite';
      heart.append(createButtonIcon('heart'));
      name.append(heart);
    }
    card.append(name);
    const birth = person.events.find((event) => event.type === 'BIRT');
    const death = person.events.find((event) => event.type === 'DEAT');
    const years = lifespan(person);
    // Dates and country flags share one row so the card stays short.
    const meta = document.createElement('div');
    meta.className = 'pedigree-card-meta';
    if (years) {
      const dates = document.createElement('span');
      dates.className = 'pedigree-card-dates';
      dates.textContent = years;
      meta.append(dates);
    }
    const flags = document.createElement('span');
    flags.className = 'pedigree-card-flags';
    for (const event of [birth, death]) {
      const country = pedigreeFlagFor(event?.place);
      if (!country) continue;
      const image = document.createElement('img');
      image.src = `flags/4x3/${country.file}`;
      image.alt = `${event.type === 'BIRT' ? 'Born' : 'Died'} in ${country.country}`;
      image.title = `${event.type === 'BIRT' ? 'Born' : 'Died'} in ${country.country}`;
      flags.append(image);
    }
    if (flags.childElementCount) meta.append(flags);
    if (meta.childElementCount) card.append(meta);
    return card;
  }

  const pedigreeGenerationLabels = ['Selected person', 'Parents', 'Grandparents', 'Great-grandparents', 'Second great-grandparents'];
  const pedigreeMaxGenerations = 5;

  // Parent/child connectors are drawn as orthogonal elbows from each child card
  // to the midpoint between its two parent cards in the next column. The parent
  // slots are passed in explicitly (rather than inferred from card positions)
  // because pedigree collapse can leave a column shorter than 2 x children.
  // Each generation's elbows sit at a different x offset inside the gap so the
  // vertical runs of neighbouring groups never coincide.
  function drawPedigreeLinks(flow, columns, rows) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'pedigree-links');
    svg.setAttribute('aria-hidden', 'true');
    flow.prepend(svg);
    const flowBox = flow.getBoundingClientRect();
    const zoom = Number.parseFloat(getComputedStyle(flow).zoom) || 1;
    const boxOf = (el) => {
      const rect = el.getBoundingClientRect();
      return {
        left: (rect.left - flowBox.left) / zoom,
        right: (rect.right - flowBox.left) / zoom,
        top: (rect.top - flowBox.top) / zoom,
        bottom: (rect.bottom - flowBox.top) / zoom,
        midX: (rect.left - flowBox.left + rect.width / 2) / zoom,
        midY: (rect.top - flowBox.top + rect.height / 2) / zoom
      };
    };
    const cardAt = (generation, slot) => columns[generation]?.querySelectorAll('.pedigree-card')[slot] || null;
    for (let generation = 0; generation < columns.length; generation += 1) {
      const ids = rows[generation] || [];
      for (let slot = 0; slot < ids.length; slot += 1) {
        const personId = ids[slot];
        if (!personId) continue;
        const person = state.people.get(personId);
        for (const familyId of person?.spouseFamilyIds || []) {
          const family = state.families.get(familyId);
          if (!family || !family.husbandId || !family.wifeId) continue;
          const spouseId = family.husbandId === personId ? family.wifeId : family.husbandId;
          const spouseSlot = ids.indexOf(spouseId);
          if (spouseSlot < 0 || spouseSlot <= slot) continue;
          const first = boxOf(cardAt(generation, slot));
          const second = boxOf(cardAt(generation, spouseSlot));
          if (!first || !second) continue;
          const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          line.setAttribute('class', 'pedigree-spouse-link');
          if (Math.abs(first.midY - second.midY) < 2) {
            const left = first.midX < second.midX ? first : second;
            const right = first.midX < second.midX ? second : first;
            line.setAttribute('d', `M ${left.right} ${left.midY} H ${right.left}`);
          } else {
            const left = first.midX < second.midX ? first : second;
            const right = first.midX < second.midX ? second : first;
            const junctionX = (left.right + right.left) / 2;
            line.setAttribute('d', `M ${left.right} ${left.midY} H ${junctionX} V ${right.midY} H ${right.left}`);
          }
          svg.append(line);
        }
      }
      const childIds = rows[generation] || [];
      childIds.forEach((childId, slot) => {
        if (!childId) return;
        const childCard = cardAt(generation, slot);
        if (!childCard) return;
        // The two parent slots for this child are 2*slot and 2*slot+1.
        const pair = [cardAt(generation + 1, slot * 2), cardAt(generation + 1, slot * 2 + 1)]
          .filter((card) => card && card.dataset.pedigreePerson);
        if (!pair.length) return;
        const child = boxOf(childCard);
        const boxes = pair.map(boxOf);
        const startX = child.right;
        const endX = Math.min(...boxes.map((box) => box.left));
        const gap = Math.max(0, endX - startX);
        // Stagger the vertical run per group so neighbouring groups stay apart:
        // odd groups turn early in the gap, even groups turn late.
        const evenGroup = slot % 2 === 0;
        const elbowX = evenGroup ? startX + gap * 0.32 : startX + gap * 0.68;
        for (const box of boxes) {
          const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          path.setAttribute('d', `M ${startX} ${child.midY} H ${elbowX} V ${box.midY} H ${box.left}`);
          svg.append(path);
        }
        if (boxes.length > 1) {
          // Vertical spine joining both parents back to the shared elbow.
          const spine = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          const ys = boxes.map((box) => box.midY);
          spine.setAttribute('d', `M ${elbowX} ${Math.min(...ys)} V ${Math.max(...ys)}`);
          svg.append(spine);
        }
      });
    }
  }

  function renderPedigreeView() {
    const chart = document.querySelector('#pedigreeChart');
    const person = state.people.get(state.selectedId);
    const summary = document.querySelector('#pedigreeSummary');
    document.querySelector('#pedigreePersonName').textContent = person?.name || '';
    chart.replaceChildren();
    if (!person) {
      summary.textContent = 'Select a person in the tree to see their pedigree.';
      return;
    }
    const rows = pedigreeGenerations(person.id, pedigreeMaxGenerations);
    const recorded = rows.flat().filter(Boolean).length - 1;
    summary.textContent = `${recorded} ancestor${recorded === 1 ? '' : 's'} over ${rows.length - 1} generation${rows.length === 2 ? '' : 's'} · generations three and older show name and dates only`;
    const flow = document.createElement('div');
    flow.className = 'pedigree-flow';
    const columns = [];
    for (const [generation, ids] of rows.entries()) {
      const column = document.createElement('div');
      column.className = `pedigree-column pedigree-column-gen${generation}`;
      const label = document.createElement('div');
      label.className = 'pedigree-column-label';
      label.textContent = pedigreeGenerationLabels[generation] || `Generation ${generation}`;
      column.append(label);
      for (const id of ids) column.append(pedigreeCard(id, generation, generation === 0));
      flow.append(column);
      columns.push(column);
    }
    chart.append(flow);
    // Layout must settle before measuring card positions for the connectors.
    // Connectors are drawn at natural size, then the whole flow is scaled to fit
    // the centre panel, so the SVG geometry stays in one coordinate space.
    requestAnimationFrame(() => {
      drawPedigreeLinks(flow, columns, rows);
      fitPedigreeFlow(flow, chart);
    });
  }

  // Shrinks the flow so all generations fit side by side in the middle panel
  // rather than scrolling horizontally. The user's zoom multiplies that fit.
  function fitPedigreeFlow(flow, chart) {
    if (!flow || !chart) return;
    const userZoom = state.pedigreeZoom || 1;
    flow.style.zoom = '1';
    const available = chart.clientWidth - 40;
    const natural = flow.offsetWidth;
    if (available <= 0 || natural <= 0) return;
    const fit = Math.min(1, available / natural);
    flow.style.zoom = String(fit * userZoom);
  }

  function setPedigreeMode(on) {
    if (on && state.timelineMode) setTimelineMode(false);
    if (on && !state.people.size) return;
    if (on) setTreeWelcomeMode(false);
    state.pedigreeMode = on;
    if (on) {
      if (state.mediaLibraryMode) setMediaLibraryMode(false);
      if (state.reportsMode) setReportsMode(false);
      if (state.mapMode) setMapMode(false);
      // The pedigree is drawn inside the viewport, so the dashboard must stand down.
      setTreeMaintenanceMode(false);
      setAdministrationMode(false);
      if (favouritesModeIsOn()) setFavouritesMode(false);
      if (researchCentreModeIsOn()) setResearchCentreMode(false);
      // Coming from Reports or the Media library, the hidden main panel
      // reappears with its tree layout.
      elements.viewport.hidden = false;
      document.querySelector('.main-panel .main-heading').hidden = false;
      document.querySelector('.graph-footer').hidden = false;
    }
    // The pedigree is drawn inside the relationship-map viewport, so the app
    // shell (topbar, directory, person record) stays visible around it.
    const view = document.querySelector('#pedigreeView');
    view.hidden = !on;
    elements.appShell.hidden = state.reportsMode || state.mediaLibraryMode;
    elements.reportsView.hidden = !state.reportsMode;
    elements.mediaLibraryView.hidden = !state.mediaLibraryMode;
    document.querySelector('.main-panel').classList.toggle('pedigree-mode', on);
    if (on) {
      document.querySelector('#viewEyebrow').textContent = 'PEDIGREE';
      document.querySelector('.graph-footer-right').textContent = 'CLICK AN ANCESTOR TO FOLLOW THAT LINE';
      // Hand the zoom controls to the pedigree chart at 100%.
      state.pedigreeZoom = 1;
      elements.zoomLabel.textContent = '100%';
      elements.zoomOut.disabled = false;
      elements.zoomIn.disabled = false;
      elements.printMapButton.title = 'Print pedigree chart (A4)';
      elements.printMapButton.setAttribute('aria-label', 'Print pedigree chart');
    } else {
      document.querySelector('#viewEyebrow').textContent = 'RELATIONSHIP MAP';
      document.querySelector('.graph-footer-right').textContent = 'SELECT A PERSON TO RECENTER';
      elements.printMapButton.title = 'Print relationship map (A4)';
      elements.printMapButton.setAttribute('aria-label', 'Print relationship map');
      setZoom(state.zoom);
    }
    syncViewSwitch();
    if (on) renderPedigreeView();
  }

  // Keeps the top-bar dropdown matching whichever view is currently active.
  // The Favourites page is its own full-page view, so it wins when it is open
  // (see favouritesModeIsOn, defined with the page in module 22).
  function syncViewSwitch() {
    const select = document.querySelector('#viewSwitch');
    if (!select) return;
    if (favouritesModeIsOn()) { select.value = 'favourites'; return; }
    if (researchCentreModeIsOn()) { select.value = 'research'; return; }
    select.value = state.timelineMode ? 'timeline' : state.mediaLibraryMode ? 'media' : state.reportsMode ? 'reports' : state.pedigreeMode ? 'pedigree' : state.mapMode ? 'map' : 'tree';
  }

  const reportMonthNames = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  // Sorts on the first date in the value; qualifiers such as ABT/BEF/BET are compared by their stated date.
  function reportDateKey(date) {
    const text = String(date || '').toUpperCase();
    const match = text.match(/(?:(\d{1,2})\s+)?(?:(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\.?\s+)?(?<!\d)(\d{3,4})(?!\d)/);
    if (!match) return null;
    const month = match[2] ? reportMonthNames.indexOf(match[2]) + 1 : 0;
    const day = month && match[1] ? Number(match[1]) : 0;
    return { key: Number(match[3]) * 10000 + month * 100 + day, year: Number(match[3]), approximate: /\b(ABT|ABOUT|BEF|BEFORE|AFT|AFTER|EST|CAL|BET|FROM|TO|C|CIRCA)\b/.test(text) };
  }

  // Specific roles precede generic terms: bank/railway clerks, marine engineers and printing directors.
  const reportOccupationTaxonomy = [
    ['Protective Services', [
      ['Police Officer', /\bpolice\b/]
    ]],
    ['Law & Judiciary', [
      ['Solicitor/Barrister', /\b(?:barrister.*solicitor|solicitor.*barrister)\b/],
      ['Barrister', /\bbarrister\b/], ['Solicitor', /\bsolicitor\b/],
      ['Judge', /\bjudge\b/], ['Doctor of Laws', /\bdoctor of laws\b/]
    ]],
    ['Healthcare & Medical', [
      ['Dental Nurse', /\bdental nurse\b/], ['Nurse', /\bnurse\b/],
      ['Medical Officer', /\bmedical officer\b/], ['Morbid Anatomist', /\bmorbid anatomist\b/],
      ['Medical Research Staff', /\b(?:research medical|medical research) staff\b/],
      ['Homeopath', /\bhom[eo]+opath\b/], ['Physician', /\b(?:doctor|physician)\b/]
    ]],
    ['Science & Research', [
      ['Analytical Chemist', /\banalytical chemist\b/], ['Chemist', /\bchemist\b/],
      ['Geophysicist', /\bgeophysicist\b/], ['Scientist', /\bscientist\b/], ['Researcher', /\bresearcher\b/]
    ]],
    ['Printing & Publishing', [
      ['Printing Director', /\bprinting director\b/], ['Printer', /\bprinter\b/],
      ['Compositor', /\bcompositor\b/], ['Bookbinder', /\bbook[\s-]?binder\b/]
    ]],
    ['Manufacturing & Industrial', [
      ['Wood Machinist', /\bwood machinist\b/], ['Blast Furnace Worker', /\bblast furnace\b/],
      ['Chemical Manufacturing', /\bchemical manufactur(?:ing|er)\b/],
      ['Extract Manufacturer', /\bextract manufacturer\b/], ['Draft Maker', /\bdraft maker\b/],
      ['Spinner', /\bspinner\b/]
    ]],
    ['Engineering & Technical', [
      ['Marine Engineer', /\b(?:engineer.*(?:marine|ship)|(?:marine|ship).*engineer)\b/],
      ['Engineer', /\bengineer\b/], ['Telegraphist', /\btelegraphist\b/],
      ['Mechanic', /\bmechanic\b/], ['Machinist', /\bmachinist\b/]
    ]],
    ['Education & Academia', [
      ['Student Teacher', /\bstudent teacher\b/], ['Head Teacher', /\bhead teacher\b/],
      ['Teacher', /\b(?:teacher|schoolmaster|schoolmistress|assistant master)\b/],
      ['Principal', /\bprincipal\b/], ['Lecturer', /\blecturer\b/], ['Professor', /\bprofessor\b/]
    ]],
    ['Agriculture & Farming', [
      ['Farm Labourer', /\bfarm[\s-]*(?:labourer|worker)\b/], ['Farmer', /\bfarmer\b/],
      ['Crofter', /\bcrofter\b/], ['Shepherd', /\bshepherd\b/],
      ['Market Gardener', /\bmarket gardener\b/], ['Horticulturist', /\bhorticulturist\b/],
      ['Seedsman', /\bseedsman\b/]
    ]],
    ['Mining & Resources', [
      ['Mine Manager', /\bmine manager\b/], ['Miner', /\bminer\b/]
    ]],
    ['Transport & Railways', [
      ['Railway Clerk', /\brailway clerk\b/], ['Railway Porter', /\brailway porter\b/],
      ['Railway Worker', /\brailway (?:employee|worker)\b/],
      ['Locomotive Fireman', /\bloc(?:omotive|o) fireman\b/], ['Motor Driver', /\bmotor driver\b/]
    ]],
    ['Sales & Business Development', [
      ['Commercial Traveller', /\bcommercial traveller\b/],
      ['Sales Traveller', /\btraveller.*sales\b/], ['Sales Manager', /\bsales manager\b/],
      ['Salesperson', /\b(?:salesman|saleswoman|salesperson)\b/]
    ]],
    ['Clerical & Administration', [
      ['Clerk', /\bclerk\b/], ['Secretary', /\bsecretary\b/],
      ['Receptionist', /\breceptionist\b/], ['Cashier', /\bcashier\b/]
    ]],
    ['Merchants, Import & Export', [
      ['Merchant', /\bmerchants?\b/], ['Importer', /\bimporters?\b/],
      ['Exporter', /\bexporters?\b/], ['Manufacturing Agent', /\bmanufacturing agent\b/]
    ]],
    ['Finance & Banking', [
      ['Accountant', /\baccountant\b/], ['Bookkeeper', /\bbook[\s-]?keeper\b/],
      ['Bank Manager', /\bbank manager\b/], ['Underwriter', /\bunderwriter\b/], ['Treasurer', /\btreasurer\b/]
    ]],
    ['Government & Public Service', [
      ['Public Servant', /\bpublic servant\b/], ['Civil Servant', /\bcivil servant\b/],
      ['Customs Officer', /\bcustoms officer\b/], ['Public Trustee', /\bpublic trustee\b/],
      ['Inspector', /\binspector\b/]
    ]],
    ['Construction & Building Trades', [
      ['Builder', /\bbuilder\b/], ['Bricklayer', /\bbricklayer\b/],
      ['Mason', /\b(?:mason|stoneworker)\b/], ['Joiner', /\bjoiner\b/], ['Plumber', /\bplumber\b/]
    ]],
    ['Maritime & Shipping', [
      ['Shipmaster', /\bship[\s-]?master\b/], ['Master Mariner', /\bmaster mariner\b/],
      ['Shipwright', /\bship[\s-]?wright\b/], ['Seaman', /\bsea[\s-]?m[ae]n\b/],
      ['Sailor', /\bsailor\b/], ['Shipping Worker', /\bshipping\b/]
    ]],
    ['Retail & Commerce', [
      ['Grocer', /\bgrocer\b/], ['Shopkeeper', /\bshop[\s-]?keeper\b/],
      ['Draper', /\bdraper\b/], ['Wool Buyer', /\bwool buyer\b/],
      ['Book Store Employee', /\bbook[\s-]?store employee\b/]
    ]],
    ['Hospitality & Tourism', [
      ['Hotel Keeper', /\bhotel[\s-]?keeper\b/], ['Publican', /\bpublican\b/],
      ['Hostess', /\bhostess\b/], ['Innkeeper', /\binn[\s-]?keeper\b/],
      ['Cafe Operator', /\bcafe operator\b/]
    ]],
    ['Management & Executive', [
      ['Managing Director', /\bmanaging director\b/], ['Director', /\bdirector\b/],
      ['General Manager', /\bgeneral manager\b/], ['Manager', /\bmanager\b/], ['Chairman', /\bchairman\b/]
    ]],
    ['Trades & Craftsmanship', [
      ['Baker', /\bbaker\b/], ['Basket Maker', /\bbasket maker\b/], ['Blacksmith', /\bblacksmith\b/],
      ['Coachbuilder', /\bcoach[\s-]?builder\b/], ['Mantelpiece Maker', /\bmantelpiece maker\b/],
      ['Tailor', /\b(?:tailor|tailoress)\b/], ['Sailmaker', /\bsailmaker\b/]
    ]],
    ['Arts, Music & Media', [
      ['Band Member', /\bband member\b/], ['Choir Member', /\bchoir member\b/],
      ['News Correspondent', /\b(?:foreign )?news correspondent\b/], ['Librarian', /\blibrarian\b/]
    ]],
    ['Labouring & General Work', [
      ['Labourer', /\blabourers?\b/], ['Yardman', /\byardman\b/],
      ['Storeman', /\bstoreman\b/], ['Bushman', /\bbushman\b/]
    ]],
    ['Religious Occupations', [
      ['Priest', /\bpriest\b/]
    ]],
    ['Domestic / Unpaid', [
      ['Home Duties', /\bhome duties\b/], ['Spinster', /^spinster$/]
    ]],
    ['Unknown / Miscellaneous', []]
  ];

  function reportOccupation(value) {
    const original = value;
    const description = value.trim().replace(/\s+/g, ' ');
    const occupation = description.split(',')[0].normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase().replace(/\blaborers?\b/g, (word) => word.replace('labor', 'labour'));
    // Bank clerk must precede the general clerk rule without moving every finance role ahead of merchants.
    if (/\bbank clerk\b/.test(occupation)) return { original, standard: 'Bank Clerk', category: 'Finance & Banking' };
    for (const [category, rules] of reportOccupationTaxonomy) {
      for (const [standard, pattern] of rules) {
        if (pattern.test(occupation)) return { original, standard, category };
      }
    }
    return { original, standard: description, category: 'Unknown / Miscellaneous' };
  }

  function matchesOccupationType(person, category) {
    return !category || person.events.some((event) =>
      event.type === 'OCCU' && event.value.trim() && reportOccupation(event.value).category === category);
  }

  function populateOccupationFilter() {
    const select = elements.occupationTypeFilter;
    const selected = state.directoryFilters.occupationType;
    select.replaceChildren(new Option('All occupation types', ''));
    const categories = reportOccupationTaxonomy.map(([category]) => category).sort((a, b) => a.localeCompare(b));
    for (const category of categories) select.add(new Option(category, category));
    select.disabled = !state.people.size;
    select.value = categories.includes(selected) ? selected : '';
    state.directoryFilters.occupationType = select.value;
  }

  function buildReportStats() {
    const people = [...state.people.values()];
    const stats = {
      total: people.length,
      men: people.filter((person) => person.sex === 'M').length,
      women: people.filter((person) => person.sex === 'F').length,
      withMedia: people.filter((person) => person.mediaPaths.length).length,
      mediaFiles: new Set(people.flatMap((person) => person.mediaPaths)).size,
      countries: new Map(), unmatchedPlaces: new Set(), births: [], decades: new Map(),
      occupations: new Map(), withOccupation: 0, surnames: new Map(),
      birthCountry: { withCountry: 0, unrecognised: 0, noPlace: 0 },
      deathCountry: { withCountry: 0, unrecognised: 0, noPlace: 0, excluded: 0 }
    };
    stats.unknownSex = stats.total - stats.men - stats.women;
    stats.withoutMedia = stats.total - stats.withMedia;
    const addPlace = (place, personIds) => {
      if (!place) return;
      const country = countryFlagForPlace(place)?.country;
      if (!country) { stats.unmatchedPlaces.add(place.trim().toLocaleLowerCase()); return; }
      if (!stats.countries.has(country)) stats.countries.set(country, new Set());
      personIds.forEach((id) => stats.countries.get(country).add(id));
    };
    for (const person of people) {
      for (const event of person.events) addPlace(event.place, [person.id]);
      // Surname tally for the popular-surnames chart. People with no recorded
      // surname are counted separately so they do not form a fake top entry.
      const surname = (person.surname || '').trim();
      if (surname) {
        const key = surname.toLocaleLowerCase();
        if (!stats.surnames.has(key)) stats.surnames.set(key, { label: surname, count: 0 });
        stats.surnames.get(key).count += 1;
      }
      for (const [type, tally] of [['BIRT', stats.birthCountry], ['DEAT', stats.deathCountry]]) {
        const event = person.events.find((item) => item.type === type);
        // No death event or no death date: possibly living, so left out of the death country count.
        if (type === 'DEAT' && !(event?.date || '').trim()) { tally.excluded += 1; continue; }
        const place = (event?.place || '').trim();
        if (!place) tally.noPlace += 1;
        else if (countryFlagForPlace(place)) tally.withCountry += 1;
        else tally.unrecognised += 1;
      }
      const occupations = new Set();
      for (const event of person.events) {
        if (event.type !== 'OCCU') continue;
        if (!event.value.trim()) continue;
        const { original, standard, category: label } = reportOccupation(event.value);
        const key = label.toLocaleLowerCase();
        if (!stats.occupations.has(key)) stats.occupations.set(key, { label, count: 0, descriptions: new Set() });
        stats.occupations.get(key).descriptions.add(`${original} -> ${standard}`);
        if (occupations.has(key)) continue;
        occupations.add(key);
        stats.occupations.get(key).count += 1;
      }
      if (occupations.size) stats.withOccupation += 1;
      const birth = person.events.find((event) => event.type === 'BIRT');
      const parsed = reportDateKey(birth?.date);
      if (parsed) {
        stats.births.push({ person, birth, ...parsed });
        const decade = Math.floor(parsed.year / 10) * 10;
        stats.decades.set(decade, (stats.decades.get(decade) || 0) + 1);
      }
    }
    for (const family of state.families.values()) {
      const spouses = [family.husbandId, family.wifeId].filter((id) => state.people.has(id));
      for (const event of [family.marriage, family.divorce]) if (event) addPlace(event.place, spouses);
    }
    stats.births.sort((a, b) => a.key - b.key || a.person.name.localeCompare(b.person.name));
    return stats;
  }

  function reportElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function reportPercent(value, total) {
    return total ? `${Math.round((value / total) * 100)}%` : '0%';
  }

  function reportStatCard(label, value, detail, accent) {
    const card = reportElement('div', 'report-stat');
    if (accent) card.style.setProperty('--report-accent', accent);
    card.append(reportElement('div', 'report-stat-label', label), reportElement('div', 'report-stat-value', value));
    if (detail) card.append(reportElement('div', 'report-stat-detail', detail));
    return card;
  }

  function reportPanel(title, wide = false) {
    const panel = reportElement('section', `report-panel${wide ? ' is-wide' : ''}`);
    panel.append(reportElement('h2', '', title));
    return panel;
  }

  function reportDonut(segments, caption) {
    const total = segments.reduce((sum, segment) => sum + segment.value, 0);
    const wrap = reportElement('div', 'report-donut');
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 120 120');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', segments.map((segment) => `${segment.label}: ${segment.value}`).join(', '));
    const radius = 46;
    const circumference = 2 * Math.PI * radius;
    const track = document.createElementNS(ns, 'circle');
    Object.entries({ cx: 60, cy: 60, r: radius, fill: 'none', stroke: '#eef3f0', 'stroke-width': 16 }).forEach(([key, value]) => track.setAttribute(key, value));
    svg.append(track);
    let offset = 0;
    for (const segment of segments) {
      if (!segment.value || !total) continue;
      const length = (segment.value / total) * circumference;
      const arc = document.createElementNS(ns, 'circle');
      Object.entries({ cx: 60, cy: 60, r: radius, fill: 'none', stroke: segment.color, 'stroke-width': 16, 'stroke-dasharray': `${length} ${circumference - length}`, 'stroke-dashoffset': String(-offset), transform: 'rotate(-90 60 60)' })
        .forEach(([key, value]) => arc.setAttribute(key, value));
      const title = document.createElementNS(ns, 'title');
      title.textContent = `${segment.label}: ${segment.value.toLocaleString()} (${reportPercent(segment.value, total)})`;
      arc.append(title);
      svg.append(arc);
      offset += length;
    }
    const totalText = document.createElementNS(ns, 'text');
    Object.entries({ x: 60, y: 62, 'text-anchor': 'middle', class: 'report-donut-total' }).forEach(([key, value]) => totalText.setAttribute(key, value));
    totalText.textContent = total.toLocaleString();
    const captionText = document.createElementNS(ns, 'text');
    Object.entries({ x: 60, y: 78, 'text-anchor': 'middle', class: 'report-donut-caption' }).forEach(([key, value]) => captionText.setAttribute(key, value));
    captionText.textContent = caption;
    svg.append(totalText, captionText);
    const legend = reportElement('ul', 'report-legend');
    for (const segment of segments) {
      const item = document.createElement('li');
      const swatch = reportElement('span', 'report-swatch');
      swatch.style.background = segment.color;
      const value = reportElement('span', 'report-legend-value', segment.value.toLocaleString());
      value.append(' ', reportElement('small', '', reportPercent(segment.value, total)));
      item.append(swatch, reportElement('span', '', segment.label), value);
      legend.append(item);
    }
    wrap.append(svg, legend);
    return wrap;
  }

  function reportPersonLink(person, className = 'report-person-link') {
    const button = makeButton(person.name, className);
    button.dataset.reportPerson = person.id;
    button.title = `Open ${person.name}'s Person Record`;
    return button;
  }

  function appendReportBars(panel, rows, category, options = {}) {
    const bars = reportElement('div', 'report-bars');
    const top = rows[0][1];
    rows.forEach(([label, value, descriptions], index) => {
      const row = reportElement('div', `report-bar-row${index >= 10 ? ' is-extra' : ''}`);
      row.hidden = index >= 10;
      row.title = `${label}: ${value.toLocaleString()} ${value === 1 ? 'person' : 'people'}`;
      if (descriptions) row.title += `\nRecorded descriptions: ${descriptions}`;
      const track = reportElement('div', 'report-bar-track');
      const fill = reportElement('div', 'report-bar-fill');
      fill.style.width = `${(value / top) * 100}%`;
      track.append(fill);
      const labelEl = reportElement('span', 'report-bar-label', label);
      // Country rows show the flag before the name, using the same flag files
      // as the person cards; inserted first so the name follows it.
      if (options.flags) {
        const country = countryFlagForPlace(label);
        if (country) {
          const flag = reportElement('img', 'report-bar-flag');
          flag.src = `flags/4x3/${country.file}`;
          flag.alt = '';
          flag.title = country.country;
          labelEl.prepend(flag);
        }
      }
      row.append(labelEl, track, reportElement('span', 'report-bar-value', value.toLocaleString()));
      bars.append(row);
    });
    panel.append(bars);
    if (rows.length > 10) {
      const more = makeButton(`Show all ${rows.length} ${category}`, 'report-more');
      more.dataset.reportMore = more.textContent;
      panel.append(more);
    }
  }

  function renderReports() {
    if (!state.reportsMode) return;
    const stats = buildReportStats();
    document.querySelector('#reportsFileName').textContent = state.fileName;
    document.querySelector('#reportsSubtitle').textContent = `A summary of the ${stats.total.toLocaleString()} people recorded in this GEDCOM.`;
    const earliest = stats.births[0];

    const cards = reportElement('div', 'report-stats');
    cards.append(
      reportStatCard('Total people', stats.total.toLocaleString(), `${state.families.size.toLocaleString()} family records`, 'var(--ink)'),
      reportStatCard('Men', stats.men.toLocaleString(), `${reportPercent(stats.men, stats.total)} of people`, 'var(--blue)'),
      reportStatCard('Women', stats.women.toLocaleString(), `${reportPercent(stats.women, stats.total)} of people`, 'var(--coral)'),
      reportStatCard('Countries', stats.countries.size.toLocaleString(), 'Recognised in event places', 'var(--gold)'),
      reportStatCard('With media', stats.withMedia.toLocaleString(), `${stats.mediaFiles.toLocaleString()} distinct media files`, 'var(--green)'),
      reportStatCard('Without media', stats.withoutMedia.toLocaleString(), `${reportPercent(stats.withoutMedia, stats.total)} of people`, '#a3b3ab')
    );

    const charts = reportElement('div', 'report-charts');

    const sexPanel = reportPanel('Men and women');
    const sexSegments = [
      { label: 'Men', value: stats.men, color: '#5a88a1' },
      { label: 'Women', value: stats.women, color: '#c9694e' }
    ];
    if (stats.unknownSex) sexSegments.push({ label: 'Not recorded', value: stats.unknownSex, color: '#b8c4be' });
    sexPanel.append(reportDonut(sexSegments, 'PEOPLE'));

    const mediaPanel = reportPanel('Media coverage');
    mediaPanel.append(reportDonut([
      { label: 'People with media', value: stats.withMedia, color: '#2f786a' },
      { label: 'People without media', value: stats.withoutMedia, color: '#d5dfda' }
    ], 'PEOPLE'));
    mediaPanel.append(reportElement('p', 'report-note', 'Counts photos and PDFs attached to the person or to any of their life events.'));

    const countryCoveragePanel = (title, tally, eventLabel, note) => {
      const panel = reportPanel(title);
      const without = tally.unrecognised + tally.noPlace;
      panel.append(reportDonut([
        { label: `With a ${eventLabel} country`, value: tally.withCountry, color: '#2f786a' },
        { label: `${eventLabel[0].toUpperCase()}${eventLabel.slice(1)} place with no recognised country`, value: tally.unrecognised, color: '#d6a63f' },
        { label: `No ${eventLabel} place recorded`, value: tally.noPlace, color: '#d5dfda' }
      ], 'PEOPLE'));
      panel.append(reportElement('p', 'report-note', `${tally.withCountry.toLocaleString()} ${tally.withCountry === 1 ? 'person has' : 'people have'} a ${eventLabel} country and ${without.toLocaleString()} ${without === 1 ? 'does' : 'do'} not. ${note}`));
      return panel;
    };
    const birthCountryPanel = countryCoveragePanel('Birth country', stats.birthCountry, 'birth',
      'Uses the place on the first birth event, as the directory filter and Settings > People without a birth country do.');
    const deathCountryPanel = countryCoveragePanel('Death country', stats.deathCountry, 'death',
      `Counts only people with a recorded death date, using the place on their first death event.${stats.deathCountry.excluded ? ` ${stats.deathCountry.excluded.toLocaleString()} ${stats.deathCountry.excluded === 1 ? 'person is' : 'people are'} not counted because no death date is recorded; this includes anyone who may be living.` : ''}`);

    const earliestPanel = reportPanel('Earliest recorded birth');
    if (earliest) {
      earliestPanel.append(reportPersonLink(earliest.person, 'report-earliest-name'));
      earliestPanel.append(reportElement('p', 'report-earliest-meta', [`Born ${earliest.birth.date}`, earliest.birth.place].filter(Boolean).join(' · ')));
      const tied = stats.births.filter((entry) => entry.key === earliest.key).length;
      if (tied > 1) earliestPanel.append(reportElement('p', 'report-note', `${tied} people share this earliest birth date.`));
      const runners = stats.births.slice(1, 6);
      if (runners.length) {
        const list = reportElement('ol', 'report-runners');
        list.start = 2;
        for (const entry of runners) {
          const item = document.createElement('li');
          item.append(reportPersonLink(entry.person), document.createTextNode(' '), reportElement('span', 'report-runner-date', `· ${entry.birth.date}`));
          list.append(item);
        }
        earliestPanel.append(list);
      }
      if (earliest.approximate) earliestPanel.append(reportElement('p', 'report-note', 'This date is approximate or a range, so it is compared using the first date it states.'));
    } else {
      earliestPanel.append(reportElement('p', 'report-empty', 'No birth dates are recorded in this tree.'));
    }
    const undated = stats.total - stats.births.length;
    if (undated) earliestPanel.append(reportElement('p', 'report-note', `${undated.toLocaleString()} ${undated === 1 ? 'person has' : 'people have'} no birth year recorded and ${undated === 1 ? 'is' : 'are'} not included.`));

    const birthsPanel = reportPanel('Births by decade');
    if (stats.decades.size) {
      const decades = [...stats.decades.keys()];
      const first = Math.min(...decades);
      const last = Math.max(...decades);
      const peak = Math.max(...stats.decades.values());
      const count = (last - first) / 10 + 1;
      const labelEvery = Math.max(1, Math.ceil(count / 12));
      const columns = reportElement('div', 'report-columns');
      columns.setAttribute('role', 'img');
      columns.setAttribute('aria-label', `Births by decade from the ${first}s to the ${last}s`);
      for (let decade = first, index = 0; decade <= last; decade += 10, index += 1) {
        const value = stats.decades.get(decade) || 0;
        const column = reportElement('div', 'report-column');
        column.title = `${decade}s: ${value.toLocaleString()} ${value === 1 ? 'birth' : 'births'}`;
        const bar = reportElement('div', `report-column-bar${value ? ' has-value' : ''}`);
        bar.style.height = `calc((100% - 18px) * ${value / peak})`;
        column.append(bar, reportElement('div', 'report-column-label', index % labelEvery === 0 ? `${decade}s` : ''));
        columns.append(column);
      }
      birthsPanel.append(columns);
      const peakDecade = [...stats.decades.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
      birthsPanel.append(reportElement('p', 'report-note', `${stats.births.length.toLocaleString()} people with a birth year, from the ${first}s to the ${last}s. Busiest decade: ${peakDecade[0]}s (${peakDecade[1].toLocaleString()}).`));
    } else {
      birthsPanel.append(reportElement('p', 'report-empty', 'No birth years are recorded in this tree.'));
    }

    const countryPanel = reportPanel('People by country', true);
    const countryRows = [...stats.countries.entries()].map(([country, ids]) => [country, ids.size])
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    if (countryRows.length) {
      appendReportBars(countryPanel, countryRows, 'countries', { flags: true });
      countryPanel.append(reportElement('p', 'report-note', `People are counted once per country where any of their life events took place, so totals can exceed the number of people.${stats.unmatchedPlaces.size ? ` ${stats.unmatchedPlaces.size.toLocaleString()} distinct place ${stats.unmatchedPlaces.size === 1 ? 'name does' : 'names do'} not include a recognised country.` : ''}`));
    } else {
      countryPanel.append(reportElement('p', 'report-empty', 'No recognised countries were found in the recorded places.'));
    }

    const surnamePanel = reportPanel('Most popular family surnames');
    const surnameRows = [...stats.surnames.values()].map(({ label, count }) => [label, count])
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    if (surnameRows.length) {
      appendReportBars(surnamePanel, surnameRows, 'surnames');
      const withSurname = surnameRows.reduce((sum, [, count]) => sum + count, 0);
      const withoutSurname = stats.total - withSurname;
      surnamePanel.append(reportElement('p', 'report-note', `Each person is counted once by their recorded surname. ${surnameRows.length.toLocaleString()} distinct ${surnameRows.length === 1 ? 'surname is' : 'surnames are'} recorded${withoutSurname ? `; ${withoutSurname.toLocaleString()} ${withoutSurname === 1 ? 'person has' : 'people have'} no surname and ${withoutSurname === 1 ? 'is' : 'are'} not included` : ''}.`));
    } else {
      surnamePanel.append(reportElement('p', 'report-empty', 'No surnames are recorded in this tree.'));
    }

    const occupationPanel = reportPanel('Most popular occupations', true);
    const occupationRows = [...stats.occupations.values()].map(({ label, count, descriptions }) => [label, count, [...descriptions].sort().join('; ')])
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    if (occupationRows.length) {
      appendReportBars(occupationPanel, occupationRows, 'categories');
      occupationPanel.append(reportElement('p', 'report-note', `${stats.withOccupation.toLocaleString()} people have an occupation entry. Each person is counted once per category using a 27-category report taxonomy; totals can exceed the number of people. Hover over a bar to see original descriptions -> standard occupations. Grouping is inferred from keywords, not a verified fact. Unknown / Miscellaneous includes unmapped entries; Spinster is grouped under Domestic / Unpaid but is a recorded status, not proof of an occupation. Original GEDCOM entries are unchanged.`));
    } else {
      occupationPanel.append(reportElement('p', 'report-empty', 'No occupations are recorded in this tree.'));
    }

    const historicalPanel = reportPanel('Historical context (approved links)');
    try {
      const trees = historicalLinksRead().trees;
      const tree = researchJournalTreeKey();
      const links = Object.prototype.hasOwnProperty.call(trees, tree) ? trees[tree] : {};
      const events = historicalEventsList();
      const analysis = historicalEventAnalysis(events, links, state.people);
      historicalPanel.append(reportElement('p', 'report-note', `${analysis.approvedPeople.toLocaleString()} ${analysis.approvedPeople === 1 ? 'person has' : 'people have'} approved context. Shared links do not establish shared experience or personal impact.`));
      const citationText = (event) => event.citations.map((citation) => `${citation.sourceId} [checked: ${citation.fields.join(', ') || 'not specified'}]${
        citation.notes ? `: ${citation.notes}` : ''}${citation.conflicts.length ? `; conflicting evidence: ${citation.conflicts.map((item) =>
          `${item.field}: ${item.value}${item.notes ? ` (${item.notes})` : ''}`).join(', ')}` : ''}`).join('; ') || 'No citations recorded';
      const list = reportElement('ul', 'report-runners');
      for (const { event, count } of analysis.approvedEvents.slice(0, 10)) {
        list.append(reportElement('li', '', `${event.title}: ${count.toLocaleString()} linked ${count === 1 ? 'person' : 'people'}. Sources: ${citationText(event)}.`));
      }
      if (list.children.length) historicalPanel.append(list);
      else historicalPanel.append(reportElement('p', 'report-empty', 'No approved historical context is linked.'));
      const familyButton = makeButton('Show shared family context', 'button button-secondary');
      const familyResults = reportElement('div', 'report-note');
      familyButton.addEventListener('click', () => {
        try {
          const shared = historicalSharedFamilyContext(state.families, links, state.people, events);
          familyResults.replaceChildren();
          for (const item of shared.results) {
            familyResults.append(reportElement('p', '', `Family record ${item.familyId}: ${item.count} people have approved links to ${item.event.title}. Sources: ${citationText(item.event)}.${item.commentary.length ? ` Research commentary: ${item.commentary.join(' ')}` : ''}`));
          }
          if (!shared.results.length) familyResults.append(reportElement('p', '', 'No family records have two people with approved links to the same event.'));
          if (shared.truncated) familyResults.append(reportElement('p', '', 'Showing the first 50 shared family links.'));
          familyButton.disabled = true;
        } catch (error) {
          console.error('Shared family context could not be read.', error);
          familyResults.replaceChildren(reportElement('p', 'form-error', 'Shared family context could not be read.'));
        }
      });
      historicalPanel.append(familyButton, familyResults);
    } catch (error) {
      console.error('Historical report could not be read.', error);
      historicalPanel.append(reportElement('p', 'form-error', 'Historical context could not be read.'));
    }

    charts.append(sexPanel, mediaPanel, birthCountryPanel, deathCountryPanel, earliestPanel, birthsPanel, countryPanel, surnamePanel, occupationPanel, historicalPanel);
    if (typeof familyEventsPanel === 'function') {
      try {
        const shared = reportPanel('Family Events');
        shared.append(familyEventsPanel(true));
        shared.append(familyEventButton('Open focused Family / Timeline / Research / Ancestor report', () => openFamilyEventReport(state.selectedId)));
        charts.append(shared);
      } catch (error) { console.error('Family Event report failed.', error); charts.append(reportElement('p', 'form-error', error.message)); }
    }
    elements.reportsContent.replaceChildren(cards, charts);
  }

  function printReports() {
    if (!state.reportsMode) return;
    if (printCleanup) printCleanup();
    const printedOn = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
    elements.printFooter.textContent = `Reports · ${state.fileName} · Printed ${printedOn} from Kinship Atlas · Private family research; may include living people.`;
    document.body.classList.add('print-reports');
    setPrintPageOrientation(null);
    const restoreTheme = forcePrintLightTheme();
    const cleanup = () => {
      printCleanup = null;
      window.removeEventListener('afterprint', cleanup);
      document.body.classList.remove('print-reports');
      elements.printFooter.textContent = '';
      restoreTheme();
    };
    printCleanup = cleanup;
    window.addEventListener('afterprint', cleanup);
    window.print();
  }

  // Printed pages are always light: a dark theme wastes ink and photos, charts
  // and maps are designed for the light palette. The current theme is restored
  // as soon as the print dialog closes.
  const printLightThemes = new Set(['dark']);
  function forcePrintLightTheme() {
    const root = document.documentElement;
    const previous = root.dataset.theme;
    if (!printLightThemes.has(previous)) return () => { };
    root.dataset.theme = 'heritage';
    // Any dark-mode stylesheet rules stop matching; also drop the dark
    // native-widget hint so form controls print light.
    const meta = document.querySelector('meta[name="color-scheme"]');
    const previousMeta = meta?.getAttribute('content');
    if (meta) meta.setAttribute('content', 'light');
    return () => {
      root.dataset.theme = previous;
      if (meta && previousMeta) meta.setAttribute('content', previousMeta);
    };
  }
