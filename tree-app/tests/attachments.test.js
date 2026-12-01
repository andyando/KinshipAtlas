'use strict';
// Attachment support: one type list for the whole app, every supported type
// indexed and validated the same way, and the GEDCOM's own file still ignored.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const core = require('../helpers/media-organise.js');
const fsTools = require('../helpers/media-organise-fs.js');

const appDir = path.join(__dirname, '..');
const tablePath = path.join(appDir, 'data', 'attachment-types.json');
const table = JSON.parse(fs.readFileSync(tablePath, 'utf8'));
const configSource = fs.readFileSync(path.join(appDir, 'src', 'modules', '00b-attachment-types.js'), 'utf8');
const previewSource = fs.readFileSync(path.join(appDir, 'src', 'modules', '21-attachment-preview.js'), 'utf8');

function previewReader(fetch) {
  const context = vm.createContext({
    fetch, attachmentPreviewMaxText: 2 * 1024 * 1024, mediaUrl: (file) => file.kinshipUrl
  });
  vm.runInContext(previewSource.slice(previewSource.indexOf('async function attachmentPreviewText('),
    previewSource.indexOf('// Shows one attachment.')), context);
  return context.attachmentPreviewText;
}

test('text previews fetch URL-backed placeholders but read local and empty files directly', async () => {
  const requests = [];
  const read = previewReader(async (url) => {
    requests.push(url);
    return new Response('Synthetic attachment contents.');
  });
  const placeholder = new Blob([]);
  placeholder.kinshipUrl = '/media/Example%20%5BI1%5D/notes.txt';
  assert.equal(await read(placeholder), 'Synthetic attachment contents.');
  assert.equal(await read(new Blob(['Local attachment contents.'])), 'Local attachment contents.');
  assert.equal(await read(new Blob([])), '');
  assert.deepEqual(requests, [placeholder.kinshipUrl]);
});

test('text preview limits use the fetched contents, not the zero-byte placeholder size', async () => {
  const limit = 2 * 1024 * 1024;
  const read = previewReader(async () => new Response('x'.repeat(limit + 1)));
  const text = await read({ size: 0, kinshipUrl: '/media/large.txt' });
  assert.equal(text.slice(0, limit), 'x'.repeat(limit));
  assert.equal(text.slice(limit), '\n\n[Preview truncated at 2 MB. Open the file to read the rest.]');
});

test('a failed helper response is not mistaken for an empty attachment', async () => {
  const read = previewReader(async () => new Response('', { status: 404 }));
  await assert.rejects(read({ size: 0, kinshipUrl: '/media/missing.txt' }), /could not be read.*HTTP 404/);
});

test('the app and the shared JSON list exactly the same attachment types', () => {
  const images = [...configSource.match(/images: Object\.freeze\(\[([^\]]+)\]\)/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const documents = [...configSource.match(/documents: Object\.freeze\(\[([^\]]+)\]\)/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(images, table.images);
  assert.deepEqual(documents, table.documents);
  assert.deepEqual(table.images, ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'tif', 'tiff']);
  assert.deepEqual(table.documents, ['pdf', 'txt', 'doc', 'docx', 'rtf', 'html', 'htm']);
});

test('the organiser accepts every listed attachment type and nothing else', () => {
  for (const extension of [...table.images, ...table.documents]) {
    assert.equal(core.isMediaFile(`someone.${extension}`), true, extension);
    assert.equal(core.isMediaFile(`someone.${extension.toUpperCase()}`), true, `${extension} upper case`);
  }
  for (const extension of ['exe', 'zip', 'ged', 'gedcom', '']) {
    assert.equal(core.isMediaFile(`someone.${extension}`), false, extension || 'no extension');
  }
});

test('a document FILE line is an attachment, while the GEDCOM file itself is not', () => {
  assert.equal(core.isGedcomFileReference('C:\\Old\\Biography.html'), false);
  assert.equal(core.isGedcomFileReference('AExample13 PExample14 ExampleFamily3.txt'), false);
  assert.equal(core.isGedcomFileReference('1906 teacher ID.doc'), false);
  assert.equal(core.isGedcomFileReference('C:\\tree\\family.ged'), true);
  assert.equal(core.isGedcomFileReference('Family).gedcom'), true);
});

test('a scanned folder indexes documents beside images, and finds a referenced .txt', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ka-attach-'));
  const write = (relative, bytes) => {
    const full = path.join(dir, relative);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, bytes);
  };
  write('AExample6 ExampleFamily1 (1900-unknown) [I1]/portrait.jpg', 'image-bytes');
  write('AExample6 ExampleFamily1 (1900-unknown) [I1]/biography.html', '<p>AExample6</p>');
  write('AExample13 PExample14 ExampleFamily3.txt', 'AExample13 PExample14 ExampleFamily3 worked at the school.');
  write('1906 teacher ID.doc', 'doc-bytes');
  write('DExample7 ExampleFamily4 Death notice.htm', '<p>Died</p>');
  write('notes.md', 'not supported');

  const records = [
    { tag: 'INDI', xref: 'I1', lines: ['0 @I1@ INDI', '1 NAME AExample6 /ExampleFamily1/', '1 OBJE', '2 FILE AExample6 ExampleFamily1 (1900-unknown) [I1]/biography.html'] }
  ];
  const plan = core.computeMediaOrganiseState(records, [{ id: 'I1', name: 'AExample6 ExampleFamily1', birthYear: '1900', deathYear: 'unknown' }],
    fsTools.listMediaFiles(dir), { mediaFolderName: 'media' });
  // The HTML document is recognised as an attachment, not mistaken for the
  // GEDCOM itself: it is never reported as a file the organiser will not touch.
  assert.ok(!plan.warnings.some((warning) => /biography\.html/i.test(warning.path || warning.message || '')),
    'the .html attachment must not be reported as unrecognised');
  // A loose document moves into the person's folder once it is linked.
  records.push({ tag: 'INDI', xref: 'I2', lines: ['0 @I2@ INDI', '1 NAME AExample13 /ExampleFamily3/', '1 OBJE', '2 FILE AExample13 PExample14 ExampleFamily3.txt'] });
  const withLoose = core.computeMediaOrganiseState(records, [
    { id: 'I1', name: 'AExample6 ExampleFamily1', birthYear: '1900', deathYear: 'unknown' },
    { id: 'I2', name: 'AExample13 PExample14 ExampleFamily3', birthYear: 'unknown', deathYear: 'unknown' }
  ], fsTools.listMediaFiles(dir), { mediaFolderName: 'media' });
  const moved = withLoose.actions.find((action) => /AExample13 PExample14 ExampleFamily3\.txt$/i.test(action.fromPath || ''));
  assert.ok(moved, 'the loose .txt should be placed in its person\'s folder');
  assert.match(moved.toFolder, /AExample13 PExample14 ExampleFamily3/i);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('every supported document extension is found by the folder listing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ka-list-'));
  for (const extension of table.documents) fs.writeFileSync(path.join(dir, `file.${extension}`), 'x');
  fs.writeFileSync(path.join(dir, 'ignore.zip'), 'x');
  const listed = fsTools.listMediaFiles(dir).map((file) => core.mediaFileName(file.relativePath)).sort();
  assert.deepEqual(listed, table.documents.map((extension) => `file.${extension}`).sort());
  fs.rmSync(dir, { recursive: true, force: true });
});
