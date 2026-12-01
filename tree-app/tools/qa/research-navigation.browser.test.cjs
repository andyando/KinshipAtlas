'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { test } = require('node:test');
const { chromium } = require('playwright');

const appDir = process.env.KINSHIP_QA_APP_DIR || path.resolve(__dirname, '..', '..');
const gedcom = [
  '0 HEAD', '1 GEDC', '2 VERS 5.5.1',
  '0 @I1@ INDI', '1 NAME Alex /Example/', '1 BIRT', '2 DATE 1 JAN 1850',
  '2 _NOTABLE Y', '1 DEAT', '2 DATE 1 JAN 1920',
  '1 OBJE', '2 FILE bundled.svg',
  '1 OBJE', '2 FILE portrait.svg',
  '0 @I2@ INDI', '1 NAME Robin /Example/', '1 BIRT', '2 DATE 1 JAN 1852',
  '2 _NOTABLE Y', '1 DEAT', '2 DATE 1 JAN 1922', '0 TRLR'
].join('\n');
const image = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="green"/></svg>';

test('Welcome selection, Maintenance media tools and Research Centre navigation', { timeout: 60000 }, async (t) => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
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
    if (name === 'api/media-info') return route.fulfill({ json: { available: true, folder: 'Test media' } });
    if (name === 'api/media-files') return route.fulfill({ json: { files: [
      ...['bundled.svg', 'portrait.svg', 'helper.svg', 'unlinked.svg', 'Archive/unlinked.svg']
        .map((path) => ({ path, type: 'image/svg+xml' })),
      { path: 'notes.txt', type: 'text/plain' }
    ] } });
    if (name === 'kinship-selections.json') return route.fulfill({ json: { selections } });
    if (name === 'api/selections') return route.fulfill({ json: { ok: true } });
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
