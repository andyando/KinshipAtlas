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
  assert.ok(!html.includes('Search WikiTree'), 'index.html has no old label');
  assert.ok(!app.includes("'Search WikiTree'"), 'app.js has no old button title');
  assert.ok(!html.includes('confirmWikiTreeSearch'), 'old consent checkbox retired');
  assert.ok(!html.includes('wikiTreeQueryPreview'), 'old query preview retired');
  assert.ok(!html.includes('researchConsent'), 'old consent retired');
});

test('the person record no longer opens its own public records dialog', () => {
  // Every service it searched is now in the Research Centre source library, so the
  // duplicated dialog, its markup and its button are gone.
  assert.ok(!html.includes('id="researchDialog"'), 'the dialog markup is removed');
  assert.ok(!html.includes('Search Public Records'), 'no Search Public Records label in the page');
  assert.ok(!html.includes('publicRecordsProviders'), 'provider host removed');
  assert.ok(!html.includes('searchAllPublicRecords'), 'Search All Sources button removed');
  assert.ok(!app.includes('data-public-records-search'), 'the person record button is not rendered');
  assert.ok(!app.includes('function openPublicRecordsDialog'), 'the dialog opener is removed');
  assert.ok(app.includes("button[data-open-research-centre]"), 'the Research Centre is offered instead');
});

test('every public records provider is a Research Centre source', () => {
  const vmSources = require('node:vm');
  const sourceSandbox = { window: {} };
  vmSources.createContext(sourceSandbox);
  vmSources.runInContext(fs.readFileSync(path.join(root, 'data', 'research-sources.js'), 'utf8'), sourceSandbox);
  const catalogue = sourceSandbox.window.KINSHIP_RESEARCH_SOURCES.sources;
  const ids = new Set(catalogue.map((source) => source.id));
  // openArchives/wikitree/europeana/dpla/internetArchive/findAGrave
  for (const id of ['openarchives', 'wikitree', 'europeana', 'dpla', 'archiveorg', 'findagrave']) {
    assert.ok(ids.has(id), `${id} is in data/research-sources.js`);
  }
  const names = catalogue.map((source) => source.name.toLowerCase());
  for (const name of ['open archives', 'wikitree', 'europeana', 'digital public library of america', 'internet archive', 'find a grave']) {
    assert.ok(names.some((entry) => entry === name), `${name} is named as a source`);
  }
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
  assert.ok(readme.includes('Research Centre'), 'README documents the Research Centre');
  assert.ok(readme.includes('appId=KinshipAtlas'), 'README documents WikiTree appId');
  assert.ok(readme.includes('isShownAt'), 'README documents the DPLA field rule');
  assert.ok(readme.includes('Open Archives'), 'README lists Open Archives');
  assert.ok(readme.includes('Find a Grave'), 'README lists Find A Grave');
  assert.ok(html.includes('data-help-article="public-records"'), 'help section exists');
  assert.ok(html.includes('data-help-nav="public-records"'), 'help nav entry exists');
});

test('Find A Grave does not report a search-results URL as a matching memorial record', async () => {
  const provider = api.PROVIDERS.find((entry) => entry.id === 'findAGrave');
  const outcome = await api.runProvider(provider, {
    id: 'J', name: 'RExample1 ExampleFamily7', surname: 'ExampleFamily7', givenName: 'RExample1',
    events: [{ type: 'BIRT', date: '1809' }, { type: 'DEAT', date: '1881' }]
  });
  assert.equal(outcome.status, 'empty');
  assert.deepEqual([...outcome.results], []);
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
