// ---------------------------------------------------------------------------
// 23e. Research Centre preferences
// ---------------------------------------------------------------------------
// Remembers how the user left the Research Centre: active tab, quick filter, gap
// severity filter, sort order and the summary-scope filter. Stored per GEDCOM
// through the existing selections layer, so it survives a reload and never leaks
// between trees.
//
// Preferences are deliberately small and validated on read: an unknown tab or
// sort falls back to the default instead of breaking the page.

const researchPreferenceStorageKey = 'kinship-atlas:research-preferences:v1';

const researchPreferenceDefaults = {
  tab: 'dashboard',
  quickFilter: '',            // '', conflicts, gaps, recommendations, investigating, low-confidence, queue
  gapSeverity: '',            // '', high, medium, low
  statusScope: 'open',        // open, active, all
  gapSort: 'severity',        // severity, length, newest, oldest, person, birth, country
  confidenceSort: ''          // '', highest, lowest
};

let researchPreferencesLoadedKey = '';
let researchPreferencesValue = { ...researchPreferenceDefaults };

const researchPreferenceTabs = ['dashboard', 'opportunities', 'backlog', 'board', 'brick-walls', 'sources', 'notable', 'statistics', 'completed'];
const researchPreferenceQuickFilters = ['', 'conflicts', 'gaps', 'recommendations', 'investigating', 'low-confidence', 'queue'];
const researchPreferenceScopes = ['open', 'active', 'all'];
const researchPreferenceGapSorts = ['severity', 'length', 'newest', 'oldest', 'person', 'birth', 'country'];

function researchPreferenceTreeKey() {
  return state.fileName || '(no tree)';
}

function researchPreferences() {
  const key = researchPreferenceTreeKey();
  if (researchPreferencesLoadedKey === key) return researchPreferencesValue;
  researchPreferencesLoadedKey = key;
  researchPreferencesValue = { ...researchPreferenceDefaults };
  let saved = null;
  try { saved = readSelection(researchPreferenceStorageKey); } catch { saved = null; }
  const trees = saved && typeof saved === 'object' && saved.trees && typeof saved.trees === 'object' ? saved.trees : {};
  const stored = trees[key] && typeof trees[key] === 'object' ? trees[key] : {};
  if (researchPreferenceTabs.includes(stored.tab)) researchPreferencesValue.tab = stored.tab;
  if (researchPreferenceQuickFilters.includes(stored.quickFilter)) researchPreferencesValue.quickFilter = stored.quickFilter;
  if (['', 'high', 'medium', 'low'].includes(stored.gapSeverity)) researchPreferencesValue.gapSeverity = stored.gapSeverity;
  if (researchPreferenceScopes.includes(stored.statusScope)) researchPreferencesValue.statusScope = stored.statusScope;
  if (researchPreferenceGapSorts.includes(stored.gapSort)) researchPreferencesValue.gapSort = stored.gapSort;
  if (['', 'highest', 'lowest'].includes(stored.confidenceSort)) researchPreferencesValue.confidenceSort = stored.confidenceSort;
  return researchPreferencesValue;
}

function researchPreferencesSave() {
  let saved = null;
  try { saved = readSelection(researchPreferenceStorageKey); } catch { saved = null; }
  const trees = saved && typeof saved === 'object' && saved.trees && typeof saved.trees === 'object' ? { ...saved.trees } : {};
  trees[researchPreferenceTreeKey()] = { ...researchPreferencesValue };
  try { storeSelection(researchPreferenceStorageKey, { version: 1, trees }); } catch { /* storage full */ }
}

// Merge one preference and persist. Only known keys are accepted.
function researchPreferencesSet(key, value) {
  if (!(key in researchPreferenceDefaults)) return false;
  researchPreferences();
  researchPreferencesValue[key] = value;
  researchPreferencesSave();
  return true;
}
