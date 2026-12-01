'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

function harness() {
  const saved = new Map();
  let canSave = true;
  const context = vm.createContext({
    state: { fileName: 'example.ged' },
    readSelection: (key) => saved.has(key) ? JSON.parse(JSON.stringify(saved.get(key))) : null,
    storeSelection: (key, value) => {
      if (!canSave) return false;
      saved.set(key, JSON.parse(JSON.stringify(value)));
      return true;
    }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', '23b-research-journal.js'), 'utf8') + `
    this.api = { journalEntries, journalSaveEntry, journalDeleteEntry, hypothesesFor,
      hypothesisSave, hypothesisDelete, journalMigrateWorkspaceNotes,
      reload() { researchJournalLoadedKey = ''; },
      tree(name) { state.fileName = name; } };`, context);
  return { api: context.api, setCanSave: (value) => { canSave = value; } };
}

test('Workspace migration preserves existing journal, hypotheses, long notes and unknown dates', () => {
  const { api } = harness();
  api.journalSaveEntry('I1', { id: 'existing', type: 'search', date: '2026-01-02', notes: 'Existing search' });
  api.hypothesisSave('I1', { id: 'theory', title: 'Unproven theory', confidence: 40 });
  const legacy = ' '.repeat(7999) + '\u{1F4DD}' + 'Original notes\n'.repeat(700);
  assert.equal(api.journalMigrateWorkspaceNotes('I1', legacy), true);
  const migrated = api.journalEntries('I1').filter((entry) => entry.id !== 'existing');
  assert.equal(migrated.map((entry) => entry.notes).join(''), legacy);
  assert.ok(migrated.every((entry) => entry.date === '' && entry.notes.length <= 8000));
  assert.equal(api.hypothesesFor('I1')[0].confidence, 40);
  assert.equal(api.journalMigrateWorkspaceNotes('I1', legacy), true);
  assert.equal(api.journalEntries('I1').length, migrated.length + 1);
  api.reload();
  for (const entry of api.journalEntries('I1')) assert.equal(api.journalDeleteEntry('I1', entry.id), true);
  api.reload();
  assert.equal(api.journalMigrateWorkspaceNotes('I1', legacy), true);
  assert.equal(api.journalEntries('I1').length, 0, 'old notes do not resurrect deleted entries');
  api.tree('other.ged');
  assert.equal(api.journalEntries('I1').length, 0);
  assert.equal(api.hypothesesFor('I1').length, 0);
});

test('failed journal and hypothesis writes retain previous values, and migration can be retried', () => {
  const { api, setCanSave } = harness();
  api.journalSaveEntry('I1', { id: 'note', notes: 'Keep this note' });
  api.hypothesisSave('I1', { id: 'theory', title: 'Keep this theory' });
  setCanSave(false);
  assert.equal(api.journalMigrateWorkspaceNotes('I1', 'Original Workspace text'), false);
  assert.equal(api.journalSaveEntry('I1', { id: 'note', notes: 'Unsaved edit' }), null);
  assert.equal(api.journalDeleteEntry('I1', 'note'), false);
  assert.equal(api.journalEntries('I1')[0].notes, 'Keep this note');
  assert.equal(api.hypothesisSave('I1', { id: 'theory', title: 'Unsaved theory' }), null);
  assert.equal(api.hypothesisDelete('I1', 'theory'), false);
  assert.equal(api.hypothesesFor('I1')[0].title, 'Keep this theory');
  setCanSave(true);
  assert.equal(api.journalMigrateWorkspaceNotes('I1', 'Original Workspace text'), true);
  assert.equal(api.journalEntries('I1').length, 2);
  api.reload();
  assert.equal(api.journalEntries('I1').length, 2);
});
