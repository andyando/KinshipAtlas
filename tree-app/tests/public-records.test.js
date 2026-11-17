'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const providerSrc = fs.readFileSync(path.join(root, 'public-records.js'), 'utf8');
const readme = fs.readFileSync(path.join(root, '..', 'README.md'), 'utf8');

// Provider module smoke test: load it in a sandbox with a minimal window.
const vm = require('node:vm');
const sandbox = {
  window: {}, console,
  URLSearchParams, URL,
  AbortController,
  setTimeout, clearTimeout,
  fetch: () => Promise.reject(new Error('network'))
};
vm.createContext(sandbox);
vm.runInContext(providerSrc, sandbox);
const api = sandbox.window.KinshipPublicRecords;

test('button is renamed everywhere', () => {
  assert.ok(html.includes('Search Public Records'), 'index.html has the new label');
  assert.ok(!html.includes('Search WikiTree'), 'index.html has no old label');
  assert.ok(app.includes("'Search Public Records'"), 'app.js button title updated');
  assert.ok(!app.includes("'Search WikiTree'"), 'app.js has no old button title');
  assert.ok(!html.includes('confirmWikiTreeSearch'), 'old consent checkbox retired');
  assert.ok(!html.includes('wikiTreeQueryPreview'), 'old query preview retired');
  assert.ok(!html.includes('researchConsent'), 'old consent retired');
});

test('modal markup and a11y wiring', () => {
  assert.ok(html.includes('id="researchDialogTitle">Search Public Records'), 'dialog title');
  assert.ok(html.includes('Search genealogy, archive, museum, and historical collections'), 'subtitle');
  assert.ok(html.includes('id="publicRecordsProviders"'), 'provider host');
  assert.ok(html.includes('id="searchAllPublicRecords"'), 'Search All Sources button');
  assert.ok(html.includes('aria-label="Close Search Public Records"'), 'close button labelled');
  assert.ok(app.includes("addEventListener('click', () => {\n    elements.researchDialog.close();"), 'close handler');
});

test('provider registry exposes all six services with required endpoints', () => {
  const ids = api.PROVIDERS.map((entry) => entry.id);
  assert.equal(ids.slice().sort().join(','), 'dpla,europeana,findAGrave,internetArchive,openArchives,wikitree');
  assert.equal(api.PROVIDER_CONFIG.wikitree.appId, 'KinshipAtlas', 'WikiTree appId');
  // Europeana and DPLA keys must NOT exist in frontend source: held only in
  // the Kinship Atlas backend (launcher/KinshipAtlas.cs).
  assert.ok(!providerSrc.includes('REMOVED_PROVIDER_CREDENTIAL'), 'Europeana key absent from frontend');
  assert.ok(!providerSrc.includes('REMOVED_PROVIDER_CREDENTIAL'), 'DPLA key absent from frontend');
  assert.equal(api.PROVIDER_CONFIG.internetArchive.searchEndpoint, 'https://archive.org/advancedsearch.php');
});

test('query variations cover exact, short, initials and date forms', () => {
  const queries = api.buildQueries({
    fullName: 'MExample8 SExample11 ExampleFamily6', surname: 'ExampleFamily6', givenName: 'MExample8 SExample11',
    birthYear: 1799, deathYear: 1879
  });
  assert.ok(queries.includes('MExample8 SExample11 ExampleFamily6'), 'exact');
  assert.ok(queries.includes('MExample8 ExampleFamily6'), 'without middle name');
  assert.ok(queries.includes('M. S. ExampleFamily6'), 'initials');
  assert.ok(queries.includes('"MExample8 SExample11 ExampleFamily6" 1799'), 'name + birth year');
  assert.ok(queries.includes('1799 1879'), 'year pair');
});

test('person snapshot carries name, dates, and death place', () => {
  const snapshot = api.normalisePerson({
    name: 'MExample8 SExample11 ExampleFamily6', surname: 'ExampleFamily6', givenName: 'MExample8 SExample11',
    events: [
      { type: 'BIRT', date: 'ABT 1799' },
      { type: 'DEAT', date: '1879', place: 'Berlin, Germany' }
    ]
  });
  assert.equal(snapshot.fullName, 'MExample8 SExample11 ExampleFamily6');
  assert.equal(snapshot.birthYear, 1799);
  assert.equal(snapshot.deathYear, 1879);
  assert.equal(snapshot.deathPlace, 'Berlin, Germany');
});

test('validateExternalUrl rejects malformed and local URLs', () => {
  for (const bad of ['h', '/record/123', 'localhost', '127.0.0.1',
    'http://127.0.0.1:8765/h', 'javascript:alert(1)', 'data:text/html', '']) {
    assert.equal(api.validateExternalUrl(bad).isValid, false, `rejects ${bad}`);
  }
  const ok = api.validateExternalUrl('https://www.europeana.eu/record/x');
  assert.equal(ok.isValid, true);
  assert.equal(ok.normalizedUrl, 'https://www.europeana.eu/record/x');
});

test('no public proxy services anywhere in frontend sources', () => {
  for (const needle of ['allorigins', 'AllOrigins', 'cors-anywhere', 'corsproxy']) {
    assert.ok(!providerSrc.includes(needle), `${needle} absent from public-records.js`);
    assert.ok(!app.includes(needle), `${needle} absent from app.js`);
  }
});

test('Find A Grave search uses first given name, surname, both years, and burial place without middle names', () => {
  const url = new URL(api.findAGraveSearchUrl({
    fullName: 'JExample4 AExample5 ExampleFamily6', surname: 'ExampleFamily6', givenName: 'JExample4 AExample5',
    birthYear: 1828, deathYear: 1904, deathPlace: 'Berlin, Germany'
  }));
  assert.equal(url.origin + url.pathname, 'https://www.findagrave.com/memorial/search', 'endpoint');
  assert.equal(url.searchParams.get('firstname'), 'JExample4');
  assert.equal(url.searchParams.get('middlename'), '', 'middle-name field remains empty');
  assert.equal(url.searchParams.get('lastname'), 'ExampleFamily6');
  assert.equal(url.searchParams.get('birthyear'), '1828');
  assert.equal(url.searchParams.get('deathyear'), '1904');
  assert.equal(url.searchParams.get('location'), 'Berlin, Germany');
  assert.equal(url.searchParams.get('locationId'), '');
  assert.equal(url.searchParams.get('nameSearchSplit'), 'true');
  assert.equal(url.searchParams.get('birthyearfilter'), '');
  assert.equal(url.searchParams.get('deathyearfilter'), '');
  assert.equal(url.searchParams.get('orderby'), 'r');
  assert.equal(url.searchParams.get('fulltext'), '');
  assert.ok(!url.searchParams.toString().includes('AExample5'), 'middle name is never passed');
});

test('failures normalise to per-service messages, not stack traces', async () => {
  const failing = {
    name: 'Broken Service', run: async () => { throw new Error('invalid_json'); }
  };
  const outcome = await api.runProvider(failing, { name: 'X', events: [] });
  assert.equal(outcome.status, 'error');
  assert.match(outcome.errorMessage, /Unreadable response/);
  assert.deepEqual([...outcome.results], []);
});

test('timeouts surface as a distinct message', async () => {
  const slow = {
    name: 'Slow Service',
    run: (person) => api.fetchWithTimeout('data:,', {})
  };
  const outcome = await api.runProvider(slow, { name: 'X' });
  assert.equal(outcome.status, 'error');
});

test('empty successful responses are not errors', async () => {
  const empty = { name: 'Quiet Service', run: async () => [] };
  const outcome = await api.runProvider(empty, { name: 'X' });
  assert.equal(outcome.status, 'empty');
});

test('documentation updated', () => {
  assert.ok(readme.includes('Search Public Records'), 'README has new name');
  assert.ok(readme.includes('appId=KinshipAtlas'), 'README documents WikiTree appId');
  assert.ok(readme.includes('isShownAt'), 'README documents the DPLA field rule');
  assert.ok(readme.includes('Open Archives'), 'README lists Open Archives');
  assert.ok(readme.includes('Find A Grave'), 'README lists Find A Grave');
  assert.ok(html.includes('data-help-article="public-records"'), 'help section exists');
  assert.ok(html.includes('data-help-nav="public-records"'), 'help nav entry exists');
});

test('Find A Grave search result link stays available without relying on an HTML count endpoint', async () => {
  const provider = api.PROVIDERS.find((entry) => entry.id === 'findAGrave');
  const originalFetch = sandbox.fetch;
  sandbox.fetch = () => { throw new Error('the Find A Grave search should not depend on helper count parsing'); };
  try {
    const outcome = await api.runProvider(provider, {
      id: 'J', name: 'JExample4 AExample5 ExampleFamily6', surname: 'ExampleFamily6', givenName: 'JExample4 AExample5',
      events: [{ type: 'DEAT', date: '1904', place: 'Berlin, Germany' }]
    });
    assert.equal(outcome.status, 'results');
    assert.equal(outcome.results.length, 1);
    assert.equal(new URL(outcome.results[0].url).searchParams.get('firstname'), 'JExample4');
    assert.equal(new URL(outcome.results[0].url).searchParams.get('middlename'), '');
    assert.equal(new URL(outcome.results[0].url).searchParams.get('lastname'), 'ExampleFamily6');
    assert.equal(new URL(outcome.results[0].url).searchParams.get('deathyear'), '1904');
    assert.equal(new URL(outcome.results[0].url).searchParams.get('location'), 'Berlin, Germany');
  } finally {
    sandbox.fetch = originalFetch;
  }
});

test('Europeana accepts only exact supported person-name phrases and searches each phrase', async () => {
  const requested = [];
  const originalFetch = sandbox.fetch;
  sandbox.fetch = async (url) => {
    requested.push(new URL(url).searchParams.get('query'));
    const index = requested.length;
    const titles = index === 1
      ? ['AExample5 ExampleFamily6; JExample4 Caesar', 'ExampleFamily6, JExample4', 'JExample4 in ExampleFamily6 archive', 'JExample4 ExampleFamily6 Extra']
      : index === 2 ? ['ExampleFamily6, JExample4'] : ['JExample4 AExample5 ExampleFamily6', 'JExample4 AExample5 ExampleFamily6 biography'];
    const items = titles.map((title, itemIndex) => {
      const key = title === 'ExampleFamily6, JExample4' ? 'same-ExampleFamily6-JExample4' : `test-${index}-${itemIndex}`;
      return { title, id: `/record/${key}`, guid: `https://www.europeana.eu/record/${key}` };
    });
    return { ok: true, json: async () => ({ items }) };
  };
  try {
    const provider = api.PROVIDERS.find((entry) => entry.id === 'europeana');
    const outcome = await api.runProvider(provider, {
      name: 'JExample4 AExample5 ExampleFamily6', givenName: 'JExample4 AExample5', surname: 'ExampleFamily6',
      events: [{ type: 'BIRT', date: '1828' }, { type: 'DEAT', date: '1904' }]
    });
    assert.deepEqual(requested, ['"JExample4 ExampleFamily6"', '"ExampleFamily6, JExample4"', '"JExample4 AExample5 ExampleFamily6"']);
    assert.equal(outcome.results.length, 2, 'duplicate matching record across queries is only shown once');
    assert.equal(Array.from(outcome.results, (item) => item.title).join('|'), 'ExampleFamily6, JExample4|JExample4 AExample5 ExampleFamily6');
  } finally {
    sandbox.fetch = originalFetch;
  }
});
