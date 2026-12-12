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

test('Administration tabs share styles and the embedded city names manager works', { timeout: 60000 }, async (t) => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.open = (url) => { window.qaMapUrl = url; return {}; };
    const event = {
      id: 'fe-sample', title: 'Sample event', shortTitle: '', description: '', category: 'Business',
      startDate: '', endDate: '', location: '', notes: '', primaryPersonId: 'I1', primaryRole: 'Founder',
      primaryComments: '', primaryRelationship: '', createdDate: '2020-01-01T00:00:00Z', modifiedDate: '2020-01-01T00:00:00Z',
      sources: [], media: [], rules: { parents: false, spouses: false, siblings: false, children: false, grandchildren: false,
        allDescendants: false, manualIds: [], excludedIds: [] }
    };
    const categories = ['Business', 'Property', 'Migration', 'Settlement', 'Military', 'Agriculture', 'Community',
      'Religion', 'Education', 'Financial', 'Family Milestone', 'Family Gathering', 'Organisation', 'Custom'];
    const events = [event], links = { 'fe-sample': [['I1', 0, 0]] };
    for (let i = 0; i < 104; i++) {
      const id = `fe-example-${i}`;
      events.push({ ...event, id, title: `Example ${String(104 - i).padStart(3, '0')}`,
        category: i % 2 ? 'Business' : 'Property', startDate: String(1900 + i % 100),
        endDate: i % 3 ? String(1901 + i % 100) : '', location: `Place ${i % 12}` });
      links[id] = [['I1', 0, 0], ...Array.from({ length: i % 3 === 0 ? 9 : i % 3 === 1 ? 1 : 0 }, (_, j) => [`missing-${j}`, 8, 1])];
    }
    localStorage.setItem('kinship-atlas:family-events:v1', JSON.stringify({
      version: 1, updatedAt: 1, trees: { 'example.ged': { categories, events, links } }
    }));
  });
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    const name = decodeURIComponent(url.pathname).slice(1);
    if (name === 'api/media-info') return route.fulfill({ json: { available: true, folder: 'Synthetic media' } });
    if (name === 'api/media-files') return route.fulfill({ json: { files: [] } });
    if (name === 'kinship-selections.json') return route.fulfill({ json: { selections: {} } });
    if (name === 'api/selections') return route.fulfill({ json: { ok: true } });
    if (name.startsWith('api/') || name.endsWith('.ged') || name === 'kinship-defaults.json') return route.fulfill({ status: 404, body: '' });
    if (name === 'primary-data.js') return route.fulfill({
      contentType: 'text/javascript', body: `window.KINSHIP_PRIMARY = ${JSON.stringify({ gedcomName: 'example.ged', gedcomText: gedcom, media: [] })};`
    });
    if (name === 'data/historical-gazetteer.js') return route.fulfill({
      contentType: 'text/javascript',
      body: `window.KINSHIP_HISTORICAL_GAZETTEER = ${JSON.stringify({
        places: { 'Oldtown': { modernName: 'Newtown', latitude: 12, longitude: 34, country: 'Example' },
          'Atown': { modernName: 'Ztown', latitude: 2, longitude: 3, country: 'Example' } },
        aliases: { 'Old Village': 'Oldtown', 'Another Village': 'Ztown' },
        regions: { 'Example Region': { historicalRegion: 'Example Region', latitude: 10, longitude: 20 },
          'Another Region': { historicalRegion: 'Zed Region', latitude: 2, longitude: 4 } }
      })};`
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
  await page.goto('http://127.0.0.1:19881/', { waitUntil: 'networkidle' });
  await page.locator('#settingsButton').click();
  await page.locator('#administrationMenuButton').click();
  const stylesFor = async (selector, properties) => page.locator(selector).first().evaluate(
    (element, fields) => fields.map((field) => getComputedStyle(element)[field]), properties);
  const textStyle = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'color'];
  const buttonStyle = ['fontFamily', 'fontSize', 'fontWeight', 'minHeight', 'padding', 'borderRadius', 'backgroundColor', 'color'];
  const fieldStyle = ['fontFamily', 'fontSize', 'minHeight', 'padding', 'borderRadius', 'borderTopColor', 'backgroundColor', 'color'];
  const panelStyle = ['padding', 'borderRadius', 'borderTopColor', 'backgroundColor', 'boxShadow', 'gap'];
  for (const theme of ['heritage', 'dark', 'parchment', 'forest', 'royal', 'pink']) {
    await page.evaluate((choice) => { document.documentElement.dataset.theme = choice; }, theme);
    await page.locator('[data-administration-section="keywords"]').click();
    await page.mouse.move(0, 0);
    const reference = {
      heading: await stylesFor('#administrationContent .administration-panel-head h2', textStyle),
      description: await stylesFor('#administrationContent .administration-panel-head p', textStyle),
      panel: await stylesFor('#administrationContent .administration-panel', panelStyle),
      button: await stylesFor('#administrationContent .administration-panel-actions .button', buttonStyle),
      smallButton: await stylesFor('#administrationContent .administration-rule-actions .button', buttonStyle),
      input: await stylesFor('#administrationRuleForm input[name="keyword"]', fieldStyle)
    };
    for (const [section, button, smallButton, input] of [
      ['gazetteer', '.gazetteer-test', '.gazetteer-edit', '.gazetteer-search'],
      ['research-sources', '.research-source-actions button', '.research-source-actions button', '.research-source-add input[name="name"]'],
      ['historical-events', '.historical-import-label', '.historical-event-row .administration-rule-actions button', '.historical-event-editor input[name="title"]'],
      ['family-events', '.family-event-actions button', '.family-event-table td .button', '.family-event-field input[name="eventSearch"]'],
      ['media-folder', '.administration-panel-actions .button', null, null]
    ]) {
      await page.locator(`[data-administration-section="${section}"]`).click();
      await page.mouse.move(0, 0);
      const base = '#administrationContent ';
      for (const [label, selector, properties] of [
        ['heading', '.administration-panel-head h2', textStyle],
        ['description', '.administration-panel-head p', textStyle],
        ['panel', '.administration-panel', panelStyle]
      ]) assert.deepEqual(await stylesFor(base + selector, properties), reference[label], `${theme}: ${section} ${label}`);
      const expectedButton = section === 'research-sources' ? reference.smallButton : reference.button;
      assert.deepEqual(await stylesFor(base + button, buttonStyle), expectedButton, `${theme}: ${section} action`);
      if (smallButton) assert.deepEqual(await stylesFor(base + smallButton, buttonStyle), reference.smallButton, `${theme}: ${section} row action`);
      if (input) assert.deepEqual(await stylesFor(base + input, fieldStyle), reference.input, `${theme}: ${section} input`);
    }
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'heritage'; });
  const content = page.locator('#administrationContent');
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const assertOrder = (values, direction, label) => {
    for (let i = 1; i < values.length; i++) {
      const a = values[i - 1], b = values[i];
      assert.ok(a !== '' || b === '', `${label}: empty values must be last`);
      if (a !== '' && b !== '') assert.ok(collator.compare(a, b) * direction <= 0, `${label}: ${a} / ${b}`);
    }
  };
  await page.locator('[data-administration-section="keywords"]').click();
  await page.locator('#administrationRuleForm [name="keyword"]').fill('Unsaved synthetic rule');
  for (const [key, index] of [['keyword', 0], ['classification', 1], ['priority', 2], ['enabled', 3], ['description', 4]]) {
    const button = content.locator(`.administration-sort-button[data-sort-column="${key}"]`);
    for (const direction of [1, -1]) {
      await button.click();
      const values = await content.locator('[data-administration-rule]').evaluateAll((rows, column) => rows.map((row) =>
        column === 3 ? String(Number(row.children[column].querySelector('input').checked)) : row.children[column].textContent.trim()), index);
      assertOrder(values, direction, `keyword ${key}`);
    }
  }
  assert.equal(await page.locator('#administrationRuleForm [name="keyword"]').inputValue(), 'Unsaved synthetic rule');
  await page.locator('[data-administration-section="research-sources"]').click();
  await content.locator('.research-source-add [name="name"]').fill('Unsaved synthetic source');
  for (const key of ['name', 'access', 'description', 'countries', 'eventTypes', 'priority', 'enabled']) {
    const button = content.locator(`.administration-sort-button[data-sort-column="${key}"]`);
    for (const direction of [1, -1]) {
      await button.click();
      const values = await content.locator('.research-source-row').evaluateAll((rows, field) => rows.map((row) => {
        const meta = row.querySelector('.research-source-meta').textContent.split(' · ');
        return ({ name: () => row.querySelector('.research-source-name').textContent,
          access: () => row.querySelector('.research-source-access').textContent,
          description: () => row.querySelector('.research-source-description').textContent,
          countries: () => meta[0], eventTypes: () => meta[1],
          priority: () => row.querySelector('.research-source-priority').value,
          enabled: () => String(Number(!row.classList.contains('is-disabled'))) })[field]().trim();
      }), key);
      assertOrder(values, direction, `research ${key}`);
    }
  }
  assert.equal(await content.locator('.research-source-add [name="name"]').inputValue(), 'Unsaved synthetic source');
  await page.locator('[data-administration-section="historical-events"]').click();
  await content.locator('[data-historical-event-id="german-unification"]').getByRole('button', { name: /^Edit event/ }).click();
  const historicalDraft = content.locator('.historical-event-details .historical-event-editor');
  await historicalDraft.locator('[name="description"]').fill('Unsaved historical description');
  await historicalDraft.locator('[name="newAttachments"]').setInputFiles({ name: 'draft.pdf', mimeType: 'application/pdf', buffer: Buffer.from('synthetic') });
  for (const [key, index] of [['title', 0], ['dates', 1], ['place', 2], ['category', 3]]) {
    const button = content.locator(`.administration-sort-button[data-sort-column="${key}"]`);
    for (const direction of [1, -1]) {
      await button.click();
      const values = await content.locator('[data-historical-event-id]').evaluateAll((rows, column) => rows.map((row) => {
        const value = row.children[column].textContent.trim();
        return value === 'Unknown date' || value === 'Unknown place' ? '' : value.replace(' to ', ' ');
      }), index);
      assertOrder(values, direction, `historical ${key}`);
    }
  }
  assert.equal(await historicalDraft.locator('[name="description"]').inputValue(), 'Unsaved historical description');
  assert.match(await historicalDraft.innerText(), /draft\.pdf \(new\)/);
  assert.equal(await content.locator('[data-historical-event-id="german-unification"] + .historical-event-details').isVisible(), true);
  await page.locator('[data-administration-section="family-events"]').click();
  const familyBefore = await page.evaluate(() => localStorage.getItem('kinship-atlas:family-events:v1'));
  for (const [key, index] of [['title', 0], ['category', 1], ['startDate', 2], ['endDate', 3], ['primaryPerson', 4],
    ['participants', 5], ['location', 6], ['modifiedDate', 7]]) {
    for (const direction of [1, -1]) {
      const button = content.locator(`.administration-sort-button[data-sort-column="${key}"]`);
      await button.click();
      assert.equal(await button.locator('..').getAttribute('aria-sort'), direction === 1 ? 'ascending' : 'descending');
      const readPage = () => content.locator('[data-family-event-row]').evaluateAll((rows, column) => rows.map((row) => {
        const value = row.children[column].textContent.trim();
        return value === 'Undated' ? '' : value;
      }), index);
      const first = await readPage();
      assert.equal(first.length, 100);
      await content.getByRole('button', { name: 'Next page', exact: true }).click();
      const second = await readPage();
      assert.equal(second.length, 5);
      assertOrder([...first, ...second], direction, `family ${key}`);
    }
  }
  assert.equal(await page.evaluate(() => localStorage.getItem('kinship-atlas:family-events:v1')), familyBefore);
  await content.locator('[name="eventSearch"]').fill('Example 01');
  assert.equal(await content.locator('.administration-sort-button[data-sort-column="modifiedDate"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await content.locator('[data-family-event-row]').count(), 10);
  await page.locator('[data-administration-section="keywords"]').click();
  await page.locator('[data-administration-section="family-events"]').click();
  assert.equal(await content.locator('.administration-sort-button[data-sort-column="modifiedDate"]').getAttribute('aria-pressed'), 'true');
  await page.locator('[data-administration-section="gazetteer"]').click();
  const panel = page.locator('#administrationContent .gazetteer-panel');
  for (const tab of ['Historic places', 'Aliases', 'Historic regions']) {
    await panel.getByRole('tab', { name: tab }).click();
    for (const [key, selector] of [['name', '.gazetteer-row-name'], ['detail', '.gazetteer-row-detail']]) {
      const button = panel.locator(`.administration-sort-button[data-sort-column="${key}"]`);
      for (const direction of [1, -1]) {
        await button.click();
        const values = await panel.locator(`.gazetteer-row ${selector}`).allTextContents();
        assertOrder(values.map((value) => value.trim()), direction, `${tab} ${key}`);
      }
    }
  }
  await panel.getByRole('tab', { name: 'Historic places' }).click();
  assert.equal(await panel.getByRole('heading', { name: 'Historic City Names List' }).count(), 1);
  assert.equal(await page.locator('.gazetteer-dialog, [data-administration-open-gazetteer]').count(), 0);
  assert.match(await panel.locator('.gazetteer-list').textContent(), /Oldtown.*Newtown/);
  await panel.locator('.gazetteer-search').fill('Oldtown');
  await panel.locator('.gazetteer-search').press('Enter');
  assert.match(await panel.locator('.gazetteer-result').textContent(), /Newtown.*12, 34/);
  await panel.locator('.gazetteer-map').click();
  assert.match(await page.evaluate(() => window.qaMapUrl), /12(?:%2C|,)34/i);
  const answers = ['15', '35'];
  page.on('dialog', async (dialog) => dialog.accept(answers.shift()));
  await panel.locator('.gazetteer-edit').click();
  assert.match(await panel.locator('.gazetteer-list').textContent(), /15, 35/);
  await panel.locator('.gazetteer-search').fill('');
  await panel.locator('.gazetteer-add').click();
  assert.match(await panel.locator('#gazetteerError').textContent(), /Enter the historic name/);
  await panel.locator('.gazetteer-add-name').fill('Sample Alias');
  await panel.locator('.gazetteer-add-target').fill('Oldtown');
  await panel.locator('.gazetteer-add').click();
  await panel.getByRole('tab', { name: 'Aliases' }).click();
  assert.match(await panel.locator('.gazetteer-list').textContent(), /Sample Alias.*Oldtown/);
  await panel.getByRole('tab', { name: 'Historic regions' }).click();
  assert.match(await panel.locator('.gazetteer-list').textContent(), /Example Region/);
  await panel.getByRole('tab', { name: 'Historic places' }).click();
  await panel.locator('.gazetteer-add-name').fill('Sample Place');
  await panel.locator('.gazetteer-add-target').fill('Sample Modern');
  await panel.locator('.gazetteer-add-lat').fill('21');
  await panel.locator('.gazetteer-add-lon').fill('22');
  await panel.locator('.gazetteer-add').click();
  assert.match(await panel.locator('.gazetteer-list').textContent(), /Sample Place.*21, 22/);
  await panel.locator('#gazetteerImportInput').setInputFiles({
    name: 'example.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ places: { Imported: { latitude: 1, longitude: 2 } } }))
  });
  await page.waitForFunction(() => document.querySelector('.gazetteer-list')?.textContent.includes('Imported'));
  const [download] = await Promise.all([page.waitForEvent('download'), panel.locator('.gazetteer-export').click()]);
  const exported = JSON.parse(await fs.readFile(await download.path(), 'utf8'));
  assert.equal(exported.historicalGazetteer.Imported.latitude, 1);
  assert.equal(exported.historicalGazetteer.Oldtown.latitude, 15);
  assert.equal(exported.placeAliases['Sample Alias'], 'Oldtown');
  await panel.locator('#gazetteerImportInput').setInputFiles({
    name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{')
  });
  await page.waitForFunction(() => document.querySelector('#gazetteerError')?.textContent.includes('could not be imported'));
  assert.equal(await panel.locator('#gazetteerError').isVisible(), true);
  await page.locator('[data-administration-section="keywords"]').click();
  await page.locator('[data-administration-section="gazetteer"]').click();
  await panel.getByRole('tab', { name: 'Aliases' }).click();
  assert.match(await panel.locator('.gazetteer-list').textContent(), /Sample Alias/);
  await panel.locator('.gazetteer-reload').click();
  assert.doesNotMatch(await panel.locator('.gazetteer-list').textContent(), /Sample Alias/);
  await page.setViewportSize({ width: 360, height: 900 });
  for (const section of ['keywords', 'gazetteer', 'research-sources', 'historical-events', 'family-events', 'media-folder']) {
    await page.locator(`[data-administration-section="${section}"]`).click();
    assert.equal(await page.locator('#administrationContent .administration-panel').evaluate(
      (element) => element.scrollWidth <= element.clientWidth), true, `${section} fits a narrow screen`);
    if (section !== 'media-folder') {
      const sort = page.locator('#administrationContent .administration-sort-button').first();
      await sort.click();
      assert.equal(await sort.getAttribute('aria-pressed'), 'true', `${section} sort works on a narrow screen`);
    }
  }
  await page.evaluate(() => { delete window.KINSHIP_HISTORICAL_GAZETTEER; });
  await page.locator('[data-administration-section="keywords"]').click();
  await page.locator('[data-administration-section="gazetteer"]').click();
  assert.match(await panel.getByRole('alert').textContent(), /data file was not found/);
  assert.deepEqual(errors, []);
});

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
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.waitForFunction(() => [...document.querySelectorAll('.journal-add, .button-secondary')]
    .every((button) => button.getAnimations().length === 0));
  const buttonStyle = (button) => {
    const style = getComputedStyle(button);
    return [style.backgroundColor, style.color, style.borderStyle, style.borderRadius, style.fontWeight];
  };
  const commonButtonStyle = await workspace.getByRole('button', { name: 'Open in tree', exact: true }).evaluate(buttonStyle);
  const checkJournalButtons = async (container) => {
    assert.equal(await container.locator('.journal-add').count(), 2);
    for (const button of await container.locator('.journal-add').all()) {
      assert.deepEqual(await button.evaluate(buttonStyle), commonButtonStyle, 'journal actions share the common secondary button styling');
    }
  };
  const checkConfidenceLayout = async (container) => {
    const row = container.locator('.hypothesis-row').first();
    const originalTheme = await page.locator('html').getAttribute('data-theme');
    for (const width of ['', '220px']) {
      await row.evaluate((element, value) => { element.style.maxWidth = value; }, width);
      for (const theme of ['heritage', 'dark', 'parchment', 'forest', 'royal', 'pink']) {
        await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
        const layout = await row.locator('.hypothesis-confidence').evaluate((bar) => {
          const label = bar.querySelector('.hypothesis-confidence-label');
          const range = document.createRange();
          range.selectNodeContents(label);
          const text = range.getBoundingClientRect();
          const track = bar.getBoundingClientRect();
          const fill = bar.querySelector('.hypothesis-confidence-fill').getBoundingClientRect();
          return {
            clipped: text.top < track.top + bar.clientTop || text.bottom > track.top + bar.clientTop + bar.clientHeight
              || text.left < track.left + bar.clientLeft || text.right > track.left + bar.clientLeft + bar.clientWidth,
            overflow: bar.scrollWidth > bar.clientWidth,
            fillFraction: fill.width / bar.clientWidth
          };
        });
        assert.equal(layout.clipped, false, `${theme}, card width ${width || 'automatic'}: confidence text is fully inside its track`);
        assert.equal(layout.overflow, false, 'the confidence bar does not overflow a narrow card');
        assert.ok(Math.abs(layout.fillFraction - 0.7) < 0.01, 'the fill still represents the saved 70% confidence');
      }
    }
    await row.evaluate((element) => { element.style.maxWidth = ''; });
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, originalTheme);
  };
  await checkJournalButtons(workspace);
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
  await checkConfidenceLayout(workspace);
  await workspace.getByRole('button', { name: 'Open in tree', exact: true }).click();
  await checkJournalButtons(details);
  const journalHeading = details.getByRole('button', { name: /^Research Journal/ });
  if (await journalHeading.getAttribute('aria-expanded') === 'false') await journalHeading.click();
  assert.equal(await details.getByText('Edited from Workspace', { exact: true }).isVisible(), true);
  assert.equal(await details.locator('.hypothesis-row').getByText('70% confidence', { exact: true }).isVisible(), true);
  await checkConfidenceLayout(details);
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
  await page.getByRole('tab', { name: 'Dashboard', exact: true }).click();
  assert.equal(await page.getByRole('heading', { name: 'Analytics diagnostics', exact: true }).count(), 0);
  await page.evaluate(() => { window.KINSHIP_ANALYTICS_DEBUG = true; });
  await page.getByRole('tab', { name: 'Dashboard', exact: true }).click();
  assert.equal(await page.getByRole('heading', { name: 'Analytics diagnostics', exact: true }).count(), 1);
  assert.ok((await workspace.textContent()).includes('Cache entries:'));
  assert.ok((await workspace.textContent()).includes('Average analysis time:'));
  await page.evaluate(() => { window.KINSHIP_ANALYTICS_DEBUG = false; });
  assert.equal(gedcomSaves, 0, 'research notes never write GEDCOM facts');
  assert.deepEqual(errors, []);
});

test('individual Marriage and Divorce edits and confirmed deletion preserve shared family records', { timeout: 60000 }, async (t) => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  const saves = [];
  const longNote = 'A'.repeat(30) + 'B'.repeat(35);
  const exactNote = 'C'.repeat(60);
  page.on('pageerror', (error) => errors.push(error.message));
  let persisted = [
    '0 HEAD', '1 FILE example.ged', '1 GEDC', '2 VERS 5.5.1',
    '0 @I1@ INDI', '1 NAME Alex /Example/', '1 SEX M', '1 BIRT', '2 DATE 1850', '1 FAMS @F1@',
    '0 @I2@ INDI', '1 NAME Robin /Example/', '1 SEX F', '1 BIRT', '2 DATE 1852',
    '1 MARR', '2 DATE BET 1890 AND 1899', '2 PLAC Example additional marriage', `2 NOTE ${longNote}`, '2 SOUR @S1@',
    '1 DIV', '2 DATE 1905', '2 PLAC Example additional divorce', `2 NOTE ${exactNote}`, '2 SOUR @S1@', '1 FAMS @F1@',
    '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@',
    '1 MARR', '2 DATE 1880', '2 PLAC Example shared marriage', '2 NOTE Shared note', `2 NOTE ${exactNote}`, '2 SOUR @S1@',
    '0 @S1@ SOUR', '1 TITL Example register', '0 TRLR', ''
  ].join('\r\n');
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    const name = decodeURIComponent(url.pathname).slice(1);
    if (name === 'api/media-info') return route.fulfill({ json: {
      available: true, folder: 'Synthetic media', saveGedcom: true, readsPrimaryGedcom: true, gedcom: 'example.ged'
    } });
    if (name === 'api/media-files') return route.fulfill({ json: { files: [] } });
    if (name === 'kinship-selections.json') return route.fulfill({ json: { selections: {} } });
    if (name === 'api/selections') return route.fulfill({ json: { ok: true } });
    if (name === 'api/gedcom-save') {
      persisted = route.request().postData();
      saves.push(persisted);
      return route.fulfill({ json: { ok: true } });
    }
    if (name === 'primary-data.js') return route.fulfill({
      contentType: 'text/javascript', body: `window.KINSHIP_PRIMARY = ${JSON.stringify({ gedcomName: 'example.ged', gedcomText: persisted, media: [] })};`
    });
    if (name.startsWith('api/') || name.endsWith('.ged') || name === 'kinship-defaults.json') return route.fulfill({ status: 404, body: '' });
    const file = path.resolve(appDir, name || 'index.html');
    if (!file.startsWith(`${appDir}${path.sep}`)) return route.abort();
    try {
      return route.fulfill({ body: await fs.readFile(file), contentType: { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }[path.extname(file)] || 'application/octet-stream' });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return route.fulfill({ status: 404, body: '' });
    }
  });
  const familyRecords = (text) => text.split(/(?=^0 )/m).filter((block) => /^0 @[^@]+@ FAM\b/.test(block));
  const sharedFamilies = familyRecords(persisted);
  const saveAction = (selector) => Promise.all([
    page.waitForResponse((response) => new URL(response.url()).pathname === '/api/gedcom-save'),
    page.locator(selector).click()
  ]);
  await page.goto('http://127.0.0.1:19879/', { waitUntil: 'networkidle' });
  await page.locator('#viewSwitch').selectOption('tree');
  await page.locator('.person-card[data-person-id="I2"]').click();
  assert.equal(await page.locator('#focusTitle').textContent(), 'Robin Example');
  const marriage = page.locator('.event-item').filter({ hasText: 'Example additional marriage' });
  const divorce = page.locator('.event-item').filter({ hasText: 'Example additional divorce' });
  const shared = page.locator('.event-item[data-family-event="MARR"]');
  assert.match(await marriage.textContent(), new RegExp(`${longNote.slice(0, 60)}…`));
  assert.ok(!(await marriage.textContent()).includes(longNote), 'long notes are truncated in the list');
  assert.ok((await divorce.textContent()).includes(exactNote), 'a 60-character note is not truncated');
  assert.ok(!(await divorce.textContent()).includes(`${exactNote}…`));
  const combinedNotes = `Shared note · ${exactNote}`;
  assert.ok((await shared.textContent()).includes(`${combinedNotes.slice(0, 60)}…`), 'the limit applies across all notes');
  for (const card of [marriage, divorce, shared]) {
    assert.equal(await card.locator('.event-source').count(), 0);
    assert.doesNotMatch(await card.textContent(), /S1|Example register/);
  }
  await marriage.click();
  assert.equal(await page.locator('#lifeEventDescription').inputValue(), longNote, 'full note remains editable');
  assert.equal(await page.locator('.life-event-source-select').inputValue(), 'S1', 'event source remains editable');
  await page.locator('[data-close-dialog="lifeEventDialog"]').click();
  for (const place of ['Example additional marriage', 'Example additional divorce']) {
    const additionalEvent = page.locator('.event-item').filter({ hasText: place });
    await additionalEvent.click();
    assert.equal(await page.locator('#lifeEventSpouseField').isVisible(), place.includes('marriage'),
      'individual marriages offer an optional partner; divorces remain unchanged');
    await page.locator('#lifeEventDate').fill('1895');
    await saveAction('#lifeEventSave');
    assert.ok(persisted.includes(`2 NOTE ${place.includes('marriage') ? longNote : exactNote}\r\n2 SOUR @S1@`),
      'saving an unrelated field preserves the complete note and citation');
    await additionalEvent.click();
    assert.equal(await page.locator('#lifeEventDate').inputValue(), '1895');
    const savesBefore = saves.length;
    await page.locator('#lifeEventDelete').click();
    assert.equal(saves.length, savesBefore, 'the first delete click only asks for confirmation');
    await saveAction('#lifeEventDelete');
    assert.equal(await page.locator('#lifeEventDialog').isVisible(), false);
    assert.equal(await additionalEvent.count(), 0, 'the deleted individual event disappears after saving');
    assert.ok(!persisted.includes(`2 PLAC ${place}`));
    assert.match(persisted, /0 @S1@ SOUR/);
    assert.deepEqual(familyRecords(persisted), sharedFamilies, 'shared family events and relationships remain unchanged');
  }
  await page.locator('.event-item[data-family-event="MARR"]').click();
  await page.locator('#lifeEventDelete').click();
  assert.match(await page.locator('#lifeEventDeleteHint').textContent(), /both spouses/);
  await saveAction('#lifeEventDelete');
  assert.deepEqual(familyRecords(persisted), sharedFamilies.map((block) =>
    block.replace(`1 MARR\r\n2 DATE 1880\r\n2 PLAC Example shared marriage\r\n2 NOTE Shared note\r\n2 NOTE ${exactNote}\r\n2 SOUR @S1@\r\n`, '')),
  'deleting a shared marriage still removes only its event, not the family or relationships');
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#viewSwitch').selectOption('tree');
  await page.locator('.person-card[data-person-id="I2"]').click();
  assert.equal(await page.locator('#detailsContent .event-item').filter({ hasText: 'Example additional' }).count(), 0);
  assert.equal(await page.locator('#detailsContent .relation-button').filter({ hasText: 'Alex Example' }).count(), 1);
  await page.locator('[data-add-life-event="I2"]').click();
  await page.locator('#lifeEventType').selectOption('MARR');
  assert.equal(await page.locator('#lifeEventSpouse').inputValue(), '');
  await page.locator('#lifeEventDate').fill('1920');
  await page.locator('#lifeEventPlace').fill('Synthetic ceremony');
  await saveAction('#lifeEventSave');
  let unknownFamily = familyRecords(persisted).find((block) => block.includes('2 PLAC Synthetic ceremony'));
  assert.ok(unknownFamily);
  assert.match(unknownFamily, /1 WIFE @I2@/);
  assert.doesNotMatch(unknownFamily, /1 HUSB/);
  await page.locator('.event-item[data-family-event="MARR"]').filter({ hasText: 'Synthetic ceremony' }).click();
  await page.locator('#lifeEventSpouse').selectOption('I1');
  await saveAction('#lifeEventSave');
  unknownFamily = familyRecords(persisted).find((block) => block.includes('1 WIFE @I2@') && !block.includes('1 HUSB'));
  assert.ok(unknownFamily);
  assert.doesNotMatch(unknownFamily, /1 MARR/);
  assert.match(familyRecords(persisted).find((block) => block.includes('1 HUSB @I1@')), /1 MARR\r\n2 DATE 1920\r\n2 PLAC Synthetic ceremony/);
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#viewSwitch').selectOption('tree');
  await page.locator('.person-card[data-person-id="I2"]').click();
  await page.locator('.event-item[data-family-event="MARR"]').filter({ hasText: 'Synthetic ceremony' }).click();
  assert.equal(await page.locator('#lifeEventSpouse').inputValue(), 'I1');
  assert.deepEqual(errors, []);
});

test('dark theme gives shared and specialised buttons dark, readable interactive states', { timeout: 60000 }, async (t) => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.route('**/*', (route) => route.abort());
  const cases = [
    ['relationship', 'relation-button'], ['add relationship', 'relation-button empty relation-add'],
    ['edit relationship', 'relation-edit'], ['person card', 'person-card'],
    ['pedigree card', 'pedigree-card'], ['person action', 'research-button'],
    ['primary person', 'research-button primary-person-toggle is-primary'],
    ['favourite person', 'research-button favourite-toggle is-favourite'],
    ['delete person', 'research-button person-delete-button'],
    ['save record', 'research-button gedcom-save-record'], ['save GEDCOM', 'button save-gedcom-button is-dirty'],
    ['secondary', 'button button-secondary'], ['primary', 'button button-primary'],
    ['media folder warning', 'button button-quiet media-button-needed'],
    ['menu', 'menu-item'], ['menu warning', 'menu-item media-button-needed'],
    ['selected theme', 'menu-item theme-option'],
    ['directory person', 'person-list-button'], ['clear directory', 'roster-clear'],
    ['quiet', 'button button-quiet'], ['icon', 'icon-button'],
    ['dialog', 'dialog-button'], ['dialog primary', 'dialog-button dialog-button-primary'],
    ['dialog danger', 'dialog-button dialog-button-danger'],
    ['journal', 'button button-secondary journal-add'], ['journal edit', 'journal-mini-button'],
    ['media add', 'media-add-button'], ['media folder', 'media-folder-button'],
    ['media open folder', 'media-open-folder-button'], ['media primary', 'media-primary-button'],
    ['selected media primary', 'media-primary-button is-primary'],
    ['media remove', 'media-remove-button'], ['media reveal', 'media-reveal-button'],
    ['media person', 'media-library-person'], ['media action', 'media-library-primary-action'],
    ['media delete', 'media-library-delete'], ['image chooser', 'chooser-item'],
    ['media delete option', 'media-delete-option'],
    ['media delete danger option', 'media-delete-option media-delete-option-danger'],
    ['event attachment remove', 'life-event-media-remove'],
    ['event source remove', 'life-event-source-remove'], ['GEDCOM field remove', 'gedcom-field-remove'],
    ['birth country', 'birth-country-accept'], ['accepted birth country', 'birth-country-accept is-accepted'],
    ['portrait zoom', 'hero-frame-zoom'], ['portrait reset', 'hero-frame-reset'],
    ['portrait replace', 'hero-frame-replace'], ['portrait reframe', 'detail-monogram-reframe'],
    ['portrait edit', 'detail-monogram-edit'], ['portrait expand', 'detail-monogram-expand'],
    ['add image', 'chooser-add-button'], ['scan selection', 'dialog-button face-scan-toggle-selection'],
    ['organiser', 'dialog-button media-organise-check-button'],
    ['map person', 'map-popup-person'], ['map play', 'map-timeline-play'],
    ['map playing', 'map-timeline-play is-playing'], ['map reset', 'map-timeline-reset is-active'],
    ['help', '', 'help-nav'], ['help selected', 'is-current', 'help-nav'],
    ['research primary', 'button button-primary', 'research-centre-view'],
    ['research danger', 'button button-secondary research-danger', 'research-centre-view'],
    ['administration selected', 'administration-nav-item is-current'],
    ['media selected view', 'button button-secondary', 'media-library-view-toggle']
  ];
  await page.setContent('<html data-theme="heritage"><body><main id="controls"></main></body></html>');
  await page.addStyleTag({ content: await fs.readFile(path.join(appDir, 'styles.css'), 'utf8') });
  await page.addStyleTag({ content: '#controls { display:grid; grid-template-columns:repeat(4,1fr); gap:12px; } .theme-case { position:relative; padding:12px; min-height:110px; } .theme-case > button { position:static; } *, *::before, *::after { transition:none !important; animation:none !important; }' });
  await page.evaluate((cases) => {
    for (const [name, className, parentClass = ''] of cases) {
      const wrapper = document.createElement('div');
      wrapper.className = `theme-case ${parentClass}`;
      const button = document.createElement('button');
      button.className = className;
      button.dataset.themeCase = name;
      button.textContent = 'Synthetic action';
      if (name === 'media selected view') button.setAttribute('aria-pressed', 'true');
      if (name === 'selected theme') button.setAttribute('aria-checked', 'true');
      if (className.includes('media-delete-option')) button.innerHTML = '<strong>Synthetic action</strong><span>Explanation</span>';
      wrapper.append(button);
      document.querySelector('#controls').append(wrapper);
    }
    const bulk = document.createElement('div');
    bulk.className = 'media-library-bulk theme-case';
    bulk.innerHTML = '<button id="mediaLibraryBulkApplyButton" class="button button-primary" data-theme-case="media bulk apply">Apply classification</button>';
    document.querySelector('#controls').append(bulk);
  }, cases);
  const relationship = page.locator('[data-theme-case="relationship"]');
  const lightBackground = await relationship.evaluate((button) => getComputedStyle(button).backgroundColor);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  const assertDark = async (button, state) => {
    const palette = await button.evaluate((element) => {
      const rgb = (color) => color.match(/[\d.]+/g).map(Number);
      const luminance = (channels) => channels.slice(0, 3).map((value) => {
        value /= 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
      const style = getComputedStyle(element);
      let background = rgb(style.backgroundColor);
      for (let parent = element.parentElement; background[3] === 0 && parent; parent = parent.parentElement) {
        background = rgb(getComputedStyle(parent).backgroundColor);
      }
      const bg = luminance(background);
      const contrast = Math.min(...[element, ...element.querySelectorAll('strong, span')].map((label) => {
        const fg = luminance(rgb(getComputedStyle(label).color));
        return (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05);
      }));
      return { name: element.dataset.themeCase, bg, contrast };
    });
    assert.ok(palette.bg < 0.2, `${palette.name} ${state}: button surface stays dark`);
    if (state !== 'disabled') assert.ok(palette.contrast >= 4.5, `${palette.name} ${state}: label contrast ${palette.contrast.toFixed(2)} is at least 4.5:1`);
  };
  for (const button of await page.locator('[data-theme-case]').all()) {
    await page.mouse.move(0, 0);
    await assertDark(button, 'normal');
    await button.hover();
    await assertDark(button, 'hover');
    await page.mouse.move(0, 0);
    await button.focus();
    await assertDark(button, 'focus');
    await button.evaluate((element) => { element.disabled = true; });
    await assertDark(button, 'disabled');
    await button.evaluate((element) => { element.disabled = false; });
  }
  const bulk = page.locator('.media-library-bulk');
  assert.ok(await bulk.evaluate((element) => {
    const channels = getComputedStyle(element).backgroundColor.match(/[\d.]+/g).map(Number);
    return Math.max(...channels.slice(0, 3)) < 80;
  }), 'the bulk classification panel is dark too');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'heritage'; });
  assert.equal(await relationship.evaluate((button) => getComputedStyle(button).backgroundColor), lightBackground, 'returning to a light theme restores its original palette');
});

test('Welcome portraits are square and 150% size; Heritage and Pink Fern persist with independent toolbar images', { timeout: 60000 }, async (t) => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    const name = decodeURIComponent(url.pathname).slice(1);
    if (name === 'api/media-info') return route.fulfill({ json: { available: true, folder: 'Synthetic media', saveGedcom: true } });
    if (name === 'api/media-files') return route.fulfill({ json: { files: [{ path: 'bundled.svg', type: 'image/svg+xml' }] } });
    if (name === 'kinship-selections.json') return route.fulfill({ json: { selections: {
      'kinship-atlas:primary-person:v1:example.ged': { id: 'I1' },
      'kinship-atlas:hero-frame:I1': { file: 'bundled.svg', x: 0.1, y: 0, scale: 1.5 }
    } } });
    if (name === 'api/selections') return route.fulfill({ json: { ok: true } });
    if (name.startsWith('api/') || name.endsWith('.ged') || name === 'kinship-defaults.json') return route.fulfill({ status: 404, body: '' });
    if (name === 'primary-data.js') return route.fulfill({
      contentType: 'text/javascript', body: `window.KINSHIP_PRIMARY = ${JSON.stringify({ gedcomName: 'example.ged', gedcomText: gedcom, media: [{ name: 'bundled.svg', url: '/media/bundled.svg', type: 'image/svg+xml' }] })};`
    });
    if (name.startsWith('media/')) return route.fulfill({ contentType: 'image/svg+xml', body: image });
    const file = path.resolve(appDir, name || 'index.html');
    if (!file.startsWith(`${appDir}${path.sep}`)) return route.abort();
    try {
      return route.fulfill({ body: await fs.readFile(file), contentType: { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' }[path.extname(file)] || 'application/octet-stream' });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return route.fulfill({ status: 404, body: '' });
    }
  });
  await page.goto('http://127.0.0.1:19880/', { waitUntil: 'networkidle' });
  assert.ok(await page.locator('.dashboard-avatar').count() >= 3, 'Home and notable/favourite cards all have portraits');
  assert.ok(await page.locator('.dashboard-avatar img').count() > 0);
  assert.ok(await page.locator('.dashboard-avatar:not(:has(img))').count() > 0, 'initials also use the square frame');
  for (const theme of ['heritage', 'dark', 'parchment', 'forest', 'royal', 'pink']) {
    const styles = await page.evaluate((choice) => {
      document.documentElement.dataset.theme = choice;
      const fixture = document.createElement('section');
      fixture.className = 'administration-panel';
      fixture.innerHTML = '<h2>Example</h2><p>Example</p><button class="button button-secondary">Example</button>';
      document.body.append(fixture);
      const style = (node, fields) => fields.map((field) => getComputedStyle(node)[field]);
      const text = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'color'];
      const panel = ['padding', 'borderTopColor', 'borderRadius', 'backgroundColor', 'boxShadow'];
      const button = ['fontFamily', 'fontSize', 'fontWeight', 'minHeight', 'padding', 'borderRadius'];
      const result = [
        [style(document.querySelector('.dashboard-intro h2'), text), style(document.querySelector('#administrationTitle'), text)],
        [style(document.querySelector('.dashboard-intro-note'), text), style(document.querySelector('#administrationSubtitle'), text)],
        [style(document.querySelector('.dashboard-panel-head h3'), text), style(fixture.querySelector('h2'), text)],
        [style(document.querySelector('.dashboard-panel-note'), text), style(fixture.querySelector('p'), text)],
        [style(document.querySelector('.dashboard-panel'), panel), style(fixture, panel)],
        [style(document.querySelector('.dashboard-action'), button), style(fixture.querySelector('button'), button)]
      ];
      fixture.remove();
      return result;
    }, theme);
    for (const [welcome, administration] of styles) assert.deepEqual(welcome, administration, `${theme}: Welcome matches Administration`);
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'heritage'; });
  for (const width of [1440, 360]) {
    await page.setViewportSize({ width, height: 900 });
    for (const avatar of await page.locator('.dashboard-avatar').all()) {
      const shape = await avatar.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return { width: rect.width, height: rect.height, radius: getComputedStyle(element).borderRadius };
      });
      assert.deepEqual(shape, { width: 44 * 1.5, height: 44 * 1.5, radius: '0px' });
    }
    assert.ok(await page.locator('.dashboard-card').evaluateAll((cards) =>
      cards.every((card) => card.scrollWidth <= card.clientWidth)), 'larger portraits do not overflow their cards');
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const transform = await page.locator('.dashboard-home-card .dashboard-avatar img').evaluate((element) =>
    [...new DOMMatrix(getComputedStyle(element).transform).toFloat64Array()]);
  assert.equal(transform[0], 1.5, 'Welcome uses the saved hero zoom');
  assert.ok(transform[12] > 0, 'Welcome uses the saved hero pan');
  const chooseTheme = async (theme) => {
    await page.locator('#settingsButton').click();
    await page.locator('#themeMenuButton').click();
    await page.locator(`[data-theme-choice="${theme}"]`).click();
    if (await page.locator('#settingsPanel').isVisible()) await page.locator('#settingsButton').click();
  };
  await chooseTheme('pink');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'pink');
  assert.equal(await page.locator('[data-theme-choice="pink"]').getAttribute('aria-checked'), 'true');
  const readBanner = () => page.locator('.topbar').evaluate(async (element) => {
    const style = getComputedStyle(element, '::before');
    const url = style.backgroundImage.match(/^url\("(.+)"\)$/)?.[1];
    if (!url) throw new Error('Theme toolbar has no image URL');
    const img = new Image();
    img.src = url;
    await img.decode();
    return { image: new URL(url).pathname, opacity: style.opacity, width: img.naturalWidth,
      barOpacity: getComputedStyle(element).opacity, controlsOpacity: getComputedStyle(element.firstElementChild).opacity };
  });
  const banner = await readBanner();
  assert.equal(banner.image, '/themes/pink-fern.png');
  assert.equal(banner.opacity, '0.75', '25% transparency applies to the image only');
  assert.ok(banner.width > 0, 'the packaged fern PNG really loads');
  assert.equal(banner.barOpacity, '1');
  assert.equal(banner.controlsOpacity, '1');
  await page.reload({ waitUntil: 'networkidle' });
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'pink', 'the theme survives reload');
  assert.equal(await page.locator('[data-theme-choice="pink"]').getAttribute('aria-checked'), 'true');
  await chooseTheme('dark');
  assert.equal(await page.locator('.topbar').evaluate((element) => getComputedStyle(element, '::before').backgroundImage), 'none',
    'the fern image does not leak into other themes');
  await chooseTheme('heritage');
  const heritageBanner = await readBanner();
  assert.equal(heritageBanner.image, '/themes/heritage-fern.png');
  assert.equal(heritageBanner.opacity, '0.25');
  assert.ok(heritageBanner.width > 0, 'the packaged Heritage PNG really loads');
  assert.equal(heritageBanner.barOpacity, '1');
  assert.equal(heritageBanner.controlsOpacity, '1');
  await page.reload({ waitUntil: 'networkidle' });
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'heritage');
  assert.equal((await readBanner()).image, '/themes/heritage-fern.png');
  await chooseTheme('parchment');
  const parchmentBanner = await readBanner();
  assert.equal(parchmentBanner.image, '/themes/parchment-globe.png');
  assert.equal(parchmentBanner.opacity, '0.15');
  assert.ok(parchmentBanner.width > 0, 'the supplied globe PNG really loads');
  assert.equal(parchmentBanner.barOpacity, '1');
  assert.equal(parchmentBanner.controlsOpacity, '1');
  await page.reload({ waitUntil: 'networkidle' });
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'parchment');
  assert.equal((await readBanner()).image, '/themes/parchment-globe.png');
  for (const theme of ['heritage', 'pink', 'parchment']) {
    await chooseTheme(theme);
    await page.locator('#settingsButton').click();
    await page.locator('#themeMenuButton').click();
    await page.locator('#customThemeMenuButton').click();
    await page.locator('#customThemeBannerInput').setInputFiles(path.join(appDir, 'themes', 'pink-fern.png'));
    await page.waitForFunction(() => document.querySelector('.topbar').classList.contains('custom-banner'));
    assert.equal(await page.locator('.topbar').evaluate((element) => getComputedStyle(element, '::before').opacity), '0.5',
      'an explicitly chosen custom banner keeps its existing opacity and takes precedence');
    await page.locator('#customThemeBannerClear').click();
    const restoredBanner = await readBanner();
    assert.equal(restoredBanner.opacity, theme === 'heritage' ? '0.25' : theme === 'parchment' ? '0.15' : '0.75');
    assert.equal(restoredBanner.image, `/themes/${theme === 'parchment' ? 'parchment-globe.png' : `${theme}-fern.png`}`,
      'removing a custom banner restores the selected theme image');
    if (await page.locator('#settingsPanel').isVisible()) await page.locator('#settingsButton').click();
  }
  assert.deepEqual(errors, []);
});

test('World Map timeline shows lifespans, preserves All years and loads themed playback icons', { timeout: 60000 }, async (t) => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const mapGedcom = [
    '0 HEAD', '1 FILE example.ged',
    '0 @I1@ INDI', '1 NAME Alex /Example/', '1 BIRT', '2 DATE 1800', '2 PLAC London, England', '1 DEAT', '2 DATE 1850',
    '0 @I2@ INDI', '1 NAME Blair /Example/', '1 BIRT', '2 DATE 1800', '2 PLAC London, England',
    '0 @I3@ INDI', '1 NAME Casey /Example/', '1 RESI', '2 DATE 1850', '2 PLAC London, England', '1 DEAT', '2 DATE 1900',
    '0 @I4@ INDI', '1 NAME Devon /Example/', '1 BIRT', '2 DATE 1900', '2 PLAC London, England', '1 DEAT', '2 DATE 2001',
    '0 @I5@ INDI', '1 NAME Ellis /Example/', '1 BIRT', '2 DATE 1800', '1 DEAT', '2 DATE 1850', '0 TRLR'
  ].join('\n');
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    const name = decodeURIComponent(url.pathname).slice(1);
    if (name === 'api/media-info') return route.fulfill({ json: { available: true, folder: 'Synthetic media', saveGedcom: true } });
    if (name === 'api/media-files') return route.fulfill({ json: { files: [] } });
    if (name === 'kinship-selections.json') return route.fulfill({ json: { selections: {} } });
    if (name === 'api/selections') return route.fulfill({ json: { ok: true } });
    if (name.startsWith('api/') || name.endsWith('.ged') || name === 'kinship-defaults.json') return route.fulfill({ status: 404, body: '' });
    if (name === 'primary-data.js') return route.fulfill({
      contentType: 'text/javascript', body: `window.KINSHIP_PRIMARY = ${JSON.stringify({ gedcomName: 'example.ged', gedcomText: mapGedcom, media: [] })};`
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
  await page.goto('http://127.0.0.1:19882/', { waitUntil: 'networkidle' });
  await page.locator('#viewMenuButton').click();
  await page.getByRole('menuitem', { name: 'Map View', exact: true }).click();
  await page.locator('.map-timeline').waitFor({ state: 'visible' });
  const ids = () => page.locator('.map-marker').evaluateAll((markers) =>
    markers.flatMap((marker) => marker.pinsRef.map((pin) => pin.person.id)).sort());
  const reset = page.locator('.map-timeline-reset');
  assert.deepEqual(await ids(), ['I1', 'I2', 'I3', 'I4']);
  const range = page.locator('.map-timeline-range');
  assert.equal(await range.getAttribute('max'), '2001', 'the range includes death years without death places');
  for (const [year, expected] of [[1800, ['I1', 'I2']], [1850, ['I1', 'I2']], [1851, ['I2']], [1899, ['I2']], [1900, ['I4']], [2001, ['I4']]]) {
    await range.evaluate((element, value) => { element.value = String(value); element.dispatchEvent(new Event('input', { bubbles: true })); }, year);
    assert.deepEqual(await ids(), expected, `year ${year}`);
    assert.equal(await reset.getAttribute('aria-pressed'), 'false');
    assert.ok((await page.locator('#graphSummary').textContent()).includes(`${expected.length} PLACED`));
  }
  await reset.click();
  assert.deepEqual(await ids(), ['I1', 'I2', 'I3', 'I4']);
  for (const [mode, file] of [['play', 'timeline-play.png'], ['forward', 'timeline-forward.png'], ['fastForward', 'timeline-fast-forward.png']]) {
    const button = page.locator(`.map-timeline-${mode}`).first();
    const icon = button.locator('.map-timeline-icon');
    const artwork = await icon.evaluate(async (element) => {
      const style = getComputedStyle(element);
      const url = style.maskImage.match(/^url\("(.+)"\)$/)?.[1];
      if (!url) throw new Error('Playback icon has no mask image');
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
      let visible = 0;
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) visible++;
      return { file: new URL(url).pathname, visible, area: image.width * image.height };
    });
    assert.equal(artwork.file, `/icons/${file}`);
    assert.ok(artwork.visible > 0 && artwork.visible < artwork.area, 'the supplied PNG has a visible, non-rectangular silhouette');
    for (const theme of ['heritage', 'dark']) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      assert.equal(await icon.evaluate((element) => getComputedStyle(element).backgroundColor),
        await button.evaluate((element) => getComputedStyle(element).color), 'the icon follows the theme text colour');
    }
    await reset.click();
    await button.click();
    assert.equal(await button.getAttribute('aria-label'), 'Pause the timeline');
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    assert.equal(await reset.getAttribute('aria-pressed'), 'false');
    assert.equal(await icon.evaluate((element) => getComputedStyle(element).maskImage), 'none', 'active playback displays pause bars');
    await button.click();
    assert.equal(await button.getAttribute('aria-pressed'), 'false');
    assert.ok((await icon.evaluate((element) => getComputedStyle(element).maskImage)).includes(file));
  }
  await reset.click();
  assert.equal(await reset.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await ids(), ['I1', 'I2', 'I3', 'I4']);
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
    [`${storageKey}:additional-media:v1`]: { I2: ['helper.svg'] },
    'kinship-atlas:historical-events:v1': {
      version: 1,
      overrides: { 'example-event': { id: 'example-event', title: 'Synthetic historical event', startDate: '1900-01-01', description: 'Synthetic historical context.',
        citations: [{ sourceId: 'unavailable-source', fields: [], conflicts: [{ field: 'startDate', value: '1901' }] }] } },
      deletedIds: []
    }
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
  assert.equal(await page.locator('#viewSwitch').inputValue(), '', 'Tree View can be selected on the initial Welcome screen');
  assert.equal(await page.locator('#mediaFolderLink').count(), 0, 'media folder link is removed from the toolbar');
  assert.equal(await page.getByRole('button', { name: 'Change View', exact: true }).count(), 1);
  assert.equal(await page.locator('#welcomeHomeButton svg circle').count(), 1, 'Welcome has a circular home icon');
  assert.equal(await page.locator('#primaryHomeButton svg circle').count(), 1, 'Home Person shows a person inside the house');
  const viewButton = page.locator('#viewMenuButton');
  for (const theme of ['heritage', 'dark', 'parchment', 'forest', 'royal', 'pink']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    assert.equal(await viewButton.evaluate((element) => getComputedStyle(element).color), 'rgb(242, 191, 117)', `${theme}: Change View is highlighted`);
    assert.notEqual(await page.locator('#primaryHomeButton').evaluate((element) => getComputedStyle(element).color), 'rgb(242, 191, 117)', `${theme}: Home Person is not highlighted`);
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'heritage'; });
  await viewButton.click();
  assert.equal(await viewButton.getAttribute('aria-expanded'), 'true');
  assert.equal(await page.locator('#viewPanel [role="menuitem"]').count(), 7);
  assert.equal(await page.locator('#viewPanel [role="menuitem"] svg').count(), 7);
  for (const mode of ['favourites', 'research']) {
    assert.equal(await page.locator(`#viewPanel [data-view="${mode}"] span`).textContent(),
      await page.locator(`#viewSwitch option[value="${mode}"]`).textContent(), `${mode} count is synchronized`);
  }
  assert.equal(await page.locator('#viewPanel').evaluate((element) => getComputedStyle(element).backgroundColor),
    await page.locator('#settingsPanel').evaluate((element) => getComputedStyle(element).backgroundColor));
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#viewPanel').isHidden(), true);
  assert.equal(await viewButton.evaluate((element) => document.activeElement === element), true);
  await viewButton.click();
  await page.locator('#settingsButton').click();
  assert.equal(await page.locator('#viewPanel').isHidden(), true, 'opening Settings closes Change View');
  await page.locator('#settingsButton').click();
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
    const toolbar = await page.locator('.topbar').evaluate((element) => {
      const left = element.querySelector('.topbar-left').getBoundingClientRect();
      const actions = element.querySelector('.topbar-actions').getBoundingClientRect();
      return { leftRight: left.right, actionsLeft: actions.left, actionsRight: actions.right, width: innerWidth };
    });
    assert.ok(toolbar.leftRight <= toolbar.actionsLeft, `toolbar controls do not overlap at ${width}px`);
    assert.ok(toolbar.actionsRight <= toolbar.width, `toolbar controls fit at ${width}px`);
    for (const tab of ['Dashboard', 'Opportunities', 'Backlog', 'Research Board', 'Brick Walls', 'Completed', 'Notable Events', 'Statistics']) {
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
    for (const brand of ['.brand-mark', '.brand-kicker', '#welcomeHomeButton']) {
      await viewButton.click();
      await page.locator(`#viewPanel [data-view="${mode}"]`).click();
      await page.locator(brand).click();
      assert.equal(await page.locator('.dashboard-welcome').isVisible(), true, `Welcome from ${mode}`);
      assert.equal(await page.locator('.main-heading').isVisible(), false);
      assert.equal(await page.locator('.details-panel').isVisible(), false);
      assert.equal(await page.locator('#detailsContent').textContent(), details, `selected record kept from ${mode}`);
      assert.equal(await page.locator('#focusTitle').textContent(), 'Robin Example');
      assert.equal(await page.locator('#backButton').isDisabled(), backDisabled, 'history is preserved');
    }
  }
  assert.equal(await page.locator('#viewSwitch').inputValue(), '', 'Welcome permits selecting the current tree view again');
  await viewButton.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  assert.equal(await page.locator('#viewPanel [data-view="research"]').evaluate((element) => document.activeElement === element), true);
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#viewSwitch').inputValue(), 'tree', 'keyboard can select Tree View from Welcome');
  assert.equal(await page.locator('.details-panel').isVisible(), true);
  assert.equal(await page.locator('.main-heading').isVisible(), true);
  for (const [toggle, mode] of [['[data-favourite-toggle]', 'favourites'], ['[data-research-backlog-toggle]', 'research']]) {
    await page.locator(toggle).first().click();
    assert.match(await page.locator(`#viewPanel [data-view="${mode}"] span`).textContent(), /\(\d+\)/, `${mode} count updates`);
    assert.equal(await page.locator(`#viewPanel [data-view="${mode}"] span`).textContent(),
      await page.locator(`#viewSwitch option[value="${mode}"]`).textContent());
    if (mode === 'research') {
      await viewButton.click();
      await page.locator('#viewPanel [data-view="tree"]').click();
    }
    await page.locator(toggle).first().click();
    assert.equal(await page.locator(`#viewPanel [data-view="${mode}"] span`).textContent(),
      await page.locator(`#viewSwitch option[value="${mode}"]`).textContent());
  }
  await page.locator('#backButton').click();
  assert.equal(await page.locator('#focusTitle').textContent(), 'Alex Example');
  await page.locator('#forwardButton').click();
  assert.equal(await page.locator('#focusTitle').textContent(), 'Robin Example');
  await page.locator('#primaryHomeButton').click();
  assert.equal(await page.locator('#focusTitle').textContent(), 'Alex Example', 'Home Person still navigates to the primary person');
  await page.locator('#backButton').click();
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
  for (const previousView of ['tree', 'pedigree']) {
    await viewButton.click();
    await page.locator(`#viewPanel [data-view="${previousView}"]`).click();
    await page.locator('#settingsButton').click();
    await page.locator('#treeMaintenanceMenuButton').click();
    await page.locator('#treeMaintenanceView').waitFor({ state: 'visible' });
    await viewButton.click();
    await page.locator('#viewPanel [data-view="tree"]').click();
    assert.equal(await page.locator('#treeMaintenanceView').isHidden(), true, `Maintenance closes when returning from ${previousView}`);
    assert.equal(await page.locator('.main-panel').evaluate((element) => element.classList.contains('maintenance-mode')), false);
    assert.equal(await page.locator('.graph-viewport').isVisible(), true);
    assert.equal(await page.locator('.main-heading').isVisible(), true);
    assert.equal(await page.locator('#focusTitle').textContent(), 'Robin Example', 'the selected person is preserved');
  }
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
  assert.equal(await page.locator('[data-import-review]').count(), 0, 'same-year possible matches are auto-linked by the current importer');
  assert.equal(await page.locator('#confirmGedcomImport').isDisabled(), false);
  assert.equal(savedGedcom.length, 0);
  await page.locator('[data-merge-id="P2"]').check();
  assert.equal(await page.locator('[data-merge-id="P2"]').isChecked(), true, 'auto-linked matches still offer an explicit optional merge');
  await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).pathname === '/api/gedcom-save'),
    page.locator('#confirmGedcomImport').click()
  ]);
  assert.equal((savedGedcom.at(-1).match(/^0 @[^@]+@ INDI/gm) || []).length, 3, 'only the genuinely new relative is imported; possible matches are not duplicated');
  assert.match(savedGedcom.at(-1), /Reviewed extra detail/);
  assert.doesNotMatch(savedGedcom.at(-1), /About 1850/);

  await page.locator('#viewSwitch').selectOption('tree');
  for (const [key, type, description] of [
    ['EMPLOYMENT', 'Employment', 'Example Employer'],
    ['NAME', 'Name', 'Example name change'],
    ['OBIT', 'Obituary', 'Example obituary description']
  ]) {
    await page.locator('[data-add-life-event]').click();
    await page.locator('#lifeEventType').selectOption(key);
    await page.locator('#lifeEventDate').fill('1874');
    await page.locator('#lifeEventDescription').fill(description);
    if (key === 'OBIT') {
      await page.locator('#lifeEventTitleText').fill('Example newspaper obituary');
      await page.locator('#lifeEventLongText').fill('First fictional note\nSecond fictional line');
      await page.locator('#lifeEventNotable').click();
    }
    await Promise.all([
      page.waitForResponse((response) => new URL(response.url()).pathname === '/api/gedcom-save'),
      page.locator('#lifeEventSave').click()
    ]);
    assert.ok(savedGedcom.at(-1).match(new RegExp(`1 EVEN ${description}\\r?\\n2 TYPE ${type}\\r?\\n(?:2 TITL [^\\r\\n]*\\r?\\n)?2 DATE 1874`)));
    assert.match(savedGedcom.at(-1), /1 NAME Robin/, 'Name events do not replace the person name');
    const card = page.locator('.event-item').filter({ hasText: description });
    if (key === 'NAME') assert.equal(await card.locator('.event-icon svg circle').count(), 2, 'Name uses the text-field SVG rather than a generic calendar');
    if (key === 'OBIT') {
      assert.equal(await card.locator('.event-icon svg circle').count(), 1);
      assert.equal(await card.locator('.event-icon svg rect').count(), 0, 'Obituary uses the dove, not a calendar or identity card');
      assert.match(await card.textContent(), /Example newspaper obituary/);
      assert.match(savedGedcom.at(-1), /2 NOTE First fictional note\r?\n3 CONT Second fictional line/);
    }
    await card.click();
    assert.equal(await page.locator('#lifeEventType').inputValue(), key);
    assert.equal(await page.locator('#lifeEventDescription').inputValue(), description);
    assert.equal(await page.locator('#lifeEventDate').inputValue(), '1874');
    if (key === 'OBIT') {
      assert.equal(await page.locator('#lifeEventTitleText').inputValue(), 'Example newspaper obituary');
      assert.equal(await page.locator('#lifeEventLongText').inputValue(), 'First fictional note\nSecond fictional line');
    }
    await page.locator('[data-close-dialog="lifeEventDialog"]').click();
  }
  await page.locator('#viewSwitch').selectOption('research');
  await page.getByRole('tab', { name: 'Notable Events', exact: true }).click();
  await page.getByLabel('Filter by event type', { exact: true }).selectOption('Obituary');
  assert.equal(await page.locator('.research-notable-table tbody tr').count(), 1);
  assert.match(await page.locator('.research-notable-table tbody').textContent(), /Example newspaper obituary/);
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
  assert.equal(await page.locator('.event-item').filter({ hasText: 'Example Society' }).locator('.event-icon svg circle').count(), 1, 'Membership uses the identity-card portrait SVG');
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
  await page.locator('#settingsButton').click();
  await page.locator('#administrationMenuButton').click();
  await page.locator('[data-administration-section="historical-events"]').click();
  const historical = page.locator('#administrationContent');
  assert.equal(await historical.getByRole('heading', { name: 'Historical Events', exact: true }).isVisible(), true);
  assert.match(await historical.textContent(), /unverified unless a citation identifies the fields checked/);
  assert.match(await historical.textContent(), /79 historical events/);
  assert.match(await historical.textContent(), /Industrial Revolution/);
  await historical.getByText('Synthetic historical event', { exact: false }).click();
  assert.equal(await historical.getByText('Synthetic historical context.', { exact: true }).isVisible(), true);
  assert.match(await historical.textContent(), /Unavailable source: unavailable-source/);
  assert.match(await historical.textContent(), /source ID: unavailable-source; checked fields: not specified/);
  assert.match(await historical.textContent(), /Conflicting evidence — startDate: 1901/);
  await historical.getByText('Internet Era', { exact: false }).click();
  assert.equal(await historical.locator('details').filter({ hasText: 'Internet Era' })
    .getByText('No citations recorded; all event details remain unverified.').isVisible(), true);
  await historical.getByText('Federation of Australia', { exact: false }).click();
  assert.equal(await historical.getByRole('link', { name: /Federation — National Museum of Australia/ }).getAttribute('href'),
    'https://www.nma.gov.au/defining-moments/resources/federation');
  assert.match(await historical.textContent(), /checked fields: title, startDate, endDate, country/);
  await historical.getByText('Cold War', { exact: false }).click();
  const coldWar = historical.locator('details').filter({ hasText: 'Cold War' });
  assert.match(await coldWar.textContent(), /1991-12-26/);
  assert.match(await coldWar.textContent(), /Conflicting evidence — endDate: 1989/);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#settingsButton').click();
  await page.locator('#administrationMenuButton').click();
  await page.locator('[data-administration-section="historical-events"]').click();
  assert.match(await historical.textContent(), /Synthetic historical event/, 'saved historical events survive reload');
  await historical.getByText('Manage historical sources', { exact: true }).click();
  const sourceManager = historical.locator('section > details').first();
  let sourceForm = sourceManager.locator('form');
  await sourceForm.getByLabel('Source ID (lowercase letters, numbers and hyphens)').fill('example-archive');
  await sourceForm.getByLabel('Title', { exact: true }).fill('Example archive');
  await sourceForm.getByLabel('Source type').fill('Archive');
  await sourceForm.getByLabel('Reference ID').fill('EX-1');
  await sourceForm.getByLabel('URL').fill('https://example.test/record');
  await sourceForm.getByRole('button', { name: 'Add source' }).click();
  await sourceManager.getByRole('button', { name: 'Edit source Example archive' }).click();
  sourceForm = sourceManager.locator('form');
  await sourceForm.getByLabel('Publisher').fill('Example publisher');
  await sourceForm.getByRole('button', { name: 'Save source' }).click();
  await historical.getByText('Internet Era', { exact: false }).click();
  let internetEvent = historical.locator('section > ul > li').filter({ hasText: 'Internet Era' });
  await internetEvent.getByText('Add citation', { exact: true }).click();
  let citationForm = internetEvent.locator('form');
  await citationForm.getByLabel('Source', { exact: true }).selectOption('example-archive');
  await citationForm.getByLabel('Checked event fields (comma-separated; leave empty for further reading)').fill('title');
  await citationForm.getByLabel('Citation notes').fill('Example research note');
  await citationForm.getByRole('button', { name: 'Add conflicting evidence' }).click();
  await citationForm.getByLabel('Field', { exact: true }).fill('startDate');
  await citationForm.getByLabel('Alternative value').fill('1989');
  await citationForm.getByLabel('Explanation').fill('Another reported year.');
  await citationForm.getByRole('button', { name: 'Add citation', exact: true }).click();
  assert.match(await internetEvent.textContent(), /Conflicting evidence — startDate: 1989/);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#settingsButton').click();
  await page.locator('#administrationMenuButton').click();
  await page.locator('[data-administration-section="historical-events"]').click();
  await historical.getByText('Internet Era', { exact: false }).click();
  internetEvent = historical.locator('section > ul > li').filter({ hasText: 'Internet Era' });
  assert.match(await internetEvent.textContent(), /Example archive — Example publisher/);
  assert.match(await internetEvent.textContent(), /Type: Archive; Reference: EX-1/);
  assert.match(await internetEvent.textContent(), /Conflicting evidence — startDate: 1989/);
  await internetEvent.getByText('Edit citation', { exact: true }).click();
  citationForm = internetEvent.locator('form');
  await citationForm.getByLabel('Citation notes').fill('Updated research note');
  await citationForm.getByRole('button', { name: 'Save citation' }).click();
  assert.match(await internetEvent.textContent(), /Conflicting evidence — startDate: 1989/, 'editing preserves conflicting evidence');
  await historical.getByText('Manage historical sources', { exact: true }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await sourceManager.getByRole('button', { name: 'Delete source Example archive' }).click();
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('still cited'));
  assert.equal(await sourceManager.getByRole('button', { name: 'Edit source Example archive' }).count(), 1);
  const expectedError = errors.findIndex((message) => message.includes('Historical source could not be deleted.'));
  assert.notEqual(expectedError, -1);
  errors.splice(expectedError, 1);
  await internetEvent.getByText('Edit citation', { exact: true }).click();
  citationForm = internetEvent.locator('form');
  page.once('dialog', (dialog) => dialog.accept());
  await citationForm.getByRole('button', { name: 'Delete citation' }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await sourceManager.getByRole('button', { name: 'Delete source Example archive' }).click();
  assert.equal(await sourceManager.getByRole('button', { name: 'Edit source Example archive' }).count(), 0);
  await page.locator('#settingsButton').click();
  await page.locator('#clearButton').click();
  assert.equal(await viewButton.isDisabled(), true, 'Change View is disabled without a tree');
  assert.equal(await page.locator('#viewPanel').isHidden(), true);
  assert.deepEqual(errors, []);
});

test('Maintenance previews and saves Other event conversions without losing supporting data', { timeout: 60000 }, async (t) => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  let saves = 0;
  const supporting = [
    '2 DATE 1916', '2 PLAC Example town', '3 MAP', '4 LATI N1', '4 LONG E1',
    '2 NOTE Original note', '3 CONT Second line', '2 SOUR @S1@', '3 PAGE Example page',
    '2 OBJE @O1@', '2 _NOTABLE Y', '2 RANK Captain', '2 _EXAMPLE Keep me'
  ];
  let persisted = [
    '0 HEAD', '1 GEDC', '2 VERS 5.5.1',
    '0 @I1@ INDI', '1 NAME Alex /Example/', '1 BIRT', '2 DATE 1880',
    '1 EVEN Infantry', '2 TYPE Military', ...supporting,
    '1 EVEN Example address', '2 TYPE Residence', '2 DATE 1900',
    '1 EVEN Unknown description', '2 TYPE Unlisted name',
    '1 EVEN Ceremony', '2 TYPE Marriage',
    '1 EVEN Example employer', '2 TYPE Employment', ...supporting,
    '1 EVEN Previous and new names', '2 TYPE Name Change', ...supporting,
    '1 EVEN Example death notice', '2 TYPE Obituary - The Chemist and Druggist', ...supporting,
    '1 EVEN https://example.invalid/', '2 TYPE WebAddress',
    '1 EVEN Arrival details', '2 TYPE Arrival', ...supporting,
    '0 @S1@ SOUR', '1 TITL Example register', '0 @O1@ OBJE', '1 FILE example.jpg', '0 TRLR'
  ].join('\r\n');
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    const name = decodeURIComponent(url.pathname).slice(1);
    if (name === 'api/media-info') return route.fulfill({ json: {
      available: true, folder: 'Synthetic media', saveGedcom: true, readsPrimaryGedcom: true, gedcom: 'example.ged'
    } });
    if (name === 'api/media-files') return route.fulfill({ json: { files: [] } });
    if (name === 'kinship-selections.json') return route.fulfill({ json: { selections: {} } });
    if (name === 'api/selections') return route.fulfill({ json: { ok: true } });
    if (name === 'api/gedcom-save') {
      persisted = route.request().postData();
      saves += 1;
      return route.fulfill({ json: { ok: true } });
    }
    if (name === 'primary-data.js') return route.fulfill({
      contentType: 'text/javascript',
      body: `window.KINSHIP_PRIMARY = ${JSON.stringify({ gedcomName: 'example.ged', gedcomText: persisted, media: [] })};`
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
  const openReview = async () => {
    await page.locator('#settingsButton').click();
    await page.locator('#treeMaintenanceMenuButton').click();
    await page.locator('#maintenanceRepairCards').getByRole('button', { name: 'Review event types', exact: true }).click();
  };
  await page.goto('http://127.0.0.1:19877/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.dashboard-welcome');
  await openReview();
  assert.match(await page.locator('#otherEventMigrationSummary').textContent(), /6 matching life events across 1 person/);
  assert.match(await page.locator('#otherEventMigrationSummary').textContent(), /1 unmatched, 0 ambiguous and 1 requiring family review/);
  assert.match(await page.locator('#otherEventMigrationList').textContent(), /Military/);
  assert.equal(await page.locator('#otherEventMigrationList').getByRole('columnheader', { name: 'People affected', exact: true }).count(), 1);
  await page.locator('#otherEventMigrationDialog [data-close-dialog]').click();
  assert.equal(saves, 0, 'preview and close leave the GEDCOM untouched');
  await page.locator('#maintenanceRepairCards').getByRole('button', { name: 'Analyse event types', exact: true }).click();
  assert.equal(await page.locator('#lifeEventAnalysisBody').getByRole('columnheader', { name: 'Suggested mapping', exact: true }).count(), 1);
  assert.match(await page.locator('#lifeEventAnalysisBody').getByRole('row').filter({ hasText: 'WebAddress' }).textContent(), /Other: Web Address/);
  await page.locator('#lifeEventAnalysisDialog [data-close-dialog]').click();
  assert.equal(saves, 0, 'analysis is read-only');
  await page.locator('#maintenanceRepairCards').getByRole('button', { name: 'Review event types', exact: true }).click();
  await page.locator('#otherEventMigrationApply').click();
  await page.waitForFunction(() => document.querySelector('#otherEventMigrationStatus').textContent.startsWith('Reclassified 6 events and saved the GEDCOM.'));
  assert.equal(saves, 1);
  assert.ok(persisted.includes(['1 EVEN Infantry', '2 TYPE Military Service', ...supporting].join('\r\n')));
  assert.ok(persisted.includes('1 RESI\r\n2 DATE 1900\r\n2 NOTE Example address'));
  assert.ok(persisted.includes('2 TYPE Unlisted name'));
  assert.ok(persisted.includes('2 TYPE Marriage'));
  assert.ok(persisted.includes(['1 EVEN Example employer', '2 TYPE Employment', ...supporting].join('\r\n')));
  assert.ok(persisted.includes(['1 EVEN Previous and new names', '2 TYPE Name', ...supporting].join('\r\n')));
  assert.ok(persisted.includes('1 NAME Alex /Example/'));
  assert.ok(persisted.includes('2 TYPE Obituary\r\n'));
  assert.ok(persisted.includes('2 TITL Obituary - The Chemist and Druggist'));
  assert.ok(persisted.includes('2 TYPE Web Address'));
  assert.ok(persisted.includes('1 IMMI\r\n'));
  await page.locator('#otherEventMigrationDialog [data-close-dialog]').click();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('.brand-mark').click();
  await openReview();
  assert.match(await page.locator('#otherEventMigrationSummary').textContent(), /^0 matching life events/);
  assert.equal(await page.locator('#otherEventMigrationApply').isDisabled(), true);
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
