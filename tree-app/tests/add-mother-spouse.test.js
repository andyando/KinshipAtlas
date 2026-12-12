'use strict';
// End-to-end repro of adding an existing mother (Melanie Jeanne Smith) to
// Michael ExampleFamily6 through the vacant-role family F713 whose father (AExample9
// Franklin ExampleFamily6) already has spouse relationships.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

function harness() {
  const nodes = new Map();
  function node(tag = 'div') {
    let value = '';
    const element = {
      tag, children: [], dataset: {}, hidden: false,
      get value() { return value; },
      set value(next) { value = next; },
      get options() { return element.children; },
      append(...children) {
        this.children.push(...children);
        if (tag === 'select' && children.length && this.children.length === children.length) value = children[0].value;
      },
      replaceChildren(...children) { this.children = []; value = ''; this.append(...children); },
      closest() { return this; },
      querySelectorAll() { return []; },
      setAttribute(name, next) { this[name] = next; },
      focus() {},
      addEventListener(type, handler) { (element.handlers[type] ||= []).push(handler); },
      handlers: {}
    };
    return element;
  }
  const field = (id) => {
    if (!nodes.has(id)) nodes.set(id, node(['relativeFamily', 'relativeSpouse', 'relativeExistingPerson', 'relativeType', 'relativeMode', 'relativeParentRole'].includes(id) ? 'select' : 'input'));
    return nodes.get(id);
  };
  const people = new Map([
    ['I220', { id: 'I220', name: 'Michael ExampleFamily6', sex: 'M', events: [], parentFamilyIds: ['F713'], spouseFamilyIds: [] }],
    ['I219', { id: 'I219', name: 'AExample9 Franklin ExampleFamily6', sex: 'M', events: [], parentFamilyIds: [], spouseFamilyIds: ['F713', 'F714', 'F716'] }],
    ['I238', { id: 'I238', name: 'Melanie Jeanne Smith', sex: 'F', events: [], parentFamilyIds: [], spouseFamilyIds: ['F716'] }],
    ['I235', { id: 'I235', name: 'Pamela Irene Hill', sex: 'F', events: [], parentFamilyIds: [], spouseFamilyIds: ['F714'] }]
  ]);
  const state = {
    selectedId: 'I220', people,
    families: new Map([
      ['F713', { id: 'F713', husbandId: 'I219', wifeId: '', childIds: ['I220'] }],
      ['F714', { id: 'F714', husbandId: 'I219', wifeId: 'I235', childIds: [] }],
      ['F716', { id: 'F716', husbandId: 'I219', wifeId: 'I238', childIds: [] }]
    ]),
    gedcomRecords: [
      ...[...people.keys()].map((id) => ({ xref: id, tag: 'INDI', lines: [`0 @${id}@ INDI`, `1 NAME ${people.get(id).name}`] })),
      { xref: 'F713', tag: 'FAM', lines: ['0 @F713@ FAM', '1 HUSB @I219@', '1 CHIL @I220@'] },
      { xref: 'F714', tag: 'FAM', lines: ['0 @F714@ FAM', '1 HUSB @I219@', '1 WIFE @I235@'] },
      { xref: 'F716', tag: 'FAM', lines: ['0 @F716@ FAM', '1 HUSB @I219@', '1 WIFE @I238@'] }
    ]
  };
  const elements = {
    relativeType: field('relativeType'),
    relativeParentRole: field('relativeParentRole'),
    relativeParentRoleField: field('relativeParentRoleField'),
    addRelativeForm: Object.assign(field('addRelativeForm'), {
      reset() { for (const entry of nodes.values()) if (entry !== field('addRelativeForm')) entry.value = ''; }
    }),
    addRelativeDialog: { showModal() {}, close() {} }
  };
  const context = vm.createContext({
    state, elements,
    ensurePersonMediaFolders: async () => 0,
    document: { querySelector: (selector) => field(selector.slice(1)), getElementById: field, createElement: node },
    personName: (id) => people.get(id)?.name,
    lifespan: () => '',
    partnersOf: (personId) => {
      const out = [];
      for (const family of state.families.values()) {
        if (family.husbandId === personId && family.wifeId) out.push({ id: family.wifeId, family });
        if (family.wifeId === personId && family.husbandId) out.push({ id: family.husbandId, family });
      }
      return out;
    },
    normalizeDirectoryName: (text) => (text || '').toLowerCase(),
    showToast() {},
    cleanGedcomValue: (value) => (value || '').trim(),
    enteredGedcomDate: (value) => value,
    nextGedcomXref: (prefix) => `${prefix}NEW`,
    appendRecordLine: (record, line) => { if (!record.lines.includes(line)) record.lines.push(line); },
    addRecordBeforeTrailer: (record) => state.gedcomRecords.push(record),
    refreshAfterGedcomMutation: () => {}
  });
  const fnStart = source.indexOf('  function existingRelativeCandidates(');
  const fnEnd = source.indexOf('  const relationshipSentences =');
  vm.runInContext(source.slice(fnStart, fnEnd), context);
  const listenerStart = source.indexOf("  elements.addRelativeForm.addEventListener('submit'");
  const listenerEnd = source.indexOf("  document.querySelector('#relativeSearch').addEventListener", listenerStart);
  vm.runInContext(source.slice(listenerStart, listenerEnd), context);
  return { context, state, field };
}

function openDialogForMichael(h) {
  h.context.event = { target: { closest: () => ({ dataset: { addRelation: 'PARENT', parentRole: 'WIFE', parentFamilyId: 'F713' } }) } };
  const clickHandlerStart = source.indexOf("    const addRelationButton = event.target.closest('button[data-add-relation]');");
  const clickHandlerEnd = source.indexOf('    const editRelationButton =', clickHandlerStart);
  vm.runInContext(`(function(){ ${source.slice(clickHandlerStart, clickHandlerEnd)} })();`, h.context);
  h.field('relativeMode').value = 'EXISTING';
  h.field('relativeMode').handlers.change.forEach((handler) => handler());
}

async function submit(h) {
  const submitEvent = { preventDefault() {} };
  for (const handler of h.field('addRelativeForm').handlers.submit || []) await handler(submitEvent);
}

test('picking Melanie in the Select person list links her as mother', async () => {
  const h = harness();
  openDialogForMichael(h);
  assert.equal(h.field('relativeFamily').value, 'F713');
  h.field('relativeExistingPerson').value = 'I238';
  await submit(h);
  const family = h.state.gedcomRecords.find((record) => record.xref === 'F713');
  assert.ok(family.lines.includes('1 WIFE @I238@'), `lines: ${family.lines.join(' | ')}`);
});

test('the other-parent choice cannot replace the required Select person choice', async () => {
  const h = harness();
  openDialogForMichael(h);
  const before = JSON.stringify(h.state.gedcomRecords);
  h.field('relativeSpouse').value = 'I238';
  await submit(h);
  assert.equal(JSON.stringify(h.state.gedcomRecords), before);
  assert.equal(h.field('relativeError').hidden, false);
  assert.match(h.field('relativeError').textContent, /Select person/);
});

const spouseOptions = (h) => h.field('relativeSpouse').options.filter((option) => option.value).map((option) => option.value);
const change = (h, id, value) => {
  h.field(id).value = value;
  for (const handler of h.field(id).handlers.change || []) handler();
};

test('parent spouse choices follow Select person, not the child or existing parent', () => {
  const h = harness();
  h.state.families.set('F800', { id: 'F800', husbandId: 'I220', wifeId: 'I235', childIds: [] });
  openDialogForMichael(h);
  assert.deepEqual(spouseOptions(h), []);
  change(h, 'relativeExistingPerson', 'I238');
  assert.deepEqual(spouseOptions(h), ['I219']);
  change(h, 'relativeSpouse', 'I219');
  change(h, 'relativeExistingPerson', 'I235');
  assert.deepEqual(spouseOptions(h), ['I219']);
  assert.equal(h.field('relativeSpouse').value, '', 'do not carry a choice across people');
  change(h, 'relativeExistingPerson', '');
  assert.deepEqual(spouseOptions(h), []);
});

test('searching away the selected parent clears their spouse choices', () => {
  const h = harness();
  openDialogForMichael(h);
  change(h, 'relativeExistingPerson', 'I238');
  change(h, 'relativeSpouse', 'I219');
  h.field('relativeSearch').value = 'no matches';
  h.context.syncExistingRelativeChoices();
  assert.equal(h.field('relativeExistingPerson').value, '');
  assert.deepEqual(spouseOptions(h), []);
  assert.equal(h.field('relativeSpouse').dataset.selected, 'false');
});

test('a sole spouse is automatically selected for a child, excluding the parents\u2019 spouses', async () => {
  const h = harness();
  h.state.selectedId = 'I238';
  h.state.families.set('F800', { id: 'F800', husbandId: 'I219', wifeId: '', childIds: ['I238'] });
  h.context.openRelativeEditor('CHILD');
  assert.deepEqual(spouseOptions(h), ['I219']);
  assert.equal(h.field('relativeSpouse').value, 'I219');
  assert.equal(h.field('relativeSpouse').dataset.selected, 'true');
  assert.equal(h.field('relativeSpouseField').hidden, false);
  h.field('relativeGivenName').value = 'Fictional Child';
  await submit(h);
  const family = h.state.gedcomRecords.find((record) => record.xref === 'FNEW');
  assert.ok(family.lines.includes('1 WIFE @I238@'));
  assert.ok(family.lines.includes('1 HUSB @I219@'));
  assert.ok(family.lines.includes('1 CHIL @INEW@'));
});

test('child choices deduplicate spouses, preserve None, and reset when reopening', () => {
  const h = harness();
  h.state.selectedId = 'I238';
  h.state.families.set('F800', { id: 'F800', husbandId: 'I219', wifeId: 'I238', childIds: [] });
  h.context.openRelativeEditor('CHILD');
  assert.deepEqual(spouseOptions(h), ['I219']);
  change(h, 'relativeSpouse', '');
  h.context.syncRelativeEntryMode();
  assert.equal(h.field('relativeSpouse').value, '');
  assert.equal(h.field('relativeSpouse').dataset.selected, 'false');
  h.context.openRelativeEditor('CHILD');
  assert.equal(h.field('relativeSpouse').value, 'I219');
});

test('child choices with no spouse or multiple spouses do not automatically select one', () => {
  const h = harness();
  h.context.openRelativeEditor('CHILD');
  assert.deepEqual(spouseOptions(h), []);
  assert.equal(h.field('relativeSpouse').value, '');
  h.state.selectedId = 'I219';
  h.context.openRelativeEditor('CHILD');
  assert.deepEqual(spouseOptions(h), ['I235', 'I238']);
  assert.equal(h.field('relativeSpouse').value, '');
  change(h, 'relativeSpouse', 'I238');
  assert.equal(h.field('relativeSpouse').dataset.selected, 'true');
});

test('creating a new parent hides, disables and clears other-parent choices before saving', async () => {
  const h = harness();
  openDialogForMichael(h);
  change(h, 'relativeExistingPerson', 'I238');
  change(h, 'relativeSpouse', 'I219');
  change(h, 'relativeMode', 'NEW');
  assert.equal(h.field('relativeSpouseField').hidden, true);
  assert.equal(h.field('relativeSpouse').disabled, true);
  assert.equal(h.field('relativeSpouse').value, '');
  h.field('relativeFamily').value = '';
  h.field('relativeGivenName').value = 'Fictional Parent';
  await submit(h);
  const family = h.state.gedcomRecords.find((record) => record.xref === 'FNEW');
  assert.deepEqual(Array.from(family.lines), ['0 @FNEW@ FAM', '1 WIFE @INEW@', '1 CHIL @I220@']);
});

test('an existing parent and their selected spouse are saved as the two parents of a separate family', async () => {
  const h = harness();
  openDialogForMichael(h);
  change(h, 'relativeExistingPerson', 'I238');
  change(h, 'relativeSpouse', 'I219');
  h.field('relativeFamily').value = '';
  await submit(h);
  const family = h.state.gedcomRecords.find((record) => record.xref === 'FNEW');
  assert.deepEqual(Array.from(family.lines), ['0 @FNEW@ FAM', '1 HUSB @I219@', '1 WIFE @I238@', '1 CHIL @I220@']);
});
