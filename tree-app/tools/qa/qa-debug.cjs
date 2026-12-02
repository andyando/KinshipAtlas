'use strict';
// Debug: dump what the welcome dashboard rendered for avatars.
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');

const appDir = path.resolve(__dirname, '..', '..');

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

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const log = [];
  page.on('pageerror', (e) => log.push('PAGEERROR ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') log.push('CONSOLE ' + m.text().slice(0, 200)); });
  page.on('requestfailed', (r) => log.push('FAILED ' + r.url()));
  page.on('response', (r) => { if (r.status() >= 400) log.push('HTTP ' + r.status() + ' ' + r.url()); });

  await page.addInitScript(() => {
    try {
      localStorage.clear();
      localStorage.setItem('kinship-atlas:primary-person:v1:qa-real.ged', JSON.stringify({ id: 'I1' }));
    } catch { /* noop */ }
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
  log.push('after people: ' + JSON.stringify(await page.evaluate(() => ({
    view: document.querySelector('#viewSwitch')?.value,
    welcomeVisible: !!document.querySelector('.dashboard-welcome'),
    avatars: document.querySelectorAll('.dashboard-avatar').length,
    cards: document.querySelectorAll('.dashboard-card').length,
    panels: [...document.querySelectorAll('.dashboard-panel-head h3')].map((h) => h.textContent)
  }))));
  await page.waitForTimeout(3000);
  log.push('settled: ' + JSON.stringify(await page.evaluate(() => {
    const avatars = [...document.querySelectorAll('.dashboard-avatar')];
    return {
      avatars: avatars.length,
      html: avatars.map((a) => a.outerHTML.slice(0, 160)),
      body: document.querySelector('.dashboard-welcome')?.innerText.slice(0, 300),
      mediaCount: window.KINSHIP_PRIMARY?.media?.length,
      personMedia: typeof state !== 'undefined' ? (state.people.get('I1')?.media || []).slice(0, 2) : 'n/a'
    };
  })));
  await page.screenshot({ path: 'G:/Git/Kinship_Experimental/tree-app/qa-debug.png' });
  console.log(log.join('\n'));
  await browser.close();
})();
