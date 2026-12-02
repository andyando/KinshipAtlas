'use strict';
// QA verification: Notable Events tab opens, hero images load on the welcome
// screen after the initial load, and Research Centre preferences persist per
// GEDCOM (23e-research-preferences.js).
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const appDir = process.env.KINSHIP_QA_APP_DIR || path.resolve(__dirname, '..', '..');

const gedcom = [
  '0 HEAD', '1 FILE qa-real.ged', '1 GEDC', '2 VERS 5.5.1', '1 CHAR UTF-8',
  '0 @I1@ INDI', '1 NAME Alex /Example/', '1 SEX M', '1 BIRT', '2 DATE 1 JAN 1850',
  '2 PLAC Example town', '1 DEAT', '2 DATE 1 JAN 1920', '1 OBJE', '2 FILE portrait.svg',
  '1 _NOTABLE Y',
  '0 @I2@ INDI', '1 NAME Robin /Example/', '1 SEX F', '1 BIRT', '2 DATE 1 JAN 1852',
  '1 DEAT', '2 DATE 1 JAN 1922', '1 OBJE', '2 FILE bundled.svg',
  '1 RESI', '2 DATE 1900', '2 PLAC Example town',
  '0 @I3@ INDI', '1 NAME Sam /Example/', '1 SEX M', '1 BIRT', '2 DATE 1875',
  '1 DEAT', '2 DATE 1930', '1 _NOTABLE Y',
  '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@',
  '0 TRLR'
].join('\n');

const image = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="teal"/></svg>';

test('qa-real: Notable Events opens and hero images load on first render', { timeout: 120000 }, async (t) => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.addInitScript(() => {
    try {
      localStorage.clear();
      localStorage.setItem('kinship-atlas:primary-person:v1:qa-real.ged', JSON.stringify({ id: 'I1' }));
    } catch { /* storage unavailable */ }
  });

  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    const name = decodeURIComponent(url.pathname).slice(1);
    if (name === 'api/media-info') return route.fulfill({ json: { available: true, folder: 'Synthetic media', saveGedcom: false } });
    if (name === 'api/media-files') return route.fulfill({ json: { files: [] } });
    if (name === 'kinship-selections.json') return route.fulfill({ json: { selections: {} } });
    if (name === 'api/selections') return route.fulfill({ json: { ok: true } });
    if (name === 'api/gedcom-save') return route.fulfill({ json: { ok: true } });
    if (name.startsWith('api/') || name.endsWith('.ged') || name === 'kinship-defaults.json') return route.fulfill({ status: 404, body: '' });
    if (name === 'primary-data.js') {
      return route.fulfill({
        contentType: 'text/javascript',
        body: `window.KINSHIP_PRIMARY = ${JSON.stringify({
          gedcomName: 'qa-real.ged',
          gedcomText: gedcom,
          media: [
            { path: 'media/portrait.svg', name: 'portrait.svg' },
            { path: 'media/bundled.svg', name: 'bundled.svg' }
          ]
        })};`
      });
    }
    if (name.startsWith('media/')) return route.fulfill({ contentType: 'image/svg+xml', body: image });
    const file = path.resolve(appDir, name || 'index.html');
    if (!file.startsWith(`${appDir}${path.sep}`)) return route.abort();
    try {
      return route.fulfill({
        body: await fs.readFile(file),
        contentType: { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }[path.extname(file)] || 'application/octet-stream'
      });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return route.fulfill({ status: 404, body: '' });
    }
  });

  await page.goto('http://127.0.0.1:19878/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelectorAll('#peopleList [data-person-id]').length > 0, null, { timeout: 90000 });
  await page.waitForTimeout(2500);

  // 1. HERO images on the first render, with no navigation in between.
  const hero = await page.evaluate(() => {
    const avatars = [...document.querySelectorAll('.dashboard-avatar')];
    const imgs = avatars.map((a) => a.querySelector('img')).filter(Boolean);
    return {
      avatars: avatars.length,
      imgs: imgs.length,
      loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length,
      srcs: imgs.map((i) => i.getAttribute('src')).slice(0, 3)
    };
  });
  assert.ok(hero.avatars > 0, `welcome dashboard avatars rendered (${JSON.stringify(hero)})`);
  assert.ok(hero.imgs > 0, `welcome dashboard uses media images (${JSON.stringify(hero)})`);
  assert.equal(hero.loaded, hero.imgs, `every welcome avatar image decoded (${JSON.stringify(hero)})`);

  // 2. Notable Events tab.
  await page.evaluate(() => { const s = document.querySelector('#viewSwitch'); s.value = 'research'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForFunction(() => document.querySelectorAll('#researchCentreTabs [data-research-tab]').length > 0, null, { timeout: 30000 });
  await page.waitForTimeout(1000);
  await page.locator('#researchCentreTabs [data-research-tab="notable"]').click();
  await page.waitForTimeout(1500);
  const notable = await page.evaluate(() => ({
    active: document.querySelector('#researchCentreTabs .is-active')?.dataset.researchTab,
    table: !!document.querySelector('.research-notable-table'),
    rows: document.querySelectorAll('.research-notable-table tbody tr').length,
    head: document.querySelector('#researchCentreContent').innerText.slice(0, 120)
  }));
  assert.equal(notable.active, 'notable', `Notable Events tab becomes active (${JSON.stringify(notable)})`);
  assert.ok(notable.table, `Notable Events table rendered (${JSON.stringify(notable)})`);
  assert.ok(notable.rows > 0, `Notable Events table has rows (${JSON.stringify(notable)})`);
  assert.ok(!/could not be shown|Something went wrong/i.test(notable.head), `Notable Events tab shows no error (${notable.head})`);

  // 3. Preference persisted for the active tab.
  const stored = await page.evaluate(() => {
    try { return JSON.parse(localStorage.getItem('kinship-atlas:research-preferences:v1') || 'null'); } catch { return null; }
  });
  assert.equal(stored?.trees?.['qa-real.ged']?.tab, 'notable', `active tab stored per GEDCOM (${JSON.stringify(stored)})`);

  assert.deepEqual(errors, [], 'no page errors');
});
