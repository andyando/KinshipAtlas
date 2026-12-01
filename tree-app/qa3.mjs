export default async function run(page, ui) {
  const log = [];
  page.on('pageerror', (e) => log.push('PAGEERROR: ' + (e.stack || e.message).split('\n').slice(0, 5).join(' | ')));
  await page.waitForTimeout(7000);
  await page.evaluate(() => { const s = document.querySelector('#viewSwitch'); s.value = 'research'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(2000);

  // Count duplicate definitions in the running bundle.
  log.push('dupes: ' + JSON.stringify(await page.evaluate(() => {
    const src = [...document.scripts].map((s) => s.src).join(',');
    return { scripts: src, hasRenderNotable: typeof renderResearchNotable };
  })));

  // Does a direct call to the tab setter work?
  const direct = await page.evaluate(() => {
    try {
      researchSetTab('notable');
      return {
        ok: true, active: document.querySelector('#researchCentreTabs .is-active')?.dataset.researchTab,
        table: !!document.querySelector('.research-notable-table'),
        head: document.querySelector('#researchCentreContent').innerText.slice(0, 80).replace(/\n/g, ' / ')
      };
    } catch (e) { return { threw: String(e.message), stack: String(e.stack).split('\n').slice(0, 5) }; }
  });
  log.push('direct researchSetTab: ' + JSON.stringify(direct));
  return log;
}
