// ---------------------------------------------------------------------------
// 27. Administration centre
// ---------------------------------------------------------------------------
// Settings > Administration gathers the configuration tools that are not about
// the tree's data: the keyword rules behind media classification, the Historic
// City Names List, and changing the media folder.
//
// It replaces the two Settings menu entries those tools used to have
// (Historic City Names List and Select Media Folder). The menu entries and their
// click handlers are gone; each tool still opens exactly the dialog it always
// did, so nothing about the tools themselves changed.
//
// Layout follows Tree Maintenance: the page replaces the contents of the main
// panel, beside the directory and person record, rather than hiding the shell.

const administrationStorageKey = 'kinship-atlas:administration:v1';
let administrationMode = false;
let administrationSection = 'keywords';
// The rule being edited, or null when the form adds a new one.
let administrationEditingRuleId = '';

function administrationElements() {
  return {
    view: document.querySelector('#administrationView'),
    content: document.querySelector('#administrationContent'),
    fileName: document.querySelector('#administrationFileName')
  };
}

// ---------- Navigation ----------

const administrationSections = [
  { id: 'keywords', label: 'Keyword Classification Rules', icon: 'sliders' },
  { id: 'gazetteer', label: 'Historic City Names List', icon: 'map' },
  { id: 'media-folder', label: 'Change Media Folder', icon: 'folder' }
];

function renderAdministrationNav() {
  const nav = document.querySelector('#administrationNav');
  if (!nav) return;
  nav.replaceChildren();
  for (const section of administrationSections) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `administration-nav-item${administrationSection === section.id ? ' is-current' : ''}`;
    button.dataset.administrationSection = section.id;
    setButtonContent(button, section.icon, section.label);
    button.setAttribute('aria-current', administrationSection === section.id ? 'page' : 'false');
    nav.append(button);
  }
}

function renderAdministration() {
  const ui = administrationElements();
  if (!ui.view || !ui.content) return;
  if (ui.fileName) ui.fileName.textContent = state.fileName || 'No tree loaded';
  renderAdministrationNav();
  ui.content.replaceChildren();
  if (administrationSection === 'gazetteer') ui.content.append(administrationGazetteerPanel());
  else if (administrationSection === 'media-folder') ui.content.append(administrationMediaFolderPanel());
  else ui.content.append(administrationKeywordsPanel());
}

// ---------- Keyword rules ----------

function administrationKeywordsPanel() {
  const panel = document.createElement('section');
  panel.className = 'administration-panel';
  const heading = document.createElement('div');
  heading.className = 'administration-panel-head';
  const text = document.createElement('div');
  const h = document.createElement('h2');
  h.textContent = 'Keyword Classification Rules';
  const p = document.createElement('p');
  p.textContent = 'Each rule maps a keyword or phrase found in a source title or text to a media classification. When several rules match, the highest priority wins.';
  text.append(h, p);
  const actions = document.createElement('div');
  actions.className = 'administration-panel-actions';
  actions.append(
    administrationButton('Add rule', 'plus', { administrationAddRule: 'true' }),
    administrationButton('Import rules', 'import', { administrationImportRules: 'true' }),
    administrationButton('Export rules', 'save', { administrationExportRules: 'true' })
  );
  heading.append(text, actions);
  panel.append(heading);

  const rules = mediaClassificationAllRules();
  const table = document.createElement('div');
  table.className = 'administration-rule-table';
  const head = document.createElement('div');
  head.className = 'administration-rule-row administration-rule-head';
  for (const label of ['Keyword', 'Classification', 'Priority', 'Enabled', 'Description', '']) {
    const cell = document.createElement('span');
    cell.textContent = label;
    head.append(cell);
  }
  table.append(head);

  if (!rules.length) {
    const empty = document.createElement('p');
    empty.className = 'administration-empty';
    empty.textContent = 'No rules. Add one to start classifying attachments automatically.';
    table.append(empty);
  }

  for (const rule of rules) {
    const row = document.createElement('div');
    row.className = `administration-rule-row${rule.enabled === false ? ' is-disabled' : ''}`;
    row.dataset.administrationRule = rule.id;

    const keyword = document.createElement('span');
    keyword.className = 'administration-rule-keyword';
    keyword.textContent = rule.keyword;

    const classification = document.createElement('span');
    classification.textContent = mediaTypeLabelOf(rule.classification);

    const priority = document.createElement('span');
    priority.textContent = String(rule.priority);

    const enabled = document.createElement('label');
    enabled.className = 'administration-rule-enabled';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = rule.enabled !== false;
    box.dataset.administrationRuleEnabled = rule.id;
    box.setAttribute('aria-label', `Enable the "${rule.keyword}" rule`);
    enabled.append(box);

    const description = document.createElement('span');
    description.className = 'administration-rule-description';
    description.textContent = rule.description || '';

    const actionsCell = document.createElement('span');
    actionsCell.className = 'administration-rule-actions';
    actionsCell.append(
      administrationButton('Edit', 'edit', { administrationEditRule: rule.id }, 'button button-secondary administration-small'),
      administrationButton('Delete', 'trash', { administrationDeleteRule: rule.id }, 'button button-secondary administration-small administration-danger')
    );

    row.append(keyword, classification, priority, enabled, description, actionsCell);
    table.append(row);
  }
  panel.append(table);

  const editing = administrationEditingRuleId
    ? mediaClassificationAllRules().find((rule) => rule.id === administrationEditingRuleId)
    : null;
  panel.append(administrationRuleForm(editing || null));
  return panel;
}

function administrationRuleForm(rule) {
  const form = document.createElement('form');
  form.className = 'administration-rule-form';
  form.id = 'administrationRuleForm';
  form.addEventListener('submit', (event) => event.preventDefault());
  const h = document.createElement('h3');
  h.textContent = rule ? `Edit rule: ${rule.keyword}` : 'Add a rule';
  form.append(h);

  const fields = [
    ['keyword', 'Keyword', 'text', rule?.keyword || '', 'e.g. obituary'],
    ['priority', 'Priority (higher wins)', 'number', String(rule?.priority ?? 50), '100'],
    ['description', 'Description', 'text', rule?.description || '', 'Why this keyword maps to this classification']
  ];
  for (const [name, label, type, value, placeholder] of fields) {
    const field = document.createElement('label');
    field.className = 'administration-field';
    field.append(document.createTextNode(label));
    const input = document.createElement('input');
    input.type = type;
    input.name = name;
    input.value = value;
    input.placeholder = placeholder;
    if (type === 'number') { input.min = '0'; input.max = '1000'; }
    field.append(input);
    form.append(field);
  }
  const classification = document.createElement('label');
  classification.className = 'administration-field';
  classification.append(document.createTextNode('Classification'));
  const select = document.createElement('select');
  select.name = 'classification';
  for (const [id, label] of mediaTypeOptions) {
    if (id === 'unclassified') continue;
    select.append(new Option(label, id, false, id === rule?.classification));
  }
  classification.append(select);
  form.append(classification);

  const enabledLabel = document.createElement('label');
  enabledLabel.className = 'administration-field administration-field-check';
  const enabled = document.createElement('input');
  enabled.type = 'checkbox';
  enabled.name = 'enabled';
  enabled.checked = rule ? rule.enabled !== false : true;
  enabledLabel.append(enabled, document.createTextNode(' Enabled'));
  form.append(enabledLabel);

  const actions = document.createElement('div');
  actions.className = 'administration-form-actions';
  actions.append(administrationButton(rule ? 'Save rule' : 'Add rule', 'saved', { administrationSaveRule: 'true' }, 'button button-primary'));
  if (rule) actions.append(administrationButton('Cancel', '', { administrationCancelRuleEdit: 'true' }, 'button button-secondary'));
  form.append(actions);
  return form;
}

function administrationSaveRuleFromForm(form) {
  if (!form) return false;
  const data = new FormData(form);
  const keyword = String(data.get('keyword') || '').trim();
  if (!keyword) {
    showToast('A rule needs a keyword.');
    return false;
  }
  const rule = mediaClassificationNormalizeRule({
    id: administrationEditingRuleId || keyword.toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-'),
    keyword,
    classification: data.get('classification'),
    priority: Number(data.get('priority')) || 50,
    enabled: data.get('enabled') === 'on',
    description: data.get('description')
  });
  if (!rule) {
    showToast('Choose a classification for this rule.');
    return false;
  }
  const saved = mediaClassificationSaveRule(rule);
  administrationEditingRuleId = '';
  renderAdministration();
  showToast(saved ? `Rule "${rule.keyword}" saved.` : `Rule "${rule.keyword}" changed for this session only: this browser could not remember it.`);
  return true;
}

// Export writes the effective rule set, so a shared file reproduces exactly what
// this installation uses.
function administrationExportRules() {
  const rules = mediaClassificationAllRules();
  const payload = { version: 1, exported: new Date().toISOString(), rules };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'kinship-classification-rules.json';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`${rules.length} classification rules exported.`);
}

async function administrationImportRules(file) {
  if (!file) return;
  let text = '';
  try { text = await file.text(); } catch {
    showToast('That file could not be read.');
    return;
  }
  const { rules, rejected, error } = mediaClassificationImportRules(text);
  if (error) {
    showToast(error);
    return;
  }
  let imported = 0;
  for (const rule of rules) if (mediaClassificationSaveRule(rule)) imported += 1;
  renderAdministration();
  const parts = [`${imported} rule${imported === 1 ? '' : 's'} imported`];
  if (rejected) parts.push(`${rejected} could not be used`);
  showToast(`${parts.join(', ')}.`);
}

// ---------- Historic City Names List ----------

function administrationGazetteerPanel() {
  const panel = document.createElement('section');
  panel.className = 'administration-panel';
  const h = document.createElement('h2');
  h.textContent = 'Historic City Names List';
  const p = document.createElement('p');
  p.textContent = 'Search, add, edit, test-resolve and import or export the historic-to-modern place name translations that every place link in the app uses.';
  const actions = document.createElement('div');
  actions.className = 'administration-panel-actions';
  actions.append(administrationButton('Open the list', 'map', { administrationOpenGazetteer: 'true' }, 'button button-primary'));
  panel.append(h, p, actions);
  return panel;
}

// ---------- Change Media Folder ----------

function administrationMediaFolderPanel() {
  const panel = document.createElement('section');
  panel.className = 'administration-panel';
  const h = document.createElement('h2');
  h.textContent = 'Change Media Folder';
  const p = document.createElement('p');
  const folder = state.mediaDirectoryHandle?.name || state.mediaHelper?.folder || '';
  p.textContent = folder
    ? `This tree's media folder is "${folder}". Choosing a different folder re-matches the files the GEDCOM references.`
    : 'No media folder is linked to this tree yet. Choose the folder that holds its photos and documents.';
  const actions = document.createElement('div');
  actions.className = 'administration-panel-actions';
  const button = administrationButton(folder ? 'Change media folder' : 'Select media folder', 'folder', { administrationChooseMediaFolder: 'true' }, 'button button-primary');
  button.disabled = Boolean(elements?.mediaButton?.disabled) && !folder;
  actions.append(button);
  panel.append(h, p, actions);
  return panel;
}

// ---------- Page mode ----------
// Same pattern as Tree Maintenance: the page replaces the main panel's contents
// and leaves the directory and person record usable beside it.

function setAdministrationMode(on) {
  if (on && !state.people.size) {
    showToast('Open a GEDCOM first: administration works on the tree that is open.');
    return;
  }
  if (on) {
    setTreeWelcomeMode(false);
    // The full-page views hide the whole shell, so close them before the
    // dashboard needs it back.
    if (state.reportsMode) setReportsMode(false);
    if (state.mediaLibraryMode) setMediaLibraryMode(false);
    if (state.mapMode) setMapMode(false);
    if (state.treeMaintenanceMode) setTreeMaintenanceMode(false);
    if (favouritesModeIsOn()) setFavouritesMode(false);
    if (researchCentreModeIsOn()) setResearchCentreMode(false);
    elements.appShell.hidden = false;
  }
  administrationMode = Boolean(on);
  const ui = administrationElements();
  if (ui.view) ui.view.hidden = !on;
  elements.viewport.hidden = Boolean(on);
  document.querySelector('.main-panel .main-heading').hidden = Boolean(on);
  document.querySelector('.graph-footer').hidden = Boolean(on);
  document.querySelector('.main-panel').classList.toggle('administration-mode', Boolean(on));
  // Opening or closing Administration must not strand the alternating dashboard:
  // its counterpart is closed here, with its own panel class cleared, so whichever
  // page opens next starts from a clean main-panel layout.
  if (on && state.treeMaintenanceMode) {
    state.treeMaintenanceMode = false;
    const maintenance = document.querySelector('#treeMaintenanceView');
    if (maintenance) maintenance.hidden = true;
    document.querySelector('.main-panel').classList.remove('maintenance-mode');
  }
  if (on) renderAdministration();
}

function administrationModeIsOn() {
  return administrationMode;
}

function administrationButton(label, icon, data, className = 'button button-secondary') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  for (const [key, value] of Object.entries(data)) button.dataset[key] = value;
  if (icon) setButtonContent(button, icon, label);
  else button.textContent = label;
  return button;
}

// ---------- Wiring ----------

// One delegated listener for the whole page, so a re-render cannot leave a stale
// handler behind.
document.addEventListener('click', (event) => {
  const section = event.target.closest?.('[data-administration-section]');
  if (section) {
    event.preventDefault();
    administrationSection = section.dataset.administrationSection;
    administrationEditingRuleId = '';
    renderAdministration();
    return;
  }
  if (event.target.closest?.('[data-administration-add-rule]')) {
    event.preventDefault();
    administrationEditingRuleId = '';
    const form = document.querySelector('#administrationRuleForm');
    form?.scrollIntoView({ block: 'nearest' });
    form?.querySelector('input[name="keyword"]')?.focus();
    return;
  }
  const editRule = event.target.closest?.('[data-administration-edit-rule]');
  if (editRule) {
    event.preventDefault();
    administrationEditingRuleId = editRule.dataset.administrationEditRule;
    renderAdministration();
    document.querySelector('#administrationRuleForm input[name="keyword"]')?.focus();
    return;
  }
  const deleteRule = event.target.closest?.('[data-administration-delete-rule]');
  if (deleteRule) {
    event.preventDefault();
    const id = deleteRule.dataset.administrationDeleteRule;
    if (mediaClassificationDeleteRule(id)) {
      administrationEditingRuleId = '';
      renderAdministration();
      showToast('Rule deleted.');
    } else {
      showToast('That rule could not be deleted.');
    }
    return;
  }
  if (event.target.closest?.('[data-administration-save-rule]')) {
    event.preventDefault();
    administrationSaveRuleFromForm(document.querySelector('#administrationRuleForm'));
    return;
  }
  if (event.target.closest?.('[data-administration-cancel-rule-edit]')) {
    event.preventDefault();
    administrationEditingRuleId = '';
    renderAdministration();
    return;
  }
  if (event.target.closest?.('[data-administration-export-rules]')) {
    event.preventDefault();
    administrationExportRules();
    return;
  }
  if (event.target.closest?.('[data-administration-import-rules]')) {
    event.preventDefault();
    const input = document.querySelector('#administrationRuleImport');
    if (input) { input.value = ''; input.click(); }
    return;
  }
  if (event.target.closest?.('[data-administration-open-gazetteer]')) {
    event.preventDefault();
    window.KinshipHistoricalGazetteer?.openDialog?.();
    return;
  }
  if (event.target.closest?.('[data-administration-choose-media-folder]')) {
    event.preventDefault();
    // The existing media-folder picker does all the work; it is simply reached
    // from here now instead of from its own Settings entry.
    elements?.mediaButton?.click?.();
    return;
  }
});

// Ticking Enabled writes straight through to the saved rule.
document.addEventListener('change', (event) => {
  const box = event.target.closest?.('[data-administration-rule-enabled]');
  if (!box) return;
  if (mediaClassificationSetRuleEnabled(box.dataset.administrationRuleEnabled, box.checked)) {
    renderAdministration();
  } else {
    showToast('That rule could not be saved.');
  }
});

document.querySelector('#administrationRuleImport')?.addEventListener('change', (event) => {
  administrationImportRules(event.target.files?.[0]);
  event.target.value = '';
});

document.querySelector('#administrationBackButton')?.addEventListener('click', () => setAdministrationMode(false));

// Public surface, matching the other views.
window.KinshipAdministration = {
  open: () => setAdministrationMode(true),
  close: () => setAdministrationMode(false),
  show: (section) => { administrationSection = section || 'keywords'; setAdministrationMode(true); },
  refresh: renderAdministration,
  rules: mediaClassificationAllRules,
  saveRule: mediaClassificationSaveRule,
  deleteRule: mediaClassificationDeleteRule,
  exportRules: administrationExportRules
};
