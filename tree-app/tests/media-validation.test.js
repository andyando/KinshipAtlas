'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const core = require('../helpers/media-organise.js');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
function slice(start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `missing ${start}`);
  return source.slice(from, to);
}

const gedcom = [
  '0 HEAD', '1 FILE tree.ged', '1 GEDC', '2 VERS 5.5.1',
  '0 @I1@ INDI', '1 NAME Alex /Example/',
  '1 BIRT', '2 DATE 1850', '2 OBJE', '3 FILE missing.jpg', '4 FORM jpg', '3 TITL Old scan',
  '1 DEAT', '2 DATE 1920', '2 OBJE', '3 FILE missing.jpg',
  '1 OBJE @M1@', '1 OBJE @M2@', '1 OBJE', '2 FILE good.jpg', '1 FAMS @F1@',
  '0 @I2@ INDI', '1 NAME Robin /Example/', '1 OBJE @M1@', '1 OBJE @M2@',
  '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 MARR', '2 DATE 1870',
  '2 OBJE', '3 FILE', '2 NOTE Keep this wedding note.',
  '0 @M1@ OBJE', '1 FILE shared-missing.jpg', '2 FORM jpg', '1 FILE good.jpg', '1 TITL Shared scans',
  '0 @M2@ OBJE', '1 FILE https://example.invalid/bad.jpg', '1 TITL Broken scan',
  '0 @S1@ SOUR', '1 TITL Example register', '1 OBJE', '2 FILE source-missing.jpg',
  '0 @M3@ OBJE', '1 FILE unsupported.xyz', '0 TRLR'
].join('\r\n');

function harness({ linked = true } = {}) {
  let saves = 0;
  const context = vm.createContext({
    console, Set, Map,
    eventTags: new Set(['BIRT', 'DEAT', 'MARR']),
    eventNames: { BIRT: 'Birth', DEAT: 'Death', MARR: 'Marriage' },
    isSupportedAttachment: (name) => /\.(jpg|png)$/i.test(name),
    attachmentKindLabel: () => 'Image',
    treeMaintenanceIsMediaLinked: () => linked,
    refreshDirectoryFilters() {},
    elements: { peopleCount: {} },
    savePrimaryMedia: () => true,
    saveAdditionalMedia: () => { saves += 1; return true; },
    render() {}
  });
  context.readSelection = () => ({});
  context.mediaOrganiseHelpers = () => core;
  context.mediaPersonFolderName = (id) => id;
  vm.runInContext(fs.readFileSync(path.join(root, 'src', 'modules', '03-gedcom-primitives.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(root, 'src', 'modules', '05-gedcom-parse.js'), 'utf8'), context);
  vm.runInContext(slice('  function normalizeMediaPath(', '  function isImageFile('), context);
  vm.runInContext(slice('  function removeMediaReferences(', '  function pendingEventBlock('), context);
  vm.runInContext(slice('  function reparseGedcomRecords()', '  function refreshAfterGedcomMutation('), context);
  context.text = gedcom;
  vm.runInContext(`
    const parsed = parseGedcom(text);
    const file = { name: 'good.jpg' };
    const state = {
      ...parsed, selectedId: 'I2', history: ['I1', 'I2'], historyIndex: 1,
      mediaIndex: { byName: new Map([['good.jpg', [file]]]) },
      mediaRelativePaths: new Map([[file, 'good.jpg']]),
      additionalMedia: new Map([['I1', ['missing.jpg']], ['I2', ['good.jpg']]]),
      primaryMedia: new Map([['I1', 'missing.jpg']])
    };
    function mediaPathsForPerson(id) { return state.people.get(id)?.mediaPaths || []; }
    function markGedcomDirty() {
      state.gedcomDirty = true;
      state.gedcomText = serializeGedcomRecords(state.gedcomRecords);
    }
  `, context);
  vm.runInContext(slice('const mediaValidationKinds =', 'window.KinshipMediaValidation ='), context);
  vm.runInContext(slice('  function mediaOrganiseFolderOwnerOf(', '  // Every media file under the folder open in this tab'), context);
  vm.runInContext(slice('  function applyMediaOrganiseHeroRenames(', '  // Opened from the Tree Maintenance page'), context);
  vm.runInContext(`this.api = {
    scan: scanMediaValidation, remove: removeMediaValidationLinks,
    adopt: () => adoptMediaInPersonFolders({ refresh: false }),
    renameSelections: applyMediaOrganiseHeroRenames,
    state, serialize: () => serializeGedcomRecords(state.gedcomRecords)
  };`, context);
  return { ...context.api, saves: () => saves };
}

test('validation includes empty FILE paths, sources and shared objects without duplicating their references', () => {
  const h = harness();
  const result = h.scan();
  assert.equal(result.counts.missing, 4);
  assert.equal(result.counts.invalid, 2);
  assert.equal(result.counts.unsupported, 1);
  assert.ok(!result.findings.some((finding) => finding.path === 'tree.ged'));
  const shared = result.findings.find((finding) => finding.path === 'shared-missing.jpg');
  assert.deepEqual(Array.from(shared.reference.personIds), ['I1', 'I2']);
  assert.equal(result.findings.filter((finding) => !finding.path).length, 1);
  assert.ok(result.findings.some((finding) => finding.path === 'source-missing.jpg'));
});

test('new person-folder attachments are adopted by exact path, including a same-named file linked elsewhere', async () => {
  const h = harness();
  h.state.mediaHelper = {};
  for (const relative of ['Alex Example [I1]/new.jpg', 'Alex Example [I1]/good.jpg', 'Robin Example [I2]/good.jpg', 'Archive/new.jpg']) {
    const file = { name: relative.split('/').at(-1) };
    const entries = h.state.mediaIndex.byName.get(file.name) || [];
    entries.push(file);
    h.state.mediaIndex.byName.set(file.name, entries);
    h.state.mediaRelativePaths.set(file, relative);
  }
  assert.equal(await h.adopt(), 3);
  assert.ok(h.state.people.get('I1').mediaPaths.includes('Alex Example [I1]/new.jpg'));
  assert.ok(h.state.additionalMedia.get('I1').includes('Alex Example [I1]/good.jpg'));
  assert.ok(h.state.additionalMedia.get('I2').includes('Robin Example [I2]/good.jpg'));
  assert.equal(await h.adopt(), 0, 'a repeated scan never adds duplicate links');
  assert.equal(h.state.selectedId, 'I2');
});

test('saved attachment and primary-image selections follow their file into the linked folder', () => {
  const h = harness();
  const from = 'Alex -Example- [I1]/scan.jpg';
  const to = 'Alex _Example_ [I1]/scan (2).jpg';
  h.state.additionalMedia.set('I1', [from]);
  h.state.primaryMedia.set('I1', from);
  assert.equal(h.renameSelections([{ from, to }]), true);
  assert.deepEqual(Array.from(h.state.additionalMedia.get('I1')), [to]);
  assert.equal(h.state.primaryMedia.get('I1'), to);
  assert.equal(h.renameSelections([{ from, to }]), false);
});

test('individual cleanup removes only the chosen occurrence and its metadata, preserving other events and selection', () => {
  const h = harness();
  const birth = h.scan().findings.find((finding) => finding.path === 'missing.jpg' && finding.event === 'BIRT');
  assert.equal(h.remove([birth]), 1);
  assert.match(h.serialize(), /1 BIRT\r\n2 DATE 1850\r\n1 DEAT/);
  assert.match(h.serialize(), /1 DEAT\r\n2 DATE 1920\r\n2 OBJE\r\n3 FILE missing.jpg/);
  assert.ok(h.state.additionalMedia.get('I1').includes('missing.jpg'), 'another real reference still uses this path');
  assert.equal(h.state.selectedId, 'I2');
  assert.deepEqual(Array.from(h.state.history), ['I1', 'I2']);
  assert.equal(h.state.gedcomDirty, true);
});

test('bulk cleanup removes missing and invalid FILE links, keeping valid siblings and unsupported files', () => {
  const h = harness();
  assert.equal(h.remove(h.scan().findings), 6);
  const text = h.serialize();
  assert.doesNotMatch(text, /missing\.jpg|https:|@M2@|Old scan|Broken scan/);
  assert.match(text, /0 @M1@ OBJE\r\n1 FILE good.jpg\r\n1 TITL Shared scans/);
  assert.match(text, /1 OBJE @M1@/);
  assert.match(text, /2 DATE 1870\r\n2 NOTE Keep this wedding note/);
  assert.match(text, /0 @S1@ SOUR\r\n1 TITL Example register/);
  assert.match(text, /1 FILE unsupported.xyz/);
  assert.equal(h.state.additionalMedia.has('I1'), false);
  assert.deepEqual(Array.from(h.state.additionalMedia.get('I2')), ['good.jpg']);
  assert.equal(h.state.primaryMedia.has('I1'), false);
  assert.equal(h.saves(), 1);
  assert.equal(h.scan().counts.missing + h.scan().counts.invalid, 0);
});

test('cleanup refuses a stale finding if the missing file has appeared', () => {
  const h = harness();
  const finding = h.scan().findings.find((item) => item.path === 'missing.jpg');
  const before = h.serialize();
  h.state.mediaIndex.byName.set('missing.jpg', [{ name: 'missing.jpg' }]);
  assert.throws(() => h.remove([finding]), /changed.*Scan media again/);
  assert.equal(h.serialize(), before);
});

test('unchecked links and unsupported files cannot be deleted by the cleanup action', () => {
  const h = harness({ linked: false });
  const findings = h.scan().findings.filter((item) => item.kind === 'broken' || item.kind === 'unsupported');
  const before = h.serialize();
  assert.throws(() => h.remove(findings), /No missing-file or invalid-path/);
  assert.equal(h.serialize(), before);
});
