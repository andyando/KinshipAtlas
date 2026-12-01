'use strict';
// The 2026-11-28 Research Centre fixes: the score badge on the person record, the
// preview/workspace split, gap cards, task wording, the Home Person escape from
// full-page views, the welcome actions and the removal of the public records panel.
// The source is sliced out of app.js, the same way the other view tests work.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function slice(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `missing ${startMarker}`);
  return source.slice(start, end);
}

test('the detail hero places the score badge in a row with the GEDCOM id', () => {
  const hero = slice('const id = document.createElement(\'span\'); id.className = \'detail-id\'', 'hero.append(portraitRow, kicker, title, life, id)');
  assert.match(hero, /researchScoreBadge/, 'the badge is created beside the id');
  assert.match(source, /scoreRow\.className = 'detail-score-row';\s*scoreRow\.append\(id, scoreBadge\);/, 'the badge and the id share one row');
  // The badge must not be inserted with .after() while detached: that is a no-op.
  assert.ok(!/id\.after\(document\.createTextNode/.test(source), 'no detached .after() insertion');
});

test('the score badge opens the workspace and falls back to the preview', () => {
  const opener = slice('function researchOpenWorkspace(personId)', 'function researchOpenPerson(personId)');
  assert.match(opener, /researchIsInBacklog\(personId\) \? 'workspace' : 'preview'/, 'backlog people open the workspace, others the preview');
  assert.match(opener, /setResearchCentreMode\(true\)/, 'it opens the page');
  assert.match(source, /\[data-research-score-open\]/, 'the badge click is delegated');
});

test('the preview renders a person with no research record without throwing', () => {
  const workspace = slice('function renderResearchWorkspace(container)', 'function renderResearchPreview(container)');
  // Every record read must be optional, because a preview has no record.
  assert.ok(!/(?<![\w.?])record\.researchTasks/.test(workspace), 'no bare record.researchTasks');
  assert.ok(!/(?<![\w.?])record\.activity/.test(workspace), 'no bare record.activity');
  assert.match(workspace, /const recordTasks = record\?\.researchTasks \|\| \[\]/, 'tasks are optional');
  assert.ok(!workspace.includes('researchSection(\'Activity Timeline\''), 'the activity timeline is not rendered');
  assert.match(workspace, /inBacklog/, 'the backlog controls are conditional');
});

test('missing information is a card grid after the research notes', () => {
  const workspace = slice('function renderResearchWorkspace(container)', 'function renderResearchPreview(container)');
  assert.ok(workspace.indexOf('section.append(notes)') < workspace.indexOf('researchMissingInformation(facts'),
    'the gaps section is appended after the notes');
  assert.ok(!workspace.includes('research-gap-list'), 'the old list is gone');
  const gaps = slice('function researchMissingInformation(facts', '// One sentence saying what the record is missing');
  assert.match(gaps, /research-gap-grid/, 'a grid hosts the cards');
  assert.match(gaps, /research-gap-card-detail/, 'each card explains the gap');
  assert.match(gaps, /research-gap-card-action-line/, 'each card suggests an action');
  assert.match(gaps, /Add Task/, 'each card offers Add Task');
  assert.match(gaps, /researchTaskFromOpportunity: type\.id/, 'the button targets that gap');
  assert.match(slice('function researchGapDetail(type, facts)', 'function renderResearchSources(container)'), /case 'missing-birth': return/, 'every gap has wording');
});

test('the gap grid renders as many columns as the width allows', () => {
  const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  assert.match(css, /\.research-gap-grid\s*\{[^}]*grid-template-columns: repeat\(auto-fit, minmax\(240px, 1fr\)\)/, 'auto-fit columns');
  assert.match(css, /\.research-gap-card-detail\s*\{[^}]*overflow-wrap: anywhere/, 'long text wraps instead of clipping');
  assert.match(css, /\.research-gap-card-actions\s*\{[^}]*flex-wrap: wrap/, 'actions wrap inside a narrow card');
});

test('a task created from a gap names the gap and the action', () => {
  const handler = slice("const taskFromOpportunity = target.closest?.('[data-research-task-from-opportunity]')", 'const taskAdd =');
  assert.match(handler, /researchSuggestionMap\[typeId\] \|\| type\.task/, 'the task uses the suggestion wording');
  assert.match(handler, /— \$\{type\.label\.toLowerCase\(\)\}/, 'the task names the missing information');
  assert.ok(!/Research this gap/.test(source), 'the placeholder wording is gone');
  assert.match(handler, /researchAddToBacklog\(personId\)/, 'a preview adds the person before storing the task');
});

test('quiet buttons are readable on the light Research Centre page', () => {
  const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  assert.match(css, /\.button-quiet\s*\{\s*color: var\(--green\)/, 'quiet buttons use the accent on light pages');
  assert.match(css, /\.topbar \.button-quiet\s*\{[^}]*color: #d7e3dd/, 'the dark top bar keeps its pale label');
  // The Research Centre must not use the quiet style at all: it is a light page.
  const page = slice("const researchStorageKey =", 'function syncResearchCentreControls()');
  assert.ok(!page.includes('button-quiet'), 'no quiet buttons inside the Research Centre');
});

test('Home Person leaves the full-page views before showing the tree', () => {
  const home = slice('function showPrimaryPersonRelationshipMap()', 'function togglePrimaryPerson(');
  for (const mode of ['setFavouritesMode(false)', 'setResearchCentreMode(false)', 'setMediaLibraryMode(false)', 'setReportsMode(false)']) {
    assert.ok(home.includes(mode), `${mode} is called`);
  }
  assert.ok(home.indexOf('setResearchCentreMode(false)') < home.indexOf('setFocus(state.primaryPersonId)'), 'the view closes before the focus');
});

test('the welcome dashboard replaces the old Home Person jump button', () => {
  // The welcome screen is now a dashboard; the full-width "Go to Home/Default
  // Person in Tree" button was removed because the Home Person card performs the
  // same job with more context.
  assert.ok(!source.includes("'Go to Home/Default Person in Tree'"), 'the old home-map button is removed');
  assert.match(source, /function dashboardHomePerson\(/, 'the Home Person card is rendered');
  assert.match(source, /function dashboardRecentActivity\(/, 'recent activity is rendered');
  assert.match(source, /function dashboardContinueResearch\(/, 'continue research is rendered');
  assert.match(source, /function dashboardGedcomActivity\(/, 'recent GEDCOM activity is rendered');
  assert.match(source, /'Open Research Workspace'/, 'the Home Person card offers the research workspace');
});

test('the public records panel is gone and its providers are research sources', () => {
  assert.ok(!html.includes('id="researchDialog"'), 'the dialog is removed');
  assert.ok(!source.includes('function openPublicRecordsDialog'), 'its opener is removed');
  assert.ok(!source.includes('data-public-records-search'), 'the person record button is removed');

  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'data', 'research-sources.js'), 'utf8'), sandbox);
  const ids = new Set(sandbox.window.KINSHIP_RESEARCH_SOURCES.sources.map((entry) => entry.id));
  for (const id of ['openarchives', 'wikitree', 'europeana', 'dpla', 'archiveorg', 'findagrave']) {
    assert.ok(ids.has(id), `${id} is in the source library`);
  }
});
