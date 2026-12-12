'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const appDir = process.env.KINSHIP_QA_APP_DIR || path.resolve(__dirname, '..', '..');
const gedcom = [
  '0 HEAD', '1 FILE timeline.ged', '1 GEDC', '2 VERS 5.5.1',
  '0 @P@ INDI', '1 NAME Alex /Example/', '1 BIRT', '2 DATE ABT 1842', '2 PLAC Berlin, Germany',
  '2 NOTE A synthetic birth note.', '2 _NOTABLE Y', '2 SOUR @S1@', '2 OBJE', '3 FILE example.png',
  '1 IMMI', '2 DATE 1880', '2 PLAC Sydney, Australia',
  '1 OCCU Carpenter', '2 DATE 1885', '1 DEAT', '2 DATE 1945',
  ...Array.from({ length: 130 }, (_, i) => ['1 RESI', `2 DATE ${1850 + i}`, '2 PLAC Example Town, Australia']).flat(),
  '1 FAMC @FP@', '1 FAMS @FS@',
  '0 @M@ INDI', '1 NAME Morgan /Example/', '1 DEAT', '2 DATE 1907', '1 FAMS @FP@',
  '0 @S@ INDI', '1 NAME Sam /Example/', '1 BIRT', '2 DATE 1850', '1 DEAT', '2 DATE 1920', '1 FAMS @FS@',
  '0 @C@ INDI', '1 NAME Charlie /Example/', '1 BIRT', '2 DATE 1870', '1 FAMC @FS@',
  '0 @J@ INDI', '1 NAME Jordan /Example/', '1 FAMC @FP@', '1 FAMS @FJ@',
  '0 @R@ INDI', '1 NAME Riley /Example/', '1 FAMS @FJ@',
  '0 @G@ INDI', '1 NAME Grace /Example/', '1 BIRT', '2 DATE 1930', '1 FAMC @FCG@', '1 FAMS @FGG@',
  '0 @GG@ INDI', '1 NAME Grey /Example/', '1 BIRT', '2 DATE 1960', '1 FAMC @FGG@',
  '0 @FP@ FAM', '1 HUSB @M@', '1 CHIL @P@', '1 CHIL @J@',
  '0 @FS@ FAM', '1 HUSB @P@', '1 WIFE @S@', '1 CHIL @C@', '1 MARR', '2 DATE 1865',
  '0 @FJ@ FAM', '1 HUSB @J@', '1 WIFE @R@', '1 MARR', '2 DATE 1902',
  '0 @FCG@ FAM', '1 HUSB @C@', '1 CHIL @G@',
  '0 @FGG@ FAM', '1 HUSB @G@', '1 CHIL @GG@',
  '0 @S1@ SOUR', '1 TITL Synthetic birth source', '0 TRLR'
].join('\n');

test('Timeline View preserves focus, filters, navigation, evidence and approved-only biographies', { timeout: 90000 }, async (t) => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1600, height: 1050 } });
  const errors = [];
  let gedcomWrites = 0;
  const uploads = [];
  let savedGedcom = '';
  let savedSelections = {};
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('request', (request) => { if (new URL(request.url()).pathname === '/api/gedcom-save') gedcomWrites++; });
  t.after(() => { if (errors.length) console.error(errors.join('\n')); });
  await page.addInitScript(() => {
    localStorage.setItem('kinship-atlas:primary-person:v1:timeline.ged', JSON.stringify({ id: 'P' }));
    localStorage.setItem('kinship-atlas:historical-links:v1', JSON.stringify({
      version: 1, updatedAt: 1, trees: { 'timeline.ged': { P: [
        { id: 'approved-link', personId: 'P', eventId: 'german-unification', status: 'approved', commentary: 'A cautious, approved interpretation.', periods: ['occupation'] },
        { id: 'suggested-link', personId: 'P', eventId: 'world-war-i', status: 'suggested' },
        { id: 'hidden-link', personId: 'P', eventId: 'great-depression', status: 'hidden' },
        { id: 'rejected-link', personId: 'P', eventId: 'world-war-ii', status: 'rejected' }
      ].map((link) => ({ commentary: '', researchNotes: '', journalIds: [], hypothesisIds: [], ...link })) } }
    }));
  });
  const server = http.createServer((request, response) => { response.writeHead(404); response.end(); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    const name = decodeURIComponent(url.pathname).slice(1);
    if (name === 'api/media-info') return route.fulfill({ json: { available: true, folder: 'Synthetic media', saveGedcom: true } });
    if (name === 'api/media-files') return route.fulfill({ json: { files: [{ path: 'example.png', type: 'image/png' },
      ...uploads.map((path) => ({ path, type: path.endsWith('.png') ? 'image/png' : 'application/pdf' }))] } });
    if (name === 'api/media') {
      const filename = decodeURIComponent(route.request().headers()['x-file-name']);
      uploads.push(filename);
      return route.fulfill({ json: { name: filename, folder: '' } });
    }
    if (name.startsWith('media/')) return route.fulfill({ contentType: name.endsWith('.png') ? 'image/png' : 'application/pdf',
      body: name.endsWith('.png') ? Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j8WQAAAAASUVORK5CYII=', 'base64') : Buffer.from('%PDF-1.4\nSynthetic document\n%%EOF') });
    if (name === 'api/gedcom-save') {
      savedGedcom = route.request().postData() || '';
      return route.fulfill({ json: { ok: true } });
    }
    if (name === 'api/selections') {
      savedSelections = JSON.parse(route.request().postData()).selections;
      return route.fulfill({ json: { ok: true } });
    }
    if (name === 'kinship-selections.json') return route.fulfill({ json: { selections: savedSelections } });
    if (name.startsWith('api/') || name.endsWith('.ged') || name === 'kinship-defaults.json') return route.fulfill({ status: 404, body: '' });
    if (name === 'primary-data.js') return route.fulfill({ contentType: 'text/javascript',
      body: `window.KINSHIP_PRIMARY = ${JSON.stringify({ gedcomName: 'timeline.ged', gedcomText: gedcom, media: [] })};` });
    const file = path.resolve(appDir, name || 'index.html');
    if (!file.startsWith(`${appDir}${path.sep}`)) return route.abort();
    try {
      return route.fulfill({ body: await fs.readFile(file), contentType: { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }[path.extname(file)] || 'application/octet-stream' });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return route.fulfill({ status: 404, body: '' });
    }
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'domcontentloaded' });
  await page.locator('#viewSwitch').selectOption('tree');
  await page.locator('#peopleSearch').fill('Alex Example');
  await page.locator('.person-list-button[data-person-id="P"]').click();
  const toggleLayout = await page.locator('.life-event-toggles label').evaluateAll((labels) => labels.map((label) => {
    const input = label.querySelector('input').getBoundingClientRect();
    const caption = label.querySelector('span').getBoundingClientRect();
    return { inputX: input.x, captionX: caption.x, y: input.y,
      font: getComputedStyle(label.querySelector('span')).fontSize };
  }));
  assert.equal(toggleLayout.length, 3);
  assert.ok(toggleLayout.every((item) => item.inputX === toggleLayout[0].inputX
    && item.captionX === toggleLayout[0].captionX && item.font === toggleLayout[0].font));
  assert.ok(toggleLayout[0].y < toggleLayout[1].y && toggleLayout[1].y < toggleLayout[2].y);
  const relationshipEvents = page.locator('#detailsContent .relationship-life-event');
  assert.match(await relationshipEvents.allTextContents().then((items) => items.join(' ')), /Child: Charlie Example.*Birth/);
  assert.match(await relationshipEvents.allTextContents().then((items) => items.join(' ')), /Parent: Morgan Example.*Death/);
  const relationshipToggle = page.locator('.relationship-events-toggle input');
  await relationshipToggle.uncheck();
  assert.equal(await relationshipEvents.count(), 0);
  await page.locator('.relationship-events-toggle input').check();
  assert.ok(await relationshipEvents.count() > 0);
  const beforeLinks = await page.evaluate(() => localStorage.getItem('kinship-atlas:historical-links:v1'));
  assert.equal(await page.locator('#viewPanel [data-view="timeline"]').count(), 1);
  await page.locator('#viewMenuButton').click();
  await page.locator('#viewPanel [data-view="timeline"]').click();
  const timeline = page.locator('#timelineView');
  await timeline.waitFor({ state: 'visible' });
  assert.equal(await page.locator('#detailsContent .detail-hero h2').textContent(), 'Alex Example');
  assert.match(await page.locator('#timelineSummary').innerText(), /Alex Example/);
  assert.equal(await timeline.locator('.timeline-event').count(), 100, 'only one page is rendered');
  assert.equal(await timeline.locator('[aria-pressed="true"]').count(), 1);
  assert.match(await page.locator('#timelineDetails').innerText(), /Synthetic birth source/);
  assert.match(await page.locator('#timelineDetails').innerText(), /synthetic birth note/);
  assert.match(await page.locator('#timelineDetails .event-media').innerText(), /1 linked media/);
  await page.locator('#timelineNext').click();
  assert.match(await page.locator('#timelineStatus').innerText(), /page 2/);
  assert.ok(await timeline.locator('.timeline-event').count() < 100);
  await page.locator('#timelineFilter').selectOption('approved');
  assert.equal(await timeline.locator('.timeline-event').count(), 1);
  assert.match(await page.locator('#timelineDetails').innerText(), /cautious, approved interpretation/);
  assert.equal(await page.locator('#timelineDetails a').count() > 0, true, 'historical citation links');
  assert.ok(!/World War|Depression/.test(await page.locator('#timelineList').innerText()));
  await page.locator('#timelineDetails').getByRole('button', { name: 'Open Historical Event' }).click();
  await page.locator('#historicalEventDetailsDialog').waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await page.locator('#timelineFilter').selectOption('historical');
  const lifeHistory = await page.locator('#detailsContent .historical-life-event').evaluateAll((items) => items.map((item) =>
    `${item.querySelector('.event-label').textContent.split(' — ')[0]}|${item.querySelector('.event-detail').textContent}`).sort());
  const timelineHistory = await timeline.locator('.timeline-event').evaluateAll((items) => items.map((item) =>
    `${item.querySelector('strong').textContent.replace(/ \((start|end)\)$/, '')}|${item.querySelector('span').textContent}`).sort());
  assert.deepEqual(timelineHistory, lifeHistory, 'Timeline includes every Life Events historical boundary without duplicates');
  assert.ok(timelineHistory.length > 1);
  assert.match(await page.locator('#timelineList').innerText(), /World War I/);
  for (const [title, url] of [
    ['Russian Invasion of East Prussia', 'https://en.wikipedia.org/wiki/Russian_invasion_of_East_Prussia_(1914)'],
    ['Treaty of Versailles', 'https://en.wikipedia.org/wiki/Treaty_of_Versailles'],
    ['East Prussian Evacuation', 'https://en.wikipedia.org/wiki/Evacuation_of_East_Prussia'],
    ['Siege of Königsberg', 'https://en.wikipedia.org/wiki/Battle_of_K%C3%B6nigsberg'],
    ['Soviet Annexation of Northern East Prussia', 'https://en.wikipedia.org/wiki/Kaliningrad_Oblast']
  ]) {
    await timeline.locator('.timeline-event').filter({ hasText: title }).first().click();
    assert.equal(await page.locator('#timelineDetails a').filter({ hasText: 'Wikipedia contributors' }).getAttribute('href'), url);
  }
  assert.equal(await timeline.locator('.timeline-event').filter({ hasText: 'Expulsion of Germans from East Prussia' }).count(), 0, 'unchecked dates are not suggested');
  await timeline.locator('.timeline-event').filter({ has: page.locator('.timeline-event-kind').filter({ hasText: /^Historical Context$/ }) }).first().click();
  assert.match(await page.locator('#timelineDetails').innerText(), /Suggested historical context, not a personal fact/);
  await page.locator('#timelineFilter').selectOption('family');
  const siblingWedding = timeline.locator('.timeline-event').filter({ hasText: 'Jordan Example' });
  assert.match(await siblingWedding.innerText(), /Riley Example/);
  await siblingWedding.click();
  assert.match(await page.locator('#timelineDetails').innerText(), /Spouse \/ partner\s+Riley Example/);
  assert.equal(await page.locator('#timelineDetails').getByRole('button', { name: 'Open Person: Riley Example' }).count(), 1);
  await timeline.locator('[data-timeline-role="parents"]').uncheck();
  await timeline.locator('[data-timeline-role="spouses"]').uncheck();
  await timeline.locator('[data-timeline-role="siblings"]').uncheck();
  assert.equal(await timeline.locator('.timeline-event').count(), 1);
  assert.match(await page.locator('#timelineDetails').innerText(), /Charlie Example/);
  await page.locator('#timelineDetails').getByRole('button', { name: 'Open Person: Charlie Example' }).click();
  assert.match(await page.locator('#timelineSummary').innerText(), /Charlie Example/);
  await page.locator('#peopleSearch').fill('Alex Example');
  await page.locator('.person-list-button[data-person-id="P"]').click();
  await timeline.locator('[data-timeline-jump="marriage"]').click();
  assert.match(await page.locator('#timelineDetails').innerText(), /Marriage/);
  for (const scale of ['5', '10', '20', '50', 'all']) {
    await page.locator('#timelineScale').selectOption(scale);
    assert.equal(await page.locator('#timelineScale').inputValue(), scale);
    assert.ok(await timeline.locator('.timeline-event').count() <= 100);
  }
  await timeline.locator('[data-timeline-zoom="-1"]').click();
  assert.equal(await page.locator('#timelineScale').inputValue(), '50');
  await timeline.locator('[data-timeline-period="1"]').click();
  assert.match(await page.locator('#timelineStatus').innerText(), /1915 to 1964/);
  await timeline.locator('[data-timeline-jump="birth"]').click();
  assert.match(await page.locator('#timelineDetails').innerText(), /ABT 1842/);
  await timeline.locator('[data-timeline-jump="death"]').click();
  assert.match(await page.locator('#timelineDetails').innerText(), /Death/);
  await timeline.locator('[data-timeline-jump="historical"]').click();
  assert.match(await page.locator('#timelineDetails').innerText(), /Sources and citations/);
  await timeline.locator('[data-timeline-jump="present"]').click();
  assert.match(await page.locator('#timelineStatus').innerText(), /No|events/);
  await page.locator('#timelineScale').selectOption('all');
  await page.locator('#timelineBiography').click();
  const bio = page.locator('#biographyDialog');
  await bio.waitFor({ state: 'visible' });
  let text = await bio.locator('.biography-article').innerText();
  assert.match(text, /German Unification/);
  assert.match(text, /cautious, approved interpretation/);
  assert.match(text, /Morgan Example|Charlie Example/);
  assert.match(await bio.locator('[data-section="relationship-events"]').innerText(), /Child: Charlie Example — Birth/);
  assert.ok(await bio.locator('.relationship-event-reference').count() > 0);
  assert.ok(!/World War I|Great Depression|World War II|unapproved suggestion/.test(text));
  await bio.locator('#biographyStyle').selectOption('brief');
  text = await bio.locator('.biography-article').innerText();
  assert.ok(!/World War I|unapproved suggestion/.test(text), 'source restrictions survive preview/style changes');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => localStorage.getItem('kinship-atlas:historical-links:v1')), beforeLinks);
  assert.equal(gedcomWrites, 0);
  await page.locator('button[data-biography-builder]').click();
  await bio.waitFor({ state: 'visible' });
  await bio.locator('#biographyStyle').selectOption('detailed');
  assert.match(await bio.locator('.biography-article').innerText(), /World War I/, 'ordinary Biography Builder resets Timeline restrictions');
  assert.match(await bio.locator('[data-section="relationship-events"]').innerText(), /Parent: Morgan Example — Death/);
  await page.keyboard.press('Escape');
  for (const theme of ['heritage', 'dark', 'parchment', 'forest', 'royal', 'pink']) {
    await page.evaluate((choice) => document.documentElement.dataset.theme = choice, theme);
    await timeline.locator('[data-timeline-jump="birth"]').click();
    const colors = await page.evaluate(() => {
      const get = (selector) => getComputedStyle(document.querySelector(selector)).backgroundColor;
      return [get('.timeline-life'), get('.timeline-family'), get('.timeline-historical')];
    });
    assert.equal(new Set(colors).size, 3, `${theme} categories have distinct backgrounds`);
  }
  await page.setViewportSize({ width: 900, height: 1000 });
  const layout = await page.locator('#timelineView').evaluate((element) => ({
    width: element.clientWidth, scroll: element.scrollWidth,
    list: element.querySelector('#timelineList').clientHeight,
    details: element.querySelector('.timeline-detail-panel').clientHeight
  }));
  assert.ok(layout.width >= layout.scroll && layout.list > 0 && layout.details > 0, 'narrow panels are independently scrollable');
  await page.setViewportSize({ width: 1600, height: 1050 });
  for (const mode of ['tree', 'map', 'pedigree', 'reports', 'media', 'favourites', 'research']) {
    await page.locator('#viewSwitch').selectOption(mode);
    assert.equal(await timeline.isHidden(), true, `${mode} leaves Timeline`);
    assert.equal(await page.locator('#viewSwitch').inputValue(), mode);
    if (mode === 'tree') assert.match(await page.locator('#treeCanvas').innerText(), /Alex Example/);
    await page.locator('#viewSwitch').selectOption('timeline');
    assert.match(await page.locator('#timelineSummary').innerText(), /Alex Example/);
  }
  for (const [button, panel] of [['administrationMenuButton', 'administrationView'], ['treeMaintenanceMenuButton', 'treeMaintenanceView']]) {
    await page.locator('#settingsButton').click();
    await page.locator(`#${button}`).click();
    await page.locator(`#${panel}`).waitFor({ state: 'visible' });
    assert.equal(await timeline.isHidden(), true);
    assert.equal(await page.locator(`#${panel}`).isVisible(), true);
    await page.locator('#viewSwitch').selectOption('timeline');
    assert.match(await page.locator('#timelineSummary').innerText(), /Alex Example/);
  }
  await page.locator('.brand-mark').click();
  assert.equal(await timeline.isHidden(), true);
  await page.locator('#viewSwitch').selectOption('timeline');
  assert.match(await page.locator('#timelineSummary').innerText(), /Alex Example/, 'Home retains selected person');
  await page.locator('.person-action-row').getByRole('button', { name: 'Add Family Event', exact: true }).click();
  const editor = page.locator('[data-family-event-editor]');
  await editor.waitFor({ state: 'visible' });
  assert.equal(await editor.locator('[name="primaryPersonId"]').inputValue(), 'Alex Example');
  assert.equal(await page.locator('#detailsContent .section-heading').filter({ hasText: /^Family Events$/ }).count(), 0);
  assert.equal(await page.locator('.person-action-row').getByRole('button', { name: 'Add Family Event', exact: true }).locator('svg').count(), 1);
  assert.equal(await page.locator('.person-action-row').getByRole('button', { name: 'Add Family Event', exact: true }).evaluate((node) => getComputedStyle(node).fontSize),
    await page.locator('.person-action-row').getByRole('button', { name: 'Add Life Event', exact: true }).evaluate((node) => getComputedStyle(node).fontSize));
  assert.ok(!/Source IDs|participant IDs|Existing media paths|person ID/.test(await editor.innerText()));
  await editor.locator('[name="primaryPersonId"]').fill('Alex');
  await editor.getByRole('button', { name: /^Alex Example \| Born/ }).click();
  const manualPeople = editor.getByRole('group', { name: 'Additional participants', exact: true });
  await manualPeople.locator('[name="manualPerson"]').fill('Riley');
  await manualPeople.getByRole('button', { name: 'Riley Example', exact: true }).click();
  await manualPeople.getByRole('button', { name: 'Add selected person', exact: true }).click();
  assert.match(await manualPeople.locator('.event-reference-item').innerText(), /Riley Example/);
  await manualPeople.getByRole('button', { name: 'Remove person', exact: true }).click();
  await editor.locator('[name="title"]').fill('Example Family Business');
  await editor.locator('[name="category"]').selectOption('Business');
  await editor.locator('[name="primaryRole"]').selectOption('Founder');
  await editor.locator('[name="description"]').fill('A synthetic shared business record.');
  await editor.locator('[name="startDate"]').fill('1872');
  await editor.locator('[name="location"]').fill('Example Town, Germany');
  await editor.locator('[name="sourceSearch"]').fill('Synthetic birth');
  await editor.getByRole('button', { name: 'Synthetic birth source', exact: true }).click();
  await editor.locator('[name="newSourceTitle"]').fill('Synthetic family ledger');
  await editor.getByRole('button', { name: 'Add new source', exact: true }).click();
  await editor.getByRole('button', { name: 'Choose existing attachment', exact: true }).click();
  await editor.getByRole('button', { name: 'example.png', exact: true }).click();
  await editor.getByRole('radio', { name: 'Use example.png as primary card image', exact: true }).check();
  await editor.locator('[name="newAttachments"]').setInputFiles({ name: 'family-ledger.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\nSynthetic\n%%EOF') });
  for (const name of ['parents', 'spouses', 'siblings', 'children', 'grandchildren', 'allDescendants']) await editor.locator(`[name="${name}"]`).check();
  assert.equal(await editor.getByRole('button', { name: 'Confirm and save Family Event' }).isDisabled(), true);
  await editor.getByRole('button', { name: 'Preview participants / Refresh descendants' }).click();
  assert.match(await editor.locator('.family-event-preview').innerText(), /7 people selected/);
  for (const theme of ['heritage', 'dark', 'parchment', 'forest', 'royal', 'pink']) {
    await page.evaluate((value) => document.documentElement.dataset.theme = value, theme);
    const backgrounds = await editor.evaluate((node) => {
      const rgb = (element) => getComputedStyle(element).backgroundColor.match(/\d+/g).slice(0, 3).map(Number);
      return [rgb(node), rgb(node.querySelector('input[name="title"]')), rgb(node.querySelector('textarea'))];
    });
    const brightness = (rgb) => rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
    for (const field of backgrounds.slice(1)) assert.ok(field.every((value) => value === 255) || brightness(field) > brightness(backgrounds[0]), `${theme} text fields are white or lighter than the window`);
  }
  await page.setViewportSize({ width: 760, height: 850 });
  assert.ok(await editor.evaluate((node) => node.scrollWidth <= node.clientWidth + 2), 'Family Event editor wraps at narrow widths');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await editor.locator('[name="confirmParticipants"]').check();
  await editor.getByRole('button', { name: 'Confirm and save Family Event' }).click();
  await editor.waitFor({ state: 'hidden' });
  const readFamily = () => page.evaluate(() => JSON.parse(localStorage.getItem('kinship-atlas:family-events:v1')).trees['timeline.ged']);
  let family = await readFamily();
  assert.equal(family.events.length, 1);
  const familyId = family.events[0].id;
  assert.equal(family.links[familyId].length, 7);
  assert.equal(family.events[0].sources.length, 2);
  assert.deepEqual(family.events[0].media, ['example.png', 'family-ledger.pdf']);
  assert.equal(family.events[0].primaryImage, 'example.png');
  assert.deepEqual(uploads, ['family-ledger.pdf']);
  assert.equal(await page.locator('#detailsContent .event-list .family-event-card').count(), 1, 'Life Events references the shared entity');
  const historicalCount = await page.locator('#detailsContent .historical-life-event').count();
  const relationshipCount = await page.locator('#detailsContent .relationship-life-event').count();
  const familyBeforeToggle = JSON.stringify(await readFamily());
  await page.locator('.family-events-toggle input').uncheck();
  assert.equal(await page.locator('#detailsContent .event-list .family-event-card').count(), 0);
  assert.equal(await page.locator('#detailsContent .historical-life-event').count(), historicalCount);
  assert.equal(await page.locator('#detailsContent .relationship-life-event').count(), relationshipCount);
  assert.equal(JSON.stringify(await readFamily()), familyBeforeToggle, 'the switch does not change saved Family Events');
  await page.locator('.family-events-toggle input').check();
  assert.equal(await page.locator('#detailsContent .event-list .family-event-card').count(), 1);
  const familyCard = page.locator('#detailsContent .event-list .family-event-card');
  assert.ok(!/Founder|Confirmed|Primary person:|Alex Example/.test(await familyCard.innerText()), 'card omits participant metadata and primary person');
  assert.ok(!(await familyCard.locator('.event-detail').allTextContents()).some((text) => /Business/.test(text)), 'category is not repeated in the card summary');
  assert.match(await familyCard.innerText(), /1872/);
  assert.match(await familyCard.locator('img').getAttribute('src'), /example\.png/);
  const cardThumbnail = await familyCard.locator('.event-media-thumb').boundingBox();
  assert.equal(cardThumbnail.width, 46); assert.equal(cardThumbnail.height, 46);
  assert.equal(await familyCard.locator('button button').count(), 0, 'map controls are not nested inside a card button');
  await page.evaluate(() => { window.qaOriginalOpen = window.open; window.open = (url) => { window.qaMapUrl = url; return {}; }; });
  await familyCard.locator('.event-place-map').click();
  assert.match(await page.evaluate(() => window.qaMapUrl), /Example%20Town%2C%20Germany/);
  assert.equal(await page.locator('[data-family-event-details]').count(), 0, 'map click does not open the Family Event details');
  await page.evaluate(() => { window.open = window.qaOriginalOpen; });
  await familyCard.locator('.family-event-open').focus();
  await page.keyboard.press('Enter');
  await page.locator('[data-family-event-details]').waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  const lifeThumbnail = await page.locator('#detailsContent .detail-section-body .event-media-thumb').first().boundingBox();
  assert.equal(lifeThumbnail.width, 46); assert.equal(lifeThumbnail.height, 46, 'Life Events retains original thumbnail dimensions');
  const cardLayout = await page.locator('#detailsContent .event-list .family-event-card').evaluate((node) => {
    node.style.width = '271px';
    return { columns: getComputedStyle(node).gridTemplateColumns.split(' ').length,
      bodyWidth: node.lastElementChild.getBoundingClientRect().width, height: node.getBoundingClientRect().height };
  });
  assert.equal(cardLayout.columns, 2, 'shared cards have icon/content columns, not the personal-event marker column');
  assert.ok(cardLayout.bodyWidth > 180 && cardLayout.height < 220, 'date, image and location fit a narrow person panel');
  await page.locator('#timelineFilter').selectOption('shared-family');
  assert.equal(await timeline.locator('.timeline-event').count(), 1);
  await page.locator('#timelineShowFamilyEvents').uncheck();
  assert.equal(await timeline.locator('.timeline-event').count(), 0);
  await page.locator('#timelineShowFamilyEvents').check();
  await timeline.locator('.timeline-event').click();
  assert.match(await page.locator('#timelineDetails').innerText(), /Founder/);
  assert.equal(await page.locator('#timelineDetails .event-place-map').count(), 1);
  await page.locator('#timelineDetails').getByRole('button', { name: 'Open Family Event', exact: true }).click();
  let familyDetails = page.locator('[data-family-event-details]');
  assert.match(await familyDetails.innerText(), /Synthetic birth source/);
  assert.match(await familyDetails.innerText(), /Synthetic family ledger/);
  assert.ok(!/Family Event ID/.test(await familyDetails.innerText()) && !(await familyDetails.innerText()).includes(familyId));
  assert.deepEqual(await familyDetails.locator('dt').allInnerTexts(), ['Category', 'Date range', 'Location', 'Description', 'Notes',
    'Primary Person', 'Primary Role', 'Primary Comments', 'Relationship To Event'], 'Family popup omits participants and created/modified dates');
  await page.evaluate(() => {
    localStorage.setItem('kinship-atlas:map-provider', 'bing');
    window.qaOriginalOpen = window.open;
    window.open = (url) => { window.qaMapUrl = url; return {}; };
  });
  await familyDetails.locator('.event-place-map').click();
  assert.equal(await page.evaluate(() => window.qaMapUrl), 'https://www.bing.com/maps?q=Example%20Town%2C%20Germany');
  await page.evaluate(() => { window.open = window.qaOriginalOpen; });
  const thumbnail = await familyDetails.locator('.event-media-thumb').boundingBox();
  assert.equal(thumbnail.width, 184); assert.equal(thumbnail.height, 184);
  const narrowThumbnail = await familyDetails.locator('.event-media-strip').evaluate((strip) => {
    strip.style.width = '140px';
    const image = strip.querySelector('.event-media-thumb').getBoundingClientRect();
    const result = { width: image.width, height: image.height, overflow: strip.scrollWidth > strip.clientWidth };
    strip.style.removeProperty('width');
    return result;
  });
  assert.deepEqual(narrowThumbnail, { width: 140, height: 140, overflow: false }, 'enlarged thumbnails shrink without overflowing narrow containers');
  await familyDetails.getByRole('button', { name: 'View Participants / Manage Links' }).click();
  const participants = page.locator('[data-family-event-participants]');
  assert.equal(await participants.locator('.family-event-participant').count(), 7);
  await participants.locator('.family-event-participant').filter({ hasText: 'Grace Example' }).getByRole('button', { name: 'Remove participant' }).click();
  assert.equal(await participants.locator('.family-event-participant').count(), 6);
  await participants.locator('[name="additionalPerson"]').fill('Riley');
  await participants.getByRole('button', { name: 'Riley Example', exact: true }).click();
  await participants.getByRole('button', { name: 'Add participant', exact: true }).click();
  const riley = participants.locator('.family-event-participant').filter({ hasText: 'Riley Example' });
  await riley.locator('[name="role"]').selectOption('Owner');
  await riley.locator('[name="notes"]').fill('Researcher-selected ownership association.');
  await riley.getByRole('button', { name: 'Save link' }).click();
  family = await readFamily();
  assert.equal(family.links[familyId].length, 7);
  assert.equal(family.links[familyId].find((row) => row[0] === 'R')[1], 1, 'researcher-selected Owner role');
  assert.ok(family.events[0].rules.excludedIds.includes('G'));
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await page.locator('#settingsButton').click();
  await page.locator('#administrationMenuButton').click();
  await page.locator('#administrationView').waitFor({ state: 'visible' });
  await page.locator('[data-administration-section="family-events"]').click();
  const administration = page.locator('#administrationContent');
  assert.equal(await administration.locator('[data-family-event-row]').count(), 1);
  await administration.locator('[name="eventSearch"]').fill('does not match');
  assert.equal(await administration.locator('[data-family-event-row]').count(), 0);
  await administration.locator('[name="eventSearch"]').fill('');
  await administration.locator('[data-family-event-row]').getByRole('button', { name: 'Edit', exact: true }).click();
  await editor.waitFor({ state: 'visible' });
  await editor.locator('[name="title"]').fill('Edited Example Family Business');
  assert.equal(await editor.getByRole('radio', { name: 'Use example.png as primary card image', exact: true }).isChecked(), true, 'editing restores the shared card image selection');
  await editor.getByRole('button', { name: 'Remove attachment link', exact: true }).first().click();
  assert.equal(await editor.getByRole('radio', { name: 'No primary card image', exact: true }).isChecked(), true, 'removing the selected attachment clears its card image');
  await editor.getByRole('button', { name: 'Choose existing attachment', exact: true }).click();
  await editor.getByRole('button', { name: 'example.png', exact: true }).click();
  await editor.locator('[name="newAttachments"]').setInputFiles({ name: 'family-card.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j8WQAAAAASUVORK5CYII=', 'base64') });
  await editor.getByRole('radio', { name: 'Use family-card.png as primary card image', exact: true }).check();
  await editor.locator('[name="endDate"]').fill('1900');
  await editor.getByRole('button', { name: 'Preview participants / Refresh descendants' }).click();
  assert.match(await editor.locator('.family-event-preview').innerText(), /7 people selected/);
  assert.match(await editor.locator('.family-event-preview').innerText(), /Riley Example \(Owner; Associated\)/);
  await editor.locator('[name="confirmParticipants"]').check();
  await editor.getByRole('button', { name: 'Confirm and save Family Event' }).click();
  await editor.waitFor({ state: 'hidden' });
  assert.equal((await readFamily()).events[0].primaryImage, 'family-card.png', 'newly uploaded image selection uses the saved attachment path');
  await administration.locator('[data-family-event-row]').getByRole('button', { name: 'Delete', exact: true }).click();
  familyDetails = page.locator('[data-family-event-details]');
  const familyFont = await familyDetails.locator('dd').first().evaluate((node) => {
    const style = getComputedStyle(node); return [style.fontFamily, style.fontSize, style.fontWeight, style.lineHeight];
  });
  const buttonTypography = (node) => {
    const style = getComputedStyle(node);
    return [style.fontFamily, style.fontSize, style.fontWeight, style.minHeight];
  };
  const historicalButtonTypography = await page.locator('#historicalEventDetailsDialog .dialog-button-quiet').evaluate(buttonTypography);
  for (const name of ['Close', 'Edit Family Event', 'View Participants / Manage Links', 'View Family Timeline', 'Open Primary Person', 'Add to Favourites', 'Delete Family Event']) {
    assert.deepEqual(await familyDetails.getByRole('button', { name, exact: true }).evaluate(buttonTypography), historicalButtonTypography, `${name} matches event dialog button typography`);
  }
  for (const theme of ['heritage', 'dark', 'parchment', 'forest', 'royal', 'pink']) {
    const colours = await familyDetails.evaluate((dialog, choice) => {
      document.documentElement.dataset.theme = choice;
      const classes = ['dialog-button dialog-button-danger', 'button button-secondary delete-action',
        'research-button person-delete-button', 'media-library-delete', 'media-delete-option media-delete-option-danger',
        'button button-secondary administration-danger', 'button button-secondary research-task-delete', 'journal-mini-button is-danger'];
      const buttons = classes.map((name) => {
        const button = document.createElement('button'); button.className = name; button.style.transition = 'none';
        dialog.append(button); return button;
      });
      const result = buttons.map((button) => {
        const style = getComputedStyle(button); return [style.backgroundColor, style.color, style.borderTopColor];
      });
      buttons.forEach((button) => button.remove());
      return result;
    }, theme);
    for (const colour of colours) assert.deepEqual(colour, colours[0], `${theme} delete controls share a warning colour`);
    assert.deepEqual(colours[0].slice(0, 2), ['rgb(163, 58, 58)', 'rgb(255, 255, 255)']);
  }
  await familyDetails.getByRole('button', { name: 'Add to Favourites' }).click();
  assert.equal(await familyDetails.getByRole('button', { name: 'Remove Favourite' }).getAttribute('aria-pressed'), 'true');
  await familyDetails.locator('.event-media-thumb').first().click();
  const preview = page.locator('#attachmentPreviewDialog');
  assert.equal(await preview.locator('#attachmentPreviewTitle').innerText(), 'example.png');
  assert.equal(await preview.locator('#attachmentPreviewPosition').innerText(), '1 of 2');
  const controlsAboveImage = async () => {
    const actions = await preview.locator('.dialog-actions').boundingBox();
    const body = await preview.locator('#attachmentPreviewBody').boundingBox();
    assert.ok(actions.y + actions.height <= body.y, 'Family Event image controls are above the image');
  };
  await controlsAboveImage();
  await preview.locator('.attachment-preview-image').evaluate((image) => { image.style.height = '1800px'; image.style.width = 'auto'; });
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 360, height: 600 }]) {
    await page.setViewportSize(viewport);
    const layout = await preview.evaluate((dialog) => {
      const body = dialog.querySelector('#attachmentPreviewBody');
      const actions = dialog.querySelector('.dialog-actions');
      const close = dialog.querySelector('#closeAttachmentPreview').getBoundingClientRect();
      const box = dialog.getBoundingClientRect();
      return {
        height: box.height,
        outerOverflowX: dialog.scrollWidth > dialog.clientWidth,
        outerOverflowY: dialog.scrollHeight > dialog.clientHeight,
        innerOverflowX: body.scrollWidth > body.clientWidth,
        innerOverflowY: body.scrollHeight > body.clientHeight,
        actionsAboveBody: actions.getBoundingClientRect().bottom <= body.getBoundingClientRect().top,
        closeVisible: close.top >= box.top && close.bottom <= box.bottom
      };
    });
    assert.ok(layout.height > viewport.height * .9, 'the image window uses the available height');
    assert.equal(layout.outerOverflowX, false);
    assert.equal(layout.outerOverflowY, false);
    assert.equal(layout.innerOverflowX, false);
    assert.equal(layout.innerOverflowY, true, 'a tall image has one scrollable area');
    assert.equal(layout.actionsAboveBody, true);
    assert.equal(layout.closeVisible, true);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  assert.equal(await preview.locator('#attachmentPreviewPrevious').isDisabled(), true);
  await preview.getByRole('button', { name: 'Next', exact: true }).click();
  await controlsAboveImage();
  assert.equal(await preview.locator('#attachmentPreviewTitle').innerText(), 'family-card.png');
  assert.equal(await preview.locator('#attachmentPreviewNext').isDisabled(), true);
  await preview.getByRole('button', { name: 'Previous', exact: true }).click();
  assert.equal(await preview.locator('#attachmentPreviewTitle').innerText(), 'example.png');
  await page.evaluate(() => { window.qaOriginalOpen = window.open; window.open = (url) => { window.qaImageUrl = url; return {}; }; });
  await preview.getByRole('button', { name: 'Open in a new tab' }).click();
  assert.match(await page.evaluate(() => window.qaImageUrl), /example\.png/);
  await page.evaluate(() => { window.open = window.qaOriginalOpen; });
  await preview.getByRole('button', { name: 'Close', exact: true }).click();
  assert.equal(await familyDetails.isVisible(), true);
  await familyDetails.getByRole('button', { name: 'Close', exact: true }).click();
  await page.evaluate(() => window.KinshipAttachmentPreview.open({
    file: new File(['synthetic'], 'example.txt', { type: 'text/plain' }), path: 'example.txt'
  }));
  assert.ok(await preview.locator('.dialog-actions').evaluate((actions) =>
    actions.getBoundingClientRect().top >= actions.parentElement.querySelector('#attachmentPreviewBody').getBoundingClientRect().bottom),
  'other attachment previews keep controls below their content');
  await preview.getByRole('button', { name: 'Close', exact: true }).click();
  await administration.locator('[data-family-event-row]').getByRole('button', { name: 'Duplicate', exact: true }).click();
  await editor.waitFor({ state: 'visible' });
  await editor.getByRole('button', { name: 'Preview participants / Refresh descendants' }).click();
  await editor.locator('[name="confirmParticipants"]').check();
  await editor.getByRole('button', { name: 'Confirm and save Family Event' }).click();
  assert.equal(await administration.locator('[data-family-event-row]').count(), 2);
  await administration.locator('[data-family-event-row]').filter({ hasText: '(copy)' }).getByRole('button', { name: 'Delete', exact: true }).click();
  familyDetails = page.locator('[data-family-event-details]');
  await familyDetails.locator('input[type="checkbox"]').check();
  await familyDetails.getByRole('button', { name: 'Delete Family Event', exact: true }).click();
  assert.equal(await administration.locator('[data-family-event-row]').count(), 1);
  await administration.locator('[name="customCategory"]').fill('Example Projects');
  await administration.getByRole('button', { name: 'Add category', exact: true }).click();
  assert.ok((await readFamily()).categories.includes('Example Projects'));
  await administration.locator('[name="customCategory"]').fill('Example Projects');
  await administration.getByRole('button', { name: 'Remove custom category' }).click();
  assert.ok(!(await readFamily()).categories.includes('Example Projects'));
  const downloaded = page.waitForEvent('download');
  await administration.getByRole('button', { name: 'Export Family Events (private backup)' }).click();
  const backup = JSON.parse(await fs.readFile(await (await downloaded).path(), 'utf8'));
  assert.equal(backup.tree.events.length, 1);
  await administration.locator('[data-family-event-row]').getByRole('button', { name: 'Delete', exact: true }).click();
  await familyDetails.locator('input[type="checkbox"]').check();
  await familyDetails.getByRole('button', { name: 'Delete Family Event', exact: true }).click();
  assert.equal((await readFamily()).events.length, 0);
  await administration.locator('input[type="file"]').setInputFiles({ name: 'family-events.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  const importDialog = page.getByRole('dialog').filter({ hasText: 'Preview Family Event Import' });
  await importDialog.waitFor({ state: 'visible' });
  assert.equal(await importDialog.getByRole('button', { name: 'Import reviewed backup' }).isDisabled(), true);
  await importDialog.locator('input[type="checkbox"]').check();
  await importDialog.getByRole('button', { name: 'Import reviewed backup' }).click();
  assert.equal((await readFamily()).events.length, 1);
  await page.locator('[data-administration-section="historical-events"]').click();
  const covidRow = administration.locator('[data-historical-event-id="covid-19-pandemic"]');
  await covidRow.getByRole('button', { name: 'View event COVID-19 Pandemic' }).click();
  const covidDetails = administration.locator('[data-historical-event-id="covid-19-pandemic"] + .historical-event-details');
  assert.equal(await covidDetails.locator('a[href="https://en.wikipedia.org/wiki/COVID-19_pandemic"]').count(), 1);
  assert.match(await covidDetails.innerText(), /11 March 2020/);
  await administration.locator('[data-historical-event-id="german-unification"]').getByRole('button', { name: /^Edit event/ }).click();
  const historicalEditor = administration.locator('.historical-event-details .historical-event-editor');
  await historicalEditor.getByRole('button', { name: 'Choose existing attachment', exact: true }).click();
  await historicalEditor.getByRole('button', { name: 'example.png', exact: true }).click();
  await historicalEditor.locator('[name="newAttachments"]').setInputFiles({ name: 'historical-record.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\nHistorical fixture\n%%EOF') });
  assert.equal(await historicalEditor.getByRole('radio', { name: 'Use historical-record.pdf as primary card image' }).count(), 0, 'PDFs cannot be card images');
  await historicalEditor.getByRole('radio', { name: 'Use example.png as primary card image', exact: true }).check();
  await historicalEditor.getByRole('button', { name: 'Save event', exact: true }).click();
  await historicalEditor.waitFor({ state: 'hidden' });
  const savedHistorical = () => page.evaluate(() => JSON.parse(localStorage.getItem('kinship-atlas:historical-events:v1')).overrides['german-unification']);
  assert.deepEqual((await savedHistorical()).media, ['example.png', 'historical-record.pdf']);
  assert.equal((await savedHistorical()).primaryImage, 'example.png');
  const citationCount = (await savedHistorical()).citations.length;
  const unificationDetails = administration.locator('.historical-event-row[data-historical-event-id="german-unification"] + .historical-event-details');
  assert.equal(await unificationDetails.isVisible(), true);
  assert.equal(await unificationDetails.locator('.historical-linked-source').count(), citationCount, 'every citation is shown with its linked source');
  await administration.locator('[data-historical-event-id="german-unification"]').getByRole('button', { name: /^Edit event/ }).click();
  await historicalEditor.locator('[name="description"]').fill('An unsaved event description.');
  await historicalEditor.locator('[name="newAttachments"]').setInputFiles({ name: 'draft-note.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\nDraft\n%%EOF') });
  await unificationDetails.locator('summary', { hasText: 'Link a source' }).click();
  const linkForm = unificationDetails.locator('.historical-citation-form').last();
  await linkForm.getByLabel('Source', { exact: true }).selectOption('__new__');
  await linkForm.getByLabel('Source title', { exact: true }).fill('Synthetic Regional Archive');
  await linkForm.getByLabel('Publisher', { exact: true }).fill('Example Press');
  await linkForm.getByLabel('Checked event fields (comma-separated; leave empty for further reading)').fill('title');
  await linkForm.getByRole('button', { name: 'Link source', exact: true }).click();
  const linkedSource = unificationDetails.locator('.historical-linked-source').filter({ hasText: 'Synthetic Regional Archive — Example Press' });
  await linkedSource.waitFor({ state: 'visible' });
  assert.equal(await historicalEditor.locator('[name="description"]').inputValue(), 'An unsaved event description.', 'linking a source keeps the event draft');
  assert.match(await historicalEditor.innerText(), /draft-note\.pdf \(new\)/, 'pending attachments survive citation changes');
  const sourceStore = await page.evaluate(() => JSON.parse(localStorage.getItem('kinship-atlas:historical-events:v1')));
  assert.equal(sourceStore.sources['synthetic-regional-archive'].title, 'Synthetic Regional Archive', 'new sources get a generated ID');
  assert.equal(sourceStore.overrides['german-unification'].citations.length, citationCount + 1);
  assert.equal(sourceStore.overrides['german-unification'].primaryImage, 'example.png', 'linking a source keeps the card image');
  await linkedSource.locator('summary', { hasText: 'Edit source details' }).click();
  await linkedSource.getByLabel('Publisher', { exact: true }).fill('Example Revised Press');
  await linkedSource.getByRole('button', { name: 'Save source', exact: true }).click();
  await unificationDetails.locator('.historical-linked-source').filter({ hasText: 'Synthetic Regional Archive — Example Revised Press' }).waitFor({ state: 'visible' });
  const revisedSource = unificationDetails.locator('.historical-linked-source').filter({ hasText: 'Synthetic Regional Archive' });
  assert.equal(await historicalEditor.locator('[name="description"]').inputValue(), 'An unsaved event description.', 'saving source details keeps the event draft');
  await revisedSource.locator('summary', { hasText: 'Edit citation' }).click();
  await revisedSource.getByLabel('Citation notes').fill('Updated synthetic citation.');
  await revisedSource.getByRole('button', { name: 'Save citation', exact: true }).click();
  assert.equal(await historicalEditor.locator('[name="description"]').inputValue(), 'An unsaved event description.', 'saving a citation keeps the event draft');
  assert.match(await historicalEditor.innerText(), /draft-note\.pdf \(new\)/);
  const historicalSave = page.waitForResponse((response) => response.url().endsWith('/api/selections')
    && response.request().postData().includes('Updated synthetic citation.')
    && response.request().postData().includes('An unsaved event description.'));
  await historicalEditor.getByRole('button', { name: 'Save event', exact: true }).click();
  await historicalEditor.waitFor({ state: 'hidden' });
  assert.equal((await savedHistorical()).description, 'An unsaved event description.');
  assert.equal((await savedHistorical()).citations.find((citation) => citation.sourceId === 'synthetic-regional-archive').notes, 'Updated synthetic citation.');
  assert.ok((await savedHistorical()).media.includes('draft-note.pdf'));
  await historicalSave;
  assert.equal(savedSelections['kinship-atlas:historical-events:v1'].sources['synthetic-regional-archive'].publisher, 'Example Revised Press');
  await page.evaluate(() => localStorage.removeItem('kinship-atlas:historical-events:v1'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#settingsButton').click();
  await page.locator('#administrationMenuButton').click();
  await page.locator('[data-administration-section="historical-events"]').click();
  await administration.locator('[data-historical-event-id="german-unification"]').getByRole('button', { name: /^Edit event/ }).click();
  await unificationDetails.locator('.historical-linked-source').filter({ hasText: 'Synthetic Regional Archive — Example Revised Press' }).waitFor({ state: 'visible' });
  assert.equal(await historicalEditor.locator('[name="description"]').inputValue(), 'An unsaved event description.', 'event and edited source survive a helper-backed reload');
  await historicalEditor.getByRole('button', { name: 'Save event', exact: true }).click();
  await historicalEditor.waitFor({ state: 'hidden' });
  await administration.locator('[data-historical-event-id="german-unification"]').getByRole('button', { name: /^Edit event/ }).click();
  await historicalEditor.locator('[name="description"]').fill('A second unsaved description.');
  await revisedSource.locator('summary', { hasText: 'Edit citation' }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await revisedSource.getByRole('button', { name: 'Delete citation', exact: true }).click();
  assert.equal(await historicalEditor.locator('[name="description"]').inputValue(), 'A second unsaved description.', 'deleting a citation keeps the event draft');
  await historicalEditor.getByRole('button', { name: 'Save event', exact: true }).click();
  await historicalEditor.waitFor({ state: 'hidden' });
  assert.equal((await savedHistorical()).description, 'A second unsaved description.');
  const unlinked = administration.locator('.historical-unlinked-sources > li').filter({ hasText: 'Synthetic Regional Archive' });
  await unlinked.waitFor({ state: 'visible' });
  await unlinked.locator('summary', { hasText: 'Edit source details' }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await unlinked.getByRole('button', { name: 'Delete source Synthetic Regional Archive', exact: true }).click();
  await unlinked.waitFor({ state: 'detached' });
  assert.equal((await page.evaluate(() => JSON.parse(localStorage.getItem('kinship-atlas:historical-events:v1')))).sources['synthetic-regional-archive'], undefined);
  assert.equal((await savedHistorical()).citations.length, citationCount, 'deleting the new citation keeps the original citations');
  assert.deepEqual(uploads, ['family-ledger.pdf', 'family-card.png', 'historical-record.pdf', 'draft-note.pdf']);
  await page.locator('#viewSwitch').selectOption('timeline');
  const unificationCard = page.locator('#detailsContent .historical-life-event').filter({ hasText: /German [Uu]nification/ }).first();
  const cardImage = await unificationCard.locator('.event-media-thumb img').evaluate((image) => ({
    alt: image.alt, width: image.parentElement.getBoundingClientRect().width, height: image.parentElement.getBoundingClientRect().height }));
  assert.deepEqual(cardImage, { alt: 'Primary card image: example.png', width: 46, height: 46 }, 'historical Life Events card shows its primary image');
  await unificationCard.click();
  assert.deepEqual(await page.locator('#historicalEventDetailsBody dd').first().evaluate((node) => {
    const style = getComputedStyle(node); return [style.fontFamily, style.fontSize, style.fontWeight, style.lineHeight];
  }), familyFont, 'Family and Historical Event details use the same field typography');
  await page.locator('#historicalEventDetailsDialog').getByRole('button', { name: 'Add to Favourites' }).click();
  assert.match(await page.locator('#historicalEventDetailsBody .event-media').innerText(), /3 linked media/);
  const historicalThumbnail = await page.locator('#historicalEventDetailsBody .event-media-thumb').boundingBox();
  assert.equal(historicalThumbnail.width, 184); assert.equal(historicalThumbnail.height, 184, 'Historical Event popup retains enlarged thumbnails');
  await page.keyboard.press('Escape');
  await page.locator('#viewSwitch').selectOption('favourites');
  const favourites = page.locator('#favouritesView');
  assert.equal(await favourites.locator('.favourites-tabs svg').count(), 4);
  for (const theme of ['heritage', 'dark', 'parchment', 'forest', 'royal', 'pink']) {
    const styles = await page.evaluate((choice) => {
      document.documentElement.dataset.theme = choice;
      const style = (node) => {
        const computed = getComputedStyle(node);
        return [computed.fontFamily, computed.fontSize, computed.fontWeight, computed.padding, computed.borderRadius,
          computed.backgroundColor, computed.color, computed.borderTopColor];
      };
      return [
        style(document.querySelector('#administrationNav .administration-nav-item.is-current')),
        style(document.querySelector('.favourites-tabs .administration-nav-item.is-current')),
        style(document.querySelector('#administrationNav .administration-nav-item:not(.is-current)')),
        style(document.querySelector('.favourites-tabs .administration-nav-item:not(.is-current)'))
      ];
    }, theme);
    assert.deepEqual(styles[0], styles[1], `${theme} selected tabs match Administration`);
    assert.deepEqual(styles[2], styles[3], `${theme} unselected tabs match Administration`);
  }
  await page.setViewportSize({ width: 360, height: 700 });
  assert.ok(await favourites.locator('.favourites-tabs').evaluate((nav) => nav.scrollWidth <= nav.clientWidth),
    'category tabs wrap without horizontal overflow');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await favourites.getByRole('button', { name: 'Notable Life Events' }).click();
  assert.equal(await favourites.getByRole('button', { name: 'Notable Life Events' }).getAttribute('aria-pressed'), 'true');
  assert.equal(await favourites.getByRole('button', { name: 'Favourite People' }).getAttribute('aria-pressed'), 'false');
  assert.match(await favourites.locator('#favouritesContent').innerText(), /Alex Example/);
  await favourites.getByRole('button', { name: 'Open Event' }).click();
  assert.equal(await page.locator('#lifeEventDialog').isVisible(), true);
  await page.keyboard.press('Escape');
  await page.locator('#viewSwitch').selectOption('favourites');
  await favourites.getByRole('button', { name: 'Saved Historic Events' }).click();
  assert.match(await favourites.locator('#favouritesContent').innerText(), /German [Uu]nification/);
  await favourites.getByRole('button', { name: 'Open Event' }).click();
  await page.locator('#historicalEventDetailsDialog').getByRole('button', { name: 'Remove Favourite' }).click();
  await page.keyboard.press('Escape');
  assert.match(await favourites.locator('#favouritesContent').innerText(), /No favourites yet/);
  await favourites.getByRole('button', { name: 'Saved Family Events' }).click();
  assert.match(await favourites.locator('#favouritesContent').innerText(), /Edited Example Family Business/);
  await favourites.getByRole('button', { name: 'Open Event' }).click();
  await familyDetails.getByRole('button', { name: 'Remove Favourite' }).click();
  await familyDetails.getByRole('button', { name: 'Close', exact: true }).click();
  assert.match(await favourites.locator('#favouritesContent').innerText(), /No favourites yet/);
  await favourites.getByRole('button', { name: 'Favourite People' }).click();
  await page.locator('#viewSwitch').selectOption('reports');
  assert.match(await page.locator('#reportsContent .family-event-panel').innerText(), /Edited Example Family Business/);
  for (const type of ['Timeline', 'Research', 'Family Narrative', 'Ancestor Profiles']) {
    await page.locator('#reportsContent [name="reportType"]').selectOption(type);
    assert.equal(await page.locator('#reportsContent [data-family-event-row]').count(), 1);
  }
  await page.locator('#settingsButton').click();
  await page.locator('#treeMaintenanceMenuButton').click();
  await page.locator('#treeMaintenanceView').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'Analyse Family Events', exact: true }).click();
  const analysis = page.getByRole('dialog').filter({ hasText: 'Family Event Analysis' });
  assert.match(await analysis.innerText(), /Total Family Events: 1/);
  assert.match(await analysis.innerText(), /People Linked \/ Associated: 7/);
  await page.keyboard.press('Escape');
  await page.locator('#viewSwitch').selectOption('timeline');
  await page.locator('#peopleSearch').fill('Grey Example');
  await page.locator('.person-list-button[data-person-id="GG"]').click();
  assert.match(await page.locator('#detailsContent').innerText(), /Edited Example Family Business/);
  assert.match(await page.locator('#detailsContent .event-list .family-event-card img').getAttribute('src'), /family-card\.png/, 'participants share the saved card image');
  await page.locator('button[data-biography-builder]').click();
  await bio.waitFor({ state: 'visible' });
  await bio.locator('#biographyStyle').selectOption('detailed');
  const reference = bio.locator('.biography-section-occupation .family-event-reference');
  assert.equal(await reference.count(), 1, 'Business integrated into Occupation, not a new chapter');
  assert.match(await reference.innerText(), /before the recorded birth/);
  assert.match(await reference.innerText(), /does not establish personal participation or inherited influence/);
  assert.match(await reference.innerText(), /Synthetic birth source/);
  assert.equal(await reference.locator('.event-media').count(), 1);
  const biographyThumbnail = await reference.locator('.event-media-thumb').first().boundingBox();
  assert.equal(biographyThumbnail.width, 46); assert.equal(biographyThumbnail.height, 46, 'enlargement is limited to event detail popups');
  await page.keyboard.press('Escape');
  for (const theme of ['heritage', 'dark', 'parchment', 'forest', 'royal', 'pink']) {
    await page.evaluate((choice) => document.documentElement.dataset.theme = choice, theme);
    const colors = await page.evaluate(() => {
      const get = (selector) => getComputedStyle(document.querySelector(selector)).backgroundColor;
      return [get('#detailsContent .event-list .family-event-card'), get('#timelineList .family-event-card'), get('#detailsContent .event-item:not(.family-event-card):not(.historical-life-event)')];
    });
    assert.equal(colors[0], colors[1], `${theme} Family Event colour consistent`);
    assert.notEqual(colors[0], colors[2], `${theme} Family Event distinct from personal events`);
  }
  await page.locator('#settingsButton').click();
  await page.locator('#administrationMenuButton').click();
  await page.locator('[data-administration-section="family-events"]').click();
  const paged = { app: backup.app, version: 1, tree: { categories: backup.tree.categories, events: [], links: {} } };
  for (let i = 0; i < 204; i++) {
    const event = { ...backup.tree.events[0], id: `fe-page-${i}`, title: `Pagination Event ${i}` };
    paged.tree.events.push(event); paged.tree.links[event.id] = backup.tree.links[familyId];
  }
  const unavailableEvent = { ...backup.tree.events[0], id: 'fe-unavailable', title: 'Paged unavailable participants' };
  paged.tree.events.push(unavailableEvent);
  paged.tree.links[unavailableEvent.id] = [backup.tree.links[familyId].find((tuple) => tuple[0] === 'P'),
    ...Array.from({ length: 204 }, (_, i) => [`UNKNOWN${i}`, 9, 1])];
  await administration.locator('input[type="file"]').setInputFiles({ name: 'pagination.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(paged)) });
  await importDialog.waitFor({ state: 'visible' });
  assert.match(await importDialog.innerText(), /204 person references are unavailable/);
  await importDialog.locator('input[type="checkbox"]').check();
  await importDialog.getByRole('button', { name: 'Import reviewed backup' }).click();
  await administration.locator('[name="eventSearch"]').fill('Pagination Event');
  assert.equal(await administration.locator('[data-family-event-row]').count(), 100);
  await administration.getByRole('button', { name: 'Next page', exact: true }).click();
  assert.equal(await administration.locator('[data-family-event-row]').count(), 100);
  await administration.getByRole('button', { name: 'Next page', exact: true }).click();
  assert.equal(await administration.locator('[data-family-event-row]').count(), 4);
  await administration.locator('[name="eventSearch"]').fill('Paged unavailable');
  await administration.getByRole('button', { name: 'Participants / Linked People' }).click();
  assert.equal(await participants.locator('.family-event-participant').count(), 100);
  assert.match(await participants.innerText(), /Unavailable person/);
  assert.ok(!/UNKNOWN\d/.test(await participants.innerText()), 'technical person IDs are never displayed');
  await participants.getByRole('button', { name: 'Next page', exact: true }).click();
  assert.equal(await participants.locator('.family-event-participant').count(), 100);
  await participants.getByRole('button', { name: 'Next page', exact: true }).click();
  assert.equal(await participants.locator('.family-event-participant').count(), 5);
  await page.keyboard.press('Escape');
  await page.locator('#viewSwitch').selectOption('timeline');
  assert.equal(await page.locator('#detailsContent .event-list .family-event-card').count(), 100, 'Life Events DOM is bounded');
  await page.locator('#detailsContent .event-list').locator('..').getByRole('button', { name: 'View all 205 Family Events' }).click();
  const fullReport = page.getByRole('dialog').filter({ hasText: 'Private Family Event report' });
  assert.equal(await fullReport.locator('[data-family-event-row]').count(), 100);
  await fullReport.getByRole('button', { name: 'Next page', exact: true }).click();
  assert.equal(await fullReport.locator('[data-family-event-row]').count(), 100);
  await fullReport.getByRole('button', { name: 'Next page', exact: true }).click();
  assert.equal(await fullReport.locator('[data-family-event-row]').count(), 5);
  if (gedcomWrites) {
    const text = savedGedcom;
    assert.match(text, /Synthetic family ledger/);
    assert.equal((text.match(/1 RESI/g) || []).length, 130, 'source creation does not alter personal events');
    assert.equal((text.match(/0 @S\d+@ SOUR/g) || []).length, 2);
  }
  assert.equal(await page.evaluate(() => localStorage.getItem('kinship-atlas:historical-links:v1')), beforeLinks);
  assert.deepEqual(errors, []);
  t.diagnostic('Verified timeline regressions plus name/source-title pickers, new sources/attachments, shared Family Event confirmation, roles, editing, import/export, reports, maintenance and themes without personal event/historical-link changes or console errors.');
});
