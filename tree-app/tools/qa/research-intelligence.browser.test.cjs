'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const appDir = process.env.KINSHIP_QA_APP_DIR || path.resolve(__dirname, '..', '..');
const gedcom = [
  '0 HEAD', '1 FILE example.ged',
  '0 @I1@ INDI', '1 NAME Alex /Example/', '1 BIRT', '2 DATE 1880', '2 PLAC London, England', '2 SOUR @S1@',
  '1 BIRT', '2 DATE 1885', '2 PLAC London, England', '2 SOUR @S2@',
  '1 OCCU Farmer', '2 DATE 1900', '1 EVEN', '2 TYPE Military Service', '2 DATE 1916',
  '1 DEAT', '2 DATE 1950', '2 PLAC Sydney, Australia',
  '0 @I2@ INDI', '1 NAME Robin /Example/', '1 BIRT', '2 DATE 1880', '2 PLAC Berlin, Germany',
  '0 @S1@ SOUR', '1 TITL Example birth register', '0 @S2@ SOUR', '1 TITL Example census', '0 TRLR'
].join('\n');

test('Research intelligence exposes evidence, persistent conflict statuses and person indicators', { timeout: 60000 }, async (t) => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    const name = decodeURIComponent(url.pathname).slice(1);
    if (name === 'api/media-info') return route.fulfill({ json: { available: true, folder: 'Synthetic media', saveGedcom: true } });
    if (name === 'api/media-files') return route.fulfill({ json: { files: [] } });
    if (name === 'kinship-selections.json') return route.fulfill({ json: { selections: { 'kinship-atlas:primary-person:v1:example.ged': { id: 'I1' } } } });
    if (name === 'api/selections') return route.fulfill({ json: { ok: true } });
    if (name.startsWith('api/') || name.endsWith('.ged') || name === 'kinship-defaults.json') return route.fulfill({ status: 404, body: '' });
    if (name === 'primary-data.js') return route.fulfill({
      contentType: 'text/javascript', body: `window.KINSHIP_PRIMARY = ${JSON.stringify({ gedcomName: 'example.ged', gedcomText: gedcom, media: [] })};`
    });
    const file = path.resolve(appDir, name || 'index.html');
    if (!file.startsWith(`${appDir}${path.sep}`)) return route.abort();
    try {
      return route.fulfill({ body: await fs.readFile(file), contentType: { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' }[path.extname(file)] || 'application/octet-stream' });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return route.fulfill({ status: 404, body: '' });
    }
  });
  const appResponse = page.waitForResponse((response) => new URL(response.url()).pathname === '/app.js');
  await page.goto('http://127.0.0.1:19883/', { waitUntil: 'networkidle' });
  assert.deepEqual(await (await appResponse).body(), await fs.readFile(path.join(appDir, 'app.js')), 'the browser loads the current generated build');
  await page.getByRole('button', { name: 'Open Research Workspace', exact: true }).click();
  await page.getByRole('button', { name: 'Open in tree', exact: true }).click();
  assert.equal(await page.locator('.conflict-strip').count(), 1);
  await page.locator('[data-research-score-open]').click();
  await page.getByRole('tab', { name: 'Dashboard', exact: true }).click();
  const conflicts = page.locator('[data-intelligence-category="conflicts"]');
  assert.ok((await conflicts.textContent()).includes('Conflicting Facts (1)'));
  await conflicts.getByRole('button', { name: 'Review Conflicting Facts', exact: true }).click();
  assert.ok((await conflicts.textContent()).includes('S1: Example birth register'));
  assert.ok((await conflicts.textContent()).includes('S2: Example census'));
  const status = page.getByLabel('Conflict status for Alex Example: Birth date', { exact: true });
  await status.selectOption('resolved');
  assert.equal(await page.locator('.conflict-strip').count(), 0);
  await page.getByLabel('Include resolved and ignored conflicts', { exact: true }).check();
  assert.equal(await status.inputValue(), 'resolved');
  await status.selectOption('open');
  assert.equal(await page.locator('.conflict-strip').count(), 1);
  await status.selectOption('ignored');
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('.brand').click();
  await page.getByRole('button', { name: 'Open Research Workspace', exact: true }).click();
  await page.getByRole('tab', { name: 'Dashboard', exact: true }).click();
  assert.equal(await page.locator('.conflict-strip').count(), 0);
  await conflicts.getByRole('button', { name: 'Review Conflicting Facts', exact: true }).click();
  await page.getByLabel('Include resolved and ignored conflicts', { exact: true }).check();
  assert.equal(await status.inputValue(), 'ignored', 'ignored status survives reload');
  await status.selectOption('open');
  await page.getByRole('button', { name: 'All intelligence opportunities', exact: true }).click();
  const gaps = page.locator('[data-intelligence-category="gaps"]');
  assert.ok((await gaps.textContent()).includes('Timeline Gaps (2)'));
  await gaps.getByRole('button', { name: 'Review Timeline Gaps', exact: true }).click();
  assert.equal(await gaps.locator('.research-intel-item').count(), 2);
  assert.ok((await gaps.textContent()).includes('Start event:'));
  assert.ok((await gaps.textContent()).includes('Suggested missing records:'));
  const threshold = page.getByLabel('Timeline gap threshold in years', { exact: true });
  await threshold.fill('40');
  await threshold.press('Tab');
  assert.equal(await gaps.locator('.research-intel-item').count(), 0);
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('.brand').click();
  await page.getByRole('button', { name: 'Open Research Workspace', exact: true }).click();
  await page.getByRole('tab', { name: 'Dashboard', exact: true }).click();
  assert.equal(await threshold.inputValue(), '40', 'the configured gap threshold survives reload');
  await threshold.fill('15');
  await threshold.press('Tab');
  assert.equal(await gaps.locator('.research-intel-item').count(), 2);
  const recommendations = page.locator('[data-intelligence-category="recommendations"]');
  assert.ok((await recommendations.textContent()).includes('Occupation and directory records'));
  assert.ok((await recommendations.textContent()).includes('Fill timeline gaps'));
  await recommendations.getByRole('button', { name: 'Review Research Recommendations', exact: true }).click();
  assert.ok((await recommendations.textContent()).includes('Suggested record types:'));
  assert.ok((await recommendations.textContent()).includes('Suggested sources:'));
  assert.ok(await recommendations.getByRole('link', { name: 'FamilySearch', exact: true }).count());
  for (const url of await recommendations.locator('a[href]').evaluateAll((links) => links.map((link) => link.href))) {
    assert.ok(!/Alex|Robin|Example|1880|1950/.test(url), 'source links contain no profile search parameters');
  }
  await page.getByRole('tab', { name: 'Sources', exact: true }).click();
  await page.locator('[data-research-source-toggle="familysearch"]').click();
  await page.getByRole('tab', { name: 'Dashboard', exact: true }).click();
  assert.equal(await recommendations.getByRole('link', { name: 'FamilySearch', exact: true }).count(), 0, 'disabled source-library entries disappear from cached recommendations');
  await page.locator('.brand').click();
  await page.getByRole('button', { name: 'Open Research Workspace', exact: true }).click();
  const workspace = page.locator('#researchCentreContent');
  await workspace.getByRole('button', { name: '+ Add journal entry', exact: true }).click();
  await page.locator('#journalEntryNotes').fill('Fictional previous search coverage.');
  await page.locator('#journalEntryDialog button[type="submit"]').click();
  await workspace.getByRole('button', { name: '+ Add hypothesis', exact: true }).click();
  await page.locator('#hypothesisName').fill('Fictional unverified possibility');
  await page.locator('#hypothesisSupporting').fill('Supporting evidence remains unknown.');
  await page.locator('#hypothesisDialog button[type="submit"]').click();
  await page.getByRole('tab', { name: 'Dashboard', exact: true }).click();
  assert.ok((await recommendations.textContent()).includes('Review previous research before repeating searches'));
  assert.ok((await recommendations.textContent()).includes('Test open hypotheses'));
  assert.deepEqual(errors, []);
});
