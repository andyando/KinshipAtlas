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
  '1 BIRT', '2 DATE 1885', '2 PLAC York, England', '2 SOUR @S2@',
  '1 OCCU Farmer', '2 DATE 1900', '1 EVEN', '2 TYPE Military Service', '2 DATE 1916',
  '1 DEAT', '2 DATE 1950', '2 PLAC Sydney, Australia',
  '0 @I2@ INDI', '1 NAME Robin /Example/', '1 BIRT', '2 DATE 1800', '2 PLAC Berlin, Germany', '1 DEAT', '2 DATE 1880',
  '0 @S1@ SOUR', '1 TITL Example birth register', '0 @S2@ SOUR', '1 TITL Example census', '0 TRLR'
].join('\n');

test('Research intelligence uses compact person cards and conflict tasks open the relevant events', { timeout: 60000 }, async (t) => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  let selections = {
    'kinship-atlas:primary-person:v1:example.ged': { id: 'I1' },
    'kinship-atlas:research-centre:v1': {
      sources: {
        custom: [{ id: 'saved-archive', name: 'Saved fictional archive', url: 'https://example.invalid/', countries: ['Global'], eventTypes: ['all'], priority: 44 }],
        disabled: ['trove'], priority: { 'saved-archive': 42 }
      }
    }
  };
  await page.addInitScript((saved) => {
    for (const [key, value] of Object.entries(saved)) {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(value));
    }
  }, selections);
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    const name = decodeURIComponent(url.pathname).slice(1);
    if (name === 'api/media-info') return route.fulfill({ json: { available: true, folder: 'Synthetic media', saveGedcom: true } });
    if (name === 'api/media-files') return route.fulfill({ json: { files: [] } });
    if (name === 'kinship-selections.json') return route.fulfill({ json: { selections } });
    if (name === 'api/selections') {
      selections = route.request().postDataJSON().selections;
      return route.fulfill({ json: { ok: true } });
    }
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
  assert.equal(await page.locator('#researchCentreContent').getByRole('heading', { name: 'Research Opportunities', exact: true }).count(), 0, 'the catalogue has moved off Dashboard');
  assert.equal(await page.locator('[data-intelligence-category]').count(), 0, 'Dashboard has no standalone intelligence sections');
  assert.equal(await page.locator('[data-research-drill="conflicting-facts"], [data-research-drill="timeline-gaps"], [data-research-drill="research-recommendations"]').count(), 0);
  await page.getByRole('tab', { name: 'Opportunities', exact: true }).click();
  const conflicts = page.locator('[data-intelligence-category="conflicts"]');
  const conflictCategory = page.locator('[data-research-drill="conflicting-facts"]');
  const gapCategory = page.locator('[data-research-drill="timeline-gaps"]');
  assert.equal(await page.locator('.research-opportunity-grid').count(), 1);
  assert.equal(await page.locator('.research-opportunity-list, .research-opportunity-row').count(), 0, 'the vertical catalogue is removed');
  assert.ok((await conflictCategory.getAttribute('class')).split(' ').includes('research-opportunity'));
  assert.ok((await gapCategory.getAttribute('class')).split(' ').includes('research-opportunity'));
  assert.equal(await conflictCategory.locator('.research-opportunity-count').textContent(), '1');
  assert.equal(await gapCategory.locator('.research-opportunity-count').textContent(), '1');
  assert.equal(await page.getByRole('tab', { name: 'Sources', exact: true }).count(), 0);
  await page.locator('[data-research-drill="missing-occupation"]').click();
  assert.equal(await page.locator('#researchCentreContent .research-person-card').count(), 1);
  assert.match(await page.locator('#researchCentreContent .research-person-card').textContent(), /Robin Example/);
  await page.getByRole('button', { name: 'All opportunities', exact: true }).click();
  await conflictCategory.click();
  assert.equal(await conflicts.locator('.research-person-card').count(), 1);
  assert.equal(await conflicts.getByRole('button', { name: 'Add to backlog', exact: true }).count(), 1);
  assert.equal(await conflicts.getByRole('button', { name: 'Open in tree', exact: true }).count(), 1);
  assert.ok((await conflicts.textContent()).includes('Birth place: London, England vs York, England'));
  assert.ok(!(await conflicts.textContent()).includes('Example birth register'));
  assert.ok(!(await conflicts.textContent()).includes('Example census'));
  assert.equal(await conflicts.locator('.research-person-card select').count(), 0, 'conflict cards have no duplicate status controls');
  const backIcon = page.getByRole('button', { name: 'All opportunities', exact: true }).locator('svg[aria-hidden="true"]');
  assert.equal(await backIcon.locator('circle').count(), 1);
  assert.equal(await backIcon.locator('path').count(), 1);
  await page.getByRole('button', { name: 'All opportunities', exact: true }).click();
  const gaps = page.locator('[data-intelligence-category="gaps"]');
  await gapCategory.click();
  assert.equal(await gaps.locator('.research-person-card').count(), 1);
  assert.equal(await gaps.getByRole('button', { name: 'Add to backlog', exact: true }).count(), 1);
  assert.equal(await gaps.getByRole('button', { name: 'Open in tree', exact: true }).count(), 1);
  assert.equal(await gaps.locator('.research-intel-item').count(), 1);
  assert.ok((await gaps.textContent()).includes('Start event:'));
  assert.ok((await gaps.textContent()).includes('Suggested missing records:'));
  const threshold = page.getByLabel('Timeline gap threshold in years', { exact: true });
  assert.equal(await threshold.inputValue(), '80');
  await threshold.fill('81');
  await threshold.press('Tab');
  assert.equal(await gaps.locator('.research-intel-item').count(), 0);
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('.brand').click();
  await page.getByRole('button', { name: 'Open Research Workspace', exact: true }).click();
  await page.getByRole('tab', { name: 'Opportunities', exact: true }).click();
  await gapCategory.click();
  assert.equal(await threshold.inputValue(), '81', 'the configured gap threshold survives reload');
  await threshold.fill('15');
  await threshold.press('Tab');
  assert.equal(await gaps.locator('.research-intel-item').count(), 4);
  assert.equal(await gaps.locator('.research-person-card').count(), 2, 'multiple findings for the same person share one card');
  const alexCard = gaps.locator('[data-research-person="I1"]');
  await alexCard.getByRole('button', { name: 'Add to backlog', exact: true }).click();
  assert.equal(await page.locator('#researchCentreContent').getByRole('heading', { name: 'Research Tasks', exact: true }).count(), 1, 'adding to backlog opens the person workspace');
  await page.getByRole('tab', { name: 'Opportunities', exact: true }).click();
  await page.getByRole('button', { name: 'All opportunities', exact: true }).click();
  await gapCategory.click();
  assert.equal(await alexCard.getByRole('button', { name: 'Open workspace', exact: true }).count(), 1);
  await alexCard.getByRole('button', { name: 'Open in tree', exact: true }).click();
  assert.ok((await page.locator('#detailsContent').textContent()).includes('Alex Example'));
  assert.equal(await page.locator('[data-intelligence-category="recommendations"], [data-research-drill="research-recommendations"]').count(), 0);
  await page.locator('.brand').click();
  await page.getByRole('button', { name: 'Open Research Workspace', exact: true }).click();
  const workspace = page.locator('#researchCentreContent');
  await workspace.locator('[data-research-task-from-opportunity="conflicting-facts"]').click();
  const conflictTask = workspace.locator('.research-task-card').filter({ has: page.locator('.research-task-name').filter({ hasText: 'conflicting facts' }) });
  assert.ok((await conflictTask.textContent()).includes('Birth place: London, England vs York, England'));
  assert.ok((await conflictTask.textContent()).includes('Birth date: 1880 vs 1885'));
  assert.equal(await conflictTask.getByRole('button', { name: 'Open Relevant Event', exact: true }).count(), 2);
  await conflictTask.locator('[title="Open Birth place"]').click();
  assert.equal(await page.locator('#lifeEventDialog').isVisible(), true);
  assert.equal(await page.locator('#lifeEventType').inputValue(), 'BIRT');
  assert.equal(await page.locator('#lifeEventPlace').inputValue(), 'London, England');
  assert.equal(await page.locator('#lifeEventDate').inputValue(), '1880');
  await page.locator('[data-close-dialog="lifeEventDialog"]').click();
  await page.locator('.brand').click();
  await page.getByRole('button', { name: 'Open Research Workspace', exact: true }).click();
  await workspace.locator('[data-research-task-from-opportunity="missing-immigration"]').click();
  const task = workspace.locator('.research-task-card').filter({ has: page.locator('.research-task-name').filter({ hasText: 'missing immigration events' }) });
  assert.ok((await task.textContent()).includes('Migration from England to Australia'));
  assert.ok((await task.textContent()).includes('Recorded birth and death places'));
  assert.ok((await task.textContent()).includes('Suggested record types: Passenger Lists, Immigration, Naturalisation'));
  assert.ok(!(await task.textContent()).includes('Occupation and directory records'), 'task guidance is relevant to its event type');
  assert.ok(await task.getByRole('link', { name: 'FamilySearch', exact: true }).count());
  await workspace.getByRole('button', { name: '+ Add journal entry', exact: true }).click();
  await page.locator('#journalEntryNotes').fill('Fictional previous search coverage.');
  await page.locator('#journalEntryDialog button[type="submit"]').click();
  await workspace.getByRole('button', { name: '+ Add hypothesis', exact: true }).click();
  await page.locator('#hypothesisName').fill('Fictional unverified possibility');
  await page.locator('#hypothesisSupporting').fill('Supporting evidence remains unknown.');
  await page.locator('#hypothesisDialog button[type="submit"]').click();
  await workspace.locator('[data-research-task-input="I1"]').fill('Research military service');
  await workspace.locator('[data-research-task-add="I1"]').click();
  const militaryTask = workspace.locator('.research-task-card').filter({ has: page.locator('.research-task-name').filter({ hasText: 'Research military service' }) });
  assert.ok((await militaryTask.textContent()).includes('Military service records'));
  assert.ok(!(await militaryTask.textContent()).includes('Migration from England'), 'manual tasks use their own record type');
  await workspace.locator('[data-research-task-input="I1"]').fill('Compare evidence');
  await workspace.locator('[data-research-task-add="I1"]').click();
  const generalTask = workspace.locator('.research-task-card').filter({ has: page.locator('.research-task-name').filter({ hasText: 'Compare evidence' }) });
  assert.ok((await generalTask.textContent()).includes('Test open hypotheses'));
  assert.ok((await generalTask.textContent()).includes('Review previous research before repeating searches'));
  assert.equal(await workspace.locator('.research-task-card:not(:has(.research-task-guidance))').count(), 0, 'every task card has guidance');
  const openSources = async () => {
    await page.locator('#settingsButton').click();
    await page.locator('#administrationMenuButton').click();
    await page.locator('[data-administration-section="research-sources"]').click();
  };
  await openSources();
  const sourceRow = (id) => page.locator('.research-source-row').filter({ has: page.locator(`[data-research-source-toggle="${id}"]`) });
  assert.equal(await sourceRow('saved-archive').locator('input').inputValue(), '42', 'existing custom sources and priority overrides are retained');
  assert.equal(await sourceRow('trove').getByRole('button', { name: 'Enable', exact: true }).count(), 1, 'existing disabled choices are retained');
  await page.locator('[data-research-source-toggle="familysearch"]').click();
  assert.equal(await sourceRow('familysearch').getByRole('button', { name: 'Enable', exact: true }).count(), 1, 'source controls refresh in Administration');
  await sourceRow('saved-archive').locator('input').fill('61');
  await sourceRow('saved-archive').locator('input').press('Tab');
  assert.equal(await sourceRow('saved-archive').locator('input').inputValue(), '61');
  const sourceForm = page.locator('#administrationContent .research-source-add');
  await sourceForm.locator('[name="id"]').fill('new-archive');
  await sourceForm.locator('[name="name"]').fill('New fictional archive');
  await sourceForm.locator('[name="url"]').fill('https://example.invalid/archive');
  await sourceForm.getByRole('button', { name: 'Add source', exact: true }).click();
  assert.equal(await sourceRow('new-archive').count(), 1);
  await sourceRow('new-archive').getByRole('button', { name: 'Remove', exact: true }).click();
  assert.equal(await sourceRow('new-archive').count(), 0);
  await page.locator('.brand').click();
  await page.getByRole('button', { name: 'Open Research Workspace', exact: true }).click();
  assert.equal(await task.getByRole('link', { name: 'FamilySearch', exact: true }).count(), 0);
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('.brand').click();
  await page.getByRole('button', { name: 'Open Research Workspace', exact: true }).click();
  assert.equal(await task.count(), 1);
  assert.equal(await task.getByRole('link', { name: 'FamilySearch', exact: true }).count(), 0, 'source changes persist after reload');
  assert.ok((await task.textContent()).includes('Migration from England to Australia'), 'saved tasks retain person-specific guidance after reload');
  assert.ok((await conflictTask.textContent()).includes('Birth place: London, England vs York, England'));
  await conflictTask.locator('[title="Open Birth date"]').click();
  assert.equal(await page.locator('#lifeEventDate').inputValue(), '1880', 'conflict event links survive reload');
  await page.locator('[data-close-dialog="lifeEventDialog"]').click();
  await openSources();
  assert.equal(await sourceRow('saved-archive').locator('input').inputValue(), '61');
  assert.equal(await sourceRow('new-archive').count(), 0, 'removed custom sources remain removed');
  assert.deepEqual(errors, []);
});
