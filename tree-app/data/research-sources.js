// Kinship Atlas research source catalogue (data only, no logic).
//
// The Research Centre reads this file when it is deciding which archive or
// website to suggest for a person, and generates quick search links from each
// source's url templates. Nothing here is hardcoded in the application logic:
// adding a source, changing a priority or adding a country is an edit to this
// list only.
//
// Shape of one source:
//   id            stable identifier, lowercase, used for saved preferences
//   name          display name
//   url           website home page (or the search page when that is all there is)
//   searchUrl     template for a record search. Placeholders:
//                   {FIRSTNAME} {SURNAME} {GIVEN} {FULLNAME}
//                   {BIRTHYEAR} {DEATHYEAR} {YEAR} {PLACE} {COUNTRY}
//                 An empty placeholder removes itself; if every placeholder is
//                 empty the link falls back to url.
//   profileUrl    template for a person/profile page (only where one exists)
//   countries     country names this source indexes; ['Global'] = everywhere
//   regions       optional finer subdivisions (states, provinces, counties)
//   eventTypes    record types, using the Research Centre's event type ids
//   categories    free-form grouping (Archives, Newspapers, Cemeteries, …)
//   access        'free' | 'paid' | 'mixed'
//   priority      numeric ranking, higher is suggested first
//   description   one line shown in the source library
//
// Event type ids used by eventTypes:
//   birth death marriage census immigration emigration naturalisation military
//   probate will burial obituary newspaper land tax school church occupation
//   all
window.KINSHIP_RESEARCH_SOURCES = {
  version: 1,
  updated: '2026-11-28',
  sources: [
    // ---------------------------------------------------------------------
    // Global
    // ---------------------------------------------------------------------
    {
      id: 'familysearch',
      name: 'FamilySearch',
      url: 'https://www.familysearch.org/search/',
      searchUrl: 'https://www.familysearch.org/search/record/results?q.givenName={FIRSTNAME}&q.surname={SURNAME}&q.birthLikeDate.from={BIRTHYEAR}&q.birthLikeDate.to={BIRTHYEAR}&q.deathLikeDate.from={DEATHYEAR}&q.deathLikeDate.to={DEATHYEAR}',
      profileUrl: '',
      countries: ['Global'],
      regions: [],
      eventTypes: ['birth', 'death', 'marriage', 'census', 'immigration', 'military', 'probate', 'burial', 'church', 'all'],
      categories: ['Records', 'Archives'],
      access: 'free',
      priority: 100,
      description: 'The largest free record collection: civil registration, census, church records, immigration and military collections worldwide.'
    },
    {
      id: 'ancestry',
      name: 'Ancestry',
      url: 'https://www.ancestry.com/search/',
      searchUrl: 'https://www.ancestry.com/search/?name={FIRSTNAME}_{SURNAME}&birth={BIRTHYEAR}&death={DEATHYEAR}',
      profileUrl: '',
      countries: ['Global'],
      regions: [],
      eventTypes: ['birth', 'death', 'marriage', 'census', 'immigration', 'military', 'probate', 'burial', 'newspaper', 'all'],
      categories: ['Records'],
      access: 'paid',
      priority: 98,
      description: 'Very large subscription collection of major record sets, indexes and family trees.'
    },
    {
      id: 'findagrave',
      name: 'Find a Grave',
      url: 'https://www.findagrave.com/memorial/search',
      searchUrl: 'https://www.findagrave.com/memorial/search?firstname={FIRSTNAME}&lastname={SURNAME}&birthyear={BIRTHYEAR}&deathyear={DEATHYEAR}',
      profileUrl: '',
      countries: ['Global'],
      regions: [],
      eventTypes: ['death', 'burial'],
      categories: ['Cemeteries', 'Memorials'],
      access: 'free',
      priority: 88,
      description: 'Cemetery and memorial photographs, burial places and tombstone transcriptions.'
    },
    {
      id: 'myheritage',
      name: 'MyHeritage',
      url: 'https://www.myheritage.com/research',
      searchUrl: 'https://www.myheritage.com/research?action=query&formId=master&formMode=1&qname=Name+fn.{FIRSTNAME}+ln.{SURNAME}',
      profileUrl: '',
      countries: ['Global'],
      regions: [],
      eventTypes: ['birth', 'death', 'marriage', 'census', 'newspaper'],
      categories: ['Records'],
      access: 'mixed',
      priority: 82,
      description: 'Subscription records with some free indexes; strong in continental Europe.'
    },
    {
      id: 'wikitree',
      name: 'WikiTree',
      url: 'https://www.wikitree.com/genealogy/search',
      searchUrl: 'https://www.wikitree.com/genealogy/search?FirstName={FIRSTNAME}&LastName={SURNAME}&BirthDate={BIRTHYEAR}&DeathDate={DEATHYEAR}',
      profileUrl: '',
      countries: ['Global'],
      regions: [],
      eventTypes: ['birth', 'death', 'marriage'],
      categories: ['Collaborative trees'],
      access: 'free',
      priority: 70,
      description: 'Collaboratively edited, sourced profiles; useful for corroboration and contacts.'
    },
    {
      id: 'geneanet',
      name: 'Geneanet',
      url: 'https://en.geneanet.org/fonds/individus/',
      searchUrl: 'https://en.geneanet.org/fonds/individus/?go=1&nom={FULLNAME}&prenom={FIRSTNAME}',
      profileUrl: '',
      countries: ['Global', 'France', 'Poland', 'Germany', 'Netherlands', 'Italy', 'Belgium'],
      regions: [],
      eventTypes: ['birth', 'death', 'marriage', 'burial'],
      categories: ['Collaborative trees', 'Records'],
      access: 'mixed',
      priority: 75,
      description: 'European collaborative tree database with especially deep French coverage.'
    },
    {
      id: 'europeana',
      name: 'Europeana',
      url: 'https://www.europeana.eu/en/search',
      searchUrl: 'https://www.europeana.eu/en/search?query={FULLNAME}',
      profileUrl: '',
      countries: ['Global'],
      regions: [],
      eventTypes: ['all'],
      categories: ['Digital collections'],
      access: 'free',
      priority: 55,
      description: 'Digitised books, photographs, maps and archives from European institutions.'
    },
    {
      id: 'dpla',
      name: 'Digital Public Library of America',
      url: 'https://dp.la/search',
      searchUrl: 'https://dp.la/search?q={FULLNAME}',
      profileUrl: '',
      countries: ['United States'],
      regions: [],
      eventTypes: ['all'],
      categories: ['Digital collections'],
      access: 'free',
      priority: 50,
      description: 'Digitised items from libraries, museums and archives across the United States.'
    },
    {
      id: 'archiveorg',
      name: 'Internet Archive',
      url: 'https://archive.org/search',
      searchUrl: 'https://archive.org/search?query={FULLNAME}&sin=TXT',
      profileUrl: '',
      countries: ['Global'],
      regions: [],
      eventTypes: ['all', 'newspaper', 'obituary'],
      categories: ['Digital collections', 'Books'],
      access: 'free',
      priority: 72,
      description: 'Digitised books, periodicals and full-text collections; excellent for old directories and local histories.'
    },
    {
      id: 'googlebooks',
      name: 'Google Books',
      url: 'https://books.google.com/',
      searchUrl: 'https://www.google.com/search?tbm=bks&q={FULLNAME}',
      profileUrl: '',
      countries: ['Global'],
      regions: [],
      eventTypes: ['all', 'obituary'],
      categories: ['Books', 'Newspapers'],
      access: 'free',
      priority: 58,
      description: 'Full-text search of digitised books and periodicals, including county histories and directories.'
    },
    {
      id: 'loc',
      name: 'Library of Congress',
      url: 'https://www.loc.gov/search/',
      searchUrl: 'https://www.loc.gov/search/?q={FULLNAME}',
      profileUrl: '',
      countries: ['United States', 'Global'],
      regions: [],
      eventTypes: ['all', 'newspaper', 'military'],
      categories: ['Digital collections', 'Newspapers'],
      access: 'free',
      priority: 60,
      description: 'Chronicling America newspapers, maps and manuscript collections.'
    },

    // ---------------------------------------------------------------------
    // Australia
    // ---------------------------------------------------------------------
    {
      id: 'naa',
      name: 'National Archives of Australia',
      url: 'https://www.naa.gov.au/explore-collection',
      // RecordSearch no longer accepts search criteria in the URL: the old
      // SimpleSearch.aspx?Name=... deep link was rejected with the "An unexpected
      // error has occurred" page. The guest entry point opens a working Basic
      // search where the name can be typed. The name is offered as a hint only.
      searchUrl: 'https://recordsearch.naa.gov.au/SearchNRetrieve/Guest.aspx',
      profileUrl: '',
      countries: ['Australia'],
      regions: [],
      eventTypes: ['immigration', 'naturalisation', 'military', 'all'],
      categories: ['Archives'],
      access: 'free',
      priority: 92,
      description: 'Immigration, naturalisation and defence service files for Australia.'
    },
    {
      id: 'trove',
      name: 'Trove',
      url: 'https://trove.nla.gov.au/search',
      searchUrl: 'https://trove.nla.gov.au/search/category/newspapers?keyword={FIRSTNAME}%20{SURNAME}',
      profileUrl: '',
      countries: ['Australia'],
      regions: [],
      eventTypes: ['newspaper', 'obituary', 'birth', 'death', 'marriage', 'military'],
      categories: ['Newspapers'],
      access: 'free',
      priority: 96,
      description: 'Digitised Australian newspapers: birth, death and marriage notices, inquests, obituaries and shipping news.'
    },
    {
      id: 'ryerson',
      name: 'Ryerson Index',
      url: 'https://ryersonindex.org/search.php',
      searchUrl: 'https://ryersonindex.org/search.php?nonce=&surname={SURNAME}&givennames={FIRSTNAME}',
      profileUrl: '',
      countries: ['Australia'],
      regions: [],
      eventTypes: ['death', 'obituary'],
      categories: ['Newspapers', 'Indexes'],
      access: 'free',
      priority: 94,
      description: 'Index of Australian death, funeral, probate and obituary notices from 1803 onwards.'
    },
    {
      id: 'nsw-bdm',
      name: 'NSW Births, Deaths & Marriages',
      url: 'https://www.nsw.gov.au/family-and-relationships/births',
      searchUrl: 'https://familyhistory.bdm.nsw.gov.au/lifelink/familyhistory/search/result?2',
      profileUrl: '',
      countries: ['Australia'],
      regions: ['New South Wales'],
      eventTypes: ['birth', 'death', 'marriage'],
      categories: ['Civil registration'],
      access: 'mixed',
      priority: 90,
      description: 'New South Wales civil registration indexes (free index, paid certificates).'
    },
    {
      id: 'vic-bdm',
      name: 'Victorian Registry of Births, Deaths & Marriages',
      url: 'https://www.bdm.vic.gov.au/research-and-family-history',
      searchUrl: 'https://www.bdm.vic.gov.au/research-and-family-history/search-your-family-history',
      profileUrl: '',
      countries: ['Australia'],
      regions: ['Victoria'],
      eventTypes: ['birth', 'death', 'marriage'],
      categories: ['Civil registration'],
      access: 'mixed',
      priority: 90,
      description: 'Victorian historical indexes from 1836, with images of some registers.'
    },
    {
      id: 'qld-bdm',
      name: 'Queensland Births, Deaths & Marriages',
      url: 'https://www.qld.gov.au/law/births-deaths-marriages-and-divorces',
      searchUrl: 'https://www.familyhistory.bdm.qld.gov.au/',
      profileUrl: '',
      countries: ['Australia'],
      regions: ['Queensland'],
      eventTypes: ['birth', 'death', 'marriage'],
      categories: ['Civil registration'],
      access: 'free',
      priority: 90,
      description: 'Queensland historical indexes, free to search and view.'
    },
    {
      id: 'sa-bdm',
      name: 'South Australian Births, Deaths & Marriages',
      url: 'https://www.sa.gov.au/topics/family-and-community/births-deaths-and-marriages',
      searchUrl: 'https://www.genealogysa.org.au/resources/online-database-search',
      profileUrl: '',
      countries: ['Australia'],
      regions: ['South Australia'],
      eventTypes: ['birth', 'death', 'marriage'],
      categories: ['Civil registration'],
      access: 'mixed',
      priority: 85,
      description: 'South Australian registration indexes through Genealogy SA.'
    },
    {
      id: 'wa-bdm',
      name: 'Western Australian Registry of Births, Deaths & Marriages',
      url: 'https://www.wa.gov.au/organisation/department-of-justice/online-index-search-tool',
      searchUrl: 'https://www.wa.gov.au/organisation/department-of-justice/online-index-search-tool',
      profileUrl: '',
      countries: ['Australia'],
      regions: ['Western Australia'],
      eventTypes: ['birth', 'death', 'marriage'],
      categories: ['Civil registration'],
      access: 'mixed',
      priority: 85,
      description: 'Western Australian pioneer index and later registrations.'
    },
    {
      id: 'tas-bdm',
      name: 'Tasmanian Registry of Births, Deaths & Marriages',
      url: 'https://www.justice.tas.gov.au/bdm',
      searchUrl: 'https://libraries.tas.gov.au/family-history/names-indexes',
      profileUrl: '',
      countries: ['Australia'],
      regions: ['Tasmania'],
      eventTypes: ['birth', 'death', 'marriage'],
      categories: ['Civil registration', 'Archives'],
      access: 'mixed',
      priority: 85,
      description: 'Tasmanian names indexes from the state library and registry.'
    },

    // ---------------------------------------------------------------------
    // England and Wales
    // ---------------------------------------------------------------------
    {
      id: 'gro',
      name: 'General Register Office (GRO)',
      url: 'https://www.gro.gov.uk/gro/content/certificates/',
      searchUrl: 'https://www.gro.gov.uk/gro/content/certificates/Login.asp',
      profileUrl: '',
      countries: ['England and Wales', 'England', 'Wales'],
      regions: [],
      eventTypes: ['birth', 'death', 'marriage'],
      categories: ['Civil registration'],
      access: 'paid',
      priority: 92,
      description: 'Official England and Wales civil registration: order certificates and search the index.'
    },
    {
      id: 'freebmd',
      name: 'FreeBMD',
      url: 'https://www.freebmd.org.uk/cgi/search.pl',
      searchUrl: 'https://www.freebmd.org.uk/cgi/search.pl?surname={SURNAME}&given={FIRSTNAME}&start={BIRTHYEAR}&end={BIRTHYEAR}&type=All',
      profileUrl: '',
      countries: ['England and Wales', 'England', 'Wales'],
      regions: [],
      eventTypes: ['birth', 'death', 'marriage'],
      categories: ['Civil registration', 'Indexes'],
      access: 'free',
      priority: 95,
      description: 'Free transcription of the England and Wales civil registration indexes from 1837.'
    },
    {
      id: 'findmypast',
      name: 'Findmypast',
      url: 'https://www.findmypast.co.uk/search',
      searchUrl: 'https://www.findmypast.co.uk/search/results?firstname={FIRSTNAME}&lastname={SURNAME}&keywords=british',
      profileUrl: '',
      countries: ['England and Wales', 'England', 'Wales', 'Scotland', 'Ireland', 'Australia', 'Canada', 'United States'],
      regions: [],
      eventTypes: ['birth', 'death', 'marriage', 'census', 'military', 'newspaper'],
      categories: ['Records', 'Newspapers'],
      access: 'paid',
      priority: 93,
      description: 'British and Irish census, parish, military and newspaper collections.'
    },
    {
      id: 'nationalarchives-uk',
      name: 'The National Archives (UK)',
      url: 'https://www.nationalarchives.gov.uk/',
      searchUrl: 'https://discovery.nationalarchives.gov.uk/results/r?_q={FULLNAME}',
      profileUrl: '',
      countries: ['United Kingdom', 'England', 'Wales'],
      regions: [],
      eventTypes: ['all', 'probate', 'military', 'will'],
      categories: ['Archives'],
      access: 'free',
      priority: 80,
      description: 'Discovery catalogue: wills, military service, court and government records.'
    },

    // ---------------------------------------------------------------------
    // Scotland
    // ---------------------------------------------------------------------
    {
      id: 'scotlandspeople',
      name: 'ScotlandsPeople',
      url: 'https://www.scotlandspeople.gov.uk/search-our-records',
      searchUrl: 'https://www.scotlandspeople.gov.uk/search-our-records',
      profileUrl: '',
      countries: ['Scotland', 'United Kingdom'],
      regions: [],
      eventTypes: ['birth', 'death', 'marriage', 'census', 'church', 'probate'],
      categories: ['Civil registration', 'Church records'],
      access: 'paid',
      priority: 96,
      description: 'Official Scottish statutory registers, old parish registers, census and wills.'
    },

    // ---------------------------------------------------------------------
    // Ireland
    // ---------------------------------------------------------------------
    {
      id: 'irishgenealogy',
      name: 'IrishGenealogy.ie',
      url: 'https://www.irishgenealogy.ie/en/',
      searchUrl: 'https://www.irishgenealogy.ie/en/civil-records/help/what-civil-records-are-available/search-the-indexes',
      profileUrl: '',
      countries: ['Ireland'],
      regions: [],
      eventTypes: ['birth', 'death', 'marriage', 'church'],
      categories: ['Civil registration', 'Church records'],
      access: 'free',
      priority: 94,
      description: 'Free Irish civil records and church registers, with images of many entries.'
    },
    {
      id: 'nationalarchives-ie',
      name: 'National Archives of Ireland',
      url: 'https://www.nationalarchives.ie/',
      searchUrl: 'https://www.nationalarchives.ie/search-the-archives/',
      profileUrl: '',
      countries: ['Ireland'],
      regions: [],
      eventTypes: ['census', 'probate', 'will', 'all'],
      categories: ['Archives'],
      access: 'free',
      priority: 78,
      description: '1901 and 1911 census, tithe applotment, valuation and testamentary records.'
    },

    // ---------------------------------------------------------------------
    // Germany
    // ---------------------------------------------------------------------
    {
      id: 'archion',
      name: 'Archion',
      url: 'https://www.archion.de/en/',
      searchUrl: 'https://www.archion.de/en/search/',
      profileUrl: '',
      countries: ['Germany'],
      regions: [],
      eventTypes: ['church', 'birth', 'death', 'marriage'],
      categories: ['Church records'],
      access: 'paid',
      priority: 95,
      description: 'Digitised German Protestant church registers (baptisms, marriages, burials).'
    },
    {
      id: 'matricula',
      name: 'Matricula Online',
      url: 'https://data.matricula-online.eu/en/',
      searchUrl: 'https://data.matricula-online.eu/en/search/?s={FULLNAME}',
      profileUrl: '',
      countries: ['Germany', 'Austria', 'Luxembourg', 'Croatia'],
      regions: [],
      eventTypes: ['church', 'birth', 'death', 'marriage'],
      categories: ['Church records'],
      access: 'free',
      priority: 93,
      description: 'Free digitised Catholic parish registers for German dioceses and neighbouring countries.'
    },
    {
      id: 'compgen',
      name: 'CompGen',
      url: 'https://www.compgen.de/',
      searchUrl: 'https://meta.genealogy.net/search/index',
      profileUrl: '',
      countries: ['Germany'],
      regions: [],
      eventTypes: ['birth', 'death', 'marriage', 'burial', 'land'],
      categories: ['Indexes', 'Church records'],
      access: 'free',
      priority: 72,
      description: 'German genealogy society indexes: address books, graves, local family books and transcriptions.'
    },

    // ---------------------------------------------------------------------
    // Poland
    // ---------------------------------------------------------------------
    {
      id: 'geneteka',
      name: 'Geneteka',
      url: 'https://geneteka.genealodzy.pl/',
      searchUrl: 'https://geneteka.genealodzy.pl/index.php?op=gt&lang=eng&search_lastname={SURNAME}&search_name={FIRSTNAME}',
      profileUrl: '',
      countries: ['Poland'],
      regions: [],
      eventTypes: ['birth', 'death', 'marriage'],
      categories: ['Indexes', 'Church records'],
      access: 'free',
      priority: 94,
      description: 'Indexes of Polish parish baptisms, marriages and deaths.'
    },
    {
      id: 'szukajwarchiwach',
      name: 'Szukaj w Archiwach',
      url: 'https://www.szukajwarchiwach.gov.pl/en/',
      searchUrl: 'https://www.szukajwarchiwach.gov.pl/en/szukaj?p_p_id=searchportlet_WAR_szukajwarchiwachportlet&query={FULLNAME}',
      profileUrl: '',
      countries: ['Poland'],
      regions: [],
      eventTypes: ['all', 'church', 'land', 'probate'],
      categories: ['Archives'],
      access: 'free',
      priority: 80,
      description: 'State archives of Poland: scans of parish registers, civil records and notarial files.'
    },

    // ---------------------------------------------------------------------
    // United States
    // ---------------------------------------------------------------------
    {
      id: 'nara',
      name: 'US National Archives (NARA)',
      url: 'https://www.archives.gov/research',
      searchUrl: 'https://catalog.archives.gov/search?q={FULLNAME}',
      profileUrl: '',
      countries: ['United States'],
      regions: [],
      eventTypes: ['census', 'military', 'immigration', 'naturalisation', 'all'],
      categories: ['Archives'],
      access: 'free',
      priority: 92,
      description: 'US federal records: census, military service, immigration and naturalisation.'
    },

    // ---------------------------------------------------------------------
    // Canada
    // ---------------------------------------------------------------------
    {
      id: 'lac',
      name: 'Library and Archives Canada',
      url: 'https://library-archives.canada.ca/eng/collection/Pages/collection.aspx',
      searchUrl: 'https://recherche-collection-search.bac-lac.gc.ca/eng/Home/Search?q={FULLNAME}',
      profileUrl: '',
      countries: ['Canada'],
      regions: [],
      eventTypes: ['birth', 'death', 'marriage', 'census', 'immigration', 'military'],
      categories: ['Archives'],
      access: 'free',
      priority: 93,
      description: 'Canadian census, civil registration, immigration and military records.'
    },

    // ---------------------------------------------------------------------
    // France and the Netherlands
    // ---------------------------------------------------------------------
    {
      id: 'wiewaswie',
      name: 'WieWasWie',
      url: 'https://www.wiewaswie.nl/en/search',
      searchUrl: 'https://www.wiewaswie.nl/en/search/results?q={FULLNAME}',
      profileUrl: '',
      countries: ['Netherlands'],
      regions: [],
      eventTypes: ['birth', 'death', 'marriage', 'burial'],
      categories: ['Civil registration', 'Church records'],
      access: 'free',
      priority: 95,
      description: 'Dutch civil registration and church book indexes.'
    },

    // ---------------------------------------------------------------------
    // Record search services
    // ---------------------------------------------------------------------
    // These six services were previously reachable only through the person
    // record's Search Public Records dialog. They are listed here so the
    // Research Centre recommends them alongside every other source, which is
    // what made that separate dialog redundant.
    {
      id: 'openarchives',
      name: 'Open Archives',
      url: 'https://www.openarchieven.nl/',
      searchUrl: 'https://www.openarchieven.nl/zoeken?query={FULLNAME}',
      profileUrl: '',
      countries: ['Netherlands'],
      regions: [],
      eventTypes: ['birth', 'death', 'marriage', 'burial', 'church'],
      categories: ['Records', 'Indexes'],
      access: 'free',
      priority: 90,
      description: 'Dutch civil registration and church books, searchable by person name.'
    }
  ]
};
