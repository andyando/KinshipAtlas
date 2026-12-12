'use strict';
// Biography Builder browser QA: the button appears on the person record, opens
// the preview, generates prose from the real tree, counts sources, includes
// significant journal entries and active hypotheses only, prints cleanly, and
// never throws a console error.

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const appDir = process.env.KINSHIP_QA_APP_DIR || path.resolve(__dirname, '..', '..');

// A small but complete tree: John has parents, a wife, children, an occupation,
// a birth, a death and two sources. Sarah is the wife. The journal has one
// significant entry and one ordinary entry; there is one open and one rejected
// hypothesis.
const gedcom = [
  '0 HEAD', '1 FILE biography.ged', '1 GEDC', '2 VERS 5.5.1',
  '0 @I1@ INDI', '1 NAME John /Smith/', '1 SEX M',
  '1 BIRT', '2 DATE 1842', '2 PLAC Melbourne, Victoria, Australia', '2 SOUR @S1@',
  '1 OCCU Carpenter', '2 DATE 1885', '2 PLAC Ballarat, Victoria, Australia',
  '1 DEAT', '2 DATE 1912', '2 PLAC Ballarat, Victoria, Australia',
  '1 SOUR @S2@', '1 FAMC @F1@', '1 FAMS @F2@',
  '0 @I2@ INDI', '1 NAME William /Smith/', '1 SEX M', '1 FAMS @F1@',
  '0 @I3@ INDI', '1 NAME Mary /Brown/', '1 SEX F', '1 FAMS @F1@',
  '0 @I4@ INDI', '1 NAME Sarah /Jones/', '1 SEX F', '1 FAMS @F2@',
  '0 @I5@ INDI', '1 NAME Ann /Smith/', '1 SEX F', '1 FAMC @F2@',
  '0 @I6@ INDI', '1 NAME Thomas /Smith/', '1 SEX M', '1 FAMC @F2@',
  '0 @I7@ INDI', '1 NAME Taylor /Example/', '1 BIRT', '2 DATE 1880', '1 DEAT', '2 DATE 1950',
  '0 @I8@ INDI', '1 NAME Morgan /Example/', '1 BIRT', '2 DATE 1870', '2 PLAC Berlin, Germany',
  '1 IMMI', '2 DATE 1938', '2 PLAC Paris, France', '1 EMIG', '2 DATE 1941', '2 PLAC Paris, France',
  '1 IMMI', '2 DATE 1942', '2 PLAC Sydney, Australia', '1 DEAT', '2 DATE 1950', '2 PLAC Sydney, Australia',
  '0 @I9@ INDI', '1 NAME Casey /Example/', '1 BIRT', '2 DATE 1865', '2 PLAC Example town, E.Prussia (Kalingrad)',
  '1 DEAT', '2 DATE 1945', '2 PLAC Example town, Otherland',
  '0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @I3@', '1 CHIL @I1@',
  '0 @F2@ FAM', '1 HUSB @I1@', '1 WIFE @I4@', '1 CHIL @I5@', '1 CHIL @I6@',
  '1 MARR', '2 DATE 1865',
  '0 @S1@ SOUR', '1 TITL Birth certificate',
  '0 @S2@ SOUR', '1 TITL Family bible',
  '0 TRLR'
].join('\n');

test('Biography Builder opens, generates, counts sources, and separates facts from theories', { timeout: 90000 }, async (t) => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  t.after(() => { if (errors.length) console.error('Browser errors:', errors.join(' | ')); });
  let gedcomWrites = 0;
  page.on('request', (request) => { if (new URL(request.url()).pathname === '/api/gedcom-save') gedcomWrites += 1; });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(() => {
    localStorage.setItem('kinship-atlas:primary-person:v1:biography.ged', JSON.stringify({ id: 'I1' }));
    if (!localStorage.getItem('kinship-atlas:historical-links:v1')) localStorage.setItem('kinship-atlas:historical-links:v1', JSON.stringify({
      version: 1, updatedAt: 1, trees: { 'biography.ged': { I1: [{
        id: 'link-1', personId: 'I1', eventId: 'german-unification', status: 'approved',
        commentary: 'This event may have influenced migration.', researchNotes: 'Review immigration records.',
        journalIds: ['j2'], hypothesisIds: ['h1'], periods: ['occupation'], hypothesisRelations: { h1: 'contradicting' }
      }] } }
    }));
    localStorage.setItem('kinship-atlas:research-journal:v1', JSON.stringify({
      trees: {
        'biography.ged': {
          I1: {
            journal: [
              { id: 'j1', personId: 'I1', type: 'note', date: '2026-01-02', title: 'Routine census check', notes: 'Checked the census.', tags: [] },
              { id: 'j2', personId: 'I1', type: 'discovery', date: '2026-02-03', title: 'Possible migration', notes: 'Research suggests possible migration through Liverpool.', tags: ['significant'] }
            ],
            hypotheses: [
              { id: 'h1', personId: 'I1', title: 'Possible son of Johann Magnus', description: 'Birthplace remains unconfirmed.', confidence: 40, status: 'open' },
              { id: 'h2', personId: 'I1', title: 'Rejected theory', confidence: 10, status: 'rejected' }
            ]
          }
        }
      }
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
    if (name.startsWith('api/') || name.endsWith('.ged') || name === 'kinship-defaults.json') return route.fulfill({ status: 404, body: '' });
    if (name === 'primary-data.js') return route.fulfill({
      contentType: 'text/javascript',
      body: `window.KINSHIP_PRIMARY = ${JSON.stringify({ gedcomName: 'biography.ged', gedcomText: gedcom, media: [] })};`
    });
    const file = path.resolve(appDir, name || 'index.html');
    if (!file.startsWith(`${appDir}${path.sep}`)) return route.abort();
    try {
      return route.fulfill({ body: await fs.readFile(file), contentType: { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }[path.extname(file)] || 'application/octet-stream' });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return route.fulfill({ status: 404, body: '' });
    }
  });
  const http = require('node:http');

  // The browser routes to a synthetic host, so serve the app files from a tiny
  // local server instead of relying on a particular port being free.
  const server = http.createServer(async (request, response) => {
    const name = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname).slice(1);
    const file = path.resolve(appDir, name || 'index.html');
    if (!file.startsWith(`${appDir}${path.sep}`)) { response.writeHead(403); response.end(); return; }
    try {
      const body = await fs.readFile(file);
      response.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }[path.extname(file)] || 'application/octet-stream' });
      response.end(body);
    } catch {
      response.writeHead(404); response.end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const port = server.address().port;

  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' });

  // The tree opens on Welcome; select Tree View. The person list groups by
  // surname and starts collapsed, so search for the person to reveal the row.
  await page.locator('#viewSwitch').selectOption('tree');
  await page.locator('#peopleSearch').fill('John Smith');
  await page.locator('.person-list-button[data-person-id="I1"]').click();
  await page.locator('#detailsContent .detail-hero').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#detailsContent .detail-hero h2').textContent(), 'John Smith');

  // The button is present on the person record, near Print.
  const biographyButton = page.locator('button[data-biography-builder]');
  await biographyButton.waitFor({ state: 'visible', timeout: 15000 });
  assert.equal(await biographyButton.count(), 1, 'one Biography Builder button on the record');
  assert.match(await biographyButton.textContent(), /Biography Builder/);
  await biographyButton.click();

  const dialog = page.locator('#biographyDialog');
  await dialog.waitFor({ state: 'visible' });
  const article = dialog.locator('.biography-article');
  await article.waitFor({ state: 'visible' });
  assert.equal(await dialog.locator('#biographySettingsPanel').isHidden(), true, 'Options starts collapsed');
  // Header facts come straight from the tree.
  const text = await article.innerText();
  assert.match(text, /John Smith/);
  assert.match(text, /BORN/);
  assert.match(text, /1842/);
  assert.match(text, /Melbourne, Victoria, Australia/);
  assert.match(text, /1912/);
  assert.match(text, /1842–1912/, 'lifespan is shown');

  // Narrative: parents, marriage, children, occupation.
  assert.match(text, /child of William Smith and Mary Brown/);
  assert.match(text, /married Sarah Jones in 1865/);
  assert.match(text, /two children/);
  assert.match(text, /worked as a carpenter/i);

  // Relationship summaries: parents and a child count.
  const familySection = article.locator('.biography-section-family');
  const familyText = await familySection.innerText();
  assert.match(familyText, /Parents/i);
  assert.match(familyText, /Spouses/i);
  assert.match(familyText, /2 known children/);
  assert.doesNotMatch(familyText, /Siblings/i, 'no siblings are recorded, so the group is absent');

  // Timeline: birth, marriage, occupation, death, oldest first.
  const timelineYears = await article.locator('.biography-timeline-year').allInnerTexts();
  assert.deepEqual(timelineYears, ['1842', '1865', '1871', '1885', '1912']);

  // Sources: a count of two distinct sources.
  assert.match(text, /Sources consulted: 2/);

  // Journal: only the significant entry.
  assert.match(text, /possible migration through Liverpool/i);
  assert.doesNotMatch(text, /Routine census check/);

  // Hypotheses: only the open one, clearly labelled as theory.
  assert.match(text, /Possible son of Johann Magnus/);
  assert.doesNotMatch(text, /Rejected theory/);
  assert.match(text, /not established facts/);

  // Style change rebuilds in place: brief is shorter.
  const sectionCount = async () => article.locator('.biography-section').count();
  const standardCount = await sectionCount();
  await dialog.locator('#biographyStyle').selectOption('brief');
  await page.waitForTimeout(200);
  const briefCount = await sectionCount();
  assert.ok(briefCount < standardCount, `brief (${briefCount}) is shorter than standard (${standardCount})`);
  assert.match(await article.innerText(), /John Smith/, 'the header survives a style change');
  await dialog.locator('#biographyStyle').selectOption('standard');

  // Options: turning off sources removes the count.
  await dialog.locator('#biographySettingsToggle').click();
  await dialog.locator('#biographySetting-includeSources').uncheck();
  await page.waitForTimeout(150);
  assert.doesNotMatch(await article.innerText(), /Sources consulted/);
  await dialog.locator('#biographySetting-includeSources').check();

  // Print: the print classes are applied and removed around window.print().
  await page.evaluate(() => {
    window.__printed = 0;
    window.print = () => { window.__printed += 1; window.dispatchEvent(new Event('afterprint')); };
  });
  await dialog.locator('#biographyPrint').click();
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.__printed), 1, 'window.print was called once');
  assert.equal(await page.evaluate(() => document.body.classList.contains('print-biography')), false, 'print class cleaned up');

  // The dialog never wrote to the GEDCOM.
  assert.equal(await page.evaluate(() => document.querySelector('#biographyDialog').open), true, 'dialog stays open');

  await dialog.locator('[data-close-dialog="biographyDialog"]').click();
  assert.equal(await page.getByRole('tab', { name: 'Historical Context' }).count(), 0);
  const lifeEvents = page.locator('.detail-section').filter({ has: page.locator('.detail-section-label', { hasText: 'Life events' }) });
  assert.match(await lifeEvents.innerText(), /Federation of Australia/);
  assert.doesNotMatch(await lifeEvents.innerText(), /Historical context[:;]/i);
  assert.doesNotMatch(await lifeEvents.innerText(), /matches .*country label|significant worldwide|arrival\/departure period/);
  const federation = lifeEvents.getByRole('button', { name: /Federation of Australia/ });
  assert.doesNotMatch(await federation.innerText(), /Sources:|This is not a personal fact\./);
  assert.equal(await page.evaluate(() => {
    const historical = document.querySelector('.historical-events-toggle span:not(.siblings-toggle-state)');
    const siblings = document.querySelector('.relationship-options .siblings-toggle span:not(.siblings-toggle-state)');
    return getComputedStyle(historical).fontSize === getComputedStyle(siblings).fontSize;
  }), true, 'historical and sibling switch labels have the same size');
  await federation.click();
  const eventDialog = page.locator('#historicalEventDetailsDialog');
  assert.equal(await eventDialog.isVisible(), true);
  assert.equal(await eventDialog.locator('h2').innerText(), 'Federation of Australia');
  for (const value of ['federation-australia', '1901-01-01', 'Australia', 'Government', 'Australian colonies united', 'National Museum of Australia', 'checked fields']) {
    assert.ok((await eventDialog.innerText()).includes(value), `event details include ${value}`);
  }
  await eventDialog.getByRole('button', { name: 'Close', exact: true }).click();
  assert.equal(await eventDialog.isVisible(), false);
  assert.equal(await federation.evaluate((button) => document.activeElement === button), true, 'focus returns to the historical event');
  await page.setViewportSize({ width: 1440, height: 420 });
  await federation.press('Enter');
  const scroll = await eventDialog.evaluate((dialog) => ({ top: dialog.scrollTop, overflow: dialog.scrollHeight > dialog.clientHeight }));
  assert.deepEqual(scroll, { top: 0, overflow: true }, 'a scrollable historical popup opens at the top');
  const closeX = eventDialog.getByRole('button', { name: 'Close historical event details', exact: true });
  assert.equal(await closeX.evaluate((button) => document.activeElement === button), true, 'the top close button receives focus');
  const placement = await closeX.evaluate((button) => {
    const box = button.getBoundingClientRect(), panel = button.closest('.dialog-panel').getBoundingClientRect();
    return box.top - panel.top < 60 && panel.right - box.right < 60;
  });
  assert.equal(placement, true, 'the close button is in the top right');
  await closeX.click();
  assert.equal(await eventDialog.isVisible(), false);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await federation.press('Enter');
  assert.equal(await eventDialog.isVisible(), true);
  await page.keyboard.press('Escape');
  assert.equal(await eventDialog.isVisible(), false);
  const themes = await page.evaluate(() => {
    const root = document.documentElement;
    const original = root.dataset.theme;
    const luminance = (color) => {
      const channels = color.match(/\d+/g).slice(0, 3).map((value) => {
        const channel = Number(value) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
    };
    const results = ['heritage', 'dark', 'parchment', 'forest', 'royal', 'pink'].map((theme) => {
      root.dataset.theme = theme;
      const event = document.querySelector('.historical-life-event');
      const personal = document.querySelector('.event-item:not(.historical-life-event)');
      const background = getComputedStyle(event).backgroundColor;
      const contrast = (element, surface = background) => {
        const a = luminance(surface);
        const b = luminance(getComputedStyle(element).color);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      };
      const personalBackground = getComputedStyle(personal).backgroundColor;
      const banner = getComputedStyle(document.querySelector('.topbar'), '::before');
      return { theme, background, label: contrast(event.querySelector('.event-label')), detail: contrast(event.querySelector('.event-detail')),
        personalBackground, personalLabel: contrast(personal.querySelector('.event-label'), personalBackground),
        personalDetail: contrast(personal.querySelector('.event-detail'), personalBackground),
        bannerImage: banner.backgroundImage, bannerOpacity: banner.opacity };
    });
    root.dataset.theme = original;
    return results;
  });
  assert.equal(new Set(themes.map((theme) => theme.background)).size, 6);
  for (const theme of themes) {
    assert.ok(theme.label >= 4.5 && theme.detail >= 4.5, `${theme.theme} historical event text has readable contrast`);
    assert.notEqual(theme.background, theme.personalBackground, `${theme.theme} distinguishes personal and historical events`);
    assert.ok(theme.personalLabel >= 4.5 && theme.personalDetail >= 4.5, `${theme.theme} personal event text has readable contrast`);
  }
  const royal = themes.find((theme) => theme.theme === 'royal');
  assert.match(royal.bannerImage, /royal-books\.png/);
  assert.equal(royal.bannerOpacity, '0.15');
  assert.equal(await page.evaluate(async () => {
    const image = new Image();
    image.src = 'themes/royal-books.png';
    await image.decode();
    return image.naturalWidth > 0;
  }), true, 'Royal Archive books background loads');
  assert.doesNotMatch(await lifeEvents.innerText(), /\(unapproved suggestion\)/);
  assert.doesNotMatch(await lifeEvents.innerText(), /German Unification/);
  await lifeEvents.getByRole('switch', { name: 'Historical Events' }).uncheck();
  assert.equal(await lifeEvents.locator('.historical-life-event').count(), 0);
  assert.equal(await lifeEvents.getByRole('switch', { name: 'Historical Events' }).isChecked(), false);
  await lifeEvents.getByRole('switch', { name: 'Historical Events' }).check();
  assert.match(await lifeEvents.innerText(), /Federation of Australia/);
  assert.match(await page.locator('.journal-entry').filter({ hasText: 'Possible migration' }).innerText(), /German Unification \[approved\]/);
  assert.match(await page.locator('.hypothesis-row').filter({ hasText: 'Possible son of Johann Magnus' }).innerText(), /German Unification \[approved\]/);
  assert.match(await page.locator('.hypothesis-row').filter({ hasText: 'Possible son of Johann Magnus' }).innerText(), /Contradicting context.*may have influenced migration/);
  await biographyButton.click();
  await dialog.locator('#biographyStyle').selectOption('detailed');
  assert.match(await article.innerText(), /unapproved suggestions/i);
  assert.match(await article.innerText(), /Federation of Australia/);
  assert.doesNotMatch(await article.innerText(), /\(unapproved suggestion\)/);
  assert.doesNotMatch(await article.innerText(), /German Unification/);
  await dialog.locator('[data-close-dialog="biographyDialog"]').click();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#viewSwitch').selectOption('tree');
  await page.locator('#peopleSearch').fill('John Smith');
  await page.locator('.person-list-button[data-person-id="I1"]').click();
  assert.match(await page.locator('.journal-entry').filter({ hasText: 'Possible migration' }).innerText(), /German Unification \[approved\]/);
  assert.equal(gedcomWrites, 0, 'historical links do not write personal GEDCOM facts');

  await page.locator('#settingsButton').click();
  await page.locator('#administrationMenuButton').click();
  await page.locator('[data-administration-section="historical-events"]').click();
  const administration = page.locator('#administrationContent');
  async function checkFormLayout(form, name) {
    for (const width of [1440, 800, 520]) {
      await page.setViewportSize({ width, height: 1000 });
      const layout = await form.evaluate((element) => {
        const fields = [...element.querySelectorAll(':scope > label.administration-field')];
        const boxes = fields.map((field) => {
          const label = field.getBoundingClientRect();
          const input = field.querySelector('input, select, textarea').getBoundingClientRect();
          return { label: { left: label.left, right: label.right, top: label.top, bottom: label.bottom },
            input: { left: input.left, right: input.right, top: input.top, bottom: input.bottom } };
        });
        return boxes.length > 0 && boxes.every((box, index) => box.input.left >= box.label.left - 1 && box.input.right <= box.label.right + 1
          && box.input.top >= box.label.top && box.input.bottom <= box.label.bottom + 1
          && boxes.slice(index + 1).every((other) => box.label.right <= other.label.left || other.label.right <= box.label.left
            || box.label.bottom <= other.label.top || other.label.bottom <= box.label.top));
      });
      assert.equal(layout, true, `${name} fields fit and do not overlap at ${width}px`);
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  assert.match(await administration.innerText(), /Historical Events/);
  assert.equal(await administration.locator('summary').filter({ hasText: 'Manage historical sources' }).count(), 0);
  const displayedCount = Number((await administration.getByText(/^\d+ historical events$/).innerText()).split(' ')[0]);
  assert.ok(displayedCount > 1);
  assert.equal(await administration.locator('.historical-event-row[data-historical-event-id]').count(), displayedCount);
  assert.ok(await administration.locator('.historical-events-table').getByText("Seven Years' War", { exact: true }).count());
  assert.equal(await administration.locator('.historical-source-row').count(), 0, 'the separate source table is replaced by linked sources');
  await administration.getByRole('button', { name: 'View event Federation of Australia', exact: true }).click();
  const federationDetails = administration.locator('.historical-event-row[data-historical-event-id="federation-australia"] + .historical-event-details');
  const federationSource = federationDetails.locator('.historical-linked-source').filter({ hasText: 'Federation — National Museum of Australia' });
  assert.equal(await federationSource.count(), 1, 'cited sources appear with the event citation');
  await federationSource.locator('summary', { hasText: 'Edit source details' }).click();
  assert.equal(await federationSource.locator('.historical-source-editor').getByLabel('Source title', { exact: true }).inputValue(), 'Federation');
  assert.equal(await federationSource.getByRole('button', { name: /Delete source/ }).count(), 0, 'cited sources cannot be deleted');
  await federationSource.locator('summary', { hasText: 'Edit source details' }).click();
  let eventForm = administration.locator('form').filter({ hasText: 'Add a historical event' });
  await eventForm.getByLabel('Event ID (lowercase letters, numbers and hyphens)').fill('test-historical-event');
  await eventForm.getByLabel('Title', { exact: true }).fill('Fictional event');
  await eventForm.getByLabel('Start date (YYYY, YYYY-MM or YYYY-MM-DD)').fill('1900');
  await eventForm.getByLabel('Country').fill('Example country');
  await eventForm.getByLabel('Historical significance').fill('Fictional research context.');
  await eventForm.getByLabel('Significant worldwide').check();
  await eventForm.getByRole('button', { name: 'Add event', exact: true }).click();
  let eventRow = administration.locator('.historical-event-row[data-historical-event-id="test-historical-event"]');
  await eventRow.getByRole('button', { name: 'Edit event Fictional event' }).click();
  let eventDetails = eventRow.locator('+ .historical-event-details');
  eventForm = eventDetails.locator('form').filter({ hasText: 'Edit event: Fictional event' });
  await checkFormLayout(eventForm, 'event');
  assert.equal(await eventForm.getByLabel('Significant worldwide').isChecked(), true);
  await eventForm.getByLabel('Title', { exact: true }).fill('Fictional event updated');
  await eventForm.getByLabel('Start date (YYYY, YYYY-MM or YYYY-MM-DD)').fill('1901');
  await eventForm.getByLabel('End date (YYYY, YYYY-MM or YYYY-MM-DD)').fill('1902');
  await eventForm.getByLabel('City', { exact: true }).fill('Example city');
  await eventForm.getByLabel('Region', { exact: true }).fill('Example region');
  await eventForm.getByLabel('State / province').fill('Example state');
  await eventForm.getByLabel('Country', { exact: true }).fill('Example country');
  await eventForm.getByLabel('Category', { exact: true }).fill('Example category');
  await eventForm.getByLabel('Description').fill('An example only.');
  await eventForm.getByRole('button', { name: 'Save event' }).click();
  eventRow = administration.locator('.historical-event-row[data-historical-event-id="test-historical-event"]');
  eventDetails = eventRow.locator('+ .historical-event-details');
  assert.match(await eventRow.innerText(), /Fictional event updated/);
  assert.match(await eventRow.innerText(), /1901 to 1902/);
  assert.match(await eventRow.innerText(), /Example city, Example region, Example state, Example country/);
  assert.match(await eventRow.innerText(), /Example category/);
  assert.match(await eventDetails.innerText(), /An example only/);
  assert.match(await eventDetails.innerText(), /Linked sources and citations/);
  await eventRow.getByRole('button', { name: 'View event Fictional event updated' }).click();
  assert.equal(await eventDetails.isVisible(), false);
  await eventRow.getByRole('button', { name: 'View event Fictional event updated' }).click();
  assert.equal(await eventDetails.isVisible(), true);
  await eventDetails.locator('summary').filter({ hasText: 'Link a source' }).click();
  const citationForm = eventDetails.locator('form');
  await citationForm.getByLabel('Source', { exact: true }).selectOption('nma-federation');
  await citationForm.getByLabel('Checked event fields (comma-separated; leave empty for further reading)').fill('title, startDate');
  await citationForm.getByLabel('Citation notes').fill('Example source note.');
  await checkFormLayout(citationForm, 'citation');
  await citationForm.getByRole('button', { name: 'Link source' }).click();
  eventRow = administration.locator('.historical-event-row[data-historical-event-id="test-historical-event"]');
  eventDetails = eventRow.locator('+ .historical-event-details');
  assert.equal(await eventDetails.isVisible(), true);
  assert.match(await eventDetails.innerText(), /Federation.*checked fields: title, startDate/);
  await eventRow.getByRole('button', { name: 'Edit event Fictional event updated' }).click();
  eventForm = eventRow.locator('+ .historical-event-details .historical-event-editor');
  await eventForm.getByLabel('Title', { exact: true }).fill('Fictional event revised');
  await eventForm.getByLabel('Start date (YYYY, YYYY-MM or YYYY-MM-DD)').fill('1903');
  await eventForm.getByLabel('End date (YYYY, YYYY-MM or YYYY-MM-DD)').fill('1904');
  await eventForm.getByRole('button', { name: 'Save event' }).click();
  eventRow = administration.locator('.historical-event-row[data-historical-event-id="test-historical-event"]');
  eventDetails = eventRow.locator('+ .historical-event-details');
  assert.match(await eventDetails.innerText(), /Conflicting evidence — title: Fictional event updated/);
  assert.match(await eventDetails.innerText(), /Conflicting evidence — startDate: 1901/);
  const [download] = await Promise.all([page.waitForEvent('download'), administration.getByRole('button', { name: 'Export JSON' }).click()]);
  const exported = await fs.readFile(await download.path());
  const exportedEvent = JSON.parse(exported.toString()).events.find((event) => event.id === 'test-historical-event');
  assert.equal(exportedEvent.worldwideSignificant, true);
  assert.equal(exportedEvent.citations[0].conflicts.find((item) => item.field === 'startDate').value, '1901');
  assert.equal(exportedEvent.citations[0].notes, 'Example source note.');
  page.once('dialog', (confirmation) => confirmation.accept());
  await eventRow.getByRole('button', { name: 'Delete event Fictional event revised' }).click();
  assert.equal(await administration.getByText('Fictional event', { exact: false }).count(), 0);
  await administration.getByLabel('Import historical events JSON').setInputFiles({ name: 'events.json', mimeType: 'application/json', buffer: exported });
  await administration.getByText('Fictional event revised', { exact: true }).waitFor({ state: 'visible' });
  const pogromRow = administration.locator('.historical-event-row[data-historical-event-id="konigsberg-november-pogrom-1938"]');
  await pogromRow.getByRole('button', { name: 'Edit event November pogrom in Königsberg', exact: true }).click();
  const pogromForm = pogromRow.locator('+ .historical-event-details .historical-event-editor');
  assert.match(await pogromForm.textContent(), /comma-separated labels/);
  await pogromForm.getByLabel('Country', { exact: true }).fill('Germany, Prussia, Kingdom of Prussia');
  await pogromForm.getByRole('button', { name: 'Save event', exact: true }).click();
  assert.match(await pogromRow.locator('+ .historical-event-details').innerText(), /Conflicting evidence — country: Germany/);
  await page.locator('#settingsButton').click();
  await page.locator('#treeMaintenanceMenuButton').click();
  await page.getByRole('button', { name: 'Analyse historical events' }).click();
  assert.match(await page.locator('#historicalEventAnalysisSummary').innerText(), /1 person linked/);
  assert.match(await page.locator('#historicalEventAnalysisBody').innerText(), /German Unification/);
  await page.locator('[data-close-dialog="historicalEventAnalysisDialog"]').click();
  assert.equal(gedcomWrites, 0, 'administration and analysis do not write personal GEDCOM facts');
  await page.locator('#viewSwitch').selectOption('reports');
  const report = page.locator('#reportsContent');
  assert.match(await report.innerText(), /Historical context \(approved links\)/i);
  assert.match(await report.innerText(), /German Unification: 1 linked person/);
  await report.getByRole('button', { name: 'Show shared family context' }).click();
  assert.match(await report.innerText(), /No family records have two people/);
  await page.locator('#viewSwitch').selectOption('tree');
  await page.locator('#peopleSearch').fill('Taylor Example');
  await page.locator('.person-list-button[data-person-id="I7"]').click();
  const globalEvents = page.locator('.historical-life-event');
  assert.equal(await globalEvents.count(), 4);
  for (const phrase of ['World War I — start', 'World War I — end', 'World War II — start', 'World War II — end']) {
    assert.match(await globalEvents.allInnerTexts().then((items) => items.join('\n')), new RegExp(phrase));
  }
  await page.locator('button[data-biography-builder]').click();
  await dialog.locator('#biographyStyle').selectOption('detailed');
  for (const phrase of ['World War I — start', 'World War I — end', 'World War II — start', 'World War II — end']) {
    assert.match(await article.innerText(), new RegExp(phrase));
  }
  await dialog.locator('[data-close-dialog="biographyDialog"]').click();
  await page.locator('#peopleSearch').fill('Morgan Example');
  await page.locator('.person-list-button[data-person-id="I8"]').click();
  const migrationEvents = await page.locator('.historical-life-event').allInnerTexts();
  const migrationText = migrationEvents.join('\n');
  assert.match(migrationText, /German Unification/);
  assert.match(migrationText, /French armistice with Germany/);
  assert.match(migrationText, /Australian postwar immigration drive announced/);
  assert.doesNotMatch(migrationText, /Federation of Australia|Normandy landings/);
  await page.locator('button[data-biography-builder]').click();
  await dialog.locator('#biographyStyle').selectOption('detailed');
  assert.match(await article.innerText(), /French armistice with Germany/);
  assert.match(await article.innerText(), /Australian postwar immigration drive announced/);
  assert.doesNotMatch(await article.innerText(), /Federation of Australia|Normandy landings/);
  await dialog.locator('[data-close-dialog="biographyDialog"]').click();
  await page.locator('#peopleSearch').fill('Casey Example');
  await page.locator('.person-list-button[data-person-id="I9"]').click();
  const pogromButton = page.locator('.historical-life-event').filter({ hasText: 'November pogrom in Königsberg' });
  assert.equal(await pogromButton.count(), 1, 'Prussia matches the abbreviated birthplace used by the flag resolver');
  await pogromButton.click();
  assert.match(await eventDialog.innerText(), /Germany, Prussia, Kingdom of Prussia/);
  assert.match(await eventDialog.innerText(), /Conflicting evidence — country: Germany/);
  await eventDialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('button[data-biography-builder]').click();
  await dialog.locator('#biographyStyle').selectOption('detailed');
  assert.match(await article.innerText(), /November pogrom in Königsberg/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('kinship-atlas:historical-links:v1')).trees['biography.ged'].I9), undefined,
    'country matching creates no personal link or approval');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('kinship-atlas:historical-links:v1')).trees['biography.ged'].I1[0].status), 'approved');
  assert.equal(gedcomWrites, 0);

  assert.deepEqual(errors, [], `no console or page errors: ${errors.join(' | ')}`);
});
