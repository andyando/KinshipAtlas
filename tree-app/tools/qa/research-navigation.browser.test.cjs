'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { test } = require('node:test');
const { chromium } = require('playwright');

const appDir = process.env.KINSHIP_QA_APP_DIR || path.resolve(__dirname, '..', '..');
const gedcom = [
  '0 HEAD', '1 FILE maintenance.ged', '1 GEDC', '2 VERS 5.5.1',
  '0 @I1@ INDI', '1 NAME Alex /Example/', '1 SEX M', '1 BIRT', '2 DATE 1 JAN 1850',
  '2 _NOTABLE Y', '1 DEAT', '2 DATE 1 JAN 1920',
  '1 OBJE', '2 FILE bundled.svg',
  '1 OBJE', '2 FILE portrait.svg',
  '0 @I2@ INDI', '1 NAME Robin /Example/', '1 SEX F', '1 BIRT', '2 DATE 1 JAN 1852',
  '2 _NOTABLE Y', '1 DEAT', '2 DATE 1 JAN 1922',
  '1 RESI', '2 DATE 1900', '2 PLAC Example town', '2 NOTE Example land purchase',
  '2 SOUR @S1@', '3 DATA', '4 DATE 1 JAN 2001',
  '1 SOUR @S1@', '2 DATA', '3 DATE 9 NOV 2024',
  '0 @S1@ SOUR', '1 TITL Example register', '0 TRLR'
].join('\n');
const image = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="green"/></svg>';

test('Person Record and Workspace share journal edits, deletion, hypotheses and migrated notes after reload', { timeout: 60000 }, async (t) => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  let gedcomSaves = 0;
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    if (localStorage.getItem('qa-journal-seeded')) return;
    localStorage.setItem('qa-journal-seeded', 'true');
    localStorage.setItem('kinship-atlas:primary-person:v1:example.ged', JSON.stringify({ id: 'I1' }));
    localStorage.setItem('kinship-atlas:research-centre:v1', JSON.stringify({
      trees: { 'example.ged': [{ personId: 'I1', notes: 'Original Workspace notes' }] }
    }));
    localStorage.setItem('kinship-atlas:research-journal:v1', JSON.stringify({
      trees: { 'example.ged': { I1: { journal: [{
        id: 'existing', personId: 'I1', type: 'note', date: '2026-01-02', notes: 'Existing Person Record note'
      }], hypotheses: [] } } }
    }));
  });
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    const name = decodeURIComponent(url.pathname).slice(1);
    if (name === 'api/media-info') return route.fulfill({ json: { available: true, folder: 'Synthetic media', saveGedcom: true } });
    if (name === 'api/media-files') return route.fulfill({ json: { files: [] } });
    if (name === 'kinship-selections.json') return route.fulfill({ json: { selections: {} } });
    if (name === 'api/selections') return route.fulfill({ json: { ok: true } });
    if (name === 'api/gedcom-save') { gedcomSaves++; return route.fulfill({ json: { ok: true } }); }
    if (name.startsWith('api/') || name.endsWith('.ged') || name === 'kinship-defaults.json') return route.fulfill({ status: 404, body: '' });
    if (name === 'primary-data.js') return route.fulfill({
      contentType: 'text/javascript', body: `window.KINSHIP_PRIMARY = ${JSON.stringify({ gedcomName: 'example.ged', gedcomText: gedcom, media: [] })};`
    });
    if (name.startsWith('media/')) return route.fulfill({ contentType: 'image/svg+xml', body: image });
    const file = path.resolve(appDir, name || 'index.html');
    if (!file.startsWith(`${appDir}${path.sep}`)) return route.abort();
    try {
      return route.fulfill({ body: await fs.readFile(file), contentType: { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }[path.extname(file)] || 'application/octet-stream' });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return route.fulfill({ status: 404, body: '' });
    }
  });
  await page.goto('http://127.0.0.1:19877/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Open Research Workspace', exact: true }).click();
  const workspace = page.locator('#researchCentreContent');
  const details = page.locator('#detailsContent');
  assert.equal(await workspace.getByText('Original Workspace notes', { exact: true }).count(), 1);
  await workspace.locator('.journal-entry').filter({ hasText: 'Existing Person Record note' }).getByRole('button', { name: 'Edit', exact: true }).click();
  await page.locator('#journalEntryNotes').fill('Edited from Workspace');
  await page.locator('#journalEntryDialog button[type="submit"]').click();
  assert.equal(await workspace.getByText('Edited from Workspace', { exact: true }).count(), 1);
  await workspace.getByRole('button', { name: '+ Add hypothesis', exact: true }).click();
  await page.locator('#hypothesisName').fill('Synthetic hypothesis');
  await page.locator('#hypothesisSupporting').fill('Synthetic supporting evidence');
  await page.locator('#hypothesisContradicting').fill('Synthetic conflicting evidence');
  await page.locator('#hypothesisConfidence').fill('70');
  await page.locator('#hypothesisDialog button[type="submit"]').click();
  assert.equal(await workspace.locator('.hypothesis-row').count(), 1, 'saving refreshes the Workspace immediately');
  await workspace.getByRole('button', { name: 'Open in tree', exact: true }).click();
  const journalHeading = details.getByRole('button', { name: /^Research Journal/ });
  if (await journalHeading.getAttribute('aria-expanded') === 'false') await journalHeading.click();
  assert.equal(await details.getByText('Edited from Workspace', { exact: true }).isVisible(), true);
  assert.equal(await details.locator('.hypothesis-row').getByText('70% confidence', { exact: true }).isVisible(), true);
  await details.locator('.journal-entry').filter({ hasText: 'Edited from Workspace' }).getByRole('button', { name: 'Edit', exact: true }).click();
  await page.locator('#journalEntryNotes').fill('Edited from Person Record');
  await page.locator('#journalEntryDialog button[type="submit"]').click();
  await details.locator('.hypothesis-row').getByRole('button', { name: 'Edit', exact: true }).click();
  assert.equal(await page.locator('#hypothesisSupporting').inputValue(), 'Synthetic supporting evidence');
  assert.equal(await page.locator('#hypothesisContradicting').inputValue(), 'Synthetic conflicting evidence');
  await page.locator('#hypothesisName').fill('Hypothesis edited from Person Record');
  await page.locator('#hypothesisDialog button[type="submit"]').click();
  await details.locator('[data-research-score-open]').click();
  assert.equal(await workspace.getByText('Edited from Person Record', { exact: true }).count(), 1);
  assert.equal(await workspace.getByText('Hypothesis edited from Person Record', { exact: true }).count(), 1);
  await workspace.getByRole('button', { name: '+ Add journal entry', exact: true }).click();
  await page.locator('#journalEntryNotes').fill('New shared Workspace note');
  await page.locator('#journalEntryDialog button[type="submit"]').click();
  await workspace.locator('.journal-entry').filter({ hasText: 'Edited from Person Record' }).getByRole('button', { name: 'Delete', exact: true }).click();
  assert.equal(await details.getByText('Edited from Person Record', { exact: true }).count(), 0, 'deletion also refreshes the hidden Person Record');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('.brand-mark').click();
  await page.getByRole('button', { name: 'Open Research Workspace', exact: true }).click();
  assert.equal(await workspace.getByText('Original Workspace notes', { exact: true }).count(), 1, 'migration is not duplicated after reload');
  assert.equal(await workspace.getByText('New shared Workspace note', { exact: true }).count(), 1);
  assert.equal(await workspace.getByText('Edited from Person Record', { exact: true }).count(), 0);
  assert.equal(await workspace.getByText('Hypothesis edited from Person Record', { exact: true }).count(), 1);
  assert.equal(gedcomSaves, 0, 'research notes never write GEDCOM facts');
  assert.deepEqual(errors, []);
});

test('Welcome selection, Maintenance media tools and Research Centre navigation', { timeout: 60000 }, async (t) => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  const savedGedcom = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  let releaseMedia;
  const mediaGate = new Promise((resolve) => { releaseMedia = resolve; });
  t.after(() => releaseMedia());
  const storageKey = `kinship-atlas:primary-media:v1:${createHash('sha256').update(gedcom).digest('hex')}`;
  const selections = {
    'kinship-atlas:primary-person:v1:example.ged': { id: 'I1' },
    [`${storageKey}:additional-media:v1`]: { I2: ['helper.svg'] }
  };
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    const name = decodeURIComponent(url.pathname).slice(1);
    if (name === 'api/media-info') return route.fulfill({ json: {
      available: true, folder: 'Test media', saveGedcom: true, readsPrimaryGedcom: true, gedcom: 'example.ged'
    } });
    if (name === 'api/media-files') return route.fulfill({ json: { files: [
      ...['bundled.svg', 'portrait.svg', 'helper.svg', 'unlinked.svg', 'Archive/unlinked.svg']
        .map((path) => ({ path, type: 'image/svg+xml' })),
      { path: 'notes.txt', type: 'text/plain' }
    ] } });
    if (name === 'kinship-selections.json') return route.fulfill({ json: { selections } });
    if (name === 'api/selections') return route.fulfill({ json: { ok: true } });
    if (name === 'api/gedcom-save') {
      savedGedcom.push(route.request().postData());
      return route.fulfill({ json: { ok: true } });
    }
    if (name.startsWith('api/')) return route.fulfill({ status: 404, body: '' });
    if (name === 'primary-data.js') return route.fulfill({
      contentType: 'text/javascript',
      body: `window.KINSHIP_PRIMARY = ${JSON.stringify({
        gedcomName: 'example.ged', gedcomText: gedcom,
        media: ['bundled.svg', 'portrait.svg'].map((name) => ({ name, url: `/media/${name}`, type: 'image/svg+xml' }))
      })};`
    });
    if (name === 'media/helper.svg') await mediaGate;
    if (name.startsWith('media/')) return route.fulfill({ contentType: 'image/svg+xml', body: image });
    // Never serve personal data, even if a future app version requests it.
    if (name.endsWith('.ged') || name === 'kinship-defaults.json') return route.fulfill({ status: 404, body: '' });
    const file = path.resolve(appDir, name || 'index.html');
    if (!file.startsWith(`${appDir}${path.sep}`)) return route.abort();
    try {
      const body = await fs.readFile(file);
      const contentType = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }[path.extname(file)] || 'application/octet-stream';
      return route.fulfill({ body, contentType });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return route.fulfill({ status: 404, body: '' });
    }
  });
  await page.goto('http://127.0.0.1:19876/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.dashboard-home-card .dashboard-avatar img');
  await page.waitForFunction(() => {
    const image = document.querySelector('.dashboard-home-card img');
    return image?.complete && image.naturalWidth > 0;
  });
  assert.equal(await page.locator('#researchCentreView').isVisible(), false);
  assert.equal(await page.getByRole('heading', { name: 'Favourites & Notable Events', exact: true }).isVisible(), true);
  releaseMedia();
  await page.waitForFunction(() => [...document.querySelectorAll('.dashboard-avatar img')].length >= 3
    && [...document.querySelectorAll('.dashboard-avatar img')].every((image) => image.complete && image.naturalWidth > 0));

  const openResearch = () => page.locator('#viewSwitch').selectOption('research');
  await openResearch();
  assert.equal(await page.locator('#researchCentreContent h2', { hasText: 'Research Statistics' }).count(), 0);
  await page.getByRole('button', { name: 'View all Notable Events', exact: true }).click();
  assert.equal(await page.locator('.research-notable-table tbody tr').count(), 2);
  await page.getByRole('tab', { name: 'Dashboard', exact: true }).click();
  await page.getByRole('tab', { name: 'Notable Events', exact: true }).click();
  assert.equal(await page.locator('.research-notable-table tbody tr').count(), 2);
  for (const selector of ['.brand-mark', '.brand-kicker']) {
    await page.locator(selector).click();
    assert.equal(await page.locator('#researchCentreView').isVisible(), false);
    assert.equal(await page.locator('.dashboard-welcome').isVisible(), true);
    await openResearch();
  }

  for (const width of [1440, 700]) {
    await page.setViewportSize({ width, height: 900 });
    for (const tab of ['Dashboard', 'Opportunities', 'Backlog', 'Research Board', 'Brick Walls', 'Sources', 'Completed', 'Notable Events', 'Statistics']) {
      await page.getByRole('tab', { name: tab, exact: true }).click();
      const before = await page.locator('.research-centre-heading').boundingBox();
      const tabsBefore = await page.locator('#researchCentreTabs').boundingBox();
      const metrics = await page.locator('#researchCentreContent').evaluate((content) => {
        // Exercise scrolling even on tabs with too little fixture content to overflow.
        const spacer = document.createElement('div');
        spacer.style.height = '1800px';
        content.append(spacer);
        content.scrollTop = content.scrollHeight;
        const rect = content.getBoundingClientRect();
        return {
          scrollTop: content.scrollTop, bottom: rect.bottom, height: innerHeight,
          bodyOverflow: document.documentElement.scrollHeight > innerHeight,
          viewScroll: document.querySelector('#researchCentreView').scrollTop
        };
      });
      assert.ok(metrics.scrollTop > 0, `${tab} at ${width}: content scrolls`);
      assert.ok(metrics.bottom <= metrics.height + 1, `${tab} at ${width}: content fits below topbar`);
      assert.equal(metrics.bodyOverflow, false, `${tab} at ${width}: no page scrollbar`);
      assert.equal(metrics.viewScroll, 0);
      assert.deepEqual(await page.locator('.research-centre-heading').boundingBox(), before);
      assert.deepEqual(await page.locator('#researchCentreTabs').boundingBox(), tabsBefore);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('tab', { name: 'Notable Events', exact: true }).click();
  await page.locator('.research-notable-table').getByRole('button', { name: 'Robin Example', exact: true }).click();
  const details = await page.locator('#detailsContent').textContent();
  const backDisabled = await page.locator('#backButton').isDisabled();
  for (const mode of ['tree', 'media', 'reports', 'pedigree', 'favourites', 'research']) {
    for (const brand of ['.brand-mark', '.brand-kicker']) {
      await page.locator('#viewSwitch').selectOption(mode);
      await page.locator(brand).click();
      assert.equal(await page.locator('.dashboard-welcome').isVisible(), true, `Welcome from ${mode}`);
      assert.equal(await page.locator('.main-heading').isVisible(), false);
      assert.equal(await page.locator('.details-panel').isVisible(), false);
      assert.equal(await page.locator('#detailsContent').textContent(), details, `selected record kept from ${mode}`);
      assert.equal(await page.locator('#focusTitle').textContent(), 'Robin Example');
      assert.equal(await page.locator('#backButton').isDisabled(), backDisabled, 'history is preserved');
    }
  }
  await page.locator('#viewSwitch').selectOption('tree');
  assert.equal(await page.locator('.details-panel').isVisible(), true);
  assert.equal(await page.locator('.main-heading').isVisible(), true);
  await page.locator('#backButton').click();
  assert.equal(await page.locator('#focusTitle').textContent(), 'Alex Example');
  await page.locator('#forwardButton').click();
  assert.equal(await page.locator('#focusTitle').textContent(), 'Robin Example');

  await page.evaluate(() => {
    window.scannedMedia = [];
    window.KinshipFaceScan = {
      isAvailable: () => true,
      initialise: async () => {},
      analyse: async (file) => {
        window.scannedMedia.push(file.kinshipUrl || file.name);
        return { hasFace: true, faceCount: 1 };
      }
    };
  });
  await page.locator('#viewSwitch').selectOption('media');
  await page.locator('#mediaLibrarySearch').fill('bundled.svg');
  await page.locator('#mediaLibraryScanButton').click();
  await page.waitForSelector('.face-scan-results-dialog');
  assert.deepEqual(await page.evaluate(() => window.scannedMedia), ['/media/bundled.svg'], 'library scan keeps its filters');
  await page.locator('.face-scan-cancel').click();
  await page.evaluate(() => { window.scannedMedia = []; });
  await page.locator('#settingsButton').click();
  await page.locator('#treeMaintenanceMenuButton').click();
  await page.locator('#maintenanceMediaCards').getByRole('heading', { name: 'Media Library', exact: true }).waitFor();
  assert.equal(await page.locator('#importGedcomButton').count(), 0);
  const sectionTitles = await page.locator('.maintenance-section-heading h2').allTextContents();
  assert.ok(sectionTitles.includes('GEDCOM Maintenance'));
  assert.ok(sectionTitles.indexOf('GEDCOM Maintenance') < sectionTitles.indexOf('Media Maintenance'));
  assert.equal(await page.locator('#maintenanceRepairCards').getByRole('heading', { name: 'Media Library', exact: true }).count(), 0);
  assert.equal(await page.locator('#maintenanceMediaCards').getByRole('heading', { name: 'Media Library', exact: true }).count(), 1);
  const chooserPromise = page.waitForEvent('filechooser');
  await page.locator('#maintenanceRepairCards').getByRole('button', { name: 'Choose GEDCOM', exact: true }).click();
  const chooser = await chooserPromise;
  const related = [
    '0 HEAD',
    '0 @P1@ INDI', '1 NAME Robin /Example/', '1 BIRT', '2 DATE 1 JAN 1852',
    '0 @P2@ INDI', '1 NAME Alix /Example/', '1 BIRT', '2 DATE 1850', '1 NOTE Reviewed extra detail',
    '0 @P3@ INDI', '1 NAME Taylor /Example/', '1 BIRT', '2 DATE 1880',
    '0 @P4@ INDI', '1 NAME Alec /Example/', '1 BIRT', '2 DATE 1850',
    '0 @P5@ INDI', '1 NAME Alex /Example/', '1 BIRT', '2 DATE About 1850',
    '0 @F1@ FAM', '1 HUSB @P1@', '1 WIFE @P2@', '1 CHIL @P3@',
    '0 @F2@ FAM', '1 HUSB @P1@', '1 WIFE @P4@',
    '0 @F3@ FAM', '1 HUSB @P1@', '1 WIFE @P5@', '0 TRLR'
  ].join('\n');
  await chooser.setFiles({ name: 'related.ged', mimeType: 'text/plain', buffer: Buffer.from(related) });
  await page.waitForSelector('#importGedcomDialog[open]');
  assert.equal(await page.locator('#importGedcomFile').textContent(), 'related.ged');
  assert.equal(await page.locator('[data-import-review]').count(), 3);
  assert.equal(await page.locator('#confirmGedcomImport').isDisabled(), true);
  assert.equal(savedGedcom.length, 0);
  await page.locator('[data-import-review="P2"]').selectOption('match:I1');
  await page.locator('[data-merge-id="P2"]').check();
  await page.locator('[data-import-review="P4"]').selectOption('new');
  assert.equal(await page.locator('[data-merge-id="P2"]').isChecked(), true, 'review changes keep the optional merge selection');
  assert.equal(await page.locator('#confirmGedcomImport').isDisabled(), true);
  await page.locator('[data-import-review="P5"]').selectOption('skip');
  assert.equal(await page.locator('#confirmGedcomImport').isDisabled(), false);
  await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).pathname === '/api/gedcom-save'),
    page.locator('#confirmGedcomImport').click()
  ]);
  assert.equal((savedGedcom.at(-1).match(/^0 @[^@]+@ INDI/gm) || []).length, 4);
  assert.match(savedGedcom.at(-1), /Reviewed extra detail/);
  assert.doesNotMatch(savedGedcom.at(-1), /About 1850/);

  await page.locator('#viewSwitch').selectOption('tree');
  await page.locator('[data-add-life-event]').click();
  await page.locator('#lifeEventType').selectOption('MEMBERSHIP');
  await page.locator('#lifeEventDate').fill('1875');
  await page.locator('#lifeEventDescription').fill('Example Society');
  await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).pathname === '/api/gedcom-save'),
    page.locator('#lifeEventSave').click()
  ]);
  assert.match(savedGedcom.at(-1), /1 EVEN Example Society\r?\n2 TYPE Membership\r?\n2 DATE 1875/);
  await page.locator('.event-item').filter({ hasText: 'Membership' }).click();
  assert.equal(await page.locator('#lifeEventType').inputValue(), 'MEMBERSHIP');
  assert.equal(await page.locator('#lifeEventDescription').inputValue(), 'Example Society');
  const savesBeforeDelete = savedGedcom.length;
  await page.locator('#lifeEventDelete').click();
  assert.equal(await page.locator('#lifeEventDeleteHint').isVisible(), true);
  assert.equal(savedGedcom.length, savesBeforeDelete, 'the first delete click only asks for confirmation');
  await page.locator('[data-close-dialog="lifeEventDialog"]').click();
  await page.locator('.event-item').filter({ hasText: 'Membership' }).click();
  assert.equal(await page.locator('#lifeEventDelete').textContent(), 'Delete life event');
  await page.locator('#lifeEventType').selectOption('RELI');
  await page.locator('#lifeEventDelete').click();
  await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).pathname === '/api/gedcom-save'),
    page.locator('#lifeEventDelete').click()
  ]);
  assert.doesNotMatch(savedGedcom.at(-1), /2 TYPE Membership/);
  assert.match(savedGedcom.at(-1), /1 NAME Robin/);

  await page.locator('[data-add-life-event]').click();
  assert.equal(await page.locator('#lifeEventDelete').isVisible(), false);
  await page.locator('#lifeEventType').selectOption('RELI');
  const religions = [
    'Buddhism', 'Catholic (Christian Branch)', 'Chinese Traditional Religions', 'Christianity', 'Hinduism',
    'Islam', 'Jainism', 'Judaism', 'Orthodox (Christian Branch)', 'Other', 'Protestant (Christian Branch)',
    'Sikhism', 'Spiritism'
  ];
  assert.deepEqual(await page.locator('#lifeEventReligion option').evaluateAll((options) => options.filter((option) => option.value).map((option) => option.value)), religions);
  assert.equal(await page.locator('#lifeEventReligion').inputValue(), '', 'no religion is inferred or preselected');
  for (const [index, religion] of religions.entries()) {
    if (index) {
      await page.locator('.event-item').filter({ hasText: 'Religious' }).click();
      assert.equal(await page.locator('#lifeEventReligion').inputValue(), religions[index - 1]);
      await page.locator('#lifeEventDate').fill('1900');
    }
    await page.locator('#lifeEventReligion').selectOption(religion);
    await Promise.all([
      page.waitForResponse((response) => new URL(response.url()).pathname === '/api/gedcom-save'),
      page.locator('#lifeEventSave').click()
    ]);
    assert.ok(savedGedcom.at(-1).includes(`2 RELI ${religion}`));
    const icon = page.locator('.person-religion-icon');
    assert.equal(await icon.getAttribute('aria-label'), `Recorded religion: ${religion}`);
    assert.equal(await icon.evaluate((element) => element.previousElementSibling.classList.contains('person-sex-icon')), true);
    assert.ok(await icon.locator('svg').evaluate((svg) => svg.childElementCount > 0 && svg.getBBox().width > 0), religion);
  }
  await page.locator('.event-item').filter({ hasText: 'Religious' }).click();
  await page.locator('#lifeEventReligion').selectOption('');
  await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).pathname === '/api/gedcom-save'),
    page.locator('#lifeEventSave').click()
  ]);
  assert.doesNotMatch(savedGedcom.at(-1), /2 RELI /);
  assert.equal(await page.locator('.person-religion-icon').count(), 0);

  for (const edit of [
    { picker: '1905-04-03', date: '3 APR 1905' },
    { date: '1906' },
    { picker: '1907-05-04', date: '4 MAY 1907' },
    { date: '' }
  ]) {
    await page.locator('.event-item').filter({ hasText: 'Residence' }).click();
    assert.notEqual(await page.locator('#lifeEventDate').inputValue(), '9 NOV 2024');
    if (edit.picker) {
      await page.locator('#lifeEventDatePicker').fill(edit.picker);
      await page.locator('#lifeEventDatePicker').dispatchEvent('change');
      assert.equal(await page.locator('#lifeEventDate').inputValue(), edit.date);
    } else {
      await page.locator('#lifeEventDate').fill(edit.date);
    }
    await Promise.all([
      page.waitForResponse((response) => new URL(response.url()).pathname === '/api/gedcom-save'),
      page.locator('#lifeEventSave').click()
    ]);
    assert.match(savedGedcom.at(-1), /3 DATE 9 NOV 2024/);
    assert.match(savedGedcom.at(-1), /4 DATE 1 JAN 2001/);
    const residence = page.locator('.event-item').filter({ hasText: 'Residence' });
    assert.ok(!(await residence.textContent()).includes('9 NOV 2024'));
    await residence.click();
    assert.equal(await page.locator('#lifeEventDate').inputValue(), edit.date, 'edited event date survives save and reopen');
    await page.locator('[data-close-dialog="lifeEventDialog"]').click();
  }

  await page.locator('[data-add-life-event]').click();
  await page.locator('#lifeEventType').selectOption('TRAVEL');
  assert.equal(await page.locator('#lifeEventPlaceLabel').textContent(), 'Place of arrival');
  await page.locator('#lifeEventDatePicker').fill('1900-04-03');
  await page.locator('#lifeEventDatePicker').dispatchEvent('change');
  await page.locator('#lifeEventDeparture').fill('Example port');
  await page.locator('#lifeEventPlace').fill('Sample harbour');
  await page.locator('#lifeEventDescription').fill('Example passenger voyage');
  await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).pathname === '/api/gedcom-save'),
    page.locator('#lifeEventSave').click()
  ]);
  assert.match(savedGedcom.at(-1), /1 EVEN Example passenger voyage\r?\n2 TYPE Travel/);
  assert.match(savedGedcom.at(-1), /2 _DEPARTURE Example port/);
  const travel = page.locator('.event-item').filter({ hasText: 'Travel' });
  assert.ok((await travel.textContent()).includes('Departure: Example port'));
  assert.ok((await travel.textContent()).includes('Arrival: Sample harbour'));
  await travel.click();
  assert.equal(await page.locator('#lifeEventDate').inputValue(), '3 APR 1900');
  assert.equal(await page.locator('#lifeEventDeparture').inputValue(), 'Example port');
  assert.equal(await page.locator('#lifeEventPlace').inputValue(), 'Sample harbour');
  assert.equal(await page.locator('#lifeEventDescription').inputValue(), 'Example passenger voyage');
  await page.locator('#lifeEventDeparture').fill('');
  await page.locator('#lifeEventPlace').fill('Another harbour');
  await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).pathname === '/api/gedcom-save'),
    page.locator('#lifeEventSave').click()
  ]);
  assert.doesNotMatch(savedGedcom.at(-1), /2 _DEPARTURE/);
  assert.match(savedGedcom.at(-1), /2 PLAC Another harbour/);
  assert.ok(!(await travel.textContent()).includes('Departure:'));

  for (const key of ['AWARD', 'MILT']) {
    await page.locator('[data-add-life-event]').click();
    await page.locator('#lifeEventType').selectOption(key);
    assert.equal(await page.locator('#lifeEventDepartureField').isVisible(), false);
    assert.equal(await page.locator('#lifeEventPlaceLabel').textContent(), 'Place');
    await page.locator('#lifeEventDescription').fill(`Example ${key} details`);
    await Promise.all([
      page.waitForResponse((response) => new URL(response.url()).pathname === '/api/gedcom-save'),
      page.locator('#lifeEventSave').click()
    ]);
  }
  const bundle = await fs.readFile(path.join(appDir, 'app.js'), 'utf8');
  for (const [label, key] of [['Travel', 'travel'], ['Award/Certificate/Honour/Medal', 'award'], ['Military', 'military']]) {
    const markup = bundle.match(new RegExp(`^    ${key}: '([^']+)'`, 'm'))?.[1];
    assert.ok(markup, `${key} SVG exists`);
    const expected = await page.evaluate((markup) => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.innerHTML = markup;
      return svg.innerHTML;
    }, markup);
    const icon = page.locator('.event-item').filter({ hasText: label }).locator('.event-icon svg');
    assert.equal(await icon.evaluate((svg) => svg.innerHTML), expected, `${label} uses its correct SVG, not the generic calendar`);
    assert.ok(await icon.evaluate((svg) => svg.getBBox().width > 0 && svg.getBBox().height > 0));
  }
  await page.locator('#settingsButton').click();
  await page.locator('#treeMaintenanceMenuButton').click();
  await page.locator('#maintenanceMediaCards').getByRole('button', { name: 'Scan faces', exact: true }).click();
  await page.waitForSelector('.face-scan-results-dialog');
  assert.deepEqual((await page.evaluate(() => window.scannedMedia)).sort(), [
    '/media/Archive/unlinked.svg', '/media/bundled.svg', '/media/helper.svg', '/media/portrait.svg', '/media/unlinked.svg'
  ].sort(), 'Maintenance scans linked, unlinked, archived and same-named images, not documents');
  assert.equal(await page.locator('.face-scan-results-list input:checked').count(), 5);
  await page.locator('.face-scan-toggle-selection').click();
  await page.locator('.face-scan-results-list input[data-media-key="portrait.svg"]').check();
  await page.locator('.face-scan-apply').click();
  await page.locator('#maintenanceMediaCards').getByRole('button', { name: 'Update profile images', exact: true }).click();
  await page.waitForSelector('.profile-review-dialog');
  assert.equal(await page.locator('.profile-review-list input[data-profile-person="I1"]').count(), 1);
  await page.locator('.profile-review-apply').click();
  await page.locator('.brand-mark').click();
  await page.waitForFunction(() => document.querySelector('.dashboard-home-card img')?.src.includes('/media/portrait.svg'));
  assert.equal(await page.locator('.details-panel').isVisible(), false);
  assert.deepEqual(errors, []);
});

test('Maintenance duplicate groups, classification differences and confirmed broken-link cleanup', { timeout: 60000 }, async (t) => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  const saves = [];
  const reveals = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  const tree = [
    '0 HEAD', '1 GEDC', '2 VERS 5.5.1',
    '0 @I1@ INDI', '1 NAME Alex /Example/', '1 FAMS @F1@',
    '1 BIRT', '2 DATE 1850', '2 OBJE', '3 FILE missing-a.jpg',
    '1 OBJE', '2 FILE good.jpg', '1 OBJE', '2 FILE portrait.jpg',
    '1 OBJE', '2 FILE birth certificate.jpg', '1 OBJE', '2 FILE protected birth certificate.jpg', '1 OBJE @M1@',
    '0 @I2@ INDI', '1 NAME Robin /Example/', '1 FAMS @F1@',
    '1 BIRT', '2 DATE 1852', '1 OBJE', '2 FILE missing-b.jpg',
    '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 MARR', '2 DATE 1870', '2 SOUR @S1@', '2 OBJE', '3 FILE',
    '0 @S1@ SOUR', '1 TITL Sample register',
    '0 @M1@ OBJE', '1 FILE https://example.invalid/bad.jpg', '1 FILE good.jpg',
    '0 @M3@ OBJE', '1 FILE unsupported.xyz',
    '0 TRLR'
  ].join('\r\n');
  const key = `kinship-atlas:primary-media:v1:${createHash('sha256').update(tree).digest('hex')}`;
  const media = ['good.jpg', 'portrait.jpg', 'birth certificate.jpg', 'protected birth certificate.jpg'];
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    const name = decodeURIComponent(url.pathname).slice(1);
    if (name === 'api/media-info') return route.fulfill({ json: {
      available: true, folder: 'Test media', findDuplicates: true, readsPrimaryGedcom: true,
      saveGedcom: true, gedcom: 'maintenance.ged'
    } });
    if (name === 'kinship-selections.json') return route.fulfill({ json: { selections: {
      [`kinship-atlas:media-types:v1:${key}`]: {
        'portrait.jpg': 'portrait', 'birth certificate.jpg': 'death', 'protected birth certificate.jpg': 'portrait'
      }
    } } });
    if (name === 'api/selections') return route.fulfill({ json: { ok: true } });
    if (name === 'api/gedcom-save') {
      saves.push(route.request().postData());
      return route.fulfill({ json: { ok: true } });
    }
    if (name === 'api/reveal') {
      reveals.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true } });
    }
    if (name === 'api/media-files') return route.fulfill({ json: {
      files: media.map((path) => ({ path, type: path.endsWith('.pdf') ? 'application/pdf'
        : path.endsWith('.txt') ? 'text/plain' : path.endsWith('.html') ? 'text/html' : 'image/jpeg' }))
    } });
    if (name === 'api/duplicates' && route.request().postDataJSON().apply) return route.fulfill({ json: {
      removed: [], failed: [{ file: 'Person/two.jpg', error: 'Synthetic locked file' }]
    } });
    if (name === 'api/duplicates') return route.fulfill({ json: {
      mediaFolder: 'Test media', groups: [{
        hash: 'synthetic-hash', bytes: 42, protected: false,
        files: [
          { relativePath: 'Person/one.jpg', name: 'one.jpg', folder: 'Person', size: 42, keeper: true },
          { relativePath: 'Person/two.jpg', name: 'two.jpg', folder: 'Person', size: 42, keeper: false }
        ]
      }]
    } });
    if (name.startsWith('api/')) return route.fulfill({ status: 404, body: '' });
    if (name === 'primary-data.js') return route.fulfill({
      contentType: 'text/javascript',
      body: `window.KINSHIP_PRIMARY = ${JSON.stringify({
        gedcomName: 'maintenance.ged', gedcomText: tree,
        media: media.map((name) => ({ name, url: `/media/${encodeURIComponent(name)}`, type: 'image/jpeg' }))
      })};`
    });
    if (name.endsWith('/notes.txt')) return route.fulfill({ contentType: 'text/plain', body: 'Synthetic notes: <b>literal text</b>.' });
    if (name.endsWith('/biography.html')) return route.fulfill({ contentType: 'text/html', body: '<p>Synthetic biography.</p>' });
    if (name.startsWith('media/')) return route.fulfill({ contentType: 'image/svg+xml', body: image });
    if (name.endsWith('.ged') || name === 'kinship-defaults.json') return route.fulfill({ status: 404, body: '' });
    const file = path.resolve(appDir, name || 'index.html');
    if (!file.startsWith(`${appDir}${path.sep}`)) return route.abort();
    const contentType = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }[path.extname(file)] || 'application/octet-stream';
    try { return route.fulfill({ body: await fs.readFile(file), contentType }); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return route.fulfill({ status: 404, body: '' });
    }
  });
  await page.goto('http://127.0.0.1:19877/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.dashboard-welcome');
  await page.locator('#settingsButton').click();
  await page.locator('#treeMaintenanceMenuButton').click();
  const card = (title) => page.locator('.maintenance-card').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await card('Find Duplicate Images').getByRole('button').click();
  await page.locator('#duplicateMediaScanButton').click();
  await page.waitForSelector('.duplicate-media-group');
  assert.match(await page.locator('.duplicate-media-group h4').textContent(), /2 copies in Person/);
  assert.equal(await page.locator('.duplicate-media-row input:disabled').count(), 1);
  await page.locator('#duplicateMediaSelectAll').check();
  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('#duplicateMediaDeleteButton').click();
  await page.waitForFunction(() => document.querySelector('#duplicateMediaSummary').textContent.includes('Synthetic locked file'));
  assert.match(await page.locator('#duplicateMediaSummary').textContent(), /0 files deleted; 1 could not be removed/);
  assert.equal(await page.locator('.duplicate-media-group').count(), 1, 'a failed removal stays listed');
  await page.locator('#duplicateMediaDialog').getByRole('button', { name: 'Close', exact: true }).click();

  await card('Orphan Records').getByRole('button').click();
  await page.locator('#orphanRecordsScanButton').click();
  await page.waitForSelector('#orphanRecordsSummary.maintenance-result-success');
  assert.match(await page.locator('#orphanRecordsSummary').textContent(), /No orphan records found/);
  await page.locator('#orphanRecordsDialog').getByRole('button', { name: 'Close', exact: true }).click();
  await card('Duplicate Relationships').getByRole('button').click();
  const success = page.locator('#duplicateRelationSummary.maintenance-result-success');
  assert.match(await success.textContent(), /No duplicate relationships found/);
  assert.ok(await success.evaluate((element) => {
    const style = getComputedStyle(element);
    return Number(style.fontWeight) >= 700 && style.backgroundColor !== 'rgba(0, 0, 0, 0)' && parseFloat(style.borderLeftWidth) >= 1;
  }));
  await page.locator('#duplicateRelationDialog').getByRole('button', { name: 'Close', exact: true }).click();

  await card('Find Media/Attachment Classifications').getByRole('button').click();
  const rows = page.locator('#mediaClassificationContent .media-classification-row:not(.media-classification-head)');
  assert.equal(await rows.count(), 1);
  assert.match(await rows.textContent(), /birth certificate.jpg/);
  assert.doesNotMatch(await rows.textContent(), /portrait.jpg/);
  assert.doesNotMatch(await rows.textContent(), /protected birth certificate/);
  const thumbnail = rows.locator('.media-classification-preview img');
  await thumbnail.evaluate((image) => image.decode());
  const thumbnailBox = await thumbnail.boundingBox();
  assert.ok(thumbnailBox.width > 0 && thumbnailBox.width <= 48 && thumbnailBox.height <= 48, 'classification preview stays small');
  await page.locator('#mediaClassificationDialog').getByRole('button', { name: 'Close', exact: true }).click();

  media.push('Alex Example (1850-unknown) [I1]/new.pdf', 'Robin Example (1852-unknown) [I2]/good.jpg',
    'Alex Example (1850-unknown) [I1]/notes.txt', 'Alex Example (1850-unknown) [I1]/biography.html');
  await card('Media Validation').getByRole('button').click();
  await page.locator('#mediaValidationScanButton').click();
  await page.waitForFunction(() => window.KinshipMediaValidation.findings().length === 5);
  const list = page.locator('#mediaValidationList');
  assert.equal(await list.getByRole('button', { name: 'Delete link', exact: true }).count(), 4);
  const missingA = list.locator('.media-validation-row').filter({ has: page.locator('.media-validation-file', { hasText: 'missing-a.jpg' }) });
  page.once('dialog', (dialog) => dialog.dismiss());
  await missingA.getByRole('button', { name: 'Delete link', exact: true }).click();
  assert.equal(saves.length, 0, 'cancelling never saves or removes a link');
  page.once('dialog', (dialog) => dialog.accept());
  await missingA.getByRole('button', { name: 'Delete link', exact: true }).click();
  await page.waitForFunction(() => window.KinshipMediaValidation.findings().length === 4);
  assert.doesNotMatch(saves.at(-1), /missing-a.jpg/);
  assert.match(saves.at(-1), /missing-b.jpg|https:/);
  await page.locator('#mediaValidationSearch').fill('missing-b.jpg');
  assert.equal(await list.locator('.media-validation-row').count(), 1);
  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('#mediaValidationDeleteAllButton').click();
  await page.waitForFunction(() => {
    const findings = window.KinshipMediaValidation.findings();
    return findings.length === 1 && findings[0].kind === 'unsupported';
  });
  assert.doesNotMatch(saves.at(-1), /missing-[ab]\.jpg|https:|3 FILE\r?\n/);
  assert.match(saves.at(-1), /1 FILE good.jpg/);
  assert.match(saves.at(-1), /unsupported.xyz/);
  assert.equal(await page.locator('#mediaValidationDeleteAllButton').isDisabled(), true);
  await page.locator('#mediaValidationSearch').fill('');
  assert.equal(await list.getByRole('button', { name: 'Delete link', exact: true }).count(), 0);
  assert.equal(await list.getByRole('button', { name: 'Open person', exact: true }).isDisabled(), true);
  await page.locator('#mediaValidationDialog').getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('#viewSwitch').selectOption('tree');
  assert.match(await page.locator('#detailsContent').textContent(), /new.pdf/);
  for (const width of [1440, 900]) {
    await page.setViewportSize({ width, height: 1000 });
    const controls = await page.locator('.media-image-item .media-classify select').evaluateAll((selects) => selects.map((select) => {
      const item = select.closest('.media-image-item').getBoundingClientRect();
      const control = select.getBoundingClientRect();
      const star = select.closest('.media-image-item').querySelector('.media-primary-button').getBoundingClientRect();
      return { itemRight: item.right, controlRight: control.right, controlLeft: control.left, itemLeft: item.left, starLeft: star.left };
    }));
    assert.ok(controls.length > 0);
    for (const control of controls) {
      assert.ok(control.controlRight <= control.itemRight + 1, 'classification stays within its thumbnail');
      assert.ok(control.controlLeft >= control.itemLeft - 1);
      assert.ok(control.controlRight <= control.starLeft, 'classification does not overlap the profile-image star');
    }
  }
  const notesButton = page.locator('.media-document-open').filter({ hasText: 'notes.txt' });
  const classification = page.locator('.media-classify select').first();
  await classification.selectOption('membership');
  await page.locator('.brand-mark').click();
  await page.locator('#viewSwitch').selectOption('tree');
  assert.equal(await classification.inputValue(), 'membership', 'Membership classification survives a rerender');
  if (!await notesButton.isVisible()) await page.locator('.media-show-more').click();
  await notesButton.click();
  await page.waitForSelector('.attachment-preview-text');
  assert.equal(await page.locator('.attachment-preview-text').textContent(), 'Synthetic notes: <b>literal text</b>.');
  assert.equal(await page.locator('.attachment-preview-text b').count(), 0);
  const revealRequest = page.waitForRequest((request) => new URL(request.url()).pathname === '/api/reveal', { timeout: 5000 });
  await page.locator('#attachmentPreviewLocate').click();
  await revealRequest;
  assert.equal(reveals.at(-1).path, 'Alex Example (1850-unknown) [I1]/notes.txt');
  await page.evaluate(() => {
    window.qaOriginalOpen = window.open;
    window.open = (url) => { window.qaAttachmentUrl = url; return {}; };
  });
  await page.locator('#attachmentPreviewOpenExternal').click();
  assert.equal(decodeURIComponent(new URL(await page.evaluate(() => window.qaAttachmentUrl), page.url()).pathname),
    '/media/Alex Example (1850-unknown) [I1]/notes.txt');
  await page.evaluate(() => { window.open = window.qaOriginalOpen; });
  await page.locator('#closeAttachmentPreview').click();

  await page.locator('.media-document-open').filter({ hasText: 'biography.html' }).click();
  await page.frameLocator('.attachment-preview-html').getByText('Synthetic biography.', { exact: true }).waitFor();
  await page.locator('#closeAttachmentPreview').click();

  await page.evaluate(async () => {
    let release;
    const older = window.KinshipAttachmentPreview.open({
      file: { size: 10, text: () => new Promise((resolve) => { release = resolve; }) }, name: 'older.txt'
    });
    await window.KinshipAttachmentPreview.open({ file: new File(['Newer contents'], 'newer.txt') });
    release('Older contents');
    await older;
  });
  assert.equal(await page.locator('.attachment-preview-text').textContent(), 'Newer contents');
  await page.locator('#closeAttachmentPreview').click();
  await page.locator('.event-item[data-family-id]').filter({ hasText: 'Marriage' }).click();
  await page.locator('#lifeEventDelete').click();
  assert.match(await page.locator('#lifeEventDeleteHint').textContent(), /both spouses, not the relationship/);
  await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).pathname === '/api/gedcom-save'),
    page.locator('#lifeEventDelete').click()
  ]);
  assert.doesNotMatch(saves.at(-1), /1 MARR/);
  assert.match(saves.at(-1), /0 @F1@ FAM\r?\n1 HUSB @I1@\r?\n1 WIFE @I2@/);
  assert.match(saves.at(-1), /0 @S1@ SOUR/, 'deleting an event keeps its source record');
  assert.deepEqual(errors, []);
  await page.evaluate(() => window.KinshipAttachmentPreview.open({
    file: { size: 10, text: async () => { throw new Error('Synthetic unreadable file'); } }, name: 'unreadable.txt'
  }));
  assert.match(await page.locator('#attachmentPreviewBody').textContent(), /could not be read.*Synthetic unreadable file/);
  assert.doesNotMatch(await page.locator('#attachmentPreviewBody').textContent(), /This file is empty/);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /Attachment preview failed:.*Synthetic unreadable file/s);
});
