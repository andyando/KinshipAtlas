'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const appDir = process.env.KINSHIP_QA_APP_DIR || path.resolve(__dirname, '..', '..');
const fixture = [
  '0 HEAD', '1 GEDC', '2 VERS 5.5.1',
  '0 @I1@ INDI', '1 NAME Alex /Example/', '1 BIRT', '2 DATE 1850', '1 FAMS @F1@',
  '1 RESI', '2 DATE 1900', '2 PLAC Melbourne, Victoria', '2 NOTE Family address', '2 SOUR @S1@',
  '1 RESI', '2 DATE 1900', '2 PLAC Melborne, Victora', '2 NOTE Family address', '2 SOUR @S2@', '2 OBJE @O1@',
  '1 EDUC Certificate in AI', '2 DATE 1902', '1 EDUC Certificate In AI', '2 DATE 1902',
  '0 @I2@ INDI', '1 NAME Robin /Example/', '1 BIRT', '2 DATE 1852', '1 FAMS @F1@',
  '1 EVEN Australian Army', '2 TYPE Military Service', '2 DATE 1942', '2 PLAC Example town',
  '1 EVEN Royal Australian Navy', '2 TYPE Military Service', '2 DATE 1942', '2 PLAC Example town',
  '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@',
  '1 MARR', '2 DATE 1870', '2 PLAC Example town', '1 MARR', '2 DATE 1870', '2 PLAC Example town', '2 SOUR @S2@',
  '0 @S1@ SOUR', '1 TITL Example register A', '0 @S2@ SOUR', '1 TITL Example register B',
  '0 @O1@ OBJE', '1 FILE example.jpg', '0 TRLR'
].join('\r\n');

async function harness(t, tree = fixture, failSave = false) {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  const saved = [];
  let persisted = tree;
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('Failed to load resource') && !failSave) errors.push(message.text());
  });
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    const name = decodeURIComponent(url.pathname).slice(1);
    if (name === 'api/media-info') return route.fulfill({ json: {
      available: true, folder: 'Synthetic media', saveGedcom: true, readsPrimaryGedcom: true, gedcom: 'duplicates.ged'
    } });
    if (name === 'api/media-files') return route.fulfill({ json: { files: [] } });
    if (name === 'kinship-selections.json') return route.fulfill({ json: { selections: {} } });
    if (name === 'api/selections') return route.fulfill({ json: { ok: true } });
    if (name === 'api/gedcom-save') {
      if (failSave) return route.fulfill({ status: 500, json: { error: 'Synthetic save failure' } });
      persisted = route.request().postData();
      saved.push(persisted);
      return route.fulfill({ json: { ok: true } });
    }
    if (name === 'primary-data.js') return route.fulfill({
      contentType: 'text/javascript',
      body: `window.KINSHIP_PRIMARY = ${JSON.stringify({ gedcomName: 'duplicates.ged', gedcomText: persisted, media: [] })};`
    });
    if (name.startsWith('api/') || name.endsWith('.ged') || name === 'kinship-defaults.json') return route.fulfill({ status: 404, body: '' });
    const file = path.resolve(appDir, name || 'index.html');
    if (!file.startsWith(`${appDir}${path.sep}`)) return route.abort();
    try {
      return route.fulfill({ body: await fs.readFile(file), contentType: {
        '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml'
      }[path.extname(file)] || 'application/octet-stream' });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return route.fulfill({ status: 404, body: '' });
    }
  });
  const open = async () => {
    await page.locator('#settingsButton').click();
    await page.locator('#treeMaintenanceMenuButton').click();
    await page.locator('#maintenanceDataQualityCards').getByRole('button', { name: 'Review duplicate events', exact: true }).waitFor();
    assert.equal(await page.locator('#maintenanceDataQualityCards').getByRole('button', { name: 'Review duplicate events', exact: true }).count(), 1);
    await page.getByRole('button', { name: 'Review duplicate events', exact: true }).click();
    await page.getByRole('button', { name: 'Scan for duplicates', exact: true }).waitFor({ state: 'visible' });
    await page.waitForFunction(() => !document.querySelector('#duplicateLifeEventsScan').disabled);
  };
  await page.goto('http://127.0.0.1:19879/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.dashboard-welcome');
  await open();
  return { page, errors, saved, open, current: () => persisted };
}

test('duplicate events require explicit selections and confirmation, preserve evidence and refresh after save/reload', { timeout: 60000 }, async (t) => {
  const { page, errors, saved, open, current } = await harness(t);
  const dialog = page.locator('#duplicateLifeEventsDialog');
  const summary = page.locator('#duplicateLifeEventsSummary');
  const checks = dialog.locator('input[type="checkbox"]');
  assert.match(await summary.textContent(), /candidates found: 3.*People affected: 2.*High confidence.*: 2/);
  assert.equal(await checks.count(), 3);
  assert.equal(await dialog.locator('input:checked').count(), 0);
  assert.equal(await page.locator('#duplicateLifeEventsDelete').isDisabled(), true);
  const scores = await dialog.locator('.duplicate-life-event-selection strong').allTextContents();
  const confidence = scores.map((text) => Number(text.match(/(\d+)%/)[1]));
  assert.deepEqual(confidence, [...confidence].sort((a, b) => b - a));
  assert.ok(confidence[2] >= 80 && confidence[2] < 95, 'medium-high matches are distinguished from 95%+ matches');
  assert.match(await dialog.locator('.duplicate-life-event-explanation').last().textContent(), /Same event type.*Same date.*Place similarity.*Notes similarity/);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  for (const width of [1440, 640]) {
    await page.setViewportSize({ width, height: 1000 });
    const layout = await dialog.evaluate((element) => {
      const card = element.querySelector('.duplicate-life-event-card');
      const comparison = card.querySelector('.duplicate-life-event-comparison');
      const panels = [...comparison.children].map((panel) => panel.getBoundingClientRect());
      const style = getComputedStyle(card);
      return {
        overflow: element.scrollWidth > element.clientWidth,
        stacked: panels[1].top > panels[0].top,
        background: style.backgroundColor, color: style.color
      };
    });
    assert.equal(layout.overflow, false, 'review is readable without horizontal scrolling');
    assert.equal(layout.stacked, width < 700, 'comparison adapts to narrow screens');
    assert.notEqual(layout.background, layout.color, 'theme supplies distinct card and text colors');
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('#duplicateLifeEventsSelectAll').click();
  assert.equal(await dialog.locator('input:checked').count(), 3);
  await checks.first().uncheck();
  assert.equal(await dialog.locator('input:checked').count(), 2);
  await page.locator('#duplicateLifeEventsClear').click();
  assert.equal(await dialog.locator('input:checked').count(), 0);
  const residence = dialog.locator('.duplicate-life-event-card').filter({ hasText: 'Residence | 1900' });
  await residence.locator('details').last().locator('summary').click();
  assert.match(await residence.locator('pre').last().textContent(), /SOUR @S2@.*\n2 OBJE @O1@/);
  await residence.locator('input').check();
  await page.locator('#duplicateLifeEventsDelete').click();
  assert.match(await page.locator('#duplicateLifeEventsConfirmSummary').textContent(), /Duplicates selected: 1\. Events to be removed: 1\. People affected: 1/);
  await page.locator('#duplicateLifeEventsConfirmDialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(saved.length, 0);
  const education = dialog.locator('.duplicate-life-event-card').filter({ hasText: 'Education | 1902' });
  await education.locator('input').check();
  await page.locator('#duplicateLifeEventsDelete').click();
  await page.getByRole('button', { name: 'Delete Duplicates', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#duplicateLifeEventsStatus').textContent.startsWith('Deleted 2 selected duplicate events and saved'));
  assert.equal(saved.length, 1);
  assert.equal((current().match(/^1 RESI$/gm) || []).length, 1);
  assert.equal((current().match(/^1 EDUC /gm) || []).length, 1);
  assert.equal((current().match(/^1 MARR$/gm) || []).length, 2, 'unselected family events remain');
  assert.match(current(), /0 @S2@ SOUR/);
  assert.match(current(), /0 @O1@ OBJE\r\n1 FILE example.jpg/);
  assert.match(current(), /Australian Army/);
  assert.match(current(), /Royal Australian Navy/);
  assert.match(await summary.textContent(), /candidates found: 1/);
  assert.match(await dialog.locator('.duplicate-life-event-card').textContent(), /Shared family event: affects Alex Example and Robin Example/);
  await dialog.locator('input').check();
  await page.locator('#duplicateLifeEventsDelete').click();
  assert.match(await page.locator('#duplicateLifeEventsConfirmSummary').textContent(), /People affected: 2/);
  await page.getByRole('button', { name: 'Delete Duplicates', exact: true }).click();
  await page.waitForSelector('#duplicateLifeEventsSummary.maintenance-result-success');
  assert.equal(saved.length, 2);
  assert.equal((current().match(/^1 MARR$/gm) || []).length, 1);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('#treeMaintenanceBackButton').click();
  assert.equal(await page.locator('#detailsContent .event-item').filter({ hasText: 'Residence' }).count(), 1);
  assert.equal(await page.locator('#detailsContent .event-item').filter({ hasText: 'Education' }).count(), 1);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('.brand-mark').click();
  await open();
  assert.match(await summary.textContent(), /candidates found: 0/);
  assert.deepEqual(errors, []);
});

test('Property and Police Record/Court Papers can be created and edited without changing supporting evidence', { timeout: 60000 }, async (t) => {
  const { page, errors, current } = await harness(t);
  await page.locator('#duplicateLifeEventsDialog').getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('#treeMaintenanceBackButton').click();
  await page.locator('#viewSwitch').selectOption('tree');
  for (const [key, type, description] of [
    ['PROPERTY', 'Property', 'Synthetic property record'],
    ['POLICE', 'Police Record/Court Papers', 'Synthetic court papers']
  ]) {
    await page.locator('[data-add-life-event]').click();
    await page.locator('#lifeEventType').selectOption(key);
    await page.locator('#lifeEventDate').fill('1905');
    await page.locator('#lifeEventDescription').fill(description);
    await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === '/api/gedcom-save'),
      page.locator('#lifeEventSave').click()
    ]);
    assert.ok(current().includes(`1 EVEN ${description}\r\n2 TYPE ${type}\r\n2 DATE 1905`));
    const card = page.locator('#detailsContent .event-item').filter({ hasText: description });
    await card.click();
    assert.equal(await page.locator('#lifeEventType').inputValue(), key);
    assert.equal(await page.locator('#lifeEventDescription').inputValue(), description);
    await page.locator('#lifeEventDescription').fill(`${description} edited`);
    await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === '/api/gedcom-save'),
      page.locator('#lifeEventSave').click()
    ]);
    assert.ok(current().includes(`1 EVEN ${description} edited\r\n2 TYPE ${type}\r\n2 DATE 1905`));
    assert.match(current(), /0 @S1@ SOUR/);
    assert.match(current(), /2 OBJE @O1@/);
  }
  assert.deepEqual(errors, []);
});

test('Smart Cleanup finds dated Residence duplicates with description/note differences and opens manual review', { timeout: 60000 }, async (t) => {
  const fields = ['2 DATE 1930', '2 PLAC Example town, Victoria, Australia', '2 ADDR Example address', '3 CITY Example town'];
  const tree = ['0 HEAD', '0 @I1@ INDI', '1 NAME Alex /Example/', '1 BIRT', '2 DATE 1900',
    '1 RESI Relocation from Exampleland', ...fields,
    '1 RESI', ...fields, '2 NOTE Relocation from Exampleland', '0 TRLR'].join('\r\n');
  const { page, errors, saved, current } = await harness(t, tree);
  const dialog = page.locator('#duplicateLifeEventsDialog');
  assert.match(await dialog.locator('.duplicate-life-event-explanation').textContent(), /description on one event and a note on the other/);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('.maintenance-smart-run').click();
  const row = page.locator('.maintenance-smart-result').filter({ hasText: 'Duplicate Life Events' });
  await row.waitFor();
  assert.match(await row.textContent(), /1 found/);
  assert.equal(saved.length, 0, 'Smart Cleanup never modifies the GEDCOM');
  await row.getByRole('button', { name: 'Review duplicate events', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('#duplicateLifeEventsScan').disabled);
  assert.match(await page.locator('#duplicateLifeEventsSummary').textContent(), /candidates found: 1/);
  assert.equal(await dialog.locator('input:checked').count(), 0);
  await dialog.locator('input[type="checkbox"]').check();
  await page.locator('#duplicateLifeEventsDelete').click();
  await page.getByRole('button', { name: 'Delete Duplicates', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#duplicateLifeEventsStatus').textContent.startsWith('Deleted 1 selected duplicate event and saved'));
  assert.equal(saved.length, 1);
  assert.equal((current().match(/^1 RESI(?: |$)/gm) || []).length, 1);
  assert.match(current(), /1 RESI Relocation from Exampleland/, 'the reviewed keeper retains its description');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('.maintenance-smart-result')]
    .some(row => row.textContent.includes('Duplicate Life Events') && row.textContent.includes('0 found')));
  assert.deepEqual(errors, []);
});

test('exact undated Residence duplicates are shown for manual confirmation in Data Quality', { timeout: 60000 }, async (t) => {
  const residence = ['1 RESI', '2 PLAC Example town', '2 NOTE Marital Status: Widowed', '2 SOUR @S1@'];
  const tree = ['0 HEAD', '0 @I1@ INDI', '1 NAME Alex /Example/', '1 BIRT', '2 DATE 1800',
    ...residence, ...residence, '2 OBJE @O2@',
    ...residence, '2 NOTE Different event detail', '2 OBJE @O1@',
    '0 @S1@ SOUR', '1 TITL Synthetic register', '0 @O1@ OBJE', '1 FILE example.jpg', '0 TRLR'].join('\r\n');
  const { page, errors, saved, current } = await harness(t, tree);
  assert.match(await page.locator('#duplicateLifeEventsSummary').textContent(), /candidates found: 1/);
  assert.match(await page.locator('.duplicate-life-event-explanation').textContent(), /Exact undated Residence match/);
  assert.equal(saved.length, 0, 'scan never deletes automatically');
  assert.match(await page.locator('.duplicate-life-event-card').textContent(), /O2/);
  await page.locator('#duplicateLifeEventsList input').check();
  await page.locator('#duplicateLifeEventsDelete').click();
  await page.getByRole('button', { name: 'Delete Duplicates', exact: true }).click();
  await page.waitForSelector('#duplicateLifeEventsSummary.maintenance-result-success');
  assert.equal((current().match(/^1 RESI$/gm) || []).length, 2);
  assert.match(current(), /2 OBJE @O1@/);
  assert.deepEqual(errors, []);
});

test('bulk choices span pages, allow deselection and remove only the selected event blocks', { timeout: 60000 }, async (t) => {
  const pairs = Array.from({ length: 42 }, (_, index) => [
    '1 OCCU Teacher', `2 DATE ${1800 + index}`, '1 OCCU Teacher', `2 DATE ${1800 + index}`
  ]).flat();
  const tree = ['0 HEAD', '0 @I1@ INDI', '1 NAME Alex /Example/', '1 BIRT', '2 DATE 1770', ...pairs, '0 TRLR'].join('\r\n');
  const { page, errors, saved, current } = await harness(t, tree);
  const list = page.locator('#duplicateLifeEventsList');
  assert.equal(await list.locator('input').count(), 40);
  await page.locator('#duplicateLifeEventsSelectAll').click();
  assert.match(await page.locator('#duplicateLifeEventsSelected').textContent(), /^Duplicates selected: 42/);
  await list.locator('input').first().uncheck();
  await page.locator('#duplicateLifeEventsNext').click();
  assert.equal(await list.locator('input:checked').count(), 2);
  await list.locator('input').first().uncheck();
  await page.locator('#duplicateLifeEventsPrevious').click();
  assert.equal(await list.locator('input:checked').count(), 39);
  await page.locator('#duplicateLifeEventsClear').click();
  await page.locator('#duplicateLifeEventsNext').click();
  assert.equal(await list.locator('input:checked').count(), 0);
  await list.locator('input').last().check();
  await page.locator('#duplicateLifeEventsDelete').click();
  await page.getByRole('button', { name: 'Delete Duplicates', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#duplicateLifeEventsStatus').textContent.startsWith('Deleted 1 selected'));
  assert.equal(saved.length, 1);
  assert.equal((current().match(/^1 OCCU Teacher$/gm) || []).length, 83);
  await page.locator('#duplicateLifeEventsSelectAll').click();
  await page.locator('#duplicateLifeEventsDelete').click();
  assert.match(await page.locator('#duplicateLifeEventsConfirmSummary').textContent(), /^Duplicates selected: 41\. Events to be removed: 41/);
  await page.getByRole('button', { name: 'Delete Duplicates', exact: true }).click();
  await page.waitForSelector('#duplicateLifeEventsSummary.maintenance-result-success');
  assert.equal((current().match(/^1 OCCU Teacher$/gm) || []).length, 42);
  assert.deepEqual(errors, []);
});

test('a failed GEDCOM save explicitly leaves the reviewed cleanup marked unsaved', { timeout: 60000 }, async (t) => {
  const { page, errors, saved, current } = await harness(t, fixture, true);
  const original = current();
  await page.locator('#duplicateLifeEventsList input').first().check();
  await page.locator('#duplicateLifeEventsDelete').click();
  await page.getByRole('button', { name: 'Delete Duplicates', exact: true }).click();
  await page.waitForFunction(() => /GEDCOM is not saved/.test(document.querySelector('#duplicateLifeEventsStatus').textContent));
  assert.match(await page.locator('#duplicateLifeEventsStatus').textContent(), /Use Save to GEDCOM/);
  assert.equal(saved.length, 0);
  assert.equal(current(), original, 'failed saving never changes the persisted fixture');
  assert.deepEqual(errors, []);
});
