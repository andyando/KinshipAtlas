// Checkpoint 0: implicit family anchors. An imported FAM may reference a person
// who is already in the tree without shipping their INDI record.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const modules = new URL('../src/modules/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const read = (f) => fs.readFileSync(path.join(modules, f), 'utf8');

const HEAD = '0 HEAD\n1 GEDC\n2 VERS 5.5.1\n2 FORM LINEAGE-LINKED\n1 CHAR UTF-8\n';
const indi = (id, name, date) => [`0 @${id}@ INDI`, `1 NAME ${name}`, '1 SEX M', '1 BIRT', `2 DATE ${date}`].join('\n') + '\n';
const fam = (id, lines) => [`0 @${id}@ FAM`, ...lines].join('\n') + '\n';

function plan(treeText, fileText) {
  const imports = read('13-import.js');
  const constants = read('01-state.js');
  const ctx = vm.createContext({ state: {} });
  vm.runInContext(constants.slice(0, constants.indexOf('  const countryFlagAliases'))
    + read('03-gedcom-primitives.js') + read('05-gedcom-parse.js')
    + imports.slice(0, imports.indexOf('  function existingRelativeCandidates(')), ctx);
  ctx.state = ctx.parseGedcom(treeText);
  return ctx.planGedcomImport(fileText);
}

test('existing father, imported children with no INDI record for the father', () => {
  const p = plan(HEAD + indi('I1', 'Dad /Test/', '1900'),
    HEAD + indi('C1', 'Kid /Test/', '1930') + fam('F2', ['1 HUSB @I1@', '1 CHIL @C1@']));
  assert.deepEqual([...p.importIds], ['C1']);
  assert.equal(p.exactAnchors.get('I1'), 'I1', 'implicit anchor created');
});

test('existing mother only, WIFE-only family', () => {
  const p = plan(HEAD + indi('I2', 'Mum /Test/', '1902'),
    HEAD + indi('C1', 'Kid /Test/', '1930') + fam('F2', ['1 WIFE @I2@', '1 CHIL @C1@']));
  assert.deepEqual([...p.importIds], ['C1']);
});

test('existing grandparent, imported descendants', () => {
  const p = plan(HEAD + indi('G1', 'Gran /Test/', '1880'),
    HEAD + indi('C1', 'Child /Test/', '1910') + indi('C2', 'Grand /Test/', '1940')
    + fam('F2', ['1 HUSB @G1@', '1 CHIL @C1@']) + fam('F3', ['1 HUSB @C1@', '1 CHIL @C2@']));
  assert.deepEqual([...p.importIds].sort(), ['C1', 'C2']);
});

test('an unknown reference creates no anchor and imports nothing', () => {
  const p = plan(HEAD + indi('I1', 'Dad /Test/', '1900'),
    HEAD + indi('C1', 'Kid /Test/', '1930') + fam('F2', ['1 HUSB @NOT_IN_TREE@', '1 CHIL @C1@']));
  assert.equal(p.exactAnchors.has('NOT_IN_TREE'), false, 'no false anchor');
  assert.deepEqual([...p.importIds], []);
});

test('an implicit anchor never creates a person record', () => {
  const before = plan(HEAD + indi('I1', 'Dad /Test/', '1900'),
    HEAD + indi('C1', 'Kid /Test/', '1930') + fam('F2', ['1 HUSB @I1@', '1 CHIL @C1@']));
  assert.equal(before.incoming.people.has('I1'), false, 'no missing person is invented');
});
