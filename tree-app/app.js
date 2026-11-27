/* Kinship Atlas runs entirely in this browser tab. It does not upload or persist imported GEDCOM data.
 *
 * This file is intentionally a single, no-build browser script (loaded directly by index.html).
 * It is organised into labelled sections so it can be navigated like modules:
 *
 *   1. Constants and application state
 *   2. Cached DOM elements
 *   3. GEDCOM primitives (parsing, serialising, record helpers)
 *   4. Session persistence (IndexedDB)
 *   5. GEDCOM parsing
 *   6. Kinship graph and relationship terms
 *   7. WikiTree research integration
 *   8. Media handling (index, storage, resolution)
 *   9. Selections and per-tree storage keys
 *  10. Rendering (tree, roster, details, media library, reports)
 *  11. Editors and dialogs (person, life events, relationships, deletion)
 *  12. Directory, duplicate finder and birth-country suggestions
 *  13. GEDCOM import, merging and saving
 *  14. Map, print, defaults, about/help and startup wiring
 *  15. Media folder organisation (person folders, archive, GEDCOM rewrite)
 *  16-18. Duplicate media, orphan records, historical gazetteer
 *  19. Tree Maintenance (Settings dashboard for the tools above)
 *
 * Section banners below match this list. Functions within a section keep their historical
 * ordering because the automated test suite locates some helpers by exact source position.
 */
(() => {
  'use strict';

/**
 * Kinship Atlas supported attachment types.
 *
 * One list for the whole application: the folder scanner, the GEDCOM import,
 * the Media Library, Media Validation, the organiser, server.js, the Windows
 * launcher and the tests all derive from these two arrays. A new file type is
 * added here and nowhere else (`helpers/media-organise.js` and the C# launcher
 * read the same arrays through `attachment-types.json`, so the lists cannot
 * drift).
 *
 * TIF/TIFF are images that browsers cannot decode: they are counted, listed and
 * validated like other attachments but shown with a type icon instead of a
 * thumbnail, rather than as a broken image.
 */
const KINSHIP_ATTACHMENT_TYPES = Object.freeze({
  images: Object.freeze(['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'tif', 'tiff']),
  documents: Object.freeze(['pdf', 'txt', 'doc', 'docx', 'rtf', 'html', 'htm'])
});

const kinshipAttachmentTypeConfig = Object.freeze({
  // Which family each type belongs to. Anything not listed is unsupported.
  kinds: Object.freeze({
    jpg: 'image', jpeg: 'image', png: 'image', gif: 'image', webp: 'image', bmp: 'image', tif: 'image', tiff: 'image',
    pdf: 'pdf', txt: 'text', doc: 'word', docx: 'word', rtf: 'document', html: 'html', htm: 'html'
  }),
  // Images a browser can show as a picture. TIF/TIFF are images but get an icon.
  renderableImages: Object.freeze(['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp']),
  // How a card describes the type: "Type: HTML Document".
  kindLabels: Object.freeze({
    image: 'Image', pdf: 'PDF Document', text: 'Text File', word: 'Word Document',
    document: 'Rich Text Document', html: 'HTML Document'
  }),
  // Short badge text for a card or list row.
  badges: Object.freeze({
    jpg: 'JPG', jpeg: 'JPG', png: 'PNG', gif: 'GIF', webp: 'WEBP', bmp: 'BMP', tif: 'TIF', tiff: 'TIF',
    pdf: 'PDF', txt: 'TXT', doc: 'DOC', docx: 'DOCX', rtf: 'RTF', html: 'HTML', htm: 'HTM'
  }),
  // The icon drawn for each kind (see buttonIcons in module 10).
  kindIcons: Object.freeze({ image: 'photo', pdf: 'document', text: 'document', word: 'wordDoc', document: 'document', html: 'webPage' }),
  // "All / Images / PDF / Word documents / …" for the library's type filter.
  filters: Object.freeze([
    { value: '', label: 'All file types' },
    { value: 'image', label: 'Images' },
    { value: 'pdf', label: 'PDF' },
    { value: 'word', label: 'Word documents' },
    { value: 'text', label: 'Text files' },
    { value: 'html', label: 'HTML files' },
    { value: 'document', label: 'Other documents' }
  ])
});

function attachmentExtension(value) {
  const name = String(value || '').split(/[?#]/)[0].trim().replace(/^"|"$/g, '');
  const match = /\.([a-z0-9]+)$/i.exec(name);
  return match ? match[1].toLocaleLowerCase() : '';
}

// Every supported extension, lower-case, as a Set for quick membership tests.
const supportedAttachmentExtensions = new Set([...KINSHIP_ATTACHMENT_TYPES.images, ...KINSHIP_ATTACHMENT_TYPES.documents]);

function attachmentExtensionOf(value) {
  return attachmentExtension(value);
}

// 'image' | 'pdf' | 'text' | 'word' | 'document' | 'html', or '' when unsupported.
function attachmentKind(value) {
  return kinshipAttachmentTypeConfig.kinds[attachmentExtension(value)] || '';
}

function isSupportedAttachment(value) {
  return supportedAttachmentExtensions.has(attachmentExtension(value));
}

// True only for images a browser can actually draw (so TIF/TIFF are excluded).
function isRenderableImage(value) {
  return kinshipAttachmentTypeConfig.renderableImages.includes(attachmentExtension(value));
}

function attachmentKindLabel(value) {
  const kind = attachmentKind(value);
  return kind ? kinshipAttachmentTypeConfig.kindLabels[kind] : 'Unsupported file';
}

function attachmentBadge(value) {
  return kinshipAttachmentTypeConfig.badges[attachmentExtension(value)] || attachmentExtension(value).toLocaleUpperCase().slice(0, 4) || 'FILE';
}

function attachmentKindIcon(value) {
  return kinshipAttachmentTypeConfig.kindIcons[attachmentKind(value)] || 'document';
}

// True for a file that can be shown inline in the attachment viewer.
function attachmentHasInlinePreview(value) {
  return ['text', 'html'].includes(attachmentKind(value));
}

window.KINSHIP_ATTACHMENT_TYPES = KINSHIP_ATTACHMENT_TYPES;
  // ---------------------------------------------------------------------------
  // 1. Constants and application state
  // ---------------------------------------------------------------------------

  const eventNames = {
    BIRT: 'Birth', DEAT: 'Death', BAPM: 'Baptism', CHR: 'Christening', BURI: 'Burial',
    CREM: 'Cremation', ADOP: 'Adoption', BARM: 'Bar Mitzvah', BASM: 'Bas Mitzvah',
    BLES: 'Blessing', CHRA: 'Adult Christening', CONF: 'Confirmation', FCOM: 'First Communion',
    RESI: 'Residence', IMMI: 'Immigration', EMIG: 'Emigration', NATU: 'Naturalization',
    CENS: 'Census', EDUC: 'Education', GRAD: 'Graduation', OCCU: 'Occupation', RETI: 'Retirement',
    MARR: 'Marriage', DIV: 'Divorce', MILT: 'Military', RELI: 'Religious',
    ORDN: 'Ordination', PROB: 'Probate', WILL: 'Will', SSN: 'Social Security Number', EVEN: 'Event'
  };
  const eventTags = new Set(Object.keys(eventNames));
  const countryFlagAliases = [
    ['new england', 'US', 'United States'], ['united states of america', 'US', 'United States'],
    ['northern ireland', 'gb-nir', 'Northern Ireland'], ['united kingdom', 'GB', 'United Kingdom'],
    ['great britain', 'GB', 'United Kingdom'], ['new zealand', 'NZ', 'New Zealand'],
    ['south africa', 'ZA', 'South Africa'], ['czech republic', 'CZ', 'Czech Republic'],
    ['saint helena', 'sh-hl', 'Saint Helena'], ['st helena', 'sh-hl', 'Saint Helena'],
    ['u s a', 'US', 'United States'], ['u k', 'GB', 'United Kingdom'],
    ['australia', 'AU', 'Australia'], ['canada', 'CA', 'Canada'],
    ['germany', 'DE', 'Germany'], ['deutschland', 'DE', 'Germany'],
    ['france', 'FR', 'France'], ['switzerland', 'CH', 'Switzerland'],
    ['ireland', 'IE', 'Ireland'], ['scotland', 'gb-sct', 'Scotland'],
    ['england', 'gb-eng', 'England'], ['wales', 'gb-wls', 'Wales'],
    ['united states', 'US', 'United States'], ['usa', 'US', 'United States'],
    ['britain', 'GB', 'United Kingdom'],
    ['uk', 'GB', 'United Kingdom'], ['denmark', 'DK', 'Denmark'],
    ['poland', 'PL', 'Poland'], ['italy', 'IT', 'Italy'], ['czechia', 'CZ', 'Czechia'],
    ['sweden', 'SE', 'Sweden'], ['egypt', 'EG', 'Egypt'], ['hungary', 'HU', 'Hungary'],
    ['russia', 'RU', 'Russia'], ['el salvador', 'SV', 'El Salvador'], ['brazil', 'BR', 'Brazil'],
    ['norway', 'NO', 'Norway'], ['netherlands', 'NL', 'Netherlands'], ['belgium', 'BE', 'Belgium'],
    ['spain', 'ES', 'Spain'], ['portugal', 'PT', 'Portugal'], ['austria', 'AT', 'Austria'],
    ['finland', 'FI', 'Finland'], ['india', 'IN', 'India'], ['japan', 'JP', 'Japan'],
    ['china', 'CN', 'China'], ['mexico', 'MX', 'Mexico'], ['argentina', 'AR', 'Argentina'],
    ['iceland', 'IS', 'Iceland'], ['greece', 'GR', 'Greece'], ['ukraine', 'UA', 'Ukraine'],
    ['croatia', 'HR', 'Croatia'], ['slovakia', 'SK', 'Slovakia'], ['slovenia', 'SI', 'Slovenia'],
    ['turkiye', 'TR', 'Turkiye'], ['turkey', 'TR', 'Turkey'],
    ['australie', 'AU', 'Australia'], ['new zeland', 'NZ', 'New Zealand'], ['scotlamd', 'gb-sct', 'Scotland'],
    ['papua new guinea', 'PG', 'Papua New Guinea', 'Flag_of_Papua_New_Guinea.svg'], ['cuba', 'CU', 'Cuba', 'Flag_of_Cuba.svg'],
    ['jamaica', 'JM', 'Jamaica', 'Flag_of_Jamaica.svg'], ['sudan', 'SD', 'Sudan', 'Flag_of_Sudan.svg'],
    ['armenia', 'AM', 'Armenia', 'Flag_of_Armenia.svg'], ['samoa', 'WS', 'Samoa', 'Flag_of_Samoa.svg'],
    ['puerto rico', 'PR', 'Puerto Rico', 'Flag_of_Puerto_Rico.svg'],
    ['palestine', 'PS', 'Palestine', 'Flag_of_Palestine.svg'], ['palistine', 'PS', 'Palestine', 'Flag_of_Palestine.svg'],
    ['tonga', 'TO', 'Tonga', 'Flag_of_Tonga.svg'], ['bolivia', 'BO', 'Bolivia', 'Flag_of_Bolivia.svg'],
    ['bermuda', 'BM', 'Bermuda', 'Flag_of_Bermuda.svg'], ['latvia', 'LV', 'Latvia', 'Flag_of_Latvia.svg'],
    // Listed after 'germany' so places naming both keep the German flag (equal-length ties keep array order).
    ['prussia', 'de-prussia', 'Prussia', 'Flag_of_Prussia_(1918–1933).svg'],
    ['preussen', 'de-prussia', 'Prussia', 'Flag_of_Prussia_(1918–1933).svg']
  ].sort((a, b) => b[0].length - a[0].length);
  const state = {
    mapMode: false, mapStats: null, directoryMatches: [], reportsMode: false, mediaLibraryMode: false, pedigreeMode: false, pedigreeZoom: 1,
    treeMaintenanceMode: false,
    people: new Map(), families: new Map(), sources: new Map(), selectedId: null,
    fileName: '', searchText: '', history: [], historyIndex: -1, zoom: 1, showSiblings: false,
    mediaIndex: null, mediaUrls: new Map(), mediaRelativePaths: new WeakMap(), folderMediaFiles: new Map(), mediaDirectoryHandle: null,
    rememberedMediaDirectoryHandle: null, mediaFolderPicked: false, mediaHelper: null,
    pendingUploadPersonId: null, pendingPortraitReplacement: null, pendingResearchPersonId: null,
    pendingPersonSummaryId: null,
    pendingLifeEvent: null,
    primaryMediaKey: '', primaryMedia: new Map(), additionalMedia: new Map(), mediaTypes: new Map(), primaryPersonId: '',
    birthCountryEdits: new Map(), birthCountrySuggestions: new Map(), geonamesLookup: null,
    gedcomRecords: [], gedcomDirty: false, gedcomText: '', sessionSaveQueue: Promise.resolve(),
    gedcomSource: '', gedcomFileHandle: null, gedcomBaseHash: '', gedcomSaving: false,
    gedcomSaveQueue: Promise.resolve(), gedcomPickerDeclined: false,
    directoryFilters: { birthCountry: '', deathCountry: '', occupationType: '', birthMin: null, birthMax: null, deathMin: null, deathMax: null },
    directoryYearBounds: { birth: null, death: null },
    expandedSurnames: new Set(), surnameFilter: new Set(),
    mediaLibraryCache: null,
    mediaLibraryCacheKey: '',
    mediaLibraryPage: 0,
    mediaLibrarySearchDebounce: 0,
    mediaFaceAnalysis: null,
    mediaFaceScanRunning: false,
    mediaLibrarySort: 'name-asc',
    mediaLibrarySelected: new Set(),
    mediaLibraryView: 'cards',
    mediaPersonFolders: new Map(),
    mediaOrganiseUidMap: new Map()
  };
  // ---------------------------------------------------------------------------
  // 2. Cached DOM elements
  // ---------------------------------------------------------------------------

  const elements = {
    fileInput: document.querySelector('#gedcomInput'), mediaInput: document.querySelector('#mediaInput'),
    mediaUploadInput: document.querySelector('#mediaUploadInput'), mediaButton: document.querySelector('#mediaButton'),
    updateAppButton: document.querySelector('#updateAppButton'),
    updateDialog: document.querySelector('#updateDialog'),
    updateDialogSummary: document.querySelector('#updateDialogSummary'),
    updateDialogNotes: document.querySelector('#updateDialogNotes'),
    installAppUpdate: document.querySelector('#installAppUpdate'),
    mediaFolderDialog: document.querySelector('#mediaFolderDialog'),
    linkExistingMediaFolder: document.querySelector('#linkExistingMediaFolder'),
    createMediaFolder: document.querySelector('#createMediaFolder'),
    personEditorDialog: document.querySelector('#personEditorDialog'),
    personEditorForm: document.querySelector('#personEditorForm'),
    personFieldsEditor: document.querySelector('#personFieldsEditor'),
    personEditorError: document.querySelector('#personEditorError'),
    addGedcomField: document.querySelector('#addGedcomFieldButton'),
    personSummaryDialog: document.querySelector('#personSummaryDialog'),
    personSummaryForm: document.querySelector('#personSummaryForm'),
    personSummaryGivenName: document.querySelector('#personSummaryGivenName'),
    personSummarySurname: document.querySelector('#personSummarySurname'),
    personSummarySex: document.querySelector('#personSummarySex'),
    personSummaryBirthDate: document.querySelector('#personSummaryBirthDate'),
    personSummaryBirthDatePicker: document.querySelector('#personSummaryBirthDatePicker'),
    personSummaryBirthPlace: document.querySelector('#personSummaryBirthPlace'),
    personSummaryDeathDate: document.querySelector('#personSummaryDeathDate'),
    personSummaryDeathDatePicker: document.querySelector('#personSummaryDeathDatePicker'),
    personSummaryDeathPlace: document.querySelector('#personSummaryDeathPlace'),
    personSummaryError: document.querySelector('#personSummaryError'),
    addRelativeDialog: document.querySelector('#addRelativeDialog'),
    addRelativeForm: document.querySelector('#addRelativeForm'),
    relativeType: document.querySelector('#relativeType'),
    relativeParentRole: document.querySelector('#relativeParentRole'),
    relativeParentRoleField: document.querySelector('#relativeParentRole').closest('.new-gedcom-field'),
    researchDialog: document.querySelector('#researchDialog'),
    newGedcomDialog: document.querySelector('#newGedcomDialog'),
    createGedcomForm: document.querySelector('#createGedcomForm'),
    clear: document.querySelector('#clearButton'), mapViewButton: document.querySelector('#mapViewButton'),
    reportsButton: document.querySelector('#reportsButton'), reportsView: document.querySelector('#reportsView'),
    treeMaintenanceView: document.querySelector('#treeMaintenanceView'),
    mediaLibraryButton: document.querySelector('#mediaLibraryButton'), mediaLibraryView: document.querySelector('#mediaLibraryView'),
    mediaLibraryContent: document.querySelector('#mediaLibraryContent'),
    mediaLibraryCardsButton: document.querySelector('#mediaLibraryCardsButton'), mediaLibraryTableButton: document.querySelector('#mediaLibraryTableButton'),
    reportsContent: document.querySelector('#reportsContent'), appShell: document.querySelector('.app-shell'),
    treeLabel: document.querySelector('#treeLabel'), mediaFolderLink: document.querySelector('#mediaFolderLink'), peopleCount: document.querySelector('#peopleCount'),
    visibleCount: document.querySelector('#visibleCount'), clearSurnameFilter: document.querySelector('#clearSurnameFilter'),
    search: document.querySelector('#peopleSearch'), peopleList: document.querySelector('#peopleList'),
    birthCountryFilter: document.querySelector('#birthCountryFilter'),
    deathCountryFilter: document.querySelector('#deathCountryFilter'),
    occupationTypeFilter: document.querySelector('#occupationTypeFilter'),
    birthYearMin: document.querySelector('#birthYearMin'), birthYearMax: document.querySelector('#birthYearMax'),
    deathYearMin: document.querySelector('#deathYearMin'), deathYearMax: document.querySelector('#deathYearMax'),
    birthYearLabel: document.querySelector('#birthYearLabel'), deathYearLabel: document.querySelector('#deathYearLabel'),
    loadStatus: document.querySelector('#loadStatus'), statusPip: document.querySelector('.status-pip'),
    title: document.querySelector('#focusTitle'), subtitle: document.querySelector('#focusSubtitle'),
    generationLabel: document.querySelector('#generationLabel'), graphSummary: document.querySelector('#graphSummary'),
    canvas: document.querySelector('#treeCanvas'), viewport: document.querySelector('#graphViewport'),
    showSiblings: document.querySelector('#showSiblingsInput'),
    details: document.querySelector('#detailsContent'), back: document.querySelector('#backButton'),
    forward: document.querySelector('#forwardButton'), zoomIn: document.querySelector('#zoomInButton'),
    zoomOut: document.querySelector('#zoomOutButton'), zoomLabel: document.querySelector('#zoomLabel'),
    toast: document.querySelector('#toast'),
    primaryPersonBar: document.querySelector('#primaryPersonBar'),
    primaryHomeButton: document.querySelector('#primaryHomeButton'),
    primaryPersonName: document.querySelector('#primaryPersonName'),
    printMapButton: document.querySelector('#printMapButton'),
    printFooter: document.querySelector('#printFooter')
  };
  let toastTimer = 0;

  // ---------------------------------------------------------------------------
  // 3. GEDCOM primitives (parsing, serialising, record helpers)
  // ---------------------------------------------------------------------------

  function splitXref(value) {
    return value ? value.replace(/^@|@$/g, '') : '';
  }

  // Opens a <dialog> as modal and moves focus to its quiet (cancel-style) button so
  // Enter/Space is safe and the dialog closes cleanly with keyboard navigation.
  function showModalFocused(dialog) {
    dialog.showModal();
    dialog.querySelector('.dialog-button-quiet')?.focus();
  }

  function normalizeDirectoryName(value) {
    return String(value || '').toLocaleLowerCase();
  }

  function createEvent(type, value = '') {
    return { type, value: cleanEventDisplayText(value), date: '', place: '', detail: '', notes: [], sources: [], mediaPaths: [], ordinal: -1 };
  }

  function cleanGedcomValue(value) {
    return String(value || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function cleanEventDisplayText(value) {
    const decodeEntities = (text) => text.replace(/&(#(?:x[\da-f]+|\d+)|amp|lt|gt|quot|apos|nbsp);/gi, (entity, value) => {
      const normalized = value.toLowerCase();
      if (normalized === 'amp') return '&';
      if (normalized === 'lt') return '<';
      if (normalized === 'gt') return '>';
      if (normalized === 'quot') return '"';
      if (normalized === 'apos') return "'";
      if (normalized === 'nbsp') return ' ';
      const codePoint = normalized.startsWith('#x')
        ? Number.parseInt(normalized.slice(2), 16)
        : Number.parseInt(normalized.slice(1), 10);
      return Number.isInteger(codePoint) && codePoint > 0 && codePoint <= 0x10ffff &&
        !(codePoint >= 0xd800 && codePoint <= 0xdfff)
        ? String.fromCodePoint(codePoint)
        : entity;
    });
    const decoded = decodeEntities(decodeEntities(String(value || '')));
    return decoded
      .replace(/<\?[^>]*\?>|<!--[\s\S]*?-->|<\/?[a-z][^>]*>/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function formatGedcomDate(value) {
    const [year, month, day] = value.split('-');
    const monthNames = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    return year && monthNames[Number(month) - 1] ? `${Number(day)} ${monthNames[Number(month) - 1]} ${year}` : '';
  }

  function datePickerValue(gedcomDate) {
    const value = String(gedcomDate || '').trim();
    const isoDate = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const gedcomDateMatch = value.match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/);
    let year;
    let month;
    let day;
    if (isoDate) {
      [, year, month, day] = isoDate;
    } else if (gedcomDateMatch) {
      const monthIndex = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
        .indexOf(gedcomDateMatch[2].toUpperCase());
      if (monthIndex < 0) return '';
      day = gedcomDateMatch[1].padStart(2, '0');
      month = String(monthIndex + 1).padStart(2, '0');
      year = gedcomDateMatch[3];
    } else {
      return '';
    }

    const date = new Date(0);
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCFullYear(Number(year), Number(month) - 1, Number(day));
    if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() !== Number(month) - 1 ||
        date.getUTCDate() !== Number(day)) return '';
    return `${year}-${month}-${day}`;
  }

  function enteredGedcomDate(value) {
    const text = String(value || '').replace(/[\r\n]+/g, ' ').trim();
    return datePickerValue(text) && /^\d{4}-\d{2}-\d{2}$/.test(text)
      ? formatGedcomDate(text) : text;
  }

  function splitGedcomRecords(text) {
    const records = [];
    let active = null;
    for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
      const start = line.match(/^0\s+(?:(@[^@]+@)\s+)?([A-Za-z0-9_]+)(?:\s+(.*))?$/);
      if (start) {
        if (active) records.push(active);
        active = { xref: splitXref(start[1]), tag: start[2].toUpperCase(), lines: [line] };
      } else if (active) {
        active.lines.push(line);
      }
    }
    if (active) records.push(active);
    return records;
  }

  function parseGedcomField(line) {
    const match = line.match(/^(\d+)\s+([A-Za-z0-9_]+)(?:\s+(.*))?$/);
    // Single place that knows the field shape shared by every consumer below.
    return match ? { level: Number(match[1]), tag: match[2].toUpperCase(), value: match[3] || '' } : null;
  }

  // Index of the first `n TAG` line at or after `from`. Line 0 of a record is the
  // header ("0 @X@ INDI"), so callers scanning record bodies start at 1.
  function gedcomLineIndexOf(lines, tag, level = 1, from = 1) {
    for (let index = from; index < lines.length; index++) {
      const field = parseGedcomField(lines[index]);
      if (field?.level === level && field.tag === tag) return index;
    }
    return -1;
  }

  function serializeGedcomRecords(records) {
    return `${records.flatMap((record) => record.lines).join('\r\n').replace(/\r?\n*$/, '')}\r\n`;
  }

  // Maps each top-level "0 @X@ OBJE" media record to its FILE paths, so "n OBJE @X@" pointers can be resolved.
  function mediaRecordFiles(records) {
    const files = new Map();
    for (const record of records) {
      if (record.tag !== 'OBJE' || !record.xref) continue;
      const paths = record.lines.slice(1).map(parseGedcomField)
        .filter((field) => field?.tag === 'FILE' && field.value.trim())
        .map((field) => field.value.trim());
      if (paths.length) files.set(record.xref, paths);
    }
    return files;
  }

  // ---------------------------------------------------------------------------
  // 4. Session persistence (IndexedDB)
  // ---------------------------------------------------------------------------

  function getActiveSessionId() {
    let sessionId = sessionStorage.getItem('kinship-atlas-session-id');
    if (!sessionId) {
      sessionId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      sessionStorage.setItem('kinship-atlas-session-id', sessionId);
    }
    return sessionId;
  }

  function openSessionDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('kinship-atlas-session', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('sessions');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function readActiveSession() {
    const database = await openSessionDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction('sessions', 'readonly').objectStore('sessions').get(getActiveSessionId());
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  }

  async function writeActiveSession(session) {
    const database = await openSessionDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('sessions', 'readwrite');
      transaction.objectStore('sessions').put(session, getActiveSessionId());
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('Session write aborted.'));
    });
  }

  async function persistActiveSession() {
    if (!state.fileName || !state.gedcomText) return;
    const snapshot = {
      fileName: state.fileName,
      gedcomText: state.gedcomText,
      gedcomDirty: state.gedcomDirty,
      gedcomSource: state.gedcomSource,
      gedcomBaseHash: state.gedcomBaseHash,
      gedcomFileHandle: state.gedcomFileHandle,
      primaryMediaKey: state.primaryMediaKey,
      selectedId: state.selectedId,
      mediaDirectoryHandle: state.mediaDirectoryHandle
    };
    state.sessionSaveQueue = state.sessionSaveQueue.catch(() => {}).then(() => writeActiveSession(snapshot));
    try {
      await state.sessionSaveQueue;
    } catch {
      showToast('This browser could not retain the current session. Keep the GEDCOM saved to a file.');
    }
  }

  async function clearActiveSession() {
    const sessionId = sessionStorage.getItem('kinship-atlas-session-id');
    sessionStorage.removeItem('kinship-atlas-session-id');
    if (!sessionId) return;
    await state.sessionSaveQueue.catch(() => {});
    try {
      const database = await openSessionDatabase();
      await new Promise((resolve, reject) => {
        const transaction = database.transaction('sessions', 'readwrite');
        transaction.objectStore('sessions').delete(sessionId);
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
      });
    } catch {
      showToast('The saved browser session could not be cleared.');
    }
    state.sessionSaveQueue = Promise.resolve();
  }

  // ---------------------------------------------------------------------------
  // 5. GEDCOM parsing
  // ---------------------------------------------------------------------------

  function parseGedcom(text) {
    const people = new Map();
    const families = new Map();
    const sources = new Map();
    const gedcomRecords = splitGedcomRecords(text);
    const individualRecords = new Map(gedcomRecords.filter((entry) => entry.tag === 'INDI').map((entry) => [entry.xref, entry]));
    const mediaFiles = mediaRecordFiles(gedcomRecords);
    let record = null;
    let activeEvent = null;
    let activeName = null;
    // The life event whose level-1 block is being read; media anywhere inside it (including its source citations) is linked to it.
    let mediaEvent = null;

    function addMediaPaths(tag, value) {
      const pointer = tag === 'OBJE' ? splitXref(value) : '';
      const paths = tag === 'FILE' ? [value.trim()] : (pointer && mediaFiles.get(pointer)) || [];
      for (const path of paths) {
        if (!path) continue;
        if (record.mediaPaths) record.mediaPaths.push(path);
        if (mediaEvent) mediaEvent.mediaPaths.push(path);
      }
    }

    function finishRecord() {
      if (!record) return;
      for (const lifeEvent of [...(record.events || []), record.marriage, record.divorce]) {
        if (lifeEvent) lifeEvent.mediaPaths = [...new Set(lifeEvent.mediaPaths)];
      }
      if (record.type === 'INDI') {
        const rawName = record.rawName || '';
        const parsedSurname = (rawName.match(/\/([^/]+)\//) || [])[1] || '';
        const fallbackName = rawName.replaceAll('/', '').replace(/\s+/g, ' ').trim();
        const maidenName = record.nameEntries.find((entry) => ['BIRTH', 'MAIDEN'].includes(entry.type))?.value.replaceAll('/', '').replace(/\s+/g, ' ').trim() || '';
        const surname = record.surname || parsedSurname;
        let fallbackGivenName = (rawName.split('/')[0] || '').trim();
        if (!rawName.includes('/') && surname && fallbackGivenName.toLocaleLowerCase().endsWith(surname.toLocaleLowerCase())) {
          fallbackGivenName = fallbackGivenName.slice(0, -surname.length).trim();
        }
        const givenName = record.givenName || fallbackGivenName;
        const name = [givenName, surname]
          .filter(Boolean).join(' ').replace(/\s+/g, ' ').trim() || fallbackName || record.id;
        const rawRecord = individualRecords.get(record.id);
        people.set(record.id, {
          id: record.id, name, givenName, surname, sex: record.sex, maidenName,
          parentFamilyIds: record.parentFamilyIds, spouseFamilyIds: record.spouseFamilyIds,
          events: record.events, sourceIds: [...new Set(record.sourceIds)],
          mediaPaths: [...new Set(record.mediaPaths)],
          fields: (rawRecord?.lines.slice(1) || []).map(parseGedcomField).filter(Boolean)
        });
      } else if (record.type === 'FAM') {
        families.set(record.id, {
          id: record.id, husbandId: record.husbandId, wifeId: record.wifeId,
          childIds: [...new Set(record.childIds)],           marriage: record.marriage, divorce: record.divorce,
          sourceIds: [...new Set(record.sourceIds)]
        });
      } else if (record.type === 'SOUR') {
        sources.set(record.id, { id: record.id, title: record.title || '', author: record.author || '' });
      }
      record = null;
      activeEvent = null;
      activeName = null;
      mediaEvent = null;
    }

    const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
    for (const rawLine of lines) {
      if (!rawLine.trim()) continue;
      const match = rawLine.match(/^(\d+)\s+(?:(@[^@]+@)\s+)?([A-Za-z0-9_]+)(?:\s+(.*))?$/);
      if (!match) continue;
      const level = Number(match[1]);
      const xref = splitXref(match[2]);
      const tag = match[3].toUpperCase();
      const value = match[4] || '';

      if (level === 0) {
        finishRecord();
        if (!xref || !['INDI', 'FAM', 'SOUR'].includes(tag)) continue;
        if (tag === 'INDI') {
          record = { id: xref, type: tag, rawName: '', givenName: '', surname: '', sex: '', nameEntries: [], parentFamilyIds: [], spouseFamilyIds: [], events: [], sourceIds: [], mediaPaths: [] };
        } else if (tag === 'FAM') {
          record = { id: xref, type: tag, husbandId: '', wifeId: '', childIds: [], marriage: null, sourceIds: [] };
        } else {
          record = { id: xref, type: tag, title: '', author: '' };
        }
        continue;
      }
      if (!record) continue;

      if (record.type === 'INDI') {
        if (level === 1) mediaEvent = null;
        if (level === 1 && tag !== 'NAME') activeName = null;
        if (level === 1 && eventTags.has(tag)) {
          activeEvent = createEvent(tag, value);
          activeEvent.ordinal = record.events.length;
          record.events.push(activeEvent);
          mediaEvent = activeEvent;
          continue;
        }
        if (level === 1 && tag === 'OCCU') {
          activeEvent = createEvent('OCCU', value);
          activeEvent.ordinal = record.events.length;
          record.events.push(activeEvent);
          mediaEvent = activeEvent;
          continue;
        }
        if (level === 1 && tag === 'NAME') {
          const entry = { value, type: '' };
          record.nameEntries.push(entry);
          if (!record.rawName) record.rawName = value;
          activeName = entry;
          activeEvent = null;
          continue;
        }
        if (level === 1 && tag === 'SEX') { record.sex = value; activeEvent = null; continue; }
        if (level === 1 && tag === 'FAMC') { record.parentFamilyIds.push(splitXref(value)); activeEvent = null; continue; }
        if (level === 1 && tag === 'FAMS') { record.spouseFamilyIds.push(splitXref(value)); activeEvent = null; continue; }
        if (level === 1 && tag !== 'SOUR' && tag !== 'NOTE') activeEvent = null;
        if (activeName && level === 2 && tag === 'TYPE') { activeName.type = value.trim().toUpperCase(); continue; }
        if (tag === 'GIVN' && level === 2) {
          if (!activeName || activeName === record.nameEntries[0]) record.givenName = value;
          continue;
        }
        if (tag === 'SURN' && level === 2) {
          if (!activeName || activeName === record.nameEntries[0]) record.surname = value;
          continue;
        }
        if (tag === 'FILE' && level >= 2) { addMediaPaths(tag, value); continue; }
        if (tag === 'OBJE' && splitXref(value)) { addMediaPaths(tag, value); continue; }
        if (tag === 'SOUR') {
          const sourceId = splitXref(value);
          if (sourceId) {
            record.sourceIds.push(sourceId);
            if (activeEvent && level >= 2) activeEvent.sources.push(sourceId);
          }
          continue;
        }
        if (activeEvent && level >= 2) {
          if (tag === 'DATE') activeEvent.date = cleanEventDisplayText(value);
          else if (tag === 'PLAC') activeEvent.place = cleanEventDisplayText(value);
          else if (tag === 'LATI' && level >= 3) activeEvent.lat = parseGedcomCoordinate(value) ?? undefined;
          else if (tag === 'LONG' && level >= 3) activeEvent.lon = parseGedcomCoordinate(value) ?? undefined;
          else if (tag === 'TYPE') activeEvent.detail = cleanEventDisplayText(value);
          else if (tag === 'NOTE' || tag === 'CONT') activeEvent.notes.push(cleanEventDisplayText(value));
        }
      } else if (record.type === 'FAM') {
        if (level === 1) mediaEvent = null;
        if (level === 1 && tag === 'MARR') {
          record.marriage = createEvent('MARR');
          activeEvent = record.marriage;
          mediaEvent = activeEvent;
          continue;
        }
        if (level === 1 && tag === 'DIV') {
          record.divorce = createEvent('DIV');
          activeEvent = record.divorce;
          mediaEvent = activeEvent;
          continue;
        }
        // Family-level media is only kept when it belongs to a marriage or divorce event.
        if (mediaEvent && ((tag === 'FILE' && level >= 2) || (tag === 'OBJE' && splitXref(value)))) { addMediaPaths(tag, value); continue; }
        if (level === 1 && tag === 'HUSB') { record.husbandId = splitXref(value); activeEvent = null; continue; }
        if (level === 1 && tag === 'WIFE') { record.wifeId = splitXref(value); activeEvent = null; continue; }
        if (level === 1 && tag === 'CHIL') { record.childIds.push(splitXref(value)); activeEvent = null; continue; }
        if (level === 1 && tag !== 'SOUR' && tag !== 'NOTE') activeEvent = null;
        if (tag === 'SOUR') {
          const sourceId = splitXref(value);
          if (sourceId) {
            record.sourceIds.push(sourceId);
            if (activeEvent && level >= 2) activeEvent.sources.push(sourceId);
          }
          continue;
        }
        if (activeEvent && level >= 2) {
          if (tag === 'DATE') activeEvent.date = cleanEventDisplayText(value);
          else if (tag === 'PLAC') activeEvent.place = cleanEventDisplayText(value);
          else if (tag === 'TYPE' && level === 2 && activeEvent === record.marriage) activeEvent.detail = cleanEventDisplayText(value);
          else if (tag === 'NOTE' || tag === 'CONT') activeEvent.notes.push(cleanEventDisplayText(value));
        }
      } else if (record.type === 'SOUR') {
        if (level === 1 && tag === 'TITL') record.title = cleanEventDisplayText(value);
        else if (level === 1 && tag === 'AUTH') record.author = cleanEventDisplayText(value);
      }
    }
    finishRecord();
    if (!people.size) throw new Error('No individual records were found in this file.');
    // Some files record a child only as "1 CHIL" inside the FAM record and omit
    // the matching "1 FAMC" on the person (and likewise for spouses and FAMS).
    // Link those back so parents, spouses and the pedigree view see them.
    for (const family of families.values()) {
      for (const childId of family.childIds) {
        const child = people.get(childId);
        if (child && !child.parentFamilyIds.includes(family.id)) child.parentFamilyIds.push(family.id);
      }
      for (const spouseId of [family.husbandId, family.wifeId]) {
        const spouse = spouseId && people.get(spouseId);
        if (spouse && !spouse.spouseFamilyIds.includes(family.id)) spouse.spouseFamilyIds.push(family.id);
      }
    }
    return { people, families, sources, gedcomRecords };
  }

  // ---------------------------------------------------------------------------
  // 6. Kinship graph and relationship terms
  // ---------------------------------------------------------------------------

  function personName(id) {
    return state.people.get(id)?.name || 'Unknown person';
  }

  function parentsOf(personId) {
    const person = state.people.get(personId);
    if (!person) return [];
    const ids = new Set();
    for (const familyId of person.parentFamilyIds) {
      const family = state.families.get(familyId);
      if (!family) continue;
      for (const parentId of [family.husbandId, family.wifeId]) {
        if (parentId && parentId !== personId && state.people.has(parentId)) ids.add(parentId);
      }
    }
    return [...ids];
  }

  function partnersOf(personId) {
    const person = state.people.get(personId);
    if (!person) return [];
    const partners = new Map();
    for (const familyId of person.spouseFamilyIds) {
      const family = state.families.get(familyId);
      if (!family) continue;
      const partnerId = family.husbandId === personId ? family.wifeId : family.husbandId;
      if (partnerId && state.people.has(partnerId)) partners.set(partnerId, family);
    }
    // Some trees record the partnership on only one side (FAMS on one INDI,
    // HUSB/WIFE in the FAM). Scan the family records too so partners are found
    // even when this person's own INDI lacks the FAMS line.
    for (const family of state.families.values()) {
      if (family.husbandId !== personId && family.wifeId !== personId) continue;
      const partnerId = family.husbandId === personId ? family.wifeId : family.husbandId;
      if (partnerId && state.people.has(partnerId) && !partners.has(partnerId)) partners.set(partnerId, family);
    }
    return [...partners.entries()].map(([id, family]) => ({ id, family }));
  }

  function childrenOf(personId) {
    const person = state.people.get(personId);
    if (!person) return [];
    const children = new Set();
    for (const familyId of person.spouseFamilyIds) {
      const family = state.families.get(familyId);
      if (family) family.childIds.forEach((id) => { if (state.people.has(id)) children.add(id); });
    }
    return [...children];
  }

  // Built from FAM records directly so links still count when only one side records them (CHIL without FAMC, etc.).
  function kinshipGraph() {
    const graph = { parents: new Map(), children: new Map(), partners: new Map() };
    const link = (map, from, to) => {
      if (!map.has(from)) map.set(from, new Set());
      map.get(from).add(to);
    };
    for (const family of state.families.values()) {
      const couple = [family.husbandId, family.wifeId].filter((id) => id && state.people.has(id));
      if (couple.length === 2 && couple[0] !== couple[1]) {
        link(graph.partners, couple[0], couple[1]);
        link(graph.partners, couple[1], couple[0]);
      }
      for (const childId of family.childIds) {
        if (!state.people.has(childId)) continue;
        for (const parentId of couple) {
          if (parentId === childId) continue;
          link(graph.parents, childId, parentId);
          link(graph.children, parentId, childId);
        }
      }
    }
    return graph;
  }

  function ancestorDepths(graph, personId) {
    const depths = new Map([[personId, 0]]);
    const queue = [personId];
    for (let index = 0; index < queue.length; index += 1) {
      const current = queue[index];
      for (const parentId of graph.parents.get(current) || []) {
        if (depths.has(parentId)) continue;
        depths.set(parentId, depths.get(current) + 1);
        queue.push(parentId);
      }
    }
    return depths;
  }

  // up = generations from fromId to the closest common ancestor; down = generations from toId to it.
  function bloodRelation(graph, fromId, toId) {
    const fromDepths = ancestorDepths(graph, fromId);
    const toDepths = ancestorDepths(graph, toId);
    let best = null;
    for (const [ancestorId, up] of fromDepths) {
      const down = toDepths.get(ancestorId);
      if (down === undefined) continue;
      if (!best || up + down < best.up + best.down) best = { up, down, ancestors: [ancestorId] };
      else if (up === best.up && down === best.down) best.ancestors.push(ancestorId);
    }
    if (best && best.up === 1 && best.down === 1) {
      // Only call siblings "half" when both have two recorded parents, so missing data is not mistaken for a half relationship.
      best.half = best.ancestors.length === 1 && (graph.parents.get(fromId)?.size || 0) >= 2 && (graph.parents.get(toId)?.size || 0) >= 2;
    }
    return best;
  }

  function genderedTerm(sex, male, female, neutral) {
    return sex === 'M' ? male : sex === 'F' ? female : neutral;
  }

  function ordinalNumber(value) {
    const suffix = value % 100 >= 11 && value % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[value % 10] || 'th';
    return `${value}${suffix}`;
  }

  function bloodTerm(up, down, sex, half = false) {
    const term = (male, female, neutral) => genderedTerm(sex, male, female, neutral);
    const greats = (count) => count <= 0 ? '' : count <= 2 ? 'great-'.repeat(count) : `${count}× great-`;
    if (!up) return down === 1 ? term('son', 'daughter', 'child') : `${greats(down - 2)}grand${term('son', 'daughter', 'child')}`;
    if (!down) return up === 1 ? term('father', 'mother', 'parent') : `${greats(up - 2)}grand${term('father', 'mother', 'parent')}`;
    if (up === 1 && down === 1) return `${half ? 'half-' : ''}${term('brother', 'sister', 'sibling')}`;
    if (up === 1) return `${greats(down - 2)}${term('nephew', 'niece', 'niece/nephew')}`;
    if (down === 1) return `${greats(up - 2)}${term('uncle', 'aunt', 'aunt/uncle')}`;
    const removed = Math.abs(up - down);
    const removedText = !removed ? '' : removed === 1 ? ' once removed' : removed === 2 ? ' twice removed' : ` ${removed} times removed`;
    return `${ordinalNumber(Math.min(up, down) - 1)} cousin${removedText}`;
  }

  function affinalTerm(match, sex) {
    const { rel, side } = match;
    const term = (male, female, neutral) => genderedTerm(sex, male, female, neutral);
    if (side === 'primary') {
      // The person is a blood relative of the primary person's partner.
      if (rel.up === 1 && rel.down === 0) return term('father-in-law', 'mother-in-law', 'parent-in-law');
      if (rel.up === 1 && rel.down === 1) return term('brother-in-law', 'sister-in-law', 'sibling-in-law');
      if (rel.up === 0 && rel.down === 1) return term('stepson', 'stepdaughter', 'stepchild');
      if (rel.up === 0 && rel.down === 2) return term('step-grandson', 'step-granddaughter', 'step-grandchild');
      return `spouse/partner's ${bloodTerm(rel.up, rel.down, sex, rel.half)}`;
    }
    // The person is the partner of one of the primary person's blood relatives.
    const relativeSex = state.people.get(match.via)?.sex;
    if (rel.up === 1 && rel.down === 0) return term('stepfather', 'stepmother', 'step-parent');
    if (rel.up === 1 && rel.down === 1) return term('brother-in-law', 'sister-in-law', 'sibling-in-law');
    if (rel.up === 0 && rel.down === 1) return term('son-in-law', 'daughter-in-law', 'child-in-law');
    if (rel.up === 0 && rel.down === 2) return term('grandson-in-law', 'granddaughter-in-law', 'grandchild-in-law');
    if (rel.up >= 2 && rel.down === 1) return `${bloodTerm(rel.up, 1, sex)} by marriage`;
    return `${bloodTerm(rel.up, rel.down, relativeSex, rel.half)}'s spouse/partner`;
  }

  function describeKinship(graph, primaryId, personId) {
    const person = state.people.get(personId);
    const blood = bloodRelation(graph, primaryId, personId);
    if (blood) {
      return {
        kind: 'blood', term: bloodTerm(blood.up, blood.down, person.sex, blood.half),
        ancestors: blood.up && blood.down ? blood.ancestors : []
      };
    }
    if (graph.partners.get(primaryId)?.has(personId)) {
      return { kind: 'partner', term: genderedTerm(person.sex, 'husband/partner', 'wife/partner', 'spouse/partner') };
    }
    let best = null;
    const consider = (rel, via, side) => {
      if (rel && (!best || rel.up + rel.down < best.rel.up + best.rel.down)) best = { rel, via, side };
    };
    for (const partnerId of graph.partners.get(primaryId) || []) consider(bloodRelation(graph, partnerId, personId), partnerId, 'primary');
    for (const partnerId of graph.partners.get(personId) || []) consider(bloodRelation(graph, primaryId, partnerId), partnerId, 'person');
    if (best) return { kind: 'affinal', term: affinalTerm(best, person.sex), via: best.via };
    return { kind: 'distant' };
  }

  function kinshipPath(graph, fromId, toId) {
    const previous = new Map([[fromId, null]]);
    const queue = [fromId];
    for (let index = 0; index < queue.length && !previous.has(toId); index += 1) {
      const current = queue[index];
      for (const [type, links] of [['parent', graph.parents], ['child', graph.children], ['partner', graph.partners]]) {
        for (const nextId of links.get(current) || []) {
          if (previous.has(nextId)) continue;
          previous.set(nextId, { from: current, type });
          queue.push(nextId);
        }
      }
    }
    if (!previous.has(toId)) return null;
    const steps = [];
    for (let id = toId; id !== fromId; id = previous.get(id).from) steps.unshift({ id, type: previous.get(id).type });
    return steps;
  }

  function siblingFamiliesOf(personId) {
    const person = state.people.get(personId);
    const siblings = new Map();
    if (!person) return siblings;
    const parentFamilyIds = new Set(person.parentFamilyIds);
    const parentIds = new Set();
    for (const familyId of parentFamilyIds) {
      const family = state.families.get(familyId);
      for (const id of [family?.husbandId, family?.wifeId]) {
        if (id && state.people.has(id)) parentIds.add(id);
      }
    }
    for (const family of state.families.values()) {
      if (!parentFamilyIds.has(family.id)
        && ![family.husbandId, family.wifeId].some((id) => parentIds.has(id))) continue;
      for (const id of family.childIds) {
        if (id !== personId && state.people.has(id) && !siblings.has(id)) siblings.set(id, family.id);
      }
    }
    return siblings;
  }

  function siblingsOf(personId) {
    return [...siblingFamiliesOf(personId).keys()];
  }

  function generationLevels(startId, direction, depth) {
    const levels = new Map();
    let current = new Set([startId]);
    for (let distance = 1; distance <= depth; distance += 1) {
      const next = new Set();
      for (const id of current) {
        const related = direction === 'up' ? parentsOf(id) : childrenOf(id);
        related.forEach((relatedId) => next.add(relatedId));
      }
      if (!next.size) break;
      levels.set(direction === 'up' ? -distance : distance, next);
      current = next;
    }
    return levels;
  }

  function yearFrom(date) {
    const match = (date || '').match(/(?:^|\s)(\d{4})(?:$|\s)/);
    return match ? match[1] : '';
  }

  function lifespan(person) {
    const birth = person.events.find((event) => event.type === 'BIRT')?.date || '';
    const death = person.events.find((event) => event.type === 'DEAT')?.date || '';
    const start = yearFrom(birth);
    const end = yearFrom(death);
    if (start && end) return `${start} — ${end}`;
    if (start) return `b. ${start}`;
    if (end) return `d. ${end}`;
    return 'Dates not recorded';
  }

  function isRecordedDeceased(person) {
    return Boolean(person?.events.some((event) => event.type === 'DEAT' && (event.date || event.place || event.value)));
  }
  // ---------------------------------------------------------------------------
  // 7. Search Public Records (multi-provider external lookups)
  // ---------------------------------------------------------------------------

  // Providers themselves live in public-records.js; this layer owns only the UI.
  const PUBLIC_RECORD_PROVIDER_NAMES = {
    openArchives: 'Open Archives',
    wikitree: 'WikiTree',
    europeana: 'Europeana',
    dpla: 'DPLA',
    internetArchive: 'Internet Archive',
    findAGrave: 'Find a Grave'
  };
  // Manual-search fallbacks shown in each provider card's empty state.
  const PUBLIC_RECORD_HOME_LINKS = {
    openArchives: 'https://www.openarchieven.nl/',
    wikitree: 'https://www.wikitree.com/wiki/Special:SearchPerson',
    europeana: 'https://www.europeana.eu/en',
    dpla: 'https://dp.la/',
    internetArchive: 'https://archive.org/',
    findAGrave: 'https://www.findagrave.com/memorial/search'
  };

  function publicRecordPersonDates(person) {
    const birth = yearFrom(person.events.find((event) => event.type === 'BIRT')?.date);
    const death = yearFrom(person.events.find((event) => event.type === 'DEAT')?.date);
    return birth || death ? `${birth || '?'}\u2013${death || '?'}` : '';
  }

  function setSearchIndicator(button, status) {
    const indicator = button?.nextElementSibling;
    if (!indicator?.classList.contains('public-record-search-indicator')) return;
    indicator.classList.remove('is-results', 'is-empty', 'is-searching');
    indicator.textContent = '';
    indicator.removeAttribute('aria-label');
    indicator.removeAttribute('title');
    if (status === 'results') {
      indicator.classList.add('is-results');
      indicator.textContent = '✓';
      indicator.setAttribute('aria-label', 'Results found');
      indicator.title = 'Results found';
    } else if (status === 'empty') {
      indicator.classList.add('is-empty');
      indicator.textContent = '✕';
      indicator.setAttribute('aria-label', 'No results found');
      indicator.title = 'No results found';
    } else if (status === 'searching') {
      indicator.classList.add('is-searching');
      indicator.textContent = '…';
      indicator.setAttribute('aria-label', 'Searching');
    }
  }

  function setProviderStatus(card, status, message = '') {
    const statusEl = card.querySelector('.public-record-status');
    const list = card.querySelector('.public-record-results');
    const searchButton = card.querySelector('[data-provider-search]');
    setSearchIndicator(searchButton, status === 'results' || status === 'empty' || status === 'searching' ? status : '');
    statusEl.classList.remove('is-ready', 'is-searching', 'is-results', 'is-empty', 'is-error');
    statusEl.classList.add(`is-${status}`);
    if (status === 'searching') {
      statusEl.replaceChildren();
      const spinner = document.createElement('span');
      spinner.className = 'public-record-spinner';
      spinner.setAttribute('aria-hidden', 'true');
      statusEl.append(spinner, document.createTextNode(' Searching…'));
    } else if (status === 'results') statusEl.textContent = message || 'Results found';
    else if (status === 'empty') {
      statusEl.replaceChildren();
      statusEl.append(document.createTextNode('No results found '));
      const providerId = card.dataset.providerId;
      const fallbackUrl = PUBLIC_RECORD_HOME_LINKS[providerId];
      if (fallbackUrl) {
        const link = document.createElement('a');
        link.href = fallbackUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = `Search ${PUBLIC_RECORD_PROVIDER_NAMES[providerId] || providerId} manually`;
        statusEl.append(link);
      }
    }
    else if (status === 'error') statusEl.textContent = `Unable to retrieve results from this service.${message ? ` ${message}` : ''}`;
    else statusEl.textContent = 'Ready';
    list.replaceChildren();
  }

  function renderPublicRecordResults(card, results) {
    const list = card.querySelector('.public-record-results');
    for (const result of results) {
      const item = document.createElement('div');
      item.className = 'public-record-item';
      const title = document.createElement('div');
      title.className = 'public-record-item-title';
      title.textContent = result.title;
      const provider = document.createElement('div');
      provider.className = 'public-record-item-provider';
      provider.textContent = result.service;
      const description = document.createElement('div');
      description.className = 'public-record-item-description';
      if (result.description) description.textContent = result.description;
      const link = document.createElement('a');
      link.className = 'public-record-item-link';
      const check = window.KinshipPublicRecords.validateExternalUrl(result.url);
      if (check.isValid) {
        link.href = check.normalizedUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = 'View Source';
        link.setAttribute('aria-label', `View source on ${result.service}: ${result.title}`);
      } else {
        // No valid source URL (e.g. isShownAt missing): plain text instead of a
        // link that would silently resolve to the page itself.
        const span = document.createElement('span');
        span.className = 'public-record-item-link';
        span.textContent = 'Source record URL unavailable';
        item.append(title, provider, description, span);
        list.append(item);
        continue;
      }
      item.append(title, provider, description, link);
      list.append(item);
    }
  }

  function buildPublicRecordCards() {
    const providers = window.KinshipPublicRecords.PROVIDERS;
    const host = document.querySelector('#publicRecordsProviders');
    host.replaceChildren();
    for (const provider of providers) {
      const card = document.createElement('div');
      card.className = 'public-record-card';
      card.dataset.providerId = provider.id;
      const head = document.createElement('div');
      head.className = 'public-record-head';
      const name = document.createElement('div');
      name.className = 'public-record-name';
      name.textContent = provider.name;
      const note = document.createElement('div');
      note.className = 'public-record-note';
      note.textContent = provider.note;
      const searchButton = makeButton('Search', 'research-button public-record-search');
      searchButton.dataset.providerSearch = provider.id;
      searchButton.title = `Search ${provider.name} for this person`;
      const searchRow = document.createElement('div');
      searchRow.className = 'public-record-search-row';
      const searchIndicator = document.createElement('span');
      searchIndicator.className = 'public-record-search-indicator';
      searchIndicator.setAttribute('aria-live', 'polite');
      searchIndicator.setAttribute('aria-hidden', 'true');
      searchRow.append(searchButton, searchIndicator);
      head.append(name, note, searchRow);
      const status = document.createElement('div');
      status.className = 'public-record-status is-ready';
      status.setAttribute('role', 'status');
      status.textContent = 'Ready';
      const list = document.createElement('div');
      list.className = 'public-record-results';
      card.append(head, status, list);
      host.append(card);
    }
  }

  // One provider at a time; the modal streams results as each finishes.
  async function searchOneProvider(providerId) {
    const provider = window.KinshipPublicRecords.PROVIDERS.find((entry) => entry.id === providerId);
    const card = document.querySelector(`.public-record-card[data-provider-id="${providerId}"]`);
    if (!provider || !card) return;
    const person = state.people.get(state.pendingResearchPersonId);
    if (!person) return null;
    setProviderStatus(card, 'searching');
    const outcome = await window.KinshipPublicRecords.runProvider(provider, person);
    if (outcome.status === 'results' && outcome.results.length > 0) {
      setProviderStatus(card, 'results', `${outcome.results.length} result${outcome.results.length === 1 ? '' : 's'} found`);
      renderPublicRecordResults(card, outcome.results);
    } else if (outcome.status === 'empty' || outcome.status === 'results') {
      setProviderStatus(card, 'empty');
      outcome.status = 'empty';
    } else {
      setProviderStatus(card, 'error', outcome.errorMessage);
    }
    return outcome;
  }

  async function searchAllProviders() {
    const button = document.querySelector('#searchAllPublicRecords');
    setSearchIndicator(button, 'searching');
    const outcomes = await Promise.all(window.KinshipPublicRecords.PROVIDERS.map((provider) => searchOneProvider(provider.id)));
    const hasResults = outcomes.some((outcome) => outcome?.status === 'results' && outcome.results.length > 0);
    setSearchIndicator(button, hasResults ? 'results' : 'empty');
  }

  // Retained name: the search helpers still reference a normalised snapshot.
  function buildWikiTreeQuery(person) {
    return window.KinshipPublicRecords.normalisePerson(person);
  }

  // Opens the modal for a person: renders the provider cards fresh, resets all
  // statuses to Ready and shows the person's name and lifespan in the header.
  function openPublicRecordsDialog(person) {
    if (!person) return;
    state.pendingResearchPersonId = person.id;
    const nameEl = document.querySelector('#publicRecordsPersonName');
    const datesEl = document.querySelector('#publicRecordsPersonDates');
    if (nameEl) nameEl.textContent = person.name;
    if (datesEl) datesEl.textContent = publicRecordPersonDates(person);
    buildPublicRecordCards();
    const dialog = elements.researchDialog;
    if (dialog.open) return;
    dialog.showModal();
  }


  function countryFlagForPlace(place) {
    const normalized = ` ${String(place || '').toLocaleLowerCase().replace(/\u00df/g, 'ss').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;
    const match = countryFlagAliases.find(([alias]) => normalized.includes(` ${alias} `));
    if (!match) return null;
    const [, code, country, file = `${code.toLocaleLowerCase()}.svg`] = match;
    return { code: code.toLocaleLowerCase(), country, file };
  }

  function initials(name) {
    return (name || '?').trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase();
  }

  function sortedPeople(ids) {
    return [...new Set(ids)].map((id) => state.people.get(id)).filter(Boolean)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }

  function makeButton(text, className = '') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = text;
    return button;
  }

  function showToast(message) {
    elements.toast.textContent = message;
    elements.toast.classList.add('visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => elements.toast.classList.remove('visible'), 4200);
  }

  // ---------------------------------------------------------------------------
  // 8. Media handling (index, storage, resolution)
  // ---------------------------------------------------------------------------

  function normalizeMediaPath(path) {
    return String(path || '').trim().replace(/^['"]|['"]$/g, '').replaceAll('\\', '/').replace(/\/+/g, '/').toLocaleLowerCase();
  }

  function resolveMediaFile(path) {
    if (!state.mediaIndex) return null;
    const segments = normalizeMediaPath(path).split('/').filter(Boolean);
    const candidates = state.mediaIndex.byName.get(segments.at(-1)) || [];
    if (candidates.length === 1) return candidates[0];

    let bestFile = null;
    let bestScore = 0;
    let tied = false;
    for (const file of candidates) {
      const fileSegments = normalizeMediaPath(state.mediaRelativePaths.get(file) || file.webkitRelativePath || file.name).split('/').filter(Boolean);
      let score = 0;
      while (score < segments.length && score < fileSegments.length && segments.at(-1 - score) === fileSegments.at(-1 - score)) score += 1;
      // An exact relative path (e.g. a new upload at the media folder root) wins over same-named files in subfolders.
      if (score === segments.length && score === fileSegments.length) return file;
      if (score > bestScore) {
        bestFile = file;
        bestScore = score;
        tied = false;
      } else if (score > 0 && score === bestScore) {
        tied = true;
      }
    }
    return bestScore && !tied ? bestFile : null;
  }

  // True for a file the browser can draw as a picture. TIF/TIFF are supported
  // attachments but no browser decodes them, so they are shown with a type icon
  // instead of a broken <img>.
  function isImageFile(file) {
    if (!file) return false;
    if (attachmentKind(file.name) === 'image') return isRenderableImage(file.name);
    return file.type.startsWith('image/') || /^image\/(jpeg|png|gif|webp|bmp)$/i.test(file.type || '');
  }

  // True for any supported attachment file object, whatever its type.
  function isAttachmentFile(file) {
    return Boolean(file) && (isSupportedAttachment(file.name) || isImageFile(file) || attachmentKind(file.type) !== '');
  }

  // A media item's address, with a version of its own, so a file that moved or
  // was replaced is fetched again rather than served from the browser's cache.
  function versionedMediaUrl(url, file) {
    if (!url) return url;
    const version = file && (file.size || file.lastModified) ? `${file.size}-${file.lastModified}` : '';
    if (!version || /[?&]v=/.test(url)) return url;
    return `${url}${url.includes('?') ? '&' : '?'}v=${version}`;
  }

  function mediaUrl(file) {
    if (file.kinshipUrl) return versionedMediaUrl(file.kinshipUrl, file);
    if (!state.mediaUrls.has(file)) state.mediaUrls.set(file, URL.createObjectURL(file));
    return state.mediaUrls.get(file);
  }

  // --- Small thumbnails for the media library -------------------------------
  // Scans are often several megabytes; decoding the full image for a 220px
  // preview is what makes the library slow to scroll. Each image is decoded
  // once, downscaled on an offscreen canvas, and the small result is cached as
  // a blob URL keyed by name+size, so re-renders and re-scrolls are instant.
  const mediaThumbnailCache = new Map(); // key -> blob URL
  const mediaThumbnailPending = new Map(); // key -> Promise<blob URL>
  const MEDIA_THUMB_EDGE = 240;

  function mediaThumbnailKey(file) {
    return `${file.name}:${file.size || 0}`;
  }

  function mediaThumbnailUrl(file) {
    return mediaThumbnailCache.get(mediaThumbnailKey(file)) || null;
  }

  // Returns a URL for a downscaled thumbnail, or null while it is being made
  // (the caller keeps showing the full image until a later render swaps it in).
  function requestMediaThumbnail(file) {
    const key = mediaThumbnailKey(file);
    const cached = mediaThumbnailCache.get(key);
    if (cached) return cached;
    let pending = mediaThumbnailPending.get(key);
    if (pending) return null;
    // Only the helper/launcher files have a fetchable URL; a picked File is
    // readable directly.
    const sourceUrl = mediaUrl(file);
    pending = (async () => {
      try {
        let blob;
        if (file.kinshipUrl) blob = await (await fetch(sourceUrl)).blob();
        else blob = file;
        if (!globalThis.createImageBitmap) throw new Error('no createImageBitmap');
        const bitmap = await createImageBitmap(blob, { resizeWidth: MEDIA_THUMB_EDGE, resizeQuality: 'medium' });
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, MEDIA_THUMB_EDGE / Math.max(bitmap.width, bitmap.height || 1));
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();
        const thumbBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.8));
        if (!thumbBlob) throw new Error('thumbnail encode failed');
        const url = URL.createObjectURL(thumbBlob);
        mediaThumbnailCache.set(key, url);
        return url;
      } catch {
        // No thumbnail (unsupported type or API): fall back to the full image.
        mediaThumbnailCache.set(key, sourceUrl);
        return sourceUrl;
      } finally {
        mediaThumbnailPending.delete(key);
      }
    })();
    mediaThumbnailPending.set(key, pending);
    return null;
  }

  // A thumbnail is ready when the cache holds a URL for the file (the request
  // path stores the fallback URL too, so this settles one way or the other).
  function mediaThumbnailReady(file) {
    return mediaThumbnailCache.has(mediaThumbnailKey(file));
  }

  // Files that left the media folder (moved by "Organise media files" or deleted
  // as duplicates) drop out of the index when the folder is re-read, because the
  // index is rebuilt only from the files that are there now.
  function pruneMediaIndex(byName, relativePaths) {
    state.mediaIndex = { byName };
    state.mediaRelativePaths = relativePaths;
  }

  function releaseMediaUrls() {
    for (const url of state.mediaUrls.values()) URL.revokeObjectURL(url);
    state.mediaUrls.clear();
  }

  async function primaryMediaStorageKey(file, text) {
    try {
      if (globalThis.crypto?.subtle) {
        const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
        const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
        return `kinship-atlas:primary-media:v1:${hash}`;
      }
    } catch { }
    let hash = 2166136261;
    for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
    return `kinship-atlas:primary-media:v1:${file.name}:${file.size}:${(hash >>> 0).toString(16)}`;
  }

  function mediaPathsForPerson(personId) {
    const person = state.people.get(personId);
    if (!person) return [];
    const paths = [...person.mediaPaths];
    const familyIds = new Set([...person.parentFamilyIds, ...person.spouseFamilyIds]);
    for (const familyId of familyIds) {
      const family = state.families.get(familyId);
      if (!family) continue;
      for (const event of [family.marriage, family.divorce]) paths.push(...(event?.mediaPaths || []));
    }
    return [...new Set(paths)];
  }

  // Chooses the photo shown as a person's hero image when none has been picked in
  // this app yet: an image inside the person's own media folder, preferring one
  // classified as Portrait, then any image linked to the person. Only files
  // linked to the person are returned, so a hero image always has a link it can
  // fall back on when the person's media is replaced.
  function heroImageForPerson(person) {
    if (!person || !state.mediaIndex) return '';
    const folderName = mediaPersonFolderName(person.id).toLocaleLowerCase();
    const linked = [...new Set(mediaPathsForPerson(person.id))];
    let best = '';
    let bestRank = 0;
    for (const path of linked) {
      const file = resolveMediaFile(path);
      if (!file || !isImageFile(file)) continue;
      const inOwnFolder = String(state.mediaRelativePaths.get(file) || '').split('/')[0].toLocaleLowerCase() === folderName;
      const portrait = state.mediaTypes.get(normalizeMediaPath(path)) === 'portrait';
      const rank = (inOwnFolder ? 2 : 0) + (portrait ? 1 : 0);
      if (rank > bestRank) {
        best = path;
        bestRank = rank;
      }
    }
    return best;
  }

  // True when the hero image picked for a person is no longer one of their linked files.
  function heroImageIsStale(personId) {
    const current = state.primaryMedia.get(personId);
    if (!current) return false;
    return !state.mediaIndex || !mediaPathsForPerson(personId).includes(current);
  }

  function loadPrimaryMedia(storageKey, people) {
    const primaryMedia = new Map();
    try {
      const saved = readSelection(storageKey) || {};
      for (const [personId, path] of Object.entries(saved)) {
        if (typeof path === 'string' && people.has(personId) && mediaPathsForPerson(personId).includes(path)) primaryMedia.set(personId, path);
      }
    } catch { }
    return primaryMedia;
  }

  function savePrimaryMedia() {
    if (!state.primaryMediaKey) return false;
    return storeSelection(state.primaryMediaKey, Object.fromEntries(state.primaryMedia));
  }

  function loadAdditionalMedia(storageKey, people) {
    const additionalMedia = new Map();
    try {
      const saved = readSelection(`${storageKey}:additional-media:v1`) || {};
      for (const [personId, paths] of Object.entries(saved)) {
        const person = people.get(personId);
        if (!person || !Array.isArray(paths)) continue;
        // Person-folder links ("Person [I72]/photo.png") are kept as well as
        // bare names: uploads through the local helper are saved in the
        // person's own folder, so the link needs the folder to be found again.
        const validPaths = [...new Set(paths.filter((path) => typeof path === 'string' && path.trim()))];
        if (!validPaths.length) continue;
        additionalMedia.set(personId, validPaths);
        for (const path of validPaths) if (!person.mediaPaths.includes(path)) person.mediaPaths.push(path);
      }
    } catch { }
    return additionalMedia;
  }

  function saveAdditionalMedia() {
    if (!state.primaryMediaKey) return false;
    return storeSelection(`${state.primaryMediaKey}:additional-media:v1`, Object.fromEntries(state.additionalMedia));
  }

  const mediaTypeOptions = [
    ['birth', 'Birth'], ['building-house', 'Building / house'], ['census', 'Census'],
    ['certificate', 'Certificate'], ['death', 'Death'], ['directory', 'Directory'],
    ['document', 'Document'], ['electoral-roll', 'Electoral roll'], ['family-photo', 'Family photo'],
    ['letter', 'Letter'], ['map-plan', 'Map / plan'], ['military-records', 'Military records'],
    ['newspaper', 'Newspaper'], ['other', 'Other'], ['petition', 'Petition'], ['portrait', 'Portrait'],
    ['unclassified', 'Unclassified'],
    ['wedding', 'Wedding'], ['will-probate', 'Will / Probate']
  ];
  const mediaTypeStorageKey = (storageKey) => `kinship-atlas:media-types:v1:${storageKey}`;
  const mediaFaceAnalysisKey = (storageKey) => `kinship-atlas:media-face-analysis:v2:${storageKey}`;

  // Face-scan cache, keyed by media path. Only new or changed files are scanned.
  // Card images and face scans are keyed by the GEDCOM hash, which only exists
  // after saving. Until then they live under the file name, so a freshly opened
  // media folder's selections are carried over once the key appears.
  function adoptUnsavedMediaSelections() {
    if (!state.primaryMediaKey) return;
    const unsavedKey = `kinship-atlas:primary-media:v1:${state.fileName}`;
    const legacyTypes = readSelection(mediaTypeStorageKey(unsavedKey));
    if (legacyTypes && typeof legacyTypes === 'object') {
      for (const [key, value] of Object.entries(legacyTypes)) {
        if (!state.mediaTypes.has(key)) state.mediaTypes.set(key, value);
      }
    }
    const legacyFaces = readSelection(mediaFaceAnalysisKey(unsavedKey));
    if (legacyFaces?.images && !state.mediaFaceAnalysis) state.mediaFaceAnalysis = legacyFaces;
  }

  function loadMediaFaceAnalysis() {
    if (!state.primaryMediaKey) return { version: 1, images: {} };
    const saved = readSelection(mediaFaceAnalysisKey(state.primaryMediaKey));
    return saved && saved.version === 2 && saved.images && typeof saved.images === 'object'
      ? saved
      : { version: 2, images: {} };
  }

  function saveMediaFaceAnalysis() {
    const analysis = state.mediaFaceAnalysis;
    if (!analysis || !state.primaryMediaKey) return false;
    const saved = storeSelection(mediaFaceAnalysisKey(state.primaryMediaKey), analysis);
    syncSelectionsToHelper();
    return saved;
  }

  // Shared "Classify" dropdown used by the person record's attached media and
  // the life-event media list, so both write the same media-type store as the
  // Media page. The key is always the normalised path, exactly what the Media
  // Library stores its classifications under, so a classification applied in
  // one place shows up in the other even when the GEDCOM spells the path
  // differently (an old install's absolute path, backslashes, capital letters).
  function mediaClassifyControl(mediaKey, label) {
    const key = normalizeMediaPath(mediaKey);
    const wrapper = document.createElement('label');
    wrapper.className = 'media-classify';
    wrapper.textContent = 'Classify';
    const select = document.createElement('select');
    select.dataset.mediaTypeKey = key;
    select.dataset.mediaTypeRawKey = mediaKey;
    select.setAttribute('aria-label', `Classify ${label}`);
    const current = state.mediaTypes.get(key)
      || state.mediaTypes.get(mediaKey)
      // A classification recorded under an earlier path spelling (the tree was
      // moved, or a duplicate person folder was merged away) still applies.
      || state.mediaTypes.get(`g:/tree-app/primary media library/${state.mediaHelper?.folder || ''}/${key}`.replace(/\/+/, '/'))
      || state.mediaTypes.get([...state.mediaTypes.keys()].find((stored) => stored.endsWith('/' + key) || key.endsWith('/' + stored)) || '')
      || 'unclassified';
    for (const [value, text] of mediaTypeOptions) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = text;
      option.selected = value === current;
      select.append(option);
    }
    select.addEventListener('change', () => {
      // Store under the normalised key, and drop any earlier alias so the two
      // spellings can never disagree.
      for (const stored of [...state.mediaTypes.keys()]) {
        if (stored === key) continue;
        const storedName = stored.split('/').pop();
        if (storedName === key.split('/').pop()) state.mediaTypes.delete(stored);
      }
      state.mediaTypes.set(key, select.value);
      if (!saveMediaTypes()) showToast('Classification saved for this tab only; browser storage is unavailable.');
    });
    wrapper.append(select);
    return wrapper;
  }

  function loadMediaTypes(storageKey) {
    const types = new Map();
    try {
      const saved = readSelection(mediaTypeStorageKey(storageKey)) || {};
      const validTypes = new Set(mediaTypeOptions.map(([value]) => value));
      for (const [path, type] of Object.entries(saved)) {
        if (typeof path !== 'string' || !validTypes.has(type)) continue;
        // A relative path (the Media Library's own key spelling) is kept as it
        // is; an absolute or backslashed spelling from an earlier install is
        // normalised, so both screens read one entry per file.
        if (/^([a-z]:[\\/]|\\\\|\/\/|file:)/i.test(path)) {
          const key = normalizeMediaPath(path);
          if (key && !types.has(key)) types.set(key, type);
        } else if (!types.has(path)) types.set(path, type);
      }
    } catch { }
    return types;
  }

  function saveMediaTypes() {
    if (!state.primaryMediaKey) return false;
    return storeSelection(mediaTypeStorageKey(state.primaryMediaKey), Object.fromEntries(state.mediaTypes));
  }

  // Card image, extra media and primary person choices live in localStorage, which is tied to the exact
  // origin (http://127.0.0.1:<port>) and browser. The local helper mirrors them to kinship-selections.json
  // beside the app so they survive moving or copying the app folder and switching browsers.
  const selectionKeyPrefixes = [
    'kinship-atlas:primary-media:v1:', 'kinship-atlas:primary-person:v1:',
    'kinship-atlas:media-types:v1:', 'kinship-atlas:hero-frame:'
  ];
  let helperSelections = null;
  const loadedSelectionKeys = new Set();
  let selectionSyncQueue = Promise.resolve(true);

  // ---------------------------------------------------------------------------
  // 9. Selections and per-tree storage keys
  // ---------------------------------------------------------------------------

  function readSelection(key) {
    if (!helperSelections) return JSON.parse(localStorage.getItem(key) || 'null');
    if (!loadedSelectionKeys.has(key)) {
      try {
        const raw = localStorage.getItem(key);
        if (raw !== null) {
          const local = JSON.parse(raw);
          if (local === null || (typeof local === 'object' && !Array.isArray(local))) {
            helperSelections[key] = local === null || key.startsWith('kinship-atlas:primary-person:v1:')
              ? local : { ...helperSelections[key], ...local };
          }
        }
      } catch {
        console.warn('Browser selection could not be read; using the selections file.');
      }
      loadedSelectionKeys.add(key);
    }
    return helperSelections[key] ?? null;
  }

  function storeSelection(key, value) {
    let browserSaved = false;
    try {
      localStorage.setItem(key, JSON.stringify(value));
      browserSaved = true;
    } catch {
      if (!helperSelections) console.warn('Browser storage could not save the selection.');
    }
    if (helperSelections) {
      helperSelections[key] = value;
      loadedSelectionKeys.add(key);
      syncSelectionsToHelper();
      return true;
    }
    return browserSaved;
  }

  function syncSelectionsToHelper() {
    if (!state.mediaHelper || !helperSelections || !/^https?:$/.test(location.protocol)) return selectionSyncQueue;
    selectionSyncQueue = selectionSyncQueue.then(async () => {
      try {
        const response = await fetch('/api/selections', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ app: 'Kinship Atlas', version: 1, selections: helperSelections })
        });
        if (!response.ok) throw new Error(`Helper returned HTTP ${response.status}.`);
        return true;
      } catch (error) {
        console.error('Selection file save failed.', error);
        showToast('Card images and media preferences could not be saved to kinship-selections.json. Keep this tab open and try again before closing or copying the app.');
        return false;
      }
    });
    return selectionSyncQueue;
  }

  async function loadHelperSelections() {
    if (!state.mediaHelper) return;
    let saved;
    try {
      const response = await fetch('/kinship-selections.json', { cache: 'no-store' });
      if (response.status === 404) saved = {};
      else {
        if (!response.ok) throw new Error(`Helper returned HTTP ${response.status}.`);
        saved = (await response.json())?.selections;
        if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Invalid selections file.');
      }
    } catch (error) {
      console.error('Selection file load failed.', error);
      showToast('kinship-selections.json could not be read. Its contents will not be overwritten. Check the file before changing media preferences.');
      return;
    }
    helperSelections = Object.fromEntries(Object.entries(saved).filter(([key, value]) =>
      selectionKeyPrefixes.some((prefix) => key.startsWith(prefix)) && (value === null || (typeof value === 'object' && !Array.isArray(value)))));
    // Read browser entries only for trees that are opened, not every historical GEDCOM revision.
    loadedSelectionKeys.clear();
  }

  function moveMediaSelections(newKey) {
    const oldKey = state.primaryMediaKey;
    const entries = [
      [oldKey, newKey, Object.fromEntries(state.primaryMedia)],
      [`${oldKey}:additional-media:v1`, `${newKey}:additional-media:v1`, Object.fromEntries(state.additionalMedia)],
      [mediaTypeStorageKey(oldKey), mediaTypeStorageKey(newKey), Object.fromEntries(state.mediaTypes)]
    ];
    let browserSaved = false;
    const originals = new Map();
    try {
      for (const [old, next] of entries) {
        originals.set(old, localStorage.getItem(old));
        originals.set(next, localStorage.getItem(next));
      }
      for (const [old] of entries) localStorage.removeItem(old);
      for (const [, next, value] of entries) localStorage.setItem(next, JSON.stringify(value));
      browserSaved = true;
    } catch {
      try {
        for (const key of originals.keys()) localStorage.removeItem(key);
        for (const [key, value] of originals) if (value !== null) localStorage.setItem(key, value);
      } catch {
        console.error('Browser selections could not be restored after storage filled up.');
      }
    }
    if (helperSelections) {
      for (const [old, next, value] of entries) {
        delete helperSelections[old];
        helperSelections[next] = value;
        loadedSelectionKeys.add(next);
      }
    }
    if (!browserSaved && !helperSelections) {
      showToast('The GEDCOM was saved, but browser storage is full. Media preferences could not be linked to the saved version. Keep this tab open and use the local helper to save them.');
      return false;
    }
    state.primaryMediaKey = newKey;
    syncSelectionsToHelper();
    return true;
  }

  function addFileToMediaIndex(file, relativePath) {
    if (!state.mediaIndex) state.mediaIndex = { byName: new Map() };
    state.mediaRelativePaths.set(file, relativePath);
    // Index the bare name and the relative path, so a file saved in a person's
    // folder is found both as "<folder>/<file>" and by its file name.
    for (const key of new Set([file.name, relativePath])) {
      const normalized = normalizeMediaPath(key);
      if (!normalized) continue;
      if (!state.mediaIndex.byName.has(normalized)) state.mediaIndex.byName.set(normalized, []);
      state.mediaIndex.byName.get(normalized).push(file);
    }
  }

  function indexMediaDirectory(directoryHandle) {
    const byName = new Map();
    const relativePaths = new WeakMap();
    async function visit(directory, prefix = '') {
      for await (const [name, entry] of directory.entries()) {
        const path = prefix ? `${prefix}/${name}` : name;
        if (entry.kind === 'directory') {
          await visit(entry, path);
          continue;
        }
        const file = await entry.getFile();
        relativePaths.set(file, path);
        // Primary card images are resolved by bare file name, so index the name
        // as well as the relative path (e.g. "portraits/portrait.jpg").
        for (const key of new Set([file.name, path])) {
          const normalized = normalizeMediaPath(key);
          if (!byName.has(normalized)) byName.set(normalized, []);
          byName.get(normalized).push(file);
        }
      }
    }
    return visit(directoryHandle).then(() => {
      pruneMediaIndex(byName, relativePaths);
      state.mediaLibraryCache = null;
    });
  }

  async function restoreMediaDirectoryHandle(directoryHandle) {
    if (!directoryHandle) return false;
    try {
      const permission = await directoryHandle.queryPermission({ mode: 'readwrite' });
      if (permission !== 'granted') {
        state.rememberedMediaDirectoryHandle = directoryHandle;
        syncMediaButton();
        return false;
      }
      state.mediaDirectoryHandle = directoryHandle;
      state.rememberedMediaDirectoryHandle = null;
      syncMediaButton();
      await indexMediaDirectory(directoryHandle);
      await ensurePersonMediaFolders({ quiet: true });
      render();
      return true;
    } catch {
      state.mediaDirectoryHandle = null;
      state.rememberedMediaDirectoryHandle = directoryHandle;
      syncMediaButton();
      return false;
    }
  }

  async function uniqueMediaFileName(directoryHandle, fileName) {
    const extensionIndex = fileName.lastIndexOf('.');
    const baseName = extensionIndex > 0 ? fileName.slice(0, extensionIndex) : fileName;
    const extension = extensionIndex > 0 ? fileName.slice(extensionIndex) : '';
    for (let suffix = 0; suffix < 10000; suffix += 1) {
      const candidate = suffix ? `${baseName} (${suffix + 1})${extension}` : fileName;
      try {
        await directoryHandle.getFileHandle(candidate);
      } catch (error) {
        if (error.name === 'NotFoundError' || error.name === 'TypeMismatchError') return candidate;
        throw error;
      }
    }
    throw new Error('Could not find an unused filename for this media item.');
  }

  // The person folder a file sits in, relative to the media folder ("" at its root).
  function mediaRelativeFolder(file) {
    const segments = String(state.mediaRelativePaths.get(file) || '').split('/').filter(Boolean);
    return segments.length > 1 ? segments.slice(0, -1).join('/') : '';
  }

  function mediaFolderName() {
    const baseName = state.fileName.replace(/\.[^.]+$/, '').trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').replace(/[. ]+$/, '');
    return `${baseName || 'Family Tree'}_Media`;
  }

  // Every person gets their own folder inside the media folder, named the way the
  // Primary Media Library names its person folders: "Given Surname (1800-1900) [I12]".
  // Years are left out when neither birth nor death is recorded.
  function mediaPersonFolderName(personId) {
    const person = state.people.get(personId);
    if (!person) return '';
    const birthYear = person.events.find((event) => event.type === 'BIRT')?.date?.match(/\d{4}/)?.[0] || '';
    const deathYear = person.events.find((event) => event.type === 'DEAT')?.date?.match(/\d{4}/)?.[0] || '';
    const years = birthYear || deathYear ? ` (${birthYear || 'unknown'}-${deathYear || 'unknown'})` : '';
    const base = `${person.name || person.id}${years} [${person.id}]`.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim().replace(/[. ]+$/, '');
    return base.slice(0, 150).replace(/[. ]+$/, '');
  }

  // Returns the person's folder inside the given directory, creating it when missing.
  async function mediaPersonDirectory(directoryHandle, personId) {
    const name = mediaPersonFolderName(personId);
    if (!name) throw new Error('No person folder name could be made.');
    return directoryHandle.getDirectoryHandle(name, { create: true });
  }

  // The person whose folder a file belongs to: one folder in the media folder
  // named after the person, then one linked person, preferring the owner when
  // a file is linked to several people.
  function mediaFolderOwnerId(path) {
    const file = resolveMediaFile(path);
    if (!file) return '';
    const segments = String(state.mediaRelativePaths.get(file) || '').split('/').filter(Boolean);
    if (segments.length === 2) {
      const folderName = segments[0].toLocaleLowerCase();
      for (const person of state.people.values()) {
        if (mediaPersonFolderName(person.id).toLocaleLowerCase() === folderName) return person.id;
      }
    }
    for (const person of state.people.values()) {
      if (person.mediaPaths.some((item) => resolveMediaFile(item) === file)) return person.id;
    }
    for (const family of state.families.values()) {
      for (const event of [family.marriage, family.divorce]) {
        if (!event?.mediaPaths.some((item) => resolveMediaFile(item) === file)) continue;
        if (state.people.has(family.husbandId)) return family.husbandId;
        if (state.people.has(family.wifeId)) return family.wifeId;
      }
    }
    return '';
  }

  // Makes sure every person has their folder in the media folder. With quiet set
  // (the check run when a folder or GEDCOM is opened) the result is not announced.
  async function ensurePersonMediaFolders({ quiet = false } = {}) {
    const directoryHandle = state.mediaDirectoryHandle;
    if (!directoryHandle || !state.people.size) return 0;
    let created = 0;
    try {
      for (const personId of state.people.keys()) {
        const name = mediaPersonFolderName(personId);
        if (!name || state.mediaPersonFolders.get(name)) continue;
        try {
          await directoryHandle.getDirectoryHandle(name);
        } catch {
          await directoryHandle.getDirectoryHandle(name, { create: true });
          created += 1;
        }
        state.mediaPersonFolders.set(name, true);
      }
    } catch (error) {
      console.warn('Person media folders could not be checked.', error);
      state.mediaPersonFolders.clear();
      if (!quiet) showToast('Some person folders could not be created in the media folder.');
      return created;
    }
    if (created && !quiet) showToast(`Created ${created} person folder${created === 1 ? '' : 's'} in the media folder.`);
    return created;
  }

  function syncMediaButton() {
    const hasFolder = Boolean(state.mediaDirectoryHandle || state.rememberedMediaDirectoryHandle || state.mediaFolderPicked);
    const helperDefault = !hasFolder && state.mediaHelper;
    setButtonContent(elements.mediaButton, 'folder', helperDefault || hasFolder ? 'Change media folder' : 'Select Media Folder');
    elements.mediaButton.title = helperDefault ? `Photos and PDFs are saved to "${state.mediaHelper.folder}" inside Primary Media Library. Click to choose a different folder.` : '';
    elements.mediaButton.classList.toggle('media-button-needed', !hasFolder && !state.mediaHelper);
  }

  async function chooseMediaDirectory(createNew = false) {
    if (typeof window.showDirectoryPicker !== 'function') {
      showToast('Saving to a folder requires a browser with local directory access, such as Edge or Chrome.');
      return;
    }
    try {
      const selectedDirectory = await window.showDirectoryPicker({ mode: 'readwrite' });
      const directoryHandle = createNew
        ? await selectedDirectory.getDirectoryHandle(mediaFolderName(), { create: true })
        : selectedDirectory;
      state.mediaDirectoryHandle = directoryHandle;
      state.rememberedMediaDirectoryHandle = null;
      syncMediaButton();
      await indexMediaDirectory(directoryHandle);
      await ensurePersonMediaFolders({ quiet: true });
      render();
      await persistActiveSession();
      showToast(createNew ? `Media folder ready: ${mediaFolderName()}.` : 'Media folder selected for this tab.');
    } catch (error) {
      if (error.name !== 'AbortError') showToast('The media folder could not be opened for writing.');
    }
  }

  function showMediaFolderDialog() {
    if (state.rememberedMediaDirectoryHandle?.requestPermission) {
      const handle = state.rememberedMediaDirectoryHandle;
      handle.requestPermission({ mode: 'readwrite' }).then(async (permission) => {
        if (permission !== 'granted') {
          document.querySelector('#newMediaFolderName').textContent = mediaFolderName();
          elements.mediaFolderDialog.showModal();
          return;
        }
        state.mediaDirectoryHandle = handle;
        state.rememberedMediaDirectoryHandle = null;
        syncMediaButton();
        await indexMediaDirectory(handle);
        await ensurePersonMediaFolders({ quiet: true });
        render();
        await persistActiveSession();
        showToast('Media folder access restored.');
      }).catch(() => {
        document.querySelector('#newMediaFolderName').textContent = mediaFolderName();
        elements.mediaFolderDialog.showModal();
      });
      return;
    }
    if (typeof window.showDirectoryPicker !== 'function') {
      elements.mediaInput.click();
      return;
    }
    document.querySelector('#newMediaFolderName').textContent = mediaFolderName();
    elements.mediaFolderDialog.showModal();
  }

  async function probeMediaHelper() {
    if (!/^https?:$/.test(location.protocol)) return;
    try {
      const response = await fetch('/api/media-info', { cache: 'no-store' });
      const info = response.ok ? await response.json() : null;
      state.mediaHelper = info?.available ? {
        folder: info.folder, deletePaths: info.deletePaths === true,
        personFolders: info.personFolders === true, organiseMedia: info.organiseMedia === true,
        findDuplicates: info.findDuplicates === true, reveal: info.reveal === true,
      readsPrimaryGedcom: info.readsPrimaryGedcom === true,
        mediaPath: typeof info.mediaPath === 'string' ? info.mediaPath : '',
        gedcomPath: typeof info.gedcomPath === 'string' ? info.gedcomPath : '',
        saveGedcom: info.saveGedcom === true, gedcomName: typeof info.gedcom === 'string' ? info.gedcom : ''
      } : null;
      if (state.mediaHelper) syncMediaFolderLink();
    } catch {
      state.mediaHelper = null;
    }
  }

  // Uploads one file to the chosen folder with the helper. With a person id the
  // file is written into that person's own folder and the folder is returned, so
  // the link records the folder as well as the file name.
  async function uploadToMediaHelper(file, personId) {
    const response = await fetch('/api/media', {
      method: 'POST',
      headers: {
        'X-File-Name': encodeURIComponent(file.name), 'Content-Type': 'application/octet-stream',
        'X-Media-Folder': encodeURIComponent(personId ? mediaPersonFolderName(personId) : '')
      },
      body: file
    });
    if (!response.ok) throw new Error('Upload failed.');
    const saved = await response.json();
    return { name: saved.name, folder: typeof saved.folder === 'string' ? saved.folder : '' };
  }

  async function loadHelperMedia() {
    if (!state.mediaHelper || state.mediaDirectoryHandle) return;
    const names = new Set();
    for (const paths of state.additionalMedia.values()) paths.forEach((name) => names.add(name));
    let loaded = false;
    for (const name of names) {
      if (resolveMediaFile(name)) continue;
      try {
        const response = await fetch(`/media/${encodeURIComponent(name)}`);
        if (!response.ok) continue;
        const blob = await response.blob();
        const helperFile = new File([blob], name, { type: blob.type });
        helperMediaFiles.add(helperFile);
        addFileToMediaIndex(helperFile, name);
        loaded = true;
      } catch {
        // The link stays; the file is picked up when the media folder is selected.
      }
    }
    if (loaded) render();
  }

  // Shows "Media Folder" beside the page source in the top bar whenever the
  // media folder's real location is known. Clicking it opens File Explorer there.
  function syncMediaFolderLink() {
    const link = elements.mediaFolderLink;
    if (!link) return;
    const location = state.mediaHelper?.mediaPath || '';
    link.hidden = !location;
    link.disabled = !location;
    if (location) link.title = `Open this tree's media folder in File Explorer: ${location}`;
    else link.removeAttribute('title');
  }

  // Opens File Explorer at the media folder itself (not a person's folder
  // inside it). A picked folder cannot be revealed from the page, so the local
  // helper does it whenever it serves the tree.
  async function openMediaFolderInExplorer() {
    if (state.mediaHelper?.reveal) {
      try {
        const response = await fetch('/api/reveal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: '' }) });
        if (!response.ok) throw new Error('not found');
      } catch {
        showToast('File Explorer could not be opened. Kinship Atlas.exe starts it, so it needs to be running.');
      }
      return;
    }
    if (state.mediaDirectoryHandle) {
      openMediaFolderInTab('');
      return;
    }
    showToast('Choose the media folder in this menu first to open it.');
  }

  if (elements.mediaFolderLink) elements.mediaFolderLink.addEventListener('click', openMediaFolderInExplorer);

  function mediaSaveMode() {
    if (state.mediaDirectoryHandle) return 'folder';
    if (state.mediaHelper) return 'helper';
    return typeof window.showDirectoryPicker === 'function' ? 'none' : 'unsupported';
  }

  // Every supported attachment type can be stored (images, PDFs and documents).
  function isSupportedMediaFile(file) {
    return Boolean(file) && (isSupportedAttachment(file.name) || attachmentKind(file.type) !== '');
  }

  // Writes one file into the person's own folder in the selected media folder (or
  // through the local helper) and returns the path to reference. The file lives in
  // that folder only once, so the reference is "<person folder>/<file>".
  async function storeMediaFile(file, mode, directoryHandle, personId) {
    if (mode === 'folder') {
      const personDirectory = await mediaPersonDirectory(directoryHandle, personId);
      const fileName = await uniqueMediaFileName(personDirectory, file.name);
      const fileHandle = await personDirectory.getFileHandle(fileName, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(file);
      await writable.close();
      const reference = `${personDirectory.name}/${fileName}`;
      addFileToMediaIndex(await fileHandle.getFile(), reference);
      return reference;
    }
    if (mode === 'helper') {
      const saved = await uploadToMediaHelper(file, personId);
      const helperFile = new File([file], saved.name, { type: file.type });
      helperMediaFiles.add(helperFile);
      const reference = saved.folder ? `${saved.folder}/${saved.name}` : saved.name;
      addFileToMediaIndex(helperFile, reference);
      return reference;
    }
    throw new Error('No media folder is available.');
  }

  async function saveUploadedMedia(files) {
    const portraitPersonId = state.pendingPortraitReplacement;
    const replacePortrait = Boolean(portraitPersonId);
    const person = state.people.get(portraitPersonId || state.pendingUploadPersonId);
    const directoryHandle = state.mediaDirectoryHandle;
    const mode = mediaSaveMode();
    state.pendingUploadPersonId = null;
    state.pendingPortraitReplacement = null;
    elements.mediaUploadInput.value = '';
    if (!person) return;
    if (mode === 'none' || mode === 'unsupported') {
      showToast('Choose a writable media folder or run the local helper before uploading media.');
      return;
    }

    let savedCount = 0;
    let failedCount = 0;
    const addedPaths = new Set();
    for (const file of (replacePortrait ? files.slice(0, 1) : files)) {
      if (replacePortrait ? !isImageFile(file) : !isSupportedMediaFile(file)) {
        failedCount += 1;
        continue;
      }
      try {
        const mediaPath = await storeMediaFile(file, mode, directoryHandle, person.id);
        addedPaths.add(mediaPath);
        if (!person.mediaPaths.includes(mediaPath)) person.mediaPaths.push(mediaPath);
        const paths = state.additionalMedia.get(person.id) || [];
        if (!paths.includes(mediaPath)) paths.push(mediaPath);
        state.additionalMedia.set(person.id, paths);
        if (replacePortrait) {
          state.primaryMedia.set(person.id, mediaPath);
          state.mediaTypes.set(mediaPath, 'portrait');
        }
        savedCount += 1;
      } catch (error) {
        console.warn('A media file could not be saved.', error);
        failedCount += 1;
      }
    }

    if (savedCount) {
      // New files are appended after the "Show more" cut-off, so expand the list and highlight them.
      if (state.selectedId === person.id) {
        expandedMediaPersonId = person.id;
        justAddedMedia = { personId: person.id, paths: addedPaths };
      }
      render();
      if (replacePortrait) {
        const selectedHeroImage = elements.details.querySelector('.detail-monogram-photo');
        if (selectedHeroImage) selectedHeroImage.title = 'Click to reframe this photo';
      }
      justAddedMedia = null;
      elements.details.querySelector('.is-just-added')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      const linked = saveAdditionalMedia();
      const primarySaved = replacePortrait ? savePrimaryMedia() : true;
      const typesSaved = replacePortrait ? saveMediaTypes() : true;
      await persistActiveSession();
      const linkStatus = linked && primarySaved && typesSaved ? 'Person links and portrait selection saved in this browser.' : 'Some media preferences will last only for this tab because browser storage is unavailable.';
      const destination = mode === 'folder'
        ? `saved to ${person.name}'s folder in the media folder`
        : `saved to ${person.name}'s folder in the helper's media folder (${state.mediaHelper.folder})`;
      showToast(replacePortrait
        ? `${savedCount} replacement portrait saved and set as the hero image. It was attached to ${person.name} and classified as Portrait. ${destination}. ${linkStatus}${failedCount ? ` ${failedCount} item${failedCount === 1 ? '' : 's'} could not be saved.` : ''}`
        : `${savedCount} media item${savedCount === 1 ? '' : 's'} ${destination}. ${linkStatus}${failedCount ? ` ${failedCount} item${failedCount === 1 ? '' : 's'} could not be saved.` : ''}`);
    } else if (failedCount) {
      render();
      showToast(`${failedCount} item${failedCount === 1 ? '' : 's'} could not be saved. Choose an image or PDF and try again.`);
    }
  }

  function primaryImageFor(person) {
    const preferredPath = state.primaryMedia.get(person.id);
    if (preferredPath) {
      const file = resolveMediaFile(preferredPath);
      if (file && isImageFile(file)) return { path: preferredPath, file };
    }
    for (const path of mediaPathsForPerson(person.id)) {
      const file = resolveMediaFile(path);
      if (file && isImageFile(file)) return { path, file };
    }
    return null;
  }

  let pendingUnlink = null;
  const helperMediaFiles = new WeakSet();

  // Removes matching FILE lines and OBJE pointers within lines[from, to); returns the number removed.
  // An embedded OBJE left with no other files is removed whole so no empty OBJE remains.
  function removeMediaReferences(lines, from, to, fileMatches, pointerMatches) {
    const blockEnd = (start, level) => {
      let end = start + 1;
      while (end < lines.length) {
        const field = parseGedcomField(lines[end]);
        if (field && field.level <= level) break;
        end += 1;
      }
      return end;
    };
    let removed = 0;
    for (let index = from; index < to; index += 1) {
      const field = parseGedcomField(lines[index]);
      if (field?.tag !== 'FILE' && field?.tag !== 'OBJE') continue;
      const pointer = field.tag === 'OBJE' ? splitXref(field.value) : '';
      if (field.tag === 'OBJE' ? !(pointer && pointerMatches(pointer)) : !fileMatches(field.value)) continue;
      let start = index;
      let end = blockEnd(index, field.level);
      if (field.tag === 'FILE') {
        let parentIndex = index - 1;
        while (parentIndex >= from) {
          const candidate = parseGedcomField(lines[parentIndex]);
          if (candidate && candidate.level < field.level) break;
          parentIndex -= 1;
        }
        const parent = parentIndex >= from ? parseGedcomField(lines[parentIndex]) : null;
        if (parent?.tag === 'OBJE' && parent.level === field.level - 1 && !splitXref(parent.value)) {
          const parentEnd = blockEnd(parentIndex, parent.level);
          const otherFile = lines.slice(parentIndex + 1, parentEnd).some((line) => {
            const sibling = parseGedcomField(line);
            return sibling?.tag === 'FILE' && sibling.level === field.level && !fileMatches(sibling.value);
          });
          if (!otherFile) { start = parentIndex; end = parentEnd; }
        }
      }
      lines.splice(start, end - start);
      to -= end - start;
      index = start - 1;
      removed += 1;
    }
    return removed;
  }

  function pendingEventBlock(pending) {
    if (pending.familyId) {
      const record = state.gedcomRecords.find((entry) => entry.tag === 'FAM' && entry.xref === pending.familyId);
      const start = record ? gedcomLineIndexOf(record.lines, pending.config.tag) : -1;
      return start < 0 ? null : { record, start, end: lifeEventBlockEnd(record.lines, start) };
    }
    const record = state.gedcomRecords.find((entry) => entry.tag === 'INDI' && entry.xref === pending.personId);
    const start = record ? findLifeEventStart(record.lines, pending.ordinal) : -1;
    return start < 0 ? null : { record, start, end: lifeEventBlockEnd(record.lines, start) };
  }

  function currentPendingEventMedia(pending) {
    if (pending.familyId) {
      const family = state.families.get(pending.familyId);
      return [...(family?.[pending.config.tag === 'DIV' ? 'divorce' : 'marriage']?.mediaPaths || [])];
    }
    const lifeEvent = state.people.get(pending.personId)?.events.find((entry) => entry.ordinal === pending.ordinal);
    return [...(lifeEvent?.mediaPaths || [])];
  }

  // Removes the link from the event being edited only; the file and any other links stay.
  function unlinkEventMedia(path) {
    const pending = state.pendingLifeEvent;
    const block = pending && pendingEventBlock(pending);
    if (!block) return false;
    const linkedFiles = mediaRecordFiles(state.gedcomRecords);
    const target = normalizeMediaPath(path);
    const fileMatches = (value) => normalizeMediaPath(value) === target;
    const lines = [...block.record.lines];
    if (!removeMediaReferences(lines, block.start + 1, block.end, fileMatches,
      (pointer) => (linkedFiles.get(pointer) || []).some(fileMatches))) return false;
    block.record.lines = lines;
    refreshAfterGedcomMutation(pending.personId);
    pending.existingMedia = currentPendingEventMedia(pending);
    return true;
  }

  // In helper mode a file is deletable when the helper served it, or when it sits in a picked folder
  // with the same name as the helper's folder, either directly in it or one person folder down
  // (the helper also checks the file size before deleting).
  function canDeleteMediaFile(file) {
    const mode = mediaSaveMode();
    if (!file) return false;
    if (mode === 'folder') return true;
    if (mode !== 'helper') return false;
    if (helperMediaFiles.has(file)) return true;
    // Primary Media Library files are listed by the launcher, which can delete them by their path in the library.
    if (file.kinshipUrl && state.mediaHelper.deletePaths) return true;
    const segments = String(file.webkitRelativePath || '').split('/').filter(Boolean);
    if (segments[0] === state.mediaHelper.folder) {
      if (segments.length === 2) return true;
      if (segments.length === 3 && state.mediaHelper.personFolders) return true;
    }
    const relative = String(state.mediaRelativePaths.get(file) || '').split('/').filter(Boolean);
    return state.mediaHelper.personFolders && relative.length === 2;
  }

  function mediaFileUsage(file) {
    const people = [...state.people.values()].filter((person) => person.mediaPaths.some((path) => resolveMediaFile(path) === file)).length;
    const familyEvents = [...state.families.values()].flatMap((family) => [family.marriage, family.divorce])
      .filter((lifeEvent) => lifeEvent?.mediaPaths.some((path) => resolveMediaFile(path) === file)).length;
    return { people, familyEvents };
  }

  // Deletes the file from the media folder, then removes every link to it in the tree.
  async function deleteMediaFileEverywhere(path, personId) {
    const file = resolveMediaFile(path);
    if (!canDeleteMediaFile(file)) throw new Error('This file cannot be deleted from here.');
    if (mediaSaveMode() === 'folder') {
      const segments = String(state.mediaRelativePaths.get(file) || file.name).split('/').filter(Boolean);
      let directory = state.mediaDirectoryHandle;
      for (const segment of segments.slice(0, -1)) directory = await directory.getDirectoryHandle(segment);
      await directory.removeEntry(segments.at(-1));
    } else {
      const request = file.kinshipUrl
        ? { name: file.name, path: state.mediaRelativePaths.get(file) || file.name }
        : { name: file.name, folder: mediaRelativeFolder(file), size: file.size };
      const response = await fetch('/api/media-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request)
      });
      if (!response.ok) {
        throw new Error(response.status === 405
          ? 'The local helper is out of date. Restart it to enable deleting files.'
          : response.status === 404 ? `"${file.name}" was not found in the helper's media folder.`
            : response.status === 409 ? `The "${file.name}" in the helper's media folder is a different file, so it was not deleted.`
              : 'The local helper could not delete the file.');
      }
    }

    const matchesFile = (value) => resolveMediaFile(value) === file;
    const linkedFiles = mediaRecordFiles(state.gedcomRecords);
    const deletedObjects = new Set([...linkedFiles].filter(([, paths]) => paths.every(matchesFile)).map(([xref]) => xref));
    let removedLinks = 0;
    const records = state.gedcomRecords.filter((record) => !(record.tag === 'OBJE' && deletedObjects.has(record.xref)));
    for (const record of records) {
      const lines = [...record.lines];
      const removed = removeMediaReferences(lines, 1, lines.length, matchesFile, (pointer) => deletedObjects.has(pointer));
      if (removed) { record.lines = lines; removedLinks += removed; }
    }
    const recordsChanged = removedLinks > 0 || records.length !== state.gedcomRecords.length;
    state.gedcomRecords = records;
    state.mediaLibraryCache = null;
    state.mediaLibraryCacheKey = '';

    let additionalChanged = false;
    for (const [id, paths] of [...state.additionalMedia]) {
      const remaining = paths.filter((item) => !matchesFile(item));
      if (remaining.length === paths.length) continue;
      additionalChanged = true;
      removedLinks += paths.length - remaining.length;
      if (remaining.length) state.additionalMedia.set(id, remaining);
      else state.additionalMedia.delete(id);
      const person = state.people.get(id);
      if (person) person.mediaPaths = person.mediaPaths.filter((item) => !matchesFile(item));
    }
    if (additionalChanged) saveAdditionalMedia();
    let primaryChanged = false;
    for (const [id, item] of [...state.primaryMedia]) {
      if (matchesFile(item)) { state.primaryMedia.delete(id); primaryChanged = true; }
    }
    if (primaryChanged) savePrimaryMedia();

    for (const [key, files] of state.mediaIndex.byName) {
      const remaining = files.filter((entry) => entry !== file);
      if (!remaining.length) state.mediaIndex.byName.delete(key);
      else if (remaining.length !== files.length) state.mediaIndex.byName.set(key, remaining);
    }
    if (state.mediaUrls.has(file)) {
      URL.revokeObjectURL(state.mediaUrls.get(file));
      state.mediaUrls.delete(file);
    }

    if (recordsChanged) refreshAfterGedcomMutation(personId);
    else render();
    return { name: file.name, removedLinks };
  }

  // Browsers never expose a folder's real disk path. Prefer an absolute path recorded in the GEDCOM,
  // then a path the user saved earlier; prompt only when neither exists.
  function openMediaFolderInTab(mediaPath, forcePrompt) {
    const folderName = state.mediaDirectoryHandle?.name || 'media';
    const storageKey = `kinship-atlas:media-path:${folderName}`;
    const recorded = String(mediaPath || '').trim().replace(/^["']|["']$/g, '');
    const recordedDir = /^(?:[a-z]:[\\/]|\\\\|\/\/|file:)/i.test(recorded) ? recorded.replace(/[\\/][^\\/]*$/, '') : '';
    let folderPath = forcePrompt ? '' : recordedDir;
    let saved = '';
    try { saved = localStorage.getItem(storageKey) || ''; } catch { }
    if (!folderPath && !forcePrompt) folderPath = saved;
    if (!folderPath) {
      const entered = window.prompt(`The full location of "${folderName}" isn't recorded in this GEDCOM and browsers can't read it. Enter the folder path once (for example D:\\Family History\\${folderName}); it is remembered. Shift+click the folder button to change it.`, saved);
      if (!entered || !entered.trim()) return;
      folderPath = entered.trim().replace(/^["']|["']$/g, '');
      try { localStorage.setItem(storageKey, folderPath); } catch { }
    }
    const normalized = folderPath.replaceAll('\\', '/').replace(/^file:\/+/i, '').replace(/\/*$/, '/');
    // New media lives in the person's own subfolder, so open that folder when known.
    const ownerId = mediaFolderOwnerId(mediaPath);
    const personFolder = state.mediaDirectoryHandle && ownerId ? mediaPersonFolderName(ownerId) : '';
    const opened = window.open(`file:///${encodeURI(normalized)}${personFolder ? encodeURIComponent(personFolder) + '/' : ''}`, '_blank');
    if (!opened) showToast('The browser blocked the new tab. Allow pop-ups for this page and try again.');
  }

  async function revealMediaInExplorer(path, forcePrompt = false) {
    const file = resolveMediaFile(path);
    if (!file) return;
    if (!state.mediaHelper) {
      openMediaFolderInTab(path, forcePrompt);
      return;
    }
    try {
      const response = await fetch('/api/reveal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: file.name, path: state.mediaRelativePaths.get(file) || file.name, folder: mediaRelativeFolder(file) })
      });
      if (!response.ok) throw new Error('not found');
    } catch {
      showToast(`File Explorer could not show "${file.name}". It may not be in the helper's media folder.`);
    }
  }

  // Opens File Explorer focused on this person's own media folder (the folder
  // itself, not a file inside it). Through the launcher this always works; with
  // a media folder opened in the tab, the tab falls back to opening the folder
  // there.
  async function openPersonMediaFolderInExplorer(personId) {
    const folder = mediaPersonFolderName(personId);
    if (!folder) { showToast('This person has no media folder yet.'); return; }
    if (state.mediaHelper?.reveal) {
      try {
        const response = await fetch('/api/reveal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: folder })
        });
        if (!response.ok) throw new Error('not found');
        return;
      } catch {
        showToast('File Explorer could not be opened. Kinship Atlas.exe starts it, so it needs to be running.');
        return;
      }
    }
    if (state.mediaDirectoryHandle) { openMediaFolderInTab(folder); return; }
    showToast('Choose the media folder in this menu first to open it.');
  }

  function unlinkPersonMedia(personId, path) {
    const person = state.people.get(personId);
    if (!person) return;
    let additionalChanged = false;
    const addedPaths = state.additionalMedia.get(personId) || [];
    if (addedPaths.includes(path)) {
      const remaining = addedPaths.filter((item) => item !== path);
      if (remaining.length) state.additionalMedia.set(personId, remaining);
      else state.additionalMedia.delete(personId);
      additionalChanged = true;
    }

    let recordChanged = false;
    const personRecord = state.gedcomRecords.find((record) => record.tag === 'INDI' && record.xref === personId);
    if (personRecord) {
      const linkedFiles = mediaRecordFiles(state.gedcomRecords);
      const target = normalizeMediaPath(path);
      const fileMatches = (value) => normalizeMediaPath(value) === target;
      recordChanged = removeMediaReferences(personRecord.lines, 1, personRecord.lines.length, fileMatches,
        (pointer) => (linkedFiles.get(pointer) || []).some(fileMatches)) > 0;
    }

    if (additionalChanged) saveAdditionalMedia();
    if (state.primaryMedia.get(personId) === path) {
      state.primaryMedia.delete(personId);
      savePrimaryMedia();
    }
    if (recordChanged) {
      refreshAfterGedcomMutation(personId);
    } else {
      person.mediaPaths = person.mediaPaths.filter((item) => item !== path);
      render();
    }
    showToast('Media unlinked from this person. The file remains in the media folder.');
  }

  // ---------------------------------------------------------------------------
  // 10. Rendering (tree, roster, details, media library, reports)
  // ---------------------------------------------------------------------------

  function setLoaded(fileName, data, storageKey, gedcomText = '') {
    releaseMediaUrls();
    // Counts on the Tree Maintenance page belong to the tree that was open.
    for (const key of Object.keys(treeMaintenanceStats)) treeMaintenanceStats[key] = null;
    treeMaintenanceMediaNotes.organise = '';
    treeMaintenanceMediaNotes.duplicates = '';
    treeMaintenanceSmartState.summary = '';
    treeMaintenanceSmartState.results = [];
    state.mediaIndex = null;
    state.mediaFolderPicked = false;
    state.mediaRelativePaths = new WeakMap();
    state.mediaDirectoryHandle = null;
    state.rememberedMediaDirectoryHandle = null;
    state.mediaPersonFolders.clear();
    elements.mediaInput.value = '';
    elements.mediaButton.disabled = false;
    syncMediaButton();
    state.people = data.people;
    state.families = data.families;
    state.sources = data.sources;
    refreshDirectoryFilters(true);
    state.gedcomRecords = data.gedcomRecords;
    state.gedcomDirty = false;
    state.gedcomText = gedcomText || serializeGedcomRecords(data.gedcomRecords);
    state.gedcomSource = 'file';
    state.gedcomFileHandle = null;
    state.gedcomBaseHash = '';
    state.gedcomPickerDeclined = false;
    state.primaryMediaKey = storageKey;
    state.additionalMedia = loadAdditionalMedia(storageKey, state.people);
    state.primaryMedia = loadPrimaryMedia(storageKey, state.people);
    state.mediaTypes = loadMediaTypes(storageKey);
    state.mediaFaceAnalysis = null;
    // Face scans and classifications recorded before the first save are keyed by
    // file name; adopt them so a freshly opened tree keeps its results.
    adoptUnsavedMediaSelections();
    state.mediaLibraryCache = null;
    state.mediaLibraryCacheKey = '';
    document.querySelector('#mediaLibrarySearch').value = '';
    document.querySelector('#mediaLibraryTypeFilter').value = '';
    state.fileName = fileName;
    loadPrimaryPerson();
    state.searchText = '';
    state.history = [];
    state.historyIndex = -1;
    elements.search.value = '';
    elements.search.disabled = false;
    elements.clear.disabled = false;
    document.querySelector('#importGedcomButton').disabled = false;
    elements.mapViewButton.disabled = false;
    elements.reportsButton.disabled = false;
    elements.mediaLibraryButton.disabled = false;
    document.querySelector('#viewSwitch').disabled = false;
    document.querySelector('#mediaLibraryMenuButton').disabled = false;
    document.querySelector('#treeMaintenanceMenuButton').disabled = false;
    // A different tree may have different favourites, so the page and its count
    // are rebuilt from the saved record for this file name.
    if (typeof loadFavourites === 'function') loadFavourites();
    elements.printMapButton.disabled = false;
    elements.showSiblings.disabled = false;
    document.querySelector('#openGedcomLabel').hidden = true;
    state.zoom = 1;
    elements.zoomIn.disabled = false;
    elements.zoomOut.disabled = false;
    elements.zoomLabel.textContent = '100%';
    elements.treeLabel.textContent = fileName;
    elements.treeLabel.disabled = false;
    elements.peopleCount.textContent = state.people.size.toLocaleString();
    elements.loadStatus.textContent = 'TREE LOADED LOCALLY';
    elements.statusPip.classList.add('ready');
    syncGedcomSaveUi();
    const firstPerson = state.people.values().next().value;
    setFocus(firstPerson.id, true);
    renderRoster();
  }

  async function restoreActiveSession() {
    let session;
    try {
      session = await readActiveSession();
    } catch {
      return;
    }
    if (!session?.fileName || !session.gedcomText) return;
    try {
      const parsed = parseGedcom(session.gedcomText);
      const bundle = window.KINSHIP_PRIMARY;
      // Sessions saved before file saving existed did not record where the tree came from.
      const legacyPrimary = !session.gedcomSource && typeof bundle?.gedcomText === 'string' && bundle.gedcomName === session.fileName;
      const originalText = legacyPrimary ? bundle.gedcomText : session.gedcomText;
      const storageKey = session.primaryMediaKey
        || await primaryMediaStorageKey(new File([originalText], session.fileName, { type: 'text/plain' }), originalText);
      setLoaded(session.fileName, parsed, storageKey, session.gedcomText);
      state.gedcomSource = legacyPrimary ? 'primary' : session.gedcomSource || 'file';
      state.gedcomFileHandle = session.gedcomFileHandle || null;
      state.gedcomBaseHash = session.gedcomBaseHash || (legacyPrimary ? await sha256Hex(bundle.gedcomText) : '');
      state.gedcomDirty = Boolean(session.gedcomDirty);
      if (state.gedcomDirty) elements.loadStatus.textContent = 'UNSAVED CHANGES';
      syncGedcomSaveUi();
      await restoreMediaDirectoryHandle(session.mediaDirectoryHandle);
      if (session.selectedId && state.people.has(session.selectedId)) setFocus(session.selectedId, true);
    } catch {
      showToast('The saved browser session could not be restored. Choose the GEDCOM file again.');
    }
  }

  function markGedcomDirty() {
    state.gedcomDirty = true;
    state.gedcomText = serializeGedcomRecords(state.gedcomRecords);
    elements.loadStatus.textContent = 'UNSAVED CHANGES';
    persistActiveSession();
    syncGedcomSaveUi();
    // Edits come from a click, so the browser may still allow a permission or save-location prompt.
    saveGedcomFile({ interactive: Boolean(navigator.userActivation?.isActive), automatic: true });
  }

  async function sha256Hex(text) {
    if (!globalThis.crypto?.subtle) return '';
    const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  function gedcomSaveTarget() {
    if (state.gedcomSource === 'primary' && state.mediaHelper?.saveGedcom && state.mediaHelper.gedcomName === state.fileName) return 'primary';
    if (state.gedcomFileHandle && typeof state.gedcomFileHandle.createWritable === 'function') return 'handle';
    return typeof window.showSaveFilePicker === 'function' ? 'picker' : 'download';
  }

  function syncGedcomSaveUi() {
    const button = document.querySelector('#saveGedcomButton');
    const label = state.gedcomSaving ? 'Saving…' : 'Save to GEDCOM';
    if (button) {
      button.hidden = !state.fileName || (!state.gedcomDirty && !state.gedcomSaving);
      button.disabled = state.gedcomSaving;
      button.classList.toggle('is-dirty', state.gedcomDirty && !state.gedcomSaving);
      setButtonContent(button, 'save', label);
      button.title = state.gedcomSaving ? `Saving changes to ${state.fileName}` : `Write the unsaved changes to ${state.fileName}`;
    }
    for (const recordButton of document.querySelectorAll('[data-save-gedcom]')) {
      recordButton.hidden = !state.gedcomDirty;
      recordButton.disabled = state.gedcomSaving;
    }
  }

  function saveGedcomFile(options = {}) {
    const run = () => saveGedcomOnce(options);
    const result = state.gedcomSaveQueue.then(run, run);
    state.gedcomSaveQueue = result.catch(() => false);
    return result;
  }

  async function saveGedcomOnce({ interactive = false, automatic = false } = {}) {
    if (!state.fileName || !state.gedcomDirty || !state.gedcomRecords.length) return !state.gedcomDirty;
    const target = gedcomSaveTarget();
    if (automatic && (target === 'download' || (target === 'picker' && (!interactive || state.gedcomPickerDeclined)))) {
      showToast('Changes are not yet in a file. Click "Save to GEDCOM" at the top of the screen to save them.');
      return false;
    }
    const text = state.gedcomText || serializeGedcomRecords(state.gedcomRecords);
    state.gedcomSaving = true;
    syncGedcomSaveUi();
    let result = null;
    try {
      if (target === 'primary') result = await saveGedcomViaHelper(text, false);
      else if (target === 'handle') result = await saveGedcomViaHandle(state.gedcomFileHandle, text, interactive, false);
      else if (target === 'picker') result = await saveGedcomViaPicker(text);
      else result = saveGedcomViaDownload(text);
    } catch (error) {
      result = null;
      showToast(error?.message
        ? `The GEDCOM file could not be saved: ${error.message}`
        : 'The GEDCOM file could not be saved. Your changes are still kept in this browser.');
    } finally {
      state.gedcomSaving = false;
    }
    if (!result) {
      syncGedcomSaveUi();
      return false;
    }
    await finishGedcomSave(text);
    if (!automatic) showToast(result);
    return true;
  }

  async function saveGedcomViaHelper(text, overwrite) {
    const headers = { 'Content-Type': 'text/plain; charset=utf-8', 'X-Gedcom-Name': encodeURIComponent(state.fileName) };
    if (state.gedcomBaseHash) headers['X-Base-Sha256'] = state.gedcomBaseHash;
    if (overwrite) headers['X-Overwrite'] = '1';
    let response;
    try {
      response = await fetch('/api/gedcom-save', { method: 'POST', headers, body: text });
    } catch {
      throw new Error('Kinship Atlas.exe is not responding. Open it again, then click "Save to GEDCOM".');
    }
    if (response.status === 409 || (response.status === 400 && !state.gedcomBaseHash)) {
      const replace = window.confirm(`"${state.fileName}" in the Primary GEDCOM folder has been changed outside this tab since it was opened.\n\nReplace it with the tree shown here? The current file will be kept in Primary GEDCOM\\Backups.`);
      return replace ? saveGedcomViaHelper(text, true) : null;
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || `the helper returned ${response.status}.`);
    return `Saved to ${state.fileName}.${body.backup ? ` The previous version was kept in Primary GEDCOM\\Backups\\${body.backup}.` : ''}`;
  }

  async function saveGedcomViaHandle(handle, text, interactive, fresh) {
    let permission = await handle.queryPermission({ mode: 'readwrite' });
    if (permission !== 'granted' && interactive) permission = await handle.requestPermission({ mode: 'readwrite' }).catch(() => 'denied');
    if (permission !== 'granted') {
      showToast(`Changes are not yet saved. Click "Save to GEDCOM" and allow access to ${handle.name}.`);
      return null;
    }
    if (!fresh && state.gedcomBaseHash) {
      let current = null;
      try { current = await (await handle.getFile()).text(); } catch { }
      if (current !== null && await sha256Hex(current) !== state.gedcomBaseHash
        && !window.confirm(`"${handle.name}" has been changed outside this tab since it was opened.\n\nReplace it with the tree shown here?`)) return null;
    }
    const writable = await handle.createWritable();
    try {
      await writable.write(text);
      await writable.close();
    } catch (error) {
      await writable.abort().catch(() => {});
      throw error;
    }
    return `Saved to ${handle.name}.`;
  }

  async function saveGedcomViaPicker(text) {
    let handle;
    try {
      handle = await window.showSaveFilePicker({
        suggestedName: state.fileName,
        types: [{ description: 'GEDCOM', accept: { 'text/plain': ['.ged', '.gedcom'] } }]
      });
    } catch (error) {
      if (error?.name !== 'AbortError') throw error;
      state.gedcomPickerDeclined = true;
      showToast('Not saved. Click "Save to GEDCOM" when you are ready to choose the file.');
      return null;
    }
    const message = await saveGedcomViaHandle(handle, text, true, true);
    if (message) {
      state.gedcomFileHandle = handle;
      state.gedcomSource = 'handle';
      state.gedcomPickerDeclined = false;
    }
    return message;
  }

  function saveGedcomViaDownload(text) {
    const url = URL.createObjectURL(new File([text], state.fileName, { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = state.fileName;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return `Downloaded ${state.fileName}. This browser cannot write to files directly, so replace your original GEDCOM with the downloaded copy.`;
  }

  async function finishGedcomSave(text) {
    state.gedcomBaseHash = await sha256Hex(text);
    if (state.gedcomText === text) {
      state.gedcomDirty = false;
      elements.loadStatus.textContent = 'SAVED TO FILE';
    }
    // Card images and extra media links are stored under a key derived from the file contents.
    const newKey = await primaryMediaStorageKey(new File([text], state.fileName, { type: 'text/plain' }), text);
    if (state.primaryMediaKey && newKey !== state.primaryMediaKey) {
      moveMediaSelections(newKey);
    }
    syncGedcomSaveUi();
    await persistActiveSession();
  }

  function setFocus(personId, replaceHistory = false) {
    if (!state.people.has(personId)) return;
    state.selectedId = personId;
    if (replaceHistory && state.historyIndex >= 0) {
      state.history[state.historyIndex] = personId;
    } else {
      state.history = state.history.slice(0, state.historyIndex + 1);
      state.history.push(personId);
      state.historyIndex = state.history.length - 1;
    }
    render();
    if (state.pedigreeMode) renderPedigreeView();
    elements.back.disabled = state.historyIndex <= 0;
    elements.forward.disabled = state.historyIndex >= state.history.length - 1;
    elements.viewport.scrollTop = 0;
  }

  function addPersonControl(container, personId, relation = '', navigation = {}, compact = false) {
    const person = state.people.get(personId);
    if (!person) return;
    const node = document.createElement('div');
    node.className = `person-node${compact ? ' person-node-compact' : ''}`;
    const button = makeButton('', `person-card${person.sex === 'F' ? ' female' : ''}${relation === 'Partner' ? ' partner' : ''}${compact ? ' compact-grandchild' : ''}`);
    button.dataset.personId = personId;
    button.dataset.generation = container.dataset.generation;
    button.setAttribute('aria-current', String(personId === state.selectedId));
    const canShiftUp = navigation.up && parentsOf(personId).length > 0;
    const canShiftDown = navigation.down && childrenOf(personId).length > 0;
    if (canShiftUp || canShiftDown) button.classList.add('has-generation-shifts');
    const primaryImage = compact ? null : primaryImageFor(person);
    if (primaryImage) {
      button.classList.add('has-photo');
      const photoFrame = document.createElement('span');
      photoFrame.className = 'card-photo-frame';
      const photo = document.createElement('img');
      photo.className = 'card-photo';
      photo.src = mediaUrl(primaryImage.file);
      photo.alt = `${person.name} photo`;
      const framing = loadHeroFrameState(person.id, primaryImage.file) || { file: primaryImage.file, x: 0, y: 0, scale: 1 };
      createHeroFrameRenderer(framing).paintHero(photo);
      photoFrame.append(photo);
      button.append(photoFrame);
    }
    const birthEvent = person.events.find((event) => event.type === 'BIRT');
    const deathEvent = person.events.find((event) => event.type === 'DEAT');
    const birthPlace = birthEvent?.place || '';
    const deathPlace = deathEvent?.place || '';
    const birthCountry = countryFlagForPlace(birthPlace);
    const deathCountry = countryFlagForPlace(deathPlace);
    const relationLabel = document.createElement('span');
    relationLabel.className = 'card-relation';
    relationLabel.textContent = relation;
    const nameLine = document.createElement('span');
    nameLine.className = 'card-name-line';
    const name = document.createElement('span');
    name.className = 'card-name';
    name.textContent = person.name;
    nameLine.append(name);
    const flags = document.createElement('span');
    flags.className = 'card-country-flags';
    for (const [eventLabel, country] of [['Birth', birthCountry], ['Death', deathCountry]]) {
      if (!country) continue;
      const flag = document.createElement('span');
      flag.className = 'card-country-flag';
      const image = document.createElement('img');
      image.src = `flags/4x3/${country.file}`;
      image.alt = `${eventLabel} country: ${country.country}`;
      if (!compact) flag.title = `${eventLabel} country: ${country.country}`;
      flag.append(image);
      flags.append(flag);
    }
    if (flags.childElementCount) nameLine.append(flags);
    const years = document.createElement('span');
    years.className = 'card-years';
    years.textContent = compact
      ? [birthEvent?.date, deathEvent?.date].map((date) => yearFrom(date)).filter(Boolean).join('–')
      : lifespan(person);
    if (relation) button.append(relationLabel);
    button.append(nameLine, years);
    if (!compact && birthPlace) {
      const place = document.createElement('span');
      place.className = 'card-place';
      place.textContent = birthPlace;
      place.title = `Born in ${birthPlace}`;
      button.append(place);
    }
    node.append(button);
    for (const [direction, enabled] of [['up', canShiftUp], ['down', canShiftDown]]) {
      if (!enabled) continue;
      const shiftButton = makeButton('', `generation-shift generation-shift-${direction}`);
      shiftButton.dataset.personId = personId;
      shiftButton.dataset.treeShift = direction;
      shiftButton.setAttribute('aria-label', `Show one generation ${direction === 'up' ? 'above' : 'below'} through ${person.name}`);
      shiftButton.title = shiftButton.getAttribute('aria-label');
      setButtonContent(shiftButton, direction === 'up' ? 'caretUp' : 'caretDown', '');
      node.append(shiftButton);
    }
    container.append(node);
  }

  function appendGeneration(canvas, label, generation, people, relation = '', navigation = {}, familyGroups = null, compact = false) {
    if (!people.length) return null;
    const section = document.createElement('section');
    section.className = 'tree-generation';
    section.dataset.generation = String(generation);
    const heading = document.createElement('div');
    heading.className = 'generation-heading';
    heading.textContent = label;
    const nodes = document.createElement('div');
    nodes.className = 'generation-nodes';
    nodes.dataset.generation = String(generation);
    if (familyGroups) {
      for (const { familyId, people: members } of familyGroups) {
        const group = document.createElement('div');
        group.className = 'ancestor-couple';
        group.dataset.generation = String(generation);
        if (familyId) group.dataset.familyId = familyId;
        for (const person of members) addPersonControl(group, person.id, '', navigation);
        nodes.append(group);
      }
    } else {
      for (const person of people) addPersonControl(nodes, person.id, typeof relation === 'function' ? relation(person) : relation, navigation, compact);
    }
    section.append(heading, nodes);
    canvas.append(section);
    return nodes;
  }

  // Shown after a default tree opens: nobody is selected until the user picks someone.
  function renderTreeWelcome() {
    elements.canvas.replaceChildren();
    const welcome = document.createElement('div');
    welcome.className = 'welcome-state tree-welcome';
    welcome.innerHTML = '<div class="welcome-art" aria-hidden="true"><span class="orbit orbit-a"></span><span class="orbit orbit-b"></span><span class="welcome-node node-a"></span><span class="welcome-node node-b"></span><span class="welcome-node node-c"></span><span class="welcome-node node-d"></span><span class="welcome-node node-e"></span><span class="welcome-stem stem-a"></span><span class="welcome-stem stem-b"></span><span class="welcome-stem stem-c"></span><span class="welcome-stem stem-d"></span></div><div class="eyebrow">WELCOME</div><h2></h2><p></p><span class="welcome-note">Use the search box or directory on the left to choose a person, or switch to Map View to see where everyone lived.</span>';
    welcome.querySelector('h2').textContent = 'Welcome to your family archive';
    welcome.querySelector('p').textContent = `${state.fileName} is open with ${state.people.size.toLocaleString()} ${state.people.size === 1 ? 'person' : 'people'}. Select someone to see their relationships.`;
    if (state.people.has(state.primaryPersonId)) {
      const homeMapButton = makeButton('Go to Home/Default Person in Tree', 'button button-secondary welcome-button welcome-home-map');
      homeMapButton.addEventListener('click', showPrimaryPersonRelationshipMap);
      welcome.insertBefore(homeMapButton, welcome.querySelector('.welcome-note'));
    }
    elements.canvas.append(welcome);
    elements.generationLabel.textContent = 'NO PERSON SELECTED';
    elements.graphSummary.textContent = `${state.people.size.toLocaleString()} IN TREE`;
  }

  function showTreeWelcome() {
    state.selectedId = null;
    state.history = [];
    state.historyIndex = -1;
    elements.back.disabled = true;
    elements.forward.disabled = true;
    elements.title.textContent = 'Welcome';
    elements.subtitle.textContent = 'Select a person from the directory to begin.';
    renderRoster();
    if (!state.mapMode) renderTreeWelcome();
    renderDetails();
  }

  function renderGraph() {
    const selected = state.people.get(state.selectedId);
    elements.canvas.replaceChildren();
    if (!selected) {
      if (state.people.size) renderTreeWelcome();
      return;
    }
    const descendants = generationLevels(selected.id, 'down', 2);
    const ancestors = generationLevels(selected.id, 'up', descendants.get(1)?.size ? 2 : 3);
    const partners = partnersOf(selected.id).map((item) => item.id);
    const siblingIds = new Set(state.showSiblings ? siblingsOf(selected.id) : []);
    const allIds = new Set([selected.id, ...partners, ...siblingIds]);
    for (const ids of [...ancestors.values(), ...descendants.values()]) ids.forEach((id) => allIds.add(id));
    const nodeKeys = new Set();

    const nameOrder = (ids) => sortedPeople(ids);
    // Keeps each generation grouped under (or above) the people it connects to, instead of sorting by name.
    const orderByRelatives = (ids, referenceRow, relatives) => {
      const remaining = new Set(ids);
      const ordered = [];
      for (const reference of referenceRow) {
        for (const id of relatives(reference.id)) {
          if (remaining.delete(id)) ordered.push(state.people.get(id));
        }
      }
      return [...ordered, ...nameOrder(remaining)].filter(Boolean);
    };
    const ancestorIds = (generation) => ancestors.get(generation) || new Set();
    const descendantIds = (generation) => descendants.get(generation) || new Set();
    const selectedAndPartners = nameOrder(new Set([selected.id, ...partners]));
    const coupleIds = new Set(selectedAndPartners.map((person) => person.id));
    const siblingsRow = nameOrder(new Set([...siblingIds].filter((id) => !coupleIds.has(id))));
    const rowZero = selectedAndPartners.length > 1 && selectedAndPartners[0].id === selected.id
      ? [...siblingsRow, ...selectedAndPartners]
      : [...selectedAndPartners, ...siblingsRow];
    const parentsRow = orderByRelatives(ancestorIds(-1), [selected], parentsOf);
    const grandparentsRow = orderByRelatives(ancestorIds(-2), parentsRow, parentsOf);
    const greatGrandparentsRow = orderByRelatives(ancestorIds(-3), grandparentsRow, parentsOf);
    const greatGrandparentGroups = [];
    const groupedFamilies = new Set();
    const groupedAncestors = new Set();
    for (const grandparent of grandparentsRow) {
      for (const familyId of grandparent.parentFamilyIds) {
        if (groupedFamilies.has(familyId)) continue;
        groupedFamilies.add(familyId);
        const family = state.families.get(familyId);
        if (!family) continue;
        const members = [...new Set([family.wifeId, family.husbandId])]
          .filter((id) => ancestorIds(-3).has(id)).map((id) => state.people.get(id));
        if (!members.length) continue;
        greatGrandparentGroups.push({ familyId, people: members });
        members.forEach((person) => groupedAncestors.add(person.id));
      }
    }
    for (const person of greatGrandparentsRow) {
      if (!groupedAncestors.has(person.id)) greatGrandparentGroups.push({ familyId: '', people: [person] });
    }
    const childrenRow = orderByRelatives(descendantIds(1), selectedAndPartners, childrenOf);
    const grandchildrenBase = orderByRelatives(descendantIds(2), childrenRow, childrenOf);
    const grandchildrenOrder = new Map(grandchildrenBase.map((person, index) => [person.id, { index, positions: [] }]));
    childrenRow.forEach((parent, parentIndex) => {
      for (const childId of childrenOf(parent.id)) {
        const order = grandchildrenOrder.get(childId);
        if (order) order.positions.push(parentIndex);
      }
    });
    const grandchildrenRow = [...grandchildrenBase].sort((a, b) => {
      const orderA = grandchildrenOrder.get(a.id);
      const orderB = grandchildrenOrder.get(b.id);
      const centerA = orderA.positions.length ? orderA.positions.reduce((sum, position) => sum + position, 0) / orderA.positions.length : Number.POSITIVE_INFINITY;
      const centerB = orderB.positions.length ? orderB.positions.reduce((sum, position) => sum + position, 0) / orderB.positions.length : Number.POSITIVE_INFINITY;
      return centerA - centerB || orderA.index - orderB.index;
    });
    const rows = [
      { generation: -3, label: 'Great-grandparents', people: greatGrandparentsRow, familyGroups: greatGrandparentGroups },
      { generation: -2, label: 'Grandparents', people: grandparentsRow },
      { generation: -1, label: 'Parents', people: parentsRow },
      { generation: 0, label: siblingIds.size ? 'Selected person, partners & siblings' : 'Selected person & partners', people: rowZero },
      { generation: 1, label: 'Children', people: childrenRow },
      { generation: 2, label: 'Grandchildren', people: grandchildrenRow }
    ];
    const visibleRows = rows.map((row) => {
      const people = [...row.people];
      if (!people.length && row.generation === 0) people.push(selected);
      return { ...row, people };
    }).filter((row) => row.people.length);
    const topGeneration = visibleRows[0].generation;
    const bottomGeneration = visibleRows.at(-1).generation;
    for (const row of visibleRows) {
      appendGeneration(elements.canvas, row.label, row.generation, row.people, row.generation === 0 ? (person) => siblingIds.has(person.id) ? 'Sibling' : '' : '', {
        up: row.generation === topGeneration,
        down: row.generation === bottomGeneration
      }, row.familyGroups, row.generation === 2 && row.people.length > 7);
      for (const person of row.people) nodeKeys.add(`${row.generation}|${person.id}`);
    }
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.classList.add('connector-layer');
    svg.setAttribute('aria-hidden', 'true');
    elements.canvas.prepend(svg);
    elements.generationLabel.textContent = `${visibleRows.length} GENERATIONS`;
    elements.graphSummary.textContent = `${allIds.size} PEOPLE IN VIEW · ${state.people.size.toLocaleString()} IN TREE`;
    requestAnimationFrame(() => drawConnectors(svg, nodeKeys, selected.id, partners));
  }

  // Parent-link colours are keyed by the parent couple, not the FAM record, so
  // children sharing the same two parents keep the same line colour even when
  // separate family records exist for them.
  function familyColorKey(familyId) {
    const family = state.families.get(familyId);
    const parents = family ? [family.husbandId, family.wifeId].filter(Boolean).sort().join('+') : '';
    return parents || `family:${familyId}`;
  }

  function drawConnectors(svg, nodeKeys, selectedId, partners) {
    const canvas = elements.canvas;
    const canvasRect = canvas.getBoundingClientRect();
    const zoom = Number.parseFloat(getComputedStyle(canvas).zoom) || 1;
    const width = Math.max(canvas.scrollWidth, canvas.clientWidth);
    const height = Math.max(canvas.scrollHeight, canvas.clientHeight);
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.replaceChildren();



    function cardFor(generation, id) {
      return elements.canvas.querySelector(`.person-card[data-generation="${generation}"][data-person-id="${CSS.escape(id)}"]`);
    }
    function point(card, side) {
      if (!card) return null;
      const rect = card.getBoundingClientRect();
      return {
        x: (rect.left - canvasRect.left + rect.width / 2) / zoom,
        y: (side === 'top' ? rect.top - canvasRect.top : rect.bottom - canvasRect.top) / zoom
      };
    }
    const familyColors = new Map();
    function appendPath(d, className, familyId, generation) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      path.setAttribute('class', className);
      if (className === 'parent-link') {
        // Same couple, same colour: colour follows the parent pair, not the
        // individual FAM record, so children of the same parents match.
        const groupKey = `${generation}:${familyColorKey(familyId)}`;
        if (!familyColors.has(groupKey)) {
          const hue = (familyColors.size * 137.508) % 360;
          familyColors.set(groupKey, `hsl(${hue.toFixed(1)} 62% 42%)`);
        }
        path.setAttribute('style', `stroke: ${familyColors.get(groupKey)}`);
        path.setAttribute('data-family-id', familyId);
        path.setAttribute('data-parent-generation', String(generation));
      }
      svg.append(path);
    }
    function rectPoint(card) {
      if (!card) return null;
      const rect = card.getBoundingClientRect();
      return {
        left: (rect.left - canvasRect.left) / zoom,
        right: (rect.right - canvasRect.left) / zoom,
        top: (rect.top - canvasRect.top) / zoom,
        bottom: (rect.bottom - canvasRect.top) / zoom,
        x: (rect.left - canvasRect.left + rect.width / 2) / zoom,
        y: (rect.top - canvasRect.top + rect.height / 2) / zoom
      };
    }
    function drawMarriage(first, second) {
      if (!first || !second) return;
      if (Math.abs(first.y - second.y) < 2) {
        const left = first.x < second.x ? first : second;
        const right = first.x < second.x ? second : first;
        appendPath(`M ${left.right} ${left.y} H ${right.left}`, 'marriage-link');
      } else if (Math.abs(first.x - second.x) < 2) {
        const upper = first.y < second.y ? first : second;
        const lower = first.y < second.y ? second : first;
        appendPath(`M ${upper.x} ${upper.bottom} V ${lower.top}`, 'marriage-link');
      } else {
        const left = first.x < second.x ? first : second;
        const right = first.x < second.x ? second : first;
        const junctionX = (left.right + right.left) / 2;
        appendPath(`M ${left.right} ${left.y} H ${junctionX} V ${right.y} H ${right.left}`, 'marriage-link');
      }
    }

    for (const [familyId, family] of state.families) {
      for (const generation of [-3, -2, -1, 0, 1, 2]) {
        const parentPoints = [family.husbandId, family.wifeId].filter(Boolean)
          .filter((parentId) => nodeKeys.has(`${generation}|${parentId}`))
          .map((parentId) => point(cardFor(generation, parentId), 'bottom'))
          .filter(Boolean);
        if (!parentPoints.length) continue;
        // One line from the couple's midpoint when both parents are shown.
        const couple = generation === -3
          ? elements.canvas.querySelector(`.ancestor-couple[data-family-id="${CSS.escape(familyId)}"]`) : null;
        const origin = couple ? point(couple, 'bottom') : {
          x: parentPoints.reduce((sum, item) => sum + item.x, 0) / parentPoints.length,
          y: Math.max(...parentPoints.map((item) => item.y))
        };
        for (const childId of family.childIds) {
          if (!nodeKeys.has(`${generation + 1}|${childId}`)) continue;
          const child = point(cardFor(generation + 1, childId), 'top');
          if (child) {
            const middle = (origin.y + child.y) / 2;
            appendPath(`M ${origin.x} ${origin.y} C ${origin.x} ${middle}, ${child.x} ${middle}, ${child.x} ${child.y}`, 'parent-link', familyId, generation);
          }
        }
        if (family.husbandId && family.wifeId) {
          const husband = family.husbandId && nodeKeys.has(`${generation}|${family.husbandId}`)
            ? rectPoint(cardFor(generation, family.husbandId)) : null;
          const wife = family.wifeId && nodeKeys.has(`${generation}|${family.wifeId}`)
            ? rectPoint(cardFor(generation, family.wifeId)) : null;
          if (husband && wife) drawMarriage(husband, wife);
        }
      }
    }
  }

  function renderRoster() {
    const searchTerms = normalizeDirectoryName(state.searchText.trim()).split(/\s+/).filter(Boolean);
    const matches = [...state.people.values()].filter((person) => {
      const name = normalizeDirectoryName(person.name);
      if (!searchTerms.every((term) => name.includes(term))) return false;
      if (state.surnameFilter.size && !state.surnameFilter.has(normalizeDirectoryName(person.surname || 'Unknown surname'))) return false;
      if (!matchesOccupationType(person, state.directoryFilters.occupationType)) return false;
      for (const [eventType, countryFilter, minFilter, maxFilter] of [
        ['BIRT', 'birthCountry', 'birthMin', 'birthMax'], ['DEAT', 'deathCountry', 'deathMin', 'deathMax']
      ]) {
        const event = person.events.find((item) => item.type === eventType);
        const country = countryFlagForPlace(event?.place || '')?.country || '';
        const year = Number(yearFrom(event?.date || '')) || null;
        const selectedCountry = state.directoryFilters[countryFilter];
        if (selectedCountry && country !== selectedCountry) return false;
        const rangePrefix = eventType === 'BIRT' ? 'birth' : 'death';
        const bounds = state.directoryYearBounds[rangePrefix];
        const rangeActive = bounds && (state.directoryFilters[minFilter] > bounds.min || state.directoryFilters[maxFilter] < bounds.max);
        if (rangeActive && (!year || year < state.directoryFilters[minFilter] || year > state.directoryFilters[maxFilter])) return false;
      }
      return true;
    }).sort((a, b) => {
      const surnameOrder = (a.surname || '').localeCompare(b.surname || '', undefined, { sensitivity: 'base' });
      return surnameOrder || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
    elements.peopleList.replaceChildren();
    state.directoryMatches = matches;
    elements.visibleCount.textContent = matches.length.toLocaleString();
    elements.clearSurnameFilter.hidden = !state.surnameFilter.size;
    refreshMapView();
    if (!matches.length) {
      const empty = document.createElement('div');
      empty.className = 'list-empty';
      empty.textContent = state.people.size ? 'No people match these filters.' : 'Open a GEDCOM to see people here.';
      elements.peopleList.append(empty);
      return;
    }
    const fragment = document.createDocumentFragment();
    const groups = new Map();
    for (const person of matches) {
      const surname = person.surname || 'Unknown surname';
      const surnameKey = normalizeDirectoryName(surname);
      if (!groups.has(surnameKey)) groups.set(surnameKey, { surname, people: [] });
      groups.get(surnameKey).people.push(person);
    }
    for (const [surnameKey, { surname, people }] of groups) {
      const group = document.createElement('section');
      group.className = 'surname-group';
      const expanded = state.expandedSurnames.has(surnameKey) || searchTerms.length > 0;
      const header = document.createElement('div');
      header.className = 'surname-group-header';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.className = 'surname-group-check';
      check.dataset.surnameFilter = surnameKey;
      check.checked = state.surnameFilter.has(surnameKey);
      check.title = `Show only people with the surname ${surname}`;
      check.setAttribute('aria-label', `Show only ${surname}`);
      const toggle = makeButton('', 'surname-group-toggle');
      toggle.dataset.surnameToggle = surnameKey;
      toggle.setAttribute('aria-expanded', String(expanded));
      const indicator = document.createElement('span');
      indicator.className = 'surname-group-indicator';
      indicator.textContent = expanded ? '−' : '+';
      const label = document.createElement('span');
      label.className = 'surname-group-name';
      label.textContent = surname;
      const count = document.createElement('span');
      count.className = 'surname-group-count';
      count.textContent = String(people.length);
      toggle.append(indicator, label, count);
      header.append(check, toggle);
      group.append(header);
      const groupedPeople = document.createElement('div');
      groupedPeople.className = 'surname-group-people';
      groupedPeople.hidden = !expanded;
      for (const person of people) {
        const button = makeButton('', 'person-list-button');
        button.dataset.personId = person.id;
        button.setAttribute('aria-current', String(person.id === state.selectedId));
        const avatar = document.createElement('span');
        avatar.className = `roster-avatar${person.sex === 'F' ? ' female' : person.sex ? '' : ' unknown'}`;
        avatar.textContent = initials(person.name);
        const name = document.createElement('span');
        name.className = 'roster-name';
        name.textContent = person.name;
        if (isFavourite(person.id)) {
          button.classList.add('is-favourite');
          const heart = document.createElement('span');
          heart.className = 'roster-favourite';
          heart.setAttribute('aria-label', 'Favourite');
          heart.title = 'Favourite';
          heart.append(createButtonIcon('heart'));
          name.append(heart);
        }
        const dates = document.createElement('span');
        dates.className = 'roster-years';
        dates.textContent = lifespan(person).replace(' — ', '–');
        button.append(avatar, name, dates);
        groupedPeople.append(button);
      }
      group.append(groupedPeople);
      fragment.append(group);
    }
    elements.peopleList.append(fragment);
  }

  function countryOptionsFor(eventType) {
    return [...new Set([...state.people.values()].map((person) => {
      const place = person.events.find((event) => event.type === eventType)?.place || '';
      return countryFlagForPlace(place)?.country || '';
    }).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  }

  function yearsFor(eventType) {
    return [...new Set([...state.people.values()].map((person) => {
      const year = Number(yearFrom(person.events.find((event) => event.type === eventType)?.date || ''));
      return year || null;
    }).filter(Boolean))].sort((a, b) => a - b);
  }

  function populateCountryFilter(select, eventType) {
    const selected = select.value;
    select.replaceChildren(new Option('All countries', ''));
    for (const country of countryOptionsFor(eventType)) select.add(new Option(country, country));
    select.disabled = !state.people.size;
    select.value = [...select.options].some((option) => option.value === selected) ? selected : '';
    state.directoryFilters[eventType === 'BIRT' ? 'birthCountry' : 'deathCountry'] = select.value;
  }

  function updateYearFilterLabel(prefix) {
    const min = state.directoryFilters[`${prefix}Min`];
    const max = state.directoryFilters[`${prefix}Max`];
    const years = yearsFor(prefix === 'birth' ? 'BIRT' : 'DEAT');
    elements[`${prefix}YearLabel`].textContent = min === years[0] && max === years.at(-1) ? 'All years' : `${min}–${max}`;
  }

  function handleYearFilterInput(prefix, changedEdge) {
    const minInput = elements[`${prefix}YearMin`];
    const maxInput = elements[`${prefix}YearMax`];
    let min = Number(minInput.value);
    let max = Number(maxInput.value);
    if (min > max) {
      if (changedEdge === 'min') max = min;
      else min = max;
    }
    minInput.value = String(min);
    maxInput.value = String(max);
    state.directoryFilters[`${prefix}Min`] = min;
    state.directoryFilters[`${prefix}Max`] = max;
    updateYearFilterLabel(prefix);
    renderRoster();
  }

  function setupYearFilter(eventType) {
    const prefix = eventType === 'BIRT' ? 'birth' : 'death';
    const minInput = elements[`${prefix}YearMin`];
    const maxInput = elements[`${prefix}YearMax`];
    const years = yearsFor(eventType);
    if (!years.length) {
      state.directoryYearBounds[prefix] = null;
      minInput.disabled = true;
      maxInput.disabled = true;
      state.directoryFilters[`${prefix}Min`] = null;
      state.directoryFilters[`${prefix}Max`] = null;
      elements[`${prefix}YearLabel`].textContent = 'No years recorded';
      return;
    }
    const min = years[0];
    const max = years.at(-1);
    state.directoryYearBounds[prefix] = { min, max };
    minInput.min = maxInput.min = String(min);
    minInput.max = maxInput.max = String(max);
    if (state.directoryFilters[`${prefix}Min`] === null) state.directoryFilters[`${prefix}Min`] = min;
    if (state.directoryFilters[`${prefix}Max`] === null) state.directoryFilters[`${prefix}Max`] = max;
    state.directoryFilters[`${prefix}Min`] = Math.max(min, Math.min(max, state.directoryFilters[`${prefix}Min`]));
    state.directoryFilters[`${prefix}Max`] = Math.max(state.directoryFilters[`${prefix}Min`], Math.min(max, state.directoryFilters[`${prefix}Max`]));
    minInput.value = String(state.directoryFilters[`${prefix}Min`]);
    maxInput.value = String(state.directoryFilters[`${prefix}Max`]);
    minInput.disabled = false;
    maxInput.disabled = false;
    updateYearFilterLabel(prefix);
  }

  function refreshDirectoryFilters(reset = false) {
    if (reset) {
      state.directoryFilters = { birthCountry: '', deathCountry: '', occupationType: '', birthMin: null, birthMax: null, deathMin: null, deathMax: null };
      state.expandedSurnames.clear();
      state.surnameFilter.clear();
      elements.birthCountryFilter.value = '';
      elements.deathCountryFilter.value = '';
      elements.occupationTypeFilter.value = '';
    }
    populateCountryFilter(elements.birthCountryFilter, 'BIRT');
    populateCountryFilter(elements.deathCountryFilter, 'DEAT');
    populateOccupationFilter();
    setupYearFilter('BIRT');
    setupYearFilter('DEAT');
  }

  function section(title, options = {}) {
    const { collapsible = true } = options;
    const wrapper = document.createElement('section');
    wrapper.className = 'detail-section';
    const heading = document.createElement('button');
    heading.type = 'button';
    heading.className = 'detail-section-title';
    const label = document.createElement('span');
    label.className = 'detail-section-label';
    label.textContent = title;
    const body = document.createElement('div');
    body.className = 'detail-section-body';
    if (collapsible) {
      const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      chevron.setAttribute('viewBox', '0 0 24 24');
      chevron.setAttribute('aria-hidden', 'true');
      chevron.setAttribute('class', 'detail-section-chevron');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', 'M6 9l6 6 6-6');
      path.setAttribute('fill', 'none');
      chevron.append(path);
      heading.append(chevron, label);
      heading.setAttribute('aria-expanded', 'true');
      heading.addEventListener('click', () => {
        const collapsed = wrapper.classList.toggle('is-collapsed');
        heading.setAttribute('aria-expanded', String(!collapsed));
        body.hidden = collapsed;
      });
      wrapper.append(heading, body);
      return { wrapper, body };
    }
    heading.append(label);
    wrapper.append(heading, body);
    return { wrapper, body };
  }

  const relationGroupTypes = { Parents: 'PARENT', Siblings: 'SIBLING', 'Partners / spouses': 'PARTNER', Children: 'CHILD' };
  const relationAddTitles = { PARENT: 'Add a parent', SIBLING: 'Add a sibling', PARTNER: 'Add a partner', CHILD: 'Add a child' };

  function addRelationGroup(parent, label, items) {
    const group = document.createElement('div');
    group.className = 'relation-group';
    const heading = document.createElement('div');
    heading.className = 'relation-label';
    heading.textContent = label;
    const list = document.createElement('div');
    list.className = 'relation-list';
    const groupType = relationGroupTypes[label];
    if (!items.length) {
      const empty = makeButton('Not recorded', 'relation-button empty relation-add');
      empty.dataset.addRelation = groupType;
      empty.title = `${relationAddTitles[groupType]} (not recorded)`;
      list.append(empty);
    } else {
      for (const item of items) {
        if (!item.id) {
          const unknown = makeButton(item.label, 'relation-button empty relation-add');
          unknown.dataset.addRelation = groupType;
          if (item.familyId) unknown.dataset.parentFamilyId = item.familyId;
          if (item.parentRole) unknown.dataset.parentRole = item.parentRole;
          unknown.title = item.parentRole
            ? `Add the missing ${item.parentRole === 'HUSB' ? 'father' : 'mother'}: create a new person or select an existing person`
            : relationAddTitles[groupType];
          list.append(unknown);
          continue;
        }
        const wrapper = document.createElement('span');
        wrapper.className = 'relation-item';
        const button = makeButton(item.label, 'relation-button');
        button.dataset.personId = item.id;
        if (item.detail) {
          const detail = document.createElement('span');
          detail.className = 'relation-detail';
          detail.textContent = item.detail;
          button.append(detail);
        }
        wrapper.append(button);
        if (item.familyId) {
          const edit = makeButton('✎', 'relation-edit');
          edit.dataset.editRelationship = groupType;
          edit.dataset.familyId = item.familyId;
          edit.dataset.otherId = item.id;
          edit.title = `Edit relationship with ${item.label}`;
          edit.setAttribute('aria-label', edit.title);
          wrapper.append(edit);
        }
        list.append(wrapper);
      }
    }
    group.append(heading, list);
    parent.append(group);
  }

  function relationshipGroups(person) {
    const parentFamilies = person.parentFamilyIds.map((id) => state.families.get(id)).filter(Boolean);
    const parents = [];
    const siblings = siblingFamiliesOf(person.id);
    for (const family of parentFamilies) {
      const present = [family.husbandId, family.wifeId].filter(Boolean);
      for (const id of present) if (state.people.has(id)) parents.push({ id, label: personName(id), familyId: family.id });
      for (const [parentRole, id] of [['HUSB', family.husbandId], ['WIFE', family.wifeId]]) {
        if (!id) parents.push({ id: '', label: 'Parent not identified', familyId: family.id, parentRole });
      }
    }
    const partners = partnersOf(person.id).map(({ id, family }) => ({
      id, label: personName(id), familyId: family.id
    }));
    const children = [];
    for (const familyId of person.spouseFamilyIds) {
      const family = state.families.get(familyId);
      if (!family) continue;
      for (const id of family.childIds) {
        if (state.people.has(id) && !children.some((child) => child.id === id)) children.push({ id, label: personName(id), familyId: family.id });
      }
    }
    return [
      ['Parents', parents], ['Siblings', [...siblings].map(([id, familyId]) => ({ id, label: personName(id), familyId }))],
      ['Partners / spouses', partners], ['Children', children]
    ];
  }

  function eventTitle(event) {
    if (event.type === 'EVEN' && event.detail) return cleanEventDisplayText(event.detail);
    return cleanEventDisplayText(eventNames[event.type] || event.type);
  }

  // Marriages live in FAM records, so they are gathered from the person's spouse families.
  function marriageEventsFor(person) {
    const result = [];
    for (const family of state.families.values()) {
      if (family.husbandId !== person.id && family.wifeId !== person.id) continue;
      const spouseId = family.husbandId === person.id ? family.wifeId : family.husbandId;
      const spouse = spouseId && state.people.has(spouseId) ? personName(spouseId) : '';
      for (const familyEvent of [family.marriage, family.divorce]) {
        if (!familyEvent) continue;
        result.push({
          ...familyEvent, ordinal: -1, familyId: family.id, spouseId,
          value: [spouse, familyEvent.detail && `(${familyEvent.detail})`].filter(Boolean).join(' ')
        });
      }
    }
    return result;
  }

  function renderEventMedia(lifeEvent) {
    const paths = lifeEvent.mediaPaths || [];
    if (!paths.length) return null;
    const visibleLimit = 4;
    const wrapper = document.createElement('div');
    wrapper.className = 'event-media';
    const label = document.createElement('span');
    label.className = 'event-media-label';
    label.textContent = `📎 ${paths.length} linked media`;
    wrapper.append(label);
    if (!state.mediaIndex) return wrapper;

    const strip = document.createElement('div');
    strip.className = 'event-media-strip';
    const items = [];
    let missing = 0;
    for (const path of paths) {
      const file = resolveMediaFile(path);
      if (!file) { missing += 1; continue; }
      const link = document.createElement('a');
      link.href = mediaUrl(file);
      link.target = '_blank';
      link.rel = 'noopener';
      link.title = file.name;
      if (isImageFile(file)) {
        link.className = 'event-media-thumb';
        const image = document.createElement('img');
        image.src = mediaUrl(file);
        image.alt = file.name;
        image.loading = 'lazy';
        link.append(image);
      } else {
        link.className = 'event-media-file';
        link.textContent = file.name;
      }
      link.hidden = items.length >= visibleLimit;
      items.push(link);
      strip.append(link);
    }
    if (items.length) wrapper.append(strip);
    if (items.length > visibleLimit) {
      const more = makeButton(`+${items.length - visibleLimit} more`, 'event-media-more');
      more.setAttribute('aria-expanded', 'false');
      more.addEventListener('click', () => {
        const expanded = more.getAttribute('aria-expanded') !== 'true';
        items.slice(visibleLimit).forEach((item) => { item.hidden = !expanded; });
        more.setAttribute('aria-expanded', String(expanded));
        more.textContent = expanded ? 'Show less' : `+${items.length - visibleLimit} more`;
      });
      strip.append(more);
    }
    if (missing) {
      const note = document.createElement('span');
      note.className = 'event-media-missing';
      note.textContent = `${missing} not found in media folder`;
      wrapper.append(note);
    }
    return wrapper;
  }

  // --- Map links for place fields -------------------------------------------
  // Every life event with a recorded place gets a small 📍 button beside the
  // place name. Clicking it opens the location on a map site in a new tab.
  // Providers can be switched in Settings; Google Maps is the default.
  const mapProviders = {
    google: {
      label: 'Google Maps',
      url: (place) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`,
    },
    osm: {
      label: 'OpenStreetMap',
      url: (place) => `https://www.openstreetmap.org/search?query=${encodeURIComponent(place)}`,
    },
    bing: {
      label: 'Bing Maps',
      url: (place) => `https://www.bing.com/maps?q=${encodeURIComponent(place)}`,
    },
    mapquest: {
      label: 'MapQuest',
      url: (place) => `https://www.mapquest.com/search/results?query=${encodeURIComponent(place)}`,
    }
  };
  const mapProviderStorageKey = 'kinship-atlas:map-provider';

  function preferredMapProvider() {
    try {
      const saved = localStorage.getItem(mapProviderStorageKey);
      if (saved && mapProviders[saved]) return saved;
    } catch { }
    return 'google';
  }

  function setPreferredMapProvider(provider) {
    if (!mapProviders[provider]) return;
    try { localStorage.setItem(mapProviderStorageKey, provider); } catch { }
  }

  // After the provider changes, every rendered place button names the new site.
  function refreshMapProviderLabels() {
    const label = mapProviders[preferredMapProvider()].label;
    for (const button of document.querySelectorAll('.event-place-map[data-map-place]')) {
      button.title = `Show "${button.dataset.mapPlace}" on ${label}${button.dataset.mapNote || ''}`;
      button.setAttribute('aria-label', button.title);
    }
  }

  // Opens a place on the map site. A right-click / long-press (contextmenu) or
  // Shift+click offers the other provider instead of just following the saved
  // preference.
  function openLocationOnMap(place) {
    const provider = preferredMapProvider();
    const target = mapProviders[provider].url(place);
    const opened = window.open(target, '_blank', 'noopener');
    if (!opened) showToast('The browser blocked the new tab. Allow pop-ups for this page and try again.');
  }

  // The 📍 button itself. When the place is empty the button is not offered.
  // The Historical Gazetteer resolves the recorded place first, so historic
  // spellings (Königsberg, Danzig, Breslau…) open the modern location
  // (Kaliningrad, Gdansk, Wroclaw) that actually exists on today's maps.
  // Region-level places (East Prussia, Co. Clare) keep their historic text.
  // The resolve call is one map read after the first lookup, so this is cheap.
  function makePlaceMapButton(place, className = 'event-place-map') {
    const clean = cleanEventDisplayText(place);
    if (!clean) return null;
    const button = makeButton('', className);
    button.type = 'button';
    const resolved = window.KinshipHistoricalGazetteer?.resolve?.(clean) || null;
    // A town hit with a modern name replaces the historic text (Königsberg →
    // Kaliningrad, Russia). Region hits keep the historic text: a region
    // centroid is not the place the record named, and the historic spelling is
    // the searchable one on the map site.
    const isTownHit = resolved && resolved.precision !== 'region'
      && (resolved.label || '') !== (resolved.historicalName || '');
    const mapPlace = isTownHit
      ? [resolved.label, resolved.country].filter(Boolean).join(', ')
      : clean;
    const historicalNote = isTownHit
      ? ` (recorded as ${resolved.historicalName} — now ${resolved.label})`
      : '';
    button.title = `Show "${mapPlace}" on ${mapProviders[preferredMapProvider()].label}${historicalNote}`;
    button.setAttribute('aria-label', button.title);
    // Kept so changing Select Map Provider can refresh the tooltip without
    // re-rendering the person.
    button.dataset.mapPlace = mapPlace;
    button.dataset.mapNote = historicalNote;
    setButtonContent(button, 'mapPin', '');
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      openLocationOnMap(mapPlace);
    });
    return button;
  }

  function renderEvents(person) {
    const events = [...person.events, ...marriageEventsFor(person)].sort((a, b) => {
      const aYear = Number(yearFrom(a.date)) || 9999;
      const bYear = Number(yearFrom(b.date)) || 9999;
      return aYear - bYear;
    });
    const eventSection = section('Life events');
    if (!events.length) {
      const empty = document.createElement('div');
      empty.className = 'event-detail';
      empty.textContent = 'No events recorded.';
      eventSection.body.append(empty);
    } else {
      const list = document.createElement('div');
      list.className = 'event-list';
      for (const event of events) {
        const item = document.createElement('div');
        item.className = 'event-item';
        if (event.ordinal >= 0 || event.familyId) {
          item.classList.add('event-item-editable');
          if (event.familyId) { item.dataset.familyId = event.familyId; item.dataset.familyEvent = event.type; }
          else item.dataset.eventOrdinal = String(event.ordinal);
          item.tabIndex = 0;
          item.setAttribute('role', 'button');
          item.title = 'Click to edit this event';
        }
        // Create icon for the event type
        const icon = document.createElement('span');
        icon.className = 'event-icon';
        
        // Map event types to appropriate SVG icons from buttonIcons
        const eventIconMap = {
          BIRT: 'birth',
          DEAT: 'death',
          BAPM: 'religion',
          CHR: 'religion',
          CHRA: 'religion',
          BURI: 'burial',
          CREM: 'burial',
          ADOP: 'userPlus',
          BARM: 'religion',
          BASM: 'religion',
          BLES: 'religion',
          CONF: 'religion',
          FCOM: 'religion',
          ORDN: 'religion',
          CENS: 'census',
          GRAD: 'education',
          RETI: 'occupation',
          PROB: 'document',
          WILL: 'document',
          SSN: 'document',
          RESI: 'residence',
          IMMI: 'immigration',
          EMIG: 'emigration',
          NATU: 'immigration',
          MARR: 'marriage',
          DIV: 'targetClear',
          OCCU: 'occupation',
          EDUC: 'education',
          MILT: 'military',
          RELI: 'religion',
          EVEN: 'calendarPlus'
        };
        // Typed EVEN records (e.g. TYPE Arrival / Departure) reuse the icon of their resolved type config.
        const evenConfig = event.type === 'EVEN' ? lifeEventConfigFor(event) : null;
        const iconType = eventIconMap[evenConfig && !evenConfig.custom ? evenConfig.key : event.type] || 'calendarPlus';
        
        // Create the SVG icon using existing createButtonIcon function
        const svg = createButtonIcon(iconType);
        icon.appendChild(svg);
        
        const marker = document.createElement('span');
        marker.className = `event-marker ${event.type === 'RESI' ? 'residence' : event.type === 'OCCU' ? 'occupation' : ['BIRT', 'DEAT'].includes(event.type) ? '' : 'other'}`;
        const body = document.createElement('div');
        const label = document.createElement('div');
        label.className = 'event-label';
        label.textContent = eventTitle(event);
        const detail = document.createElement('div');
        detail.className = 'event-detail';
        const nonPlaceParts = [event.date, event.value, ...event.notes].map(cleanEventDisplayText).filter(Boolean);
        const place = cleanEventDisplayText(event.place);
        if (place) {
          // The place gets its own line with a 📍 button that opens it on a map.
          const placeRow = document.createElement('span');
          placeRow.className = 'event-place-row';
          const placeText = document.createElement('span');
          placeText.textContent = place;
          placeRow.append(placeText);
          const mapButton = makePlaceMapButton(event.place, 'event-place-map');
          if (mapButton) placeRow.append(mapButton);
          detail.append(placeRow);
          if (nonPlaceParts.length) {
            const rest = document.createElement('span');
            rest.className = 'event-detail-rest';
            rest.textContent = nonPlaceParts.join(' · ');
            detail.append(rest);
          }
        } else {
          detail.textContent = nonPlaceParts.join(' · ') || 'Details not recorded';
        }
        body.append(label, detail);
        const sourceIds = [...new Set(event.sources)];
        if (sourceIds.length) {
          const source = document.createElement('span');
          source.className = 'event-source';
          source.textContent = sourceIds.map((id) => {
            const title = cleanEventDisplayText(state.sources.get(id)?.title);
            return title ? `${id}: ${title}` : id;
          }).join(' · ');
          body.append(source);
        }
        const eventMedia = renderEventMedia(event);
        if (eventMedia) body.append(eventMedia);
        item.append(icon, marker, body);
        list.append(item);
      }
      eventSection.body.append(list);
    }
    return eventSection.wrapper;
  }

  function renderKinship(person) {
    const primary = state.people.get(state.primaryPersonId);
    if (!primary) return null;
    const kinSection = section('Relationship to primary person');
    const summary = document.createElement('p');
    summary.className = 'kinship-summary';
    if (primary.id === person.id) {
      summary.textContent = `${person.name} is the primary person.`;
      kinSection.body.append(summary);
      return kinSection.wrapper;
    }
    const graph = kinshipGraph();
    const result = describeKinship(graph, primary.id, person.id);
    if (result.term) {
      const term = document.createElement('strong');
      term.className = 'kinship-term';
      term.textContent = result.term;
      summary.append(`${person.name} is ${primary.name}'s `, term, '.');
    } else {
      summary.textContent = `${person.name} is not a blood relative or close in-law of ${primary.name} in the recorded tree.`;
    }
    kinSection.body.append(summary);

    const addPeople = (label, ids) => {
      const group = document.createElement('div');
      group.className = 'relation-group';
      const heading = document.createElement('div');
      heading.className = 'relation-label';
      heading.textContent = label;
      const list = document.createElement('div');
      list.className = 'relation-list';
      for (const id of ids) {
        const button = makeButton(personName(id), 'relation-button');
        button.dataset.personId = id;
        list.append(button);
      }
      group.append(heading, list);
      kinSection.body.append(group);
    };
    if (result.ancestors?.length) addPeople(result.ancestors.length === 1 ? 'Closest common ancestor' : 'Closest common ancestors', result.ancestors);
    if (result.via) addPeople('Connected through', [result.via]);

    const path = kinshipPath(graph, primary.id, person.id);
    if (!path) {
      const none = document.createElement('div');
      none.className = 'event-detail';
      none.textContent = `No recorded family links connect ${person.name} to ${primary.name}.`;
      kinSection.body.append(none);
    } else {
      const group = document.createElement('div');
      group.className = 'relation-group';
      const heading = document.createElement('div');
      heading.className = 'relation-label';
      heading.textContent = `Recorded path (${path.length} link${path.length === 1 ? '' : 's'})`;
      const list = document.createElement('div');
      list.className = 'kinship-path';
      const start = makeButton(primary.name, 'relation-button');
      start.dataset.personId = primary.id;
      list.append(start);
      for (const step of path) {
        const sex = state.people.get(step.id)?.sex;
        const label = document.createElement('span');
        label.className = 'kinship-step';
        label.textContent = `→ ${step.type === 'parent' ? genderedTerm(sex, 'father', 'mother', 'parent')
          : step.type === 'child' ? genderedTerm(sex, 'son', 'daughter', 'child') : 'spouse/partner'}`;
        const button = makeButton(personName(step.id), 'relation-button');
        button.dataset.personId = step.id;
        list.append(label, button);
      }
      group.append(heading, list);
      kinSection.body.append(group);
    }
    const note = document.createElement('div');
    note.className = 'event-source';
    note.textContent = 'Calculated from relationships recorded in this GEDCOM; confirm against sources before relying on it.';
    kinSection.body.append(note);
    return kinSection.wrapper;
  }

  function primaryPersonStorageKey() {
    return state.fileName ? `kinship-atlas:primary-person:v1:${state.fileName}` : '';
  }

  function loadPrimaryPerson() {
    state.primaryPersonId = '';
    try {
      const saved = readSelection(primaryPersonStorageKey());
      if (saved?.id && state.people.has(saved.id)) state.primaryPersonId = saved.id;
    } catch { }
    syncPrimaryPersonBar();
  }

  function syncPrimaryPersonBar() {
    const primary = state.people.get(state.primaryPersonId);
    elements.primaryPersonBar.hidden = !primary;
    elements.primaryPersonName.textContent = primary ? primary.name : '';
    elements.primaryPersonName.title = primary ? primary.name : '';
    elements.primaryHomeButton.setAttribute('aria-current', String(Boolean(primary) && primary.id === state.selectedId));
  }

  function showPrimaryPersonRelationshipMap() {
    if (!state.people.has(state.primaryPersonId)) return;
    if (state.mediaLibraryMode) setMediaLibraryMode(false);
    if (state.reportsMode) setReportsMode(false);
    if (state.mapMode) setMapMode(false);
    setFocus(state.primaryPersonId);
  }

  function togglePrimaryPerson(personId) {
    const person = state.people.get(personId);
    if (!person) return;
    const clearing = state.primaryPersonId === personId;
    state.primaryPersonId = clearing ? '' : personId;
    const saved = storeSelection(primaryPersonStorageKey(), clearing ? null : { id: person.id, name: person.name });
    syncPrimaryPersonBar();
    renderDetails();
    refreshMapView();
    const suffix = saved ? '' : ' This browser could not remember it after closing.';
    showToast(clearing ? `Primary person cleared.${suffix}` : `${person.name} is now the primary person.${suffix}`);
  }

  function showCardImageChoices() {
    const mediaSection = elements.details.querySelector('.detail-media-section');
    if (!mediaSection) return;
    const showMore = mediaSection.querySelector('.media-show-more');
    if (showMore && showMore.getAttribute('aria-expanded') !== 'true') showMore.click();
    mediaSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    mediaSection.classList.remove('is-choosing-card-image');
    void mediaSection.offsetWidth;
    mediaSection.classList.add('is-choosing-card-image');
    mediaSection.addEventListener('animationend', () => mediaSection.classList.remove('is-choosing-card-image'), { once: true });
    const current = mediaSection.querySelector('.media-primary-button.is-primary') || mediaSection.querySelector('.media-primary-button');
    current?.focus({ preventScroll: true });
    showToast('Select ☆ on an image to make it the card image.');
  }



  // --- Hero image reframing -------------------------------------------------
  // Stores how the card image sits inside its square frame, per person, in
  // browser storage and the helper-backed selections file.
  function heroFrameStorageKey(personId) {
    return `kinship-atlas:hero-frame:${personId}`;
  }

  function loadHeroFrameState(personId, fileName) {
    const saved = readSelection(heroFrameStorageKey(personId));
    // Callers pass either the file's name or the File object; a File serialises
    // to {} in JSON, so the stored side is always the name string.
    const wanted = typeof fileName === 'string' ? fileName : fileName?.name;
    // Older entries stored the File object itself, which serialises to {} in
    // JSON; those match any file so the framing still shows rather than vanishing.
    const savedFile = typeof saved?.file === 'string' ? saved.file : saved?.file?.name;
    if (saved && (!savedFile || savedFile === wanted) && typeof saved.scale === 'number') return saved;
    return null;
  }

  function saveHeroFrameState(personId, framing) {
    return storeSelection(heroFrameStorageKey(personId), framing);
  }

  // The crop fills the entire square frame by default.
  // Only framing values are stored: the original image file is never rewritten,
  // so any framing can be undone by pressing Reset.
  const HERO_CROP_SIZE = 1;
  const HERO_BASE_FIT = 1 / HERO_CROP_SIZE;

  // Panning stops when the photo's edge reaches the square: a photo painted at
  // `scale` of the square's size has half-extent scale/2 against the square's
  // cropSize/2, so the difference is how far it can move. It is never clipped on
  // screen - the image element is large enough to hold the whole photo - so the
  // square travels out to the photo edge instead of the photo being cut off.
  function heroMaxOffset(scale, cropSize = HERO_CROP_SIZE) {
    return Math.max(0, (scale - cropSize) / 2);
  }

  function createHeroFrameRenderer(framing, cropSize = HERO_CROP_SIZE) {
    const clamp = () => {
      framing.scale = Math.min(3, Math.max(1, Number(framing.scale) || 1));
      const maxOffset = heroMaxOffset(framing.scale, cropSize);
      framing.x = Math.min(maxOffset, Math.max(-maxOffset, Number(framing.x) || 0));
      framing.y = Math.min(maxOffset, Math.max(-maxOffset, Number(framing.y) || 0));
    };
    const paint = (img, scale, translateScale) => {
      if (!img) return;
      img.style.transformOrigin = 'center';
      img.style.transform = `translate(${framing.x * translateScale * 100}%, ${framing.y * translateScale * 100}%) scale(${framing.scale * scale})`;
    };
    clamp();
    return {
      // 100% is the fully zoomed-out framing.
      get zoomPercent() { return Math.round(framing.scale * 100); },
      get state() { return { ...framing }; },
      // Both views paint the photo 1/cropSize larger than the crop. Its edges
      // therefore reach past the crop (no gap) and the full photo is always
      // visible around it.
      paintHero(img) { paint(img, HERO_BASE_FIT, 1 / cropSize); },
      paintHelper(img) { paint(img, HERO_BASE_FIT, 1 / cropSize); },
      setOffset(dx, dy) {
        framing.x += dx;
        framing.y += dy;
        clamp();
      },
      zoomBy(direction) {
        // 5% steps of the displayed zoom, so the label and the buttons agree.
        framing.scale = Math.min(3, Math.max(1, framing.scale + direction * 0.05));
        clamp();
      },
      reset() { framing.x = 0; framing.y = 0; framing.scale = 1; },
      get state() { return { ...framing }; }
    };
  }

  // Bigger editor: shows the photo enlarged inside a square stage with a
  // dashed square overlay showing the crop. Drag to pan, wheel or buttons
  // to zoom. "Apply & close" persists; Cancel discards the adjustments.
  function openHeroReframeEditor(person) {
    const cardImage = primaryImageFor(person);
    if (!cardImage) return;
    const saved = loadHeroFrameState(person.id, cardImage.file);
    // 100% is the fully zoomed-out fit (the photo fills the square), so a
    // stored framing scales from there; the minimum is clamped to 1.
    // The file is recorded by name (not the File object): the state is stored
    // as JSON, and a File serialises to {}.
    const working = saved ? { ...saved } : { file: cardImage.file.name, x: 0, y: 0, scale: 1 };

    const dialog = document.createElement('dialog');
    dialog.className = 'hero-frame-editor';
    dialog.innerHTML = `
      <header>
        <h2>Reframe photo — ${person.name}</h2>
        <button type="button" class="dialog-close" aria-label="Close">&times;</button>
      </header>
      <p class="hero-frame-hint">Drag the photo or use the controls to choose what appears inside the square hero frame. The dashed square shows the exact crop.</p>
      <div class="hero-frame-stage">
        <img class="hero-frame-photo" alt="${person.name} — reframing preview">
        <div class="hero-frame-square" aria-hidden="true"></div>
      </div>
      <div class="hero-frame-controls">
        <button type="button" class="hero-frame-replace">Replace portrait</button>
        <span class="hero-frame-controls-spacer"></span>
        <button type="button" class="hero-frame-zoom" data-zoom="out" aria-label="Zoom out">−</button>
        <span class="hero-frame-zoom-value">100%</span>
        <button type="button" class="hero-frame-zoom" data-zoom="in" aria-label="Zoom in">+</button>
        <button type="button" class="hero-frame-reset">Reset</button>
      </div>
      <footer>
        <button type="button" class="button button-secondary hero-frame-cancel">Cancel</button>
        <button type="button" class="button hero-frame-apply">Apply &amp; close</button>
      </footer>`;

    const stage = dialog.querySelector('.hero-frame-stage');
    const img = dialog.querySelector('.hero-frame-photo');
    const zoomValue = dialog.querySelector('.hero-frame-zoom-value');
    const replaceButton = dialog.querySelector('.hero-frame-replace');
    const frameRenderer = createHeroFrameRenderer(working);
    img.src = mediaUrl(cardImage.file);

    const close = () => { dialog.close(); dialog.remove(); };
    replaceButton.disabled = mediaSaveMode() === 'none' || mediaSaveMode() === 'unsupported';
    replaceButton.title = replaceButton.disabled ? 'Select a writable media folder or use the local helper before replacing a portrait' : 'Upload and attach a new portrait image';
    replaceButton.addEventListener('click', () => {
      state.pendingPortraitReplacement = person.id;
      state.pendingUploadPersonId = null;
      close();
      elements.mediaUploadInput.accept = 'image/*';
      elements.mediaUploadInput.click();
    });

    const render = () => {
      frameRenderer.paintHelper(img);
      zoomValue.textContent = `${frameRenderer.zoomPercent}%`;
    };
    render();

    let dragging = null;
    stage.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      dragging = { x: event.clientX, y: event.clientY, offsetX: working.x, offsetY: working.y };
      stage.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    stage.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      const rect = stage.getBoundingClientRect();
      const desiredX = dragging.offsetX + (event.clientX - dragging.x) / (rect.width || 1);
      const desiredY = dragging.offsetY + (event.clientY - dragging.y) / (rect.height || 1);
      frameRenderer.setOffset(desiredX - working.x, desiredY - working.y);
      render();
    });
    stage.addEventListener('pointerup', () => { dragging = null; });
    stage.addEventListener('pointercancel', () => { dragging = null; });

    const zoomStep = (direction) => {
      frameRenderer.zoomBy(direction);
      render();
    };
    dialog.querySelector('[data-zoom="in"]').addEventListener('click', () => zoomStep(1));
    dialog.querySelector('[data-zoom="out"]').addEventListener('click', () => zoomStep(-1));
    stage.addEventListener('wheel', (event) => {
      event.preventDefault();
      zoomStep(event.deltaY < 0 ? 1 : -1);
    }, { passive: false });
    dialog.querySelector('.hero-frame-reset').addEventListener('click', () => {
      frameRenderer.reset();
      render();
    });

    dialog.querySelector('.hero-frame-cancel').addEventListener('click', close);
    dialog.querySelector('.dialog-close').addEventListener('click', close);
    dialog.addEventListener('click', (event) => { if (event.target === dialog) close(); });
    dialog.querySelector('.hero-frame-apply').addEventListener('click', async () => {
      const stored = saveHeroFrameState(person.id, { ...frameRenderer.state, file: cardImage.file.name });
      close();
      renderDetails();
      if (!state.mapMode && !state.reportsMode && !state.mediaLibraryMode) renderGraph();
      const synced = await syncSelectionsToHelper();
      if (stored && synced) showToast('Photo framing saved.');
      else showToast('Photo framing could not be saved. Check browser storage and kinship-selections.json.');
    });

    document.body.append(dialog);
    dialog.showModal();
  }

  function makeHeroReframeButton(person) {
    const reframe = document.createElement('button');
    reframe.type = 'button';
    reframe.className = 'detail-monogram-reframe';
    reframe.title = 'Reframe photo (move, zoom and pan inside the square)';
    reframe.setAttribute('aria-label', 'Reframe the card photo inside its square frame');
    setButtonContent(reframe, 'edit', '');
    reframe.addEventListener('click', (event) => {
      event.stopPropagation();
      openHeroReframeEditor(person);
    });
    return reframe;
  }

  function openHeroImageChooser(personId) {
    const person = state.people.get(personId);
    if (!person) return;

    if (!state.mediaIndex) {
      showToast('Link a media folder first to choose or add a card image.');
      return;
    }

    const dialog = document.createElement('dialog');
    dialog.className = 'hero-image-chooser';
    dialog.innerHTML = `
      <form method="dialog">
        <header>
          <h2>Choose card image for ${person.name}</h2>
          <button type="submit" class="dialog-close" value="close" aria-label="Close">&times;</button>
        </header>
        <div class="chooser-content"></div>
        <footer>
          <button type="submit" class="button button-secondary" value="close">Cancel</button>
        </footer>
      </form>
    `;

    const content = dialog.querySelector('.chooser-content');
    const images = [];

    for (const path of person.mediaPaths) {
      const file = resolveMediaFile(path);
      if (file && isImageFile(file)) {
        images.push({ path, file });
      }
    }

    if (images.length === 0) {
      const note = document.createElement('p');
      note.className = 'chooser-empty';
      note.textContent = 'No attached images found. Add a photo to use as the card image.';
      content.append(note);
    } else {
      const grid = document.createElement('div');
      grid.className = 'chooser-grid';
      for (const { path, file } of images) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'chooser-item';
        item.dataset.mediaPath = path;
        item.setAttribute('aria-label', `Use ${file.name} as card image`);
        const img = document.createElement('img');
        img.src = mediaUrl(file);
        img.alt = file.name;
        item.append(img);
        grid.append(item);
        item.addEventListener('click', () => {
          state.primaryMedia.set(personId, path);
          const saved = savePrimaryMedia();
          render();
          dialog.close();
          showToast(saved ? 'Card image set.' : 'Card image set for this tab; browser storage is unavailable.');
        });
      }
      content.append(grid);
    }

    const addButton = document.createElement('button');
    addButton.type = 'button';
    addButton.className = 'chooser-add-button';
    addButton.textContent = '+ Add new photo or PDF';
    addButton.addEventListener('click', () => {
      state.pendingUploadPersonId = personId;
      dialog.close();
      elements.mediaUploadInput.click();
    });
    content.append(addButton);

    document.body.append(dialog);
    dialog.showModal();

    dialog.addEventListener('close', () => dialog.remove());
  }

  function personHeaderCountries(person) {
    const birth = countryFlagForPlace(person.events.find((event) => event.type === 'BIRT')?.place);
    const death = countryFlagForPlace(person.events.find((event) => event.type === 'DEAT')?.place);
    const countries = [];
    if (birth) countries.push({ label: 'Birth country', ...birth });
    if (death && death.code !== birth?.code) countries.push({ label: 'Death country', ...death });
    return countries;
  }

  let lastDetailsPersonId = null;
  let expandedMediaPersonId = null;
  let justAddedMedia = null;

  function renderDetails() {
    const person = state.people.get(state.selectedId);
    elements.details.replaceChildren();
    // Re-renders for the same person (e.g. after an edit) keep their scroll position.
    if (state.selectedId !== lastDetailsPersonId) {
      elements.details.querySelector('.details-scroll')?.scrollTo?.(0, 0);
      lastDetailsPersonId = state.selectedId;
    }
    syncPrimaryPersonBar();
    if (!person) {
      const empty = document.createElement('div');
      empty.className = 'details-empty';
      const emblem = document.createElement('div'); emblem.className = 'details-emblem'; emblem.textContent = 'K';
      const kicker = document.createElement('div'); kicker.className = 'eyebrow'; kicker.textContent = 'PERSON RECORD';
      const title = document.createElement('h2'); title.textContent = 'No person selected';
      const note = document.createElement('p'); note.textContent = 'Details recorded in the source tree will appear here.';
      empty.append(emblem, kicker, title, note);
      elements.details.append(empty);
      return;
    }
    const hero = document.createElement('header');
    hero.className = 'detail-hero';
    const monogram = document.createElement('div'); monogram.className = 'detail-monogram';
    const cardImage = primaryImageFor(person);
    if (cardImage) {
      monogram.classList.add('has-photo');
      const crop = document.createElement('div');
      crop.className = 'detail-monogram-crop';
      const photo = document.createElement('img');
      photo.className = 'detail-monogram-photo';
      photo.src = mediaUrl(cardImage.file);
      photo.alt = `${person.name} card image`;
      const framing = loadHeroFrameState(person.id, cardImage.file) || { file: cardImage.file, x: 0, y: 0, scale: 1 };
      monogram.classList.add('hero-frame-applied');
      createHeroFrameRenderer(framing).paintHero(photo);
      photo.title = 'Click to reframe this photo';
      photo.addEventListener('click', (event) => {
        event.stopPropagation();
        openHeroReframeEditor(person);
      });
      const changeImage = document.createElement('button');
      changeImage.type = 'button';
      changeImage.className = 'detail-monogram-edit';
      changeImage.dataset.changeCardImage = person.id;
      changeImage.title = 'Choose a different card image';
      changeImage.setAttribute('aria-label', 'Choose a different card image from attached media');
      setButtonContent(changeImage, 'edit', '');
      crop.append(photo);
      monogram.append(crop, changeImage);
      monogram.append(makeHeroReframeButton(person));
    } else {
      monogram.textContent = initials(person.name);
      monogram.classList.add('detail-monogram-placeholder');
      monogram.title = 'Click to choose a card image from attached media or add a new photo';
      monogram.setAttribute('role', 'button');
      monogram.setAttribute('tabindex', '0');
      monogram.dataset.chooseHeroImage = person.id;
    }
    const kicker = document.createElement('div');
    kicker.className = 'eyebrow';
    kicker.textContent = 'PERSON RECORD';
    if (person.sex === 'M' || person.sex === 'F') {
      const sexIcon = document.createElement('span');
      sexIcon.className = 'person-sex-icon';
      sexIcon.setAttribute('aria-hidden', 'true');
      sexIcon.appendChild(createButtonIcon(person.sex === 'M' ? 'male' : 'female'));
      kicker.append(' ', sexIcon);
    }
    const title = document.createElement('h2'); title.textContent = person.name;
    const life = document.createElement('p'); life.className = 'detail-life'; life.textContent = lifespan(person);
    const id = document.createElement('span'); id.className = 'detail-id'; id.textContent = `GEDCOM @${person.id}@`;
    const portraitRow = document.createElement('div');
    portraitRow.className = 'detail-portrait-row';
    portraitRow.append(monogram);
    const countries = personHeaderCountries(person);
    if (countries.length) {
      const countryList = document.createElement('div');
      countryList.className = 'detail-countries';
      for (const country of countries) {
        const row = document.createElement('div');
        row.className = 'detail-country';
        const flag = document.createElement('img');
        flag.src = `flags/4x3/${country.file}`;
        flag.alt = '';
        const text = document.createElement('span');
        const label = document.createElement('span');
        label.className = 'detail-country-label';
        label.textContent = country.label;
        const name = document.createElement('span');
        name.textContent = country.country;
        text.append(label, name);
        row.append(flag, text);
        countryList.append(row);
      }
      portraitRow.append(countryList);
    }
    hero.append(portraitRow, kicker, title, life, id);
    const personActions = document.createElement('div');
    personActions.className = 'person-action-row';
    const iconButton = (icon, text, className = 'research-button') => {
      const button = makeButton('', className);
      setButtonContent(button, icon, text);
      return button;
    };
    const summaryEditButton = iconButton('edit', 'Edit person details');
    summaryEditButton.dataset.editPersonSummary = person.id;
    const addEventButton = iconButton('calendarPlus', 'Add Life Event');
    addEventButton.dataset.addLifeEvent = person.id;
    const addRelativeButton = iconButton('userPlus', 'Add relative');
    addRelativeButton.dataset.addRelative = person.id;
    personActions.append(summaryEditButton, addEventButton, addRelativeButton);
    const isPrimaryPerson = state.primaryPersonId === person.id;
    const primaryPersonButton = iconButton(isPrimaryPerson ? 'targetClear' : 'target', isPrimaryPerson ? 'Clear primary person' : 'Set as primary person', `research-button primary-person-toggle${isPrimaryPerson ? ' is-primary' : ''}`);
    primaryPersonButton.dataset.primaryPerson = person.id;
    primaryPersonButton.setAttribute('aria-pressed', String(isPrimaryPerson));
    primaryPersonButton.title = isPrimaryPerson
      ? 'Stop using this person as the primary person'
      : state.primaryPersonId ? `Replace ${personName(state.primaryPersonId)} as the primary person` : 'Show relationships to this person and add a Home Person button';
    personActions.append(primaryPersonButton);
    // Add to / Remove from favourites, beside the primary-person button and in
    // the same button style. The label changes with the person's state.
    const favourite = isFavourite(person.id);
    const favouriteButton = makeButton('', `research-button favourite-toggle${favourite ? ' is-favourite' : ''}`);
    favouriteButton.type = 'button';
    favouriteButton.dataset.favouriteToggle = person.id;
    favouriteButton.setAttribute('aria-pressed', String(favourite));
    favouriteButton.title = favourite ? 'Remove this person from favourites' : 'Add this person to favourites';
    favouriteButton.append(createButtonIcon('heart'));
    const favouriteLabel = document.createElement('span');
    favouriteLabel.className = 'favourite-toggle-label';
    favouriteLabel.textContent = favourite ? 'Remove Favourite' : 'Add to Favourites';
    favouriteButton.append(favouriteLabel);
    personActions.append(favouriteButton);
    const printButton = iconButton('print', 'Print record');
    printButton.dataset.printPerson = person.id;
    printButton.title = 'Print this person record on A4 (attached media is left out)';
    personActions.append(printButton);
    const saveRecordButton = iconButton('save', 'Save to GEDCOM', 'research-button gedcom-save-record');
    saveRecordButton.dataset.saveGedcom = 'true';
    saveRecordButton.title = `Write the unsaved changes to ${state.fileName}`;
    saveRecordButton.hidden = !state.gedcomDirty;
    saveRecordButton.disabled = state.gedcomSaving;
    personActions.append(saveRecordButton);
    if (isRecordedDeceased(person)) {
      const researchButton = iconButton('search', 'Search Public Records');
      researchButton.dataset.publicRecordsSearch = person.id;
      researchButton.title = 'Search public record services for this person';
      researchButton.setAttribute('aria-label', 'Search Public Records');
      personActions.append(researchButton);
    }
    const deletePersonButton = iconButton('trash', 'Delete person', 'research-button person-delete-button');
    deletePersonButton.dataset.deletePerson = person.id;
    deletePersonButton.disabled = state.people.size < 2 || state.gedcomSaving;
    deletePersonButton.title = state.people.size < 2
      ? 'The only person in a tree cannot be deleted'
      : 'Remove this person and all links to them from the GEDCOM file';
    personActions.append(deletePersonButton);
    hero.append(personActions);
    elements.details.append(hero);
    const kinship = renderKinship(person);
    if (kinship) elements.details.append(kinship);
    const relationSection = section('Relationships');
    for (const [label, items] of relationshipGroups(person)) addRelationGroup(relationSection.body, label, items);
    elements.details.append(relationSection.wrapper);
    elements.details.append(renderEvents(person));
    const media = renderMedia(person);
    if (media) elements.details.append(media);
    // The hero (card image, birth country, name, action buttons) is a fixed
    // header: everything below it scrolls in its own container instead of the
    // hero scrolling away with the rest.
    const scroll = document.createElement('div');
    scroll.className = 'details-scroll';
    while (elements.details.childNodes.length > 1) scroll.append(elements.details.childNodes[1]);
    elements.details.append(scroll);
  }

  function renderMedia(person) {
    const mediaSection = document.createElement('section');
    mediaSection.className = 'detail-section detail-media-section';
    const heading = document.createElement('button');
    heading.type = 'button';
    heading.className = 'detail-section-title';
    heading.setAttribute('aria-expanded', 'true');
    const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    chevron.setAttribute('viewBox', '0 0 24 24');
    chevron.setAttribute('aria-hidden', 'true');
    chevron.setAttribute('class', 'detail-section-chevron');
    const chevronPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    chevronPath.setAttribute('d', 'M6 9l6 6 6-6');
    chevronPath.setAttribute('fill', 'none');
    chevron.append(chevronPath);
    const headingLabel = document.createElement('span');
    headingLabel.className = 'detail-section-label';
    headingLabel.textContent = `Attached files (${person.mediaPaths.length})`;
    heading.append(chevron, headingLabel);
    const mediaBody = document.createElement('div');
    mediaBody.className = 'detail-section-body';
    heading.addEventListener('click', () => {
      const collapsed = mediaSection.classList.toggle('is-collapsed');
      heading.setAttribute('aria-expanded', String(!collapsed));
      mediaBody.hidden = collapsed;
    });
    mediaSection.append(heading, mediaBody);

    const actions = document.createElement('div');
    actions.className = 'media-actions';
    const saveMode = mediaSaveMode();
    if (saveMode !== 'unsupported') {
      const addButton = makeButton('Add file', 'media-add-button');
      addButton.dataset.addMediaFor = person.id;
      addButton.disabled = saveMode === 'none';
      addButton.title = saveMode === 'folder'
        ? 'Add a photo, PDF or document to the selected folder'
        : saveMode === 'helper'
          ? `Add a photo, PDF or document; saved by the local helper to ${state.mediaHelper.folder}`
          : 'Select a media folder before adding files';
      actions.append(addButton);
    }
    // Open this person's media folder in File Explorer, focused. With a media
    // folder opened in the tab this still works when the local helper reveals
    // it; through the launcher it always can.
    const openFolderButton = makeButton('Open media folder', 'media-open-folder-button');
    openFolderButton.type = 'button';
    openFolderButton.dataset.openMediaFolderFor = person.id;
    openFolderButton.title = 'Open this person\'s media folder in File Explorer';
    if (!state.mediaHelper?.reveal && !state.mediaDirectoryHandle) openFolderButton.disabled = true;
    actions.append(openFolderButton);
    mediaBody.append(actions);

    if (!person.mediaPaths.length) {
      const note = document.createElement('div');
      note.className = 'event-detail';
      note.textContent = 'No files attached yet.';
      mediaBody.append(note);
      return mediaSection;
    }

    if (!state.mediaIndex) {
      const note = document.createElement('div');
      note.className = 'event-detail';
      note.textContent = 'Link the media folder to view these files.';
      mediaBody.append(note);
      return mediaSection;
    }

    const makeRevealButton = (mediaPath) => {
      const revealButton = makeButton('📂', 'media-reveal-button');
      revealButton.dataset.revealMedia = mediaPath;
      revealButton.setAttribute('aria-label', 'Open the media folder in a new tab');
      revealButton.title = 'Open media folder in a new tab (Shift+click to change the saved path)';
      return revealButton;
    };
    const grid = document.createElement('div');
    grid.className = 'media-grid';
    mediaBody.append(grid);
    const mediaItems = [];
    const primaryImage = primaryImageFor(person);
    const linkedEvents = new Map();
    for (const lifeEvent of [...person.events, ...marriageEventsFor(person)]) {
      const year = yearFrom(lifeEvent.date);
      for (const mediaPath of lifeEvent.mediaPaths || []) {
        if (!linkedEvents.has(mediaPath)) linkedEvents.set(mediaPath, []);
        linkedEvents.get(mediaPath).push(`${eventTitle(lifeEvent)}${year ? ` ${year}` : ''}`);
      }
    }
    const mediaTitle = (file, mediaPath) => linkedEvents.has(mediaPath)
      ? `${file.name}\nLinked to: ${linkedEvents.get(mediaPath).join(', ')}`
      : file.name;
    let missing = 0;
    const markJustAdded = (item, path) => {
      if (justAddedMedia?.personId === person.id && justAddedMedia.paths.has(path)) item.classList.add('is-just-added');
    };
    for (const path of person.mediaPaths) {
      const file = resolveMediaFile(path);
      if (!file) {
        missing += 1;
        continue;
      }
      if (isImageFile(file)) {
        const item = document.createElement('div');
        item.className = 'media-image-item';
        const link = document.createElement('a');
        link.className = 'media-image-link';
        link.href = mediaUrl(file);
        link.target = '_blank';
        link.rel = 'noopener';
        link.title = mediaTitle(file, path);
        const image = document.createElement('img');
        image.loading = 'lazy';
        image.decoding = 'async';
        image.src = mediaThumbnailUrl(file) || mediaUrl(file);
        image.alt = file.name;
        link.append(image);
        const isPrimary = primaryImage?.path === path;
        const primaryButton = makeButton(isPrimary ? '★' : '☆', `media-primary-button${isPrimary ? ' is-primary' : ''}`);
        primaryButton.dataset.personId = person.id;
        primaryButton.dataset.primaryMedia = path;
        primaryButton.setAttribute('aria-pressed', String(isPrimary));
        primaryButton.setAttribute('aria-label', isPrimary ? 'Primary card image' : 'Set as primary card image');
        primaryButton.title = isPrimary ? 'Primary card image' : 'Set as primary card image';
        const unlinkButton = makeButton('🗑', 'media-remove-button');
        unlinkButton.dataset.personId = person.id;
        unlinkButton.dataset.unlinkMedia = path;
        unlinkButton.setAttribute('aria-label', 'Unlink image from this person; file will remain in the media folder');
        unlinkButton.title = 'Unlink from person (file remains in folder)';
        item.append(link, primaryButton, unlinkButton);
        // Classify the file the same way the Media page does.
        item.append(mediaClassifyControl(path, file.name));
        markJustAdded(item, path);
        item.hidden = mediaItems.length >= 4;
        mediaItems.push(item);
        grid.append(item);
      } else {
        // A document, a PDF or a TIF: an icon tile that opens the attachment
        // viewer (text and HTML inline, PDF in the browser, Word externally).
        const item = document.createElement('div');
        item.className = 'media-document-item';
        item.dataset.documentItem = path;
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'media-document-open';
        open.title = mediaTitle(file, path);
        open.append(attachmentTypeBadge(file.name, 'attachment-type-icon-small'));
        const label = document.createElement('span');
        label.className = 'media-document-name';
        label.textContent = file.name;
        const type = document.createElement('span');
        type.className = 'media-document-type';
        type.textContent = attachmentKindLabel(file.name);
        open.append(label, type);
        open.addEventListener('click', () => {
          openAttachmentPreview({ file, path, name: file.name, people: [person.name], event: [...(linkedEvents.get(path) || [])].join(', ') });
        });
        const unlinkButton = makeButton('🗑', 'media-remove-button');
        unlinkButton.dataset.personId = person.id;
        unlinkButton.dataset.unlinkMedia = path;
        unlinkButton.setAttribute('aria-label', 'Unlink this file from this person; the file remains in the media folder');
        unlinkButton.title = 'Unlink from person (file remains in folder)';
        item.append(open, unlinkButton);
        item.append(mediaClassifyControl(path, file.name));
        markJustAdded(item, path);
        item.hidden = mediaItems.length >= 4;
        mediaItems.push(item);
        grid.append(item);
      }
    }
    if (mediaItems.length > 4) {
      let expanded = expandedMediaPersonId === person.id;
      const showMoreButton = makeButton('', 'media-show-more');
      const applyExpanded = () => {
        mediaItems.slice(4).forEach((item) => { item.hidden = !expanded; });
        showMoreButton.setAttribute('aria-expanded', String(expanded));
        showMoreButton.textContent = expanded ? 'Show less' : 'Show more';
      };
      applyExpanded();
      showMoreButton.addEventListener('click', () => {
        expanded = !expanded;
        expandedMediaPersonId = expanded ? person.id : null;
        applyExpanded();
      });
      mediaBody.append(showMoreButton);
    }
    if (missing === person.mediaPaths.length) {
      const note = document.createElement('div');
      note.className = 'event-detail';
      note.textContent = 'No referenced files were found in the selected folder.';
      mediaBody.append(note);
    } else if (missing) {
      const note = document.createElement('div');
      note.className = 'event-source';
      note.textContent = `${missing} referenced file${missing === 1 ? '' : 's'} not found.`;
      mediaBody.append(note);
    }
    return mediaSection;
  }

  function computeMediaLibraryCacheKey() {
    const folderCount = state.folderMediaFiles ? state.folderMediaFiles.size : 0;
    return `${state.gedcomRecords.length}:${state.people.size}:${state.families.size}:${state.gedcomDirty ? 'dirty' : 'clean'}:${folderCount}`;
  }

  function getMediaLibraryEntries() {
    const cacheKey = computeMediaLibraryCacheKey();
    if (state.mediaLibraryCache && state.mediaLibraryCacheKey === cacheKey) {
      return state.mediaLibraryCache;
    }
    const entries = new Map();
    const entriesByFile = new Map();
    const ensureEntry = (path) => {
      if (!path) return null;
      const file = resolveMediaFile(path);
      const displayPath = file ? state.mediaRelativePaths.get(file) || file.name : path;
      const key = normalizeMediaPath(path);
      if (!key) return null;
      let entry = file ? entriesByFile.get(file) : null;
      if (!entry) entry = entries.get(key);
      if (!entry) {
        entry = { key, path: displayPath, file, aliases: new Set(), people: new Map(), events: new Set(), searchText: '' };
        entries.set(key, entry);
      }
      entry.aliases.add(key);
      if (file) entry.file = file;
      if (file) entriesByFile.set(file, entry);
      return entry;
    };
    const linkPerson = (path, personId, mediaPath = path, event = '') => {
      const entry = ensureEntry(path);
      if (!entry) return;
      const person = state.people.get(personId);
      if (person) {
        if (!entry.people.has(personId)) entry.people.set(personId, { person, path: mediaPath });
        if (event) entry.events.add(`${person.name} · ${event}`);
      }
    };
    const sourcePeople = new Map();
    const linkSourcePeople = (sourceIds, personIds) => {
      for (const sourceId of sourceIds || []) {
        if (!sourcePeople.has(sourceId)) sourcePeople.set(sourceId, new Set());
        for (const personId of personIds) if (state.people.has(personId)) sourcePeople.get(sourceId).add(personId);
      }
    };
    for (const person of state.people.values()) {
      linkSourcePeople(person.sourceIds, [person.id]);
      for (const event of person.events) linkSourcePeople(event.sources, [person.id]);
    }
    for (const family of state.families.values()) {
      const familyPeople = [family.husbandId, family.wifeId, ...(family.childIds || [])];
      linkSourcePeople(family.sourceIds, familyPeople);
      for (const event of [family.marriage, family.divorce]) linkSourcePeople(event?.sources, familyPeople);
    }
    const linkedPeopleForSource = (sourceId) => [...(sourcePeople.get(sourceId) || [])];
    const linkedFiles = mediaRecordFiles(state.gedcomRecords);

    for (const [objectId, paths] of linkedFiles) {
      for (const path of paths) ensureEntry(path);
    }

    for (const person of state.people.values()) {
      for (const path of person.mediaPaths) linkPerson(path, person.id, path);
      for (const event of person.events) {
        for (const path of event.mediaPaths || []) linkPerson(path, person.id, path, eventTitle(event));
      }
    }
    for (const family of state.families.values()) {
      const personIds = [family.husbandId, family.wifeId, ...(family.childIds || [])].filter((id) => state.people.has(id));
      for (const event of [family.marriage, family.divorce].filter(Boolean)) {
        for (const path of event.mediaPaths || []) {
          ensureEntry(path);
          for (const personId of personIds) linkPerson(path, personId, path, eventTitle(event));
        }
      }
    }

    // Files picked from the linked media folder are library items in their own
    // right, whether or not the GEDCOM references them. They carry no person
    // links, but the user still needs to see and scan them.
    for (const [relativePath, file] of state.folderMediaFiles || []) {
      const entry = ensureEntry(relativePath);
      if (entry && !entry.file) entry.file = file;
    }
    for (const record of state.gedcomRecords) {
      const paths = new Set();
      for (const line of record.lines.slice(1)) {
        const field = parseGedcomField(line);
        if (field?.tag === 'FILE' && field.value.trim()) paths.add(field.value.trim());
        if (field?.tag === 'OBJE') {
          const objectPaths = linkedFiles.get(splitXref(field.value)) || [];
          for (const path of objectPaths) paths.add(path);
        }
      }
      if (!paths.size) continue;
      let personIds = [];
      let eventLabel = '';
      if (record.tag === 'INDI') {
        if (state.people.has(record.xref)) personIds = [record.xref];
      } else if (record.tag === 'FAM') {
        const family = state.families.get(record.xref);
        personIds = family ? [family.husbandId, family.wifeId, ...(family.childIds || [])].filter((id) => state.people.has(id)) : [];
      } else if (record.tag === 'SOUR') {
        personIds = linkedPeopleForSource(record.xref);
      }
      for (const path of paths) {
        ensureEntry(path);
        for (const personId of personIds) linkPerson(path, personId, path, eventLabel);
      }
    }
    const result = [...entries.values()].sort((a, b) => (a.file?.name || a.path).localeCompare(b.file?.name || b.path, undefined, { sensitivity: 'base' }));
    for (const entry of result) {
      const names = [...entry.people.values()].map(({ person }) => person.name).join(' ');
      // The type wording is searchable too, so "word" finds a .docx and "html"
      // finds a page without typing its extension.
      const name = entry.file?.name || entry.path;
      entry.searchText = `${name} ${names} ${attachmentKindLabel(name)} ${attachmentBadge(name)}`.toLocaleLowerCase();
    }
    state.mediaLibraryCache = result;
    state.mediaLibraryCacheKey = cacheKey;
    return result;
  }

  function mediaEntryAnalysis(entry) {
    if (!state.mediaFaceAnalysis) state.mediaFaceAnalysis = loadMediaFaceAnalysis();
    // Results are stored under the normalised FILE path, which is exactly the
    // entry key, so no alias lookup is needed here.
    return state.mediaFaceAnalysis.images[entry.key] || null;
  }



  // Persists media types and tells the helper to save them, then repaints the
  // library so every card and badge reflects the new classification.
  async function syncMediaSelections() {
    await persistActiveSession();
    renderMediaLibrary();
    return true;
  }

  // Applies one classification to every selected media item, then redraws once.
  function applyBulkMediaClassification(entries, value) {
    if (!value || !entries.length) return 0;
    for (const entry of entries) {
      // One entry may have earlier aliases (an old path spelling); they all
      // collapse onto the entry's own key so no screen shows a stale type.
      for (const alias of entry.aliases || new Set([entry.key])) {
        if (alias !== entry.key) state.mediaTypes.delete(alias);
      }
      state.mediaTypes.set(entry.key, value);
    }
    const saved = saveMediaTypes();
    void syncMediaSelections();
    renderMediaLibrary();
    if (!saved) showToast('Classification saved for this tab only; browser storage is unavailable.');
    return entries.length;
  }

  // Shows or clears the spinner inside the Scan faces button. The label keeps
  // naming what is happening, because the button stays on screen throughout.
  function setMediaScanButtonState(running, label) {
    const button = document.querySelector('#mediaLibraryScanButton');
    if (!button) return;
    button.disabled = running;
    button.classList.toggle('is-scanning', running);
    button.setAttribute('aria-busy', running ? 'true' : 'false');
    if (running) {
      const spinner = document.createElement('span');
      spinner.className = 'media-scan-spinner';
      spinner.setAttribute('aria-hidden', 'true');
      button.replaceChildren(spinner, document.createTextNode(label || 'Scanning…'));
    } else setButtonContent(button, 'scanFace', 'Scan faces');
  }

  // Scans only the media files currently listed in the library — the same
  // filtered/sorted set the cards are drawn from — then opens the results screen
  // where the user applies the Portrait classification.
  async function scanMediaFaces() {
    if (state.mediaFaceScanRunning) return;
    const scanner = window.KinshipFaceScan;
    if (!scanner?.isAvailable()) {
      showToast('Face scanning is not available in this browser.');
      return;
    }
    const images = visibleMediaLibraryEntries().filter((entry) => entry.file && isImageFile(entry.file));
    if (!images.length) {
      showToast('No images in the current list to scan.');
      return;
    }
    state.mediaFaceScanRunning = true;
    if (!state.mediaFaceAnalysis) state.mediaFaceAnalysis = loadMediaFaceAnalysis();
    setMediaScanButtonState(true, 'Loading model…');
    let scanned = 0;
    // Results collected here and only committed to the cache once the run
    // completes, so a model failure never leaves half-scanned entries behind.
    const results = new Map();
    let failure = null;
    let skipped = 0;
    try {
      // One initialisation covers every image; a missing or broken model aborts
      // before any image is scanned.
      await scanner.initialise();
      setMediaScanButtonState(true, `Scanning 0/${images.length}`);
      for (const entry of images) {
        // An explicit Scan faces run always rechecks the files in view. Cached
        // zero-face results must never make a later click appear successful
        // without actually examining the images.
        try {
          const result = await scanner.analyse(entry.file);
          results.set(entry.key, { ...result, size: entry.file.size, lastModified: entry.file.lastModified });
        } catch (error) {
          if (error && String(error.message || error).includes('image_unreadable')) {
            results.set(entry.key, null);
            skipped += 1;
          } else {
            failure = error;
            break;
          }
        }
        scanned += 1;
        setMediaScanButtonState(true, `Scanning ${scanned}/${images.length}`);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    } catch (error) {
      failure = error;
    } finally {
      state.mediaFaceScanRunning = false;
      setMediaScanButtonState(false);
    }
    if (failure) {
      const modelFailed = failure.code === 'FACE_MODEL_LOAD_FAILED';
      showToast(modelFailed
        ? 'Face scan failed: the face detector model could not be loaded. Please restart Kinship Atlas and try again.'
        : failure.code === 'FACE_RUNTIME_LOAD_FAILED'
          ? 'Face scan failed: the local face detector runtime could not be loaded.'
          : 'Face scan failed before every image could be processed.');
      renderMediaLibrary();
      return;
    }
    for (const [key, result] of results) {
      if (result) state.mediaFaceAnalysis.images[key] = result;
      else delete state.mediaFaceAnalysis.images[key];
    }
    saveMediaFaceAnalysis();
    // Only images that still need the Portrait classification are offered:
    // ones already classified stay untouched so a re-scan shows nothing to do.
    const withFaces = images.filter((entry) => results.get(entry.key)?.hasFace);
    const matches = withFaces.filter((entry) => state.mediaTypes.get(entry.key) !== 'portrait');
    renderMediaLibrary();
    showToast(`Face scan finished: ${withFaces.length} of ${scanned} image${scanned === 1 ? '' : 's'} contain a face.${skipped ? ` ${skipped} unreadable image${skipped === 1 ? ' was' : 's were'} skipped.` : ''}`);
    if (!matches.length) {
      if (withFaces.length) {
        showToast('Nothing to update, all images with faces already classified as a portrait.');
      } else {
        openFaceScanResults(matches, scanned);
      }
      return;
    }
    openFaceScanResults(matches, scanned);
  }

  // Results screen for one scan run: the scanned images that contain a face and
  // are not yet Portrait, each with a tick box, plus a bulk action at the foot.
  function openFaceScanResults(matches, scannedCount) {
    const dialog = document.createElement('dialog');
    dialog.className = 'profile-review-dialog face-scan-results-dialog';
    dialog.innerHTML = `
      <header>
        <h2>Faces detected</h2>
        <button type="button" class="dialog-close" aria-label="Close">&times;</button>
      </header>
      <p class="profile-review-hint"></p>
      <div class="profile-review-list face-scan-results-list"></div>
      <footer>
        <button type="button" class="button button-quiet face-scan-toggle-selection" disabled>Select all</button>
        <button type="button" class="button button-secondary face-scan-cancel">Close</button>
        <button type="button" class="button button-primary face-scan-apply" disabled>Apply Portrait classification</button>
      </footer>`;
    const list = dialog.querySelector('.face-scan-results-list');
    const applyButton = dialog.querySelector('.face-scan-apply');
    const toggleSelectionButton = dialog.querySelector('.face-scan-toggle-selection');
    dialog.querySelector('.profile-review-hint').textContent = matches.length
      ? `${matches.length} of ${scannedCount} scanned image${scannedCount === 1 ? '' : 's'} ${matches.length === 1 ? 'contains' : 'contain'} a face. Tick the ones to classify as Portrait; nothing changes until you apply.`
      : `None of the ${scannedCount} scanned image${scannedCount === 1 ? '' : 's'} contain a face.`;
    const close = () => { dialog.close(); dialog.remove(); renderMediaLibrary(); };
    const updateApplyState = () => {
      const selectable = [...list.querySelectorAll('input[type="checkbox"]:not(:disabled)')];
      const checked = selectable.filter((input) => input.checked);
      const count = checked.length;
      applyButton.disabled = !count;
      applyButton.textContent = count ? `Apply Portrait to ${count} selected` : 'Apply Portrait classification';
      toggleSelectionButton.disabled = !selectable.length;
      toggleSelectionButton.textContent = selectable.length && checked.length === selectable.length ? 'Deselect all' : 'Select all';
    };
    for (const entry of matches) {
      const analysis = mediaEntryAnalysis(entry);
      const row = document.createElement('div');
      row.className = 'profile-review-row';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = true;
      check.dataset.mediaKey = entry.key;
      check.setAttribute('aria-label', `Select ${entry.file.name}`);
      const preview = document.createElement('img');
      preview.src = mediaUrl(entry.file);
      preview.alt = '';
      preview.className = 'profile-review-thumb';
      const text = document.createElement('span');
      const name = document.createElement('strong');
      name.textContent = entry.file.name;
      const detail = document.createElement('span');
      detail.className = 'profile-review-detail';
      const faces = analysis?.faceCount || 0;
      detail.textContent = `${faces} face${faces === 1 ? '' : 's'} detected · ${mediaTypeLabel(state.mediaTypes.get(entry.key))}`;
      text.append(name, detail);
      row.append(check, preview, text);
      list.append(row);
    }
    list.addEventListener('change', updateApplyState);
    toggleSelectionButton.addEventListener('click', () => {
      const selectable = [...list.querySelectorAll('input[type="checkbox"]:not(:disabled)')];
      const select = selectable.some((input) => !input.checked);
      selectable.forEach((input) => { input.checked = select; });
      updateApplyState();
    });
    applyButton.addEventListener('click', () => {
      const chosen = [];
      for (const check of list.querySelectorAll('input[type="checkbox"]:checked')) {
        const entry = matches.find((item) => item.key === check.dataset.mediaKey);
        if (entry) chosen.push(entry);
      }
      const applied = applyBulkMediaClassification(chosen, 'portrait');
      // The classification is done, so the review dialog closes: the Media
      // Library's own portrait view reflects the change immediately.
      if (applied) close();
      if (applied) showToast(`${applied} image${applied === 1 ? '' : 's'} classified as Portrait.`);
    });
    dialog.querySelector('.face-scan-cancel').addEventListener('click', close);
    dialog.querySelector('.dialog-close').addEventListener('click', close);
    dialog.addEventListener('click', (event) => { if (event.target === dialog) close(); });
    document.body.append(dialog);
    updateApplyState();
    dialog.showModal();
  }

  // Review only media explicitly classified as Portrait and attached directly
  // to the person. Keep the order recorded on the person record so "first"
  // means the first attached portrait, rather than a detector score or filename.
  function portraitEntriesForPerson(personId, entries) {
    const person = state.people.get(personId);
    if (!person) return [];
    const portraits = [];
    const seen = new Set();
    for (const path of person.mediaPaths) {
      const file = resolveMediaFile(path);
      if (!file || !isImageFile(file)) continue;
      const entry = entries.find((item) => item.file === file && state.mediaTypes.get(item.key) === 'portrait');
      if (entry && !seen.has(entry.key)) {
        seen.add(entry.key);
        portraits.push({ entry, path });
      }
    }
    return portraits;
  }

  // Suggest a change only when the image currently displayed for the person is
  // not itself classified as Portrait. This includes people with no resolvable
  // hero image when a Portrait is attached.
  function profileImageCandidates() {
    const entries = getMediaLibraryEntries();
    const candidates = [];
    for (const person of sortedPeople(state.people.keys())) {
      const portraits = portraitEntriesForPerson(person.id, entries);
      if (!portraits.length) continue;
      const current = primaryImageFor(person);
      const currentEntry = current ? entries.find((entry) => entry.file === current.file) : null;
      if (currentEntry && state.mediaTypes.get(currentEntry.key) === 'portrait') continue;
      candidates.push({ person, entry: portraits[0].entry, path: portraits[0].path, current });
    }
    return candidates;
  }

  function openProfileImageReview() {
    const candidates = profileImageCandidates();
    const dialog = document.createElement('dialog');
    dialog.className = 'profile-review-dialog';
    dialog.innerHTML = `
      <header>
        <h2>Profile card images</h2>
        <button type="button" class="dialog-close" aria-label="Close">&times;</button>
      </header>
      <p class="profile-review-hint">People with an attached image classified as Portrait whose current card image is not a Portrait. The first attached portrait is suggested; nothing changes until you apply it.</p>
      <div class="profile-review-list"></div>
      <footer>
        <button type="button" class="button button-secondary profile-review-toggle-selection" disabled>Select all</button>
        <button type="button" class="button button-secondary profile-review-cancel">Close</button>
        <button type="button" class="button profile-review-apply" disabled>Update selected</button>
      </footer>`;
    const list = dialog.querySelector('.profile-review-list');
    const applyButton = dialog.querySelector('.profile-review-apply');
    const toggleSelectionButton = dialog.querySelector('.profile-review-toggle-selection');
    const close = () => { dialog.close(); dialog.remove(); };
    const updateApplyState = () => {
      const selectable = [...list.querySelectorAll('input[type="checkbox"]')];
      const selected = selectable.filter((input) => input.checked);
      applyButton.disabled = !selected.length;
      applyButton.textContent = selected.length ? `Update ${selected.length} selected` : 'Update selected';
      toggleSelectionButton.disabled = !selectable.length;
      toggleSelectionButton.textContent = selectable.length && selected.length === selectable.length ? 'Deselect all' : 'Select all';
    };
    for (const { person, entry, path, current } of candidates) {
      const row = document.createElement('label');
      row.className = 'profile-review-row';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = true;
      check.dataset.profilePerson = person.id;
      check.dataset.profilePath = path;
      const preview = document.createElement('img');
      preview.src = mediaUrl(entry.file);
      preview.alt = '';
      preview.className = 'profile-review-thumb';
      const text = document.createElement('span');
      const name = document.createElement('strong');
      name.textContent = person.name;
      const detail = document.createElement('span');
      detail.className = 'profile-review-detail';
      detail.textContent = `${current ? `Current: ${current.file.name}` : 'No card image'} · suggested: ${entry.file.name}`;
      text.append(name, detail);
      row.append(check, preview, text);
      list.append(row);
    }
    if (!candidates.length) {
      const empty = document.createElement('p');
      empty.className = 'media-library-empty';
      empty.textContent = 'No people need a profile card image update.';
      list.append(empty);
    }
    list.addEventListener('change', updateApplyState);
    toggleSelectionButton.addEventListener('click', () => {
      const selectable = [...list.querySelectorAll('input[type="checkbox"]')];
      const select = selectable.some((input) => !input.checked);
      selectable.forEach((input) => { input.checked = select; });
      updateApplyState();
    });
    updateApplyState();
    applyButton.addEventListener('click', () => {
      let updated = 0;
      for (const check of list.querySelectorAll('input[type="checkbox"]:checked')) {
        state.primaryMedia.set(check.dataset.profilePerson, check.dataset.profilePath);
        updated += 1;
      }
      const saved = savePrimaryMedia();
      void syncMediaSelections();
      close();
      render();
      renderMediaLibrary();
      if (!saved) showToast('Card images updated for this tab; browser storage is unavailable.');
      else showToast(`Updated ${updated} profile card image${updated === 1 ? '' : 's'}.`);
    });
    dialog.querySelector('.profile-review-cancel').addEventListener('click', close);
    dialog.querySelector('.dialog-close').addEventListener('click', close);
    dialog.addEventListener('click', (event) => { if (event.target === dialog) close(); });
    document.body.append(dialog);
    dialog.showModal();
  }

  function mediaTypeLabel(type) {
    const match = mediaTypeOptions.find(([value]) => value === (type || 'unclassified'));
    return match ? match[1] : 'Unclassified';
  }

  const mediaLibraryPageSize = 60;

  // Search, bulk actions and face scanning work across all matching pages.
  function visibleMediaLibraryEntries(source) {
    const allEntries = source || getMediaLibraryEntries();
    const searchInput = document.querySelector('#mediaLibrarySearch');
    const search = (searchInput?.value || '').trim().toLocaleLowerCase();
    const typeInput = document.querySelector('#mediaLibraryTypeFilter');
    const selectedType = typeInput?.value || '';
    const kindInput = document.querySelector('#mediaLibraryFileKindFilter');
    const selectedKind = kindInput?.value || '';
    const sortInput = document.querySelector('#mediaLibrarySort');
    // The dropdown is the only source of truth while the page is shown; the copy
    // in state merely keeps the choice across re-renders and tree switches.
    const sort = sortInput ? sortInput.value : state.mediaLibrarySort || 'name-asc';
    const entries = allEntries.filter((entry) => {
      const type = state.mediaTypes.get(entry.key) || 'unclassified';
      if (selectedType && type !== selectedType) return false;
      // The file-kind filter is by attachment type (image, PDF, Word, text…),
      // separate from the classification filter above.
      if (selectedKind) {
        const kind = attachmentKind(entry.file?.name || entry.path || '');
        if (kind !== selectedKind) return false;
      }
      return !search || entry.searchText.includes(search);
    });
    const nameOf = (entry) => (entry.file?.name || entry.path || '').toLocaleLowerCase();
    const typeOf = (entry) => mediaTypeLabel(state.mediaTypes.get(entry.key)).toLocaleLowerCase();
    entries.sort((a, b) => {
      const direction = sort.endsWith('desc') ? -1 : 1;
      const primary = sort.startsWith('type') ? typeOf(a).localeCompare(typeOf(b)) : nameOf(a).localeCompare(nameOf(b));
      if (primary) return primary * direction;
      // Ties keep a stable, predictable order rather than the previous iteration.
      return nameOf(a).localeCompare(nameOf(b)) || String(a.key).localeCompare(String(b.key));
    });
    return entries;
  }

  function renderMediaLibrary() {
    if (!state.mediaLibraryMode) return;
    clearTimeout(state.mediaLibrarySearchDebounce);
    state.mediaLibrarySearchDebounce = 0;
    document.querySelector('#mediaLibraryFileName').textContent = state.fileName || '';
    const mediaLibrarySortSelect = document.querySelector('#mediaLibrarySort');
    if (mediaLibrarySortSelect) mediaLibrarySortSelect.value = state.mediaLibrarySort || 'name-asc';
    const allEntries = getMediaLibraryEntries();
    const entries = visibleMediaLibraryEntries(allEntries);
    if (state.mediaLibrarySelected.size) {
      const matchingKeys = new Set(entries.map((entry) => entry.key));
      for (const key of state.mediaLibrarySelected) if (!matchingKeys.has(key)) state.mediaLibrarySelected.delete(key);
    }
    const pageCount = Math.ceil(entries.length / mediaLibraryPageSize);
    state.mediaLibraryPage = Math.max(0, Math.min(state.mediaLibraryPage, pageCount - 1));
    const start = state.mediaLibraryPage * mediaLibraryPageSize;
    const total = allEntries.length;
    document.querySelector('#mediaLibraryCount').textContent = `${entries.length.toLocaleString()} of ${total.toLocaleString()} items`;
    document.querySelector('#mediaLibrarySummary').textContent = state.people.size
      ? `${total.toLocaleString()} media item${total === 1 ? '' : 's'} linked or referenced in this tree.`
      : `${total.toLocaleString()} image${total === 1 ? '' : 's'} in the chosen folder.`;
    const selectionCount = document.querySelector('#mediaLibrarySelectionCount');
    if (selectionCount) selectionCount.textContent = state.mediaLibrarySelected.size ? `${state.mediaLibrarySelected.size} selected` : '';
    const bulkApply = document.querySelector('#mediaLibraryBulkApplyButton');
    const bulkType = document.querySelector('#mediaLibraryBulkType');
    if (bulkApply) bulkApply.disabled = !state.mediaLibrarySelected.size || !bulkType.value;
    document.querySelector('#mediaLibrarySelectAllButton').disabled = !entries.length;
    // Keep the toggle button painted with its icon and pressed state after redraws.
    const selectAllButton = document.querySelector('#mediaLibrarySelectAllButton');
    if (selectAllButton && typeof setButtonContent === 'function') {
      setButtonContent(selectAllButton, 'list', 'Select/Deselect all');
      selectAllButton.setAttribute('aria-pressed', selectAllButton.dataset.pressed === 'true' ? 'true' : 'false');
    }
    for (const pager of elements.mediaLibraryView.querySelectorAll('.media-library-pagination')) {
      pager.hidden = pageCount <= 1;
      pager.querySelector('[data-media-page="-1"]').disabled = state.mediaLibraryPage === 0;
      pager.querySelector('[data-media-page="1"]').disabled = state.mediaLibraryPage >= pageCount - 1;
      pager.querySelector('.media-library-page-status').textContent = `Page ${state.mediaLibraryPage + 1} of ${pageCount}`;
    }
    if (!entries.length) {
      const empty = document.createElement('p');
      empty.className = 'media-library-empty';
      empty.textContent = total
        ? 'No media matches these filters.'
        : state.people.size
          ? 'No attached media was found in this GEDCOM.'
          : 'No images in this folder. Use “Choose media folder” to add images.';
      elements.mediaLibraryContent.replaceChildren(empty);
      return;
    }
    const fragment = document.createDocumentFragment();
    const tableMode = state.mediaLibraryView === 'table';
    elements.mediaLibraryContent.classList.toggle('is-table', tableMode);
    const pageEntries = entries.slice(start, start + mediaLibraryPageSize);
    if (tableMode) {
      const table = createMediaLibraryTable();
      const body = table.querySelector('tbody');
      for (const entry of pageEntries) body.append(createMediaLibraryRow(entry));
      fragment.append(table);
    } else {
      for (const entry of pageEntries) {
        fragment.append(createMediaLibraryCard(entry));
      }
    }
    elements.mediaLibraryContent.replaceChildren(fragment);
    // Start the small-thumbnail conversions for this page. Each one that lands
    // swaps its <img> over from the full-size source, so scrolling stays light.
    for (const entry of pageEntries) {
      if (!entry.file || !isImageFile(entry.file) || mediaThumbnailReady(entry.file)) continue;
      requestMediaThumbnail(entry.file);
    }
    if (mediaThumbnailPending.size) {
      Promise.allSettled([...mediaThumbnailPending.values()]).then(() => {
        if (state.mediaLibraryMode) renderMediaLibrary();
      });
    }
  }

  function syncMediaLibraryViewButtons() {
    const tableMode = state.mediaLibraryView === 'table';
    const cardsButton = document.querySelector('#mediaLibraryCardsButton');
    const tableButton = document.querySelector('#mediaLibraryTableButton');
    if (cardsButton) cardsButton.setAttribute('aria-pressed', String(!tableMode));
    if (tableButton) tableButton.setAttribute('aria-pressed', String(tableMode));
  }

  function setMediaLibraryView(view) {
    state.mediaLibraryView = view === 'table' ? 'table' : 'cards';
    syncMediaLibraryViewButtons();
    renderMediaLibrary();
  }

  // Keeps a row's select box and the shared selection controls in step.
  function toggleMediaLibrarySelection(entry, checked) {
    if (checked) state.mediaLibrarySelected.add(entry.key);
    else state.mediaLibrarySelected.delete(entry.key);
    const selectionCount = document.querySelector('#mediaLibrarySelectionCount');
    if (selectionCount) selectionCount.textContent = state.mediaLibrarySelected.size ? `${state.mediaLibrarySelected.size} selected` : '';
    const bulkApply = document.querySelector('#mediaLibraryBulkApplyButton');
    if (bulkApply) bulkApply.disabled = !state.mediaLibrarySelected.size || !document.querySelector('#mediaLibraryBulkType').value;
  }

  // One small thumbnail per file — the same 56px square the person record's hero
  // image uses — so the table keeps the picture without the card's height.
  function mediaLibraryThumbnail(entry) {
    if (entry.file && isImageFile(entry.file)) {
      const url = mediaUrl(entry.file);
      const link = document.createElement('a');
      link.className = 'media-library-row-thumb-link';
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.setAttribute('aria-label', `View ${entry.file.name}`);
      const image = document.createElement('img');
      image.className = 'media-library-row-thumb';
      image.loading = 'lazy';
      image.decoding = 'async';
      image.src = mediaThumbnailUrl(entry.file) || mediaUrl(entry.file);
      image.alt = entry.file.name;
      link.append(image);
      return link;
    }
    // Every non-image type gets its icon and extension in the thumbnail column,
    // so a table row reads as a document at a glance.
    const name = entry.file?.name || entry.path || '';
    const badge = attachmentTypeBadge(name, 'media-library-row-badge');
    badge.title = entry.file ? attachmentKindLabel(name) : 'File not found';
    if (!entry.file) badge.classList.add('is-missing');
    return badge;
  }

  function createMediaLibraryTable() {
    const table = document.createElement('table');
    table.className = 'media-library-table';
    table.innerHTML = `
      <thead>
        <tr>
          <th scope="col" class="media-library-col-select"><span class="sr-only">Select</span></th>
          <th scope="col" class="media-library-col-thumb"><span class="sr-only">Preview</span></th>
          <th scope="col">File</th>
          <th scope="col">Classification</th>
          <th scope="col">Linked people</th>
          <th scope="col">Faces</th>
          <th scope="col">Card image</th>
          <th scope="col">Actions</th>
        </tr>
      </thead>
      <tbody></tbody>`;
    return table;
  }

  function createMediaLibraryRow(entry) {
    const row = document.createElement('tr');
    row.className = 'media-library-row';
    row.dataset.mediaKey = entry.key;
    const analysis = mediaEntryAnalysis(entry);

    const selectCell = document.createElement('td');
    selectCell.className = 'media-library-col-select';
    const selectBox = document.createElement('input');
    selectBox.type = 'checkbox';
    selectBox.className = 'media-library-select';
    selectBox.checked = state.mediaLibrarySelected.has(entry.key);
    selectBox.setAttribute('aria-label', `Select ${entry.file?.name || entry.path}`);
    selectBox.addEventListener('change', () => {
      toggleMediaLibrarySelection(entry, selectBox.checked);
      row.classList.toggle('is-selected', selectBox.checked);
    });
    row.classList.toggle('is-selected', selectBox.checked);
    selectCell.append(selectBox);

    const thumbCell = document.createElement('td');
    thumbCell.className = 'media-library-col-thumb';
    thumbCell.append(mediaLibraryThumbnail(entry));

    const fileCell = document.createElement('td');
    fileCell.className = 'media-library-row-file';
    const heading = document.createElement('strong');
    heading.textContent = entry.file?.name || entry.path.split(/[\\/]/).pop() || entry.path;
    heading.title = entry.path;
    const pathLabel = document.createElement('span');
    pathLabel.className = 'media-library-path';
    pathLabel.textContent = entry.path;
    fileCell.append(heading, pathLabel);

    const typeCell = document.createElement('td');
    const typeSelect = document.createElement('select');
    typeSelect.className = 'media-library-type-select';
    typeSelect.dataset.mediaTypeKey = entry.key;
    typeSelect.setAttribute('aria-label', `Classify ${entry.file?.name || entry.path}`);
    const currentType = state.mediaTypes.get(entry.key) || 'unclassified';
    for (const [value, label] of mediaTypeOptions) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      option.selected = value === currentType;
      typeSelect.append(option);
    }
    typeSelect.addEventListener('change', () => {
      state.mediaTypes.set(entry.key, typeSelect.value);
      const saved = saveMediaTypes();
      if (state.mediaLibrarySelected.has(entry.key)) {
        const bulkType = document.querySelector('#mediaLibraryBulkType');
        if (bulkType) bulkType.value = typeSelect.value;
      }
      if (!saved) showToast('Classification saved for this tab only; browser storage is unavailable.');
    });
    typeCell.append(typeSelect);

    const linkedCell = document.createElement('td');
    linkedCell.className = 'media-library-row-links';
    if (entry.people.size) {
      for (const { person } of [...entry.people.values()].sort((a, b) => a.person.name.localeCompare(b.person.name))) {
        const personLink = makeButton(person.name, 'media-library-person');
        personLink.dataset.mediaPerson = person.id;
        personLink.addEventListener('click', () => {
          setMediaLibraryMode(false);
          setFocus(person.id);
        });
        linkedCell.append(personLink);
      }
    } else {
      const none = document.createElement('span');
      none.className = 'media-library-unlinked';
      none.textContent = 'Not linked';
      linkedCell.append(none);
    }

    const faceCell = document.createElement('td');
    faceCell.className = 'media-library-row-faces';
    if (analysis) {
      const faceBadge = document.createElement('span');
      faceBadge.className = `media-library-badge${analysis.hasFace ? ' is-face' : ' is-noface'}`;
      faceBadge.textContent = analysis.hasFace
        ? (analysis.faceCount === 1 ? '1 face' : `${analysis.faceCount} faces`)
        : 'No faces';
      faceBadge.title = analysis.hasFace ? `${analysis.classification} · portrait score ${Math.round((analysis.portraitScore || 0) * 100)}%` : 'Face scan found no faces';
      faceCell.append(faceBadge);
    } else {
      faceCell.textContent = '—';
    }

    const primaryCell = document.createElement('td');
    primaryCell.className = 'media-library-row-primary';
    const linkedPrimary = [...entry.people.entries()].find(([personId]) => {
      const selected = state.primaryMedia.get(personId);
      return selected && (entry.file ? resolveMediaFile(selected) === entry.file : normalizeMediaPath(selected) === entry.key);
    });
    if (linkedPrimary) {
      const badge = document.createElement('span');
      badge.className = 'media-library-primary-badge';
      badge.textContent = state.people.get(linkedPrimary[0])?.name || 'Primary';
      badge.title = 'Already this person\'s card image';
      primaryCell.append(badge);
    } else {
      primaryCell.textContent = '—';
    }

    const actionCell = document.createElement('td');
    actionCell.className = 'media-library-row-actions';
    if (entry.file && isImageFile(entry.file) && entry.people.size) {
      const primaryPerson = document.createElement('select');
      primaryPerson.className = 'media-library-primary-person';
      primaryPerson.setAttribute('aria-label', 'Person to assign this card image to');
      for (const { person } of entry.people.values()) {
        const option = document.createElement('option');
        option.value = person.id;
        option.textContent = person.name;
        primaryPerson.append(option);
      }
      const setPrimary = makeButton('Set as card image', 'media-library-primary-action');
      setPrimary.addEventListener('click', () => {
        const personId = primaryPerson.value;
        const path = entry.people.get(personId)?.path;
        if (!path) return;
        state.primaryMedia.set(personId, path);
        const saved = savePrimaryMedia();
        render();
        renderMediaLibrary();
        showToast(saved ? `${entry.file.name} is now ${state.people.get(personId)?.name}'s primary card image.` : 'Primary card image selected for this tab; browser storage is unavailable.');
      });
      actionCell.append(primaryPerson, setPrimary);
    }
    const deleteButton = makeButton('Delete', 'media-library-delete');
    deleteButton.disabled = !canDeleteMediaFile(entry.file);
    deleteButton.title = deleteButton.disabled
      ? entry.file ? 'Select a writable media folder or use the local helper to delete files.' : 'The file is unavailable in the linked media folder.'
      : 'Permanently delete this file and remove its links from the GEDCOM.';
    deleteButton.addEventListener('click', () => openMediaLibraryDeleteDialog(entry));
    actionCell.append(deleteButton);

    row.append(selectCell, thumbCell, fileCell, typeCell, linkedCell, faceCell, primaryCell, actionCell);
    return row;
  }

  function changeMediaLibraryPage(offset) {
    if (!state.mediaLibrarySearchDebounce) state.mediaLibraryPage += offset;
    renderMediaLibrary();
    const pager = elements.mediaLibraryView.querySelector('.media-library-pagination');
    const target = pager.hidden ? document.querySelector('#mediaLibrarySearch') : pager.querySelector('.media-library-page-status');
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'nearest' });
  }

  // A document's preview tile: the type icon, a short extension badge, the file
  // name and who it belongs to, with Open (the viewer) and Locate File. It uses
  // the same card shell as images, so it inherits every theme.
  function mediaLibraryDocumentTile(entry, kind, missing = false) {
    const name = entry.file?.name || entry.path.split(/[\\/]/).pop() || entry.path;
    const tile = document.createElement('div');
    tile.className = `media-library-document-tile${missing ? ' is-missing' : ''}`;
    tile.append(attachmentTypeBadge(name, 'attachment-type-icon-large'));
    const copy = document.createElement('div');
    copy.className = 'media-library-document-copy';
    // The card heading already names the file, so the tile shows what the
    // heading cannot: the type and who it belongs to.
    const type = document.createElement('span');
    type.className = 'media-library-document-type';
    type.textContent = attachmentKindLabel(name);
    copy.append(type);
    const owners = [...entry.people.values()].map(({ person }) => person.name);
    if (owners.length) {
      const linked = document.createElement('span');
      linked.className = 'media-library-document-linked';
      linked.textContent = `Linked to: ${owners.join(', ')}`;
      copy.append(linked);
    }
    tile.append(copy);
    const actions = document.createElement('div');
    actions.className = 'media-library-document-actions';
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'button button-secondary';
    open.textContent = missing ? 'Reveal expected file' : 'Open';
    open.title = missing ? 'Check where this file is expected in the media folder' : `Open ${name}`;
    open.addEventListener('click', (event) => {
      event.preventDefault();
      if (missing) { openMediaFolderInTab(entry.path); return; }
      openPersonFilePreview(entry, name, kind);
    });
    actions.append(open);
    if (!missing) {
      const locate = document.createElement('button');
      locate.type = 'button';
      locate.className = 'button button-quiet';
      locate.textContent = 'Locate File';
      locate.title = 'Open the media folder in a new tab at this file\'s place';
      locate.addEventListener('click', (event) => {
        event.preventDefault();
        openMediaFolderInTab(entry.path);
      });
      actions.append(locate);
    }
    tile.append(actions);
    return tile;
  }

  // Opens the shared attachment viewer for one Media Library entry.
  function openPersonFilePreview(entry, name, kind) {
    const people = [...entry.people.values()].map(({ person }) => person.name);
    // HTML and text preview inline; anything with no inline renderer opens in
    // its default application directly, which is what "Open" promises there.
    if (kind === 'word' || kind === 'document') {
      if (entry.file) {
        const opened = window.open(mediaUrl(entry.file), '_blank', 'noopener');
        if (!opened) showToast('The browser blocked the new tab. Allow pop-ups for this page and try again.');
        return;
      }
    }
    openAttachmentPreview({ file: entry.file, path: entry.path, name, people });
  }

  function createMediaLibraryCard(entry) {
    const card = document.createElement('article');
    card.className = 'media-library-card';
    card.dataset.mediaKey = entry.key;
    const analysis = mediaEntryAnalysis(entry);
    const selectBox = document.createElement('input');
    selectBox.type = 'checkbox';
    selectBox.className = 'media-library-select';
    selectBox.checked = state.mediaLibrarySelected.has(entry.key);
    selectBox.setAttribute('aria-label', `Select ${entry.file?.name || entry.path}`);
    selectBox.addEventListener('change', () => {
      toggleMediaLibrarySelection(entry, selectBox.checked);
      card.classList.toggle('is-selected', selectBox.checked);
    });
    card.classList.toggle('is-selected', selectBox.checked);
    const preview = document.createElement('div');
    preview.className = 'media-library-preview';
    const entryName = entry.file?.name || entry.path || '';
    const entryKind = attachmentKind(entryName);
    if (entry.file && isImageFile(entry.file)) {
      const link = document.createElement('a');
      link.href = mediaUrl(entry.file);
      link.target = '_blank';
      link.rel = 'noopener';
      link.setAttribute('aria-label', `View ${entry.file.name}`);
      const image = document.createElement('img');
      image.loading = 'lazy';
      image.decoding = 'async';
      // The downscaled thumbnail when it is ready; the full image is requested
      // as the fallback, so the preview always shows something.
      image.src = mediaThumbnailUrl(entry.file) || mediaUrl(entry.file);
      image.alt = entry.file.name;
      link.append(image);
      preview.append(link);
    } else if (entry.file) {
      // Documents and TIF/TIFF: an icon tile naming the type, which opens the
      // attachment viewer (text and HTML preview inline; Word opens externally).
      preview.append(mediaLibraryDocumentTile(entry, entryKind));
    } else if (entryKind) {
      preview.append(mediaLibraryDocumentTile(entry, entryKind, true));
    } else {
      const missing = document.createElement('span');
      missing.className = 'media-library-missing';
      missing.textContent = 'File not found';
      preview.append(missing);
    }
    // Face-scan and person-link state, both visible at a glance on the image.
    // A document tile already names its people, so the badge would repeat it.
    const badges = document.createElement('div');
    badges.className = 'media-library-badges';
    const isDocumentTile = !(entry.file && isImageFile(entry.file));
    if (entry.people.size) {
      const linkedBadge = document.createElement('span');
      linkedBadge.className = 'media-library-badge is-linked';
      linkedBadge.textContent = entry.people.size === 1 ? 'Linked to 1 person' : `Linked to ${entry.people.size} people`;
      linkedBadge.title = [...entry.people.values()].map(({ person }) => person.name).join(', ');
      if (!isDocumentTile) badges.append(linkedBadge);
    } else {
      const unlinkedBadge = document.createElement('span');
      unlinkedBadge.className = 'media-library-badge is-unlinked';
      unlinkedBadge.textContent = 'Not linked to a person';
      badges.append(unlinkedBadge);
    }
    if (analysis) {
      const faceBadge = document.createElement('span');
      faceBadge.className = `media-library-badge${analysis.hasFace ? ' is-face' : ' is-noface'}`;
      faceBadge.textContent = analysis.hasFace
        ? (analysis.faceCount === 1 ? '1 face' : `${analysis.faceCount} faces`)
        : 'No faces';
      faceBadge.title = analysis.hasFace ? `${analysis.classification} · portrait score ${Math.round((analysis.portraitScore || 0) * 100)}%` : 'Face scan found no faces';
      badges.append(faceBadge);
    }
    preview.append(badges);
    preview.append(selectBox);

    const details = document.createElement('div');
    details.className = 'media-library-details';
    const heading = document.createElement('h2');
    heading.textContent = entry.file?.name || entry.path.split(/[\\/]/).pop() || entry.path;
    heading.title = entry.path;
    const pathLabel = document.createElement('p');
    pathLabel.className = 'media-library-path';
    pathLabel.textContent = entry.path;
    details.append(heading, pathLabel);

    const typeLabel = document.createElement('label');
    typeLabel.className = 'media-library-type';
    typeLabel.textContent = 'Classify';
    const typeSelect = document.createElement('select');
    typeSelect.dataset.mediaTypeKey = entry.key;
    const currentType = state.mediaTypes.get(entry.key) || 'unclassified';
    for (const [value, label] of mediaTypeOptions) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      option.selected = value === currentType;
      typeSelect.append(option);
    }
    typeSelect.addEventListener('change', () => {
      state.mediaTypes.set(entry.key, typeSelect.value);
      const saved = saveMediaTypes();
      const cardEl = elements.mediaLibraryContent.querySelector(`[data-media-key="${entry.key}"]`);
      if (cardEl) {
        const selectEl = cardEl.querySelector('[data-media-type-key]');
        if (selectEl) selectEl.value = typeSelect.value;
      }
      // Bulk-selected rows keep the same label for the next bulk update.
      if (state.mediaLibrarySelected.has(entry.key)) {
        const bulkType = document.querySelector('#mediaLibraryBulkType');
        if (bulkType) bulkType.value = typeSelect.value;
      }
      if (!saved) showToast('Classification saved for this tab only; browser storage is unavailable.');
    });
    typeLabel.append(typeSelect);
    details.append(typeLabel);

    const linked = document.createElement('div');
    linked.className = 'media-library-links';
    const linkedLabel = document.createElement('strong');
    linkedLabel.textContent = 'Linked people';
    linked.append(linkedLabel);
    const peopleList = document.createElement('div');
    peopleList.className = 'media-library-people';
    if (entry.people.size) {
      for (const { person, path } of [...entry.people.values()].sort((a, b) => a.person.name.localeCompare(b.person.name))) {
        const personLink = makeButton(person.name, 'media-library-person');
        personLink.dataset.mediaPerson = person.id;
        personLink.dataset.mediaPath = path;
        personLink.addEventListener('click', () => {
          setMediaLibraryMode(false);
          setFocus(person.id);
        });
        peopleList.append(personLink);
        const selected = state.primaryMedia.get(person.id);
        const primary = selected && (entry.file ? resolveMediaFile(selected) === entry.file : normalizeMediaPath(selected) === entry.key);
        if (primary) {
          const badge = document.createElement('span');
          badge.className = 'media-library-primary-badge';
          badge.textContent = 'Primary card image';
          peopleList.append(badge);
        }
        if (entry.events.size) {
          const eventNote = document.createElement('span');
          eventNote.className = 'media-library-event-note';
          eventNote.textContent = [...entry.events].filter((item) => item.startsWith(`${person.name} · `)).map((item) => item.slice(person.name.length + 3)).join(', ');
          if (eventNote.textContent) peopleList.append(eventNote);
        }
      }
    } else {
      const none = document.createElement('span');
      none.className = 'media-library-unlinked';
      none.textContent = 'No person link recorded';
      peopleList.append(none);
      // A filename that plainly names one person is offered as a suggestion.
      // Nothing is linked until the user presses the button.
      const suggestions = smartMatchSuggestions(entry.file?.name || entry.path || '', 1);
      const best = suggestions[0];
      if (best) {
        const suggestion = document.createElement('div');
        suggestion.className = 'media-library-suggestion';
        const text = document.createElement('span');
        text.textContent = `Suggested match: ${best.person.name}`;
        const link = document.createElement('button');
        link.type = 'button';
        link.className = 'button button-secondary media-library-suggestion-link';
        link.textContent = 'Link';
        link.title = `Attach ${entry.file?.name || entry.path} to ${best.person.name}`;
        link.addEventListener('click', (event) => {
          event.preventDefault();
          if (!window.confirm(`Link “${entry.file?.name || entry.path}” to ${best.person.name}?`)) return;
          linkAttachmentToPerson(best.person.id, entry.path);
          showToast(`Linked ${entry.file?.name || entry.path} to ${best.person.name}.`);
        });
        suggestion.append(text, link);
        peopleList.append(suggestion);
      }
    }
    linked.append(peopleList);
    details.append(linked);

    const actions = document.createElement('div');
    actions.className = 'media-library-actions';
    if (entry.file && isImageFile(entry.file) && entry.people.size) {
      const primaryPerson = document.createElement('select');
      primaryPerson.className = 'media-library-primary-person';
      primaryPerson.setAttribute('aria-label', 'Person to assign this card image to');
      for (const { person } of entry.people.values()) {
        const option = document.createElement('option');
        option.value = person.id;
        option.textContent = person.name;
        primaryPerson.append(option);
      }
      const setPrimary = makeButton('Set as card image', 'media-library-primary-action');
      setPrimary.addEventListener('click', () => {
        const personId = primaryPerson.value;
        const path = entry.people.get(personId)?.path;
        if (!path) return;
        state.primaryMedia.set(personId, path);
        const saved = savePrimaryMedia();
        render();
        renderMediaLibrary();
        showToast(saved ? `${entry.file.name} is now ${state.people.get(personId)?.name}'s primary card image.` : 'Primary card image selected for this tab; browser storage is unavailable.');
      });
      actions.append(primaryPerson, setPrimary);
    }
    const deleteButton = makeButton('Delete file', 'media-library-delete');
    deleteButton.disabled = !canDeleteMediaFile(entry.file);
    deleteButton.title = deleteButton.disabled
      ? entry.file ? 'Select a writable media folder or use the local helper to delete files.' : 'The file is unavailable in the linked media folder.'
      : 'Permanently delete this file and remove its links from the GEDCOM.';
    deleteButton.addEventListener('click', () => openMediaLibraryDeleteDialog(entry));
    actions.append(deleteButton);
    details.append(actions);
    card.append(preview, details);
    return card;
  }

  let logoPersonId = null;
  let logoAngle = 0;

  function spinBrandMark() {
    const mark = document.querySelector('.brand-mark');
    if (!mark?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const from = logoAngle;
    const to = from + 45;
    logoAngle = to % 360;
    mark.getAnimations().forEach((animation) => animation.cancel());
    // Individual rotate/scale properties compose with the small-screen transform on .brand-mark.
    mark.style.rotate = `${logoAngle}deg`;
    mark.animate([
      { rotate: `${from}deg`, scale: '1', filter: 'drop-shadow(0 0 0 rgba(242,191,117,0))' },
      { rotate: `${from + 22.5}deg`, scale: '1.25', filter: 'drop-shadow(0 0 7px rgba(242,191,117,.85))', offset: 0.5 },
      { rotate: `${to}deg`, scale: '1', filter: 'drop-shadow(0 0 0 rgba(242,191,117,0))' }
    ], { duration: 650, easing: 'ease-in-out' });
  }

  function render() {
    if (state.reportsMode) renderReports();
    const person = state.people.get(state.selectedId);
    if (!person) { logoPersonId = null; return; }
    if (person.id !== logoPersonId) { logoPersonId = person.id; spinBrandMark(); }
    elements.title.textContent = person.name;
    const birth = person.events.find((event) => event.type === 'BIRT');
    const death = person.events.find((event) => event.type === 'DEAT');
    const summary = [];
    if (birth) summary.push(`Born ${[birth.date, birth.place].filter(Boolean).join(' · ') || 'date/place not recorded'}`);
    if (death) summary.push(`Died ${[death.date, death.place].filter(Boolean).join(' · ') || 'date/place not recorded'}`);
    elements.subtitle.textContent = summary.join('   /   ') || 'Birth and death details not recorded';
    renderRoster();
    if (state.mapMode) updateMapLabels(); else renderGraph();
    renderDetails();
  }

  function parseGedcomCoordinate(value) {
    const match = String(value || '').trim().match(/^([NSEW])?\s*(-?\d+(?:\.\d+)?)$/i);
    if (!match) return null;
    const number = Number(match[2]);
    return /^[SW]$/i.test(match[1] || '') ? -number : number;
  }

  let mapInstance = null;

  function primaryBloodlines() {
    const empty = { all: new Set(), paternal: new Set(), maternal: new Set(), descendants: new Set() };
    if (!state.people.has(state.primaryPersonId)) return empty;
    const parents = new Map();
    const children = new Map();
    const fathers = new Set();
    const mothers = new Set();
    for (const family of state.families.values()) {
      for (const childId of family.childIds) {
        const pedigree = readPedigree(childId, family.id);
        if (pedigree && pedigree !== 'birth') continue;
        for (const parentId of [family.husbandId, family.wifeId]) {
          if (!state.people.has(parentId) || !state.people.has(childId)) continue;
          if (!parents.has(childId)) parents.set(childId, new Set());
          if (!children.has(parentId)) children.set(parentId, new Set());
          parents.get(childId).add(parentId);
          children.get(parentId).add(childId);
          if (childId === state.primaryPersonId) {
            if (parentId === family.husbandId) fathers.add(parentId);
            if (parentId === family.wifeId) mothers.add(parentId);
          }
        }
      }
    }
    const walk = (seeds, edges) => {
      const visited = new Set(seeds);
      const pending = [...seeds];
      while (pending.length) {
        for (const id of edges.get(pending.pop()) || []) {
          if (!visited.has(id)) { visited.add(id); pending.push(id); }
        }
      }
      return visited;
    };
    // Descend only from each side's ancestors, never from relatives' spouses.
    const paternal = walk(walk(fathers, parents), children);
    const maternal = walk(walk(mothers, parents), children);
    const descendants = walk([state.primaryPersonId], children);
    return { all: new Set([...paternal, ...maternal, ...descendants]), paternal, maternal, descendants };
  }

  function getMapInstance() {
    if (!mapInstance && window.KinshipMap) {
      mapInstance = window.KinshipMap.create({
        container: document.querySelector('#mapView'),
        getPeople: () => state.directoryMatches || [],
        placeEventsFor: (person) => [...person.events, ...marriageEventsFor(person)],
        getSelectedId: () => state.selectedId,
        getBloodlines: primaryBloodlines,
        bloodlineIcons: {
          bloodline: createButtonIcon('tree'),
          maternal: createButtonIcon('parentLeft'),
          paternal: createButtonIcon('parentRight'),
          descendants: createButtonIcon('descendants')
        },
        onStatsChange: (stats) => { state.mapStats = stats; updateMapLabels(); },
        onSelect: (id) => setFocus(id),
        describe: (person) => lifespan(person),
        eventLabel: (event) => eventTitle(event)
      });
    }
    return mapInstance;
  }

  function updateMapLabels() {
    if (!state.mapMode || !state.mapStats) return;
    const { placed, unplaced } = state.mapStats;
    elements.generationLabel.textContent = `${placed} ON MAP`;
    elements.graphSummary.textContent = `${placed} PLACED · ${unplaced} NOT PLACED · ${(state.directoryMatches || []).length} IN DIRECTORY`;
  }

  function refreshMapView() {
    if (!state.mapMode || !mapInstance) return;
    state.mapStats = mapInstance.refresh();
    updateMapLabels();
  }

  // Inline SVG icons use currentColor, so they render the same in every browser (no emoji or icon fonts).
  const buttonIcons = {
    map: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.6 2.4 4 5.6 4 9s-1.4 6.6-4 9c-2.6-2.4-4-5.6-4-9s1.4-6.6 4-9z"/>',
    tree: '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/>',
    parentLeft: '<circle cx="6" cy="5" r="3"/><circle cx="12" cy="19" r="3"/><path d="M6 8v4h6v4M12 12h6V8"/><path d="M16 5h4"/>',
    parentRight: '<circle cx="18" cy="5" r="3"/><circle cx="12" cy="19" r="3"/><path d="M18 8v4h-6v4M12 12H6V8"/><path d="M4 5h4"/>',
    descendants: '<circle cx="12" cy="4" r="2"/><circle cx="5" cy="19" r="2"/><circle cx="19" cy="19" r="2"/><path d="M12 6v6M5 17v-5h14v5M9 9l3 3 3-3"/>',
    chart: '<path d="M3 21h18"/><rect x="5" y="11" width="3" height="7" rx=".5"/><rect x="10.5" y="5" width="3" height="13" rx=".5"/><rect x="16" y="8" width="3" height="10" rx=".5"/>',
    media: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="M21 15l-5-5L5 20"/>',
    exit: '<path d="M10 17l5-5-5-5M15 12H3"/><path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7"/>',
    restart: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>',
    update: '<path d="M20 7a9 9 0 0 0-15-1M4 17a9 9 0 0 0 15 1"/><path d="M20 3v4h-4M4 21v-4h4M12 8v8M9 13l3 3 3-3"/>',
    import: '<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M4 17v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
    save: '<path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v5h8V3"/><rect x="7" y="13" width="10" height="8"/>',
    saved: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    edit: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    calendarPlus: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5"/>',
    userPlus: '<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1"/><path d="M19 8v6M16 11h6"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/>',
    targetClear: '<circle cx="12" cy="12" r="9"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7"/>',
    print: '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    trash: '<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13"/><path d="M9 7V4h6v3"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5v.5"/>',
    sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/>',
    scanFace: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><circle cx="9" cy="10" r=".7"/><circle cx="15" cy="10" r=".7"/><path d="M8.5 14.5c1.9 2 5.1 2 7 0"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    // Organise media files: a folder with an arrow going into it.
    organise: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 13h6M12 10l3 3-3 3"/>',
    // Check media folder: a magnifier over a folder.
    checkFolder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="11" cy="12" r="2.5"/><path d="M13 14l3 3"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2z"/><path d="M4 20a2 2 0 0 0 2 1h13v-3"/><path d="M9 8h6"/>',
    // Attachment type icons: a word processing page with a W, a browser window
    // with its address bar, and a generic document page.
    wordDoc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M9.5 17l1.2-4.5 1.1 3.2 1.2-3.2 1.2 4.5"/>',
    webPage: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/><path d="M6 6.5h.01M8.5 6.5h.01"/><path d="M8 13h8M8 16h5"/>',
    // Birth: a baby — round head with a hair curl, smile, and a swaddled body below.
    birth: '<circle cx="12" cy="8" r="4"/><path d="M12 4c.3-1.3 1.9-1.3 2-.1"/><path d="M10.8 9.4c.7.6 1.7.6 2.4 0"/><path d="M8 21v-2a4 4 0 0 1 8 0v2"/>',
    death: '<path d="M8 8a4 4 0 1 1 8 0v10H8V8z"/><path d="M12 8v4"/><path d="M10 10h4"/><path d="M6 21h12"/>',
    residence: '<path d="M3 11 12 4 21 11"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    marriage: '<circle cx="9" cy="12" r="4"/><circle cx="15" cy="12" r="4"/>',
    // Arrival / departure: a dart-shaped plane landing (nose down toward the runway)
    // or taking off (climbing away from it), with a ground line underneath.
    // Plane landing (plane-landing, Lucide) / taking off (plane-takeoff, Lucide).
    immigration: '<path d="M2 22h20"/><path d="M3.77 10.77 2 9l2-4.5 1.1.55c.55.28.9.84.9 1.45s.35 1.17.9 1.45L8 8.5l3-6 1.05.53a2 2 0 0 1 1.09 1.52l.72 5.4a2 2 0 0 0 1.09 1.52l4.4 2.2c.42.22.78.55 1.01.96l.6 1.03c.49.88-.06 1.98-1.06 2.1l-1.18.15c-.47.06-.95-.02-1.37-.24L4.29 11.15a2 2 0 0 1-.52-.38Z"/>',
    emigration: '<path d="M2 22h20"/><path d="M6.36 17.4 4 17l-2-4 1.1-.55a2 2 0 0 1 1.8 0l.17.1a2 2 0 0 0 1.8 0L8 12 5 6l.9-.45a2 2 0 0 1 2.09.2l4.02 3a2 2 0 0 0 2.1.2l4.19-2.06a2.41 2.41 0 0 1 1.73-.17L21 7a1.4 1.4 0 0 1 .87 1.99l-.38.76c-.23.46-.6.84-1.07 1.08L7.58 17.2a2 2 0 0 1-1.22.18Z"/>',
    burial: '<path d="M8 5h8l2 4v9l-2 1H8l-2-1V9z"/><path d="M10 5v14"/>',
    occupation: '<rect x="3" y="7" width="18" height="12" rx="2"/><path d="M9 7V5h6v2"/><path d="M3 12h18"/>',
    military: '<path d="M12 2l2.5 5L20 8l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-1z"/>',
    education: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v4c0 2 3 4 6 4s6-2 6-4v-4"/>',
    census: '<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M8 8h8"/><path d="M8 12h8"/><path d="M8 16h5"/>',
    dna: '<path d="M8 3c6 4 6 14 0 18"/><path d="M16 3c-6 4-6 14 0 18"/><path d="M9 7h6"/><path d="M8 12h8"/><path d="M9 17h6"/>',
    photo: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-6 6"/>',
    document: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/>',
    religion: '<path d="M12 4v16"/><path d="M7 9h10"/>',
    // Gender signs: small circle low-left, stem/arrow extends up-right (♂) or a
    // stem with crossbar below the circle (♀). Scaled to the 24x24 view box.
    male: '<circle cx="10" cy="14" r="5"/><path d="M14 10l6-6M20 4h-5M20 4v5"/>',
    female: '<circle cx="12" cy="9" r="5"/><path d="M12 14v7M9 18h6"/>',
    // Map pin: the classic location marker with a round hole.
    mapPin: '<path d="M12 21c4-4.5 7-7.9 7-11a7 7 0 1 0-14 0c0 3.1 3 6.5 7 11z"/><circle cx="12" cy="10" r="2.6"/>',
    // Triangular carets for the generation-shift buttons on tree cards.
    caretUp: '<path d="M12 5l8 12H4z" fill="currentColor" stroke="none"/>',
    caretDown: '<path d="M12 19L4 7h16z" fill="currentColor" stroke="none"/>',
    // Tree Maintenance cards: an unlinked record and a doubled link.
    orphan: '<circle cx="9" cy="9" r="3.2"/><path d="M4 20v-1.2a5 5 0 0 1 10 0V20"/><path d="M16 6h5M16 6l3-3M16 6l3 3" stroke-dasharray="2 2"/>',
    duplicateRelation: '<path d="M21 3 12 12"/><path d="M12 12 8 16"/><path d="M8 16 3.5 20.5"/><path d="M3.5 20.5c-1.4 1.4-1.4 3 0 3.9 1.4.9 3 .4 3.9-1l1.8-2.7-3-3z"/><path d="M6.2 17.7l3 3"/><path d="M9.2 14.7l3 3"/>',
    // A heart. Outline by default; a favourite fills it from currentColor.
    heart: '<path d="M12 20s-7-4.3-7-9.3A4.2 4.2 0 0 1 12 7.6 4.2 4.2 0 0 1 19 10.7c0 5-7 9.3-7 9.3z"/>'
  };

  function createButtonIcon(icon) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'button-icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.innerHTML = buttonIcons[icon];
    return svg;
  }

  function setButtonContent(button, icon, text) {
    const svg = createButtonIcon(icon);
    button.replaceChildren(svg, document.createTextNode(text));
  }

  function setMapMode(on) {
    const map = on ? getMapInstance() : mapInstance;
    if (on && !map) { showToast('The map component could not be loaded.'); return; }
    if (on) {
      setTreeMaintenanceMode(false);
      if (favouritesModeIsOn()) setFavouritesMode(false);
      // Coming from Reports or the Media library, the hidden main panel
      // reappears with its tree layout.
      elements.viewport.hidden = false;
      document.querySelector('.main-panel .main-heading').hidden = false;
      document.querySelector('.graph-footer').hidden = false;
    }
    state.mapMode = on;
    setButtonContent(elements.mapViewButton, on ? 'tree' : 'map', on ? 'Relationship View' : 'Map View');
    elements.mapViewButton.setAttribute('aria-pressed', String(on));
    elements.viewport.classList.toggle('map-active', on);
    elements.canvas.hidden = on;
    document.querySelector('.main-panel').classList.toggle('map-mode', on);
    document.querySelector('#viewEyebrow').textContent = on ? 'WORLD MAP' : 'RELATIONSHIP MAP';
    document.querySelector('.graph-footer-right').textContent = on ? 'CLICK A PIN TO OPEN THAT PERSON' : 'SELECT A PERSON TO RECENTER';
    if (on) {
      state.mapStats = map.show();
      updateMapLabels();
    } else {
      map?.hide();
      if (state.people.size) renderGraph();
    }
    syncViewSwitch();
  }

  function setReportsMode(on) {
    if (on && !state.people.size) return;
    if (on) setTreeMaintenanceMode(false);
    if (on && favouritesModeIsOn()) setFavouritesMode(false);
    state.reportsMode = on;
    if (on && state.mediaLibraryMode) {
      state.mediaLibraryMode = false;
      elements.mediaLibraryView.hidden = true;
      elements.mediaLibraryButton.setAttribute('aria-pressed', 'false');
    }
    elements.reportsView.hidden = !on || state.mediaLibraryMode;
    elements.appShell.hidden = on || state.mediaLibraryMode;
    setButtonContent(elements.reportsButton, on ? 'tree' : 'chart', on ? 'Back to tree' : 'Reports');
    elements.reportsButton.setAttribute('aria-pressed', String(on));
    syncViewSwitch();
    if (on) {
      renderReports();
      elements.reportsView.scrollTop = 0;
    }
  }

  function setMediaLibraryMode(on) {
    if (on && !state.people.size && !(state.folderMediaFiles && state.folderMediaFiles.size)) return;
    if (on) setTreeMaintenanceMode(false);
    if (on && favouritesModeIsOn()) setFavouritesMode(false);
    if (!on) {
      clearTimeout(state.mediaLibrarySearchDebounce);
      state.mediaLibrarySearchDebounce = 0;
    }
    state.mediaLibraryMode = on;
    if (on && state.reportsMode) {
      state.reportsMode = false;
      setButtonContent(elements.reportsButton, 'chart', 'Reports');
      elements.reportsButton.setAttribute('aria-pressed', 'false');
    }
    elements.mediaLibraryView.hidden = !on;
    elements.appShell.hidden = on || state.reportsMode;
    elements.reportsView.hidden = on || !state.reportsMode;
    elements.mediaLibraryButton.setAttribute('aria-pressed', String(on));
    syncViewSwitch();
    if (on) {
      state.mediaLibraryPage = 0;
      renderMediaLibrary();
      elements.mediaLibraryView.scrollTop = 0;
    }
  }

  // Settings > Tree Maintenance: the dashboard replaces the main panel's contents
  // (heading, graph and footer) rather than hiding the whole shell, so the roster
  // and the person details stay usable beside it. It is not a View-switch
  // destination, so syncViewSwitch() keeps reporting the underlying tree view.
  //
  // Opening it must also leave any other full-page view cleanly: Reports and the
  // Media library hide the whole app shell, and opening the dashboard from them
  // used to leave it hidden, so the dashboard was rendered but invisible. Those
  // views are closed first, which restores the shell, and the shell is also
  // forced visible here so a stale hidden flag can never blank the page again.
  function setTreeMaintenanceMode(on) {
    if (on && !state.people.size) {
      showToast('Open a GEDCOM first: tree maintenance works on the tree that is open.');
      return;
    }
    if (on) {
      if (state.reportsMode) setReportsMode(false);
      if (state.mediaLibraryMode) setMediaLibraryMode(false);
      if (state.mapMode) setMapMode(false);
      elements.appShell.hidden = false;
    }
    state.treeMaintenanceMode = Boolean(on);
    elements.treeMaintenanceView.hidden = !on;
    elements.viewport.hidden = Boolean(on);
    document.querySelector('.main-panel .main-heading').hidden = Boolean(on);
    document.querySelector('.graph-footer').hidden = Boolean(on);
    document.querySelector('.main-panel').classList.toggle('maintenance-mode', Boolean(on));
    if (on) {
      setButtonContent(document.querySelector('#treeMaintenanceBackButton'), 'tree', 'Back to tree');
      renderTreeMaintenance();
    }
  }

  // ---------- Pedigree view ----------

  // Rows of ancestors: generation 0 is the selected person, then their parents,
  // grandparents and so on. Each slot keeps its own two parents, so siblings in
  // the same generation each get their own copy of the shared parent.
  //
  // Siblings share parents: JExample4 and DExample10 ExampleFamily6 are both children of the
  // same couple. An earlier version dropped repeated ancestors so each person
  // appeared once per generation, but that blanked the second sibling's parent
  // slots (shown as "Parent not recorded") and broke their connector lines.
  // Repeating the shared ancestor in the second slot is the standard pedigree
  // treatment and keeps every child's line intact.
  function pedigreeGenerations(personId, maxGenerations = 4) {
    const rows = [[personId]];
    for (let generation = 1; generation < maxGenerations; generation += 1) {
      const next = [];
      for (const id of rows[generation - 1]) {
        if (!id) { next.push('', ''); continue; }
        const parents = parentsOf(id).slice(0, 2);
        while (parents.length < 2) parents.push('');
        next.push(...parents);
      }
      // Stop when a generation adds no recorded ancestor at all, so a tree with
      // unknown grandparents does not end in rows of empty placeholders.
      if (!next.some(Boolean)) break;
      rows.push(next);
    }
    return rows;
  }

  function pedigreeFlagFor(place) {
    return countryFlagForPlace(place);
  }

  function pedigreeCard(personId, generation, isFocus) {
    if (!personId) {
      const empty = document.createElement('div');
      empty.className = 'pedigree-card pedigree-card-empty';
      const unknown = document.createElement('div');
      unknown.className = 'pedigree-card-dates';
      unknown.textContent = 'Parent not recorded';
      empty.append(unknown);
      return empty;
    }
    const card = document.createElement(isFocus ? 'div' : 'button');
    card.className = `pedigree-card${generation >= 4 ? ' pedigree-card-compact' : ''}${isFocus ? ' is-focus' : ''}`;
    card.dataset.pedigreePerson = personId;
    if (!isFocus) {
      card.type = 'button';
      card.addEventListener('click', () => setFocus(personId));
    }
    const person = state.people.get(personId);
    if (!person) return card;
    // Square hero portraits for the selected person, parents, grandparents and
    // great-grandparents; the outermost generation stays text-only.
    const portrait = generation <= 3 ? primaryImageFor(person) : null;
    if (portrait) {
      const media = document.createElement('div');
      media.className = 'pedigree-card-media';
      const image = document.createElement('img');
      // primaryImageFor returns { path, file }; the object URL comes from the file.
      image.src = mediaUrl(portrait.file);
      image.alt = '';
      image.loading = 'lazy';
      const framing = loadHeroFrameState(person.id, portrait.file) || { file: portrait.file, x: 0, y: 0, scale: 1 };
      createHeroFrameRenderer(framing).paintHero(image);
      media.append(image);
      card.append(media);
    }
    const name = document.createElement('div');
    name.className = 'pedigree-card-name';
    name.textContent = person.name;
    if (isFavourite(person.id)) {
      // A small heart marks a favourited person wherever their card appears.
      const heart = document.createElement('span');
      heart.className = 'pedigree-card-favourite';
      heart.setAttribute('aria-label', 'Favourite');
      heart.title = 'Favourite';
      heart.append(createButtonIcon('heart'));
      name.append(heart);
    }
    card.append(name);
    const birth = person.events.find((event) => event.type === 'BIRT');
    const death = person.events.find((event) => event.type === 'DEAT');
    const years = lifespan(person);
    // Dates and country flags share one row so the card stays short.
    const meta = document.createElement('div');
    meta.className = 'pedigree-card-meta';
    if (years) {
      const dates = document.createElement('span');
      dates.className = 'pedigree-card-dates';
      dates.textContent = years;
      meta.append(dates);
    }
    const flags = document.createElement('span');
    flags.className = 'pedigree-card-flags';
    for (const event of [birth, death]) {
      const country = pedigreeFlagFor(event?.place);
      if (!country) continue;
      const image = document.createElement('img');
      image.src = `flags/4x3/${country.file}`;
      image.alt = `${event.type === 'BIRT' ? 'Born' : 'Died'} in ${country.country}`;
      image.title = `${event.type === 'BIRT' ? 'Born' : 'Died'} in ${country.country}`;
      flags.append(image);
    }
    if (flags.childElementCount) meta.append(flags);
    if (meta.childElementCount) card.append(meta);
    return card;
  }

  const pedigreeGenerationLabels = ['Selected person', 'Parents', 'Grandparents', 'Great-grandparents', 'Second great-grandparents'];
  const pedigreeMaxGenerations = 5;

  // Parent/child connectors are drawn as orthogonal elbows from each child card
  // to the midpoint between its two parent cards in the next column. The parent
  // slots are passed in explicitly (rather than inferred from card positions)
  // because pedigree collapse can leave a column shorter than 2 x children.
  // Each generation's elbows sit at a different x offset inside the gap so the
  // vertical runs of neighbouring groups never coincide.
  function drawPedigreeLinks(flow, columns, rows) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'pedigree-links');
    svg.setAttribute('aria-hidden', 'true');
    flow.prepend(svg);
    const flowBox = flow.getBoundingClientRect();
    const zoom = Number.parseFloat(getComputedStyle(flow).zoom) || 1;
    const boxOf = (el) => {
      const rect = el.getBoundingClientRect();
      return {
        left: (rect.left - flowBox.left) / zoom,
        right: (rect.right - flowBox.left) / zoom,
        top: (rect.top - flowBox.top) / zoom,
        bottom: (rect.bottom - flowBox.top) / zoom,
        midX: (rect.left - flowBox.left + rect.width / 2) / zoom,
        midY: (rect.top - flowBox.top + rect.height / 2) / zoom
      };
    };
    const cardAt = (generation, slot) => columns[generation]?.querySelectorAll('.pedigree-card')[slot] || null;
    for (let generation = 0; generation < columns.length; generation += 1) {
      const ids = rows[generation] || [];
      for (let slot = 0; slot < ids.length; slot += 1) {
        const personId = ids[slot];
        if (!personId) continue;
        const person = state.people.get(personId);
        for (const familyId of person?.spouseFamilyIds || []) {
          const family = state.families.get(familyId);
          if (!family || !family.husbandId || !family.wifeId) continue;
          const spouseId = family.husbandId === personId ? family.wifeId : family.husbandId;
          const spouseSlot = ids.indexOf(spouseId);
          if (spouseSlot < 0 || spouseSlot <= slot) continue;
          const first = boxOf(cardAt(generation, slot));
          const second = boxOf(cardAt(generation, spouseSlot));
          if (!first || !second) continue;
          const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          line.setAttribute('class', 'pedigree-spouse-link');
          if (Math.abs(first.midY - second.midY) < 2) {
            const left = first.midX < second.midX ? first : second;
            const right = first.midX < second.midX ? second : first;
            line.setAttribute('d', `M ${left.right} ${left.midY} H ${right.left}`);
          } else {
            const left = first.midX < second.midX ? first : second;
            const right = first.midX < second.midX ? second : first;
            const junctionX = (left.right + right.left) / 2;
            line.setAttribute('d', `M ${left.right} ${left.midY} H ${junctionX} V ${right.midY} H ${right.left}`);
          }
          svg.append(line);
        }
      }
      const childIds = rows[generation] || [];
      childIds.forEach((childId, slot) => {
        if (!childId) return;
        const childCard = cardAt(generation, slot);
        if (!childCard) return;
        // The two parent slots for this child are 2*slot and 2*slot+1.
        const pair = [cardAt(generation + 1, slot * 2), cardAt(generation + 1, slot * 2 + 1)]
          .filter((card) => card && card.dataset.pedigreePerson);
        if (!pair.length) return;
        const child = boxOf(childCard);
        const boxes = pair.map(boxOf);
        const startX = child.right;
        const endX = Math.min(...boxes.map((box) => box.left));
        const gap = Math.max(0, endX - startX);
        // Stagger the vertical run per group so neighbouring groups stay apart:
        // odd groups turn early in the gap, even groups turn late.
        const evenGroup = slot % 2 === 0;
        const elbowX = evenGroup ? startX + gap * 0.32 : startX + gap * 0.68;
        for (const box of boxes) {
          const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          path.setAttribute('d', `M ${startX} ${child.midY} H ${elbowX} V ${box.midY} H ${box.left}`);
          svg.append(path);
        }
        if (boxes.length > 1) {
          // Vertical spine joining both parents back to the shared elbow.
          const spine = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          const ys = boxes.map((box) => box.midY);
          spine.setAttribute('d', `M ${elbowX} ${Math.min(...ys)} V ${Math.max(...ys)}`);
          svg.append(spine);
        }
      });
    }
  }

  function renderPedigreeView() {
    const chart = document.querySelector('#pedigreeChart');
    const person = state.people.get(state.selectedId);
    const summary = document.querySelector('#pedigreeSummary');
    document.querySelector('#pedigreePersonName').textContent = person?.name || '';
    chart.replaceChildren();
    if (!person) {
      summary.textContent = 'Select a person in the tree to see their pedigree.';
      return;
    }
    const rows = pedigreeGenerations(person.id, pedigreeMaxGenerations);
    const recorded = rows.flat().filter(Boolean).length - 1;
    summary.textContent = `${recorded} ancestor${recorded === 1 ? '' : 's'} over ${rows.length - 1} generation${rows.length === 2 ? '' : 's'} · generations three and older show name and dates only`;
    const flow = document.createElement('div');
    flow.className = 'pedigree-flow';
    const columns = [];
    for (const [generation, ids] of rows.entries()) {
      const column = document.createElement('div');
      column.className = `pedigree-column pedigree-column-gen${generation}`;
      const label = document.createElement('div');
      label.className = 'pedigree-column-label';
      label.textContent = pedigreeGenerationLabels[generation] || `Generation ${generation}`;
      column.append(label);
      for (const id of ids) column.append(pedigreeCard(id, generation, generation === 0));
      flow.append(column);
      columns.push(column);
    }
    chart.append(flow);
    // Layout must settle before measuring card positions for the connectors.
    // Connectors are drawn at natural size, then the whole flow is scaled to fit
    // the centre panel, so the SVG geometry stays in one coordinate space.
    requestAnimationFrame(() => {
      drawPedigreeLinks(flow, columns, rows);
      fitPedigreeFlow(flow, chart);
    });
  }

  // Shrinks the flow so all generations fit side by side in the middle panel
  // rather than scrolling horizontally. The user's zoom multiplies that fit.
  function fitPedigreeFlow(flow, chart) {
    if (!flow || !chart) return;
    const userZoom = state.pedigreeZoom || 1;
    flow.style.zoom = '1';
    const available = chart.clientWidth - 40;
    const natural = flow.offsetWidth;
    if (available <= 0 || natural <= 0) return;
    const fit = Math.min(1, available / natural);
    flow.style.zoom = String(fit * userZoom);
  }

  function setPedigreeMode(on) {
    if (on && !state.people.size) return;
    state.pedigreeMode = on;
    if (on) {
      if (state.mediaLibraryMode) setMediaLibraryMode(false);
      if (state.reportsMode) setReportsMode(false);
      if (state.mapMode) setMapMode(false);
      // The pedigree is drawn inside the viewport, so the dashboard must stand down.
      setTreeMaintenanceMode(false);
      if (favouritesModeIsOn()) setFavouritesMode(false);
      // Coming from Reports or the Media library, the hidden main panel
      // reappears with its tree layout.
      elements.viewport.hidden = false;
      document.querySelector('.main-panel .main-heading').hidden = false;
      document.querySelector('.graph-footer').hidden = false;
    }
    // The pedigree is drawn inside the relationship-map viewport, so the app
    // shell (topbar, directory, person record) stays visible around it.
    const view = document.querySelector('#pedigreeView');
    view.hidden = !on;
    elements.appShell.hidden = state.reportsMode || state.mediaLibraryMode;
    elements.reportsView.hidden = !state.reportsMode;
    elements.mediaLibraryView.hidden = !state.mediaLibraryMode;
    document.querySelector('.main-panel').classList.toggle('pedigree-mode', on);
    if (on) {
      document.querySelector('#viewEyebrow').textContent = 'PEDIGREE';
      document.querySelector('.graph-footer-right').textContent = 'CLICK AN ANCESTOR TO FOLLOW THAT LINE';
      // Hand the zoom controls to the pedigree chart at 100%.
      state.pedigreeZoom = 1;
      elements.zoomLabel.textContent = '100%';
      elements.zoomOut.disabled = false;
      elements.zoomIn.disabled = false;
      elements.printMapButton.title = 'Print pedigree chart (A4)';
      elements.printMapButton.setAttribute('aria-label', 'Print pedigree chart');
    } else {
      document.querySelector('#viewEyebrow').textContent = 'RELATIONSHIP MAP';
      document.querySelector('.graph-footer-right').textContent = 'SELECT A PERSON TO RECENTER';
      elements.printMapButton.title = 'Print relationship map (A4)';
      elements.printMapButton.setAttribute('aria-label', 'Print relationship map');
      setZoom(state.zoom);
    }
    syncViewSwitch();
    if (on) renderPedigreeView();
  }

  // Keeps the top-bar dropdown matching whichever view is currently active.
  // The Favourites page is its own full-page view, so it wins when it is open
  // (see favouritesModeIsOn, defined with the page in module 22).
  function syncViewSwitch() {
    const select = document.querySelector('#viewSwitch');
    if (!select) return;
    if (favouritesModeIsOn()) { select.value = 'favourites'; return; }
    select.value = state.mediaLibraryMode ? 'media' : state.reportsMode ? 'reports' : state.pedigreeMode ? 'pedigree' : state.mapMode ? 'map' : 'tree';
  }

  const reportMonthNames = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  // Sorts on the first date in the value; qualifiers such as ABT/BEF/BET are compared by their stated date.
  function reportDateKey(date) {
    const text = String(date || '').toUpperCase();
    const match = text.match(/(?:(\d{1,2})\s+)?(?:(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\.?\s+)?(?<!\d)(\d{3,4})(?!\d)/);
    if (!match) return null;
    const month = match[2] ? reportMonthNames.indexOf(match[2]) + 1 : 0;
    const day = month && match[1] ? Number(match[1]) : 0;
    return { key: Number(match[3]) * 10000 + month * 100 + day, year: Number(match[3]), approximate: /\b(ABT|ABOUT|BEF|BEFORE|AFT|AFTER|EST|CAL|BET|FROM|TO|C|CIRCA)\b/.test(text) };
  }

  // Specific roles precede generic terms: bank/railway clerks, marine engineers and printing directors.
  const reportOccupationTaxonomy = [
    ['Protective Services', [
      ['Police Officer', /\bpolice\b/]
    ]],
    ['Law & Judiciary', [
      ['Solicitor/Barrister', /\b(?:barrister.*solicitor|solicitor.*barrister)\b/],
      ['Barrister', /\bbarrister\b/], ['Solicitor', /\bsolicitor\b/],
      ['Judge', /\bjudge\b/], ['Doctor of Laws', /\bdoctor of laws\b/]
    ]],
    ['Healthcare & Medical', [
      ['Dental Nurse', /\bdental nurse\b/], ['Nurse', /\bnurse\b/],
      ['Medical Officer', /\bmedical officer\b/], ['Morbid Anatomist', /\bmorbid anatomist\b/],
      ['Medical Research Staff', /\b(?:research medical|medical research) staff\b/],
      ['Homeopath', /\bhom[eo]+opath\b/], ['Physician', /\b(?:doctor|physician)\b/]
    ]],
    ['Science & Research', [
      ['Analytical Chemist', /\banalytical chemist\b/], ['Chemist', /\bchemist\b/],
      ['Geophysicist', /\bgeophysicist\b/], ['Scientist', /\bscientist\b/], ['Researcher', /\bresearcher\b/]
    ]],
    ['Printing & Publishing', [
      ['Printing Director', /\bprinting director\b/], ['Printer', /\bprinter\b/],
      ['Compositor', /\bcompositor\b/], ['Bookbinder', /\bbook[\s-]?binder\b/]
    ]],
    ['Manufacturing & Industrial', [
      ['Wood Machinist', /\bwood machinist\b/], ['Blast Furnace Worker', /\bblast furnace\b/],
      ['Chemical Manufacturing', /\bchemical manufactur(?:ing|er)\b/],
      ['Extract Manufacturer', /\bextract manufacturer\b/], ['Draft Maker', /\bdraft maker\b/],
      ['Spinner', /\bspinner\b/]
    ]],
    ['Engineering & Technical', [
      ['Marine Engineer', /\b(?:engineer.*(?:marine|ship)|(?:marine|ship).*engineer)\b/],
      ['Engineer', /\bengineer\b/], ['Telegraphist', /\btelegraphist\b/],
      ['Mechanic', /\bmechanic\b/], ['Machinist', /\bmachinist\b/]
    ]],
    ['Education & Academia', [
      ['Student Teacher', /\bstudent teacher\b/], ['Head Teacher', /\bhead teacher\b/],
      ['Teacher', /\b(?:teacher|schoolmaster|schoolmistress|assistant master)\b/],
      ['Principal', /\bprincipal\b/], ['Lecturer', /\blecturer\b/], ['Professor', /\bprofessor\b/]
    ]],
    ['Agriculture & Farming', [
      ['Farm Labourer', /\bfarm[\s-]*(?:labourer|worker)\b/], ['Farmer', /\bfarmer\b/],
      ['Crofter', /\bcrofter\b/], ['Shepherd', /\bshepherd\b/],
      ['Market Gardener', /\bmarket gardener\b/], ['Horticulturist', /\bhorticulturist\b/],
      ['Seedsman', /\bseedsman\b/]
    ]],
    ['Mining & Resources', [
      ['Mine Manager', /\bmine manager\b/], ['Miner', /\bminer\b/]
    ]],
    ['Transport & Railways', [
      ['Railway Clerk', /\brailway clerk\b/], ['Railway Porter', /\brailway porter\b/],
      ['Railway Worker', /\brailway (?:employee|worker)\b/],
      ['Locomotive Fireman', /\bloc(?:omotive|o) fireman\b/], ['Motor Driver', /\bmotor driver\b/]
    ]],
    ['Sales & Business Development', [
      ['Commercial Traveller', /\bcommercial traveller\b/],
      ['Sales Traveller', /\btraveller.*sales\b/], ['Sales Manager', /\bsales manager\b/],
      ['Salesperson', /\b(?:salesman|saleswoman|salesperson)\b/]
    ]],
    ['Clerical & Administration', [
      ['Clerk', /\bclerk\b/], ['Secretary', /\bsecretary\b/],
      ['Receptionist', /\breceptionist\b/], ['Cashier', /\bcashier\b/]
    ]],
    ['Merchants, Import & Export', [
      ['Merchant', /\bmerchants?\b/], ['Importer', /\bimporters?\b/],
      ['Exporter', /\bexporters?\b/], ['Manufacturing Agent', /\bmanufacturing agent\b/]
    ]],
    ['Finance & Banking', [
      ['Accountant', /\baccountant\b/], ['Bookkeeper', /\bbook[\s-]?keeper\b/],
      ['Bank Manager', /\bbank manager\b/], ['Underwriter', /\bunderwriter\b/], ['Treasurer', /\btreasurer\b/]
    ]],
    ['Government & Public Service', [
      ['Public Servant', /\bpublic servant\b/], ['Civil Servant', /\bcivil servant\b/],
      ['Customs Officer', /\bcustoms officer\b/], ['Public Trustee', /\bpublic trustee\b/],
      ['Inspector', /\binspector\b/]
    ]],
    ['Construction & Building Trades', [
      ['Builder', /\bbuilder\b/], ['Bricklayer', /\bbricklayer\b/],
      ['Mason', /\b(?:mason|stoneworker)\b/], ['Joiner', /\bjoiner\b/], ['Plumber', /\bplumber\b/]
    ]],
    ['Maritime & Shipping', [
      ['Shipmaster', /\bship[\s-]?master\b/], ['Master Mariner', /\bmaster mariner\b/],
      ['Shipwright', /\bship[\s-]?wright\b/], ['Seaman', /\bsea[\s-]?m[ae]n\b/],
      ['Sailor', /\bsailor\b/], ['Shipping Worker', /\bshipping\b/]
    ]],
    ['Retail & Commerce', [
      ['Grocer', /\bgrocer\b/], ['Shopkeeper', /\bshop[\s-]?keeper\b/],
      ['Draper', /\bdraper\b/], ['Wool Buyer', /\bwool buyer\b/],
      ['Book Store Employee', /\bbook[\s-]?store employee\b/]
    ]],
    ['Hospitality & Tourism', [
      ['Hotel Keeper', /\bhotel[\s-]?keeper\b/], ['Publican', /\bpublican\b/],
      ['Hostess', /\bhostess\b/], ['Innkeeper', /\binn[\s-]?keeper\b/],
      ['Cafe Operator', /\bcafe operator\b/]
    ]],
    ['Management & Executive', [
      ['Managing Director', /\bmanaging director\b/], ['Director', /\bdirector\b/],
      ['General Manager', /\bgeneral manager\b/], ['Manager', /\bmanager\b/], ['Chairman', /\bchairman\b/]
    ]],
    ['Trades & Craftsmanship', [
      ['Baker', /\bbaker\b/], ['Basket Maker', /\bbasket maker\b/], ['Blacksmith', /\bblacksmith\b/],
      ['Coachbuilder', /\bcoach[\s-]?builder\b/], ['Mantelpiece Maker', /\bmantelpiece maker\b/],
      ['Tailor', /\b(?:tailor|tailoress)\b/], ['Sailmaker', /\bsailmaker\b/]
    ]],
    ['Arts, Music & Media', [
      ['Band Member', /\bband member\b/], ['Choir Member', /\bchoir member\b/],
      ['News Correspondent', /\b(?:foreign )?news correspondent\b/], ['Librarian', /\blibrarian\b/]
    ]],
    ['Labouring & General Work', [
      ['Labourer', /\blabourers?\b/], ['Yardman', /\byardman\b/],
      ['Storeman', /\bstoreman\b/], ['Bushman', /\bbushman\b/]
    ]],
    ['Religious Occupations', [
      ['Priest', /\bpriest\b/]
    ]],
    ['Domestic / Unpaid', [
      ['Home Duties', /\bhome duties\b/], ['Spinster', /^spinster$/]
    ]],
    ['Unknown / Miscellaneous', []]
  ];

  function reportOccupation(value) {
    const original = value;
    const description = value.trim().replace(/\s+/g, ' ');
    const occupation = description.split(',')[0].normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase().replace(/\blaborers?\b/g, (word) => word.replace('labor', 'labour'));
    // Bank clerk must precede the general clerk rule without moving every finance role ahead of merchants.
    if (/\bbank clerk\b/.test(occupation)) return { original, standard: 'Bank Clerk', category: 'Finance & Banking' };
    for (const [category, rules] of reportOccupationTaxonomy) {
      for (const [standard, pattern] of rules) {
        if (pattern.test(occupation)) return { original, standard, category };
      }
    }
    return { original, standard: description, category: 'Unknown / Miscellaneous' };
  }

  function matchesOccupationType(person, category) {
    return !category || person.events.some((event) =>
      event.type === 'OCCU' && event.value.trim() && reportOccupation(event.value).category === category);
  }

  function populateOccupationFilter() {
    const select = elements.occupationTypeFilter;
    const selected = state.directoryFilters.occupationType;
    select.replaceChildren(new Option('All occupation types', ''));
    const categories = reportOccupationTaxonomy.map(([category]) => category).sort((a, b) => a.localeCompare(b));
    for (const category of categories) select.add(new Option(category, category));
    select.disabled = !state.people.size;
    select.value = categories.includes(selected) ? selected : '';
    state.directoryFilters.occupationType = select.value;
  }

  function buildReportStats() {
    const people = [...state.people.values()];
    const stats = {
      total: people.length,
      men: people.filter((person) => person.sex === 'M').length,
      women: people.filter((person) => person.sex === 'F').length,
      withMedia: people.filter((person) => person.mediaPaths.length).length,
      mediaFiles: new Set(people.flatMap((person) => person.mediaPaths)).size,
      countries: new Map(), unmatchedPlaces: new Set(), births: [], decades: new Map(),
      occupations: new Map(), withOccupation: 0, surnames: new Map(),
      birthCountry: { withCountry: 0, unrecognised: 0, noPlace: 0 },
      deathCountry: { withCountry: 0, unrecognised: 0, noPlace: 0, excluded: 0 }
    };
    stats.unknownSex = stats.total - stats.men - stats.women;
    stats.withoutMedia = stats.total - stats.withMedia;
    const addPlace = (place, personIds) => {
      if (!place) return;
      const country = countryFlagForPlace(place)?.country;
      if (!country) { stats.unmatchedPlaces.add(place.trim().toLocaleLowerCase()); return; }
      if (!stats.countries.has(country)) stats.countries.set(country, new Set());
      personIds.forEach((id) => stats.countries.get(country).add(id));
    };
    for (const person of people) {
      for (const event of person.events) addPlace(event.place, [person.id]);
      // Surname tally for the popular-surnames chart. People with no recorded
      // surname are counted separately so they do not form a fake top entry.
      const surname = (person.surname || '').trim();
      if (surname) {
        const key = surname.toLocaleLowerCase();
        if (!stats.surnames.has(key)) stats.surnames.set(key, { label: surname, count: 0 });
        stats.surnames.get(key).count += 1;
      }
      for (const [type, tally] of [['BIRT', stats.birthCountry], ['DEAT', stats.deathCountry]]) {
        const event = person.events.find((item) => item.type === type);
        // No death event or no death date: possibly living, so left out of the death country count.
        if (type === 'DEAT' && !(event?.date || '').trim()) { tally.excluded += 1; continue; }
        const place = (event?.place || '').trim();
        if (!place) tally.noPlace += 1;
        else if (countryFlagForPlace(place)) tally.withCountry += 1;
        else tally.unrecognised += 1;
      }
      const occupations = new Set();
      for (const event of person.events) {
        if (event.type !== 'OCCU') continue;
        if (!event.value.trim()) continue;
        const { original, standard, category: label } = reportOccupation(event.value);
        const key = label.toLocaleLowerCase();
        if (!stats.occupations.has(key)) stats.occupations.set(key, { label, count: 0, descriptions: new Set() });
        stats.occupations.get(key).descriptions.add(`${original} -> ${standard}`);
        if (occupations.has(key)) continue;
        occupations.add(key);
        stats.occupations.get(key).count += 1;
      }
      if (occupations.size) stats.withOccupation += 1;
      const birth = person.events.find((event) => event.type === 'BIRT');
      const parsed = reportDateKey(birth?.date);
      if (parsed) {
        stats.births.push({ person, birth, ...parsed });
        const decade = Math.floor(parsed.year / 10) * 10;
        stats.decades.set(decade, (stats.decades.get(decade) || 0) + 1);
      }
    }
    for (const family of state.families.values()) {
      const spouses = [family.husbandId, family.wifeId].filter((id) => state.people.has(id));
      for (const event of [family.marriage, family.divorce]) if (event) addPlace(event.place, spouses);
    }
    stats.births.sort((a, b) => a.key - b.key || a.person.name.localeCompare(b.person.name));
    return stats;
  }

  function reportElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function reportPercent(value, total) {
    return total ? `${Math.round((value / total) * 100)}%` : '0%';
  }

  function reportStatCard(label, value, detail, accent) {
    const card = reportElement('div', 'report-stat');
    if (accent) card.style.setProperty('--report-accent', accent);
    card.append(reportElement('div', 'report-stat-label', label), reportElement('div', 'report-stat-value', value));
    if (detail) card.append(reportElement('div', 'report-stat-detail', detail));
    return card;
  }

  function reportPanel(title, wide = false) {
    const panel = reportElement('section', `report-panel${wide ? ' is-wide' : ''}`);
    panel.append(reportElement('h2', '', title));
    return panel;
  }

  function reportDonut(segments, caption) {
    const total = segments.reduce((sum, segment) => sum + segment.value, 0);
    const wrap = reportElement('div', 'report-donut');
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 120 120');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', segments.map((segment) => `${segment.label}: ${segment.value}`).join(', '));
    const radius = 46;
    const circumference = 2 * Math.PI * radius;
    const track = document.createElementNS(ns, 'circle');
    Object.entries({ cx: 60, cy: 60, r: radius, fill: 'none', stroke: '#eef3f0', 'stroke-width': 16 }).forEach(([key, value]) => track.setAttribute(key, value));
    svg.append(track);
    let offset = 0;
    for (const segment of segments) {
      if (!segment.value || !total) continue;
      const length = (segment.value / total) * circumference;
      const arc = document.createElementNS(ns, 'circle');
      Object.entries({ cx: 60, cy: 60, r: radius, fill: 'none', stroke: segment.color, 'stroke-width': 16, 'stroke-dasharray': `${length} ${circumference - length}`, 'stroke-dashoffset': String(-offset), transform: 'rotate(-90 60 60)' })
        .forEach(([key, value]) => arc.setAttribute(key, value));
      const title = document.createElementNS(ns, 'title');
      title.textContent = `${segment.label}: ${segment.value.toLocaleString()} (${reportPercent(segment.value, total)})`;
      arc.append(title);
      svg.append(arc);
      offset += length;
    }
    const totalText = document.createElementNS(ns, 'text');
    Object.entries({ x: 60, y: 62, 'text-anchor': 'middle', class: 'report-donut-total' }).forEach(([key, value]) => totalText.setAttribute(key, value));
    totalText.textContent = total.toLocaleString();
    const captionText = document.createElementNS(ns, 'text');
    Object.entries({ x: 60, y: 78, 'text-anchor': 'middle', class: 'report-donut-caption' }).forEach(([key, value]) => captionText.setAttribute(key, value));
    captionText.textContent = caption;
    svg.append(totalText, captionText);
    const legend = reportElement('ul', 'report-legend');
    for (const segment of segments) {
      const item = document.createElement('li');
      const swatch = reportElement('span', 'report-swatch');
      swatch.style.background = segment.color;
      const value = reportElement('span', 'report-legend-value', segment.value.toLocaleString());
      value.append(' ', reportElement('small', '', reportPercent(segment.value, total)));
      item.append(swatch, reportElement('span', '', segment.label), value);
      legend.append(item);
    }
    wrap.append(svg, legend);
    return wrap;
  }

  function reportPersonLink(person, className = 'report-person-link') {
    const button = makeButton(person.name, className);
    button.dataset.reportPerson = person.id;
    button.title = `Open ${person.name}'s Person Record`;
    return button;
  }

  function appendReportBars(panel, rows, category, options = {}) {
    const bars = reportElement('div', 'report-bars');
    const top = rows[0][1];
    rows.forEach(([label, value, descriptions], index) => {
      const row = reportElement('div', `report-bar-row${index >= 10 ? ' is-extra' : ''}`);
      row.hidden = index >= 10;
      row.title = `${label}: ${value.toLocaleString()} ${value === 1 ? 'person' : 'people'}`;
      if (descriptions) row.title += `\nRecorded descriptions: ${descriptions}`;
      const track = reportElement('div', 'report-bar-track');
      const fill = reportElement('div', 'report-bar-fill');
      fill.style.width = `${(value / top) * 100}%`;
      track.append(fill);
      const labelEl = reportElement('span', 'report-bar-label', label);
      // Country rows show the flag before the name, using the same flag files
      // as the person cards; inserted first so the name follows it.
      if (options.flags) {
        const country = countryFlagForPlace(label);
        if (country) {
          const flag = reportElement('img', 'report-bar-flag');
          flag.src = `flags/4x3/${country.file}`;
          flag.alt = '';
          flag.title = country.country;
          labelEl.prepend(flag);
        }
      }
      row.append(labelEl, track, reportElement('span', 'report-bar-value', value.toLocaleString()));
      bars.append(row);
    });
    panel.append(bars);
    if (rows.length > 10) {
      const more = makeButton(`Show all ${rows.length} ${category}`, 'report-more');
      more.dataset.reportMore = more.textContent;
      panel.append(more);
    }
  }

  function renderReports() {
    if (!state.reportsMode) return;
    const stats = buildReportStats();
    document.querySelector('#reportsFileName').textContent = state.fileName;
    document.querySelector('#reportsSubtitle').textContent = `A summary of the ${stats.total.toLocaleString()} people recorded in this GEDCOM.`;
    const earliest = stats.births[0];

    const cards = reportElement('div', 'report-stats');
    cards.append(
      reportStatCard('Total people', stats.total.toLocaleString(), `${state.families.size.toLocaleString()} family records`, 'var(--ink)'),
      reportStatCard('Men', stats.men.toLocaleString(), `${reportPercent(stats.men, stats.total)} of people`, 'var(--blue)'),
      reportStatCard('Women', stats.women.toLocaleString(), `${reportPercent(stats.women, stats.total)} of people`, 'var(--coral)'),
      reportStatCard('Countries', stats.countries.size.toLocaleString(), 'Recognised in event places', 'var(--gold)'),
      reportStatCard('With media', stats.withMedia.toLocaleString(), `${stats.mediaFiles.toLocaleString()} distinct media files`, 'var(--green)'),
      reportStatCard('Without media', stats.withoutMedia.toLocaleString(), `${reportPercent(stats.withoutMedia, stats.total)} of people`, '#a3b3ab')
    );

    const charts = reportElement('div', 'report-charts');

    const sexPanel = reportPanel('Men and women');
    const sexSegments = [
      { label: 'Men', value: stats.men, color: '#5a88a1' },
      { label: 'Women', value: stats.women, color: '#c9694e' }
    ];
    if (stats.unknownSex) sexSegments.push({ label: 'Not recorded', value: stats.unknownSex, color: '#b8c4be' });
    sexPanel.append(reportDonut(sexSegments, 'PEOPLE'));

    const mediaPanel = reportPanel('Media coverage');
    mediaPanel.append(reportDonut([
      { label: 'People with media', value: stats.withMedia, color: '#2f786a' },
      { label: 'People without media', value: stats.withoutMedia, color: '#d5dfda' }
    ], 'PEOPLE'));
    mediaPanel.append(reportElement('p', 'report-note', 'Counts photos and PDFs attached to the person or to any of their life events.'));

    const countryCoveragePanel = (title, tally, eventLabel, note) => {
      const panel = reportPanel(title);
      const without = tally.unrecognised + tally.noPlace;
      panel.append(reportDonut([
        { label: `With a ${eventLabel} country`, value: tally.withCountry, color: '#2f786a' },
        { label: `${eventLabel[0].toUpperCase()}${eventLabel.slice(1)} place with no recognised country`, value: tally.unrecognised, color: '#d6a63f' },
        { label: `No ${eventLabel} place recorded`, value: tally.noPlace, color: '#d5dfda' }
      ], 'PEOPLE'));
      panel.append(reportElement('p', 'report-note', `${tally.withCountry.toLocaleString()} ${tally.withCountry === 1 ? 'person has' : 'people have'} a ${eventLabel} country and ${without.toLocaleString()} ${without === 1 ? 'does' : 'do'} not. ${note}`));
      return panel;
    };
    const birthCountryPanel = countryCoveragePanel('Birth country', stats.birthCountry, 'birth',
      'Uses the place on the first birth event, as the directory filter and Settings > People without a birth country do.');
    const deathCountryPanel = countryCoveragePanel('Death country', stats.deathCountry, 'death',
      `Counts only people with a recorded death date, using the place on their first death event.${stats.deathCountry.excluded ? ` ${stats.deathCountry.excluded.toLocaleString()} ${stats.deathCountry.excluded === 1 ? 'person is' : 'people are'} not counted because no death date is recorded; this includes anyone who may be living.` : ''}`);

    const earliestPanel = reportPanel('Earliest recorded birth');
    if (earliest) {
      earliestPanel.append(reportPersonLink(earliest.person, 'report-earliest-name'));
      earliestPanel.append(reportElement('p', 'report-earliest-meta', [`Born ${earliest.birth.date}`, earliest.birth.place].filter(Boolean).join(' · ')));
      const tied = stats.births.filter((entry) => entry.key === earliest.key).length;
      if (tied > 1) earliestPanel.append(reportElement('p', 'report-note', `${tied} people share this earliest birth date.`));
      const runners = stats.births.slice(1, 6);
      if (runners.length) {
        const list = reportElement('ol', 'report-runners');
        list.start = 2;
        for (const entry of runners) {
          const item = document.createElement('li');
          item.append(reportPersonLink(entry.person), document.createTextNode(' '), reportElement('span', 'report-runner-date', `· ${entry.birth.date}`));
          list.append(item);
        }
        earliestPanel.append(list);
      }
      if (earliest.approximate) earliestPanel.append(reportElement('p', 'report-note', 'This date is approximate or a range, so it is compared using the first date it states.'));
    } else {
      earliestPanel.append(reportElement('p', 'report-empty', 'No birth dates are recorded in this tree.'));
    }
    const undated = stats.total - stats.births.length;
    if (undated) earliestPanel.append(reportElement('p', 'report-note', `${undated.toLocaleString()} ${undated === 1 ? 'person has' : 'people have'} no birth year recorded and ${undated === 1 ? 'is' : 'are'} not included.`));

    const birthsPanel = reportPanel('Births by decade');
    if (stats.decades.size) {
      const decades = [...stats.decades.keys()];
      const first = Math.min(...decades);
      const last = Math.max(...decades);
      const peak = Math.max(...stats.decades.values());
      const count = (last - first) / 10 + 1;
      const labelEvery = Math.max(1, Math.ceil(count / 12));
      const columns = reportElement('div', 'report-columns');
      columns.setAttribute('role', 'img');
      columns.setAttribute('aria-label', `Births by decade from the ${first}s to the ${last}s`);
      for (let decade = first, index = 0; decade <= last; decade += 10, index += 1) {
        const value = stats.decades.get(decade) || 0;
        const column = reportElement('div', 'report-column');
        column.title = `${decade}s: ${value.toLocaleString()} ${value === 1 ? 'birth' : 'births'}`;
        const bar = reportElement('div', `report-column-bar${value ? ' has-value' : ''}`);
        bar.style.height = `calc((100% - 18px) * ${value / peak})`;
        column.append(bar, reportElement('div', 'report-column-label', index % labelEvery === 0 ? `${decade}s` : ''));
        columns.append(column);
      }
      birthsPanel.append(columns);
      const peakDecade = [...stats.decades.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
      birthsPanel.append(reportElement('p', 'report-note', `${stats.births.length.toLocaleString()} people with a birth year, from the ${first}s to the ${last}s. Busiest decade: ${peakDecade[0]}s (${peakDecade[1].toLocaleString()}).`));
    } else {
      birthsPanel.append(reportElement('p', 'report-empty', 'No birth years are recorded in this tree.'));
    }

    const countryPanel = reportPanel('People by country', true);
    const countryRows = [...stats.countries.entries()].map(([country, ids]) => [country, ids.size])
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    if (countryRows.length) {
      appendReportBars(countryPanel, countryRows, 'countries', { flags: true });
      countryPanel.append(reportElement('p', 'report-note', `People are counted once per country where any of their life events took place, so totals can exceed the number of people.${stats.unmatchedPlaces.size ? ` ${stats.unmatchedPlaces.size.toLocaleString()} distinct place ${stats.unmatchedPlaces.size === 1 ? 'name does' : 'names do'} not include a recognised country.` : ''}`));
    } else {
      countryPanel.append(reportElement('p', 'report-empty', 'No recognised countries were found in the recorded places.'));
    }

    const surnamePanel = reportPanel('Most popular family surnames');
    const surnameRows = [...stats.surnames.values()].map(({ label, count }) => [label, count])
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    if (surnameRows.length) {
      appendReportBars(surnamePanel, surnameRows, 'surnames');
      const withSurname = surnameRows.reduce((sum, [, count]) => sum + count, 0);
      const withoutSurname = stats.total - withSurname;
      surnamePanel.append(reportElement('p', 'report-note', `Each person is counted once by their recorded surname. ${surnameRows.length.toLocaleString()} distinct ${surnameRows.length === 1 ? 'surname is' : 'surnames are'} recorded${withoutSurname ? `; ${withoutSurname.toLocaleString()} ${withoutSurname === 1 ? 'person has' : 'people have'} no surname and ${withoutSurname === 1 ? 'is' : 'are'} not included` : ''}.`));
    } else {
      surnamePanel.append(reportElement('p', 'report-empty', 'No surnames are recorded in this tree.'));
    }

    const occupationPanel = reportPanel('Most popular occupations', true);
    const occupationRows = [...stats.occupations.values()].map(({ label, count, descriptions }) => [label, count, [...descriptions].sort().join('; ')])
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    if (occupationRows.length) {
      appendReportBars(occupationPanel, occupationRows, 'categories');
      occupationPanel.append(reportElement('p', 'report-note', `${stats.withOccupation.toLocaleString()} people have an occupation entry. Each person is counted once per category using a 27-category report taxonomy; totals can exceed the number of people. Hover over a bar to see original descriptions -> standard occupations. Grouping is inferred from keywords, not a verified fact. Unknown / Miscellaneous includes unmapped entries; Spinster is grouped under Domestic / Unpaid but is a recorded status, not proof of an occupation. Original GEDCOM entries are unchanged.`));
    } else {
      occupationPanel.append(reportElement('p', 'report-empty', 'No occupations are recorded in this tree.'));
    }

    charts.append(sexPanel, mediaPanel, birthCountryPanel, deathCountryPanel, earliestPanel, birthsPanel, countryPanel, surnamePanel, occupationPanel);
    elements.reportsContent.replaceChildren(cards, charts);
  }

  function printReports() {
    if (!state.reportsMode) return;
    if (printCleanup) printCleanup();
    const printedOn = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
    elements.printFooter.textContent = `Reports · ${state.fileName} · Printed ${printedOn} from Kinship Atlas · Private family research; may include living people.`;
    document.body.classList.add('print-reports');
    setPrintPageOrientation(null);
    const restoreTheme = forcePrintLightTheme();
    const cleanup = () => {
      printCleanup = null;
      window.removeEventListener('afterprint', cleanup);
      document.body.classList.remove('print-reports');
      elements.printFooter.textContent = '';
      restoreTheme();
    };
    printCleanup = cleanup;
    window.addEventListener('afterprint', cleanup);
    window.print();
  }

  // Printed pages are always light: a dark theme wastes ink and photos, charts
  // and maps are designed for the light palette. The current theme is restored
  // as soon as the print dialog closes.
  const printLightThemes = new Set(['dark']);
  function forcePrintLightTheme() {
    const root = document.documentElement;
    const previous = root.dataset.theme;
    if (!printLightThemes.has(previous)) return () => { };
    root.dataset.theme = 'heritage';
    // Any dark-mode stylesheet rules stop matching; also drop the dark
    // native-widget hint so form controls print light.
    const meta = document.querySelector('meta[name="color-scheme"]');
    const previousMeta = meta?.getAttribute('content');
    if (meta) meta.setAttribute('content', 'light');
    return () => {
      root.dataset.theme = previous;
      if (meta && previousMeta) meta.setAttribute('content', previousMeta);
    };
  }
  // ---------------------------------------------------------------------------
  // 11. Editors and dialogs (person, life events, relationships, deletion)
  // ---------------------------------------------------------------------------

  function appendGedcomFieldRow(field = { level: 1, tag: 'NOTE', value: '' }) {
    const row = document.createElement('div');
    row.className = 'gedcom-field-row';
    const level = document.createElement('input');
    level.className = 'gedcom-level-input';
    level.type = 'number';
    level.min = '1';
    level.max = '99';
    level.value = String(field.level);
    level.setAttribute('aria-label', 'GEDCOM level');
    const tag = document.createElement('input');
    tag.className = 'gedcom-tag-input';
    tag.type = 'text';
    tag.maxLength = 32;
    tag.value = field.tag;
    tag.setAttribute('aria-label', 'GEDCOM tag');
    const value = document.createElement('textarea');
    value.className = 'gedcom-value-input';
    value.rows = 1;
    value.value = field.value;
    value.setAttribute('aria-label', 'GEDCOM field value');
    const remove = makeButton('×', 'gedcom-field-remove');
    remove.setAttribute('aria-label', 'Remove GEDCOM field');
    row.append(level, tag, value, remove);
    elements.personFieldsEditor.append(row);
    return row;
  }

  function openPersonEditor(person) {
    state.pendingEditPersonId = person.id;
    elements.personEditorError.hidden = true;
    elements.personFieldsEditor.replaceChildren();
    for (const field of person.fields) appendGedcomFieldRow(field);
    elements.personEditorDialog.showModal();
  }

  function openPersonSummaryEditor(person) {
    state.pendingPersonSummaryId = person.id;
    elements.personSummaryError.hidden = true;
    elements.personSummaryGivenName.value = person.givenName;
    elements.personSummarySurname.value = person.surname;
    elements.personSummarySex.querySelector('[data-custom-sex]')?.remove();
    if (person.sex && !['F', 'M', 'X', 'U'].includes(person.sex)) {
      const option = document.createElement('option');
      option.value = person.sex;
      option.textContent = `Recorded value · ${person.sex}`;
      option.dataset.customSex = 'true';
      elements.personSummarySex.append(option);
    }
    elements.personSummarySex.value = person.sex;
    elements.personSummaryBirthDate.value = person.events.find((event) => event.type === 'BIRT')?.date || '';
    elements.personSummaryBirthDatePicker.value = datePickerValue(elements.personSummaryBirthDate.value);
    elements.personSummaryBirthPlace.value = person.events.find((event) => event.type === 'BIRT')?.place || '';
    elements.personSummaryDeathDate.value = person.events.find((event) => event.type === 'DEAT')?.date || '';
    elements.personSummaryDeathDatePicker.value = datePickerValue(elements.personSummaryDeathDate.value);
    elements.personSummaryDeathPlace.value = person.events.find((event) => event.type === 'DEAT')?.place || '';
    elements.personSummaryDialog.showModal();
  }

  function updatePrimaryName(lines, givenName, surname) {
    const nameIndex = gedcomLineIndexOf(lines, 'NAME');
    const nameValue = `${givenName}${surname ? `${givenName ? ' ' : ''}/${surname}/` : ''}`;
    if (nameIndex < 0) {
      lines.push(`1 NAME ${nameValue}`);
      if (givenName) lines.push(`2 GIVN ${givenName}`);
      if (surname) lines.push(`2 SURN ${surname}`);
      return;
    }

    lines[nameIndex] = `1 NAME${nameValue ? ` ${nameValue}` : ''}`;
    let end = nameIndex + 1;
    while (end < lines.length) {
      const field = parseGedcomField(lines[end]);
      if (field && field.level <= 1) break;
      end += 1;
    }
    let hasGivenName = false;
    let hasSurname = false;
    for (let index = nameIndex + 1; index < end; index += 1) {
      const field = parseGedcomField(lines[index]);
      if (field?.level !== 2) continue;
      if (field.tag === 'GIVN') {
        lines[index] = `2 GIVN${givenName ? ` ${givenName}` : ''}`;
        hasGivenName = true;
      } else if (field.tag === 'SURN') {
        lines[index] = `2 SURN${surname ? ` ${surname}` : ''}`;
        hasSurname = true;
      }
    }
    let insertAt = nameIndex + 1;
    if (givenName && !hasGivenName) {
      lines.splice(insertAt, 0, `2 GIVN ${givenName}`);
      insertAt += 1;
      end += 1;
    }
    if (surname && !hasSurname) lines.splice(Math.min(insertAt, end), 0, `2 SURN ${surname}`);
  }

  function updateEventField(lines, eventTag, fieldTag, value) {
    let eventIndex = gedcomLineIndexOf(lines, eventTag);
    if (eventIndex < 0) {
      if (!value) return;
      lines.push(`1 ${eventTag}`, `2 ${fieldTag} ${value}`);
      return;
    }

    let eventEnd = eventIndex + 1;
    while (eventEnd < lines.length) {
      const field = parseGedcomField(lines[eventEnd]);
      if (field && field.level <= 1) break;
      eventEnd += 1;
    }
    const fieldIndexes = [];
    for (let index = eventIndex + 1; index < eventEnd; index += 1) {
      const eventField = parseGedcomField(lines[index]);
      if (eventField?.level === 2 && eventField.tag === fieldTag) fieldIndexes.push(index);
    }
    if (fieldIndexes.length) {
      if (value) {
        lines[fieldIndexes[0]] = `2 ${fieldTag} ${value}`;
        for (const index of fieldIndexes.slice(1).reverse()) lines.splice(index, 1);
      } else {
        for (const index of fieldIndexes.reverse()) lines.splice(index, 1);
      }
    } else if (value) {
      lines.splice(eventIndex + 1, 0, `2 ${fieldTag} ${value}`);
    }
  }

  // Marriage is a family event: it is saved as MARR inside the FAM record that links HUSB and WIFE.
  // Military has no individual-level GEDCOM tag, so it is stored as EVEN with a TYPE.
  const lifeEventTypes = [
    { key: 'RESI', label: 'Residence', tag: 'RESI', descLabel: 'Address / notes', mode: 'note' },
    { key: 'MARR', label: 'Marriage', tag: 'MARR', family: true, descLabel: '', mode: 'family' },
    { key: 'DIV', label: 'Divorce', tag: 'DIV', family: true, descLabel: '', mode: 'family' },
    { key: 'NATU', label: 'Naturalization', tag: 'NATU', descLabel: 'Notes', mode: 'note' },
    { key: 'BAPM', label: 'Baptism', tag: 'BAPM', descLabel: 'Church / notes', mode: 'note' },
    { key: 'EDUC', label: 'Education', tag: 'EDUC', descLabel: 'School or qualification', mode: 'value' },
    { key: 'OCCU', label: 'Occupation', tag: 'OCCU', descLabel: 'Occupation', mode: 'value' },
    { key: 'MILT', label: 'Military', tag: 'EVEN', type: 'Military Service', descLabel: 'Unit / rank / notes', mode: 'value' },
    { key: 'RELI', label: 'Religious', tag: 'EVEN', type: 'Religious', descLabel: 'Description / notes', mode: 'value' },
    { key: 'EMIG', label: 'Departure', tag: 'EMIG', type: 'Departure', descLabel: 'Notes', mode: 'note' },
    { key: 'IMMI', label: 'Arrival', tag: 'IMMI', type: 'Arrival', descLabel: 'Notes', mode: 'note' },
    { key: 'BURI', label: 'Burial', tag: 'BURI', descLabel: 'Cemetery / notes', mode: 'note' },
    { key: 'CREM', label: 'Cremation', tag: 'CREM', descLabel: 'Cemetery / notes', mode: 'note' },
    { key: 'BIRT', label: 'Birth', tag: 'BIRT', descLabel: 'Notes', mode: 'note' },
    { key: 'DEAT', label: 'Death', tag: 'DEAT', descLabel: 'Notes', mode: 'note' },
    { key: 'ADOP', label: 'Adoption', tag: 'ADOP', descLabel: 'Family / notes', mode: 'note' },
    { key: 'BARM', label: 'Bar Mitzvah', tag: 'BARM', descLabel: 'Synagogue / notes', mode: 'note' },
    { key: 'BASM', label: 'Bas Mitzvah', tag: 'BASM', descLabel: 'Synagogue / notes', mode: 'note' },
    { key: 'BLES', label: 'Blessing', tag: 'BLES', descLabel: 'Where / notes', mode: 'note' },
    { key: 'CHR', label: 'Christening', tag: 'CHR', descLabel: 'Church / notes', mode: 'note' },
    { key: 'CHRA', label: 'Adult Christening', tag: 'CHRA', descLabel: 'Church / notes', mode: 'note' },
    { key: 'CONF', label: 'Confirmation', tag: 'CONF', descLabel: 'Church / notes', mode: 'note' },
    { key: 'FCOM', label: 'First Communion', tag: 'FCOM', descLabel: 'Church / notes', mode: 'note' },
    { key: 'CENS', label: 'Census', tag: 'CENS', descLabel: 'Household / notes', mode: 'note' },
    { key: 'GRAD', label: 'Graduation', tag: 'GRAD', descLabel: 'School or qualification', mode: 'value' },
    { key: 'RETI', label: 'Retirement', tag: 'RETI', descLabel: 'Occupation / notes', mode: 'note' },
    { key: 'ORDN', label: 'Ordination', tag: 'ORDN', descLabel: 'Church / notes', mode: 'note' },
    { key: 'PROB', label: 'Probate', tag: 'PROB', descLabel: 'Court / will details', mode: 'value' },
    { key: 'WILL', label: 'Will', tag: 'WILL', descLabel: 'Bequest / notes', mode: 'value' },
    { key: 'SSN', label: 'Social Security Number', tag: 'SSN', descLabel: 'Number', mode: 'value' },
    { key: 'OTHER', label: 'Other', tag: 'EVEN', custom: true, descLabel: 'Description / notes', mode: 'value' }
  ];

  function lifeEventConfigFor(event) {
    if (event.familyId) return lifeEventTypes.find((entry) => entry.family && entry.tag === event.type);
    if (event.type === 'EVEN') {
      const detail = (event.detail || '').trim().toLocaleLowerCase();
      return lifeEventTypes.find((entry) => entry.type && entry.type.toLocaleLowerCase() === detail) ||
        lifeEventTypes.find((entry) => entry.custom);
    }
    return lifeEventTypes.find((entry) => entry.tag === event.type && !entry.custom && !entry.family && entry.tag !== 'EVEN') ||
      { key: event.type, label: eventNames[event.type] || event.type, tag: event.type, descLabel: 'Notes', mode: 'note' };
  }

  const lifeEventFields = () => ({
    dialog: document.querySelector('#lifeEventDialog'),
    title: document.querySelector('#lifeEventTitle'),
    type: document.querySelector('#lifeEventType'),
    customField: document.querySelector('#lifeEventCustomTypeField'),
    custom: document.querySelector('#lifeEventCustomType'),
    date: document.querySelector('#lifeEventDate'),
    picker: document.querySelector('#lifeEventDatePicker'),
    place: document.querySelector('#lifeEventPlace'),
    descLabel: document.querySelector('#lifeEventDescriptionLabel'),
    descField: document.querySelector('#lifeEventDescriptionField'),
    desc: document.querySelector('#lifeEventDescription'),
    spouseField: document.querySelector('#lifeEventSpouseField'),
    spouse: document.querySelector('#lifeEventSpouse'),
    newGivenField: document.querySelector('#lifeEventNewSpouseGivenField'),
    newGiven: document.querySelector('#lifeEventNewSpouseGiven'),
    newSurnameField: document.querySelector('#lifeEventNewSpouseSurnameField'),
    newSurname: document.querySelector('#lifeEventNewSpouseSurname'),
    marriageTypeField: document.querySelector('#lifeEventMarriageTypeField'),
    marriageType: document.querySelector('#lifeEventMarriageType'),
    error: document.querySelector('#lifeEventError'),
    remove: document.querySelector('#lifeEventDelete'),
    submit: document.querySelector('#lifeEventForm button[type="submit"]'),
    mediaHeading: document.querySelector('#lifeEventMediaHeading'),
    mediaAdd: document.querySelector('#lifeEventMediaAdd'),
    mediaInput: document.querySelector('#lifeEventMediaInput'),
    mediaList: document.querySelector('#lifeEventMediaList'),
    mediaHint: document.querySelector('#lifeEventMediaHint'),
    sourceList: document.querySelector('#lifeEventSourceList'),
    sourceAdd: document.querySelector('#lifeEventSourceAdd')
  });

  function eventMediaLines(names) {
    return names.flatMap((name) => {
      const extension = (name.match(/\.([^.\\/]+)$/)?.[1] || '').toLocaleLowerCase();
      return ['2 OBJE', `3 FILE ${name}`, ...(extension ? [`4 FORM ${extension}`] : [])];
    });
  }

  function mediaLinkedText(names) {
    return names.length ? ` ${names.length} media item${names.length === 1 ? '' : 's'} linked to the event.` : '';
  }

  // Each "2 SOUR" citation in an event block, with its deeper lines (PAGE, DATA, _APID, ...).
  function readEventCitations(lines, start) {
    const citations = [];
    const end = lifeEventBlockEnd(lines, start);
    for (let index = start + 1; index < end; index += 1) {
      const field = parseGedcomField(lines[index]);
      if (field?.level !== 2 || field.tag !== 'SOUR') continue;
      let stop = index + 1;
      while (stop < end && (parseGedcomField(lines[stop])?.level ?? 3) > 2) stop += 1;
      const block = lines.slice(index, stop);
      const pageIndex = gedcomLineIndexOf(block, 'PAGE', 3);
      let page = '';
      if (pageIndex >= 0) {
        page = parseGedcomField(block[pageIndex]).value;
        for (let offset = pageIndex + 1; offset < block.length; offset += 1) {
          const part = parseGedcomField(block[offset]);
          if (!part || part.level <= 3) break;
          if (part.level === 4 && part.tag === 'CONC') page += part.value;
          else if (part.level === 4 && part.tag === 'CONT') page += ` ${part.value}`;
        }
      }
      citations.push({ index, lines: block, sourceId: gedcomPointer(field.value), text: gedcomPointer(field.value) ? '' : field.value.trim(), page: page.replace(/\s+/g, ' ').trim() });
      index = stop - 1;
    }
    return citations;
  }

  function lifeEventBlockFor(pending) {
    if (pending.familyId) {
      const record = findGedcomRecord('FAM', pending.familyId);
      const lines = record?.lines || [];
      const start = gedcomLineIndexOf(lines, pending.config.tag);
      return start < 0 ? null : { lines, start };
    }
    if (pending.ordinal === null) return null;
    const lines = findGedcomRecord('INDI', pending.personId)?.lines || [];
    const start = findLifeEventStart(lines, pending.ordinal);
    return start < 0 ? null : { lines, start };
  }

  function sourceOptionLabel(source) {
    const title = cleanEventDisplayText(source.title) || 'Untitled source';
    return `${title.length > 90 ? `${title.slice(0, 87)}…` : title} (${source.id})`;
  }

  function addLifeEventSourceRow(citation = { originalIndex: -1, sourceId: '', page: '', text: '' }) {
    const fields = lifeEventFields();
    const row = document.createElement('div');
    row.className = 'life-event-source-row';
    row.dataset.originalIndex = String(citation.originalIndex);
    const select = document.createElement('select');
    select.className = 'life-event-source-select';
    select.setAttribute('aria-label', 'Source');
    if (citation.text) {
      select.append(new Option(`Text citation: ${citation.text.slice(0, 80)}`, '__text__'));
      select.disabled = true;
    } else {
      select.append(new Option('Choose a source…', ''), new Option('＋ New source…', '__new__'));
      const sources = [...state.sources.values()].sort((a, b) =>
        (cleanEventDisplayText(a.title) || '\uffff').localeCompare(cleanEventDisplayText(b.title) || '\uffff') || a.id.localeCompare(b.id));
      for (const source of sources) select.append(new Option(sourceOptionLabel(source), source.id));
      if (citation.sourceId && !state.sources.has(citation.sourceId)) {
        select.append(new Option(`Missing source record (${citation.sourceId})`, citation.sourceId));
      }
      select.value = citation.sourceId || '';
    }
    const page = document.createElement('input');
    page.type = 'text';
    page.className = 'life-event-source-page';
    page.maxLength = 240;
    page.placeholder = 'Page / citation detail';
    page.setAttribute('aria-label', 'Page or citation detail');
    page.autocomplete = 'off';
    page.value = citation.page || '';
    page.disabled = Boolean(citation.text);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'life-event-source-remove';
    remove.textContent = '×';
    remove.title = 'Remove this source from the event (the source record is kept)';
    remove.setAttribute('aria-label', 'Remove this source from the event');
    const newTitle = document.createElement('input');
    newTitle.type = 'text';
    newTitle.className = 'life-event-source-new';
    newTitle.maxLength = 240;
    newTitle.placeholder = 'New source title, e.g. 1881 England Census';
    newTitle.setAttribute('aria-label', 'New source title');
    newTitle.autocomplete = 'off';
    newTitle.hidden = true;
    select.addEventListener('change', () => {
      newTitle.hidden = select.value !== '__new__';
      if (!newTitle.hidden) newTitle.focus();
    });
    remove.addEventListener('click', () => {
      const next = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      syncLifeEventSourceEmpty();
      (next?.querySelector('select:not(:disabled), input') || fields.sourceAdd).focus();
    });
    row.append(select, page, remove, newTitle);
    const extraLines = citation.lines ? citation.lines.slice(1).map(parseGedcomField).filter((entry) => entry?.level === 3 && entry.tag !== 'PAGE').length : 0;
    if (extraLines) {
      const extra = document.createElement('span');
      extra.className = 'life-event-source-extra';
      extra.textContent = `${extraLines} other citation detail${extraLines === 1 ? '' : 's'} (e.g. data, quality or record ID) will be kept.`;
      row.append(extra);
    }
    fields.sourceList.querySelector('.life-event-media-empty')?.remove();
    fields.sourceList.append(row);
    return row;
  }

  function syncLifeEventSourceEmpty() {
    const list = lifeEventFields().sourceList;
    if (list.querySelector('.life-event-source-row')) return;
    if (!list.querySelector('.life-event-media-empty')) {
      const empty = document.createElement('span');
      empty.className = 'life-event-media-empty';
      empty.textContent = 'No sources cited for this event.';
      list.append(empty);
    }
  }

  function initLifeEventSources() {
    const pending = state.pendingLifeEvent;
    const fields = lifeEventFields();
    fields.sourceList.replaceChildren();
    const block = lifeEventBlockFor(pending);
    pending.citations = block ? readEventCitations(block.lines, block.start) : [];
    pending.citations.forEach((citation, originalIndex) => addLifeEventSourceRow({ ...citation, originalIndex }));
    syncLifeEventSourceEmpty();
  }

  // Reads the source rows. New sources get reserved IDs; their records are only added by commitNewSources().
  function collectLifeEventCitations() {
    const pending = state.pendingLifeEvent;
    const clean = (text) => text.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    const reserved = new Set(state.gedcomRecords.filter((record) => record.tag === 'SOUR').map((record) => record.xref));
    const newSources = new Map();
    const lines = [];
    for (const row of lifeEventFields().sourceList.querySelectorAll('.life-event-source-row')) {
      const original = pending.citations?.[Number(row.dataset.originalIndex)] || null;
      const select = row.querySelector('.life-event-source-select');
      const page = clean(row.querySelector('.life-event-source-page').value);
      if (original?.text) { lines.push(...original.lines); continue; }
      let sourceId = select.value;
      if (sourceId === '__new__') {
        const title = clean(row.querySelector('.life-event-source-new').value);
        if (!title) return { error: 'Enter a title for the new source, or choose an existing source.' };
        const key = title.toLocaleLowerCase();
        const existing = [...state.sources.values()].find((source) => cleanEventDisplayText(source.title).toLocaleLowerCase() === key);
        if (existing) sourceId = existing.id;
        else if (newSources.has(key)) sourceId = newSources.get(key).id;
        else {
          let number = 1;
          while (reserved.has(`S${number}`)) number += 1;
          sourceId = `S${number}`;
          reserved.add(sourceId);
          newSources.set(key, { id: sourceId, title });
        }
      }
      if (!sourceId) {
        if (!page) continue;
        return { error: 'Choose a source for each citation detail, or remove the empty source row.' };
      }
      if (original) {
        const block = [...original.lines];
        if (sourceId !== original.sourceId) block[0] = `2 SOUR @${sourceId}@`;
        if (page !== original.page) {
          const pageIndex = gedcomLineIndexOf(block, 'PAGE', 3);
          if (pageIndex >= 0) {
            let stop = pageIndex + 1;
            while (stop < block.length && (parseGedcomField(block[stop])?.level ?? 4) > 3) stop += 1;
            block.splice(pageIndex, stop - pageIndex, ...(page ? [`3 PAGE ${page}`] : []));
          } else if (page) block.splice(1, 0, `3 PAGE ${page}`);
        }
        lines.push(...block);
      } else {
        lines.push(`2 SOUR @${sourceId}@`, ...(page ? [`3 PAGE ${page}`] : []));
      }
    }
    return {
      lines, newSources: [...newSources.values()],
      changed: lines.join('\n') !== (pending.citations || []).flatMap((citation) => citation.lines).join('\n')
    };
  }

  function commitNewSources(sources) {
    for (const source of sources) {
      addRecordBeforeTrailer({ xref: source.id, tag: 'SOUR', lines: [`0 @${source.id}@ SOUR`, `1 TITL ${source.title}`] });
    }
  }

  // Swaps the event's existing citation blocks for the edited ones, keeping them where they were.
  function replaceEventCitations(lines, start, citationLines) {
    const current = readEventCitations(lines, start);
    const insertAt = current[0]?.index ?? lifeEventBlockEnd(lines, start);
    for (const citation of [...current].reverse()) lines.splice(citation.index, citation.lines.length);
    lines.splice(insertAt, 0, ...citationLines);
  }

  function sourcesChangedText(citations) {
    return citations.newSources.length
      ? ` ${citations.newSources.length} new source record${citations.newSources.length === 1 ? '' : 's'} created.` : '';
  }

  const lifeEventPreviewUrls = [];
  function releaseLifeEventPreviewUrls() {
    lifeEventPreviewUrls.splice(0).forEach((url) => URL.revokeObjectURL(url));
  }

  function availableLifeEventMedia(pending) {
    const person = state.people.get(pending.personId);
    const paths = [...mediaPathsForPerson(pending.personId),
      ...(person?.events || []).flatMap((event) => event.mediaPaths || [])];
    return [...new Set(paths)].filter((path) =>
      !pending.existingMedia.includes(path) && !(pending.linkedMedia || []).includes(path));
  }

  function renderLifeEventMedia() {
    const fields = lifeEventFields();
    const pending = state.pendingLifeEvent;
    if (!pending) return;
    releaseLifeEventPreviewUrls();
    const existing = [...pending.existingMedia, ...(pending.linkedMedia || [])];
    const selector = document.querySelector('#lifeEventExistingMedia');
    const previous = selector.value;
    selector.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Select attached media…';
    selector.append(placeholder);
    for (const path of availableLifeEventMedia(pending)) {
      const option = document.createElement('option');
      option.value = path;
      option.textContent = path;
      selector.append(option);
    }
    selector.value = [...selector.options].some((option) => option.value === previous) ? previous : '';
    selector.disabled = selector.options.length === 1;
    document.querySelector('#lifeEventLinkMedia').disabled = selector.disabled;
    const added = pending.newMedia;
    const makeItem = (name, thumbContent, className = '', href = '') => {
      const item = document.createElement('div');
      item.className = `life-event-media-item${className ? ` ${className}` : ''}`;
      item.title = name;
      const thumb = document.createElement(href ? 'a' : 'span');
      thumb.className = 'life-event-media-thumb';
      if (href) {
        thumb.href = href;
        thumb.target = '_blank';
        thumb.rel = 'noopener';
        thumb.setAttribute('aria-label', `Open ${name}`);
      }
      thumb.append(thumbContent);
      const caption = document.createElement('span');
      caption.className = 'life-event-media-name';
      caption.textContent = name;
      item.append(thumb, caption);
      return item;
    };
    // Classification dropdown, matching the Media page so a file uploaded here
    // is filed the same way as one classified there.
    const makeClassify = (mediaKey, label) => mediaClassifyControl(mediaKey, label);
    const makeRemoveButton = (dataKey, index, icon, label) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'life-event-media-remove';
      button.dataset[dataKey] = String(index);
      button.textContent = icon;
      button.title = label;
      button.setAttribute('aria-label', label);
      return button;
    };
    const previewFor = (file, url) => {
      if (!isImageFile(file)) return 'PDF';
      const image = document.createElement('img');
      image.src = url;
      image.alt = '';
      image.loading = 'lazy';
      return image;
    };

    const items = [];
    let missing = 0;
    existing.forEach((path, index) => {
      const file = state.mediaIndex ? resolveMediaFile(path) : null;
      const name = file?.name || path.split(/[\\/]/).pop() || path;
      let item;
      if (file) {
        item = makeItem(name, previewFor(file, mediaUrl(file)), '', mediaUrl(file));
      } else {
        missing += 1;
        item = makeItem(name, state.mediaIndex ? 'Not found' : 'Not linked', 'is-missing');
      }
      item.append(index < pending.existingMedia.length
        ? makeRemoveButton('deleteEventMedia', index, '🗑', `Remove or delete ${name}`)
        : makeRemoveButton('removeLinkedMedia', index - pending.existingMedia.length, '×', `Don't link ${name}`));
      // Existing files are classified by their media-folder path.
      item.append(makeClassify(path, name));
      items.push(item);
    });
    added.forEach((entry, index) => {
      const url = URL.createObjectURL(entry.file);
      lifeEventPreviewUrls.push(url);
      const item = makeItem(entry.file.name, previewFor(entry.file, url), 'is-new');
      const badge = document.createElement('span');
      badge.className = 'life-event-media-badge';
      badge.textContent = 'New';
      item.append(badge, makeRemoveButton('removeNewMedia', index, '×', `Don't upload ${entry.file.name}`));
      // New files are classified by filename until they are saved to the folder.
      item.append(makeClassify(entry.file.name, entry.file.name));
      items.push(item);
    });
    if (!items.length) {
      const empty = document.createElement('span');
      empty.className = 'life-event-media-empty';
      empty.textContent = 'No media linked to this event.';
      items.push(empty);
    }
    fields.mediaList.replaceChildren(...items);
    fields.mediaHeading.textContent = `Media (${existing.length + added.length})`;

    const mode = mediaSaveMode();
    fields.mediaAdd.disabled = mode === 'none' || mode === 'unsupported';
    fields.mediaAdd.title = mode === 'folder'
      ? 'Choose photos or PDFs to save to the selected media folder'
      : mode === 'helper'
        ? `Choose photos or PDFs; saved by the local helper to ${state.mediaHelper.folder}`
        : 'Select a media folder before uploading files';
    const hints = [];
    if (pending.mediaNotice) hints.push(pending.mediaNotice);
    if (mode === 'none') hints.push('Select a media folder with the Media button before uploading files.');
    if (mode === 'unsupported') hints.push('This browser cannot save files. Use Chrome or Edge, or run the local helper, to upload media.');
    if (missing && !state.mediaIndex) hints.push('Link the media folder to preview attached files.');
    if (added.length) hints.push('New files are saved to the media folder and linked to this event when you click Save.');
    fields.mediaHint.textContent = hints.join(' ');
    fields.mediaHint.hidden = !hints.length;
  }

  function addLifeEventMediaFiles(files) {
    const pending = state.pendingLifeEvent;
    if (!pending) return;
    const fields = lifeEventFields();
    const rejected = files.filter((file) => !isSupportedMediaFile(file));
    for (const file of files) {
      if (!isSupportedMediaFile(file)) continue;
      if (pending.newMedia.some((entry) => entry.file.name === file.name && entry.file.size === file.size)) continue;
      pending.newMedia.push({ file, savedName: null });
    }
    fields.error.hidden = !rejected.length;
    if (rejected.length) fields.error.textContent = `${rejected.map((file) => file.name).join(', ')} ${rejected.length === 1 ? 'is' : 'are'} not a photo or PDF.`;
    renderLifeEventMedia();
  }

  // Mirrors saveLifeEvent's input checks so files are not uploaded for an event that cannot be saved.
  function lifeEventInputError() {
    const pending = state.pendingLifeEvent;
    const fields = lifeEventFields();
    const clean = (text) => text.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    const config = pending.ordinal === null
      ? lifeEventTypes.find((entry) => entry.key === fields.type.value) || lifeEventTypes[0]
      : pending.config;
    if (config.family) {
      if (pending.familyId) return '';
      const spouseId = fields.spouse.value;
      if (!spouseId && !clean(fields.newGiven.value).replaceAll('/', ' ').trim()) return 'Choose a spouse from the list, or enter the new spouse\'s given name.';
      const familyKey = config.tag === 'DIV' ? 'divorce' : 'marriage';
      const existingFamily = spouseId && [...state.families.values()].find((family) =>
        (family.husbandId === pending.personId && family.wifeId === spouseId) ||
        (family.wifeId === pending.personId && family.husbandId === spouseId));
      if (existingFamily?.[familyKey]) return `A ${config.label.toLocaleLowerCase()} with this person is already recorded. Click it in the Life events list to edit it.`;
      return '';
    }
    if (config.custom && !clean(fields.custom.value)) return 'Enter a name for this event, such as Census or Probate.';
    if (pending.ordinal === null && !clean(fields.date.value) && !clean(fields.place.value) && !clean(fields.desc.value)) {
      return 'Enter a date, place or description for this event.';
    }
    return '';
  }

  // Returns the saved names of all new files, or null when any could not be saved.
  async function uploadLifeEventMedia() {
    const pending = state.pendingLifeEvent;
    const fields = lifeEventFields();
    const waiting = pending.newMedia.filter((entry) => !entry.savedName);
    if (waiting.length) {
      const mode = mediaSaveMode();
      if (mode !== 'folder' && mode !== 'helper') {
        fields.error.textContent = 'Select a media folder before saving new media, or remove the new files.';
        fields.error.hidden = false;
        return null;
      }
      const directoryHandle = state.mediaDirectoryHandle;
      const submitText = fields.submit.textContent;
      fields.submit.disabled = true;
      fields.submit.textContent = 'Saving media…';
      const failed = [];
      for (const entry of waiting) {
        try {
          entry.savedName = await storeMediaFile(entry.file, mode, directoryHandle, pending.personId);
        } catch {
          failed.push(entry.file.name);
        }
      }
      fields.submit.disabled = false;
      fields.submit.textContent = submitText;
      if (state.pendingLifeEvent !== pending) return null;
      if (failed.length) {
        fields.error.textContent = `${failed.join(', ')} could not be saved to the media folder. Remove ${failed.length === 1 ? 'it' : 'them'} or try again.`;
        fields.error.hidden = false;
        return null;
      }
    }
    return [...new Set([...(pending.linkedMedia || []), ...pending.newMedia.map((entry) => entry.savedName)])];
  }

  let pendingEventMediaDelete = null;
  let pendingMediaLibraryDelete = null;
  let pendingPersonDelete = null;

  function openEventMediaRemoveDialog(path) {
    if (!path || !state.pendingLifeEvent) return;
    const file = state.mediaIndex ? resolveMediaFile(path) : null;
    const name = file?.name || path.split(/[\\/]/).pop() || path;
    pendingEventMediaDelete = { path, name, eventState: state.pendingLifeEvent };
    document.querySelector('#eventMediaRemoveName').textContent = name;
    const deleteButton = document.querySelector('#eventMediaDeleteFile');
    const detail = document.querySelector('#eventMediaDeleteFileDetail');
    const canDelete = canDeleteMediaFile(file);
    deleteButton.disabled = !canDelete;
    detail.textContent = canDelete
      ? 'Deletes the image or PDF from the media folder and removes every link to it in this tree.'
      : !file
        ? 'Unavailable: the file was not found in the linked media folder.'
        : 'Unavailable: select the media folder with write access (Chrome or Edge), or use the local helper, to delete files.';
    document.querySelector('#eventMediaRemoveDialog').showModal();
  }

  function openMediaLibraryDeleteDialog(entry) {
    if (!entry?.file || !canDeleteMediaFile(entry.file)) return;
    const linkedPeople = [...entry.people.values()].map(({ person }) => person.name);
    pendingMediaLibraryDelete = {
      path: entry.path,
      key: entry.key,
      name: entry.file.name,
      personId: entry.people.keys().next().value || state.selectedId || state.people.keys().next().value
    };
    document.querySelector('#mediaLibraryDeleteName').textContent = entry.file.name;
    document.querySelector('#mediaLibraryDeleteText').textContent =
      `This file will be permanently deleted from the media folder and cannot be recovered from Kinship Atlas.${linkedPeople.length ? ` It is linked to ${linkedPeople.join(', ')}; all links to it in this GEDCOM will be removed.` : ' No person links are recorded for this file.'}`;
    document.querySelector('#mediaLibraryDeleteDialog').showModal();
  }

  function setLifeEventMediaNotice(message) {
    if (!state.pendingLifeEvent) return;
    state.pendingLifeEvent.mediaNotice = message;
    renderLifeEventMedia();
  }

  async function submitLifeEvent() {
    const pending = state.pendingLifeEvent;
    const fields = lifeEventFields();
    if (!pending || pending.saving) return;
    const citations = collectLifeEventCitations();
    if (citations.error) {
      fields.error.textContent = citations.error;
      fields.error.hidden = false;
      return;
    }
    if (pending.newMedia.length) {
      const inputError = lifeEventInputError();
      if (inputError) {
        fields.error.textContent = inputError;
        fields.error.hidden = false;
        return;
      }
    }
    pending.saving = true;
    try {
      const mediaNames = await uploadLifeEventMedia();
      if (mediaNames && state.pendingLifeEvent === pending) await saveLifeEvent(false, mediaNames);
    } finally {
      pending.saving = false;
    }
  }

  function syncNewSpouseFields() {
    const fields = lifeEventFields();
    const isNew = !fields.spouseField.hidden && !fields.spouse.disabled && fields.spouse.value === '';
    fields.newGivenField.hidden = !isNew;
    fields.newSurnameField.hidden = !isNew;
  }

  function applyLifeEventConfig(config) {
    const fields = lifeEventFields();
    fields.descLabel.textContent = config.descLabel;
    fields.descField.hidden = Boolean(config.family);
    fields.customField.hidden = !config.custom;
    fields.spouseField.hidden = !config.family;
    fields.marriageTypeField.hidden = config.tag !== 'MARR';
    syncNewSpouseFields();
  }

  // Spouse list for a new family event. People the person is already married to
  // (an existing spouse family) are listed first so their marriage can be dated
  // on the family that already links them, instead of creating a second family.
  function populateSpouseOptions(person) {
    const fields = lifeEventFields();
    fields.spouse.replaceChildren();
    const create = document.createElement('option');
    create.value = '';
    create.textContent = '＋ New person…';
    fields.spouse.append(create);
    const existingSpouses = existingSpousesOf(person.id);
    const existingIds = new Set(existingSpouses.map((entry) => entry.id));
    if (existingSpouses.length) {
      const group = document.createElement('optgroup');
      group.label = 'Existing spouse';
      for (const spouse of existingSpouses) {
        const option = document.createElement('option');
        option.value = spouse.id;
        const birth = yearFrom(spouse.person.events.find((entry) => entry.type === 'BIRT')?.date);
        const married = yearFrom(spouse.marriage?.date);
        option.textContent = `${spouse.person.name}${birth ? ` (b. ${birth})` : ''}${married ? ` · married ${married}` : ''}`;
        group.append(option);
      }
      fields.spouse.append(group);
    }
    const others = [...state.people.values()]
      .filter((entry) => entry.id !== person.id && !existingIds.has(entry.id))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (others.length) {
      const group = document.createElement('optgroup');
      group.label = existingSpouses.length ? 'Another person' : 'People in this tree';
      for (const other of others) {
        const option = document.createElement('option');
        option.value = other.id;
        const birth = yearFrom(other.events.find((entry) => entry.type === 'BIRT')?.date);
        option.textContent = `${other.name}${birth ? ` (b. ${birth})` : ''}`;
        group.append(option);
      }
      fields.spouse.append(group);
    }
    fields.spouse.disabled = false;
    fields.spouse.value = '';
  }

  // Spouses already linked to a person through a family record, with that
  // family so its existing marriage date can be shown next to the name.
  function existingSpousesOf(personId) {
    const result = [];
    const seen = new Set();
    for (const family of state.families.values()) {
      const spouseId = family.husbandId === personId ? family.wifeId : family.wifeId === personId ? family.husbandId : '';
      if (!spouseId || spouseId === personId || seen.has(spouseId)) continue;
      const spouse = state.people.get(spouseId);
      if (!spouse) continue;
      seen.add(spouseId);
      result.push({ id: spouseId, person: spouse, familyId: family.id, marriage: family.marriage });
    }
    return result.sort((a, b) => a.person.name.localeCompare(b.person.name));
  }

  function openLifeEventEditor(person, event) {
    const fields = lifeEventFields();
    const editing = Boolean(event);
    state.pendingLifeEvent = {
      personId: person.id, ordinal: editing ? event.ordinal : null, familyId: event?.familyId || null, original: null,
      existingMedia: editing ? [...(event.mediaPaths || [])] : [], newMedia: [], linkedMedia: []
    };
    fields.error.hidden = true;
    fields.remove.hidden = !editing;
    fields.remove.textContent = 'Delete event';
    fields.title.textContent = editing ? 'Edit life event' : 'Add life event';
    fields.type.replaceChildren();
    fields.marriageType.value = '';
    fields.newGiven.value = '';
    fields.newSurname.value = '';
    if (editing) {
      const config = lifeEventConfigFor(event);
      state.pendingLifeEvent.config = config;
      const option = document.createElement('option');
      option.value = config.key;
      option.textContent = config.label;
      fields.type.append(option);
      fields.type.disabled = true;
      const original = {
        date: event.date, place: event.place,
        desc: config.mode === 'value' ? event.value : event.notes.join(' '),
        custom: config.custom ? event.detail : '',
        marriageType: config.tag === 'MARR' ? event.detail : ''
      };
      state.pendingLifeEvent.original = original;
      fields.date.value = original.date;
      fields.place.value = original.place;
      fields.desc.value = original.desc;
      fields.custom.value = original.custom;
      fields.marriageType.value = original.marriageType;
      if (config.family) {
        fields.spouse.replaceChildren();
        const spouseOption = document.createElement('option');
        spouseOption.value = event.spouseId || '';
        spouseOption.textContent = event.spouseId ? personName(event.spouseId) : 'Spouse not identified';
        fields.spouse.append(spouseOption);
        fields.spouse.disabled = true;
      }
      applyLifeEventConfig(config);
    } else {
      for (const config of [...lifeEventTypes].sort((a, b) => a.label.localeCompare(b.label))) {
        const option = document.createElement('option');
        option.value = config.key;
        option.textContent = config.label;
        fields.type.append(option);
      }
      fields.type.disabled = false;
      fields.date.value = '';
      fields.place.value = '';
      fields.desc.value = '';
      fields.custom.value = '';
      populateSpouseOptions(person);
      const firstOption = [...lifeEventTypes].sort((a, b) => a.label.localeCompare(b.label))[0];
      state.pendingLifeEvent.config = firstOption;
      applyLifeEventConfig(firstOption);
    }
    fields.picker.value = datePickerValue(fields.date.value);
    fields.mediaInput.value = '';
    initLifeEventSources();
    renderLifeEventMedia();
    fields.dialog.showModal();
  }

  async function saveMarriage(deleteEvent, config, mediaNames = [], citations = { lines: [], newSources: [], changed: false }) {
    const pending = state.pendingLifeEvent;
    const fields = lifeEventFields();
    const tag = config.tag;
    const noun = config.label.toLocaleLowerCase();
    const familyKey = tag === 'DIV' ? 'divorce' : 'marriage';
    const showError = (message) => { fields.error.textContent = message; fields.error.hidden = false; return false; };
    const clean = (text) => text.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    const date = clean(fields.date.value);
    const place = clean(fields.place.value);
    const marriageType = tag === 'MARR' ? clean(fields.marriageType.value) : '';
    const findRecord = (recordTag, xref) => state.gedcomRecords.find((record) => record.tag === recordTag && record.xref === xref);
    const marriageLines = () => {
      const lines = [date || place || marriageType ? `1 ${tag}` : `1 ${tag} Y`];
      if (date) lines.push(`2 DATE ${date}`);
      if (place) lines.push(`2 PLAC ${place}`);
      if (marriageType) lines.push(`2 TYPE ${marriageType}`);
      return [...lines, ...citations.lines, ...eventMediaLines(mediaNames)];
    };

    if (pending.familyId) {
      const familyRecord = findRecord('FAM', pending.familyId);
      const lines = familyRecord ? [...familyRecord.lines] : [];
      const start = gedcomLineIndexOf(lines, tag);
      if (start < 0) return showError(`This ${noun} could not be found in the GEDCOM.`);
      if (deleteEvent) {
        lines.splice(start, lifeEventBlockEnd(lines, start) - start);
      } else {
        const original = pending.original;
        if (date !== original.date) setLifeEventSubfield(lines, start, 'DATE', date);
        if (place !== original.place) setLifeEventSubfield(lines, start, 'PLAC', place);
        if (citations.changed) replaceEventCitations(lines, start, citations.lines);
        if (marriageType !== original.marriageType) setLifeEventSubfield(lines, start, 'TYPE', marriageType);
        lines.splice(lifeEventBlockEnd(lines, start), 0, ...eventMediaLines(mediaNames));
      }
      familyRecord.lines = lines;
    } else {
      const selected = state.people.get(pending.personId);
      const selectedRecord = findRecord('INDI', pending.personId);
      if (!selected || !selectedRecord) return showError('This person record could not be found in the current GEDCOM.');
      let spouseId = fields.spouse.value;
      const newGiven = clean(fields.newGiven.value).replaceAll('/', ' ').trim();
      const newSurname = clean(fields.newSurname.value).replaceAll('/', ' ').trim();
      if (!spouseId && !newGiven) return showError('Choose a spouse from the list, or enter the new spouse\'s given name.');
      const spouseSex = spouseId ? state.people.get(spouseId)?.sex : '';
      const selectedRole = selected.sex === 'F' ? 'WIFE' : selected.sex === 'M' ? 'HUSB' : spouseSex === 'M' ? 'WIFE' : 'HUSB';

      if (spouseId) {
        const existingFamily = [...state.families.values()].find((family) =>
          (family.husbandId === selected.id && family.wifeId === spouseId) ||
          (family.wifeId === selected.id && family.husbandId === spouseId));
        if (existingFamily) {
          if (existingFamily[familyKey]) return showError(`A ${noun} with this person is already recorded. Click it in the Life events list to edit it.`);
          const familyRecord = findRecord('FAM', existingFamily.id);
          if (!familyRecord) return showError('The existing family record could not be found.');
          familyRecord.lines = [...familyRecord.lines, ...marriageLines()];
          // Keep both spouses pointing at the family they now share a marriage in.
          for (const spouseXref of [selected.id, spouseId]) {
            const spouseRecord = findRecord('INDI', spouseXref);
            if (!spouseRecord) continue;
            const linked = spouseRecord.lines.some((line) => {
              const entry = parseGedcomField(line);
              return entry?.level === 1 && entry.tag === 'FAMS' && splitXref(entry.value) === existingFamily.id;
            });
            if (!linked) spouseRecord.lines = [...spouseRecord.lines, `1 FAMS @${existingFamily.id}@`];
          }
          commitNewSources(citations.newSources);
          refreshAfterGedcomMutation(pending.personId);
          fields.dialog.close();
          showToast(`${config.label} recorded on the family that already links ${selected.name} and ${personName(spouseId)}.${mediaLinkedText(mediaNames)}${sourcesChangedText(citations)}`);
          return true;
        }
      } else {
        spouseId = nextGedcomXref('I', 'INDI');
        addRecordBeforeTrailer({
          xref: spouseId, tag: 'INDI',
          lines: [`0 @${spouseId}@ INDI`, `1 NAME ${newGiven}${newSurname ? ` /${newSurname}/` : ''}`, `2 GIVN ${newGiven}`, ...(newSurname ? [`2 SURN ${newSurname}`] : [])]
        });
        // New people get their media subfolder immediately as well.
        await ensurePersonMediaFolders();
      }
      const spouseRecord = findRecord('INDI', spouseId);
      if (!spouseRecord) return showError('The spouse record could not be found.');
      const familyId = nextGedcomXref('F', 'FAM');
      addRecordBeforeTrailer({
        xref: familyId, tag: 'FAM',
        lines: [`0 @${familyId}@ FAM`, `1 HUSB @${selectedRole === 'HUSB' ? pending.personId : spouseId}@`, `1 WIFE @${selectedRole === 'WIFE' ? pending.personId : spouseId}@`, ...marriageLines()]
      });
      selectedRecord.lines = [...selectedRecord.lines, `1 FAMS @${familyId}@`];
      spouseRecord.lines = [...spouseRecord.lines, `1 FAMS @${familyId}@`];
    }
    commitNewSources(citations.newSources);
    refreshAfterGedcomMutation(pending.personId);
    fields.dialog.close();
    showToast(`${deleteEvent ? `${config.label} removed from the family record.` : pending.familyId ? `${config.label} updated.` : `${config.label} added.`}${mediaLinkedText(mediaNames)}${sourcesChangedText(citations)}`);
    return true;
  }

  function lifeEventBlockEnd(lines, start) {
    let end = start + 1;
    while (end < lines.length) {
      const field = parseGedcomField(lines[end]);
      if (field && field.level <= 1) break;
      end += 1;
    }
    return end;
  }

  function findLifeEventStart(lines, ordinal) {
    let count = 0;
    for (let index = 1; index < lines.length; index += 1) {
      const field = parseGedcomField(lines[index]);
      if (field?.level !== 1 || !eventTags.has(field.tag)) continue;
      if (count === ordinal) return index;
      count += 1;
    }
    return -1;
  }

  function setLifeEventSubfield(lines, start, fieldTag, value) {
    const end = lifeEventBlockEnd(lines, start);
    let found = -1;
    for (let index = start + 1; index < end; index += 1) {
      const field = parseGedcomField(lines[index]);
      if (field?.level === 2 && field.tag === fieldTag) { found = index; break; }
    }
    if (found >= 0) {
      if (value) lines[found] = `2 ${fieldTag} ${value}`;
      else lines.splice(found, 1);
    } else if (value) {
      lines.splice(start + 1, 0, `2 ${fieldTag} ${value}`);
    }
  }

  function setLifeEventNote(lines, start, value) {
    let index = start + 1;
    let insertAt = -1;
    while (index < lifeEventBlockEnd(lines, start)) {
      const field = parseGedcomField(lines[index]);
      if (field?.level === 2 && field.tag === 'NOTE' && !field.value.startsWith('@')) {
        if (insertAt < 0) insertAt = index;
        let removeTo = index + 1;
        while (removeTo < lines.length && (parseGedcomField(lines[removeTo])?.level || 0) >= 3) removeTo += 1;
        lines.splice(index, removeTo - index);
      } else {
        index += 1;
      }
    }
    if (value) lines.splice(insertAt < 0 ? lifeEventBlockEnd(lines, start) : insertAt, 0, `2 NOTE ${value}`);
  }

  async function saveLifeEvent(deleteEvent = false, mediaNames = []) {
    const pending = state.pendingLifeEvent;
    const fields = lifeEventFields();
    const personRecord = state.gedcomRecords.find((record) => record.tag === 'INDI' && record.xref === pending?.personId);
    const showError = (message) => { fields.error.textContent = message; fields.error.hidden = false; return false; };
    if (!personRecord) return showError('This person record could not be found in the current GEDCOM.');
    const clean = (text) => text.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    const config = pending.ordinal === null
      ? lifeEventTypes.find((entry) => entry.key === fields.type.value) || lifeEventTypes[0]
      : pending.config;
    if (deleteEvent) mediaNames = [];
    const citations = deleteEvent ? { lines: [], newSources: [], changed: false } : collectLifeEventCitations();
    if (citations.error) return showError(citations.error);
    if (config.family) return await saveMarriage(deleteEvent, config, mediaNames, citations);
    const date = clean(fields.date.value);
    const place = clean(fields.place.value);
    const description = clean(fields.desc.value);
    const customType = clean(fields.custom.value);
    const lines = [...personRecord.lines];

    if (deleteEvent) {
      const start = findLifeEventStart(lines, pending.ordinal);
      if (start < 0) return showError('This event could not be found in the GEDCOM.');
      lines.splice(start, lifeEventBlockEnd(lines, start) - start);
    } else if (pending.ordinal === null) {
      if (config.custom && !customType) return showError('Enter a name for this event, such as Census or Probate.');
      if (!date && !place && !description) return showError('Enter a date, place or description for this event.');
      const eventLines = [`1 ${config.tag}${config.mode === 'value' && description ? ` ${description}` : ''}`];
      // Only typed EVEN records (Military, Religious, Other) carry a TYPE; IMMI/EMIG keep their plain standard tags.
      const typeText = config.custom ? customType : config.tag === 'EVEN' ? config.type : '';
      if (typeText) eventLines.push(`2 TYPE ${typeText}`);
      if (date) eventLines.push(`2 DATE ${date}`);
      if (place) eventLines.push(`2 PLAC ${place}`);
      if (config.mode === 'note' && description) eventLines.push(`2 NOTE ${description}`);
      lines.push(...eventLines, ...citations.lines, ...eventMediaLines(mediaNames));
    } else {
      if (config.custom && !customType) return showError('Enter a name for this event, such as Census or Probate.');
      const start = findLifeEventStart(lines, pending.ordinal);
      if (start < 0) return showError('This event could not be found in the GEDCOM.');
      const original = pending.original;
      // Only changed fields are written so sources, notes and other sub-records are preserved.
      if (citations.changed) replaceEventCitations(lines, start, citations.lines);
      if (config.mode === 'value' && description !== original.desc) {
        lines[start] = `1 ${parseGedcomField(lines[start]).tag}${description ? ` ${description}` : ''}`;
      }
      if (config.custom && customType !== original.custom) setLifeEventSubfield(lines, start, 'TYPE', customType);
      if (date !== original.date) setLifeEventSubfield(lines, start, 'DATE', date);
      if (place !== original.place) setLifeEventSubfield(lines, start, 'PLAC', place);
      if (config.mode === 'note' && description !== original.desc) setLifeEventNote(lines, start, description);
      lines.splice(lifeEventBlockEnd(lines, start), 0, ...eventMediaLines(mediaNames));
    }
    personRecord.lines = lines;
    commitNewSources(citations.newSources);
    refreshAfterGedcomMutation(pending.personId);
    fields.dialog.close();
    showToast(`${deleteEvent ? 'Life event deleted.' : pending.ordinal === null ? 'Life event added.' : 'Life event updated.'}${mediaLinkedText(mediaNames)}${sourcesChangedText(citations)}`);
    return true;
  }

  function savePersonSummary() {
    const personId = state.pendingPersonSummaryId;
    const personRecord = state.gedcomRecords.find((record) => record.tag === 'INDI' && record.xref === personId);
    if (!personRecord) {
      elements.personSummaryError.textContent = 'This person record could not be found in the current GEDCOM.';
      elements.personSummaryError.hidden = false;
      return false;
    }
    const givenName = elements.personSummaryGivenName.value.replace(/[\/\r\n]+/g, ' ').trim();
    const surname = elements.personSummarySurname.value.replace(/[\/\r\n]+/g, ' ').trim();
    const birthDate = elements.personSummaryBirthDate.value.replace(/[\r\n]+/g, ' ').trim();
    const birthPlace = elements.personSummaryBirthPlace.value.replace(/[\r\n]+/g, ' ').trim();
    const deathDate = elements.personSummaryDeathDate.value.replace(/[\r\n]+/g, ' ').trim();
    const deathPlace = elements.personSummaryDeathPlace.value.replace(/[\r\n]+/g, ' ').trim();
    const sex = elements.personSummarySex.value;
    const lines = [...personRecord.lines];
    updatePrimaryName(lines, givenName, surname);
    const sexIndexes = [];
    for (let index = 1; index < lines.length; index += 1) {
      const field = parseGedcomField(lines[index]);
      if (field?.level === 1 && field.tag === 'SEX') sexIndexes.push(index);
    }
    if (sexIndexes.length) {
      if (sex) lines[sexIndexes[0]] = `1 SEX ${sex}`;
      for (const index of sexIndexes.slice(sex ? 1 : 0).reverse()) lines.splice(index, 1);
    } else if (sex) {
      lines.push(`1 SEX ${sex}`);
    }
    updateEventField(lines, 'BIRT', 'DATE', birthDate);
    updateEventField(lines, 'BIRT', 'PLAC', birthPlace);
    updateEventField(lines, 'DEAT', 'DATE', deathDate);
    updateEventField(lines, 'DEAT', 'PLAC', deathPlace);
    personRecord.lines = lines;
    refreshAfterGedcomMutation(personId);
    state.pendingPersonSummaryId = null;
    elements.personSummaryDialog.close();
    return true;
  }

  function reparseGedcomRecords() {
    const parsed = parseGedcom(serializeGedcomRecords(state.gedcomRecords));
    state.people = parsed.people;
    state.families = parsed.families;
    state.sources = parsed.sources;
    state.gedcomRecords = parsed.gedcomRecords;
    refreshDirectoryFilters(false);
    for (const [id, paths] of state.additionalMedia) {
      const person = state.people.get(id);
      if (person) for (const path of paths) if (!person.mediaPaths.includes(path)) person.mediaPaths.push(path);
    }
    for (const id of state.primaryMedia.keys()) {
      if (!mediaPathsForPerson(id).includes(state.primaryMedia.get(id))) state.primaryMedia.delete(id);
    }
    state.mediaLibraryCache = null;
    state.mediaLibraryCacheKey = '';
    elements.peopleCount.textContent = state.people.size.toLocaleString();
  }

  function refreshAfterGedcomMutation(personId) {
    reparseGedcomRecords();
    state.history = [];
    state.historyIndex = -1;
    markGedcomDirty();
    setFocus(state.people.has(personId) ? personId : state.people.keys().next().value, true);
  }

  // ---------------------------------------------------------------------------
  // 12. Directory, duplicate finder and birth-country suggestions
  // ---------------------------------------------------------------------------

  function birthPlaceOf(person) {
    return person.events.find((event) => event.type === 'BIRT')?.place || '';
  }

  function peopleWithoutBirthCountry() {
    return [...state.people.values()]
      .filter((person) => !countryFlagForPlace(birthPlaceOf(person)))
      .sort((a, b) => (a.surname || '').localeCompare(b.surname || '', undefined, { sensitivity: 'base' })
        || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }

  // ---------- Duplicate Finder ----------

  function duplicateScore(a, b) {
    let score = 0;
    if ((a.surname || '').trim() && (b.surname || '').trim()
      && a.surname.toLocaleLowerCase() === b.surname.toLocaleLowerCase()) score += 25;
    if ((a.givenName || '').trim() && (b.givenName || '').trim()
      && a.givenName.toLocaleLowerCase() === b.givenName.toLocaleLowerCase()) score += 15;
    if (a.name && b.name && a.name.toLocaleLowerCase() === b.name.toLocaleLowerCase()) {
      score = Math.max(score, 40);
    }
    const aBirth = a.events.find((e) => e.type === 'BIRT');
    const bBirth = b.events.find((e) => e.type === 'BIRT');
    if (aBirth && bBirth) {
      const aDate = (aBirth.date || '').trim();
      const bDate = (bBirth.date || '').trim();
      if (aDate && bDate && aDate === bDate) score += 20;
      else if (aDate && bDate && aDate.slice(-4) === bDate.slice(-4)) score += 10;
      const aPlace = (aBirth.place || '').trim();
      const bPlace = (bBirth.place || '').trim();
      if (aPlace && bPlace && aPlace.toLocaleLowerCase() === bPlace.toLocaleLowerCase()) score += 5;
    }
    const aDeath = a.events.find((e) => e.type === 'DEAT');
    const bDeath = b.events.find((e) => e.type === 'DEAT');
    if (aDeath && bDeath) {
      const aDate = (aDeath.date || '').trim();
      const bDate = (bDeath.date || '').trim();
      if (aDate && bDate && aDate === bDate) score += 20;
      else if (aDate && bDate && aDate.slice(-4) === bDate.slice(-4)) score += 10;
      const aPlace = (aDeath.place || '').trim();
      const bPlace = (bDeath.place || '').trim();
      if (aPlace && bPlace && aPlace.toLocaleLowerCase() === bPlace.toLocaleLowerCase()) score += 5;
    }
    if (a.sex && b.sex && a.sex === b.sex) score += 5;
    return score;
  }

  function findDuplicates(threshold) {
    const people = [...state.people.values()];
    const pairs = [];
    for (let i = 0; i < people.length; i += 1) {
      for (let j = i + 1; j < people.length; j += 1) {
        const score = duplicateScore(people[i], people[j]);
        if (score >= threshold) {
          pairs.push({ personA: people[i], personB: people[j], score });
        }
      }
    }
    pairs.sort((a, b) => b.score - a.score);
    return pairs;
  }

  // Distinct relatives connected to a person (parents, partners and children combined).
  // `graph` is a shared kinshipGraph() so rendering many pairs stays cheap. The maps
  // omit people without links, so every lookup needs an empty-set fallback.
  function connectedPeopleCount(graph, personId) {
    const relatives = [
      ...(graph.parents.get(personId) || []),
      ...(graph.partners.get(personId) || []),
      ...(graph.children.get(personId) || [])
    ];
    return new Set(relatives.filter(Boolean)).size;
  }

  // Which of the two records a pair card currently marks for deletion ('' when none).
  function duplicateDeleteChoice(checkboxA, checkboxB) {
    if (checkboxA?.checked) return checkboxA.dataset.duplicateDelete;
    if (checkboxB?.checked) return checkboxB.dataset.duplicateDelete;
    return '';
  }

  function renderDuplicateFinder() {
    const list = document.querySelector('#duplicateFinderList');
    const threshold = Number(document.querySelector('#duplicateThreshold').value);
    const pairs = findDuplicates(threshold);
    const summary = document.querySelector('#duplicateFinderSummary');

    list.replaceChildren();

    if (pairs.length === 0) {
      summary.textContent = `No duplicate candidates found with a score of ${threshold} or higher.`;
      const empty = document.createElement('div');
      empty.className = 'duplicate-finder-empty';
      empty.textContent = 'Try lowering the minimum score threshold.';
      list.append(empty);
      updateDuplicateSelected();
      return;
    }

    summary.textContent = `${pairs.length} candidate pair${pairs.length === 1 ? '' : 's'} found.`;
    const graph = kinshipGraph();

    for (const pair of pairs) {
      const card = document.createElement('div');
      card.className = 'duplicate-pair';

      const heading = document.createElement('div');
      heading.className = 'duplicate-pair-heading';
      const scoreBadge = document.createElement('div');
      scoreBadge.className = `duplicate-pair-score is-${pair.score >= 75 ? 'high' : pair.score >= 50 ? 'medium' : 'low'}`;
      scoreBadge.textContent = `Match score ${pair.score}`;
      const prompt = document.createElement('div');
      prompt.className = 'duplicate-pair-prompt';
      prompt.textContent = 'These records may be the same person. Choose the one to delete:';
      heading.append(scoreBadge, prompt);
      card.append(heading);

      const checkboxById = {};
      for (const person of [pair.personA, pair.personB]) {
        const personDiv = document.createElement('div');
        personDiv.className = 'duplicate-pair-person';

        const deleteLabel = document.createElement('label');
        deleteLabel.className = 'duplicate-pair-delete-choice';
        const checkbox = document.createElement('input');
        checkbox.type = 'radio';
        checkbox.name = `duplicate-pair-${pair.personA.id}-${pair.personB.id}`;
        checkbox.dataset.duplicateDelete = person.id;
        checkbox.title = `Mark ${person.name} for deletion`;
        deleteLabel.append(checkbox, document.createTextNode('Delete this record'));
        checkboxById[person.id] = checkbox;

        // Optional merge: if this record is the one being deleted, move its
        // relationships, life events and media into the surviving record first.
        const other = person.id === pair.personA.id ? pair.personB : pair.personA;
        const mergeLabel = document.createElement('label');
        mergeLabel.className = 'duplicate-pair-merge-choice';
        const mergeBox = document.createElement('input');
        mergeBox.type = 'checkbox';
        mergeBox.dataset.duplicateMergeSource = person.id;
        mergeBox.dataset.duplicateMergeKeeper = other.id;
        // Disabled until the user picks this record for deletion; the change
        // handler above arms the matching box (and only that one).
        mergeBox.disabled = true;
        mergeBox.title = `Before deleting ${person.name}, move their relationships, life events and media into ${other.name}`;
        mergeLabel.append(mergeBox, document.createTextNode(`Merge this record's data into ${other.name} first`));

        const nameBtn = makeButton(person.name, 'duplicate-pair-name');
        nameBtn.dataset.personId = person.id;
        const facts = document.createElement('div');
        facts.className = 'duplicate-pair-detail';
        const parts = [];
        if (person.sex) parts.push(person.sex === 'M' ? 'Male' : 'Female');
        const yrs = lifespan(person);
        if (yrs) parts.push(yrs);
        const birth = person.events.find((e) => e.type === 'BIRT');
        const death = person.events.find((e) => e.type === 'DEAT');
        if (birth?.place) parts.push(`Born: ${birth.place}`);
        if (death?.place) parts.push(`Died: ${death.place}`);
        if (parts.length) facts.textContent = parts.join(' · ');
        const counts = document.createElement('div');
        counts.className = 'duplicate-pair-counts';
        counts.textContent = `${connectedPeopleCount(graph, person.id)} connected people · ${person.events.length} life event${person.events.length === 1 ? '' : 's'}`;

        personDiv.append(nameBtn, facts, counts, deleteLabel, mergeLabel);
        card.append(personDiv);
      }

      const checkboxA = checkboxById[pair.personA.id];
      const checkboxB = checkboxById[pair.personB.id];

      // Clicking anywhere on the card selects the first record for deletion;
      // clicking it again clears the choice. Radios and the merge checkboxes
      // still let the user pick the other record or enable the merge option.
      card.addEventListener('click', (event) => {
        if (event.target.closest('label')) return;
        const current = duplicateDeleteChoice(checkboxA, checkboxB);
        checkboxA.checked = !current;
        checkboxB.checked = false;
        card.classList.toggle('is-selected', checkboxA.checked);
        updateDuplicateSelected();
      });

      card.addEventListener('change', () => {
        // Only the chosen record's merge box can be armed.
        const chosen = duplicateDeleteChoice(checkboxA, checkboxB);
        for (const box of card.querySelectorAll('input[data-duplicate-merge-source]')) {
          if (box.dataset.duplicateMergeSource !== chosen) box.checked = false;
          box.disabled = box.dataset.duplicateMergeSource !== chosen;
        }
        card.classList.toggle('is-selected', Boolean(chosen));
        updateDuplicateSelected();
      });

      list.append(card);
    }

    updateDuplicateSelected();
  }

  function updateDuplicateSelected() {
    const selected = document.querySelectorAll('#duplicateFinderList input[data-duplicate-delete]:checked');
    const count = selected.length;
    const merged = document.querySelectorAll('#duplicateFinderList input[data-duplicate-merge-source]:checked').length;
    const label = document.querySelector('#duplicateFinderSelected');
    const deleteButton = document.querySelector('#deleteDuplicatesButton');
    label.textContent = count
      ? `${count} record${count > 1 ? 's' : ''} selected for deletion${merged ? ` · ${merged} will merge first` : ''}`
      : '';
    deleteButton.disabled = !count;
    if (!count) {
      deleteButton.dataset.confirm = '';
      deleteButton.textContent = 'Delete selected duplicates';
      document.querySelector('#duplicateDeleteConfirm')?.remove();
    }
  }

  function openDuplicateFinder() {
    const dialog = document.querySelector('#duplicateFinderDialog');
    renderDuplicateFinder();
    dialog.showModal();
  }

  function closeDuplicateFinder() {
    const dialog = document.querySelector('#duplicateFinderDialog');
    const confirm = document.querySelector('#duplicateDeleteConfirm');
    if (confirm) confirm.remove();
    const deleteBtn = document.querySelector('#deleteDuplicatesButton');
    deleteBtn.dataset.confirm = '';
    deleteBtn.textContent = 'Delete selected duplicates';
    dialog.close();
  }

  // ---------- Duplicate Relationship Finder ----------

  // Scans FAM records for duplicated links within the same family:
  //   - a child listed more than once (repeated 1 CHIL lines, or a FAMC back
  //     reference on the child that repeats the same family),
  //   - the same person recorded as both HUSB and WIFE (self marriage),
  //   - a person pointing at the same spouse family with repeated 1 FAMS lines,
  //   - a child pointing at the same parent family with repeated 1 FAMC lines,
  //   - a child linked to the same parent through two different family records
  //     (e.g. FAMC @F21@ and FAMC @F701@ that both name the same father).
  // Each finding is one removable line or redundant back reference; deleting it
  // never removes the person's only connection, because at least one identical
  // link always remains.
  function findDuplicateRelationships() {
    const findings = [];
    const personNameOf = (id) => state.people.get(id)?.name || `@${id}@`;
    for (const record of state.gedcomRecords) {
      if (record.tag !== 'FAM') continue;
      const lines = record.lines;
      const familyLabel = (id) => {
        const family = state.families.get(record.xref);
        if (!family) return `family @${record.xref}@`;
        const spouseIds = [family.husbandId, family.wifeId].filter(Boolean);
        return spouseIds.map(personNameOf).join(' & ') || `family @${record.xref}@`;
      };
      // Repeated 1 CHIL lines within one family record.
      const childCounts = new Map();
      for (let index = 1; index < lines.length; index += 1) {
        const field = parseGedcomField(lines[index]);
        if (field?.level === 1 && field.tag === 'CHIL') {
          const childId = splitXref(field.value);
          if (!childId) continue;
          childCounts.set(childId, (childCounts.get(childId) || 0) + 1);
          if (childCounts.get(childId) > 1) {
            findings.push({
              kind: 'child', recordXref: record.xref, lineIndex: index, personId: childId, otherId: record.xref,
              description: `${personNameOf(childId)} is listed as a child of ${familyLabel()} more than once in family @${record.xref}@.`
            });
          }
        }
      }
      const family = state.families.get(record.xref);
      const husbandId = family?.husbandId || '';
      const wifeId = family?.wifeId || '';
      // The same person recorded as both spouses of the family.
      if (husbandId && husbandId === wifeId) {
        findings.push({
          kind: 'self-spouse', recordXref: record.xref, lineIndex: -1, personId: husbandId, otherId: husbandId,
          description: `${personNameOf(husbandId)} is recorded as both the husband and the wife of family @${record.xref}@.`
        });
      }
      // The same spouse appears in two family records with the identical pair.
      if (husbandId && wifeId && husbandId !== wifeId) {
        for (const other of state.gedcomRecords) {
          if (other === record || other.tag !== 'FAM' || other.xref < record.xref) continue;
          const otherFamily = state.families.get(other.xref);
          if (!otherFamily) continue;
          const samePair = (otherFamily.husbandId === husbandId && otherFamily.wifeId === wifeId) ||
            (otherFamily.husbandId === wifeId && otherFamily.wifeId === husbandId);
          if (!samePair) continue;
          const sameChildren = otherFamily.childIds.length === family.childIds.length &&
            otherFamily.childIds.every((id) => family.childIds.includes(id)) &&
            family.childIds.every((id) => otherFamily.childIds.includes(id));
          if (!sameChildren) continue;
          findings.push({
            kind: 'family-copy', recordXref: other.xref, lineIndex: -1, personId: husbandId, otherId: wifeId,
            description: `Families @${record.xref}@ and @${other.xref}@ record the same couple ${personNameOf(husbandId)} & ${personNameOf(wifeId)} with the same children. Deleting one whole family record keeps the other.`,
            wholeFamily: other.xref
          });
        }
      }
    }
    // Repeated 1 FAMS / 1 FAMC back references on person records.
    for (const record of state.gedcomRecords) {
      if (record.tag !== 'INDI') continue;
      const lines = record.lines;
      const seen = new Map();
      for (let index = 1; index < lines.length; index += 1) {
        const field = parseGedcomField(lines[index]);
        if (field?.level !== 1 || (field.tag !== 'FAMS' && field.tag !== 'FAMC')) continue;
        const target = splitXref(field.value);
        if (!target) continue;
        const key = `${field.tag}|${target}`;
        seen.set(key, (seen.get(key) || 0) + 1);
        if (seen.get(key) > 1) {
          findings.push({
            kind: field.tag === 'FAMS' ? 'fams' : 'famc', recordXref: record.xref, lineIndex: index,
            personId: record.xref, otherId: target,
            description: `${personNameOf(record.xref)} points at family @${target}@ with a repeated ${field.tag} line.`
          });
        }
      }
    }
    // A child reachable from the same parent through two different parent
    // families is a duplicate parent link. Typically one FAM record is a stub
    // (father only) and the other the full family, as with Ancestry exports
    // that repeat "1 CHIL @I44@" under both @F21@ and @F701@ via FAMC.
    for (const record of state.gedcomRecords) {
      if (record.tag !== 'INDI') continue;
      const famcLines = [];
      record.lines.forEach((line, index) => {
        const field = parseGedcomField(line);
        if (field?.level === 1 && field.tag === 'FAMC') {
          const target = splitXref(field.value);
          if (target) famcLines.push({ index, familyId: target });
        }
      });
      if (famcLines.length < 2) continue;
      // Group this person's parent families by each parent they name, so a
      // father-only stub family collapses onto the fuller family that names
      // the same father (plus a mother).
      const byParent = new Map();
      for (const entry of famcLines) {
        const family = state.families.get(entry.familyId);
        if (!family) continue;
        const parentIds = [family.husbandId, family.wifeId].filter((id) => id && id !== record.xref && state.people.has(id));
        for (const parentId of parentIds) {
          if (!byParent.has(parentId)) byParent.set(parentId, []);
          byParent.get(parentId).push({ ...entry, parentIds });
        }
      }
      // A parent named by two or more of this person's families is duplicated.
      const reported = new Set();
      for (const [parentId, group] of byParent) {
        if (group.length < 2) continue;
        // Keep the family that names the most parents (the full one); the
        // extra FAMC lines point at duplicate or stub family records.
        const ranked = [...group].sort((a, b) => b.parentIds.length - a.parentIds.length);
        const keeper = ranked[0];
        for (const extra of ranked.slice(1)) {
          const extraFamily = state.families.get(extra.familyId);
          const keeperFamily = state.families.get(keeper.familyId);
          // When both family records explicitly list this child, the family-side
          // child-link detector below reports and removes the duplicate CHIL link.
          if (extraFamily?.childIds.includes(record.xref) && keeperFamily?.childIds.includes(record.xref)) continue;
          const key = `${extra.index}`;
          if (reported.has(key)) continue;
          reported.add(key);
          findings.push({
            kind: 'famc-duplicate-parent', recordXref: record.xref, lineIndex: extra.index,
            personId: record.xref, otherId: extra.familyId, keepFamilyId: keeper.familyId,
            description: `${personNameOf(record.xref)} is linked to ${personNameOf(parentId)} twice, through families @${keeper.familyId}@ and @${extra.familyId}@. Deleting the extra FAMC keeps the @${keeper.familyId}@ link.`
          });
        }
      }
    }
    // Some GEDCOM exports record a child's parent relationship only from the
    // FAM side (CHIL) and omit the child's FAMC back-reference. Find repeated
    // parent links by comparing those family-side child entries directly.
    const childFamilyEntries = new Map();
    for (const record of state.gedcomRecords) {
      if (record.tag !== 'FAM') continue;
      const family = state.families.get(record.xref);
      if (!family) continue;
      const familyParentIds = [...new Set([family.husbandId, family.wifeId]
        .filter((id) => id && state.people.has(id)))];
      if (!familyParentIds.length) continue;
      const seenChildren = new Set();
      record.lines.forEach((line, lineIndex) => {
        const field = parseGedcomField(line);
        const childId = field?.level === 1 && field.tag === 'CHIL' ? splitXref(field.value) : '';
        if (!childId || seenChildren.has(childId) || !state.people.has(childId)) return;
        seenChildren.add(childId);
        const parentIds = familyParentIds.filter((id) => id !== childId);
        if (!parentIds.length) return;
        if (!childFamilyEntries.has(childId)) childFamilyEntries.set(childId, []);
        childFamilyEntries.get(childId).push({ familyId: record.xref, parentIds, lineIndex });
      });
    }
    for (const [childId, entries] of childFamilyEntries) {
      if (entries.length < 2) continue;
      const ranked = [...entries].sort((a, b) => b.parentIds.length - a.parentIds.length);
      for (let index = 1; index < ranked.length; index += 1) {
        const extra = ranked[index];
        const keeper = ranked.slice(0, index).find((candidate) =>
          extra.parentIds.every((parentId) => candidate.parentIds.includes(parentId)));
        if (!keeper) continue;
        findings.push({
          kind: 'duplicate-parent-family-child', recordXref: extra.familyId, lineIndex: extra.lineIndex,
          personId: childId, otherId: extra.parentIds[0], keepFamilyId: keeper.familyId,
          description: `${personNameOf(childId)} is listed under ${extra.parentIds.map(personNameOf).join(' and ')} in both families @${keeper.familyId}@ and @${extra.familyId}@. Deleting the duplicate child link keeps the more complete @${keeper.familyId}@ family.`
        });
      }
    }
    return findings;
  }

  // Removes the duplicated link itself (one repeated line, or one whole
  // redundant copy family together with its back references) while leaving at
  // least one identical connection intact.
  function deleteDuplicateRelationship(findings) {
    // Group single-line deletions per record and apply them highest-index first
    // so earlier removals cannot shift later line numbers.
    const lineDeletions = new Map();
    const wholeFamilies = new Set();
    for (const finding of findings) {
      if (finding.kind === 'family-copy') {
        const record = state.gedcomRecords.find((entry) => entry.tag === 'FAM' && entry.xref === finding.wholeFamily);
        if (!record) continue;
        const family = state.families.get(finding.wholeFamily);
        const keeper = state.families.get(finding.recordXref);
        // Only delete the copy when it still holds the same couple so the other
        // family record continues to carry the relationship for everyone.
        if (!family || !keeper) continue;
        if (!((family.husbandId === keeper.husbandId && family.wifeId === keeper.wifeId) ||
          (family.husbandId === keeper.wifeId && family.wifeId === keeper.husbandId))) continue;
        wholeFamilies.add(finding.wholeFamily);
        continue;
      }
      const record = state.gedcomRecords.find((entry) => entry.xref === finding.recordXref);
      if (!record || finding.lineIndex < 0 || finding.lineIndex >= record.lines.length) continue;
      // A duplicate parent link stored on the family side must remove the
      // duplicate CHIL entry and any matching child-side FAMC pointers, while
      // preserving the fuller family and its relationship.
      if (finding.kind === 'duplicate-parent-family-child') {
        const duplicateFamily = state.families.get(finding.recordXref);
        const keeperFamily = state.families.get(finding.keepFamilyId);
        const duplicateRecord = record.tag === 'FAM' ? record : null;
        const keeperRecord = state.gedcomRecords.find((entry) => entry.tag === 'FAM' && entry.xref === finding.keepFamilyId);
        const parentIds = [duplicateFamily?.husbandId, duplicateFamily?.wifeId].filter((id) => id && id !== finding.personId && state.people.has(id));
        const keeperParentIds = [keeperFamily?.husbandId, keeperFamily?.wifeId].filter((id) => id && id !== finding.personId && state.people.has(id));
        const keeperHasChild = keeperRecord?.lines.some((line) => {
          const entry = parseGedcomField(line);
          return entry?.level === 1 && entry.tag === 'CHIL' && splitXref(entry.value) === finding.personId;
        });
        const target = parseGedcomField(record.lines[finding.lineIndex]);
        if (!duplicateRecord || !duplicateFamily || !keeperFamily || !keeperHasChild
          || !parentIds.length || !parentIds.every((id) => keeperParentIds.includes(id))
          || target?.level !== 1 || target.tag !== 'CHIL' || splitXref(target.value) !== finding.personId) continue;
        const childRecord = state.gedcomRecords.find((entry) => entry.tag === 'INDI' && entry.xref === finding.personId);
        const duplicateChildLines = duplicateRecord.lines.map((line, index) => ({ line, index })).filter(({ line }) => {
          const entry = parseGedcomField(line);
          return entry?.level === 1 && entry.tag === 'CHIL' && splitXref(entry.value) === finding.personId;
        });
        if (!duplicateChildLines.length) continue;
        if (!lineDeletions.has(duplicateRecord)) lineDeletions.set(duplicateRecord, new Set());
        duplicateChildLines.forEach(({ index }) => lineDeletions.get(duplicateRecord).add(index));
        if (childRecord) {
          const backReferences = childRecord.lines.map((line, index) => ({ line, index })).filter(({ line }) => {
            const entry = parseGedcomField(line);
            return entry?.level === 1 && entry.tag === 'FAMC' && splitXref(entry.value) === finding.recordXref;
          });
          if (backReferences.length) {
            if (!lineDeletions.has(childRecord)) lineDeletions.set(childRecord, new Set());
            backReferences.forEach(({ index }) => lineDeletions.get(childRecord).add(index));
          }
        }
        continue;
      }
      // A child linked to the same parent through two family records: the kept
      // FAMC line names a different family, so the identical-line rule below
      // does not apply. Verify the keeper line still exists before removing.
      if (finding.kind === 'famc-duplicate-parent') {
        const keeperFamilyId = finding.keepFamilyId;
        const keeperStillLinked = record.lines.some((line) => {
          const entry = parseGedcomField(line);
          return entry?.level === 1 && entry.tag === 'FAMC' && splitXref(entry.value) === keeperFamilyId;
        });
        if (!keeperStillLinked) continue;
        if (!lineDeletions.has(record)) lineDeletions.set(record, new Set());
        lineDeletions.get(record).add(finding.lineIndex);
        continue;
      }
      const field = parseGedcomField(record.lines[finding.lineIndex]);
      const expected = finding.kind === 'child' ? 'CHIL' : finding.kind === 'fams' ? 'FAMS' : finding.kind === 'famc' ? 'FAMC' : '';
      if (!expected || field?.level !== 1 || field.tag !== expected) continue;
      // Safety: a repeated link may only be removed while an identical level-1
      // line remains, so the person keeps that exact connection afterwards.
      const sameLines = record.lines.filter((line) => {
        const entry = parseGedcomField(line);
        return entry?.level === 1 && entry.tag === field.tag && entry.value === field.value;
      }).length;
      if (sameLines < 2) continue;
      if (!lineDeletions.has(record)) lineDeletions.set(record, new Set());
      lineDeletions.get(record).add(finding.lineIndex);
    }
    if (!lineDeletions.size && !wholeFamilies.size) return false;
    for (const [record, indexes] of lineDeletions) {
      const lines = [...record.lines];
      for (const index of [...indexes].sort((a, b) => b - a)) lines.splice(index, 1);
      record.lines = lines;
    }
    if (wholeFamilies.size) {
      // Drop the redundant family records plus every FAMS/FAMC back reference
      // pointing at them, so no dangling pointers remain. The surviving twin
      // family keeps the same couple and children connected.
      for (let index = state.gedcomRecords.length - 1; index >= 0; index -= 1) {
        const record = state.gedcomRecords[index];
        if (record.tag === 'FAM' && wholeFamilies.has(record.xref)) {
          state.gedcomRecords.splice(index, 1);
          continue;
        }
        if (record.tag !== 'INDI') continue;
        const matches = (field) => field?.level === 1 && (field.tag === 'FAMS' || field.tag === 'FAMC') && wholeFamilies.has(splitXref(field.value));
        if (record.lines.some((line) => matches(parseGedcomField(line)))) {
          record.lines = record.lines.filter((line) => !matches(parseGedcomField(line)));
        }
      }
    }
    reparseGedcomRecords();
    refreshAfterGedcomMutation(state.primaryPersonId || [...state.people.keys()][0] || '');
    return true;
  }

  // Findings from the most recent renderDuplicateRelations() so checkbox
  // selection can map back to the exact finding objects at delete time.
  let latestRelationFindings = [];

  function renderDuplicateRelations() {
    const list = document.querySelector('#duplicateRelationList');
    const summary = document.querySelector('#duplicateRelationSummary');
    const findings = findDuplicateRelationships();
    latestRelationFindings = findings;
    list.replaceChildren();
    document.querySelector('#duplicateRelationSelectAll').checked = false;
    if (!findings.length) {
      summary.textContent = 'No duplicate relationships found. Every person is connected to each parent and spouse once.';
      const empty = document.createElement('div');
      empty.className = 'duplicate-finder-empty';
      empty.textContent = 'Nothing to fix here.';
      list.append(empty);
      updateDuplicateRelationSelected();
      return;
    }
    summary.textContent = `${findings.length} duplicated link${findings.length === 1 ? '' : 's'} found. Deleting one copy always leaves the original connection in place.`;
    for (const finding of findings) {
      const row = document.createElement('div');
      row.className = 'duplicate-relation-row';
      const label = document.createElement('label');
      label.className = 'duplicate-relation-choice';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.dataset.relationDelete = String(findings.indexOf(finding));
      checkbox.title = 'Mark this duplicate link for deletion';
      label.append(checkbox, document.createTextNode('Delete this duplicate link'));
      const text = document.createElement('div');
      text.className = 'duplicate-relation-detail';
      text.textContent = finding.description;
      row.append(label, text);
      list.append(row);
    }
    updateDuplicateRelationSelected();
  }

  function updateDuplicateRelationSelected() {
    const selected = document.querySelectorAll('#duplicateRelationList input[data-relation-delete]:checked');
    const count = selected.length;
    const label = document.querySelector('#duplicateRelationSelected');
    const deleteButton = document.querySelector('#deleteDuplicateRelationsButton');
    label.textContent = count ? `${count} duplicate link${count > 1 ? 's' : ''} selected for deletion` : '';
    deleteButton.disabled = !count;
    if (!count) {
      deleteButton.dataset.confirm = '';
      deleteButton.textContent = 'Delete selected duplicate links';
      document.querySelector('#duplicateRelationConfirm')?.remove();
    }
  }

  function openDuplicateRelationFinder() {
    if (!state.people.size) return;
    const dialog = document.querySelector('#duplicateRelationDialog');
    renderDuplicateRelations();
    dialog.showModal();
  }

  function closeDuplicateRelationFinder() {
    const dialog = document.querySelector('#duplicateRelationDialog');
    document.querySelector('#duplicateRelationConfirm')?.remove();
    const deleteBtn = document.querySelector('#deleteDuplicateRelationsButton');
    deleteBtn.dataset.confirm = '';
    deleteBtn.textContent = 'Delete selected duplicate links';
    dialog.close();
  }

  function birthCountryHint(place) {
    if (!place.trim()) return { text: 'No birth place recorded', found: false };
    const country = countryFlagForPlace(place);
    return country ? { text: `Country: ${country.country}`, found: true } : { text: 'Country not recognised', found: false };
  }

  function updateBirthCountryPending() {
    const count = state.birthCountryEdits.size;
    const pending = document.querySelector('#birthCountryPending');
    pending.textContent = count ? `${countLabel(count, 'unsaved change', 'unsaved changes')}` : '';
    document.querySelector('#saveBirthCountries').disabled = !count;
  }

  function renderBirthCountryList() {
    const list = document.querySelector('#birthCountryList');
    const people = peopleWithoutBirthCountry();
    const query = normalizeDirectoryName(document.querySelector('#birthCountrySearch').value.trim());
    const visible = query
      ? people.filter((person) => normalizeDirectoryName(`${person.name} ${birthPlaceOf(person)}`).includes(query))
      : people;
    document.querySelector('#birthCountrySummary').textContent = people.length
      ? `${countLabel(people.length, 'person has', 'people have')} no birth place that identifies a country. Add or correct the birth location (for example "Sydney, New South Wales, Australia"), then save. Edits are written to the GEDCOM file.`
      : 'Everyone in this tree has a birth place that identifies a country.';
    list.replaceChildren();
    if (!visible.length) {
      const empty = document.createElement('div');
      empty.className = 'birth-country-empty';
      empty.textContent = people.length ? 'No one matches this filter.' : 'Nothing left to fix.';
      list.append(empty);
    }
    for (const person of visible) {
      const original = birthPlaceOf(person);
      const value = state.birthCountryEdits.has(person.id) ? state.birthCountryEdits.get(person.id) : original;
      const row = document.createElement('div');
      row.className = 'birth-country-row';
      row.classList.toggle('is-edited', state.birthCountryEdits.has(person.id));
      const who = document.createElement('div');
      who.className = 'birth-country-person';
      const name = makeButton(person.name, 'birth-country-name');
      name.dataset.birthCountryOpen = person.id;
      name.title = `Close this list and open ${person.name}`;
      const years = document.createElement('span');
      years.className = 'birth-country-years';
      years.textContent = lifespan(person);
      who.append(name, years);
      const field = document.createElement('div');
      field.className = 'birth-country-field';
      const input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 200;
      input.autocomplete = 'off';
      input.value = value;
      input.placeholder = 'Add birth location';
      input.dataset.birthCountryPerson = person.id;
      input.dataset.original = original;
      input.setAttribute('aria-label', `Birth location for ${person.name}`);
      const hint = document.createElement('span');
      const status = birthCountryHint(value);
      hint.className = `birth-country-hint${status.found ? ' is-found' : ''}`;
      hint.textContent = status.text;
      const suggestions = document.createElement('div');
      suggestions.className = 'birth-country-suggestions';
      field.append(input, hint, suggestions);
      row.dataset.placeKey = birthPlaceKey(original);
      row.append(who, field);
      renderBirthCountrySuggestionCell(row);
      list.append(row);
    }
    updateBirthCountryPending();
  }

  function openBirthCountryDialog() {
    if (!state.people.size) return;
    if (!state.gedcomRecords.length) {
      showToast('This tree cannot be edited, so birth locations cannot be updated.');
      return;
    }
    state.birthCountryEdits = new Map();
    document.querySelector('#birthCountrySearch').value = '';
    document.querySelector('#birthCountryError').hidden = true;
    document.querySelector('#geonamesConsent').checked = false;
    try { document.querySelector('#geonamesUsername').value = localStorage.getItem(geonamesUsernameKey) || ''; } catch { }
    document.querySelector('#geonamesStatus').textContent = '';
    syncGeonamesControls();
    renderBirthCountryList();
    const dialog = document.querySelector('#birthCountryDialog');
    if (!dialog.open) dialog.showModal();
  }

  function closeBirthCountryDialog() {
    if (state.birthCountryEdits.size && !window.confirm('Discard your unsaved birth location changes?')) return false;
    state.birthCountryEdits = new Map();
    state.geonamesLookup?.abort();
    document.querySelector('#birthCountryDialog').close();
    return true;
  }

  const geonamesUsernameKey = 'kinship-atlas:geonames-username';
  const ukNations = ['England', 'Scotland', 'Wales', 'Northern Ireland'];

  function birthPlaceKey(place) {
    return String(place || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  }

  function appendCountryToPlace(place, country) {
    const base = String(place || '').trim().replace(/[\s,]+$/, '');
    return base ? `${base}, ${country}` : country;
  }

  // UK results use the constituent nation, matching the flags the app shows for English, Scottish, Welsh and Northern Irish places.
  function geonamesCountryLabel(result) {
    if (String(result?.countryCode || '').toUpperCase() === 'GB') {
      const region = String(result.adminName1 || '').trim().toLocaleLowerCase();
      return ukNations.find((nation) => nation.toLocaleLowerCase() === region) || 'United Kingdom';
    }
    return String(result?.countryName || '').trim();
  }

  function geonamesCountryOptions(results, limit = 3) {
    const options = [];
    for (const result of Array.isArray(results) ? results : []) {
      const country = geonamesCountryLabel(result);
      if (!country || options.some((option) => option.country === country)) continue;
      const match = [...new Set([result.name, result.adminName1, result.countryName].map((part) => String(part || '').trim()).filter(Boolean))].join(', ');
      options.push({ country, match });
      if (options.length >= limit) break;
    }
    return options;
  }

  async function geonamesSearch(params, username, signal) {
    const url = new URL('https://secure.geonames.org/searchJSON');
    for (const [key, value] of Object.entries({ ...params, maxRows: '10', style: 'MEDIUM', username })) url.searchParams.set(key, value);
    const request = new AbortController();
    const stop = () => request.abort();
    signal?.addEventListener('abort', stop, { once: true });
    const timer = setTimeout(stop, 15000);
    let response;
    let data;
    try {
      response = await fetch(url, { signal: request.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
      try { data = await response.json(); } catch (error) {
        if (request.signal.aborted) throw error;
        throw new Error(`GeoNames returned HTTP ${response.status}.`);
      }
    } catch (error) {
      if (request.signal.aborted && !signal?.aborted) throw new Error('GeoNames did not respond within 15 seconds.');
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
    }
    if (data?.status) {
      const hint = data.status.value === 10 ? ' Check the username, and that free web services are enabled for it on the GeoNames "Manage account" page.' : '';
      throw new Error(`${data.status.message}${hint}`);
    }
    if (!response.ok) throw new Error(`GeoNames returned HTTP ${response.status}.`);
    return Array.isArray(data?.geonames) ? data.geonames : [];
  }

  async function suggestCountriesForPlace(place, username, signal) {
    let results = await geonamesSearch({ q: place }, username, signal);
    const firstPart = place.split(',')[0].trim();
    if (!results.length && firstPart && firstPart !== place.trim()) {
      results = await geonamesSearch({ q: firstPart, isNameRequired: 'true' }, username, signal);
    }
    return geonamesCountryOptions(results);
  }

  function renderBirthCountrySuggestionCell(row) {
    const cell = row.querySelector('.birth-country-suggestions');
    const input = row.querySelector('input[data-birth-country-person]');
    const entry = state.birthCountrySuggestions.get(row.dataset.placeKey);
    cell.replaceChildren();
    cell.hidden = !entry;
    if (!entry) return;
    const note = (text) => {
      const span = document.createElement('span');
      span.className = 'birth-country-suggest-note';
      span.textContent = text;
      cell.append(span);
    };
    if (entry.status === 'loading') return note('Looking up on GeoNames…');
    if (entry.status === 'error') return note(`GeoNames lookup failed: ${entry.message}`);
    if (!entry.options.length) return note('No GeoNames match found.');
    note('GeoNames suggests:');
    for (const option of entry.options) {
      const accepted = input.value.trim() === appendCountryToPlace(input.dataset.original, option.country);
      const button = makeButton(accepted ? `✓ ${option.country} appended` : `Append ${option.country}`, `birth-country-accept${accepted ? ' is-accepted' : ''}`);
      button.dataset.acceptCountry = option.country;
      button.title = `GeoNames match: ${option.match}`;
      button.setAttribute('aria-pressed', String(accepted));
      cell.append(button);
    }
  }

  function refreshBirthCountrySuggestionRows(key) {
    for (const row of document.querySelectorAll('#birthCountryList .birth-country-row')) {
      if (key === undefined || row.dataset.placeKey === key) renderBirthCountrySuggestionCell(row);
    }
  }

  function applyBirthCountryInput(input) {
    const personId = input.dataset.birthCountryPerson;
    if (input.value.trim() === input.dataset.original.trim()) state.birthCountryEdits.delete(personId);
    else state.birthCountryEdits.set(personId, input.value);
    const status = birthCountryHint(input.value);
    const hint = input.parentElement.querySelector('.birth-country-hint');
    hint.textContent = status.text;
    hint.classList.toggle('is-found', status.found);
    input.closest('.birth-country-row').classList.toggle('is-edited', state.birthCountryEdits.has(personId));
    updateBirthCountryPending();
  }

  function syncGeonamesControls() {
    const button = document.querySelector('#geonamesLookup');
    const running = Boolean(state.geonamesLookup);
    button.textContent = running ? 'Stop' : 'Suggest countries';
    button.disabled = !running && (!document.querySelector('#geonamesUsername').value.trim() || !document.querySelector('#geonamesConsent').checked);
    document.querySelector('#geonamesUsername').disabled = running;
    document.querySelector('#geonamesConsent').disabled = running;
  }

  async function runGeonamesLookup() {
    if (state.geonamesLookup) {
      state.geonamesLookup.abort();
      return;
    }
    const username = document.querySelector('#geonamesUsername').value.trim();
    const status = document.querySelector('#geonamesStatus');
    if (!username || !document.querySelector('#geonamesConsent').checked) return;
    try { localStorage.setItem(geonamesUsernameKey, username); } catch { }
    const places = new Map();
    for (const input of document.querySelectorAll('#birthCountryList input[data-birth-country-person]')) {
      const place = input.dataset.original.trim();
      const key = birthPlaceKey(place);
      if (place && state.birthCountrySuggestions.get(key)?.status !== 'done') places.set(key, place);
    }
    if (!places.size) {
      status.textContent = 'No listed birth locations need a lookup. Only people with an existing birth location can be looked up.';
      return;
    }
    const controller = new AbortController();
    state.geonamesLookup = controller;
    syncGeonamesControls();
    let done = 0;
    let matched = 0;
    let failure = '';
    for (const [key, place] of places) {
      if (controller.signal.aborted) break;
      status.textContent = `Looking up ${done + 1} of ${places.size} birth locations…`;
      state.birthCountrySuggestions.set(key, { status: 'loading' });
      refreshBirthCountrySuggestionRows(key);
      try {
        const options = await suggestCountriesForPlace(place, username, controller.signal);
        state.birthCountrySuggestions.set(key, { status: 'done', options });
        if (options.length) matched += 1;
        done += 1;
      } catch (error) {
        if (controller.signal.aborted) state.birthCountrySuggestions.delete(key);
        else {
          failure = error?.message || 'The request failed.';
          state.birthCountrySuggestions.set(key, { status: 'error', message: failure });
        }
      }
      refreshBirthCountrySuggestionRows(key);
      if (failure) break;
    }
    state.geonamesLookup = null;
    syncGeonamesControls();
    status.textContent = failure ? `Lookup stopped: ${failure}`
      : controller.signal.aborted ? `Stopped after ${countLabel(done, 'birth location', 'birth locations')}.`
      : `Looked up ${countLabel(done, 'birth location', 'birth locations')}; ${matched.toLocaleString()} with suggestions. Review each suggestion before accepting.`;
  }

  function saveBirthCountries() {
    const error = document.querySelector('#birthCountryError');
    error.hidden = true;
    let changed = 0;
    for (const [personId, place] of state.birthCountryEdits) {
      const record = state.gedcomRecords.find((entry) => entry.tag === 'INDI' && entry.xref === personId);
      if (!record) continue;
      const lines = [...record.lines];
      updateEventField(lines, 'BIRT', 'PLAC', place.replace(/[\r\n]+/g, ' ').trim());
      record.lines = lines;
      changed += 1;
    }
    if (!changed) {
      error.textContent = 'None of the edited people could be found in the current GEDCOM.';
      error.hidden = false;
      return;
    }
    const before = peopleWithoutBirthCountry().length;
    reparseGedcomRecords();
    markGedcomDirty();
    if (state.people.has(state.selectedId)) render();
    else { renderRoster(); if (!state.mapMode) renderTreeWelcome(); }
    state.birthCountryEdits = new Map();
    renderBirthCountryList();
    const fixed = before - peopleWithoutBirthCountry().length;
    document.querySelector('#birthCountryPending').textContent = `Saved ${countLabel(changed, 'birth location', 'birth locations')}; ${countLabel(fixed, 'person', 'people')} now ${fixed === 1 ? 'has' : 'have'} a birth country.`;
  }

  function savePersonFields() {
    const personId = state.pendingEditPersonId;
    const personRecord = state.gedcomRecords.find((record) => record.tag === 'INDI' && record.xref === personId);
    if (!personRecord) return false;
    const fields = [];
    let previousLevel = 0;
    for (const row of elements.personFieldsEditor.querySelectorAll('.gedcom-field-row')) {
      const level = Number(row.querySelector('.gedcom-level-input').value);
      const tag = row.querySelector('.gedcom-tag-input').value.trim().toUpperCase();
      const value = row.querySelector('.gedcom-value-input').value.replace(/[\r\n]+/g, ' ');
      if (!Number.isInteger(level) || level < 1 || level > 99 || level > previousLevel + 1 || !/^[A-Z0-9_]+$/.test(tag)) {
        elements.personEditorError.textContent = 'Check field levels and tags. Levels must start at 1 and cannot skip a nesting level; tags may contain letters, numbers, and underscores.';
        elements.personEditorError.hidden = false;
        return false;
      }
      fields.push({ level, tag, value });
      previousLevel = level;
    }
    personRecord.lines = [personRecord.lines[0], ...fields.map((field) => `${field.level} ${field.tag}${field.value ? ` ${field.value}` : ''}`)];
    refreshAfterGedcomMutation(personId);
    state.pendingEditPersonId = null;
    elements.personEditorDialog.close();
    return true;
  }

  // ---------------------------------------------------------------------------
  // 13. GEDCOM import, merging and saving
  // ---------------------------------------------------------------------------

  function nextGedcomXref(prefix, tag) {
    const existing = new Set(state.gedcomRecords.filter((record) => record.tag === tag).map((record) => record.xref));
    let number = 1;
    while (existing.has(`${prefix}${number}`)) number += 1;
    return `${prefix}${number}`;
  }

  function addRecordBeforeTrailer(record) {
    const trailerIndex = state.gedcomRecords.findIndex((entry) => entry.tag === 'TRLR');
    state.gedcomRecords.splice(trailerIndex < 0 ? state.gedcomRecords.length : trailerIndex, 0, record);
  }

  // Merging a matched person adds only details the open tree lacks; values that differ are reported and never overwritten.
  const mergeSkippedTags = new Set(['FAMS', 'FAMC', 'CHAN', 'RIN', '_UID', 'UID', 'AFN', 'RFN', 'REFN']);
  const mergeSingletonTags = new Set(['SEX', 'BIRT', 'DEAT', 'BURI', 'CREM']);
  const mergeSingleValueTags = new Set(['DATE', 'PLAC', 'TYPE', 'AGE', 'CAUS', 'PAGE', 'QUAY', 'GIVN', 'SURN', 'NPFX', 'NSFX', 'SPFX', 'NICK']);
  const mergeTagNames = {
    DATE: 'date', PLAC: 'place', TYPE: 'type', AGE: 'age', CAUS: 'cause', PAGE: 'page', QUAY: 'source quality',
    GIVN: 'given names', SURN: 'surname', NICK: 'nickname', NOTE: 'note', SOUR: 'source citation', OBJE: 'media',
    ADDR: 'address', NAME: 'name', SEX: 'sex', CREM: 'Cremation', TITL: 'title', RELI: 'religion', NATI: 'nationality'
  };
  const mergeLinePattern = /^(\d+)\s+(?:@[^@]+@\s+)?([A-Za-z0-9_]+)(?:\s+(.*))?$/;
  const mergeNormalize = (value) => String(value || '').normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
  const mergePointer = (value) => (String(value || '').trim().match(/^@([^@#][^@]*)@$/) || [])[1] || '';

  // Splits lines[start..end) into blocks at one GEDCOM level; each block keeps its line range so sub-blocks can be found.
  function gedcomBlocks(lines, start, end, level) {
    const blocks = [];
    for (let index = start; index < end; index += 1) {
      const match = lines[index].match(mergeLinePattern);
      if (match && Number(match[1]) === level) {
        blocks.push({ lines, level, tag: match[2].toUpperCase(), value: (match[3] || '').trim(), start: index, end: index + 1 });
      } else if (blocks.length && (match || lines[index].trim())) {
        blocks.at(-1).end = index + 1;
      }
    }
    return blocks;
  }
  const mergeChildren = (block) => gedcomBlocks(block.lines, block.start + 1, block.end, block.level + 1);

  function gedcomRecordLabel(records, xref) {
    const record = records.get(xref);
    if (!record) return `@${xref}@`;
    const fields = record.lines.map((line) => line.match(mergeLinePattern)).filter(Boolean)
      .map((match) => ({ level: Number(match[1]), tag: match[2].toUpperCase(), value: (match[3] || '').trim() }));
    const pick = (tag) => fields.filter((field) => field.level === 1 && field.tag === tag && field.value).map((field) => field.value).join('; ');
    if (record.tag === 'OBJE') return pick('FILE') || pick('TITL') || `@${xref}@`;
    if (record.tag === 'SOUR') return pick('TITL') || pick('ABBR') || `@${xref}@`;
    if (record.tag === 'INDI') return pick('NAME').replaceAll('/', '') || `@${xref}@`;
    if (record.tag === 'NOTE') return fields.filter((field) => field.level === 0 || ['CONT', 'CONC'].includes(field.tag)).map((field) => field.value).join(' ');
    return fields.slice(1).map((field) => `${field.tag} ${field.value}`.trim()).join('; ');
  }

  // A block's own value with pointers resolved to what they point at, so records with different xrefs still compare equal.
  function mergeBlockValue(block, records) {
    const pointer = mergePointer(block.value);
    let text = pointer ? `@${gedcomRecordLabel(records, pointer)}` : block.value;
    for (const child of mergeChildren(block)) {
      if (child.tag === 'CONT') text += `\n${child.value}`;
      else if (child.tag === 'CONC') text += child.value;
    }
    const normalized = mergeNormalize(text);
    return normalized === 'y' ? '' : normalized;
  }
  function mergeChildValue(block, tag, records) {
    const child = mergeChildren(block).find((entry) => entry.tag === tag);
    return child ? mergeBlockValue(child, records) : '';
  }

  function mergeBlockLabel(block, records) {
    const children = mergeChildren(block);
    const child = (tag) => children.find((entry) => entry.tag === tag)?.value || '';
    const pointer = mergePointer(block.value);
    const shown = (pointer ? gedcomRecordLabel(records, pointer) : block.value).replace(/^y$/i, '');
    const brief = (text) => text.length > 70 ? `${text.slice(0, 67)}…` : text;
    if (block.tag === 'SOUR') return `Source: ${brief(shown) || 'citation'}${child('PAGE') ? ` (${brief(child('PAGE'))})` : ''}`;
    if (block.tag === 'OBJE') return `Media: ${brief(shown || child('FILE') || 'linked file')}`;
    if (block.tag === 'NOTE') return `Note: ${brief(shown || 'text')}`;
    if (block.tag === 'NAME') return `Name: ${shown.replaceAll('/', '').replace(/\s+/g, ' ').trim()}`;
    if (block.tag === 'SEX') return `Sex: ${shown}`;
    const name = (block.tag === 'EVEN' && child('TYPE')) || eventNames[block.tag] || mergeTagNames[block.tag] || block.tag;
    return [name, brief(shown), child('DATE'), brief(child('PLAC'))].filter(Boolean).join(' · ');
  }
  const mergeIsEvent = (block) => eventTags.has(block.tag) || mergeSingletonTags.has(block.tag) && block.tag !== 'SEX'
    || mergeChildren(block).some((child) => child.tag === 'DATE' || child.tag === 'PLAC');

  // Finds the existing block that describes the same fact: same tag, value and type, with dates and places that agree or are missing on one side.
  function findMergeTarget(block, candidates, sides, claimed) {
    if (mergeSingletonTags.has(block.tag) && block.level === 1) return candidates.find((entry) => entry.tag === block.tag) || null;
    const value = mergeBlockValue(block, sides.incoming);
    const type = mergeChildValue(block, 'TYPE', sides.incoming);
    const date = mergeChildValue(block, 'DATE', sides.incoming);
    const place = mergeChildValue(block, 'PLAC', sides.incoming);
    const same = candidates.filter((entry) => !claimed.has(entry) && entry.tag === block.tag
      && mergeBlockValue(entry, sides.existing) === value && mergeChildValue(entry, 'TYPE', sides.existing) === type);
    const agrees = (a, b) => a === b || !a || !b;
    return same.find((entry) => mergeChildValue(entry, 'DATE', sides.existing) === date && mergeChildValue(entry, 'PLAC', sides.existing) === place)
      || same.find((entry) => agrees(mergeChildValue(entry, 'DATE', sides.existing), date) && agrees(mergeChildValue(entry, 'PLAC', sides.existing), place))
      || null;
  }

  function collectMergeAdditions(incomingBlocks, existingBlocks, parent, sides, additions) {
    const claimed = new Set();
    for (const block of incomingBlocks) {
      if (block.tag === 'CONT' || block.tag === 'CONC' || (block.level === 1 && mergeSkippedTags.has(block.tag))) continue;
      const parentLabel = parent ? mergeBlockLabel(parent, sides.existing) : '';
      if (parent && mergeSingleValueTags.has(block.tag)) {
        const current = existingBlocks.find((entry) => entry.tag === block.tag);
        if (!current) {
          additions.fills.push({ insertAt: parent.end, lines: block.lines.slice(block.start, block.end), label: `${parentLabel}: adds ${mergeTagNames[block.tag] || block.tag} "${block.value}"` });
        } else if (mergeBlockValue(current, sides.existing) !== mergeBlockValue(block, sides.incoming)) {
          additions.conflicts.push({ label: `${parentLabel}: ${mergeTagNames[block.tag] || block.tag}`, existing: current.value, incoming: block.value });
        }
        continue;
      }
      const target = findMergeTarget(block, existingBlocks, sides, claimed);
      if (!target) {
        const lines = block.lines.slice(block.start, block.end);
        if (parent) additions.fills.push({ insertAt: parent.end, lines, label: `${parentLabel}: adds ${mergeBlockLabel(block, sides.incoming)}` });
        else additions.blocks.push({ lines, label: mergeBlockLabel(block, sides.incoming), kind: mergeIsEvent(block) ? 'event' : 'detail' });
        continue;
      }
      claimed.add(target);
      const incomingValue = mergeBlockValue(block, sides.incoming);
      const existingValue = mergeBlockValue(target, sides.existing);
      if (incomingValue && existingValue && incomingValue !== existingValue) {
        additions.conflicts.push({ label: mergeBlockLabel(target, sides.existing), existing: target.value, incoming: block.value });
      }
      collectMergeAdditions(mergeChildren(block), mergeChildren(target), target, sides, additions);
    }
  }

  // Lists what the incoming person record would add to the existing one: whole new blocks, sub-lines for existing blocks, and differences.
  function importMergeAdditions(incomingLines, existingLines, incomingRecords, existingRecords) {
    const additions = { blocks: [], fills: [], conflicts: [] };
    if (!incomingLines?.length || !existingLines?.length) return additions;
    collectMergeAdditions(gedcomBlocks(incomingLines, 1, incomingLines.length, 1), gedcomBlocks(existingLines, 1, existingLines.length, 1),
      null, { incoming: incomingRecords, existing: existingRecords }, additions);
    return additions;
  }

  function buildMergedLines(existingLines, additions, remap = (lines) => lines) {
    const lines = [...existingLines];
    const fills = additions.fills.map((fill, order) => ({ ...fill, order })).sort((a, b) => b.insertAt - a.insertAt || b.order - a.order);
    for (const fill of fills) lines.splice(fill.insertAt, 0, ...remap(fill.lines));
    let index = lines.length;
    while (index > 1 && !lines[index - 1].trim()) index -= 1;
    lines.splice(index, 0, ...additions.blocks.flatMap((block) => remap(block.lines)));
    return lines;
  }

  // People only match when first given name, surname and birth date text are the same (ignoring case and spacing).
  function importMatchKey(person) {
    const birthDate = person.events.find((event) => event.type === 'BIRT' && event.date)?.date || '';
    if (!birthDate) return '';
    const normalize = (value) => String(value || '').normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
    const firstName = String(person.givenName || '').trim().split(/\s+/)[0] || '';
    return [normalize(firstName), normalize(person.surname), normalize(birthDate)].join('|');
  }

  // Works out which people in an import file are new and connected to the open tree, without changing anything.
  function planGedcomImport(text) {
    const incoming = parseGedcom(text);
    const existingByKey = new Map();
    for (const person of state.people.values()) {
      const key = importMatchKey(person);
      if (!key) continue;
      if (!existingByKey.has(key)) existingByKey.set(key, []);
      existingByKey.get(key).push(person.id);
    }
    // anchors: people in the file who match exactly one existing person; links to them become links into the tree.
    const anchors = new Map();
    const candidates = new Set();
    let noBirthDate = 0;
    let alreadyInTree = 0;
    let ambiguous = 0;
    for (const person of incoming.people.values()) {
      const key = importMatchKey(person);
      if (!key) { noBirthDate += 1; continue; }
      const matches = existingByKey.get(key);
      if (matches) {
        alreadyInTree += 1;
        if (matches.length === 1) anchors.set(person.id, matches[0]);
        else ambiguous += 1;
        continue;
      }
      candidates.add(person.id);
    }
    const neighbours = new Map();
    for (const family of incoming.families.values()) {
      const members = [...new Set([family.husbandId, family.wifeId, ...family.childIds])].filter((id) => incoming.people.has(id));
      for (const id of members) {
        if (!neighbours.has(id)) neighbours.set(id, new Set());
        for (const other of members) if (other !== id) neighbours.get(id).add(other);
      }
    }
    const importIds = new Set();
    const queue = [];
    for (const id of candidates) {
      if ([...(neighbours.get(id) || [])].some((other) => anchors.has(other))) { importIds.add(id); queue.push(id); }
    }
    while (queue.length) {
      for (const other of neighbours.get(queue.shift()) || []) {
        if (candidates.has(other) && !importIds.has(other)) { importIds.add(other); queue.push(other); }
      }
    }
    const incomingRecords = new Map(incoming.gedcomRecords.filter((record) => record.xref).map((record) => [record.xref, record]));
    const existingRecords = new Map(state.gedcomRecords.filter((record) => record.xref).map((record) => [record.xref, record]));
    const merges = [];
    for (const [incomingId, existingId] of anchors) {
      const additions = importMergeAdditions(incomingRecords.get(incomingId)?.lines, existingRecords.get(existingId)?.lines, incomingRecords, existingRecords);
      if (additions.blocks.length || additions.fills.length) merges.push({ incomingId, existingId, ...additions });
    }
    return {
      incoming, anchors, importIds, noBirthDate, alreadyInTree, ambiguous, merges,
      total: incoming.people.size, newPeople: candidates.size, unconnected: candidates.size - importIds.size
    };
  }

  function appendRecordLine(record, line) {
    if (record.lines.some((entry) => entry.trim() === line)) return;
    let index = record.lines.length;
    while (index > 1 && !record.lines[index - 1].trim()) index -= 1;
    record.lines.splice(index, 0, line);
  }

  // Appends the planned people with their life events, families and cited records, re-numbering every xref,
  // then adds the missing details of each chosen matched person to their existing record.
  function applyGedcomImport(plan, mergeIds = new Set()) {
    const { incoming, anchors, importIds } = plan;
    const incomingRecords = new Map(incoming.gedcomRecords.filter((record) => record.xref).map((record) => [record.xref, record]));
    const existingRecords = new Map(state.gedcomRecords.filter((record) => record.xref).map((record) => [record.xref, record]));
    const usedXrefs = new Set(existingRecords.keys());
    const prefixes = { INDI: 'I', FAM: 'F', SOUR: 'S', OBJE: 'O', NOTE: 'N', REPO: 'R' };
    const counters = new Map();
    const allocate = (tag) => {
      const prefix = prefixes[tag] || 'X';
      let number = counters.get(prefix) || 1;
      while (usedXrefs.has(`${prefix}${number}`)) number += 1;
      counters.set(prefix, number + 1);
      usedXrefs.add(`${prefix}${number}`);
      return `${prefix}${number}`;
    };
    const lineMatch = (line) => line.match(/^(\d+)\s+(?:(@[^@]+@)\s+)?([A-Za-z0-9_]+)(?:\s+(.*))?$/);
    const isPointer = (value) => /^@[^@#][^@]*@$/.test(String(value || '').trim());

    const personMap = new Map([...importIds].map((id) => [id, allocate('INDI')]));
    const mapPerson = (id) => personMap.get(id) || anchors.get(id) || '';
    const familyMap = new Map();
    const mergedFamilies = [];
    for (const family of incoming.families.values()) {
      if (![family.husbandId, family.wifeId, ...family.childIds].some((id) => importIds.has(id))) continue;
      const husband = anchors.get(family.husbandId);
      const wife = anchors.get(family.wifeId);
      const existing = husband && wife ? [...state.families.values()].find((entry) =>
        (entry.husbandId === husband && entry.wifeId === wife) || (entry.husbandId === wife && entry.wifeId === husband)) : null;
      if (existing) {
        familyMap.set(family.id, existing.id);
        mergedFamilies.push({ family, targetId: existing.id });
      } else {
        familyMap.set(family.id, allocate('FAM'));
      }
    }

    const copiedRecords = new Map();
    const newRecords = [];
    const newRecordsByXref = new Map();
    const existingBodies = new Map();
    for (const record of state.gedcomRecords) {
      if (record.xref && !['INDI', 'FAM'].includes(record.tag)) existingBodies.set(`${record.tag}\n${record.lines.slice(1).join('\n').trim()}`, record.xref);
    }
    function copyLinkedRecord(xref) {
      if (copiedRecords.has(xref)) return copiedRecords.get(xref);
      const record = incomingRecords.get(xref);
      if (!record || ['HEAD', 'TRLR', 'INDI', 'FAM'].includes(record.tag)) return '';
      const hasPointers = record.lines.slice(1).some((line) => isPointer(lineMatch(line)?.[4]));
      const reuse = hasPointers ? '' : existingBodies.get(`${record.tag}\n${record.lines.slice(1).join('\n').trim()}`);
      if (reuse) { copiedRecords.set(xref, reuse); return reuse; }
      const newXref = allocate(record.tag);
      copiedRecords.set(xref, newXref);
      const copy = { xref: newXref, tag: record.tag, lines: remapLines(record.lines, newXref) };
      newRecords.push(copy);
      newRecordsByXref.set(newXref, copy);
      return newXref;
    }
    function remapPointer(target) {
      if (incoming.people.has(target)) return mapPerson(target);
      if (incoming.families.has(target)) return familyMap.get(target) || '';
      return copyLinkedRecord(target);
    }
    // Pointers to people, families or records that are not imported are dropped with their sub-lines.
    function remapLines(lines, newXref) {
      const output = [];
      let skipAbove = Infinity;
      for (const line of lines) {
        const match = lineMatch(line);
        if (!match) { if (skipAbove === Infinity && line.trim()) output.push(line); continue; }
        const level = Number(match[1]);
        if (level > skipAbove) continue;
        skipAbove = Infinity;
        if (level === 0) { output.push(`0 @${newXref}@ ${match[3]}${match[4] ? ` ${match[4]}` : ''}`); continue; }
        if (!isPointer(match[4])) { output.push(line); continue; }
        const target = remapPointer(splitXref(match[4].trim()));
        if (!target) { skipAbove = level; continue; }
        output.push(`${level} ${match[3]} @${target}@`);
      }
      return output;
    }

    const personRecords = [];
    for (const id of importIds) {
      const record = incomingRecords.get(id);
      if (record) personRecords.push({ xref: personMap.get(id), tag: 'INDI', lines: remapLines(record.lines, personMap.get(id)) });
    }
    const familyRecords = [];
    const backLinks = [];
    for (const family of incoming.families.values()) {
      const targetId = familyMap.get(family.id);
      if (!targetId || mergedFamilies.some((entry) => entry.family === family)) continue;
      const record = incomingRecords.get(family.id);
      if (!record) continue;
      familyRecords.push({ xref: targetId, tag: 'FAM', lines: remapLines(record.lines, targetId) });
      for (const [role, ids] of [['FAMS', [family.husbandId, family.wifeId]], ['FAMC', family.childIds]]) {
        for (const id of ids) if (anchors.has(id)) backLinks.push({ personId: anchors.get(id), line: `1 ${role} @${targetId}@` });
      }
    }
    for (const { family, targetId } of mergedFamilies) {
      const familyRecord = existingRecords.get(targetId);
      for (const childId of family.childIds) {
        if (importIds.has(childId) && familyRecord) appendRecordLine(familyRecord, `1 CHIL @${personMap.get(childId)}@`);
      }
    }
    for (const { personId, line } of backLinks) {
      const record = existingRecords.get(personId);
      if (record) appendRecordLine(record, line);
    }
    // Recomputed against the current records so a second file person matching the same tree person does not add details twice.
    const labelRecords = { get: (xref) => existingRecords.get(xref) || newRecordsByXref.get(xref) };
    let mergedPeople = 0;
    let mergedRecords = 0;
    for (const merge of plan.merges || []) {
      if (!mergeIds.has(merge.incomingId)) continue;
      const record = existingRecords.get(merge.existingId);
      const source = incomingRecords.get(merge.incomingId);
      if (!record || !source) continue;
      const additions = importMergeAdditions(source.lines, record.lines, incomingRecords, labelRecords);
      const count = additions.blocks.length + additions.fills.length;
      if (!count) continue;
      record.lines = buildMergedLines(record.lines, additions, (lines) => remapLines(lines, ''));
      mergedPeople += 1;
      mergedRecords += count;
    }
    for (const record of [...personRecords, ...familyRecords, ...newRecords]) addRecordBeforeTrailer(record);
    return { people: personRecords.length, families: familyRecords.length, joinedFamilies: mergedFamilies.length, linkedRecords: newRecords.length, mergedPeople, mergedRecords };
  }

  function existingRelativeCandidates(query) {
    const words = normalizeDirectoryName(query).split(/\s+/).filter(Boolean);
    const matches = (person) => words.every((word) => normalizeDirectoryName(person.name).includes(word));
    // When adding a parent, the selected person's recorded partners come first:
    // they are the likely other parent, so they top the suggestion list.
    const partnerIds = elements.relativeType.value === 'PARENT'
      ? partnersOf(state.selectedId).map((partner) => partner.id) : [];
    const partners = [...state.people.values()].filter((person) => partnerIds.includes(person.id)
      && person.id !== state.selectedId && matches(person));
    const others = [...state.people.values()].filter((person) => !partnerIds.includes(person.id)
      && person.id !== state.selectedId && matches(person));
    const byName = (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    return [...partners.sort(byName), ...others.sort(byName)];
  }

  function syncExistingRelativeChoices() {
    const select = document.querySelector('#relativeExistingPerson');
    const selectedId = select.value;
    const people = existingRelativeCandidates(document.querySelector('#relativeSearch').value);
    select.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Select a person…';
    select.append(placeholder);
    for (const person of people.slice(0, 100)) {
      const option = document.createElement('option');
      option.value = person.id;
      const isPartner = elements.relativeType.value === 'PARENT'
        && partnersOf(state.selectedId).some((partner) => partner.id === person.id);
      option.textContent = isPartner ? `${person.name} · ${lifespan(person)} — spouse of this person` : `${person.name} · ${lifespan(person)}`;
      select.append(option);
    }
    select.value = [...select.options].some((option) => option.value === selectedId) ? selectedId : '';
    document.querySelector('#relativeSearchCount').textContent = `${Math.min(100, people.length)} of ${people.length} matches. Refine the search if needed.`;
  }

  function openRelativeEditor(relation = 'PARENT', parentRole = '', parentFamilyId = '') {
    elements.addRelativeForm.reset();
    elements.relativeType.value = relation;
    if (parentRole) elements.relativeParentRole.value = parentRole;
    document.querySelector('#relativeFamily').value = '';
    elements.relativeParentRoleField.hidden = relation !== 'PARENT';
    syncRelativeEntryMode();
    if (parentFamilyId) document.querySelector('#relativeFamily').value = parentFamilyId;
    elements.addRelativeDialog.showModal();
  }

  function syncRelativeEntryMode() {
    const supportsExisting = ['PARENT', 'PARTNER'].includes(elements.relativeType.value);
    document.querySelector('#relativeModeField').hidden = !supportsExisting;
    const existing = supportsExisting && document.querySelector('#relativeMode').value === 'EXISTING';
    document.querySelector('#relativeExistingFields').hidden = !existing;
    // The other-parent field is shown for PARENT and CHILD; it must stay
    // enabled in the create-new-person flow too, where `existing` is false.
    document.querySelector('#relativeSpouse').disabled = !['PARENT', 'CHILD'].includes(elements.relativeType.value);
    for (const id of ['relativeGivenName', 'relativeSurname', 'relativeSex', 'relativeBirthDate',
      'relativeBirthPlace', 'relativeDeathDate', 'relativeDeathPlace']) {
      const field = document.getElementById(id).closest('label');
      field.hidden = existing;
      for (const input of field.querySelectorAll('input, select')) input.disabled = existing;
    }
    document.querySelector('#relativeExistingPerson').required = existing;
    document.querySelector('#relativeDuplicateWarning').hidden = true;
    document.querySelector('#relativeDuplicateConfirmationLabel').hidden = true;
    document.querySelector('#relativeError').hidden = true;
    document.querySelector('#relativeFamilyField').hidden = elements.relativeType.value !== 'PARENT';
    // The other-parent field shows whenever a parent is being added: the
    // candidates come from the existing parent of the chosen family (its
    // spouse), falling back to the selected person's own partners.
    document.querySelector('#relativeSpouseField').hidden = !['PARENT', 'CHILD'].includes(elements.relativeType.value);
    const spouseSelect = document.querySelector('#relativeSpouse');
    const selectedSpouseId = spouseSelect.value;
    spouseSelect.replaceChildren();
    const spousePlaceholder = document.createElement('option');
    spousePlaceholder.value = '';
    spousePlaceholder.textContent = 'None - record this parent only';
    spouseSelect.append(spousePlaceholder);
    // Partners of the selected person…
    const spouseCandidates = new Map(partnersOf(state.selectedId).map((partner) => [partner.id, 'spouse of this person']));
    // …plus the spouse of the existing parent in each vacant-role family, which
    // is who the new parent would be joining.
    const role = elements.relativeParentRole.value;
    for (const family of [...state.families.values()].filter((entry) => entry.childIds.includes(state.selectedId))) {
      const existingParentId = role === 'HUSB' ? family.wifeId : family.husbandId;
      if (existingParentId && state.people.has(existingParentId)) {
        for (const partner of partnersOf(existingParentId)) {
          if (partner.id !== state.selectedId) spouseCandidates.set(partner.id, `spouse of ${state.people.get(existingParentId)?.name || 'the other parent'}`);
        }
      }
    }
    for (const [partnerId, relationNote] of spouseCandidates) {
      const person = state.people.get(partnerId);
      if (!person) continue;
      const option = document.createElement('option');
      option.value = partnerId;
      option.textContent = `${person.name} · ${lifespan(person)} — ${relationNote}`;
      spouseSelect.append(option);
    }
    spouseSelect.value = [...spouseSelect.options].some((option) => option.value === selectedSpouseId)
      ? selectedSpouseId : '';
    const familySelect = document.querySelector('#relativeFamily');
    const selectedFamilyId = familySelect.value;
    familySelect.replaceChildren();
    const families = [...state.families.values()].filter((family) => family.childIds.includes(state.selectedId)
      && !(role === 'HUSB' ? family.husbandId : family.wifeId));
    for (const family of families) {
      const option = document.createElement('option');
      option.value = family.id;
      const other = state.people.get(role === 'HUSB' ? family.wifeId : family.husbandId);
      option.textContent = other?.name || 'No other parent recorded';
      familySelect.append(option);
    }
    const newFamily = document.createElement('option');
    newFamily.value = '';
    newFamily.textContent = 'Create a separate parent family';
    familySelect.append(newFamily);
    if (selectedFamilyId && families.some((family) => family.id === selectedFamilyId)) {
      familySelect.value = selectedFamilyId;
    } else if (families.length !== 1) {
      familySelect.value = '';
    }
    if (existing) syncExistingRelativeChoices();
  }

  function linkExistingRelative(personId, relation, parentRole, parentFamilyId, spouseId = '') {
    const selectedId = state.selectedId;
    if (!['PARENT', 'PARTNER'].includes(relation) || !state.people.has(personId) || personId === selectedId) {
      throw new Error('Pick someone in the “Select person” list first, and make sure it is not the person you are adding to.');
    }
    const selected = state.people.get(selectedId);
    const person = state.people.get(personId);
    const record = (id, tag) => state.gedcomRecords.find((entry) => entry.xref === id && entry.tag === tag);
    const selectedRecord = record(selectedId, 'INDI');
    const personRecord = record(personId, 'INDI');
    if (!selected || !selectedRecord || !personRecord) throw new Error('The selected person record could not be found.');
    const families = [...state.families.values()];
    const ancestorOf = (ancestor, child) => {
      const pending = [child];
      const visited = new Set();
      while (pending.length) {
        const id = pending.pop();
        if (visited.has(id)) continue;
        visited.add(id);
        for (const family of families.filter((entry) => entry.childIds.includes(id))) {
          for (const parent of [family.husbandId, family.wifeId].filter(Boolean)) {
            if (parent === ancestor) return true;
            pending.push(parent);
          }
        }
      }
      return false;
    };
    if (relation === 'PARENT' && ancestorOf(selectedId, personId)) {
      throw new Error('This parent link would create an ancestry cycle.');
    }
    if (relation === 'PARTNER' && (ancestorOf(selectedId, personId) || ancestorOf(personId, selectedId))) {
      throw new Error('An ancestor and descendant cannot be linked as partners here.');
    }
    if (families.some((family) => relation === 'PARENT'
      ? family.childIds.includes(selectedId) && [family.husbandId, family.wifeId].includes(personId)
      : [family.husbandId, family.wifeId].includes(selectedId) && [family.husbandId, family.wifeId].includes(personId))) {
      throw new Error('These people already have this relationship.');
    }
    let familyRecord;
    let familyId;
    const role = relation === 'PARENT' ? parentRole : selected.sex === 'F' ? 'HUSB' : 'WIFE';
    if (!['HUSB', 'WIFE'].includes(role)) throw new Error('Choose a valid parent role.');
    if (relation === 'PARENT' && parentFamilyId) {
      const family = state.families.get(parentFamilyId);
      familyRecord = record(parentFamilyId, 'FAM');
      if (!familyRecord || !family?.childIds.includes(selectedId)
        || (role === 'HUSB' ? family.husbandId : family.wifeId)) {
        throw new Error('That parent family is unavailable or the parent role is already occupied.');
      }
      if (family.childIds.some((childId) => childId === personId || ancestorOf(childId, personId))) {
        throw new Error('This parent link would create an ancestry cycle for a child in this family.');
      }
      familyId = parentFamilyId;
    } else {
      familyId = nextGedcomXref('F', 'FAM');
      familyRecord = { xref: familyId, tag: 'FAM', lines: [`0 @${familyId}@ FAM`] };
      // Optional spouse recorded as the other parent of this new parent family.
      if (relation === 'PARENT' && state.people.has(spouseId) && spouseId !== personId && spouseId !== selectedId) {
        const spouseRole = role === 'HUSB' ? 'WIFE' : 'HUSB';
        const spouseRecord = record(spouseId, 'INDI');
        if (spouseRecord) {
          appendRecordLine(familyRecord, `1 ${spouseRole} @${spouseId}@`);
          appendRecordLine(spouseRecord, `1 FAMS @${familyId}@`);
        }
      }
    }
    appendRecordLine(familyRecord, `1 ${role} @${personId}@`);
    appendRecordLine(familyRecord, relation === 'PARENT'
      ? `1 CHIL @${selectedId}@` : `1 ${role === 'HUSB' ? 'WIFE' : 'HUSB'} @${selectedId}@`);
    appendRecordLine(selectedRecord, `1 ${relation === 'PARENT' ? 'FAMC' : 'FAMS'} @${familyId}@`);
    appendRecordLine(personRecord, `1 FAMS @${familyId}@`);
    if (!record(familyId, 'FAM')) addRecordBeforeTrailer(familyRecord);
    return personId;
  }

  async function createRelativeRecord() {
    const selected = state.people.get(state.selectedId);
    if (!selected) return false;
    if (['PARENT', 'PARTNER'].includes(elements.relativeType.value)
      && document.querySelector('#relativeMode').value === 'EXISTING') {
      const errorBox = document.querySelector('#relativeError');
      try {
        // If the user picked someone only in the other-parent dropdown, treat
        // that person as the one being added (the common "add my father's
        // wife as my mother" flow).
        let chosenId = document.querySelector('#relativeExistingPerson').value;
        const spouseChoice = cleanGedcomValue(document.querySelector('#relativeSpouse').value);
        if (!chosenId && spouseChoice && state.people.has(spouseChoice)) chosenId = spouseChoice;
        const personId = linkExistingRelative(chosenId,
          elements.relativeType.value, elements.relativeParentRole.value, document.querySelector('#relativeFamily').value,
          cleanGedcomValue(document.querySelector('#relativeSpouse').value));
        refreshAfterGedcomMutation(personId);
        elements.addRelativeDialog.close();
        elements.addRelativeForm.reset();
        return true;
      } catch (error) {
        errorBox.textContent = error instanceof Error ? error.message : 'The existing person could not be linked.';
        errorBox.hidden = false;
        return false;
      }
    }
    const givenName = cleanGedcomValue(document.querySelector('#relativeGivenName').value).replaceAll('/', ' ').trim();
    const surname = cleanGedcomValue(document.querySelector('#relativeSurname').value).replaceAll('/', ' ').trim();
    if (!givenName) {
      document.querySelector('#relativeGivenName').focus();
      return false;
    }
    const fullName = `${givenName} ${surname}`.trim().toLocaleLowerCase();
    const duplicateName = [...state.people.values()].some((person) => person.name.trim().toLocaleLowerCase() === fullName);
    const duplicateWarning = document.querySelector('#relativeDuplicateWarning');
    const duplicateConfirmation = document.querySelector('#relativeDuplicateConfirmationLabel');
    const duplicateConfirmed = document.querySelector('#relativeDuplicateConfirmed');
    if (duplicateName && !duplicateConfirmed.checked) {
      duplicateWarning.hidden = false;
      duplicateConfirmation.hidden = false;
      duplicateConfirmed.focus();
      return false;
    }
    duplicateWarning.hidden = true;
    duplicateConfirmation.hidden = true;
    const sex = document.querySelector('#relativeSex').value;
    const birthDate = enteredGedcomDate(document.querySelector('#relativeBirthDate').value);
    const birthPlace = cleanGedcomValue(document.querySelector('#relativeBirthPlace').value);
    const deathDate = enteredGedcomDate(document.querySelector('#relativeDeathDate').value);
    const deathPlace = cleanGedcomValue(document.querySelector('#relativeDeathPlace').value);
    const relation = elements.relativeType.value;
    const personId = nextGedcomXref('I', 'INDI');
    const familyId = nextGedcomXref('F', 'FAM');
    const newPersonLines = [
      `0 @${personId}@ INDI`, `1 NAME ${givenName}${surname ? ` /${surname}/` : ''}`, `2 GIVN ${givenName}`
    ];
    if (surname) newPersonLines.push(`2 SURN ${surname}`);
    if (sex) newPersonLines.push(`1 SEX ${sex}`);
    if (birthDate || birthPlace) {
      newPersonLines.push('1 BIRT');
      if (birthDate) newPersonLines.push(`2 DATE ${birthDate}`);
      if (birthPlace) newPersonLines.push(`2 PLAC ${birthPlace}`);
    }
    if (deathDate || deathPlace) {
      newPersonLines.push('1 DEAT');
      if (deathDate) newPersonLines.push(`2 DATE ${deathDate}`);
      if (deathPlace) newPersonLines.push(`2 PLAC ${deathPlace}`);
    }

    const familyLines = [`0 @${familyId}@ FAM`];
    let addFamilyRecord = true;
    const selectedRecord = state.gedcomRecords.find((record) => record.tag === 'INDI' && record.xref === selected.id);
    if (!selectedRecord) return false;
    if (relation === 'PARENT') {
      const parentRole = elements.relativeParentRole.value;
      const parentFamilyId = document.querySelector('#relativeFamily').value;
      const parentFamily = state.families.get(parentFamilyId);
      const parentFamilyRecord = state.gedcomRecords.find((record) => record.tag === 'FAM' && record.xref === parentFamilyId);
      if (!['HUSB', 'WIFE'].includes(parentRole) || (parentFamilyId && (!parentFamilyRecord
        || !parentFamily?.childIds.includes(selected.id)
        || (parentRole === 'HUSB' ? parentFamily.husbandId : parentFamily.wifeId)))) {
        const errorBox = document.querySelector('#relativeError');
        errorBox.textContent = 'That parent family is unavailable or the parent role is already occupied.';
        errorBox.hidden = false;
        return false;
      }
      if (parentFamilyId) {
        appendRecordLine(parentFamilyRecord, `1 ${parentRole} @${personId}@`);
        appendRecordLine(selectedRecord, `1 FAMC @${parentFamilyId}@`);
        newPersonLines.push(`1 FAMS @${parentFamilyId}@`);
        addFamilyRecord = false;
      } else {
        familyLines.push(`1 ${parentRole} @${personId}@`, `1 CHIL @${selected.id}@`);
        // Optional spouse picked as the other parent of this separate family.
        const spouseId = cleanGedcomValue(document.querySelector('#relativeSpouse').value);
        if (state.people.has(spouseId) && spouseId !== personId && spouseId !== selected.id) {
          const spouseRole = parentRole === 'HUSB' ? 'WIFE' : 'HUSB';
          familyLines.push(`1 ${spouseRole} @${spouseId}@`);
          const spouseRecord = state.gedcomRecords.find((record) => record.tag === 'INDI' && record.xref === spouseId);
          if (spouseRecord) spouseRecord.lines.push(`1 FAMS @${familyId}@`);
        }
        newPersonLines.push(`1 FAMS @${familyId}@`);
        selectedRecord.lines.push(`1 FAMC @${familyId}@`);
      }
    } else if (relation === 'CHILD') {
      const selectedRole = selected.sex === 'F' ? 'WIFE' : 'HUSB';
      const otherRole = selectedRole === 'HUSB' ? 'WIFE' : 'HUSB';
      familyLines.push(`1 ${selectedRole} @${selected.id}@`, `1 CHIL @${personId}@`);
      // Optional spouse picked as the child's other parent.
      const spouseId = cleanGedcomValue(document.querySelector('#relativeSpouse').value);
      if (state.people.has(spouseId) && spouseId !== selected.id) {
        familyLines.push(`1 ${otherRole} @${spouseId}@`);
        const spouseRecord = state.gedcomRecords.find((record) => record.tag === 'INDI' && record.xref === spouseId);
        if (spouseRecord) spouseRecord.lines.push(`1 FAMS @${familyId}@`);
      }
      newPersonLines.push(`1 FAMC @${familyId}@`);
      selectedRecord.lines.push(`1 FAMS @${familyId}@`);
    } else if (relation === 'SIBLING') {
      const existingParentFamilyId = selected.parentFamilyIds.find((id) => state.families.has(id));
      const existingParentFamilyRecord = state.gedcomRecords.find((record) => record.tag === 'FAM' && record.xref === existingParentFamilyId);
      if (existingParentFamilyId && existingParentFamilyRecord) {
        existingParentFamilyRecord.lines.push(`1 CHIL @${personId}@`);
        newPersonLines.push(`1 FAMC @${existingParentFamilyId}@`);
        addFamilyRecord = false;
      } else {
        familyLines.push(`1 CHIL @${selected.id}@`, `1 CHIL @${personId}@`);
        selectedRecord.lines.push(`1 FAMC @${familyId}@`);
        newPersonLines.push(`1 FAMC @${familyId}@`);
      }
    } else {
      const selectedRole = selected.sex === 'F' ? 'WIFE' : 'HUSB';
      const newRole = selectedRole === 'HUSB' ? 'WIFE' : 'HUSB';
      familyLines.push(`1 ${selectedRole} @${selected.id}@`, `1 ${newRole} @${personId}@`);
      newPersonLines.push(`1 FAMS @${familyId}@`);
      selectedRecord.lines.push(`1 FAMS @${familyId}@`);
    }
    addRecordBeforeTrailer({ xref: personId, tag: 'INDI', lines: newPersonLines });
    if (addFamilyRecord) addRecordBeforeTrailer({ xref: familyId, tag: 'FAM', lines: familyLines });
    // The new person gets their media subfolder straight away, so photo and PDF
    // uploads already have somewhere to land.
    refreshAfterGedcomMutation(personId);
    await ensurePersonMediaFolders();
    elements.addRelativeDialog.close();
    elements.addRelativeForm.reset();
    elements.relativeParentRoleField.hidden = false;
    return true;
  }

  const relationshipSentences = {
    PARENT: (other, me) => `${other} is a parent of ${me}.`,
    CHILD: (other, me) => `${other} is a child of ${me}.`,
    SIBLING: (other, me) => `${other} is a sibling of ${me}.`,
    PARTNER: (other, me) => `${other} is a partner / spouse of ${me}.`
  };

  function relationshipDialogParts() {
    const byId = (id) => document.querySelector(`#${id}`);
    return {
      dialog: byId('relationshipDialog'), summary: byId('relationshipSummary'), error: byId('relationshipError'),
      deleteWarning: byId('relationshipDeleteWarning'), deleteButton: byId('relationshipDelete'),
      role: byId('relationshipRole'), roleField: byId('relationshipRoleField'),
      pedi: byId('relationshipPedi'), pediField: byId('relationshipPediField'),
      date: byId('relationshipDate'), dateField: byId('relationshipDateField'),
      place: byId('relationshipPlace'), placeField: byId('relationshipPlaceField'),
      marriageType: byId('relationshipMarriageType'), marriageTypeField: byId('relationshipMarriageTypeField')
    };
  }

  // Declared as a hoisted function (not a const arrow) because several editors defined
  // earlier in this file call it at runtime, after initialisation has completed.
  function findGedcomRecord(tag, xref) {
    return state.gedcomRecords.find((record) => record.tag === tag && record.xref === xref);
  }

  function findLinkLine(lines, tag, xref) {
    return lines.findIndex((line, index) => {
      if (index === 0) return false;
      const field = parseGedcomField(line);
      return field?.level === 1 && field.tag === tag && splitXref(field.value) === xref;
    });
  }

  function removeLinkLine(record, tag, xref) {
    if (!record) return;
    const lines = [...record.lines];
    const start = findLinkLine(lines, tag, xref);
    if (start < 0) return;
    lines.splice(start, lifeEventBlockEnd(lines, start) - start);
    record.lines = lines;
  }

  function readPedigree(childId, familyId) {
    const lines = findGedcomRecord('INDI', childId)?.lines || [];
    const start = findLinkLine(lines, 'FAMC', familyId);
    if (start < 0) return '';
    for (let index = start + 1; index < lifeEventBlockEnd(lines, start); index += 1) {
      const field = parseGedcomField(lines[index]);
      if (field?.level === 2 && field.tag === 'PEDI') return field.value.trim().toLowerCase();
    }
    return '';
  }

  function openRelationshipEditor(kind, familyId, otherId) {
    const parts = relationshipDialogParts();
    const family = state.families.get(familyId);
    const person = state.people.get(state.selectedId);
    if (!family || !person || !state.people.has(otherId)) return;
    const childId = kind === 'PARENT' ? person.id : kind === 'PARTNER' ? '' : otherId;
    const pending = { kind, familyId, otherId, personId: person.id, childId, original: {} };
    parts.summary.textContent = relationshipSentences[kind](personName(otherId), person.name);
    parts.error.hidden = true;
    parts.deleteWarning.hidden = true;
    parts.deleteButton.textContent = 'Delete relationship';
    pending.deleteArmed = false;
    parts.roleField.hidden = kind !== 'PARENT';
    parts.pediField.hidden = !childId;
    for (const field of [parts.dateField, parts.placeField, parts.marriageTypeField]) field.hidden = kind !== 'PARTNER';
    if (kind === 'PARENT') {
      pending.original.role = family.husbandId === otherId ? 'HUSB' : 'WIFE';
      parts.role.value = pending.original.role;
    }
    if (childId) {
      pending.original.pedi = readPedigree(childId, familyId);
      if (pending.original.pedi && ![...parts.pedi.options].some((option) => option.value === pending.original.pedi)) {
        parts.pedi.append(new Option(pending.original.pedi, pending.original.pedi));
      }
      parts.pedi.value = pending.original.pedi;
    }
    if (kind === 'PARTNER') {
      const marriage = family.marriage;
      pending.original.date = marriage?.date || '';
      pending.original.place = marriage?.place || '';
      pending.original.marriageType = marriage?.detail || '';
      parts.date.value = pending.original.date;
      parts.place.value = pending.original.place;
      parts.marriageType.value = pending.original.marriageType;
    }
    state.pendingRelationship = pending;
    parts.dialog.showModal();
  }

  function saveRelationship() {
    const pending = state.pendingRelationship;
    const parts = relationshipDialogParts();
    const showError = (message) => { parts.error.textContent = message; parts.error.hidden = false; return false; };
    const clean = (text) => text.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    const familyRecord = findGedcomRecord('FAM', pending.familyId);
    if (!familyRecord) return showError('This family record could not be found in the GEDCOM.');
    const lines = [...familyRecord.lines];

    if (pending.kind === 'PARENT') {
      const role = parts.role.value;
      if (role !== pending.original.role) {
        const family = state.families.get(pending.familyId);
        if ((role === 'HUSB' ? family.husbandId : family.wifeId)) {
          return showError(`This family already has a ${role === 'HUSB' ? 'father / HUSB' : 'mother / WIFE'}. Change or remove that parent first.`);
        }
        const index = findLinkLine(lines, pending.original.role, pending.otherId);
        if (index >= 0) lines[index] = `1 ${role} @${pending.otherId}@`;
      }
    }
    if (pending.kind === 'PARTNER') {
      const date = clean(parts.date.value);
      const place = clean(parts.place.value);
      const marriageType = clean(parts.marriageType.value);
      const original = pending.original;
      const start = gedcomLineIndexOf(lines, 'MARR');
      if (start >= 0) {
        if (date !== original.date) setLifeEventSubfield(lines, start, 'DATE', date);
        if (place !== original.place) setLifeEventSubfield(lines, start, 'PLAC', place);
        if (marriageType !== original.marriageType) setLifeEventSubfield(lines, start, 'TYPE', marriageType);
      } else if (date || place || marriageType) {
        lines.push('1 MARR');
        if (date) lines.push(`2 DATE ${date}`);
        if (place) lines.push(`2 PLAC ${place}`);
        if (marriageType) lines.push(`2 TYPE ${marriageType}`);
      }
    }
    familyRecord.lines = lines;

    if (pending.childId && parts.pedi.value !== pending.original.pedi) {
      const childRecord = findGedcomRecord('INDI', pending.childId);
      const childLines = childRecord ? [...childRecord.lines] : [];
      const start = findLinkLine(childLines, 'FAMC', pending.familyId);
      if (start >= 0) {
        setLifeEventSubfield(childLines, start, 'PEDI', parts.pedi.value);
        childRecord.lines = childLines;
      }
    }
    refreshAfterGedcomMutation(pending.personId);
    parts.dialog.close();
    showToast('Relationship updated.');
    return true;
  }

  function deleteRelationship() {
    const pending = state.pendingRelationship;
    const parts = relationshipDialogParts();
    const { kind, familyId, otherId, personId } = pending;
    const family = state.families.get(familyId);
    const familyRecord = findGedcomRecord('FAM', familyId);
    if (!family || !familyRecord) return false;
    if (kind === 'PARENT' || kind === 'PARTNER') {
      const memberId = otherId;
      const hasChildren = family.childIds.length > 0;
      if (kind === 'PARTNER' && !hasChildren) {
        removeLinkLine(findGedcomRecord('INDI', personId), 'FAMS', familyId);
        removeLinkLine(findGedcomRecord('INDI', otherId), 'FAMS', familyId);
        state.gedcomRecords.splice(state.gedcomRecords.indexOf(familyRecord), 1);
      } else {
        const role = family.husbandId === memberId ? 'HUSB' : 'WIFE';
        removeLinkLine(familyRecord, role, memberId);
        removeLinkLine(findGedcomRecord('INDI', memberId), 'FAMS', familyId);
      }
    } else {
      removeLinkLine(familyRecord, 'CHIL', otherId);
      removeLinkLine(findGedcomRecord('INDI', otherId), 'FAMC', familyId);
    }
    refreshAfterGedcomMutation(personId);
    parts.dialog.close();
    showToast('Relationship deleted. The people records were kept.');
    return true;
  }

  // True for "@Xref@" values; returns the bare xref, or '' when the value is not a pointer.
  function gedcomPointer(value) {
    return /^@[^@\s]+@$/.test(value.trim()) ? value.trim().slice(1, -1) : '';
  }

  // Level-1 block splitter for an INDI record: each entry covers one top-level
  // field (event, NOTE/SOUR/OBJE reference, FAMS/FAMC link…) plus its sub-lines.
  function gedcomPersonBlocks(record) {
    const blocks = [];
    for (let index = 1; index < record.lines.length;) {
      const field = parseGedcomField(record.lines[index]);
      if (!field || field.level !== 1) { index += 1; continue; }
      let end = index + 1;
      while (end < record.lines.length) {
        const next = parseGedcomField(record.lines[end]);
        if (next && next.level <= 1) break;
        end += 1;
      }
      blocks.push({ tag: field.tag, lines: record.lines.slice(index, end) });
      index = end;
    }
    return blocks;
  }

  // Merges the source person's relationships, life events, custom fields and
  // notes/source/media references into the keeper, so the caller can delete the
  // now-redundant source record without losing anything. Returns small counts
  // for the confirmation dialog.
  function mergePersonIntoKeeper(keeperId, sourceId) {
    const result = { families: 0, events: 0, media: 0 };
    const keeperRecord = findGedcomRecord('INDI', keeperId);
    const sourceRecord = findGedcomRecord('INDI', sourceId);
    if (!keeperRecord || !sourceRecord || keeperId === sourceId) return result;

    // Rewrites the FAM records: memberships of the source move to the keeper,
    // dropping links that would leave the keeper listed twice in one family.
    const spouseOf = (record, xref) => record.lines.some((line) => {
      const field = parseGedcomField(line);
      return field && (field.tag === 'HUSB' || field.tag === 'WIFE') && field.value.trim() === xref;
    });
    const childOf = (record, xref) => record.lines.some((line) => {
      const field = parseGedcomField(line);
      return field && field.tag === 'CHIL' && field.value.trim() === xref;
    });
    for (const record of state.gedcomRecords) {
      if (record.tag !== 'FAM') continue;
      const lines = [];
      let changed = false;
      for (const line of record.lines) {
        const field = parseGedcomField(line);
        if (field && (field.tag === 'HUSB' || field.tag === 'WIFE') && field.value.trim() === sourceId) {
          changed = true;
          if (spouseOf(record, keeperId)) continue; // keeper already a spouse here
          lines.push(line.replace(sourceId, keeperId));
          result.families += 1;
          continue;
        }
        if (field && field.tag === 'CHIL' && field.value.trim() === sourceId) {
          changed = true;
          if (childOf(record, keeperId)) continue; // keeper already a child here
          lines.push(line.replace(sourceId, keeperId));
          result.families += 1;
          continue;
        }
        lines.push(line);
      }
      if (changed) record.lines = lines;
    }

    // Moves every remaining level-1 block (life events, occupations, residences,
    // NOTE/SOUR/OBJE references, custom tags) unless the keeper already carries
    // an identical block — so re-running the merge cannot duplicate content.
    const signature = (block) => block.lines.map((line) => line.replace(/\s+/g, ' ').trim().toUpperCase()).join('|');
    const keeperSignatures = new Set(gedcomPersonBlocks(keeperRecord).map(signature));
    const skippedTags = new Set(['NAME', 'SEX', 'FAMS', 'FAMC', 'CHAN', '_UID']);
    const moved = gedcomPersonBlocks(sourceRecord)
      .filter((block) => !skippedTags.has(block.tag) && !keeperSignatures.has(signature(block)));
    if (moved.length) {
      keeperRecord.lines.push(...moved.flatMap((block) => block.lines));
      result.events = moved.filter((block) => eventTags.has(block.tag) || block.tag === 'EVEN' || block.tag === 'RESI' || block.tag === 'OCCU').length;
    }

    // Moves the media attachments; the keeper keeps its own primary image.
    const keeperMedia = state.additionalMedia.get(keeperId) || [];
    const sourceMedia = state.additionalMedia.get(sourceId);
    if (sourceMedia?.length) {
      const merged = [...new Set([...keeperMedia, ...sourceMedia])];
      if (merged.length !== keeperMedia.length) {
        state.additionalMedia.set(keeperId, merged);
        saveAdditionalMedia();
        result.media += merged.length - keeperMedia.length;
      }
      state.additionalMedia.delete(sourceId);
    }
    if (state.primaryMedia.has(sourceId)) {
      if (!state.primaryMedia.has(keeperId)) {
        state.primaryMedia.set(keeperId, state.primaryMedia.get(sourceId));
        result.media += 1;
      }
      state.primaryMedia.delete(sourceId);
      savePrimaryMedia();
    }
    if (state.primaryPersonId === sourceId) {
      state.primaryPersonId = keeperId;
      storeSelection(primaryPersonStorageKey(), keeperId);
      syncPrimaryPersonBar();
    }
    return result;
  }

  // Works out everything a person deletion touches. Families left with one member or none are removed too,
  // as are NOTE/OBJE records used only by removed records. Sources, repositories and media files are kept.
  function planPersonDeletion(personId) {
    const person = state.people.get(personId);
    const personRecord = findGedcomRecord('INDI', personId);
    if (!person || !personRecord) return null;
    const removedFamilyIds = [];
    const keptFamilies = [];
    for (const family of state.families.values()) {
      const members = [family.husbandId, family.wifeId, ...family.childIds].filter(Boolean);
      if (!members.includes(personId)) continue;
      const remaining = [...new Set(members.filter((id) => id !== personId && state.people.has(id)))];
      if (remaining.length <= 1) removedFamilyIds.push(family.id);
      else keptFamilies.push(family.id);
    }
    const removedRecords = new Set([personRecord, ...removedFamilyIds.map((id) => findGedcomRecord('FAM', id)).filter(Boolean)]);
    const pointersIn = (record) => record.lines.slice(1).map(parseGedcomField)
      .map((field) => field && gedcomPointer(field.value)).filter(Boolean);
    const candidateIds = new Set([...removedRecords].flatMap(pointersIn));
    const ownedRecords = [];
    for (const record of state.gedcomRecords) {
      if (!['NOTE', 'OBJE'].includes(record.tag) || !record.xref || !candidateIds.has(record.xref)) continue;
      const usedElsewhere = state.gedcomRecords.some((other) => other !== record && !removedRecords.has(other) && pointersIn(other).includes(record.xref));
      if (!usedElsewhere) ownedRecords.push(record);
    }
    for (const record of ownedRecords) removedRecords.add(record);
    const removedIds = new Set([...removedRecords].map((record) => record.xref).filter(Boolean));
    const groups = relationshipGroups(person);
    const count = (label) => groups.find(([name]) => name === label)?.[1].filter((item) => item.id).length || 0;
    return {
      personId, name: person.name, removedRecords, removedIds, removedFamilyIds, keptFamilies,
      notes: ownedRecords.filter((record) => record.tag === 'NOTE').length,
      mediaRecords: ownedRecords.filter((record) => record.tag === 'OBJE').length,
      events: person.events.length,
      parents: count('Parents'), partners: count('Partners / spouses'), children: count('Children'),
      fallbackId: [...groups.flatMap(([, items]) => items.map((item) => item.id)), state.primaryPersonId]
        .find((id) => id && id !== personId && state.people.has(id)) || ''
    };
  }

  function deletePersonRecord(plan) {
    const removedIds = plan.removedIds;
    const kept = state.gedcomRecords.filter((record) => !plan.removedRecords.has(record));
    let removedLinks = 0;
    for (const record of kept) {
      const lines = [];
      let skipBelow = Infinity;
      for (const [index, line] of record.lines.entries()) {
        const field = index ? parseGedcomField(line) : null;
        if (field && field.level > skipBelow) continue;
        skipBelow = Infinity;
        if (field && removedIds.has(gedcomPointer(field.value))) {
          skipBelow = field.level;
          removedLinks += 1;
          continue;
        }
        lines.push(line);
      }
      if (lines.length !== record.lines.length) record.lines = lines;
    }
    state.gedcomRecords = kept;
    if (state.additionalMedia.delete(plan.personId)) saveAdditionalMedia();
    if (state.primaryMedia.delete(plan.personId)) savePrimaryMedia();
    if (state.primaryPersonId === plan.personId) {
      state.primaryPersonId = '';
      if (!storeSelection(primaryPersonStorageKey(), null)) showToast('The cleared primary person could not be saved in browser storage.');
    }
    if (state.defaultRecord?.homePersonId === plan.personId && state.defaultRecord.gedcomName === state.fileName) {
      const updated = { ...state.defaultRecord, homePersonId: '', homePersonName: '' };
      state.defaultRecord = updated;
      writeDefaultRecord(updated).catch(() => { });
    }
    refreshAfterGedcomMutation(plan.fallbackId);
    syncPrimaryPersonBar();
    return { removedLinks };
  }

  function openPersonDeleteDialog(personId) {
    if (state.people.size < 2) {
      showToast('The only person in a tree cannot be deleted. Use "Start Again" instead.');
      return;
    }
    const plan = planPersonDeletion(personId);
    if (!plan) {
      showToast('This person could not be found in the GEDCOM file.');
      return;
    }
    const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
    const items = [
      `The person record (@${personId}@) and ${plural(plan.events, 'life event')}`,
      plan.parents && `Links to ${plural(plan.parents, 'parent')}`,
      plan.partners && `Links to ${plural(plan.partners, 'partner')}`,
      plan.children && `Links to ${plural(plan.children, 'child', 'children')}`,
      plan.removedFamilyIds.length && `${plural(plan.removedFamilyIds.length, 'family record')} that would be left with only one person (including any marriage details)`,
      plan.notes && `${plural(plan.notes, 'note')} used only by this person`,
      plan.mediaRecords && `${plural(plan.mediaRecords, 'media record')} used only by this person (the files stay in the media folder)`
    ].filter(Boolean);
    document.querySelector('#personDeleteName').textContent = plan.name;
    document.querySelector('#personDeleteSummary').replaceChildren(...items.map((text) => {
      const item = document.createElement('li');
      item.textContent = text;
      return item;
    }));
    document.querySelector('#personDeleteKept').textContent =
      'Relatives stay in the tree. Sources, repositories and media files are kept.' +
      (plan.keptFamilies.length ? ` ${plural(plan.keptFamilies.length, 'family', 'families')} with other members will keep their remaining people.` : '');
    pendingPersonDelete = plan;
    showModalFocused(document.querySelector('#personDeleteDialog'));
  }

  function ensureCreateGedcomWelcomeAction() {
    const welcomeButton = elements.canvas.querySelector('.welcome-button');
    if (!welcomeButton || elements.canvas.querySelector('[data-create-gedcom]')) return;
    const actions = document.createElement('div');
    actions.className = 'welcome-actions';
    welcomeButton.replaceWith(actions);
    const createButton = makeButton('Create new GEDCOM', 'button button-secondary');
    createButton.dataset.createGedcom = 'true';
    const orLabel = document.createElement('span');
    orLabel.className = 'welcome-or';
    orLabel.textContent = 'or';
    actions.append(welcomeButton, orLabel, createButton);
  }

  async function loadGedcomFile(file, { source = 'file', handle = null } = {}) {
    if (file.size > 100 * 1024 * 1024) {
      showToast('This file is over 100 MB. Choose a smaller GEDCOM export.');
      return false;
    }
    try {
      elements.loadStatus.textContent = 'READING LOCALLY…';
      const text = await file.text();
      const parsed = parseGedcom(text);
      const storageKey = await primaryMediaStorageKey(file, text);
      setLoaded(file.name, parsed, storageKey, text);
      state.gedcomSource = source;
      state.gedcomFileHandle = handle;
      state.gedcomBaseHash = await sha256Hex(text);
      syncGedcomSaveUi();
      await persistActiveSession();
      showToast(`Loaded ${parsed.people.size.toLocaleString()} individuals. Edits are saved back to ${file.name}.`);
      // Every person gets a folder of their own in the media folder when one is open.
      if (state.mediaDirectoryHandle) {
        state.mediaPersonFolders.clear();
        ensurePersonMediaFolders({ quiet: true }).then((created) => { if (created) render(); });
      }
      return true;
    } catch (error) {
      elements.loadStatus.textContent = 'IMPORT FAILED';
      showToast(error instanceof Error ? error.message : 'The GEDCOM could not be read.');
      return false;
    }
  }

  elements.fileInput.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!await loadGedcomFile(file)) elements.fileInput.value = '';
    else promptForMediaFolder();
  });
  // A file chosen through showOpenFilePicker can be written back to; the plain file input is the fallback.
  document.addEventListener('click', async (event) => {
    if (!event.target.closest?.('label[for="gedcomInput"]') || typeof window.showOpenFilePicker !== 'function') return;
    event.preventDefault();
    let handle;
    try {
      [handle] = await window.showOpenFilePicker({ types: [{ description: 'GEDCOM', accept: { 'text/plain': ['.ged', '.gedcom'] } }] });
    } catch (error) {
      if (error?.name !== 'AbortError') showToast('The GEDCOM file could not be opened.');
      return;
    }
    let file;
    try {
      file = await handle.getFile();
    } catch {
      showToast('The GEDCOM file could not be read.');
      return;
    }
    if (await loadGedcomFile(file, { source: 'handle', handle })) promptForMediaFolder();
  });
  function promptForMediaFolder() {
    if (state.mediaDirectoryHandle || state.mediaHelper || elements.mediaButton.disabled) return;
    window.setTimeout(() => {
      if (!state.mediaDirectoryHandle && !elements.mediaFolderDialog.open) showMediaFolderDialog();
    }, 300);
  }

  elements.createGedcomForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fileNameInput = document.querySelector('#newGedcomFileName');
    const givenName = cleanGedcomValue(document.querySelector('#newGedcomGivenName').value).replaceAll('/', ' ').trim();
    const surname = cleanGedcomValue(document.querySelector('#newGedcomSurname').value).replaceAll('/', ' ').trim();
    const sex = document.querySelector('#newGedcomSex').value;
    const birthDate = enteredGedcomDate(document.querySelector('#newGedcomBirthDate').value);
    const birthPlace = cleanGedcomValue(document.querySelector('#newGedcomBirthPlace').value);
    if (!givenName) {
      showToast('Enter at least one given name to create the GEDCOM.');
      document.querySelector('#newGedcomGivenName').focus();
      return;
    }

    const requestedBase = cleanGedcomValue(fileNameInput.value).replace(/\.(?:ged|gedcom)$/i, '');
    const safeBase = requestedBase.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').replace(/[. ]+$/, '') || 'Family Tree';
    const fileName = `${safeBase}.ged`;
    const lines = [
      '0 HEAD', '1 SOUR KINSHIP ATLAS', '2 VERS 1.0', '1 GEDC', '2 VERS 5.5.1',
      '2 FORM LINEAGE-LINKED', '1 CHAR UTF-8', `1 FILE ${fileName}`,
      '0 @I1@ INDI', `1 NAME ${givenName}${surname ? ` /${surname}/` : ''}`,
      `2 GIVN ${givenName}`
    ];
    if (surname) lines.push(`2 SURN ${surname}`);
    if (sex) lines.push(`1 SEX ${sex}`);
    if (birthDate || birthPlace) {
      lines.push('1 BIRT');
      if (birthDate) lines.push(`2 DATE ${birthDate}`);
      if (birthPlace) lines.push(`2 PLAC ${birthPlace}`);
    }
    lines.push('0 TRLR');
    const gedcomText = `${lines.join('\r\n')}\r\n`;
    const file = new File([gedcomText], fileName, { type: 'text/plain' });
    const parsed = parseGedcom(gedcomText);
    let saveAction = 'downloaded';
    let mediaHandle = null;
    let helperFolder = '';
    let mediaProblem = '';
    let createdHandle = null;
    const errorBox = document.querySelector('#newGedcomError');
    const showCreateError = (message) => { errorBox.textContent = message; errorBox.hidden = false; };
    errorBox.hidden = true;
    try {
      if (typeof window.showDirectoryPicker === 'function') {
        let parent;
        try {
          parent = await window.showDirectoryPicker({ id: 'kinship-new-tree', mode: 'readwrite', startIn: 'documents' });
        } catch (error) {
          if (error.name === 'AbortError') return;
          showCreateError(error.name === 'SecurityError'
            ? 'The browser will not allow that folder (protected folders such as Documents, Desktop and Downloads are blocked). Choose or create a sub-folder inside it and try again.'
            : `The folder could not be opened for writing (${error.name}: ${error.message}).`);
          return;
        }
        const exists = await parent.getFileHandle(fileName).then(() => true, () => false);
        if (exists) {
          showCreateError(`${fileName} already exists in that folder. Choose another folder or change the file name.`);
          return;
        }
        const handle = await parent.getFileHandle(fileName, { create: true });
        const writable = await handle.createWritable();
        await writable.write(gedcomText);
        await writable.close();
        createdHandle = handle;
        saveAction = 'saved';
        try {
          mediaHandle = await parent.getDirectoryHandle(`${safeBase}_Media`, { create: true });
        } catch (error) {
          mediaProblem = `${error.name}: ${error.message}`;
        }
      } else if (state.mediaHelper) {
        const response = await fetch('/api/new-tree', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: safeBase, text: gedcomText })
        });
        if (response.status === 409) {
          showCreateError(`${fileName} already exists in the helper's folder. Change the file name.`);
          return;
        }
        if (!response.ok) throw new Error('The helper could not create the files.');
        helperFolder = (await response.json()).folder;
        saveAction = 'saved';
      } else {
        const downloadUrl = URL.createObjectURL(file);
        const downloadLink = document.createElement('a');
        downloadLink.href = downloadUrl;
        downloadLink.download = fileName;
        downloadLink.click();
        window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      }
    } catch (error) {
      showCreateError(`The GEDCOM file could not be saved (${error.name}: ${error.message}).`);
      return;
    }

    const storageKey = await primaryMediaStorageKey(file, gedcomText);
    setLoaded(fileName, parsed, storageKey, gedcomText);
    if (createdHandle) {
      state.gedcomSource = 'handle';
      state.gedcomFileHandle = createdHandle;
    }
    state.gedcomBaseHash = await sha256Hex(gedcomText);
    if (mediaHandle) {
      state.mediaDirectoryHandle = mediaHandle;
      syncMediaButton();
      await indexMediaDirectory(mediaHandle);
      await ensurePersonMediaFolders({ quiet: true });
      render();
    } else if (helperFolder) {
      state.mediaHelper = { folder: helperFolder };
      render();
    }
    await persistActiveSession();
    elements.newGedcomDialog.close();
    const mediaNote = mediaHandle || helperFolder
      ? ` and linked an empty media folder (${mediaHandle ? mediaHandle.name : helperFolder}).`
      : mediaProblem
        ? `, but the media folder could not be created (${mediaProblem}).`
        : '. No media folder was made because this browser has folder access turned off. Create a folder named "' + safeBase + '_Media" next to the downloaded file, then use Select Media Folder. (Brave: enable brave://flags/#file-system-access-api and relaunch for automatic creation.)';
    showToast(`Created a new GEDCOM starter with one person and ${saveAction} the file${mediaNote}`);
    promptForMediaFolder();
  });
  ensureCreateGedcomWelcomeAction();

  function showNewGedcomNotice() {
    const notice = document.querySelector('#newGedcomNotice');
    document.querySelector('#newGedcomError').hidden = true;
    if (typeof window.showDirectoryPicker === 'function') {
      notice.hidden = true;
      return;
    }
    const isBrave = Boolean(navigator.brave);
    const helperLine = state.mediaHelper
      ? '<p>The local helper is running, so the files will be created in its media folder\'s parent folder.</p>'
      : '';
    notice.innerHTML = `
      <p><strong>This browser can't create folders on your computer, so the media folder can't be made automatically.</strong></p>
      ${isBrave ? '<p>To fix this in Brave: open <code>brave://flags/#file-system-access-api</code>, set it to <em>Enabled</em>, relaunch Brave, and reopen this page. Edge and Chrome work without changes.</p>' : '<p>Use a Chromium browser such as Edge or Chrome, which supports folder access.</p>'}
      ${helperLine}
      <p>To continue anyway, create the file and then set up the media folder by hand:</p>
      <ol>
        <li>Move the downloaded <code>.ged</code> file to where you want to keep it.</li>
        <li>Next to it, create a folder named the same, with <code>_Media</code> added (for example <code>Family Tree_Media</code>).</li>
        <li>Copy photos and PDFs into that folder yourself.</li>
        <li>Use <em>Select Media Folder</em> in the top bar to view them. Uploading from the app needs folder access.</li>
      </ol>`;
    notice.hidden = false;
  }

  // Media can be inspected without a GEDCOM: picking a folder or files enables
  // the Media Library button so its entries are reachable.
  function openLibraryOnMediaImport() {
    elements.mediaLibraryButton.disabled = false;
    const menuButton = document.querySelector('#mediaLibraryMenuButton');
    if (menuButton) menuButton.disabled = false;
  }

  elements.mediaButton.addEventListener('click', showMediaFolderDialog);
  elements.linkExistingMediaFolder.addEventListener('click', () => {
    chooseMediaDirectory(false).finally(() => elements.mediaFolderDialog.close());
  });
  elements.createMediaFolder.addEventListener('click', () => {
    chooseMediaDirectory(true).finally(() => elements.mediaFolderDialog.close());
  });
  document.querySelector('#confirmUnlinkMedia').addEventListener('click', () => {
    document.querySelector('#unlinkMediaDialog').close();
    if (pendingUnlink) unlinkPersonMedia(pendingUnlink.personId, pendingUnlink.path);
    pendingUnlink = null;
  });
  document.querySelectorAll('button[data-close-dialog]').forEach((button) => {
    button.addEventListener('click', () => document.querySelector(`#${button.dataset.closeDialog}`).close());
  });
  elements.mediaInput.addEventListener('change', (event) => {
    const files = [...(event.target.files || [])];
    elements.mediaInput.value = '';
    if (!files.length) return;
    state.mediaDirectoryHandle = null;
    state.rememberedMediaDirectoryHandle = null;
    state.mediaFolderPicked = true;
    syncMediaButton();
    state.mediaRelativePaths = new WeakMap();
    releaseMediaUrls();
    openLibraryOnMediaImport();
    const byName = new Map();
    // Files picked from the folder are Media Library entries in their own right,
    // even when no GEDCOM person references them. Every supported attachment
    // type is kept here - images, PDFs and documents - so a folder pick indexes
    // a .txt or .docx exactly as it indexes a .jpg.
    const folderFiles = new Map();
    // Files the app cannot show at all are counted, not silently dropped.
    let unsupportedFiles = 0;
    for (const file of files) {
      // Index by bare name and, when the picker supplies it, the relative path.
      for (const key of new Set([file.name, file.webkitRelativePath])) {
        const name = normalizeMediaPath(key);
        if (!name) continue;
        if (!byName.has(name)) byName.set(name, []);
        byName.get(name).push(file);
        if (isSupportedMediaFile(file)) folderFiles.set(name, file);
      }
      if (!isSupportedMediaFile(file)) unsupportedFiles += 1;
    }
    state.folderMediaFiles = folderFiles;
    state.mediaIndex = { byName };
    // The entries already known to be out of date are replaced by these picks.
    state.mediaLibraryCache = null;
    state.mediaLibraryCacheKey = '';
    let references = 0;
    let matched = 0;
    for (const person of state.people.values()) {
      for (const path of person.mediaPaths) {
        references += 1;
        if (resolveMediaFile(path)) matched += 1;
      }
    }
    render();
    const attachments = folderFiles.size;
    showToast(unsupportedFiles
      ? `Indexed ${attachments.toLocaleString()} attachment${attachments === 1 ? '' : 's'} and matched ${matched.toLocaleString()} of ${references.toLocaleString()} references. ${unsupportedFiles.toLocaleString()} file${unsupportedFiles === 1 ? ' is' : 's are'} not a supported type and were skipped.`
      : `Indexed ${attachments.toLocaleString()} attachment${attachments === 1 ? '' : 's'} and matched ${matched.toLocaleString()} of ${references.toLocaleString()} references. This browser cannot write to folders, so media is view-only here. Use Edge or Chrome to add files.`);
  });

  elements.clear.addEventListener('click', () => {
    if (state.mediaLibraryMode) setMediaLibraryMode(false);
    if (state.mapMode) setMapMode(false);
    if (state.reportsMode) setReportsMode(false);
    if (state.treeMaintenanceMode) setTreeMaintenanceMode(false);
    if (favouritesModeIsOn()) setFavouritesMode(false);
    elements.mapViewButton.disabled = true;
    elements.reportsButton.disabled = true;
    elements.mediaLibraryButton.disabled = true;
    const viewSwitch = document.querySelector('#viewSwitch');
    if (viewSwitch) { viewSwitch.disabled = true; viewSwitch.value = 'tree'; }
    document.querySelector('#mediaLibraryMenuButton').disabled = true;
    document.querySelector('#treeMaintenanceMenuButton').disabled = true;
    releaseMediaUrls(); state.mediaIndex = null; state.mediaFolderPicked = false;
    state.mediaRelativePaths = new WeakMap(); state.folderMediaFiles = new Map(); state.mediaDirectoryHandle = null; state.pendingUploadPersonId = null; state.pendingPortraitReplacement = null;
    syncMediaButton();
    state.primaryMediaKey = ''; state.primaryMedia.clear(); state.mediaTypes.clear();
    state.additionalMedia.clear();
    state.gedcomRecords = [];     state.gedcomDirty = false;
    state.gedcomSource = ''; state.gedcomFileHandle = null; state.gedcomBaseHash = ''; state.gedcomPickerDeclined = false;
    state.people.clear(); state.families.clear(); state.sources.clear(); state.selectedId = null;
    state.primaryPersonId = ''; syncPrimaryPersonBar();
    state.mediaLibraryCache = null;
    state.mediaLibraryCacheKey = '';
    refreshDirectoryFilters(true);
    state.fileName = ''; state.gedcomText = ''; state.history = []; state.historyIndex = -1; state.searchText = '';
    state.rememberedMediaDirectoryHandle = null;
    elements.fileInput.value = ''; elements.mediaInput.value = ''; elements.mediaButton.disabled = true; elements.search.value = ''; elements.search.disabled = true;
    document.querySelector('#openGedcomLabel').hidden = false;
    elements.clear.disabled = true; elements.back.disabled = true; elements.forward.disabled = true;
    document.querySelector('#importGedcomButton').disabled = true;
    elements.printMapButton.disabled = true;
    state.showSiblings = false;
    elements.showSiblings.checked = false;
    elements.showSiblings.disabled = true;
    elements.zoomIn.disabled = true; elements.zoomOut.disabled = true;
    elements.treeLabel.textContent = 'No tree loaded'; elements.treeLabel.disabled = true; elements.peopleCount.textContent = '0';
    elements.loadStatus.textContent = 'WAITING FOR FILE'; elements.statusPip.classList.remove('ready');
    syncGedcomSaveUi();
    elements.canvas.innerHTML = '<div class="welcome-state"><div class="welcome-art" aria-hidden="true"><span class="orbit orbit-a"></span><span class="orbit orbit-b"></span><span class="welcome-node node-a"></span><span class="welcome-node node-b"></span><span class="welcome-node node-c"></span><span class="welcome-node node-d"></span><span class="welcome-node node-e"></span><span class="welcome-stem stem-a"></span><span class="welcome-stem stem-b"></span><span class="welcome-stem stem-c"></span><span class="welcome-stem stem-d"></span></div><div class="eyebrow">YOUR ARCHIVE, CONNECTED</div><h2>Start with a person.</h2><p>Choose a local GEDCOM file to open its family relationships in this tab.</p><label class="button button-primary welcome-button" for="gedcomInput"><span class="button-plus" aria-hidden="true">+</span> Open GEDCOM</label><span class="welcome-note">Your file is read locally and never uploaded. Saved edits are written back to the file on this device.</span></div>';
    ensureCreateGedcomWelcomeAction();
    ensureDefaultWelcomeAction();
    elements.title.textContent = 'A family, in context.'; elements.subtitle.textContent = 'Open a GEDCOM to explore recorded relationships.';
    elements.graphSummary.textContent = 'NO TREE LOADED'; elements.generationLabel.textContent = 'FIVE GENERATIONS';
    state.zoom = 1; elements.canvas.style.zoom = '1'; elements.zoomLabel.textContent = '100%';
    renderRoster(); renderDetails();
    clearActiveSession();
  });

  elements.search.addEventListener('input', () => { state.searchText = elements.search.value; renderRoster(); });
  elements.showSiblings.addEventListener('change', () => {
    state.showSiblings = elements.showSiblings.checked;
    renderGraph();
  });
  const mediaTypeFilter = document.querySelector('#mediaLibraryTypeFilter');
  for (const [value, label] of mediaTypeOptions) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    mediaTypeFilter.append(option);
  }
  document.querySelector('#viewSwitch').addEventListener('change', (event) => {
    const mode = event.target.value;
    // Leaving the Favourites page is what restores the app shell, so it comes
    // first whatever the chosen view is.
    if (favouritesModeIsOn()) setFavouritesMode(false);
    if (mode === 'tree') {
      if (state.pedigreeMode) setPedigreeMode(false);
      if (state.mediaLibraryMode) setMediaLibraryMode(false);
      if (state.reportsMode) setReportsMode(false);
      if (state.mapMode) setMapMode(false);
    } else if (mode === 'map') {
      if (state.pedigreeMode) setPedigreeMode(false);
      if (state.mediaLibraryMode) setMediaLibraryMode(false);
      if (state.reportsMode) setReportsMode(false);
      setMapMode(true);
    } else if (mode === 'pedigree') {
      if (state.mapMode) setMapMode(false);
      if (state.mediaLibraryMode) setMediaLibraryMode(false);
      if (state.reportsMode) setReportsMode(false);
      setPedigreeMode(true);
    } else if (mode === 'reports') {
      if (state.mapMode) setMapMode(false);
      if (state.pedigreeMode) setPedigreeMode(false);
      if (state.mediaLibraryMode) setMediaLibraryMode(false);
      setReportsMode(true);
    } else if (mode === 'media') {
      if (state.mapMode) setMapMode(false);
      if (state.pedigreeMode) setPedigreeMode(false);
      if (state.reportsMode) setReportsMode(false);
      setMediaLibraryMode(true);
    } else if (mode === 'favourites') {
      if (state.mapMode) setMapMode(false);
      if (state.pedigreeMode) setPedigreeMode(false);
      if (state.reportsMode) setReportsMode(false);
      if (state.mediaLibraryMode) setMediaLibraryMode(false);
      setFavouritesMode(true);
    }
  });
  elements.mapViewButton.addEventListener('click', () => {
    if (state.mediaLibraryMode) setMediaLibraryMode(false);
    if (state.reportsMode) setReportsMode(false);
    setMapMode(!state.mapMode);
  });
  elements.reportsButton.addEventListener('click', () => setReportsMode(!state.reportsMode));
  elements.mediaLibraryButton.addEventListener('click', () => setMediaLibraryMode(!state.mediaLibraryMode));
  document.querySelector('#mediaLibraryMenuButton').addEventListener('click', () => setMediaLibraryMode(true));
  document.querySelector('#birthCountrySearch').addEventListener('input', renderBirthCountryList);
  document.querySelector('#birthCountryList').addEventListener('input', (event) => {
    const input = event.target.closest('input[data-birth-country-person]');
    if (input) applyBirthCountryInput(input);
  });
  document.querySelector('#birthCountryList').addEventListener('click', (event) => {
    const accept = event.target.closest('button[data-accept-country]');
    if (accept) {
      const row = accept.closest('.birth-country-row');
      const input = row.querySelector('input[data-birth-country-person]');
      input.value = appendCountryToPlace(input.dataset.original, accept.dataset.acceptCountry);
      applyBirthCountryInput(input);
      renderBirthCountrySuggestionCell(row);
      return;
    }
    const button = event.target.closest('button[data-birth-country-open]');
    if (!button || !closeBirthCountryDialog()) return;
    if (state.mediaLibraryMode) setMediaLibraryMode(false);
    if (state.reportsMode) setReportsMode(false);
    if (state.mapMode) setMapMode(false);
    setFocus(button.dataset.birthCountryOpen);
  });
  document.querySelector('#birthCountryForm').addEventListener('submit', (event) => {
    event.preventDefault();
    saveBirthCountries();
  });
  document.querySelector('#closeBirthCountries').addEventListener('click', closeBirthCountryDialog);
  document.querySelector('#duplicateThreshold').addEventListener('input', (event) => {
    document.querySelector('#duplicateThresholdLabel').textContent = event.target.value;
    renderDuplicateFinder();
  });
  document.querySelector('#duplicateFinderList').addEventListener('change', (event) => {
    if (event.target.dataset.duplicateDelete !== undefined) {
      // One choice per pair: selecting one record clears the other radio of that pair.
      const card = event.target.closest('.duplicate-pair');
      for (const other of card.querySelectorAll('input[data-duplicate-delete]')) {
        if (other !== event.target) other.checked = false;
      }
      card.classList.toggle('is-selected', event.target.checked);
      updateDuplicateSelected();
    }
  });
  document.querySelector('#deleteDuplicatesButton').addEventListener('click', () => {
    const checkboxes = document.querySelectorAll('#duplicateFinderList input[data-duplicate-delete]:checked');
    const idsToDelete = new Set();
    for (const cb of checkboxes) idsToDelete.add(cb.dataset.duplicateDelete);
    const merges = [...document.querySelectorAll('#duplicateFinderList input[data-duplicate-merge-source]:checked')]
      .map((box) => ({ source: box.dataset.duplicateMergeSource, keeper: box.dataset.duplicateMergeKeeper }))
      .filter(({ source }) => idsToDelete.has(source));
    if (!idsToDelete.size) return;
    // Check no one would be the last person
    if (state.people.size - idsToDelete.size < 1) {
      showToast('Cannot delete the last person in the tree.');
      return;
    }
    // Show confirmation naming the chosen records and what deletion removes
    const dialog = document.querySelector('#duplicateFinderDialog');
    const details = [...idsToDelete].map((id) => {
      const plan = planPersonDeletion(id);
      if (!plan) return `@${id}@`;
      const extras = [
        plan.events ? `${plan.events} life event${plan.events === 1 ? '' : 's'}` : '',
        plan.removedFamilyIds.length ? `${plan.removedFamilyIds.length} family record${plan.removedFamilyIds.length === 1 ? '' : 's'}` : ''
      ].filter(Boolean).join(', ');
      return `${plan.name}${extras ? ` (${extras})` : ''}`;
    });
    const confirmP = document.createElement('p');
    confirmP.id = 'duplicateDeleteConfirm';
    confirmP.className = 'duplicate-delete-confirm';
    confirmP.append(document.createTextNode(
      `${merges.length ? `First merge ${merges.map(({ source, keeper }) => {
        const from = state.people.get(source)?.name || `@${source}@`;
        const into = state.people.get(keeper)?.name || `@${keeper}@`;
        return `${from} into ${into}`;
      }).join(', ')}. ` : ''}Delete ${details.join('; ')}? Their events, links to relatives and any note records used only by them are removed too. Relatives, sources and media files are kept. This cannot be undone.`
    ));
    dialog.querySelector('.dialog-panel').prepend(confirmP);
    // Re-render delete button to trigger confirmation
    const deleteBtn = document.querySelector('#deleteDuplicatesButton');
    if (!deleteBtn.dataset.confirm) {
      deleteBtn.dataset.confirm = 'pending';
      deleteBtn.textContent = `Confirm delete ${idsToDelete.size} person${idsToDelete.size > 1 ? 's' : ''}`;
      return;
    }
    deleteBtn.dataset.confirm = '';
    // Proceed: merge first (so nothing is lost), then delete the leftovers.
    confirmP.remove();
    for (const { source, keeper } of merges) mergePersonIntoKeeper(keeper, source);
    for (const id of idsToDelete) {
      const plan = planPersonDeletion(id);
      if (plan) deletePersonRecord(plan);
    }
    closeDuplicateFinder();
    showToast(`Deleted ${idsToDelete.size} duplicate person${idsToDelete.size > 1 ? 's' : ''}.`);
  });
  document.querySelector('#closeDuplicateFinder').addEventListener('click', closeDuplicateFinder);
  // ---------- Colour theme ----------
  // The theme is a single data-theme attribute on <html>; styles.css holds the
  // palettes, so every component follows it. The choice is remembered in
  // localStorage and re-applied on every startup. Themes are chosen from the
  // Settings > Theme submenu.
  const themeStorageKey = 'kinship-atlas:theme';
  const themeColorMeta = () => document.querySelector('meta[name="color-scheme"]');
  const knownThemes = ['heritage', 'dark', 'parchment', 'forest', 'royal'];
  const darkThemes = new Set(['dark']);

  function applyTheme(theme, { remember = true } = {}) {
    if (!knownThemes.includes(theme)) theme = 'heritage';
    const dark = darkThemes.has(theme);
    document.documentElement.dataset.theme = theme;
    // Tell the browser so native controls, scrollbars and form widgets match.
    const meta = themeColorMeta();
    if (meta) meta.setAttribute('content', dark ? 'dark light' : 'light dark');
    syncThemeMenu();
    if (remember) {
      try { localStorage.setItem(themeStorageKey, theme); } catch { }
    }
    // Redraw the pedigree so its connector colours and card surfaces follow the theme.
    if (state.pedigreeMode) renderPedigreeView();
  }

  function preferredTheme() {
    try {
      const saved = localStorage.getItem(themeStorageKey);
      if (knownThemes.includes(saved)) return saved;
      // Older installs only stored light/dark; a removed theme falls back too.
      if (saved === 'light') return 'heritage';
      if (saved === 'dark') return 'dark';
      if (saved === 'atlas-dark') return 'dark';
    } catch { }
    return window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'heritage';
  }

  function syncThemeMenu() {
    const current = document.documentElement.dataset.theme || 'heritage';
    for (const option of document.querySelectorAll('#themePanel .theme-option')) {
      option.setAttribute('aria-checked', String(option.dataset.themeChoice === current));
    }
  }

  const themeMenuButton = document.querySelector('#themeMenuButton');
  const themePanel = document.querySelector('#themePanel');
  function setThemeSubmenuOpen(open) {
    themePanel.hidden = !open;
    themeMenuButton.setAttribute('aria-expanded', String(open));
  }
  themeMenuButton.addEventListener('click', () => setThemeSubmenuOpen(themePanel.hidden));
  document.addEventListener('click', (event) => {
    if (!event.target.closest('#themeSubmenu')) setThemeSubmenuOpen(false);
  });
  for (const option of document.querySelectorAll('#themePanel .theme-option')) {
    option.addEventListener('click', () => {
      applyTheme(option.dataset.themeChoice);
      setThemeSubmenuOpen(false);
    });
  }

  // ---------- Custom theme (colour pickers + top banner image) ----------
  // Each picker sets one CSS custom property on :root; the banner image is read
  // with FileReader into a data URL so it survives without server storage.
  // Everything is remembered in localStorage and re-applied on startup.
  const customThemeStorageKey = 'kinship-atlas:custom-theme';
  const customThemeVariables = {
    customThemeInk: '--ink', customThemePaper: '--paper', customThemeGreen: '--green',
    customThemeCoral: '--coral', customThemeBlue: '--blue', customThemeGold: '--gold'
  };
  const customThemeMenuButton = document.querySelector('#customThemeMenuButton');
  const customThemePanel = document.querySelector('#customThemePanel');
  function setCustomThemeSubmenuOpen(open) {
    customThemePanel.hidden = !open;
    customThemeMenuButton.setAttribute('aria-expanded', String(open));
  }
  customThemeMenuButton.addEventListener('click', () => setCustomThemeSubmenuOpen(customThemePanel.hidden));
  document.addEventListener('click', (event) => {
    if (!event.target.closest('#customThemePanel') && event.target !== customThemeMenuButton
      && !event.target.closest('#customThemeMenuButton')) setCustomThemeSubmenuOpen(false);
  });
  function applyCustomTheme(custom, { remember = true } = {}) {
    if (!custom || typeof custom !== 'object') return;
    for (const [inputId, variable] of Object.entries(customThemeVariables)) {
      const value = typeof custom[inputId] === 'string' && /^#[0-9a-f]{6}$/i.test(custom[inputId]) ? custom[inputId] : '';
      document.getElementById(inputId).value = value || document.getElementById(inputId).defaultValue;
      document.documentElement.style.setProperty(variable, value || '');
    }
    const banner = typeof custom.banner === 'string' && custom.banner.startsWith('data:image/') ? custom.banner : '';
    const topbar = document.querySelector('.topbar');
    if (banner) {
      document.documentElement.style.setProperty('--topbar-banner', `url("${banner}")`);
      topbar?.classList.add('custom-banner');
    } else {
      document.documentElement.style.removeProperty('--topbar-banner');
      topbar?.classList.remove('custom-banner');
    }
    if (remember) {
      try { localStorage.setItem(customThemeStorageKey, JSON.stringify(custom)); } catch { }
    }
  }
  function currentCustomTheme() {
    const custom = {};
    for (const inputId of Object.keys(customThemeVariables)) custom[inputId] = document.getElementById(inputId).value;
    const banner = document.documentElement.style.getPropertyValue('--topbar-banner').trim();
    const match = banner.match(/^url\("(.+)"\)$/);
    if (match) custom.banner = match[1];
    return custom;
  }
  for (const inputId of Object.keys(customThemeVariables)) {
    document.getElementById(inputId).addEventListener('input', (event) => {
      const custom = currentCustomTheme();
      custom[inputId] = event.target.value;
      applyCustomTheme(custom);
    });
  }
  document.querySelector('#customThemeBannerInput').addEventListener('change', (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const custom = currentCustomTheme();
      custom.banner = String(reader.result || '');
      applyCustomTheme(custom);
    };
    reader.readAsDataURL(file);
  });
  document.querySelector('#customThemeBannerClear').addEventListener('click', () => {
    const custom = currentCustomTheme();
    delete custom.banner;
    applyCustomTheme(custom);
  });
  document.querySelector('#customThemeReset').addEventListener('click', () => {
    try { localStorage.removeItem(customThemeStorageKey); } catch { }
    for (const inputId of Object.keys(customThemeVariables)) {
      document.getElementById(inputId).value = document.getElementById(inputId).defaultValue;
      document.documentElement.style.removeProperty(customThemeVariables[inputId]);
    }
    document.documentElement.style.removeProperty('--topbar-banner');
    document.querySelector('.topbar')?.classList.remove('custom-banner');
    applyTheme('heritage');
  });
  try {
    const savedCustom = JSON.parse(localStorage.getItem(customThemeStorageKey) || 'null');
    if (savedCustom) applyCustomTheme(savedCustom, { remember: false });
  } catch { }

  // Tree Maintenance opens through its own delegated handler in module 19, which
  // closes the menu itself; a second listener here would close it twice.
  document.querySelector('#gazetteerTopMenuButton').addEventListener('click', () => setSettingsOpen(false));

  document.querySelector('#duplicateRelationSelectAll').addEventListener('change', (event) => {
    const checked = event.target.checked;
    for (const box of document.querySelectorAll('#duplicateRelationList input[data-relation-delete]')) box.checked = checked;
    updateDuplicateRelationSelected();
  });
  document.querySelector('#duplicateRelationList').addEventListener('change', () => {
    const boxes = [...document.querySelectorAll('#duplicateRelationList input[data-relation-delete]')];
    document.querySelector('#duplicateRelationSelectAll').checked = boxes.length > 0 && boxes.every((box) => box.checked);
    updateDuplicateRelationSelected();
  });
  document.querySelector('#deleteDuplicateRelationsButton').addEventListener('click', () => {
    const deleteButton = document.querySelector('#deleteDuplicateRelationsButton');
    const dialog = document.querySelector('#duplicateRelationDialog');
    const chosen = [...document.querySelectorAll('#duplicateRelationList input[data-relation-delete]:checked')]
      .map((box) => latestRelationFindings[Number(box.dataset.relationDelete)]).filter(Boolean);
    if (!chosen.length) return;
    const confirmP = document.createElement('p');
    confirmP.id = 'duplicateRelationConfirm';
    confirmP.className = 'duplicate-delete-confirm';
    confirmP.append(document.createTextNode(
      `Delete ${chosen.length} duplicate link${chosen.length > 1 ? 's' : ''}? At least one identical connection stays in place for every person involved, and sources, media and life events are untouched. This cannot be undone.`
    ));
    dialog.querySelector('.dialog-panel').prepend(confirmP);
    if (!deleteButton.dataset.confirm) {
      deleteButton.dataset.confirm = 'pending';
      deleteButton.textContent = `Confirm delete ${chosen.length} duplicate link${chosen.length > 1 ? 's' : ''}`;
      return;
    }
    deleteButton.dataset.confirm = '';
    confirmP.remove();
    const removed = deleteDuplicateRelationship(chosen);
    closeDuplicateRelationFinder();
    showToast(removed ? `Deleted ${chosen.length} duplicate link${chosen.length > 1 ? 's' : ''}.` : 'No duplicate links could be removed; the tree may already be fixed.');
  });
  document.querySelector('#closeDuplicateRelations').addEventListener('click', closeDuplicateRelationFinder);
  document.querySelector('#geonamesLookup').addEventListener('click', runGeonamesLookup);
  document.querySelector('#geonamesUsername').addEventListener('input', syncGeonamesControls);
  document.querySelector('#geonamesConsent').addEventListener('change', syncGeonamesControls);
  document.querySelector('#geonamesUsername').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (!document.querySelector('#geonamesLookup').disabled) runGeonamesLookup();
  });
  document.querySelector('#birthCountryDialog').addEventListener('close', () => state.geonamesLookup?.abort());
  document.querySelector('#birthCountryDialog').addEventListener('cancel', (event) => {
    event.preventDefault();
    closeBirthCountryDialog();
  });
  document.querySelector('#mediaLibraryBackButton').addEventListener('click', () => setMediaLibraryMode(false));
  document.querySelector('#mediaLibrarySearch').addEventListener('input', () => {
    clearTimeout(state.mediaLibrarySearchDebounce);
    state.mediaLibraryPage = 0;
    state.mediaLibrarySearchDebounce = setTimeout(renderMediaLibrary, 150);
  });
  document.querySelector('#mediaLibraryTypeFilter').addEventListener('change', () => {
    state.mediaLibraryPage = 0;
    renderMediaLibrary();
  });
  const mediaFileKindFilter = document.querySelector('#mediaLibraryFileKindFilter');
  if (mediaFileKindFilter) {
    mediaFileKindFilter.addEventListener('change', () => {
      state.mediaLibraryPage = 0;
      renderMediaLibrary();
    });
  }
  document.querySelector('#mediaLibrarySort').addEventListener('change', (event) => {
    state.mediaLibrarySort = event.target.value || 'name-asc';
    state.mediaLibraryPage = 0;
    renderMediaLibrary();
  });
  for (const button of elements.mediaLibraryView.querySelectorAll('[data-media-page]')) {
    button.addEventListener('click', () => changeMediaLibraryPage(Number(button.dataset.mediaPage)));
  }
  // Bulk and face features need the media library elements to exist on the page
  // before the app wires handlers to them.
  for (const [value, label] of mediaTypeOptions) {
    if (!value) continue;
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    document.querySelector('#mediaLibraryBulkType').append(option);
  }
  document.querySelector('#mediaLibraryBulkType').addEventListener('change', () => {
    document.querySelector('#mediaLibraryBulkApplyButton').disabled = !state.mediaLibrarySelected.size || !document.querySelector('#mediaLibraryBulkType').value;
  });
  document.querySelector('#mediaLibraryBulkApplyButton').addEventListener('click', () => {
    const entries = visibleMediaLibraryEntries().filter((entry) => state.mediaLibrarySelected.has(entry.key));
    const applied = applyBulkMediaClassification(entries, document.querySelector('#mediaLibraryBulkType').value);
    if (applied) showToast(`Updated the classification of ${applied} item${applied === 1 ? '' : 's'}.`);
  });
  document.querySelector('#mediaLibrarySelectAllButton').addEventListener('click', () => {
    // One button for both directions: when everything visible is already
    // selected, clicking clears; otherwise it selects.
    const entries = visibleMediaLibraryEntries();
    const allSelected = entries.length > 0 && entries.every((entry) => state.mediaLibrarySelected.has(entry.key));
    if (allSelected) {
      for (const entry of entries) state.mediaLibrarySelected.delete(entry.key);
    } else {
      for (const entry of entries) state.mediaLibrarySelected.add(entry.key);
    }
    const button = document.querySelector('#mediaLibrarySelectAllButton');
    button.dataset.pressed = String(!allSelected);
    setButtonContent(button, 'list', 'Select/Deselect all');
    renderMediaLibrary();
  });
  document.querySelector('#mediaLibraryClearSelectionButton').addEventListener('click', () => {
    state.mediaLibrarySelected.clear();
    renderMediaLibrary();
  });
  document.querySelector('#mediaLibraryScanButton').addEventListener('click', () => { scanMediaFaces(); });
  document.querySelector('#mediaLibraryProfileReviewButton').addEventListener('click', openProfileImageReview);
  // Card and table are two views of the same filtered, sorted page of files.
  const viewStyleKey = 'kinship-atlas:media-library-view:v1';
  try { if (localStorage.getItem(viewStyleKey) === 'table') state.mediaLibraryView = 'table'; } catch { }
  syncMediaLibraryViewButtons();
  elements.mediaLibraryCardsButton.addEventListener('click', () => {
    setMediaLibraryView('cards');
    try { localStorage.setItem(viewStyleKey, 'cards'); } catch { }
    elements.mediaLibraryCardsButton.focus();
  });
  elements.mediaLibraryTableButton.addEventListener('click', () => {
    setMediaLibraryView('table');
    try { localStorage.setItem(viewStyleKey, 'table'); } catch { }
    elements.mediaLibraryTableButton.focus();
  });
  document.querySelector('#printReportsButton').addEventListener('click', printReports);
  elements.reportsContent.addEventListener('click', (event) => {
    const more = event.target.closest('[data-report-more]');
    if (more) {
      const rows = [...more.parentElement.querySelectorAll('.report-bar-row.is-extra')];
      const expand = rows.some((row) => row.hidden);
      rows.forEach((row) => { row.hidden = !expand; });
      more.textContent = expand ? 'Show fewer' : more.dataset.reportMore;
      return;
    }
    const link = event.target.closest('[data-report-person]');
    if (!link || !state.people.has(link.dataset.reportPerson)) return;
    setReportsMode(false);
    setFocus(link.dataset.reportPerson);
  });
  elements.birthCountryFilter.addEventListener('change', () => {
    state.directoryFilters.birthCountry = elements.birthCountryFilter.value;
    renderRoster();
  });
  elements.deathCountryFilter.addEventListener('change', () => {
    state.directoryFilters.deathCountry = elements.deathCountryFilter.value;
    renderRoster();
  });
  elements.occupationTypeFilter.addEventListener('change', () => {
    state.directoryFilters.occupationType = elements.occupationTypeFilter.value;
    renderRoster();
  });
  elements.birthYearMin.addEventListener('input', () => handleYearFilterInput('birth', 'min'));
  elements.birthYearMax.addEventListener('input', () => handleYearFilterInput('birth', 'max'));
  elements.deathYearMin.addEventListener('input', () => handleYearFilterInput('death', 'min'));
  elements.deathYearMax.addEventListener('input', () => handleYearFilterInput('death', 'max'));
  elements.peopleList.addEventListener('change', (event) => {
    const check = event.target.closest('input[data-surname-filter]');
    if (!check) return;
    if (check.checked) state.surnameFilter.add(check.dataset.surnameFilter);
    else state.surnameFilter.delete(check.dataset.surnameFilter);
    renderRoster();
  });
  elements.clearSurnameFilter.addEventListener('click', () => {
    state.surnameFilter.clear();
    renderRoster();
  });
  elements.peopleList.addEventListener('click', (event) => {
    const groupToggle = event.target.closest('button[data-surname-toggle]');
    if (groupToggle) {
      const surname = groupToggle.dataset.surnameToggle;
      if (state.expandedSurnames.has(surname)) state.expandedSurnames.delete(surname);
      else state.expandedSurnames.add(surname);
      renderRoster();
      return;
    }
    const button = event.target.closest('button[data-person-id]');
    if (button) setFocus(button.dataset.personId);
  });
  elements.canvas.addEventListener('click', (event) => {
    if (event.target.closest('button[data-open-default]')) {
      openDefaultTree(true);
      return;
    }
    if (event.target.closest('button[data-create-gedcom]')) {
      showNewGedcomNotice();
      elements.newGedcomDialog.showModal();
      return;
    }
    const shiftButton = event.target.closest('button[data-tree-shift]');
    if (shiftButton) {
      setFocus(shiftButton.dataset.personId);
      return;
    }
    const personButton = event.target.closest('.person-card[data-person-id]');
    if (personButton) setFocus(personButton.dataset.personId);
  });
  elements.details.addEventListener('click', (event) => {
    const summaryEditButton = event.target.closest('button[data-edit-person-summary]');
    if (summaryEditButton) {
      const person = state.people.get(summaryEditButton.dataset.editPersonSummary);
      if (person) openPersonSummaryEditor(person);
      return;
    }
    const primaryPersonButton = event.target.closest('button[data-primary-person]');
    if (primaryPersonButton) {
      togglePrimaryPerson(primaryPersonButton.dataset.primaryPerson);
      return;
    }
    if (event.target.closest('button[data-print-person]')) {
      printSection('person');
      return;
    }
    if (event.target.closest('button[data-save-gedcom]')) {
      saveGedcomFile({ interactive: true });
      return;
    }
    const deletePersonButton = event.target.closest('button[data-delete-person]');
    if (deletePersonButton) {
      openPersonDeleteDialog(deletePersonButton.dataset.deletePerson);
      return;
    }
    if (event.target.closest('button[data-change-card-image]')) {
      showCardImageChoices();
      return;
    }
    const chooseHero = event.target.closest('[data-choose-hero-image]');
    if (chooseHero) {
      openHeroImageChooser(chooseHero.dataset.chooseHeroImage);
      return;
    }
    const editButton = event.target.closest('button[data-add-life-event]');
    if (editButton) {
      const person = state.people.get(editButton.dataset.addLifeEvent);
      if (person) openLifeEventEditor(person, null);
      return;
    }
    if (event.target.closest('.event-media a, .event-media button')) return;
    const eventItem = event.target.closest('.event-item[data-event-ordinal], .event-item[data-family-id]');
    if (eventItem) {
      const person = state.people.get(state.selectedId);
      const lifeEvent = eventItem.dataset.familyId
        ? marriageEventsFor(person).find((entry) => entry.familyId === eventItem.dataset.familyId && entry.type === eventItem.dataset.familyEvent)
        : person?.events.find((entry) => entry.ordinal === Number(eventItem.dataset.eventOrdinal));
      if (lifeEvent) openLifeEventEditor(person, lifeEvent);
      return;
    }
    const addRelationButton = event.target.closest('button[data-add-relation]');
    if (addRelationButton && state.people.has(state.selectedId)) {
      openRelativeEditor(addRelationButton.dataset.addRelation,
        addRelationButton.dataset.parentRole, addRelationButton.dataset.parentFamilyId);
      return;
    }
    const editRelationButton = event.target.closest('button[data-edit-relationship]');
    if (editRelationButton) {
      openRelationshipEditor(editRelationButton.dataset.editRelationship, editRelationButton.dataset.familyId, editRelationButton.dataset.otherId);
      return;
    }
    const relativeButton = event.target.closest('button[data-add-relative]');
    if (relativeButton) {
      state.selectedId = relativeButton.dataset.addRelative;
      openRelativeEditor();
      return;
    }
    const addButton = event.target.closest('button[data-add-media-for]');
    if (addButton) {
      state.pendingPortraitReplacement = null;
      state.pendingUploadPersonId = addButton.dataset.addMediaFor;
      elements.mediaUploadInput.accept = 'image/*,.pdf,application/pdf';
      elements.mediaUploadInput.click();
      return;
    }
    const researchButton = event.target.closest('button[data-public-records-search]');
    if (researchButton) {
      const person = state.people.get(researchButton.dataset.publicRecordsSearch);
      if (!person) return;
      openPublicRecordsDialog(person);
      return;
    }
    const primaryButton = event.target.closest('button[data-primary-media]');
    if (primaryButton) {
      state.primaryMedia.set(primaryButton.dataset.personId, primaryButton.dataset.primaryMedia);
      render();
      const saved = savePrimaryMedia();
      showToast(saved ? 'Primary card image saved for this tree.' : 'Primary image selected for this tab; browser storage is unavailable.');
      return;
    }
    const unlinkButton = event.target.closest('button[data-unlink-media]');
    if (unlinkButton) {
      pendingUnlink = { personId: unlinkButton.dataset.personId, path: unlinkButton.dataset.unlinkMedia };
      document.querySelector('#unlinkMediaDialog').showModal();
      return;
    }
    const revealButton = event.target.closest('button[data-reveal-media]');
    if (revealButton) {
      revealMediaInExplorer(revealButton.dataset.revealMedia, event.shiftKey);
      return;
    }
    const openFolderButton = event.target.closest('button[data-open-media-folder-for]');
    if (openFolderButton) {
      openPersonMediaFolderInExplorer(openFolderButton.dataset.openMediaFolderFor);
      return;
    }
    const button = event.target.closest('button[data-person-id]');
    if (button) setFocus(button.dataset.personId);
  });
  elements.mediaUploadInput.addEventListener('change', (event) => {
    saveUploadedMedia([...(event.target.files || [])]).catch((error) => {
      console.error('The media upload stopped unexpectedly.', error);
      showToast('The media files could not be saved.');
    });
    elements.mediaUploadInput.accept = 'image/*,.pdf,application/pdf';
  });
  elements.mediaUploadInput.addEventListener('cancel', () => {
    state.pendingUploadPersonId = null;
    state.pendingPortraitReplacement = null;
    elements.mediaUploadInput.accept = 'image/*,.pdf,application/pdf';
  });
  elements.primaryHomeButton.addEventListener('click', () => {
    showPrimaryPersonRelationshipMap();
  });
  // The brand mark / heading in the top-left navigates back to the welcome
  // screen: no person selected, showing the tree welcome (or start screen when
  // no tree is open).
  document.querySelector('.brand').addEventListener('click', (event) => {
    event.preventDefault();
    if (state.fileName) showTreeWelcome();
  });
  elements.addGedcomField.addEventListener('click', () => appendGedcomFieldRow());
  elements.personFieldsEditor.addEventListener('click', (event) => {
    const removeButton = event.target.closest('.gedcom-field-remove');
    if (removeButton) removeButton.closest('.gedcom-field-row').remove();
  });
  elements.personEditorForm.addEventListener('submit', (event) => {
    event.preventDefault();
    savePersonFields();
  });
  elements.personSummaryForm.addEventListener('submit', (event) => {
    event.preventDefault();
    savePersonSummary();
  });
  elements.personSummaryBirthDate.addEventListener('input', () => {
    elements.personSummaryBirthDatePicker.value = datePickerValue(elements.personSummaryBirthDate.value);
  });
  for (const id of ['newGedcomBirthDate', 'relativeBirthDate', 'relativeDeathDate']) {
    const input = document.getElementById(id);
    const picker = document.getElementById(`${id}Picker`);
    input.addEventListener('input', () => { picker.value = datePickerValue(input.value); });
    picker.addEventListener('change', () => {
      if (picker.value) input.value = formatGedcomDate(picker.value);
    });
    input.form.addEventListener('reset', () => { picker.value = ''; });
  }
  elements.personSummaryBirthDatePicker.addEventListener('change', () => {
    if (elements.personSummaryBirthDatePicker.value) {
      elements.personSummaryBirthDate.value = formatGedcomDate(elements.personSummaryBirthDatePicker.value);
    }
  });
  elements.personSummaryDeathDate.addEventListener('input', () => {
    elements.personSummaryDeathDatePicker.value = datePickerValue(elements.personSummaryDeathDate.value);
  });
  elements.personSummaryDeathDatePicker.addEventListener('change', () => {
    if (elements.personSummaryDeathDatePicker.value) {
      elements.personSummaryDeathDate.value = formatGedcomDate(elements.personSummaryDeathDatePicker.value);
    }
  });
  elements.personSummaryDialog.addEventListener('close', () => {
    state.pendingPersonSummaryId = null;
  });
  const lifeEvent = lifeEventFields();
  lifeEvent.type.addEventListener('change', () => {
    const config = lifeEventTypes.find((entry) => entry.key === lifeEvent.type.value) || lifeEventTypes[0];
    state.pendingLifeEvent.config = config;
    applyLifeEventConfig(config);
  });
  lifeEvent.spouse.addEventListener('change', syncNewSpouseFields);
  lifeEvent.date.addEventListener('input', () => { lifeEvent.picker.value = datePickerValue(lifeEvent.date.value); });
  lifeEvent.picker.addEventListener('change', () => {
    if (lifeEvent.picker.value) lifeEvent.date.value = formatGedcomDate(lifeEvent.picker.value);
  });
  document.querySelector('#lifeEventForm').addEventListener('submit', (event) => {
    event.preventDefault();
    submitLifeEvent();
  });
  lifeEvent.mediaAdd.addEventListener('click', () => lifeEvent.mediaInput.click());
  document.querySelector('#lifeEventLinkMedia').addEventListener('click', () => {
    const pending = state.pendingLifeEvent;
    const path = document.querySelector('#lifeEventExistingMedia').value;
    if (!pending || !availableLifeEventMedia(pending).includes(path)) {
      lifeEvent.error.textContent = 'Select media already attached to this person.';
      lifeEvent.error.hidden = false;
      return;
    }
    pending.linkedMedia.push(path);
    renderLifeEventMedia();
  });
  lifeEvent.mediaList.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-remove-linked-media]');
    if (!button || !state.pendingLifeEvent) return;
    state.pendingLifeEvent.linkedMedia.splice(Number(button.dataset.removeLinkedMedia), 1);
    renderLifeEventMedia();
  });
  lifeEvent.sourceAdd.addEventListener('click', () => addLifeEventSourceRow().querySelector('select').focus());
  document.querySelector('#personDeleteContinue').addEventListener('click', () => {
    const plan = pendingPersonDelete;
    document.querySelector('#personDeleteDialog').close();
    if (!plan) return;
    pendingPersonDelete = plan;
    document.querySelector('#personDeleteConfirmName').textContent = plan.name;
    const saveNote = gedcomSaveTarget() === 'primary'
      ? 'The change is saved to the GEDCOM file straight away; the previous version is kept in Primary GEDCOM\\Backups.'
      : 'The change is saved to the GEDCOM file straight away.';
    document.querySelector('#personDeleteConfirmText').textContent =
      `${plan.name} and all of their links will be permanently removed from ${state.fileName}. This cannot be undone in Kinship Atlas. ${saveNote}`;
    showModalFocused(document.querySelector('#personDeleteConfirmDialog'));
  });
  document.querySelector('#confirmPersonDelete').addEventListener('click', () => {
    const plan = pendingPersonDelete;
    pendingPersonDelete = null;
    document.querySelector('#personDeleteConfirmDialog').close();
    if (!plan || !state.people.has(plan.personId)) return;
    // Re-plan in case the tree changed while the prompts were open.
    const current = planPersonDeletion(plan.personId);
    if (!current) return;
    const { removedLinks } = deletePersonRecord(current);
    const familyNote = current.removedFamilyIds.length
      ? ` ${current.removedFamilyIds.length} family record${current.removedFamilyIds.length === 1 ? ' was' : 's were'} removed.` : '';
    showToast(`${current.name} was deleted and ${removedLinks} link${removedLinks === 1 ? '' : 's'} to them removed.${familyNote}`);
  });
  document.querySelector('#personDeleteConfirmDialog').addEventListener('close', () => { pendingPersonDelete = null; });
  document.querySelector('#personDeleteDialog').addEventListener('close', () => {
    if (!document.querySelector('#personDeleteConfirmDialog').open) pendingPersonDelete = null;
  });
  document.querySelector('#eventMediaUnlink').addEventListener('click', () => {
    const pending = pendingEventMediaDelete;
    document.querySelector('#eventMediaRemoveDialog').close();
    if (!pending || pending.eventState !== state.pendingLifeEvent) return;
    const message = unlinkEventMedia(pending.path)
      ? `"${pending.name}" was delinked from this event. The file is still in the media folder.`
      : `"${pending.name}" could not be delinked. The event may have changed; close and reopen it.`;
    setLifeEventMediaNotice(message);
    showToast(message);
    lifeEvent.mediaAdd.focus();
  });
  document.querySelector('#eventMediaDeleteFile').addEventListener('click', () => {
    const pending = pendingEventMediaDelete;
    document.querySelector('#eventMediaRemoveDialog').close();
    if (!pending || pending.eventState !== state.pendingLifeEvent) return;
    const file = resolveMediaFile(pending.path);
    const usage = file ? mediaFileUsage(file) : { people: 0, familyEvents: 0 };
    const linkedTo = [
      usage.people && `${usage.people} ${usage.people === 1 ? 'person' : 'people'}`,
      usage.familyEvents && `${usage.familyEvents} family event${usage.familyEvents === 1 ? '' : 's'}`
    ].filter(Boolean).join(' and ');
    document.querySelector('#eventMediaDeleteConfirmName').textContent = pending.name;
    document.querySelector('#eventMediaDeleteConfirmText').textContent =
      `This file will be deleted from the media folder and cannot be recovered from Kinship Atlas.${linkedTo ? ` It is linked to ${linkedTo} in this tree; all of those links will be removed.` : ''}`;
    showModalFocused(document.querySelector('#eventMediaDeleteConfirmDialog'));
  });
  document.querySelector('#confirmEventMediaDelete').addEventListener('click', async () => {
    const pending = pendingEventMediaDelete;
    const confirmButton = document.querySelector('#confirmEventMediaDelete');
    if (!pending || pending.eventState !== state.pendingLifeEvent || confirmButton.disabled) return;
    confirmButton.disabled = true;
    try {
      const result = await deleteMediaFileEverywhere(pending.path, pending.eventState.personId);
      if (state.pendingLifeEvent === pending.eventState) pending.eventState.existingMedia = currentPendingEventMedia(pending.eventState);
      const message = `"${result.name}" was deleted from the media folder and ${result.removedLinks} link${result.removedLinks === 1 ? ' was' : 's were'} removed.`;
      setLifeEventMediaNotice(message);
      showToast(message);
    } catch (error) {
      const message = `"${pending.name}" could not be deleted. ${error?.message || ''}`.trim();
      setLifeEventMediaNotice(message);
      showToast(message);
    } finally {
      confirmButton.disabled = false;
      pendingEventMediaDelete = null;
      document.querySelector('#eventMediaDeleteConfirmDialog').close();
      if (lifeEvent.dialog.open) lifeEvent.mediaAdd.focus();
    }
  });
  document.querySelector('#confirmMediaLibraryDelete').addEventListener('click', async () => {
    const pending = pendingMediaLibraryDelete;
    const button = document.querySelector('#confirmMediaLibraryDelete');
    if (!pending || button.disabled) return;
    button.disabled = true;
    try {
      const result = await deleteMediaFileEverywhere(pending.path, pending.personId);
      state.mediaTypes.delete(pending.key);
      saveMediaTypes();
      if (state.mediaLibraryMode) renderMediaLibrary();
      showToast(`"${result.name}" was deleted and ${result.removedLinks} link${result.removedLinks === 1 ? ' was' : 's were'} removed.`);
    } catch (error) {
      showToast(`"${pending.name}" could not be deleted. ${error?.message || ''}`.trim());
    } finally {
      button.disabled = false;
      pendingMediaLibraryDelete = null;
      document.querySelector('#mediaLibraryDeleteDialog').close();
    }
  });
  document.querySelector('#mediaLibraryDeleteDialog').addEventListener('close', () => {
    if (!document.querySelector('#confirmMediaLibraryDelete').disabled) pendingMediaLibraryDelete = null;
  });
  // The close event is queued, so when "Delete the file permanently" was chosen the confirm prompt is already open.
  for (const id of ['eventMediaRemoveDialog', 'eventMediaDeleteConfirmDialog']) {
    const promptDialog = document.querySelector(`#${id}`);
    // Handled here because Chrome can otherwise close the life event dialog underneath, or neither.
    promptDialog.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (!document.querySelector('#confirmEventMediaDelete').disabled) promptDialog.close();
    });
  }
  document.querySelector('#eventMediaRemoveDialog').addEventListener('close', () => {
    if (!document.querySelector('#eventMediaDeleteConfirmDialog').open) pendingEventMediaDelete = null;
  });
  document.querySelector('#eventMediaDeleteConfirmDialog').addEventListener('close', () => {
    if (!document.querySelector('#confirmEventMediaDelete').disabled) pendingEventMediaDelete = null;
  });
  lifeEvent.mediaInput.addEventListener('change', () => {
    addLifeEventMediaFiles([...(lifeEvent.mediaInput.files || [])]);
    lifeEvent.mediaInput.value = '';
  });
  lifeEvent.mediaList.addEventListener('click', (event) => {
    const deleteButton = event.target.closest('button[data-delete-event-media]');
    if (deleteButton && state.pendingLifeEvent) {
      openEventMediaRemoveDialog(state.pendingLifeEvent.existingMedia[Number(deleteButton.dataset.deleteEventMedia)]);
      return;
    }
    const removeButton = event.target.closest('button[data-remove-new-media]');
    if (!removeButton || !state.pendingLifeEvent) return;
    state.pendingLifeEvent.newMedia.splice(Number(removeButton.dataset.removeNewMedia), 1);
    renderLifeEventMedia();
    lifeEvent.mediaAdd.focus();
  });
  lifeEvent.remove.addEventListener('click', () => {
    if (lifeEvent.remove.dataset.confirm !== 'true') {
      lifeEvent.remove.dataset.confirm = 'true';
      lifeEvent.remove.textContent = 'Click again to confirm delete';
      return;
    }
    saveLifeEvent(true).catch(() => {});
  });
  lifeEvent.dialog.addEventListener('close', () => {
    state.pendingLifeEvent = null;
    pendingEventMediaDelete = null;
    releaseLifeEventPreviewUrls();
    lifeEvent.mediaList.replaceChildren();
    delete lifeEvent.remove.dataset.confirm;
  });
  elements.details.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (event.target.closest?.('.event-media a, .event-media button')) return;
    const eventItem = event.target.closest?.('.event-item[data-event-ordinal], .event-item[data-family-id]');
    if (!eventItem) return;
    event.preventDefault();
    eventItem.click();
  });
  elements.personEditorDialog.addEventListener('close', () => {
    state.pendingEditPersonId = null;
  });
  elements.addRelativeForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!await createRelativeRecord() && document.querySelector('#relativeDuplicateWarning').hidden
      && document.querySelector('#relativeError').hidden) {
      showToast('Enter a given name and ensure a person record is selected.');
    }
  });
  elements.relativeType.addEventListener('change', () => {
    elements.relativeParentRoleField.hidden = elements.relativeType.value !== 'PARENT';
    syncRelativeEntryMode();
  });
  document.querySelector('#relativeMode').addEventListener('change', syncRelativeEntryMode);
  elements.relativeParentRole.addEventListener('change', syncRelativeEntryMode);
  document.querySelector('#relativeFamily').addEventListener('change', syncRelativeEntryMode);
  document.querySelector('#relativeSearch').addEventListener('input', syncExistingRelativeChoices);
  document.querySelector('#relationshipForm').addEventListener('submit', (event) => {
    event.preventDefault();
    saveRelationship();
  });
  document.querySelector('#relationshipDelete').addEventListener('click', () => {
    const pending = state.pendingRelationship;
    if (!pending) return;
    const parts = relationshipDialogParts();
    if (!pending.deleteArmed) {
      pending.deleteArmed = true;
      parts.deleteButton.textContent = 'Confirm delete';
      parts.deleteWarning.textContent = pending.kind === 'PARTNER'
        ? 'This removes the partnership link. If the couple have children, they stay linked to their other parent. No people or media are deleted.'
        : 'This removes only the link between these two people. No people or media are deleted.';
      parts.deleteWarning.hidden = false;
      return;
    }
    deleteRelationship();
  });
  document.querySelector('#relationshipDialog').addEventListener('close', () => {
    state.pendingRelationship = null;
  });
  elements.researchDialog.addEventListener('close', () => {
    state.pendingResearchPersonId = null;
  });
  // ESC is native to <dialog>; also wire the explicit close button and focus
  // the Search All button each time the dialog opens.
  document.querySelector('.public-records-close')?.addEventListener('click', () => {
    elements.researchDialog.close();
  });
  document.querySelector('#searchAllPublicRecords')?.addEventListener('click', () => {
    searchAllProviders();
  });
  document.querySelector('#publicRecordsProviders')?.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-provider-search]');
    if (button) searchOneProvider(button.dataset.providerSearch);
  });
  elements.researchDialog.addEventListener('open', () => {
    document.querySelector('#searchAllPublicRecords')?.focus();
  });
  elements.back.addEventListener('click', () => {
    if (state.historyIndex > 0) { state.historyIndex -= 1; state.selectedId = state.history[state.historyIndex]; render(); }
    elements.back.disabled = state.historyIndex <= 0; elements.forward.disabled = false;
  });
  elements.forward.addEventListener('click', () => {
    if (state.historyIndex < state.history.length - 1) { state.historyIndex += 1; state.selectedId = state.history[state.historyIndex]; render(); }
    elements.forward.disabled = state.historyIndex >= state.history.length - 1; elements.back.disabled = false;
  });
  elements.zoomIn.addEventListener('click', () => setZoom(state.zoom + 0.1));
  elements.zoomOut.addEventListener('click', () => setZoom(state.zoom - 0.1));
  elements.printMapButton.addEventListener('click', () => printSection(state.pedigreeMode ? 'pedigree' : 'map'));

  // A4 landscape with 12 mm margins leaves about 273 x 186 mm, i.e. roughly 1030 x 700 CSS px.
  const printPageWidth = 1030;
  const printPageHeight = 700;
  const mmToPx = 96 / 25.4;
  let printCleanup = null;

  // Measure the map heading, summary line and print footer at print width so the map gets only the height left on one page.
  // ---------------------------------------------------------------------------
  // 14. Map, print, defaults, about/help and startup wiring
  // ---------------------------------------------------------------------------

  function printMapHeightBudget() {
    const measure = (element, extraStyles = {}) => {
      if (!element) return 0;
      const clone = element.cloneNode(true);
      clone.removeAttribute('id');
      clone.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
      Object.assign(clone.style, { position: 'absolute', left: '-10000px', top: '0', visibility: 'hidden', width: `${printPageWidth}px`, ...extraStyles });
      [clone, ...clone.querySelectorAll('*')].forEach((node) => Object.assign(node.style, { whiteSpace: 'normal', overflow: 'visible', textOverflow: 'clip' }));
      element.parentNode.appendChild(clone);
      const height = clone.getBoundingClientRect().height;
      clone.remove();
      return height;
    };
    const heading = measure(document.querySelector('.main-heading .heading-copy')) + 9 * mmToPx;
    const summary = measure(elements.graphSummary || document.querySelector('#graphSummary'), { display: 'block' }) + 4 * mmToPx;
    const footer = measure(elements.printFooter, { display: 'block', fontSize: '7.5pt', lineHeight: '1.4' }) + 8 * mmToPx;
    const safety = 36;
    return Math.max(200, printPageHeight - heading - summary - footer - safety);
  }

  function setPrintPageOrientation(orientation) {
    let style = document.getElementById('printPageStyle');
    if (!orientation) {
      if (style) style.remove();
      return;
    }
    if (!style) {
      style = document.createElement('style');
      style.id = 'printPageStyle';
      document.head.appendChild(style);
    }
    style.textContent = `@page { size: A4 ${orientation}; margin: 12mm; }`;
  }

  function preparePrintMap() {
    const canvas = elements.canvas;
    const svg = canvas.querySelector('.connector-layer');
    const heightBudget = printMapHeightBudget();
    canvas.style.zoom = '1';
    canvas.style.minWidth = '0';
    canvas.style.minHeight = '0';
    if (svg) {
      svg.setAttribute('width', '0');
      svg.setAttribute('height', '0');
    }
    // Try each cards-per-row wrap width and keep the layout that can be printed largest on the landscape page.
    const widestCount = Math.max(1, ...[...canvas.querySelectorAll('.generation-nodes')].map((row) => row.children.length));
    const cardWidth = canvas.querySelector('.person-node')?.offsetWidth || 240;
    const rowWidth = (count) => count * cardWidth + Math.max(0, count - 1) * 11 + 8;
    const fitScale = (width) => {
      canvas.style.width = `${width}px`;
      return Math.min(1, printPageWidth / Math.max(width, canvas.scrollWidth), heightBudget / Math.max(1, canvas.scrollHeight));
    };
    let best = { width: printPageWidth, scale: fitScale(printPageWidth) };
    for (let count = widestCount; count >= 1; count -= 1) {
      const width = rowWidth(count);
      if (width <= printPageWidth) break;
      const scale = fitScale(width);
      if (scale > best.scale) best = { width, scale };
    }
    const scale = fitScale(best.width);
    if (svg) drawConnectors(svg, new Set([...canvas.querySelectorAll('.person-card')].map((card) => `${card.dataset.generation}|${card.dataset.personId}`)), state.selectedId, partnersOf(state.selectedId).map((item) => item.id));
    canvas.style.zoom = String(scale);
    return () => {
      canvas.style.width = '';
      canvas.style.minWidth = '';
      canvas.style.minHeight = '';
      if (svg) {
        svg.setAttribute('width', '0');
        svg.setAttribute('height', '0');
      }
      setZoom(state.zoom);
    };
  }

  function printSection(kind) {
    const person = state.people.get(state.selectedId);
    if (!person || (kind === 'map' && state.mapMode)) return;
    if (printCleanup) printCleanup();
    const printedOn = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
    const heading = kind === 'map' ? 'Relationship map' : kind === 'pedigree' ? 'Pedigree chart' : 'Person record';
    elements.printFooter.textContent = `${heading} · ${person.name} · ${state.fileName} · Printed ${printedOn} from Kinship Atlas · Private family research; may include living people.`;
    document.body.classList.add(kind === 'map' ? 'print-map' : kind === 'pedigree' ? 'print-pedigree' : 'print-person');
    setPrintPageOrientation(kind === 'person' ? null : 'landscape');
    // Print the light palette even when dark mode is on. Applied before the
    // print layout is measured so the scaling maths sees light-mode sizes.
    const restoreTheme = forcePrintLightTheme();
    const restore = kind === 'map' ? preparePrintMap() : kind === 'pedigree' ? preparePrintPedigree() : null;
    printCleanup = () => {
      printCleanup = null;
      window.removeEventListener('afterprint', printCleanup);
      document.body.classList.remove('print-map', 'print-person', 'print-pedigree');
      setPrintPageOrientation(null);
      elements.printFooter.textContent = '';
      if (restore) restore();
      restoreTheme();
    };
    window.addEventListener('afterprint', printCleanup);
    window.print();
  }

  // Fits the whole pedigree chart onto one landscape page: the on-screen fit
  // scaling is dropped and the flow is scaled to the printable width instead.
  function preparePrintPedigree() {
    const flow = document.querySelector('.pedigree-flow');
    const chart = document.querySelector('#pedigreeChart');
    if (!flow || !chart) return null;
    const view = document.querySelector('#pedigreeView');
    const heading = document.querySelector('.pedigree-heading');
    const mainHeading = document.querySelector('.main-heading');
    const previous = {
      flowZoom: flow.style.zoom,
      chartOverflow: chart.style.overflow,
      chartHeight: chart.style.height,
      viewOverflow: view ? view.style.overflow : '',
      viewHeight: view ? view.style.height : '',
      headingDisplay: heading ? heading.style.display : '',
      mainHeadingDisplay: mainHeading ? mainHeading.style.display : ''
    };
    // The on-screen headings duplicate the printed page title, so drop them and
    // give the chart the whole sheet. That is what keeps it to a single page.
    if (heading) heading.style.display = 'none';
    if (mainHeading) mainHeading.style.display = 'none';
    // Measure at natural size, then scale to fit both the printable width and
    // the height left on the page so the chart never spills onto a second sheet.
    flow.style.zoom = '1';
    const naturalWidth = flow.offsetWidth;
    const naturalHeight = flow.offsetHeight;
    // A4 landscape at 96dpi is ~1122 x 793 px; margins and the printed footer
    // leave less than that, so size against the real usable area.
    const usableWidth = 1030;
    const usableHeight = 600;
    const widthScale = naturalWidth > 0 ? usableWidth / naturalWidth : 1;
    const heightScale = naturalHeight > 0 ? usableHeight / naturalHeight : 1;
    const scale = Math.min(1, widthScale, heightScale);
    flow.style.zoom = String(scale);
    if (view) { view.style.overflow = 'visible'; view.style.height = 'auto'; }
    chart.style.overflow = 'visible';
    chart.style.height = 'auto';
    return () => {
      flow.style.zoom = previous.flowZoom;
      chart.style.overflow = previous.chartOverflow;
      chart.style.height = previous.chartHeight;
      if (view) { view.style.overflow = previous.viewOverflow; view.style.height = previous.viewHeight; }
      if (heading) heading.style.display = previous.headingDisplay;
      if (mainHeading) mainHeading.style.display = previous.mainHeadingDisplay;
    };
  }

  function setZoom(value) {
    // In pedigree view the same buttons scale the pedigree chart instead.
    if (state.pedigreeMode) {
      state.pedigreeZoom = Math.max(0.4, Math.min(1.6, Math.round(value * 10) / 10));
      elements.zoomLabel.textContent = `${Math.round(state.pedigreeZoom * 100)}%`;
      elements.zoomOut.disabled = state.pedigreeZoom <= 0.4;
      elements.zoomIn.disabled = state.pedigreeZoom >= 1.6;
      fitPedigreeFlow(document.querySelector('.pedigree-flow'), document.querySelector('#pedigreeChart'));
      return;
    }
    state.zoom = Math.max(0.65, Math.min(1.35, Math.round(value * 10) / 10));
    elements.canvas.style.zoom = String(state.zoom);
    elements.zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
    elements.zoomOut.disabled = state.zoom <= 0.65;
    elements.zoomIn.disabled = state.zoom >= 1.35;
    requestAnimationFrame(redrawGraphConnectors);
  }

  function redrawGraphConnectors() {
    if (state.mapMode || state.reportsMode || state.mediaLibraryMode) return;
    const svg = elements.canvas.querySelector('.connector-layer');
    if (svg) drawConnectors(svg, new Set([...elements.canvas.querySelectorAll('.person-card')].map((card) => `${card.dataset.generation}|${card.dataset.personId}`)), state.selectedId, partnersOf(state.selectedId).map((item) => item.id));
  }

  new ResizeObserver(() => requestAnimationFrame(() => {
    redrawGraphConnectors();
    // Keep the pedigree fitted to the centre panel as the window is resized.
    if (state.pedigreeMode) renderPedigreeView();
  })).observe(elements.viewport);
  document.addEventListener('keydown', (event) => {
    if (event.key === '/' && !event.target.matches('input, textarea')) {
      event.preventDefault();
      if (!elements.search.disabled) elements.search.focus();
    }
  });
  // Default tree: the file/folder handles live in IndexedDB (the only way a page can reopen them);
  // a readable copy of the names and paths is written to kinship-defaults.json.
  function openDefaultsDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('kinship-atlas-defaults', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('handles');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function defaultsStoreRequest(mode, action) {
    const database = await openDefaultsDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('handles', mode);
      const request = action(transaction.objectStore('handles'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  const readDefaultRecord = () => defaultsStoreRequest('readonly', (store) => store.get('default')).then((record) => record || null, () => null);
  const writeDefaultRecord = (record) => defaultsStoreRequest('readwrite', (store) => store.put(record, 'default'));
  const deleteDefaultRecord = () => defaultsStoreRequest('readwrite', (store) => store.delete('default'));

  const defaultsParts = () => ({
    dialog: document.querySelector('#defaultsDialog'),
    gedcomName: document.querySelector('#defaultsGedcomName'),
    gedcomPath: document.querySelector('#defaultsGedcomPath'),
    mediaName: document.querySelector('#defaultsMediaName'),
    mediaPath: document.querySelector('#defaultsMediaPath'),
    removeMedia: document.querySelector('#defaultsRemoveMedia'),
    error: document.querySelector('#defaultsError'),
    clear: document.querySelector('#defaultsClear')
  });

  function updateDefaultsButton() {
    // Update defaults now lives on the Tree Maintenance page, so the button is
    // optional; the tree label in the top bar opens the same dialog.
    const button = document.querySelector('#defaultsButton');
    if (button) setButtonContent(button, 'sliders', 'Update defaults');
  }

  function syncDefaultsDialog() {
    const parts = defaultsParts();
    const draft = state.defaultsDraft;
    parts.gedcomName.textContent = draft.gedcomName || 'None selected';
    parts.mediaName.textContent = draft.mediaName || 'None selected';
    parts.removeMedia.hidden = !draft.mediaHandle;
  }

  function openDefaultsDialog() {
    const parts = defaultsParts();
    const record = state.defaultRecord;
    state.defaultsDraft = {
      gedcomHandle: record?.gedcomHandle || null, gedcomName: record?.gedcomName || '',
      mediaHandle: record?.mediaHandle || null, mediaName: record?.mediaName || '',
      configHandle: record?.configHandle || null
    };
    parts.gedcomPath.value = record?.gedcomPath || '';
    parts.mediaPath.value = record?.mediaPath || '';
    parts.error.hidden = true;
    parts.clear.hidden = !record;
    syncDefaultsDialog();
    parts.dialog.showModal();
  }

  async function checkApplicationUpdates() {
    if (state.gedcomDirty || state.gedcomSaving) {
      showToast('Save your GEDCOM changes before updating the application.');
      return;
    }
    if (!window.KINSHIP_RELEASES) {
      showToast('The release checker could not be loaded. Restart Kinship Atlas and try again.');
      return;
    }
    const releases = window.KINSHIP_VERSION?.releases;
    const currentVersion = releases?.[0]?.version;
    elements.updateAppButton.disabled = true;
    setButtonContent(elements.updateAppButton, 'update', 'Checking for updates…');
    try {
      const update = await window.KINSHIP_RELEASES.checkForUpdate(currentVersion, releases);
      if (!update.available) {
        showToast(`Kinship Atlas ${currentVersion} is up to date.`);
        return;
      }
      elements.installAppUpdate.href = update.releaseUrl;
      elements.updateDialog.querySelector('[data-close-dialog]').textContent = 'Cancel';
      elements.updateDialogSummary.textContent = `Kinship Atlas ${update.latestVersion} is available. Download the portable-folder Windows installer to update version ${currentVersion}.`;
      elements.updateDialogNotes.textContent = update.releaseNotes.slice(0, 3000);
      elements.updateDialogNotes.hidden = !update.releaseNotes;
      elements.updateDialog.showModal();
    } catch (error) {
      elements.updateDialogSummary.textContent = 'The update check did not complete. No update was applied by this check. If an update is available, download it from GitHub and manually apply it to your installation folder containing index.html.';
      elements.updateDialogNotes.textContent = error instanceof Error ? error.message : 'The application update could not be checked.';
      elements.updateDialogNotes.hidden = false;
      elements.installAppUpdate.href = 'https://github.com/andyando/KinshipAtlas/releases/latest';
      elements.updateDialog.querySelector('[data-close-dialog]').textContent = 'Close';
      elements.updateDialog.showModal();
    } finally {
      elements.updateAppButton.disabled = false;
      setButtonContent(elements.updateAppButton, 'update', 'Check for application updates');
    }
  }

  async function writeDefaultsFile(record, allowPicker = true) {
    const payload = JSON.stringify({
      app: 'Kinship Atlas', version: 1, savedAt: new Date().toISOString(),
      gedcom: record ? { name: record.gedcomName, path: record.gedcomPath || '' } : null,
      mediaFolder: record?.mediaHandle ? { name: record.mediaName, path: record.mediaPath || '' } : null,
      homePerson: record?.homePersonId ? { id: record.homePersonId, name: record.homePersonName || '' } : null
    }, null, 2);
    const write = async (handle) => {
      const writable = await handle.createWritable();
      await writable.write(`${payload}\n`);
      await writable.close();
    };
    if (state.defaultsDraft.configHandle) {
      try {
        await write(state.defaultsDraft.configHandle);
        return state.defaultsDraft.configHandle;
      } catch {
        state.defaultsDraft.configHandle = null;
      }
    }
    if (!allowPicker || typeof window.showSaveFilePicker !== 'function') return null;
    const handle = await window.showSaveFilePicker({
      suggestedName: 'kinship-defaults.json',
      types: [{ description: 'Kinship Atlas defaults', accept: { 'application/json': ['.json'] } }]
    });
    await write(handle);
    return handle;
  }

  async function saveDefaults() {
    const parts = defaultsParts();
    const draft = state.defaultsDraft;
    if (!draft.gedcomHandle) {
      parts.error.textContent = 'Choose a GEDCOM file first.';
      parts.error.hidden = false;
      return;
    }
    const record = {
      gedcomHandle: draft.gedcomHandle, gedcomName: draft.gedcomName, gedcomPath: parts.gedcomPath.value.trim(),
      mediaHandle: draft.mediaHandle, mediaName: draft.mediaName, mediaPath: parts.mediaPath.value.trim(),
      configHandle: null,
      homePersonId: state.defaultRecord?.gedcomName === draft.gedcomName ? state.defaultRecord.homePersonId || '' : '',
      homePersonName: state.defaultRecord?.gedcomName === draft.gedcomName ? state.defaultRecord.homePersonName || '' : ''
    };
    let configSaved = false;
    try {
      record.configHandle = await writeDefaultsFile(record);
      configSaved = Boolean(record.configHandle);
    } catch (error) {
      if (error.name !== 'AbortError') showToast('kinship-defaults.json could not be written.');
    }
    try {
      await writeDefaultRecord(record);
    } catch {
      parts.error.textContent = 'This browser could not remember the default. Check that site storage is allowed.';
      parts.error.hidden = false;
      return;
    }
    state.defaultRecord = record;
    updateDefaultsButton();
    if (!state.fileName) ensureDefaultWelcomeAction();
    parts.dialog.close();
    showToast(configSaved ? 'Default saved and written to kinship-defaults.json.' : 'Default saved in this browser (kinship-defaults.json was not written).');
  }

  async function clearDefaults() {
    const parts = defaultsParts();
    try {
      state.defaultsDraft.configHandle = state.defaultRecord?.configHandle || null;
      if (state.defaultsDraft.configHandle) await writeDefaultsFile(null).catch(() => {});
      await deleteDefaultRecord();
    } catch {
      showToast('The default could not be cleared.');
      return;
    }
    state.defaultRecord = null;
    updateDefaultsButton();
    elements.canvas.querySelector('[data-open-default]')?.remove();
    parts.dialog.close();
    showToast('Default cleared. The app will open on the home page.');
  }

  function ensureDefaultWelcomeAction() {
    const welcome = elements.canvas.querySelector('.welcome-state');
    if (!welcome || !state.defaultRecord?.gedcomHandle || welcome.querySelector('[data-open-default]')) return;
    const button = makeButton(`Open default: ${state.defaultRecord.gedcomName}`, 'button button-primary welcome-default');
    button.dataset.openDefault = 'true';
    welcome.append(button);
  }

  async function openDefaultTree(interactive) {
    const record = state.defaultRecord;
    if (!record?.gedcomHandle) return;
    try {
      if (interactive) {
        // Permission prompts need this click as the user gesture.
        const read = await record.gedcomHandle.requestPermission({ mode: 'read' });
        if (record.mediaHandle) await record.mediaHandle.requestPermission({ mode: 'readwrite' }).catch(() => {});
        if (read !== 'granted') {
          showToast('Access to the default GEDCOM was not allowed.');
          return;
        }
      }
      let file;
      try {
        file = await record.gedcomHandle.getFile();
      } catch {
        showToast('The default GEDCOM could not be found. Use Update defaults to choose it again.');
        return;
      }
      if (!await loadGedcomFile(file, { source: 'handle', handle: record.gedcomHandle })) return;
      if (record.homePersonId && state.people.has(record.homePersonId)) setFocus(record.homePersonId, true);
      else showTreeWelcome();
      if (record.mediaHandle) {
        await restoreMediaDirectoryHandle(record.mediaHandle);
        await persistActiveSession();
      }
    } catch {
      showToast('The default tree could not be opened. Use Update defaults to choose it again.');
    }
  }

  // primary-data.js is written by Kinship Atlas.exe from the "Primary GEDCOM" and "Primary Media Library" folders.
  function attachPrimaryMedia(bundle) {
    if (state.mediaDirectoryHandle || !Array.isArray(bundle.media)) return;
    let added = false;
    for (const item of bundle.media) {
      if (!item?.name || !item.url || resolveMediaFile(item.name)) continue;
      const file = new File([], item.name, { type: item.type || '' });
      file.kinshipUrl = item.url;
      addFileToMediaIndex(file, item.path || item.name);
      added = true;
    }
    if (added) render();
  }

  async function openPrimaryFolderTree() {
    const bundle = window.KINSHIP_PRIMARY;
    if (!bundle || typeof bundle.gedcomText !== 'string' || !bundle.gedcomName) return false;
    if (state.fileName && state.fileName !== bundle.gedcomName) return true;
    if (!state.fileName) {
      const file = new File([bundle.gedcomText], bundle.gedcomName, { type: 'text/plain' });
      if (!await loadGedcomFile(file, { source: 'primary' })) return false;
      const record = state.defaultRecord;
      if (record?.homePersonId && record.gedcomName === bundle.gedcomName && state.people.has(record.homePersonId)) setFocus(record.homePersonId, true);
      else showTreeWelcome();
    }
    attachPrimaryMedia(bundle);
    return true;
  }

  async function applyDefaultOnStartup() {
    state.defaultRecord = await readDefaultRecord();
    updateDefaultsButton();
    if (await openPrimaryFolderTree()) return;
    if (state.fileName || !state.defaultRecord?.gedcomHandle) return;
    ensureDefaultWelcomeAction();
    try {
      if (await state.defaultRecord.gedcomHandle.queryPermission({ mode: 'read' }) === 'granted') await openDefaultTree(false);
    } catch {
      // The home page button stays available.
    }
  }

  const topMenus = [
    { menu: document.querySelector('#settingsMenu'), panel: document.querySelector('#settingsPanel'), button: document.querySelector('#settingsButton') },
    { menu: document.querySelector('#helpMenu'), panel: document.querySelector('#helpPanel'), button: document.querySelector('#helpButton') }
  ];
  function setMenuOpen(target, open) {
    for (const item of topMenus) {
      const isOpen = item === target && open;
      item.panel.hidden = !isOpen;
      item.button.setAttribute('aria-expanded', String(isOpen));
    }
  }
  function setSettingsOpen(open) {
    setMenuOpen(topMenus[0], open);
  }

  function currentAppVersion() {
    const releases = window.KINSHIP_VERSION?.releases;
    return Array.isArray(releases) && releases.length ? releases[0] : null;
  }
  function formatReleaseDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!match) return String(value || '');
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
      .toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  }
  function openAboutDialog() {
    const current = currentAppVersion();
    document.querySelector('#aboutVersion').textContent = current
      ? `Version ${current.version}${current.date ? ` · released ${formatReleaseDate(current.date)}` : ''}`
      : 'Version information is unavailable (version.js was not found next to the app).';
    const history = document.querySelector('#aboutHistory');
    history.replaceChildren();
    for (const release of current ? window.KINSHIP_VERSION.releases : []) {
      const section = document.createElement('section');
      section.className = 'about-release';
      const heading = document.createElement('h4');
      heading.textContent = `Version ${release.version}`;
      if (release.date) {
        const date = document.createElement('span');
        date.className = 'about-release-date';
        date.textContent = formatReleaseDate(release.date);
        heading.append(' ', date);
      }
      const list = document.createElement('ul');
      for (const change of release.changes || []) {
        const item = document.createElement('li');
        item.textContent = change;
        list.append(item);
      }
      section.append(heading, list);
      history.append(section);
    }
    history.hidden = !current;
    document.querySelector('.about-history-title').hidden = !current;
    document.querySelector('#aboutDialog').showModal();
  }
  function showExitScreen() {
    const main = document.createElement('main');
    main.className = 'exit-screen';
    const panel = document.createElement('section');
    panel.className = 'exit-screen-panel';
    const heading = document.createElement('h1');
    heading.textContent = 'Kinship Atlas has exited';
    const message = document.createElement('p');
    message.textContent = 'The local helper has stopped. Your browser may block this app from closing a tab it did not open itself; close this tab to finish.';
    const closeButton = document.createElement('button');
    closeButton.className = 'dialog-button dialog-button-primary';
    closeButton.type = 'button';
    closeButton.textContent = 'Close tab';
    closeButton.addEventListener('click', () => window.close());
    panel.append(heading, message, closeButton);
    main.append(panel);
    document.body.replaceChildren(main);
  }
  async function exitKinshipAtlas() {
    if ((state.gedcomDirty || state.gedcomSaving) && !window.confirm('There are unsaved GEDCOM changes. Exit without saving them?')) return;
    const exitButton = document.querySelector('#exitButton');
    exitButton.disabled = true;
    setButtonContent(exitButton, 'exit', 'Exiting…');
    setSettingsOpen(false);
    await persistActiveSession();
    if (!await syncSelectionsToHelper() &&
      !window.confirm('Card images and media preferences could not be saved to the local selections file. Exit anyway? Browser preferences may still be available the next time this app is opened.')) {
      exitButton.disabled = false;
      setButtonContent(exitButton, 'exit', 'Exit Kinship Atlas');
      return;
    }
    try {
      await fetch('/api/exit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    } catch { }
    window.close();
    window.setTimeout(showExitScreen, 250);
  }
  for (const item of topMenus) {
    item.button.addEventListener('click', () => setMenuOpen(item, item.panel.hidden));
    // Any click inside the panel closes it, except interactions with the
    // submenus (their toggles and items), which manage their own opening state,
    // and with a select control such as Select Map Provider: opening a dropdown
    // is not a command, and closing the menu would take the dropdown with it.
    item.panel.addEventListener('click', (event) => {
      if (event.target.closest('#themeSubmenu')) return;
      if (event.target.closest('select, .menu-select-item')) return;
      window.setTimeout(() => setMenuOpen(item, false), 0);
    });
  }
  document.addEventListener('click', (event) => {
    if (!topMenus.some((item) => item.menu.contains(event.target))) setMenuOpen(null, false);
  });
  document.addEventListener('keydown', (event) => {
    const open = topMenus.find((item) => !item.panel.hidden);
    if (event.key === 'Escape' && open) { setMenuOpen(open, false); open.button.focus(); }
  });
  document.querySelector('#aboutMenuButton').addEventListener('click', openAboutDialog);
  // The Help menu shows the running version at its foot, under the divider.
  const helpMenuVersion = document.querySelector('#helpMenuVersion');
  if (helpMenuVersion) {
    const version = currentAppVersion();
    helpMenuVersion.textContent = version
      ? `Version ${version.version}${version.date ? ` · ${formatReleaseDate(version.date)}` : ''}`
      : 'Version information unavailable';
  }

  const helpDialog = document.querySelector('#helpDialog');
  const helpMenuIcons = { 'getting-started': 'book', gedcom: 'import', exploring: 'tree', editing: 'edit', media: 'media', 'maps-reports': 'chart', defaults: 'sliders' };
  function showHelpTopic(topic) {
    const articles = [...helpDialog.querySelectorAll('[data-help-article]')];
    const target = articles.find((article) => article.dataset.helpArticle === topic) || articles[0];
    for (const article of articles) article.hidden = article !== target;
    for (const button of helpDialog.querySelectorAll('[data-help-nav]')) {
      const current = button.dataset.helpNav === target.dataset.helpArticle;
      button.classList.toggle('is-current', current);
      if (current) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    document.querySelector('#helpBody').scrollTop = 0;
  }
  function openHelpDialog(topic) {
    showHelpTopic(topic);
    if (!helpDialog.open) helpDialog.showModal();
    helpDialog.querySelector('.help-nav .is-current')?.focus();
  }
  for (const button of document.querySelectorAll('#helpPanel [data-help-topic]')) {
    setButtonContent(button, helpMenuIcons[button.dataset.helpTopic] || 'book', button.textContent.trim());
    button.addEventListener('click', () => openHelpDialog(button.dataset.helpTopic));
  }
  helpDialog.querySelector('.help-nav').addEventListener('click', (event) => {
    const button = event.target.closest('[data-help-nav]');
    if (button) showHelpTopic(button.dataset.helpNav);
  });

  document.querySelector('#treeLabel').addEventListener('click', openDefaultsDialog);
  elements.updateAppButton.addEventListener('click', checkApplicationUpdates);

  const gedcomImport = {
    button: document.querySelector('#importGedcomButton'), input: document.querySelector('#importGedcomInput'),
    dialog: document.querySelector('#importGedcomDialog'), title: document.querySelector('#importGedcomTitle'),
    file: document.querySelector('#importGedcomFile'), message: document.querySelector('#importGedcomMessage'),
    stats: document.querySelector('#importGedcomStats'), peopleSection: document.querySelector('#importGedcomPeopleSection'),
    people: document.querySelector('#importGedcomPeople'), hint: document.querySelector('#importGedcomHint'),
    confirm: document.querySelector('#confirmGedcomImport'), cancel: document.querySelector('#cancelGedcomImport'),
    mergeSection: document.querySelector('#importGedcomMergeSection'), merges: document.querySelector('#importGedcomMerges'),
    mergeAll: document.querySelector('#importGedcomMergeAll'), mergeTotal: document.querySelector('#importGedcomMergeTotal')
  };
  let pendingGedcomImport = null;
  const countLabel = (count, one, many) => `${count.toLocaleString()} ${count === 1 ? one : many}`;
  const birthDateOf = (person) => person?.events.find((event) => event.type === 'BIRT' && event.date)?.date || '';

  function mergeCountText(merge) {
    const events = merge.blocks.filter((block) => block.kind === 'event').length;
    const details = merge.blocks.length + merge.fills.length - events;
    const parts = [events ? countLabel(events, 'life event', 'life events') : '', details ? countLabel(details, 'other detail', 'other details') : ''].filter(Boolean);
    return `${countLabel(merge.blocks.length + merge.fills.length, 'additional record', 'additional records')} to add: ${parts.join(', ')}`;
  }

  function renderGedcomImportMerges(plan) {
    gedcomImport.merges.replaceChildren(...plan.merges.map((merge) => {
      const incomingPerson = plan.incoming.people.get(merge.incomingId);
      const existingPerson = state.people.get(merge.existingId);
      const item = document.createElement('li');
      item.className = 'import-merge-row';
      const choice = document.createElement('label');
      choice.className = 'import-merge-choice';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.dataset.mergeId = merge.incomingId;
      const name = document.createElement('strong');
      name.textContent = incomingPerson?.name || merge.incomingId;
      const birth = birthDateOf(incomingPerson);
      choice.append(box, name, birth ? ` · b. ${birth}` : '');
      const match = document.createElement('div');
      match.className = 'import-merge-match';
      const birthPlace = existingPerson?.events.find((event) => event.type === 'BIRT')?.place || '';
      match.append('Matches ');
      const matchName = document.createElement('strong');
      matchName.textContent = existingPerson?.name || merge.existingId;
      match.append(matchName, ` in your tree${birthPlace ? ` (born ${birthPlace})` : ''} · GEDCOM @${merge.existingId}@`);
      const count = document.createElement('div');
      count.className = 'import-merge-count';
      count.textContent = mergeCountText(merge);
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'Show what will be added';
      const list = document.createElement('ul');
      for (const label of [...merge.blocks.map((block) => block.label), ...merge.fills.map((fill) => fill.label)]) {
        const entry = document.createElement('li');
        entry.textContent = label;
        list.append(entry);
      }
      details.append(summary, list);
      if (merge.conflicts.length) {
        const heading = document.createElement('p');
        heading.className = 'import-merge-conflicts-title';
        heading.textContent = 'Different in the file — your tree\'s value is kept:';
        const conflicts = document.createElement('ul');
        conflicts.className = 'import-merge-conflicts';
        for (const conflict of merge.conflicts) {
          const entry = document.createElement('li');
          entry.textContent = `${conflict.label}: tree "${conflict.existing}", file "${conflict.incoming}"`;
          conflicts.append(entry);
        }
        details.append(heading, conflicts);
      }
      item.append(choice, match, count, details);
      return item;
    }));
  }

  function selectedGedcomMerges() {
    const plan = pendingGedcomImport;
    if (!plan) return [];
    const ids = new Set([...gedcomImport.merges.querySelectorAll('input[data-merge-id]:checked')].map((box) => box.dataset.mergeId));
    return plan.merges.filter((merge) => ids.has(merge.incomingId));
  }

  function syncGedcomImportConfirm() {
    const plan = pendingGedcomImport;
    if (!plan) return;
    const chosen = selectedGedcomMerges();
    const records = chosen.reduce((sum, merge) => sum + merge.blocks.length + merge.fills.length, 0);
    const parts = [];
    if (plan.importIds.size) parts.push(`Import ${countLabel(plan.importIds.size, 'person', 'people')}`);
    if (chosen.length) parts.push(`${parts.length ? 'merge' : 'Merge'} ${countLabel(chosen.length, 'person', 'people')}`);
    gedcomImport.confirm.textContent = parts.length ? `${parts.join(', ')} & save` : 'Choose people to merge';
    gedcomImport.confirm.disabled = !parts.length;
    gedcomImport.mergeAll.checked = plan.merges.length > 0 && chosen.length === plan.merges.length;
    gedcomImport.mergeAll.indeterminate = chosen.length > 0 && chosen.length < plan.merges.length;
    gedcomImport.mergeTotal.textContent = chosen.length
      ? `${countLabel(records, 'additional record', 'additional records')} will be added to ${countLabel(chosen.length, 'matching person', 'matching people')}.`
      : 'No matching people selected; their records will not be changed.';
  }

  function showGedcomImportPreview(fileName, plan) {
    const canImport = plan.importIds.size > 0 || plan.merges.length > 0;
    pendingGedcomImport = canImport ? plan : null;
    gedcomImport.file.textContent = fileName;
    const mergeText = plan.merges.length
      ? `${countLabel(plan.merges.length, 'person', 'people')} already in your tree ${plan.merges.length === 1 ? 'has' : 'have'} extra details in this file that you can merge.`
      : '';
    if (plan.importIds.size) {
      gedcomImport.title.textContent = 'Import new GEDCOM records';
      gedcomImport.message.textContent = `${countLabel(plan.importIds.size, 'new person', 'new people')} related to your current family tree will be added.${mergeText ? ` ${mergeText}` : ''}`;
    } else if (plan.merges.length) {
      gedcomImport.title.textContent = 'Merge matching records';
      gedcomImport.message.textContent = `There is nobody new to add, but ${mergeText.charAt(0).toLocaleLowerCase()}${mergeText.slice(1)}`;
    } else if (!plan.newPeople && plan.anchors.size) {
      gedcomImport.title.textContent = 'Nothing new to import';
      gedcomImport.message.textContent = 'Everyone in this file who has a birth date is already in your current family tree, and the file has no extra details for them, so there is nothing to add.';
    } else {
      gedcomImport.title.textContent = 'No related people found';
      gedcomImport.message.textContent = 'The imported file does not have any people related to your current family tree, so nothing was imported. To open this file on its own, use the "Start Again" menu option instead.';
    }
    const rows = [
      ['People in the file', plan.total, true],
      ['New and related to this tree (will be added)', plan.importIds.size, plan.importIds.size > 0],
      ['Already in this tree (same first name, last name and birth date)', plan.alreadyInTree, false],
      ['Already in this tree, with extra details that can be merged', plan.merges.length, false],
      ['Match more than one person in this tree (cannot be merged)', plan.ambiguous || 0, false],
      ['New but not related to this tree (not imported)', plan.unconnected, false],
      ['No birth date recorded (not imported)', plan.noBirthDate, false]
    ];
    gedcomImport.stats.replaceChildren(...rows.filter(([, value, always]) => always || value).map(([label, value]) => {
      const item = document.createElement('li');
      const text = document.createElement('span');
      text.textContent = label;
      const number = document.createElement('strong');
      number.textContent = value.toLocaleString();
      item.append(text, number);
      return item;
    }));
    const people = [...plan.importIds].map((id) => plan.incoming.people.get(id)).filter(Boolean)
      .sort((a, b) => a.name.localeCompare(b.name));
    const shown = people.slice(0, 30).map((person) => {
      const item = document.createElement('li');
      const birthDate = person.events.find((event) => event.type === 'BIRT' && event.date)?.date || '';
      item.textContent = `${person.name}${birthDate ? ` · b. ${birthDate}` : ''}`;
      return item;
    });
    if (people.length > shown.length) {
      const more = document.createElement('li');
      more.className = 'import-people-more';
      more.textContent = `…and ${(people.length - shown.length).toLocaleString()} more`;
      shown.push(more);
    }
    gedcomImport.people.replaceChildren(...shown);
    gedcomImport.peopleSection.hidden = !plan.importIds.size;
    gedcomImport.hint.hidden = !plan.importIds.size;
    gedcomImport.mergeSection.hidden = !plan.merges.length;
    if (plan.merges.length) renderGedcomImportMerges(plan);
    else gedcomImport.merges.replaceChildren();
    gedcomImport.confirm.hidden = !canImport;
    syncGedcomImportConfirm();
    gedcomImport.cancel.textContent = canImport ? 'Cancel' : 'OK';
    gedcomImport.dialog.showModal();
    (!canImport ? gedcomImport.cancel : gedcomImport.confirm.disabled ? gedcomImport.mergeAll : gedcomImport.confirm).focus();
  }
  gedcomImport.merges.addEventListener('change', syncGedcomImportConfirm);
  gedcomImport.mergeAll.addEventListener('change', () => {
    for (const box of gedcomImport.merges.querySelectorAll('input[data-merge-id]')) box.checked = gedcomImport.mergeAll.checked;
    syncGedcomImportConfirm();
  });

  setButtonContent(gedcomImport.button, 'import', 'Import new GEDCOM records');
  gedcomImport.button.addEventListener('click', () => { if (state.people.size) gedcomImport.input.click(); });
  gedcomImport.input.addEventListener('change', async () => {
    const file = gedcomImport.input.files?.[0];
    gedcomImport.input.value = '';
    if (!file || !state.people.size) return;
    if (file.size > 100 * 1024 * 1024) {
      showToast('This file is over 100 MB. Choose a smaller GEDCOM export.');
      return;
    }
    let plan;
    try {
      plan = planGedcomImport(await file.text());
    } catch (error) {
      showToast(`"${file.name}" could not be read as a GEDCOM file. ${error instanceof Error ? error.message : ''}`.trim());
      return;
    }
    showGedcomImportPreview(file.name, plan);
  });
  gedcomImport.confirm.addEventListener('click', () => {
    const plan = pendingGedcomImport;
    const mergeIds = new Set(selectedGedcomMerges().map((merge) => merge.incomingId));
    pendingGedcomImport = null;
    gedcomImport.dialog.close();
    if (!plan || (!plan.importIds.size && !mergeIds.size)) return;
    const snapshot = state.gedcomRecords.map((record) => ({ ...record, lines: [...record.lines] }));
    let result;
    try {
      result = applyGedcomImport(plan, mergeIds);
      refreshAfterGedcomMutation(state.selectedId);
    } catch {
      state.gedcomRecords = snapshot;
      refreshAfterGedcomMutation(state.selectedId);
      showToast('The import could not be completed, so no changes were made.');
      return;
    }
    const families = result.families + result.joinedFamilies;
    const messages = [];
    if (result.people) messages.push(`Imported ${countLabel(result.people, 'new person', 'new people')}${families ? ` with ${countLabel(families, 'family link', 'family links')}` : ''}.`);
    if (result.mergedPeople) messages.push(`Merged ${countLabel(result.mergedRecords, 'additional record', 'additional records')} into ${countLabel(result.mergedPeople, 'matching person', 'matching people')}.`);
    showToast(messages.join(' ') || 'Nothing was added; the tree already has these details.');
  });
  gedcomImport.dialog.addEventListener('close', () => { pendingGedcomImport = null; });
  document.querySelector('#saveGedcomButton').addEventListener('click', () => { saveGedcomFile({ interactive: true }); });
  window.addEventListener('beforeunload', (event) => {
    if (!state.gedcomDirty && !state.gedcomSaving) return;
    event.preventDefault();
    event.returnValue = '';
  });
  setButtonContent(elements.mapViewButton, 'map', 'Map View');
  setButtonContent(elements.reportsButton, 'chart', 'Reports');
  setButtonContent(elements.mediaLibraryButton, 'media', 'Media');
  setButtonContent(document.querySelector('#mediaLibraryMenuButton'), 'media', 'Media library');
  setButtonContent(document.querySelector('#exitButton'), 'exit', 'Exit Kinship Atlas');
  setButtonContent(document.querySelector('#aboutMenuButton'), 'info', 'About Kinship Atlas');
  updateDefaultsButton();
  setButtonContent(elements.updateAppButton, 'update', 'Check for application updates');
  syncMediaButton();
  setButtonContent(elements.clear, 'restart', 'Start Again');
  document.querySelector('#defaultsPickGedcom').addEventListener('click', async () => {
    if (typeof window.showOpenFilePicker !== 'function') {
      defaultsParts().error.textContent = 'Setting a default needs a browser with local file access, such as Edge or Chrome.';
      defaultsParts().error.hidden = false;
      return;
    }
    try {
      const [handle] = await window.showOpenFilePicker({ types: [{ description: 'GEDCOM', accept: { 'text/plain': ['.ged', '.gedcom'] } }] });
      state.defaultsDraft.gedcomHandle = handle;
      state.defaultsDraft.gedcomName = handle.name;
      defaultsParts().error.hidden = true;
      syncDefaultsDialog();
    } catch (error) {
      if (error.name !== 'AbortError') showToast('The GEDCOM file could not be selected.');
    }
  });
  document.querySelector('#defaultsPickMedia').addEventListener('click', async () => {
    if (typeof window.showDirectoryPicker !== 'function') {
      defaultsParts().error.textContent = 'Choosing a media folder needs a browser with local directory access, such as Edge or Chrome.';
      defaultsParts().error.hidden = false;
      return;
    }
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      state.defaultsDraft.mediaHandle = handle;
      state.defaultsDraft.mediaName = handle.name;
      syncDefaultsDialog();
    } catch (error) {
      if (error.name !== 'AbortError') showToast('The media folder could not be selected.');
    }
  });
  document.querySelector('#defaultsRemoveMedia').addEventListener('click', () => {
    state.defaultsDraft.mediaHandle = null;
    state.defaultsDraft.mediaName = '';
    defaultsParts().mediaPath.value = '';
    syncDefaultsDialog();
  });
  document.querySelector('#defaultsSave').addEventListener('click', saveDefaults);
  document.querySelector('#defaultsClear').addEventListener('click', clearDefaults);
  document.querySelector('#exitButton').addEventListener('click', exitKinshipAtlas);

  window.addEventListener('pagehide', () => { persistActiveSession(); });
  // Apply the remembered colour theme before the first paint work below.
  applyTheme(preferredTheme(), { remember: false });

  // Syncing once at startup captures selections made before this feature (or while the helper was down).
  // The media helper is asked about first, so a saved session that re-reads the
  // folder (and asks whether the helper can find duplicates) has its answer.
  probeMediaHelper()
    .then(() => loadHelperSelections())
    .then(() => restoreActiveSession())
    .then(() => applyDefaultOnStartup())
    .then(() => probeMediaHelper())
    .then(() => syncSelectionsToHelper())
    .then(() => loadHelperMedia())
    .then(() => syncMediaFolderLink())
    // Files the user dropped by hand into person folders while this tab was
    // closed become that person's media, so nothing waits for a manual check.
    .then(() => adoptMediaInPersonFolders());
﻿  // ---------------------------------------------------------------------------
  // 15. Media folder organisation (person folders, archive, GEDCOM rewrite)
  // ---------------------------------------------------------------------------

  // Every person's images and PDFs belong in that person's own subfolder of the
  // media folder, named "AExample6 ExampleFamily1 (1864-unknown) [I455]". This section checks a
  // media folder against the open GEDCOM and carries out what is needed:
  //   * linked files move into their person's folder (creating it when missing),
  //   * a file linked to several people is copied into each person's folder,
  //   * a card image keeps its link and follows its file,
  //   * files no person or event uses go to "Archive/<date>",
  //   * every FILE line in the GEDCOM is pointed at the file's new place.
  // The rules themselves live in helpers/media-organise.js, which server.js and
  // the Windows launcher use too, so the plan is the same wherever it runs.

  function mediaOrganiseHelpers() {
    if (!globalThis.KinshipMediaOrganise) {
      throw new Error('The media folder helper did not load. Reload the page and try again.');
    }
    return globalThis.KinshipMediaOrganise;
  }

  // Names and years for the plan, in the shape the shared core reads.
  function mediaOrganisePersonDetails() {
    return [...state.people.values()].map((person) => ({
      id: person.id,
      name: person.name || person.id,
      birthYear: person.events.find((event) => event.type === 'BIRT')?.date?.match(/\d{4}/)?.[0] || '',
      deathYear: person.events.find((event) => event.type === 'DEAT')?.date?.match(/\d{4}/)?.[0] || ''
    }));
  }

  // Person folders the app itself creates, so a rename or a change of name does
  // not make the organisation treat the app's own files as unlinked.
  function mediaOrganiseSoftNamedFolders() {
    const folders = new Map();
    for (const personId of state.people.keys()) folders.set(mediaPersonFolderName(personId).toLocaleLowerCase(), personId);
    return folders;
  }

  // Hero image choices saved for this tree, by person id. Hero frames are stored
  // per person and file, so a person whose hero is only recorded as a frame is
  // found too.
  function savedHeroPicks() {
    const picks = new Map();
    const key = state.primaryMediaKey;
    if (key) {
      for (const [personId, path] of Object.entries(readSelection(key) || {})) {
        if (typeof path === 'string' && path) picks.set(personId, path);
      }
    }
    const framePrefix = 'kinship-atlas:hero-frame:';
    const frameKeys = helperSelections ? Object.keys(helperSelections) : (() => {
      const keys = [];
      try { for (let index = 0; index < localStorage.length; index += 1) keys.push(localStorage.key(index)); } catch { }
      return keys;
    })();
    for (const storageKey of frameKeys) {
      if (!storageKey?.startsWith(framePrefix)) continue;
      const personId = storageKey.slice(framePrefix.length).split('|')[0];
      if (!state.people.has(personId) || picks.has(personId)) continue;
      const fileName = readSelection(storageKey)?.file?.name;
      if (typeof fileName === 'string' && fileName) picks.set(personId, fileName);
    }
    for (const [personId, path] of state.primaryMedia) if (!picks.has(personId)) picks.set(personId, path);
    return picks;
  }

  // True when this tab has the media folder itself open for writing, so the
  // files can be read and written here without the local helper.
  function mediaOrganiseUsesFolder() {
    return Boolean(state.mediaDirectoryHandle);
  }

  // Every media path any person or family record names, on a FILE line or
  // through an OBJE pointer. The subfolder check reads this when a folder is not
  // open in the tab, so a folder keeping one linked file is never reported.
  function mediaOrganiseLinkedPaths() {
    const paths = [];
    for (const entry of (globalThis.KinshipMediaOrganise?.readGedcomMedia(state.gedcomRecords) || { files: [] }).files) {
      if (entry.path) paths.push(entry.path);
    }
    return paths;
  }

  function mediaOrganiseRequest() {
    const request = {
      people: mediaOrganisePersonDetails(),
      gedcomText: state.gedcomText || serializeGedcomRecords(state.gedcomRecords),
      archiveFolder: mediaOrganiseElements().archive.value.trim() || 'Archive',
      // GEDCOM paths from another copy of the tree are read against this folder.
      mediaFolderName: mediaFolderNameForTree(),
      heroPicks: Object.fromEntries(savedHeroPicks()),
      linkedPaths: mediaOrganiseLinkedPaths()
    };
    // Kinship Atlas.exe reads the tree from its own GEDCOM, so its requests stay
    // small; other helpers are sent the records as well.
    if (!state.mediaHelper?.readsPrimaryGedcom) request.records = state.gedcomRecords;
    return request;
  }

  // The media folder's name for this tree: the folder open in the tab, or the
  // one the local helper serves.
  function mediaFolderNameForTree() {
    return state.mediaDirectoryHandle?.name || state.mediaHelper?.mediaFolder || state.mediaHelper?.folder || '';
  }

  // Adopting: new image or PDF files a user dropped by hand into an existing
  // person folder, but that no GEDCOM record names yet, become that person's
  // media. The file keeps its place; only the link is added (and saved).
  function mediaOrganiseFolderOwnerOf(folderName) {
    const wanted = String(folderName || '').trim().toLocaleLowerCase();
    if (!wanted) return '';
    // A folder named "... [I123]" names its person however the rest is spelled.
    const idInName = /\[([^\]]+)\]\s*$/.exec(wanted)?.[1]?.replace(/^@+|@+$/g, '').toLocaleLowerCase();
    if (idInName) {
      const byId = [...state.people.keys()].find((key) => key.toLocaleLowerCase() === idInName);
      if (byId) return byId;
    }
    for (const person of state.people.values()) {
      if (mediaPersonFolderName(person.id).toLocaleLowerCase() === wanted) return person.id;
    }
    return '';
  }

  // Files a person record already names, by normalised path or bare name.
  function mediaOrganiseLinkedKeys() {
    const keys = new Set();
    const add = (path) => {
      if (!path) return;
      keys.add(normalizeMediaPath(path));
      keys.add(normalizeMediaPath(splitName(path)));
    };
    for (const person of state.people.values()) for (const path of person.mediaPaths || []) add(path);
    for (const family of state.families.values()) for (const event of [family.marriage, family.divorce]) for (const path of event?.mediaPaths || []) add(path);
    return keys;
  }

  // Walks the folder open in the tab — or, in helper mode, the media files the
  // launcher already indexed — and adopts every unlinked media file that sits
  // inside a person folder. Returns how many were linked.
  async function adoptMediaInPersonFolders() {
    if (!state.people.size) return 0;
    const core = mediaOrganiseHelpers();
    const linked = mediaOrganiseLinkedKeys();
    let adopted = 0;
    let changed = false;
    const adopt = (relativePath) => {
      if (linked.has(normalizeMediaPath(relativePath)) || linked.has(normalizeMediaPath(splitName(relativePath)))) return;
      const segments = relativePath.split('/');
      if (segments.length < 2) return;
      const personId = mediaOrganiseFolderOwnerOf(segments[0]);
      if (!personId) return;
      const person = state.people.get(personId);
      if (!person) return;
      if (!person.mediaPaths.includes(relativePath)) person.mediaPaths.push(relativePath);
      const paths = state.additionalMedia.get(personId) || [];
      if (!paths.includes(relativePath)) paths.push(relativePath);
      state.additionalMedia.set(personId, paths);
      linked.add(normalizeMediaPath(relativePath));
      linked.add(normalizeMediaPath(splitName(relativePath)));
      adopted += 1;
      changed = true;
    };
    if (state.mediaDirectoryHandle) {
      const walk = async (directory, prefix) => {
        for await (const [name, entry] of directory.entries()) {
          const relativePath = prefix ? `${prefix}/${name}` : name;
          if (entry.kind === 'directory') { await walk(entry, relativePath); continue; }
          if (!core.isMediaFile(name)) continue;
          adopt(relativePath);
        }
      };
      try {
        await walk(state.mediaDirectoryHandle, '');
      } catch (error) {
        console.warn('Person folders could not be checked for new media.', error);
        return adopted;
      }
    } else if (state.mediaHelper && Array.isArray(window.KINSHIP_PRIMARY?.media)) {
      // Helper mode: the launcher's primary-data.js lists every media file in
      // the library with its person-folder path.
      for (const item of window.KINSHIP_PRIMARY.media) {
        if (item?.path) adopt(item.path);
      }
    } else {
      return 0;
    }
    if (changed) {
      savePrimaryMedia();
      saveAdditionalMedia();
      // The media library and details panel pick up the new links.
      if (state.selectedId) setFocus(state.selectedId, true); else render();
    }
    return adopted;
  }

  // Every media file under the folder open in this tab, as { relativePath }.
  async function collectMediaOrganiseFiles() {
    const core = mediaOrganiseHelpers();
    const files = [];
    const walk = async (directory, prefix) => {
      for await (const [name, entry] of directory.entries()) {
        const relativePath = prefix ? `${prefix}/${name}` : name;
        if (entry.kind === 'directory') { await walk(entry, relativePath); continue; }
        if (!core.isMediaFile(name)) continue;
        // Sizes let the planner recognise a copy an earlier organise run left in
        // the destination folder (same name and size = already copied).
        let size = 0;
        try { size = (await entry.getFile()).size; } catch { size = 0; }
        files.push({ relativePath, size });
      }
    };
    await walk(state.mediaDirectoryHandle, '');
    return files;
  }

  async function scanMediaOrganiseWithFolder() {
    const core = mediaOrganiseHelpers();
    const directoryHandle = state.mediaDirectoryHandle;
    const files = [];
    const folders = [];
    const walk = async (directory, prefix) => {
      for await (const [name, entry] of directory.entries()) {
        const relativePath = prefix ? `${prefix}/${name}` : name;
        if (entry.kind === 'directory') { if (!prefix) folders.push(name); await walk(entry, relativePath); continue; }
        if (!core.isMediaFile(name)) continue;
        let size = 0;
        try { size = (await entry.getFile()).size; } catch { size = 0; }
        files.push({ relativePath, size });
      }
    };
    await walk(directoryHandle, '');
    const request = mediaOrganiseRequest();
    const organised = core.computeMediaOrganiseState(request.records, request.people, files, {
      gedcomText: request.gedcomText,
      archiveFolder: request.archiveFolder,
      mediaFolderName: request.mediaFolderName,
      heroPicks: new Map(Object.entries(request.heroPicks)),
      softNamedFolders: mediaOrganiseSoftNamedFolders(),
      linkedPaths: request.linkedPaths
    });
    const unusedFolders = core.findUnusedFolders({ ...organised, archiveFolder: request.archiveFolder, folders });
    return { organised, plan: core.planMediaOrganise(organised), unusedFolders };
  }

  async function scanMediaOrganiseWithHelper() {
    const response = await fetch('/api/media-organise', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(mediaOrganiseRequest())
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'The local helper could not read the media folder.');
    // Older helpers do not look for unused subfolders.
    if (!Array.isArray(body.unusedFolders)) body.unusedFolders = [];
    return body;
  }

  // Moves every file in the plan with the footer picker, one folder at a time.
  // The GEDCOM text is rewritten as it goes; what was written is reported back.
  async function applyMediaOrganiseWithFolder(plan, ambiguousNames) {
    const core = mediaOrganiseHelpers();
    const directoryHandle = state.mediaDirectoryHandle;
    const summary = { moved: 0, copied: 0, replaced: 0, archived: 0, failed: 0, missing: 0 };
    const renames = [];
    let gedcomText = state.gedcomText || serializeGedcomRecords(state.gedcomRecords);
    // File names more than one media file shares: a FILE line naming such a
    // name is only rewritten when it spells the exact path.
    const ambiguous = ambiguousNames || new Set();
    for (const action of plan.actions) {
      const segments = action.toPath.split('/');
      try {
        let fromDirectory = directoryHandle;
        for (const segment of action.fromPath.split('/').slice(0, -1)) fromDirectory = await fromDirectory.getDirectoryHandle(segment);
        const fromSegments = action.fromPath.split('/');
        const fromName = fromSegments.pop();
        let fromParent = directoryHandle;
        for (const segment of fromSegments) fromParent = await fromParent.getDirectoryHandle(segment);
        let toDirectory = directoryHandle;
        for (const segment of segments.slice(0, -1)) toDirectory = await toDirectory.getDirectoryHandle(segment, { create: true });
        const source = await fromParent.getFileHandle(fromName);
        await core.placeMediaFile(source, toDirectory, segments.at(-1));
        // A move or archive takes the file away; a copy leaves it in place.
        if (action.kind !== 'copy') await fromParent.removeEntry(fromName);
        gedcomText = core.rewriteGedcomFile(gedcomText, action.fromPath, action.toPath, { ambiguousNames: ambiguous });
        renames.push({ from: action.fromPath, to: action.toPath });
        summary[action.kind] += 1;
      } catch (error) {
        if (error?.name === 'NotFoundError') summary.missing += 1;
        else summary.failed += 1;
      }
    }
    return { gedcomText, renames, summary };
  }

  function splitName(relativePath) {
    return String(relativePath || '').split('/').at(-1) || '';
  }

  async function applyMediaOrganiseWithHelper() {
    const response = await fetch('/api/media-organise', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...mediaOrganiseRequest(), apply: true })
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'The local helper could not organise the media folder.');
    return body;
  }

  // The dialog: "Check media folder" lists the plan, "Organise media files"
  // carries it out.
  let mediaOrganisePlanState = null;
  let mediaOrganiseBusy = false;

  // The dialog element, asked for once the module runs.
  const mediaOrganiseDialogElement = () => document.querySelector('#mediaOrganiseDialog');

  function mediaOrganiseElements() {
    const dialog = mediaOrganiseDialogElement();
    return {
      dialog,
      check: dialog.querySelector('#mediaOrganiseCheck'),
      apply: dialog.querySelector('#mediaOrganiseApply'),
      summary: dialog.querySelector('#mediaOrganiseSummary'),
      archive: dialog.querySelector('#mediaOrganiseArchive'),
      list: dialog.querySelector('#mediaOrganiseList'),
      status: dialog.querySelector('#mediaOrganiseStatus')
    };
  }

  function mediaOrganiseLine(text, className = '') {
    const line = document.createElement('p');
    line.className = `media-organise-line ${className}`.trim();
    line.textContent = text;
    return line;
  }

  function mediaOrganiseCount(count, singular) {
    return `${count} ${singular}${count === 1 ? '' : 's'}`;
  }

  function openMediaOrganiseDialog() {
    const ui = mediaOrganiseElements();
    if (!ui.dialog || !ui.summary) return;
    // The buttons carry icons wherever the dialog last left them.
    setButtonContent(ui.apply, 'organise', 'Organise media files');
    setButtonContent(ui.check, 'checkFolder', 'Check media folder');
    mediaOrganisePlanState = null;
    ui.list.replaceChildren();
    ui.archive.value = 'Archive';
    ui.apply.disabled = true;
    ui.status.textContent = '';
    if (!state.gedcomRecords.length) ui.summary.textContent = 'Open a GEDCOM first.';
    else if (!mediaOrganiseUsesFolder() && !state.mediaHelper?.organiseMedia) {
      ui.summary.textContent = 'Choose or link a media folder in this menu first. The local helper can also do this when it is running.';
    } else {
      const where = mediaOrganiseUsesFolder() ? 'the media folder' : `"${state.mediaHelper.folder}"`;
      ui.summary.textContent = `Check ${where} to see which files are outside their person's folder, then organise them.`;
    }
    showModalFocused(ui.dialog);
  }

  // A plan as the dialog shows it, whichever caller produced it.
  function mediaOrganisePlanOf(source) {
    if (!source) return { actions: [], placements: [], copies: [], archives: [], warnings: [], unusedFolders: [], counts: {} };
    const actions = source.actions || [];
    const placements = source.placements || actions.filter((action) => action.kind === 'move' || action.kind === 'replace');
    const copies = source.copies || actions.filter((action) => action.kind === 'copy');
    const archives = source.archives || actions.filter((action) => action.kind === 'archive');
    return { ...source, actions, placements, copies, archives, warnings: source.warnings || [], unusedFolders: source.unusedFolders || [] };
  }

  // A green tick before a heading, for a group of tasks that is already done.
  function mediaOrganiseTick(title) {
    const heading = document.createElement('h4');
    heading.className = 'media-organise-done';
    const tick = document.createElement('span');
    tick.className = 'media-organise-tick';
    tick.textContent = '✔';
    tick.setAttribute('aria-hidden', 'true');
    heading.append(tick, document.createTextNode(` ${title}`));
    return heading;
  }

  // The list of empty subfolders the check found, with a delete button each and
  // a delete-all button for the whole list.
  function renderMediaOrganiseUnusedFolders(unusedFolders) {
    const ui = mediaOrganiseElements();
    if (!unusedFolders.length) return;
    const heading = document.createElement('h4');
    heading.textContent = `Empty subfolders (${unusedFolders.length})`;
    const deleteAll = document.createElement('button');
    deleteAll.type = 'button';
    deleteAll.className = 'dialog-button dialog-button-danger media-organise-folder-delete';
    deleteAll.textContent = `Delete all ${unusedFolders.length}`;
    deleteAll.addEventListener('click', async () => {
      const names = unusedFolders.map((item) => item.folder);
      if (!window.confirm(`Delete all ${unusedFolders.length} empty subfolders?

${names.slice(0, 20).join('\n')}${names.length > 20 ? `\n… and ${names.length - 20} more` : ''}

This cannot be undone.`)) return;
      deleteAll.disabled = true;
      // Delete every listed folder with no per-folder confirmation: the single
      // confirmation above covers them all.
      let deleted = 0;
      let failed = 0;
      const list = ui.list;
      for (const item of unusedFolders) {
        try {
          if (mediaOrganiseUsesFolder()) {
            await deleteMediaOrganiseFolderWithHandles(item);
          } else {
            const response = await fetch('/api/media-organise', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...mediaOrganiseRequest(), deleteFolder: item.folder })
            });
            const body = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(body.error || 'The folder could not be deleted.');
          }
          deleted += 1;
          ui.status.textContent = `Deleting… ${deleted}/${unusedFolders.length}`;
        } catch { failed += 1; }
      }
      if (mediaOrganisePlanState) mediaOrganisePlanState.unusedFolders = [];
      list.replaceChildren();
      ui.summary.textContent = failed
        ? `${deleted} of ${unusedFolders.length} empty subfolders deleted; ${failed} could not be removed.`
        : `All ${deleted} empty subfolders deleted.`;
    });
    deleteAll.classList.add('media-organise-folder-delete-all');
    heading.append(' ', deleteAll);
    ui.list.append(heading);
    for (const item of unusedFolders.slice(0, 80)) {
      const row = document.createElement('p');
      row.className = 'media-organise-line is-unused-folder';
      const name = document.createElement('span');
      name.textContent = item.folder;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'dialog-button dialog-button-danger media-organise-folder-delete';
      button.textContent = 'Delete folder';
      button.addEventListener('click', () => deleteMediaOrganiseFolder(item, button));
      row.append(name, button);
      ui.list.append(row);
    }
    if (unusedFolders.length > 80) ui.list.append(mediaOrganiseLine(`… and ${unusedFolders.length - 80} more (delete them with the button above once the first ones are gone).`, 'is-more'));
  }

  // Deletes one empty subfolder, then reports back.
  async function deleteMediaOrganiseFolder(item, button) {
    const ui = mediaOrganiseElements();
    if (!window.confirm(`Delete the empty subfolder "${item.folder}"?\n\nThis cannot be undone.`)) return;
    button.disabled = true;
    try {
      let summary;
      if (mediaOrganiseUsesFolder()) {
        summary = await deleteMediaOrganiseFolderWithHandles(item);
      } else {
        const response = await fetch('/api/media-organise', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...mediaOrganiseRequest(), deleteFolder: item.folder })
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || 'The local helper could not delete the folder.');
        summary = body.folderDelete || {};
      }
      button.closest('.media-organise-line')?.remove();
      if (mediaOrganisePlanState) {
        mediaOrganisePlanState.unusedFolders = mediaOrganisePlanState.unusedFolders.filter((entry) => entry.folder !== item.folder);
      }
      ui.status.textContent = `"${item.folder}" deleted.`;
    } catch (error) {
      button.disabled = false;
      ui.status.textContent = error?.message || 'The folder could not be deleted.';
    }
  }

  // Deletes an empty subfolder through the folder handle open in this tab.
  async function deleteMediaOrganiseFolderWithHandles(item) {
    const directoryHandle = state.mediaDirectoryHandle;
    const segments = String(item.folder || '').split('/').filter(Boolean);
    if (!segments.length || segments.some((segment) => segment === '.' || segment === '..')) throw new Error('The folder could not be used.');
    let parent = directoryHandle;
    for (const segment of segments.slice(0, -1)) parent = await parent.getDirectoryHandle(segment);
    try { await parent.removeEntry(segments.at(-1)); } catch { return { removed: 0, failed: 1 }; }
    return { removed: 1, failed: 0 };
  }

  function renderMediaOrganisePlan(planState, adoptedCount = 0) {
    const ui = mediaOrganiseElements();
    const plan = mediaOrganisePlanOf(planState);
    const unusedFolders = plan.unusedFolders || [];
    const parts = [];
    const moved = plan.placements.filter((action) => action.kind === 'move').length;
    const replaced = plan.placements.filter((action) => action.kind === 'replace').length;
    if (moved) parts.push(`${mediaOrganiseCount(moved, 'file')} to move into person folders`);
    if (replaced) parts.push(`${mediaOrganiseCount(replaced, 'same-named file')} to replace`);
    if (plan.copies.length) parts.push(`${mediaOrganiseCount(plan.copies.length, 'shared file')} to copy`);
    if (plan.archives.length) parts.push(`${mediaOrganiseCount(plan.archives.length, 'unlinked file')} to archive`);
    if (unusedFolders.length) parts.push(`${mediaOrganiseCount(unusedFolders.length, 'empty subfolder')} to delete`);
    const folders = new Set(plan.actions.map((action) => action.toFolder).filter(Boolean));
    if (folders.size) parts.push(`${mediaOrganiseCount(folders.size, 'folder')} in use`);
    // No new organise actions: the check found only completed work and unused
    // subfolders, so the page says so at the top.
    if (!parts.length) {
      ui.summary.textContent = unusedFolders.length
        ? `No new organise actions to be performed. ${mediaOrganiseCount(unusedFolders.length, 'empty subfolder')} can be deleted below.`
        : 'No new organise actions to be performed. Every linked file is already stored in its person\'s folder.';
    } else {
      ui.summary.textContent = `${parts.join(' · ')}.`;
    }
    if (adoptedCount) ui.summary.textContent = `${mediaOrganiseCount(adoptedCount, 'new file')} in person folders adopted as that person's media. ${ui.summary.textContent}`;
    ui.list.replaceChildren();
    // Unactioned tasks come first; completed groups follow with a green tick.
    const pending = [];
    const done = [];
    if (plan.copies.length) pending.push(['Shared files (a copy is made for each person)', plan.copies, false]);
    if (moved || replaced) pending.push(['Linked files moved into person folders', plan.placements, false]);
    if (plan.archives.length) pending.push(['Unlinked files moved to the archive folder', plan.archives, false]);
    // A group the plan does not act on is one that is already done: the files
    // are already where they belong, so the heading gets a green tick.
    if (!moved && !replaced && plan.placements.length) done.push('Linked files moved into person folders');
    if (!plan.archives.length && (plan.actions.length || unusedFolders.length)) done.push('Unlinked files moved to the archive folder');
    for (const title of done) {
      ui.list.append(mediaOrganiseTick(title));
    }
    if (!plan.actions.length) {
      const message = mediaOrganiseLine('No new organise actions to be performed', 'is-done-message');
      ui.list.insertBefore(message, ui.list.firstChild);
    }
    for (const [title, actions] of pending) {
      const heading = document.createElement('h4');
      heading.textContent = `${title} (${actions.length})`;
      ui.list.append(heading);
      const shown = actions.slice(0, 80);
      for (const action of shown) {
        ui.list.append(mediaOrganiseLine(`${action.fromPath} → ${action.toPath}`, action.kind === 'replace' ? 'is-replace' : ''));
      }
      if (actions.length > shown.length) ui.list.append(mediaOrganiseLine(`… and ${actions.length - shown.length} more.`, 'is-more'));
    }
    renderMediaOrganiseUnusedFolders(unusedFolders);
    for (const warning of plan.warnings) {
      ui.list.append(mediaOrganiseLine(warning.message, warning.kind === 'missing' || warning.kind === 'unsupported' ? 'is-warning' : ''));
    }
    ui.apply.disabled = !plan.actions.length;
  }

  // Shows what the dialog is doing in its status line. While it works a spin-
  // ning wheel sits before the text, and the dialog is marked busy so the
  // controls stay disabled for screen readers too. A plain string replaces it.
  function setMediaOrganiseStatus(busyText) {
    const ui = mediaOrganiseElements();
    if (!busyText) {
      ui.status.replaceChildren();
      ui.status.setAttribute('aria-busy', 'false');
      ui.dialog.setAttribute('aria-busy', 'false');
      ui.list.classList.remove('is-busy');
      return;
    }
    const spinner = document.createElement('span');
    spinner.className = 'media-scan-spinner media-organise-spinner';
    spinner.setAttribute('aria-hidden', 'true');
    ui.status.replaceChildren(spinner, document.createTextNode(busyText));
    ui.status.setAttribute('aria-busy', 'true');
    ui.dialog.setAttribute('aria-busy', 'true');
    ui.list.classList.add('is-busy');
  }

  async function checkMediaOrganise() {
    const ui = mediaOrganiseElements();
    if (mediaOrganiseBusy) return;
    mediaOrganiseBusy = true;
    ui.check.disabled = true;
    ui.apply.disabled = true;
    setMediaOrganiseStatus('Reading the media folder…');
    try {
      // New files dropped by hand into a person folder become that person's
      // media before the plan is drawn, so the check sees them as linked.
      const adopted = await adoptMediaInPersonFolders();
      if (mediaOrganiseUsesFolder()) {
        const scanned = await scanMediaOrganiseWithFolder();
        mediaOrganisePlanState = { ...scanned.plan, unusedFolders: scanned.unusedFolders || [] };
        renderMediaOrganisePlan(mediaOrganisePlanState, adopted);
      } else {
        const body = await scanMediaOrganiseWithHelper();
        mediaOrganisePlanState = mediaOrganisePlanOf(body.plan);
        renderMediaOrganisePlan(mediaOrganisePlanState);
      }
      if (adopted) ui.summary.textContent = `${mediaOrganiseCount(adopted, 'new file')} in person folders adopted as that person's media. ${ui.summary.textContent}`;
      setMediaOrganiseStatus('');
    } catch (error) {
      ui.summary.textContent = error?.message || 'The media folder could not be read.';
      ui.list.replaceChildren();
      setMediaOrganiseStatus('');
    } finally {
      mediaOrganiseBusy = false;
      ui.check.disabled = false;
    }
  }

  // File names more than one media file shares, for the rewrite guards. Read
  // from the folder open in the tab when it is, else from the media index.
  async function mediaOrganiseAmbiguousNames() {
    const core = mediaOrganiseHelpers();
    const files = mediaOrganiseUsesFolder() ? await collectMediaOrganiseFiles() : [];
    if (!files.length && state.mediaIndex) {
      for (const filesOfName of state.mediaIndex.byName.values()) {
        for (const file of filesOfName) files.push({ relativePath: state.mediaRelativePaths.get(file) || file.name });
      }
    }
    return core.computeMediaOrganiseState(state.gedcomRecords, mediaOrganisePersonDetails(), files, {}).ambiguousNames || new Set();
  }

  async function applyMediaOrganise() {
    const ui = mediaOrganiseElements();
    if (!mediaOrganisePlanState || mediaOrganiseBusy) return;
    const folderMode = mediaOrganiseUsesFolder();
    mediaOrganiseBusy = true;
    ui.apply.disabled = true;
    ui.check.disabled = true;
    setMediaOrganiseStatus('Organising media files…');
    try {
      const ambiguousNames = await mediaOrganiseAmbiguousNames();
      const result = folderMode ? await applyMediaOrganiseWithFolder(mediaOrganisePlanState, ambiguousNames) : await applyMediaOrganiseWithHelper();
      // The GEDCOM now points at the files' new places.
      const nextText = result.gedcomText || '';
      if (nextText && nextText !== (state.gedcomText || serializeGedcomRecords(state.gedcomRecords))) {
        state.gedcomText = nextText;
        state.gedcomRecords = splitGedcomRecords(nextText);
        reparseGedcomRecords();
        markGedcomDirty();
      }
      // Card images follow the files they were picked from.
      applyMediaOrganiseHeroRenames(result.renames || []);
      // Every FILE line naming a media file of this folder ends up pointing at
      // its place here, however it spelled the path before (an old install's
      // absolute path, a folder since renamed).
      if (folderMode) {
        const core = mediaOrganiseHelpers();
        const repointed = core.repointGedcomFiles(
          state.gedcomText || serializeGedcomRecords(state.gedcomRecords),
          await collectMediaOrganiseFiles(),
          { mediaFolderName: mediaFolderNameForTree(), archiveFolder: mediaOrganiseElements().archive.value.trim() || 'Archive' }
        );
        if (repointed !== (state.gedcomText || serializeGedcomRecords(state.gedcomRecords))) {
          state.gedcomText = repointed;
          state.gedcomRecords = splitGedcomRecords(repointed);
          reparseGedcomRecords();
          markGedcomDirty();
        }
      }
      savePrimaryMedia();
      saveAdditionalMedia();
      // New files dropped by hand into a person folder while organising become
      // that person's media, so nothing waits for the next check.
      const adopted = await adoptMediaInPersonFolders();
      if (adopted) ui.status.textContent = `${mediaOrganiseCount(adopted, 'new file')} in person folders adopted as that person's media. `;
      // Re-read the media folder so previews, links and the Media Library show the new paths.
      if (folderMode) await indexMediaDirectory(state.mediaDirectoryHandle);
      // Card images and cached previews belong to the files' old places.
      releaseMediaUrls();
      state.mediaLibraryCache = null;
      state.mediaLibraryCacheKey = '';
      await persistActiveSession();
      if (state.selectedId) setFocus(state.selectedId, true); else render();
      setMediaOrganiseStatus('');
      ui.status.textContent = mediaOrganiseResultLine(result.summary || {}, result.unsupported || []);
      ui.list.replaceChildren();
      ui.summary.textContent = 'The plan above has been carried out. Check again to see what is left.';
      ui.apply.disabled = true;
      mediaOrganisePlanState = null;
      // The tree now differs from the file; saving it writes the new paths.
      if (state.gedcomDirty) await saveGedcomFile({ interactive: true });
    } catch (error) {
      setMediaOrganiseStatus('');
      ui.status.textContent = error?.message || 'The media folder could not be organised.';
      ui.apply.disabled = false;
    } finally {
      mediaOrganiseBusy = false;
      ui.check.disabled = false;
    }
  }

  function mediaOrganiseResultLine(summary, unsupported = []) {
    const parts = [];
    if (summary.moved) parts.push(`${summary.moved} moved`);
    if (summary.copied) parts.push(`${summary.copied} copied`);
    if (summary.replaced) parts.push(`${summary.replaced} replaced`);
    if (summary.archived) parts.push(`${summary.archived} archived`);
    if (summary.missing) parts.push(`${summary.missing} missing`);
    if (summary.failed) parts.push(`${summary.failed} failed`);
    const done = parts.length ? `Done: ${parts.join(', ')}.` : 'Nothing needed moving.';
    const left = unsupported.length ? ` ${mediaOrganiseCount(unsupported.length, 'FILE line')} outside the media folder were left unchanged.` : '';
    return state.gedcomDirty ? `${done}${left} Save to GEDCOM keeps the new file paths.` : `${done}${left}`;
  }

  // Moves each hero image choice with its file: a full-path choice stays a full
  // path, a file-name choice keeps the file name.
  function applyMediaOrganiseHeroRenames(renames) {
    const changes = new Map();
    for (const { from, to } of renames) changes.set(normalizeMediaPath(from), to);
    let fullPath = false;
    for (const stored of state.primaryMedia.values()) if (stored.includes('/')) { fullPath = true; break; }
    // Saved choices are usually file names, but accept a full path too.
    if (!fullPath) {
      try { for (const stored of Object.values(readSelection(state.primaryMediaKey) || {})) if (typeof stored === 'string' && stored.includes('/')) { fullPath = true; break; } } catch { }
    }
    let changed = false;
    for (const [personId, stored] of [...state.primaryMedia]) {
      const to = changes.get(normalizeMediaPath(stored));
      if (!to || to === stored) continue;
      state.primaryMedia.set(personId, fullPath ? to : splitName(to));
      changed = true;
    }
    return changed;
  }

  // Opened from the Tree Maintenance page (Settings > Tree Maintenance).
  const mediaOrganiseDialog = mediaOrganiseDialogElement();
  if (mediaOrganiseDialog) {
    mediaOrganiseDialog.querySelector('#closeMediaOrganise').addEventListener('click', () => mediaOrganiseDialog.close());
    mediaOrganiseDialog.querySelector('#mediaOrganiseCheck').addEventListener('click', checkMediaOrganise);
    mediaOrganiseDialog.querySelector('#mediaOrganiseApply').addEventListener('click', applyMediaOrganise);
  }

  // ---------------------------------------------------------------------------
  // 16. Duplicate media files (exact copies, removal and archiving)
  // ---------------------------------------------------------------------------

  // Two files are duplicates only when their contents are identical: the same
  // bytes, whatever the files are called. A file used as a card image or attached
  // to a life event is never offered, and neither are the other copies in its
  // group. The groups come from helpers/media-organise.js, which the local helper
  // uses too, so the list matches whatever does the reading.

  const duplicateScanExtensions = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'pdf'];

  function duplicateCore() {
    if (!globalThis.KinshipMediaOrganise) {
      throw new Error('The media folder helper did not load. Reload the page and try again.');
    }
    return globalThis.KinshipMediaOrganise;
  }

  // A shareable file address for the media folder: a directory of its own, or the
  // local helper's /media/ route. Everything the helpers compare is sent there.
  function duplicateRequest() {
    const request = {
      people: mediaOrganisePersonDetails(),
      gedcomText: state.gedcomText || serializeGedcomRecords(state.gedcomRecords),
      heroPicks: Object.fromEntries(savedHeroPicks())
    };
    // Kinship Atlas.exe reads the tree from its own GEDCOM, so its requests stay
    // small; other helpers are sent the records as well.
    if (!state.mediaHelper?.readsPrimaryGedcom) request.records = state.gedcomRecords;
    return request;
  }

  // Chatty text for a file size.
  function duplicateSize(bytes) {
    const value = Number(bytes) || 0;
    if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
    if (value >= 1024) return `${Math.round(value / 1024)} KB`;
    return `${value} B`;
  }

  // The card image choices and the media on life events, for this tree. A group
  // holding one of these is left alone, so a photo in use is never removed.
  function duplicateLinkKeys(records) {
    const core = duplicateCore();
    const heroKeys = new Set();
    for (const stored of savedHeroPicks().values()) {
      const path = typeof stored === 'string' ? stored : stored?.path;
      if (path) heroKeys.add(normalizeMediaPath(path));
    }
    const eventKeys = new Set();
    for (const record of records) {
      if (record.tag !== 'INDI' && record.tag !== 'FAM') continue;
      let inEvent = false;
      for (const line of record.lines || []) {
        const match = /^(\d+)\s+(\S+)\s*(.*)$/.exec(line.replace(/\r$/, ''));
        if (!match) continue;
        const level = Number(match[1]);
        const tag = match[2].toUpperCase();
        if (level === 1) inEvent = core.EVENT_TAGS.has(tag);
        if (inEvent && tag === 'FILE' && level >= 2 && match[3].trim()) eventKeys.add(normalizeMediaPath(match[3].trim()));
      }
    }
    return { heroKeys, eventKeys };
  }

  // A web address for a file, for thumbnails and for opening a PDF: the object
  // URL the media library already holds, or a copy fetched from the helper.
  async function duplicatePreviewUrl(entry) {
    if (!entry) return '';
    if (entry.file?.kinshipUrl) return entry.file.kinshipUrl;
    if (entry.file) return mediaUrl(entry.file);
    if (entry.url) return entry.url;
    const relative = entry.relativePath || '';
    if (!relative) return '';
    try {
      const response = await fetch(`/media/${relative.split('/').map(encodeURIComponent).join('/')}`);
      if (!response.ok) return '';
      return URL.createObjectURL(await response.blob());
    } catch {
      return '';
    }
  }

  // A small thumbnail for an image, and a "PDF" tile for a document.
  function duplicateThumbnail(entry) {
    if (/\.pdf$/i.test(entry.name || '')) {
      const tile = document.createElement('span');
      tile.className = 'duplicate-media-thumb is-pdf';
      tile.textContent = 'PDF';
      return tile;
    }
    const image = document.createElement('img');
    image.className = 'duplicate-media-thumb';
    image.alt = '';
    image.loading = 'lazy';
    duplicatePreviewUrl(entry).then((url) => { if (url) image.src = url; });
    return image;
  }

  // Groups of identical files, grouped here when the folder is open in this tab,
  // or by the local helper when it is the one holding the folder.
  async function findDuplicateMedia() {
    if (!state.people.size) throw new Error('Open a GEDCOM first.');
    if (!state.mediaDirectoryHandle && !state.mediaHelper?.findDuplicates) {
      throw new Error('Choose or link a media folder in this menu first. The local helper can also do this when it is running.');
    }
    const core = duplicateCore();
    const { heroKeys, eventKeys } = duplicateLinkKeys(state.gedcomRecords);
    if (state.mediaDirectoryHandle) {
      // The folder is open here: read and hash its files in this tab.
      const files = [];
      const entries = new Map();
      const walk = async (directory, prefix) => {
        for await (const [name, handle] of directory.entries()) {
          const relativePath = prefix ? `${prefix}/${name}` : name;
          if (handle.kind === 'directory') { await walk(handle, relativePath); continue; }
          if (!core.isMediaFile(name)) continue;
          const file = await handle.getFile();
          const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
          const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
          const key = normalizeMediaPath(relativePath);
          files.push({ relativePath, name, size: file.size, hash, key });
          entries.set(key, file);
        }
      };
      await walk(state.mediaDirectoryHandle, '');
      // Who each file is linked to, so an identical file shared by several
      // people can be told apart from one held by a single person.
      const organised = core.computeMediaOrganiseState(state.gedcomRecords, mediaOrganisePersonDetails(), files, {
        heroPicks: new Map(Object.entries(savedHeroPicks())),
        softNamedFolders: mediaOrganiseSoftNamedFolders()
      });
      return {
        mediaPath: '',
        mediaFolder: state.mediaDirectoryHandle.name,
        groups: core.groupDuplicates(files.map((file) => ({ ...file, personIds: organised.owners.get(file.key) || [] })), {
          heroKeys: [...heroKeys],
          eventKeys: [...eventKeys],
          archiveFolder: organised.archiveFolder
        }).map((group) => ({
          hash: group.hash,
          bytes: group.bytes,
          protected: group.protected,
          shared: group.files.every((file) => (file.personIds || []).length > 1),
          files: group.files.map((file) => ({
            relativePath: file.relativePath,
            name: file.name,
            folder: mediaFolderOf(file.relativePath),
            size: file.size,
            keeper: file.relativePath === group.keeper.relativePath,
            file: entries.get(file.key)
          }))
        }))
      };
    }
    const response = await fetch('/api/duplicates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(duplicateRequest())
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'The local helper could not check the media folder for duplicates.');
    return {
      mediaPath: typeof body.mediaPath === 'string' ? body.mediaPath : (state.mediaHelper?.mediaPath || ''),
      mediaFolder: typeof body.mediaFolder === 'string' ? body.mediaFolder : (state.mediaHelper?.folder || ''),
      groups: (body.groups || []).map((group) => ({
        hash: group.hash,
        bytes: group.bytes,
        protected: group.protected,
        shared: group.shared,
        files: (group.files || []).map((file) => ({
          relativePath: file.relativePath,
          name: file.name,
          // Older helpers leave the folder out: read it from the relative path.
          folder: typeof file.folder === 'string' ? file.folder : mediaFolderOf(file.relativePath),
          size: file.size,
          keeper: file.keeper,
          owners: (file.owners || []).map((id) => state.people.get(id)?.name).filter(Boolean)
        }))
      }))
    };
  }

  // How a file's folder reads in the list. The media folder's own folder is the
  // root, which is only true for files left directly in it; an older helper may
  // send the whole path, so the part after the media folder's name is used.
  function duplicateFolderLabel(folder) {
    let name = String(folder || '').replace(/\\/g, '/').trim();
    const mediaFolder = state.mediaDirectoryHandle?.name || state.mediaHelper?.mediaFolder || state.mediaHelper?.folder || '';
    if (mediaFolder && normalizeMediaPath(name).includes(normalizeMediaPath(`/${mediaFolder}/`))) {
      const parts = name.split('/');
      const index = parts.findIndex((part) => part.toLocaleLowerCase() === mediaFolder.toLocaleLowerCase());
      if (index >= 0) name = parts.slice(index + 1).join('/');
    }
    return name || '(media folder root)';
  }

  // The tick box key for one copy.
  function duplicateKey(group, file) {
    return `${group.hash}|${file.relativePath}`;
  }

  // Removes the ticked copies: deleted outright, or copied into the archive
  // folder first, with their GEDCOM links dropped. The kept copy is untouched.
  async function removeDuplicateMedia(groups, selected, mode) {
    const core = duplicateCore();
    const work = groups.map((group) => ({ group, files: group.files.filter((file) => selected.has(duplicateKey(group, file))) }))
      .filter((item) => item.files.length);
    if (!work.length) return { removed: [], failed: [] };
    if (work.some((item) => item.files.some((file) => file.keeper))) {
      throw new Error('The copy that is kept cannot be removed. Clear its tick and try again.');
    }
    const archiveFolder = duplicateElements().archive.value.trim() || 'Archive';
    let gedcomText = state.gedcomText || serializeGedcomRecords(state.gedcomRecords);
    const removed = [];
    const failed = [];
    if (state.mediaDirectoryHandle) {
      // The folder is open here: copy and delete the files in this tab.
      const directoryHandle = state.mediaDirectoryHandle;
      const stamp = new Date().toISOString().slice(0, 10);
      for (const { files } of work) {
        for (const file of files) {
          try {
            const segments = file.relativePath.split('/');
            let parent = directoryHandle;
            for (const segment of segments.slice(0, -1)) parent = await parent.getDirectoryHandle(segment);
            const handle = await parent.getFileHandle(segments.at(-1));
            if (mode === 'archive') {
              let archive = directoryHandle;
              for (const segment of `${archiveFolder}/${stamp}`.split('/')) archive = await archive.getDirectoryHandle(segment, { create: true });
              const taken = new Set();
              for (const name of await Array.fromAsync(archive.keys())) taken.add(name.toLocaleLowerCase());
              const name = taken.has(segments.at(-1).toLocaleLowerCase()) ? core.uniqueName(segments.at(-1), taken) : segments.at(-1);
              await core.placeMediaFile(handle, archive, name);
            }
            await parent.removeEntry(segments.at(-1));
            gedcomText = core.removeGedcomFileReferences(gedcomText, file.relativePath);
            removed.push({ file: file.relativePath, action: mode });
          } catch (error) {
            failed.push({ file: file.relativePath, error: error?.message || 'The file could not be removed.' });
          }
        }
      }
      return { gedcomText, removed, failed };
    }
    for (const { group, files } of work) {
      const response = await fetch('/api/duplicates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...duplicateRequest(),
          apply: true,
          mode,
          archiveFolder,
          keep: group.files.find((file) => file.keeper)?.relativePath || '',
          files: files.map((file) => file.relativePath),
          gedcomText
        })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        for (const file of files) failed.push({ file: file.relativePath, error: body.error || 'The local helper could not remove the file.' });
        continue;
      }
      gedcomText = body.gedcomText || gedcomText;
      removed.push(...(body.removed || []));
      failed.push(...(body.failed || []));
    }
    return { gedcomText, removed, failed };
  }

  // The dialog -----------------------------------------------------------------

  let duplicateGroups = [];
  let duplicateBusy = false;
  let duplicateFolder = '';
  const duplicateSelected = new Set();

  function duplicateElements() {
    const dialog = document.querySelector('#duplicateMediaDialog');
    return {
      dialog,
      list: dialog.querySelector('#duplicateMediaList'),
      summary: dialog.querySelector('#duplicateMediaSummary'),
      folder: dialog.querySelector('#duplicateMediaFolder'),
      status: dialog.querySelector('#duplicateMediaStatus'),
      archive: dialog.querySelector('#duplicateMediaArchive'),
      scan: dialog.querySelector('#duplicateMediaScanButton'),
      selectAll: dialog.querySelector('#duplicateMediaSelectAll'),
      applyArchive: dialog.querySelector('#duplicateMediaArchiveButton'),
      applyDelete: dialog.querySelector('#duplicateMediaDeleteButton'),
      selected: dialog.querySelector('#duplicateMediaSelected')
    };
  }

  // Shows the media folder the scan read, as its full disk path when the local
  // helper knows it, so every row's folder below can be placed.
  function setDuplicateFolder(mediaPath, mediaFolder) {
    const ui = duplicateElements();
    const name = mediaFolder || state.mediaDirectoryHandle?.name || state.mediaHelper?.folder || '';
    const path = mediaPath || state.mediaHelper?.mediaPath || (state.mediaDirectoryHandle ? '' : '');
    duplicateFolder = path || name;
    ui.folder.hidden = !duplicateFolder;
    ui.folder.replaceChildren();
    if (!duplicateFolder) return;
    const label = document.createElement('span');
    label.className = 'duplicate-media-folder-label';
    label.textContent = 'Media folder checked';
    const value = document.createElement('code');
    value.textContent = duplicateFolder;
    ui.folder.append(label, value);
  }

  // Every copy that may be ticked: the extras, not the kept files, and never a
  // group held by a card image or life event.
  function duplicateRemovableKeys() {
    const keys = [];
    for (const group of duplicateGroups) {
      if (group.protected) continue;
      for (const file of group.files) if (!file.keeper) keys.push(duplicateKey(group, file));
    }
    return keys;
  }

  function syncDuplicateSelectAll() {
    const ui = duplicateElements();
    const keys = duplicateRemovableKeys();
    ui.selectAll.disabled = duplicateBusy || !keys.length;
    const chosen = keys.filter((key) => duplicateSelected.has(key)).length;
    ui.selectAll.checked = keys.length > 0 && chosen === keys.length;
    ui.selectAll.indeterminate = chosen > 0 && chosen < keys.length;
  }

  // The spinning wheel and text while the scan or a removal runs.
  function setDuplicateBusy(on, text = 'Looking for identical files…') {
    const ui = duplicateElements();
    ui.scan.disabled = Boolean(on);
    ui.dialog.setAttribute('aria-busy', on ? 'true' : 'false');
    ui.list.classList.toggle('is-busy', Boolean(on));
    ui.status.setAttribute('aria-busy', on ? 'true' : 'false');
    if (!on) {
      ui.status.replaceChildren();
      return;
    }
    const spinner = document.createElement('span');
    spinner.className = 'media-scan-spinner media-organise-spinner';
    spinner.setAttribute('aria-hidden', 'true');
    ui.status.replaceChildren(spinner, document.createTextNode(text));
  }

  function syncDuplicateSelection() {
    const ui = duplicateElements();
    const count = duplicateSelected.size;
    ui.selected.textContent = count ? `${count} cop${count === 1 ? 'y' : 'ies'} selected` : '';
    ui.applyDelete.disabled = duplicateBusy || !count;
    ui.applyArchive.disabled = duplicateBusy || !count;
    syncDuplicateSelectAll();
  }

  // Select all / Deselect all: ticks every removable copy, or clears them all.
  function toggleDuplicateSelectAll(select) {
    duplicateSelected.clear();
    if (select) for (const key of duplicateRemovableKeys()) duplicateSelected.add(key);
    for (const box of duplicateElements().dialog.querySelectorAll('.duplicate-media-row input[type=checkbox]')) {
      box.checked = duplicateSelected.has(box.dataset.duplicateKey);
    }
    syncDuplicateSelection();
  }

  function renderDuplicateGroups(groups) {
    const ui = duplicateElements();
    ui.list.replaceChildren();
    if (!groups.length) {
      ui.summary.textContent = 'Scan complete: no duplicate images or PDFs found. No folder holds more than one copy of the same file.';
      showToast('Scan complete: no duplicate images or PDFs found.');
      return;
    }
    const extraCopies = groups.reduce((total, group) => total + group.files.length - 1, 0);
    const protectedGroups = groups.filter((group) => group.protected).length;
    ui.summary.textContent = `${groups.length} group${groups.length === 1 ? '' : 's'} of identical files in the same folder, ${extraCopies} extra cop${extraCopies === 1 ? 'y' : 'ies'}${protectedGroups ? `, ${protectedGroups} in use by a card image or life event so left alone` : ''}.`;
    for (const group of groups) {
      const section = document.createElement('section');
      section.className = `duplicate-media-group${group.protected ? ' is-protected' : ''}`;
      const heading = document.createElement('h4');
      const where = duplicateFolderLabel(group.folder || group.keeper.folder || '');
      heading.textContent = `${duplicateSize(group.bytes)} · ${group.files.length} copies in ${where}${group.protected ? ' · in use, so it is left alone' : ''}`;
      section.append(heading);
      for (const file of group.files) {
        const row = document.createElement('label');
        row.className = `duplicate-media-row${file.keeper ? ' is-keeper' : ''}`;
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.disabled = Boolean(file.keeper) || group.protected;
        const selectionKey = duplicateKey(group, file);
        box.dataset.duplicateKey = selectionKey;
        box.checked = duplicateSelected.has(selectionKey);
        box.addEventListener('change', () => {
          if (box.checked) duplicateSelected.add(selectionKey);
          else duplicateSelected.delete(selectionKey);
          syncDuplicateSelection();
        });
        row.append(box, duplicateThumbnail(file));
        const name = document.createElement('span');
        name.className = 'duplicate-media-name';
        // The folder comes first: copies of one photo often share a file name,
        // and the folder is what tells them apart when choosing a copy to keep.
        const folderLabel = document.createElement('span');
        folderLabel.className = 'duplicate-media-folder-name';
        folderLabel.textContent = duplicateFolderLabel(file.folder);
        const link = document.createElement('a');
        link.href = '#';
        link.className = 'duplicate-media-file-name';
        link.textContent = file.name || file.relativePath;
        link.title = `Open ${file.relativePath} in a new window`;
        link.addEventListener('click', async (event) => {
          event.preventDefault();
          const url = await duplicatePreviewUrl(file);
          if (url) window.open(url, '_blank', 'noopener');
          else showToast(`"${file.relativePath}" could not be opened. It may no longer be in the media folder.`);
        });
        const detail = document.createElement('span');
        detail.className = 'duplicate-media-detail';
        detail.textContent = `${file.owners?.length ? ` · ${file.owners.join(', ')}` : ''}`;
        name.append(folderLabel, document.createTextNode(' / '), link, detail);
        const keep = document.createElement('span');
        keep.className = 'duplicate-media-keep';
        keep.textContent = file.keeper ? 'Kept' : '';
        row.append(name, keep);
        section.append(row);
      }
      ui.list.append(section);
    }
  }

  async function scanDuplicateMedia() {
    const ui = duplicateElements();
    if (duplicateBusy) return;
    duplicateBusy = true;
    duplicateSelected.clear();
    ui.list.replaceChildren();
    ui.applyDelete.disabled = true;
    ui.applyArchive.disabled = true;
    setButtonContent(ui.scan, 'scanFace', 'Scanning…');
    setDuplicateBusy(true);
    try {
      setDuplicateBusy(true, 'Reading and hashing the media folder… this can take a while for large folders.');
      const found = await findDuplicateMedia();
      duplicateGroups = found.groups || [];
      setDuplicateFolder(found.mediaPath, found.mediaFolder);
      renderDuplicateGroups(duplicateGroups);
    } catch (error) {
      duplicateGroups = [];
      ui.summary.textContent = error?.message || 'The media folder could not be checked for duplicates.';
      showToast(error?.message || 'The media folder could not be checked for duplicates.');
    } finally {
      duplicateBusy = false;
      setDuplicateBusy(false);
      setButtonContent(ui.scan, 'scanFace', 'Scan for duplicates');
      syncDuplicateSelection();
    }
  }

  // Drops the removed files from the index, the library cache and the records, so
  // nothing keeps showing a file that is gone, then saves the GEDCOM.
  async function afterDuplicateRemoval(result, removedPaths) {
    const nextText = result.gedcomText || '';
    if (nextText && nextText !== (state.gedcomText || serializeGedcomRecords(state.gedcomRecords))) {
      state.gedcomText = nextText;
      state.gedcomRecords = splitGedcomRecords(nextText);
      reparseGedcomRecords();
      markGedcomDirty();
    }
    if (state.mediaIndex) {
      for (const [key, files] of [...state.mediaIndex.byName]) {
        const remaining = files.filter((file) => !removedPaths.has(normalizeMediaPath(state.mediaRelativePaths.get(file) || file.name)));
        if (!remaining.length) state.mediaIndex.byName.delete(key);
        else if (remaining.length !== files.length) state.mediaIndex.byName.set(key, remaining);
      }
    }
    // Previews and face results belong to files that may be gone now.
    state.mediaLibraryCache = null;
    state.mediaLibraryCacheKey = '';
    state.mediaFaceAnalysis = null;
    releaseMediaUrls();
    if (state.mediaDirectoryHandle) await indexMediaDirectory(state.mediaDirectoryHandle);
    await persistActiveSession();
    if (state.selectedId) setFocus(state.selectedId, true); else render();
    if (state.gedcomDirty) await saveGedcomFile({ interactive: true });
  }

  async function applyDuplicateRemoval(mode) {
    const ui = duplicateElements();
    if (duplicateBusy || !duplicateSelected.size) return;
    const count = duplicateSelected.size;
    const outcome = mode === 'delete' ? 'delete these files for good' : 'move these files into the archive folder';
    if (!window.confirm(`Remove ${count} duplicate file${count === 1 ? '' : 's'} and unlink ${count === 1 ? 'it' : 'them'} from every person record?\n\nThis will ${outcome}. The copies that are kept stay as they are.`)) return;
    duplicateBusy = true;
    ui.applyDelete.disabled = true;
    ui.applyArchive.disabled = true;
    setDuplicateBusy(true, mode === 'delete' ? 'Deleting duplicate files…' : 'Moving duplicate files to the archive…');
    try {
      const result = await removeDuplicateMedia(duplicateGroups, duplicateSelected, mode);
      const removedPaths = new Set((result.removed || []).map((item) => normalizeMediaPath(item.file)));
      await afterDuplicateRemoval(result, removedPaths);
      const failed = result.failed || [];
      const removedCount = (result.removed || []).length;
      ui.summary.textContent = `${removedCount} file${removedCount === 1 ? '' : 's'} ${mode === 'delete' ? 'deleted' : 'archived'}${failed.length ? `; ${failed.length} could not be removed (${failed[0].error})` : ''}.`;
      duplicateGroups = duplicateGroups
        .map((group) => ({ ...group, files: group.files.filter((file) => !removedPaths.has(normalizeMediaPath(file.relativePath))) }))
        .filter((group) => group.files.length > 1);
      duplicateSelected.clear();
      renderDuplicateGroups(duplicateGroups);
    } catch (error) {
      ui.summary.textContent = error?.message || 'The duplicate files could not be removed.';
    } finally {
      duplicateBusy = false;
      setDuplicateBusy(false);
      syncDuplicateSelection();
    }
  }

  function openDuplicateMediaDialog() {
    const ui = duplicateElements();
    duplicateGroups = [];
    duplicateSelected.clear();
    ui.list.replaceChildren();
    ui.archive.value = 'Archive';
    ui.summary.textContent = 'Looks for exact copies (the same bytes, any file name) sitting in the same folder: duplicate copies in a person\'s own folder, in the media folder root and in the archive folder are reported.';
    ui.status.replaceChildren();
    ui.applyDelete.disabled = true;
    ui.applyArchive.disabled = true;
    ui.scan.disabled = false;
    setButtonContent(ui.scan, 'scanFace', 'Scan for duplicates');
    if (!state.gedcomRecords.length) ui.summary.textContent = 'Open a GEDCOM first.';
    else if (!state.mediaDirectoryHandle && !state.mediaHelper?.findDuplicates) {
      ui.summary.textContent = 'Choose or link a media folder in this menu first. The local helper can also do this when it is running.';
    }
    setDuplicateFolder('', '');
    syncDuplicateSelection();
    showModalFocused(ui.dialog);
  }

  // Opened from the Tree Maintenance page (Settings > Tree Maintenance).
  const duplicateDialog = document.querySelector('#duplicateMediaDialog');
  if (duplicateDialog) {
    duplicateDialog.querySelector('#closeDuplicateMedia').addEventListener('click', () => duplicateDialog.close());
    duplicateDialog.querySelector('#duplicateMediaScanButton').addEventListener('click', scanDuplicateMedia);
    duplicateDialog.querySelector('#duplicateMediaDeleteButton').addEventListener('click', () => applyDuplicateRemoval('delete'));
    duplicateDialog.querySelector('#duplicateMediaArchiveButton').addEventListener('click', () => applyDuplicateRemoval('archive'));
    duplicateDialog.querySelector('#duplicateMediaSelectAll').addEventListener('change', (event) => toggleDuplicateSelectAll(event.target.checked));
  }
// ---------------------------------------------------------------------------
// 17. Orphan records (people with no family links)
// ---------------------------------------------------------------------------

// An orphan record is a person who is not connected to anyone else: no parent
// (including a guardian or adopting parent), no child, no spouse or partner,
// and no sibling. Such a person never appears on another person's card or in a
// relationship view, so the record is very likely one left behind by an
// import. The screen lists them and removes the ones the user picks; deleting
// a record also removes its own life events and life events that were kept on
// a family record only for that person, exactly as deleting one person does.

let orphanRecords = [];
let orphanBusy = false;
const orphanSelected = new Set();

function orphanElements() {
  const dialog = document.querySelector('#orphanRecordsDialog');
  return {
    dialog,
    list: dialog.querySelector('#orphanRecordsList'),
    summary: dialog.querySelector('#orphanRecordsSummary'),
    status: dialog.querySelector('#orphanRecordsStatus'),
    scan: dialog.querySelector('#orphanRecordsScanButton'),
    selectAll: dialog.querySelector('#orphanRecordsSelectAll'),
    deleteButton: dialog.querySelector('#orphanRecordsDeleteButton'),
    selected: dialog.querySelector('#orphanRecordsSelected')
  };
}

// Parents, children, spouses and siblings, each counted once.
function orphanLinksFor(personId) {
  const parents = new Set();
  const children = new Set();
  const spouses = new Set();
  const siblings = new Set();
  // Families this person points at, plus any family that names them, in case
  // the back references (FAMC/FAMS) are missing.
  const familyIds = new Set([
    ...(state.people.get(personId)?.parentFamilyIds || []),
    ...(state.people.get(personId)?.spouseFamilyIds || [])
  ]);
  for (const family of state.families.values()) {
    if ([family.husbandId, family.wifeId].includes(personId) || family.childIds.includes(personId)) familyIds.add(family.id);
  }
  for (const familyId of familyIds) {
    const family = state.families.get(familyId);
    if (!family) continue;
    const isChild = family.childIds.includes(personId);
    const isSpouse = family.husbandId === personId || family.wifeId === personId;
    if (isChild) {
      if (family.husbandId && family.husbandId !== personId) parents.add(family.husbandId);
      if (family.wifeId && family.wifeId !== personId) parents.add(family.wifeId);
      for (const childId of family.childIds) if (childId && childId !== personId) siblings.add(childId);
    }
    if (isSpouse) {
      if (family.husbandId && family.husbandId !== personId) spouses.add(family.husbandId);
      if (family.wifeId && family.wifeId !== personId) spouses.add(family.wifeId);
      for (const childId of family.childIds) if (childId && childId !== personId) children.add(childId);
    }
  }
  return {
    parents: parents.size,
    children: children.size,
    spouses: spouses.size,
    siblings: siblings.size,
    total: parents.size + children.size + spouses.size + siblings.size
  };
}

// Every person whose record names no other person at all.
function findOrphanRecords() {
  if (!state.people.size) throw new Error('Open a GEDCOM first.');
  const orphans = [];
  for (const person of state.people.values()) {
    const links = orphanLinksFor(person.id);
    if (links.total) continue;
    orphans.push({
      id: person.id,
      name: person.name,
      sex: person.sex,
      birth: person.events.find((event) => event.type === 'BIRT')?.date || '',
      death: person.events.find((event) => event.type === 'DEAT')?.date || '',
      place: person.events.find((event) => event.type === 'BIRT')?.place || '',
      events: person.events.length,
      media: person.mediaPaths.length
    });
  }
  orphans.sort((left, right) => left.name.localeCompare(right.name, undefined, { sensitivity: 'base' }));
  return orphans;
}

function syncOrphanSelection() {
  const ui = orphanElements();
  const count = orphanSelected.size;
  ui.selected.textContent = count ? `${count} record${count === 1 ? '' : 's'} selected` : '';
  ui.deleteButton.disabled = orphanBusy || !count;
  ui.selectAll.disabled = orphanBusy || !orphanRecords.length;
  ui.selectAll.checked = orphanRecords.length > 0 && count === orphanRecords.length;
  ui.selectAll.indeterminate = count > 0 && count < orphanRecords.length;
}

function renderOrphanRecords(records) {
  const ui = orphanElements();
  ui.list.replaceChildren();
  if (!records.length) {
    ui.summary.textContent = 'No orphan records found: every person in this tree is linked to someone.';
    return;
  }
  ui.summary.textContent = `${records.length} ${records.length === 1 ? 'person' : 'people'} in this GEDCOM ${records.length === 1 ? 'has' : 'have'} no parent, child, spouse or sibling link.`;
  const section = document.createElement('section');
  section.className = 'duplicate-media-group';
  for (const record of records) {
    const row = document.createElement('label');
    row.className = 'duplicate-media-row orphan-record-row';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = orphanSelected.has(record.id);
    box.dataset.orphanId = record.id;
    box.addEventListener('change', () => {
      if (box.checked) orphanSelected.add(record.id);
      else orphanSelected.delete(record.id);
      syncOrphanSelection();
    });
    const name = document.createElement('span');
    name.className = 'duplicate-media-name';
    const button = document.createElement('a');
    button.href = '#';
    button.textContent = record.name;
    button.title = `Open ${record.name} in this tab`;
    button.addEventListener('click', (event) => {
      event.preventDefault();
      ui.dialog.close();
      setFocus(record.id, true);
    });
    const detail = document.createElement('span');
    detail.className = 'duplicate-media-detail';
    const life = [record.birth && `born ${record.birth}`, record.death && `died ${record.death}`].filter(Boolean).join(', ');
    detail.textContent = ` · @${record.id}@${life ? ` · ${life}` : ''}${record.place ? ` · ${record.place}` : ''} · ${record.events} event${record.events === 1 ? '' : 's'}${record.media ? ` · ${record.media} media` : ''}`;
    name.append(button, detail);
    row.append(box, name);
    section.append(row);
  }
  ui.list.append(section);
}

function setOrphanBusy(on, text = 'Looking for unlinked people…') {
  const ui = orphanElements();
  ui.scan.disabled = Boolean(on);
  ui.dialog.setAttribute('aria-busy', on ? 'true' : 'false');
  ui.list.classList.toggle('is-busy', Boolean(on));
  ui.status.setAttribute('aria-busy', on ? 'true' : 'false');
  if (!on) {
    ui.status.replaceChildren();
    return;
  }
  const spinner = document.createElement('span');
  spinner.className = 'media-scan-spinner media-organise-spinner';
  spinner.setAttribute('aria-hidden', 'true');
  ui.status.replaceChildren(spinner, document.createTextNode(text));
}

function toggleOrphanSelectAll(select) {
  orphanSelected.clear();
  if (select) for (const record of orphanRecords) orphanSelected.add(record.id);
  for (const box of orphanElements().dialog.querySelectorAll('input[data-orphan-id]')) box.checked = select;
  syncOrphanSelection();
}

async function scanOrphanRecords() {
  const ui = orphanElements();
  if (orphanBusy) return;
  orphanBusy = true;
  orphanSelected.clear();
  ui.list.replaceChildren();
  ui.summary.textContent = '';
  setButtonContent(ui.scan, 'scanFace', 'Scanning…');
  setOrphanBusy(true);
  try {
    // Let the spinning wheel paint before the scan runs, so it is seen even
    // though the scan itself is quick and synchronous.
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    orphanRecords = findOrphanRecords();
    renderOrphanRecords(orphanRecords);
  } catch (error) {
    orphanRecords = [];
    ui.summary.textContent = error?.message || 'The tree could not be checked for orphan records.';
  } finally {
    orphanBusy = false;
    setOrphanBusy(false);
    setButtonContent(ui.scan, 'scanFace', 'Scan for orphans');
    syncOrphanSelection();
  }
}

async function deleteSelectedOrphanRecords() {
  const ui = orphanElements();
  if (orphanBusy || !orphanSelected.size) return;
  const chosen = orphanRecords.filter((record) => orphanSelected.has(record.id));
  if (!chosen.length) return;
  const remaining = state.people.size - chosen.length;
  if (remaining < 1) {
    ui.status.textContent = 'At least one person must stay in the tree. Clear some ticks and try again.';
    return;
  }
  const labels = chosen.map((record) => record.name).join(', ');
  if (!window.confirm(`Delete ${chosen.length} orphan record${chosen.length === 1 ? '' : 's'}?\n\n${labels}\n\nTheir life events go with them; sources and media files are kept. The GEDCOM is saved afterwards.`)) return;
  orphanBusy = true;
  ui.deleteButton.disabled = true;
  setOrphanBusy(true, `Deleting ${chosen.length} orphan record${chosen.length === 1 ? '' : 's'}…`);
  try {
    let deleted = 0;
    let failed = 0;
    for (const record of chosen) {
      // A person may become linked (or vanish) as earlier records are removed.
      if (!state.people.has(record.id) || orphanLinksFor(record.id).total) { failed += 1; continue; }
      const plan = planPersonDeletion(record.id);
      if (!plan) { failed += 1; continue; }
      deletePersonRecord(plan);
      deleted += 1;
    }
    orphanRecords = findOrphanRecords();
    orphanSelected.clear();
    renderOrphanRecords(orphanRecords);
    ui.status.textContent = `Deleted ${deleted} record${deleted === 1 ? '' : 's'}${failed ? `; ${failed} could not be removed (they are linked after all)` : ''}.`;
    // The tree changed, so write it back through the normal save path.
    if (state.gedcomDirty) await saveGedcomFile({ interactive: true });
  } catch (error) {
    ui.status.textContent = error?.message || 'The orphan records could not be deleted.';
  } finally {
    orphanBusy = false;
    setOrphanBusy(false);
    syncOrphanSelection();
  }
}

function openOrphanRecordsDialog() {
  const ui = orphanElements();
  orphanRecords = [];
  orphanSelected.clear();
  ui.list.replaceChildren();
  ui.status.replaceChildren();
  ui.summary.textContent = 'People in this GEDCOM with no parent, child, spouse or sibling link.';
  if (!state.people.size) ui.summary.textContent = 'Open a GEDCOM first.';
  setButtonContent(ui.scan, 'scanFace', 'Scan for orphans');
  ui.scan.disabled = false;
  syncOrphanSelection();
  showModalFocused(ui.dialog);
}

// Opened from the Tree Maintenance page (Settings > Tree Maintenance).
const orphanDialog = document.querySelector('#orphanRecordsDialog');
if (orphanDialog) {
  orphanDialog.querySelector('#closeOrphanRecords').addEventListener('click', () => orphanDialog.close());
  orphanDialog.querySelector('#orphanRecordsScanButton').addEventListener('click', scanOrphanRecords);
  orphanDialog.querySelector('#orphanRecordsDeleteButton').addEventListener('click', deleteSelectedOrphanRecords);
  orphanDialog.querySelector('#orphanRecordsSelectAll').addEventListener('change', (event) => toggleOrphanSelectAll(event.target.checked));
}
// ---------------------------------------------------------------------------
// 19. Tree Maintenance: the Settings > Tree Maintenance dashboard
// ---------------------------------------------------------------------------
// One workspace for every cleanup, repair and verification tool. The page
// replaces the contents of the main panel (see setTreeMaintenanceMode in
// module 10) and groups the tools into Data Quality, Media Maintenance, Tree
// Repair, Optimisation and Statistics.
//
// Every card is one tool: icon, title, description, its latest result and a
// single action button that opens that tool's dialog. Nothing here edits
// GEDCOM data itself; each dialog owns its own edits and saves.

const treeMaintenanceStats = { orphans: null, duplicates: null, relations: null, countries: null, mediaValidation: null };
// Per-card result line for the media tools, which report folder-level counts.
const treeMaintenanceMediaNotes = { organise: '', duplicates: '' };
const treeMaintenanceActionLabels = new Map();
let treeMaintenanceScanRunning = false;

// The checks stay in the order the workspace presents them. Each one pairs a
// label and wording with the dialog that resolves its findings, so a result row
// can open the tool that fixes what it counted.
const treeMaintenanceScans = {
  orphans: { label: 'Orphan records', result: (n) => `${n.toLocaleString()} orphan record${n === 1 ? '' : 's'}`, run: () => findOrphanRecords().length, open: openOrphanRecordsDialog, action: 'Review records' },
  countries: { label: 'Missing birth countries', result: (n) => `${n.toLocaleString()} ${n === 1 ? 'person' : 'people'} missing a country`, run: () => peopleWithoutBirthCountry().length, open: openBirthCountryDialog, action: 'Review people' },
  duplicates: { label: 'Duplicate people', result: (n) => `${n.toLocaleString()} possible duplicate pair${n === 1 ? '' : 's'}`, run: () => findDuplicates(treeMaintenanceDuplicateThreshold()).length, open: openDuplicateFinder, action: 'Review matches' },
  relations: { label: 'Duplicate relationships', result: (n) => `${n.toLocaleString()} duplicated link${n === 1 ? '' : 's'}`, run: () => findDuplicateRelationships().length, open: openDuplicateRelationFinder, action: 'Review links' }
};

// The threshold the duplicate-people dialog opens with; a scan uses the same
// value so the card's count matches what the dialog will list.
const treeMaintenanceDuplicateThreshold = () => Number(document.querySelector('#duplicateThreshold')?.value) || 60;

function treeMaintenanceElements() {
  return {
    view: document.querySelector('#treeMaintenanceView'),
    overviewGrid: document.querySelector('#maintenanceOverviewGrid'),
    overviewStatus: document.querySelector('#maintenanceOverviewStatus'),
    dataQuality: document.querySelector('#maintenanceDataQualityCards'),
    media: document.querySelector('#maintenanceMediaCards'),
    repair: document.querySelector('#maintenanceRepairCards'),
    optimise: document.querySelector('#maintenanceOptimiseCards'),
    statistics: document.querySelector('#maintenanceStatistics'),
    fileName: document.querySelector('#treeMaintenanceFileName')
  };
}

// ---------- Counting (reuses the dialogs' own finders) ----------

// Every distinct media path any person or family event points at. The linked
// folder contributes the files themselves: the folder handle's index when the
// folder is open in this tab, else the files picked through the browser's
// media input (which only records images).
function treeMaintenanceMediaEntries() {
  const entries = new Set();
  // The folder index maps both a bare name and a relative path to the same
  // File, so files themselves are counted, not index keys.
  const files = new Set();
  for (const [key, matches] of state.mediaIndex?.byName || []) {
    if (!matches?.length) { entries.add(key); continue; }
    for (const file of matches) files.add(file);
  }
  for (const file of files) entries.add(state.mediaRelativePaths.get(file) || file.name);
  for (const relativePath of state.folderMediaFiles?.keys() || []) entries.add(relativePath);
  return entries;
}

function treeMaintenanceMediaStatistics() {
  const entries = treeMaintenanceMediaEntries();
  let images = 0;
  for (const relativePath of entries) {
    if (/\.(avif|bmp|gif|jpe?g|png|webp)$/i.test(relativePath)) images += 1;
  }
  return { total: entries.size, images };
}

function treeMaintenanceIsMediaLinked() {
  return Boolean(state.mediaDirectoryHandle || state.rememberedMediaDirectoryHandle || state.mediaFolderPicked
    || (state.folderMediaFiles && state.folderMediaFiles.size) || state.mediaIndex);
}

// Distinct recorded place names (birth, death and every other life event plus
// marriage and divorce places), case-folded so spellings differing only in
// case still count once.
function treeMaintenanceLocationCount() {
  const places = new Set();
  const add = (place) => {
    const clean = (place || '').trim().toLocaleLowerCase();
    if (clean) places.add(clean);
  };
  for (const person of state.people.values()) {
    for (const event of person.events) add(event.place);
  }
  for (const family of state.families.values()) {
    add(family.marriage?.place);
    add(family.divorce?.place);
  }
  return places.size;
}

function treeMaintenanceSnapshot() {
  const media = treeMaintenanceMediaStatistics();
  let attachments = 0;
  for (const person of state.people.values()) attachments += person.mediaPaths.length;
  return {
    people: state.people.size,
    families: state.families.size,
    mediaFiles: media.total,
    images: media.images,
    attachments,
    locations: treeMaintenanceLocationCount(),
    sources: state.sources.size
  };
}

// ---------- Rendering ----------

function treeMaintenanceResultText(key) {
  const value = treeMaintenanceStats[key];
  if (value === null || value === undefined) return 'Not scanned yet.';
  return `Last scan: ${treeMaintenanceScans[key].result(value)}`;
}

// The Media Validation card's result line: one number, or the three kinds.
function treeMaintenanceValidationStatus() {
  const value = treeMaintenanceStats.mediaValidation;
  if (value === null || value === undefined) return 'Not scanned yet.';
  if (!value) return 'Last scan: no problems found';
  return `Last scan: ${value.toLocaleString()} problem${value === 1 ? '' : 's'} found`;
}

// One tool card: icon, title, description, latest result and one action.
// `open` receives the card's action button so it can show progress on it.
function treeMaintenanceCard({ icon, title, description, status = '', open, actionLabel = 'Run scan', enabled = true }) {
  const card = document.createElement('article');
  card.className = 'maintenance-card';
  const head = document.createElement('div');
  head.className = 'maintenance-card-head';
  const badge = document.createElement('span');
  badge.className = 'maintenance-card-icon';
  badge.setAttribute('aria-hidden', 'true');
  badge.append(createButtonIcon(icon));
  const heading = document.createElement('h3');
  heading.className = 'maintenance-card-title';
  heading.textContent = title;
  head.append(badge, heading);
  const body = document.createElement('p');
  body.className = 'maintenance-card-description';
  body.textContent = description;
  const statusLine = document.createElement('p');
  statusLine.className = 'maintenance-card-status';
  statusLine.textContent = status;
  statusLine.dataset.maintenanceStatus = icon;
  card.append(head, body, statusLine);
  if (open) {
    const button = document.createElement('button');
    button.className = 'button button-secondary maintenance-card-action';
    button.type = 'button';
    button.disabled = !enabled;
    setButtonContent(button, 'scanFace', actionLabel);
    treeMaintenanceActionLabels.set(button, actionLabel);
    button.addEventListener('click', () => open(button));
    card.append(button);
  } else {
    const note = document.createElement('span');
    note.className = 'maintenance-card-future';
    note.textContent = 'Coming soon';
    card.append(note);
  }
  return card;
}

// Opens a tool's dialog, shows progress on the card's own button while it is
// open, then refreshes the affected counts once the user closes it. The whole
// workspace is re-rendered on close, so a card's button and result line can
// never keep the progress label or a stale count.
function treeMaintenanceOpenTool(button, open, rescans = []) {
  if (button.disabled) return;
  const label = treeMaintenanceActionLabels.get(button) || 'Run scan';
  const before = new Set([...document.querySelectorAll('dialog')].filter((item) => item.open));
  open();
  const dialog = [...document.querySelectorAll('dialog')].find((item) => item.open && !before.has(item));
  if (!dialog) {
    treeMaintenanceRefresh(rescans);
    return;
  }
  setButtonContent(button, 'scanFace', 'Open…');
  button.disabled = true;
  dialog.addEventListener('close', () => {
    if (state.treeMaintenanceMode) {
      treeMaintenanceRefresh(rescans);
    } else {
      button.disabled = false;
      setButtonContent(button, 'scanFace', label);
    }
  }, { once: true });
}

async function treeMaintenanceRefresh(keys = []) {
  if (!state.people.size) return;
  for (const key of keys) {
    const scan = treeMaintenanceScans[key];
    if (!scan) continue;
    try { treeMaintenanceStats[key] = scan.run(); } catch { treeMaintenanceStats[key] = null; }
  }
  if (state.treeMaintenanceMode) renderTreeMaintenance();
}

function renderTreeMaintenanceOverview(snapshot, hasMedia) {
  const ui = treeMaintenanceElements();
  const unknown = 'Not scanned yet. Run a scan to fill this in.';
  const tiles = [
    { label: 'People', value: snapshot.people, hint: 'People recorded in this tree.' },
    { label: 'Families', value: snapshot.families, hint: 'Family records linking parents, spouses and children.' },
    { label: 'Locations', value: snapshot.locations, hint: 'Distinct places named by life events.' },
    { label: 'Media', value: hasMedia ? snapshot.mediaFiles : null, hint: hasMedia ? 'Files found in the linked media folder.' : 'Link a media folder to count its files.' },
    { label: 'Potential duplicates', value: treeMaintenanceStats.duplicates, hint: treeMaintenanceStats.duplicates === null ? unknown : 'Pairs at or above the duplicate score threshold.' },
    { label: 'Orphan records', value: treeMaintenanceStats.orphans, hint: treeMaintenanceStats.orphans === null ? unknown : 'People with no parent, child, spouse or sibling link.' }
  ];
  ui.overviewGrid.replaceChildren();
  for (const tile of tiles) {
    const wrapper = document.createElement('div');
    wrapper.className = 'maintenance-overview-tile';
    wrapper.title = tile.hint;
    const term = document.createElement('dt');
    term.textContent = tile.label;
    const value = document.createElement('dd');
    const known = tile.value !== null && tile.value !== undefined;
    value.textContent = known ? tile.value.toLocaleString() : '—';
    if (!known) value.classList.add('is-unknown');
    wrapper.append(term, value);
    ui.overviewGrid.append(wrapper);
  }
  const scanned = treeMaintenanceStats.orphans !== null;
  ui.overviewStatus.textContent = treeMaintenanceScanRunning
    ? 'Running checks…'
    : scanned ? `Checked · ${treeMaintenanceStats.orphans.toLocaleString()} orphan${treeMaintenanceStats.orphans === 1 ? '' : 's'} · ${treeMaintenanceStats.duplicates.toLocaleString()} possible duplicate pair${treeMaintenanceStats.duplicates === 1 ? '' : 's'}`
      : 'Checks have not run yet. Use Smart Cleanup to scan everything at once.';
  ui.fileName.textContent = state.fileName || 'No tree loaded';
}

function renderTreeMaintenanceStatistics(snapshot, hasMedia) {
  const ui = treeMaintenanceElements();
  const tiles = [
    { label: 'Total people', value: snapshot.people },
    { label: 'Families', value: snapshot.families },
    { label: 'Media records', value: hasMedia ? snapshot.mediaFiles : null },
    { label: 'Locations', value: snapshot.locations },
    { label: 'Sources', value: snapshot.sources },
    { label: 'Orphans', value: treeMaintenanceStats.orphans },
    { label: 'Possible duplicates', value: treeMaintenanceStats.duplicates }
  ];
  ui.statistics.replaceChildren();
  for (const tile of tiles) {
    const wrapper = document.createElement('div');
    wrapper.className = 'maintenance-statistic';
    const term = document.createElement('dt');
    term.textContent = tile.label;
    const value = document.createElement('dd');
    value.textContent = tile.value === null || tile.value === undefined ? '—' : tile.value.toLocaleString();
    wrapper.append(term, value);
    ui.statistics.append(wrapper);
  }
}

function renderTreeMaintenance() {
  const ui = treeMaintenanceElements();
  if (!ui.view) return;
  const hasTree = state.people.size > 0;
  const mediaLinked = treeMaintenanceIsMediaLinked();
  const snapshot = treeMaintenanceSnapshot();

  renderTreeMaintenanceOverview(snapshot, mediaLinked);

  ui.dataQuality.replaceChildren(
    treeMaintenanceCard({
      icon: 'orphan',
      title: 'Orphan Records',
      description: 'Records not connected to the family tree. Lists people with no parent, child, spouse or sibling link so they can be reviewed or removed.',
      status: treeMaintenanceResultText('orphans'),
      open: (button) => treeMaintenanceOpenTool(button, openOrphanRecordsDialog, ['orphans', 'relations']),
      enabled: hasTree
    }),
    treeMaintenanceCard({
      icon: 'map',
      title: 'Missing Birth Country',
      description: 'People lacking a birth country. Correct the birth location so flags, maps and reports can place each person.',
      status: treeMaintenanceResultText('countries'),
      open: (button) => treeMaintenanceOpenTool(button, openBirthCountryDialog, ['countries']),
      actionLabel: 'Review people',
      enabled: hasTree
    }),
    treeMaintenanceCard({
      icon: 'search',
      title: 'Duplicate People',
      description: 'Finds individuals that may refer to the same person and offers to merge or delete the extra record.',
      status: treeMaintenanceResultText('duplicates'),
      open: (button) => treeMaintenanceOpenTool(button, openDuplicateFinder, ['duplicates']),
      actionLabel: 'Review matches',
      enabled: hasTree
    }),
    treeMaintenanceCard({
      icon: 'duplicateRelation',
      title: 'Duplicate Relationships',
      description: 'Locates duplicate parent-child or spouse links, including redundant back references and twin family records.',
      status: treeMaintenanceResultText('relations'),
      open: (button) => treeMaintenanceOpenTool(button, openDuplicateRelationFinder, ['relations']),
      actionLabel: 'Review links',
      enabled: hasTree
    })
  );

  ui.media.replaceChildren(
    treeMaintenanceCard({
      icon: 'organise',
      title: 'Organise Media Files',
      description: 'Move media into the preferred folder structure, one folder per person, copy files shared by several people and archive files nobody uses.',
      status: !mediaLinked ? 'No media folder linked yet. Choose one under Update Defaults or with Select Media Folder.'
        : treeMaintenanceMediaNotes.organise || `${snapshot.images.toLocaleString()} image${snapshot.images === 1 ? '' : 's'} · ${snapshot.attachments.toLocaleString()} person attachment${snapshot.attachments === 1 ? '' : 's'}`,
      open: (button) => treeMaintenanceOpenTool(button, openMediaOrganiseDialog),
      actionLabel: 'Open organiser',
      enabled: mediaLinked
    }),
    treeMaintenanceCard({
      icon: 'media',
      title: 'Find Duplicate Images',
      description: 'Detect duplicate images: two or more copies of one file inside the same folder, whether a person\'s own folder, the media folder root or the archive folder.',
      status: !mediaLinked ? 'No media folder linked yet.' : treeMaintenanceMediaNotes.duplicates || 'Compares the contents of every image and PDF.',
      open: (button) => treeMaintenanceOpenTool(button, openDuplicateMediaDialog),
      actionLabel: 'Open finder',
      enabled: mediaLinked
    }),
    treeMaintenanceCard({
      icon: 'checkFolder',
      title: 'Media Validation',
      description: 'Check every file path recorded in the GEDCOM and report the ones that are missing, invalid or point at nothing in the media folder.',
      status: treeMaintenanceValidationStatus(),
      open: (button) => treeMaintenanceOpenTool(button, openMediaValidationDialog, ['mediaValidation']),
      actionLabel: 'Scan media',
      enabled: hasTree
    })
  );

  ui.repair.replaceChildren(
    treeMaintenanceCard({
      icon: 'sliders',
      title: 'Update Defaults',
      description: 'Apply current default settings to existing records: choose the GEDCOM file and media folder that open automatically.',
      status: state.defaultRecord ? 'Defaults are set.' : 'No defaults saved yet.',
      open: (button) => treeMaintenanceOpenTool(button, openDefaultsDialog),
      actionLabel: 'Open defaults'
    }),
    treeMaintenanceCard({
      icon: 'media',
      title: 'Media Library',
      description: 'Review every attached image and document, reclassify files in bulk and update profile images.',
      status: `${snapshot.attachments.toLocaleString()} attachment${snapshot.attachments === 1 ? '' : 's'} across ${snapshot.people.toLocaleString()} people.`,
      open: () => { setTreeMaintenanceMode(false); setMediaLibraryMode(true); },
      actionLabel: 'Open library',
      enabled: hasTree || mediaLinked
    })
  );

  ui.optimise.replaceChildren(treeMaintenanceSmartCleanupCard(hasTree));
  renderTreeMaintenanceStatistics(snapshot, mediaLinked);
}

// Smart Cleanup: one button instead of four, running every check and showing a
// summary that can be expanded into the individual results. Each result's count
// is a button that opens the tool which resolves that finding.
const treeMaintenanceSmartState = { summary: '', results: [], open: false };

function treeMaintenanceSmartCleanupCard(hasTree) {
  const card = document.createElement('article');
  card.className = 'maintenance-card maintenance-card-wide';
  const head = document.createElement('div');
  head.className = 'maintenance-card-head';
  const badge = document.createElement('span');
  badge.className = 'maintenance-card-icon';
  badge.setAttribute('aria-hidden', 'true');
  badge.append(createButtonIcon('dna'));
  const heading = document.createElement('h3');
  heading.className = 'maintenance-card-title';
  heading.textContent = 'Smart Cleanup';
  head.append(badge, heading);
  const body = document.createElement('p');
  body.className = 'maintenance-card-description';
  body.textContent = 'Runs every check in one pass: orphan records, duplicate people, duplicate relationships and missing birth countries. Choose a count to open the tool that fixes those findings.';
  const actions = document.createElement('div');
  actions.className = 'maintenance-card-actions';
  const run = document.createElement('button');
  run.className = 'button button-secondary maintenance-smart-run';
  run.type = 'button';
  run.disabled = !hasTree || treeMaintenanceScanRunning;
  setButtonContent(run, 'scanFace', 'Run Scan');
  const summary = document.createElement('p');
  summary.className = 'maintenance-smart-summary';
  summary.setAttribute('role', 'status');
  summary.textContent = treeMaintenanceSmartState.summary
    || (!hasTree ? 'Open a GEDCOM first.' : treeMaintenanceStats.orphans !== null ? treeMaintenanceSmartSummary(hasTree) : 'Choose Run Scan to check everything at once.');
  const results = document.createElement('div');
  results.className = 'maintenance-smart-results';
  results.hidden = !treeMaintenanceSmartState.results.length;
  results.append(...treeMaintenanceSmartState.results);

  run.addEventListener('click', async () => {
    if (!hasTree || treeMaintenanceScanRunning) return;
    treeMaintenanceScanRunning = true;
    run.disabled = true;
    setButtonContent(run, 'scanFace', 'Scanning…');
    summary.textContent = 'Checking the tree…';
    treeMaintenanceSmartState.results = [];
    // Paint the running state before the synchronous scans begin.
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    for (const [key, scan] of Object.entries(treeMaintenanceScans)) {
      try { treeMaintenanceStats[key] = scan.run(); } catch { treeMaintenanceStats[key] = null; }
    }
    treeMaintenanceScanRunning = false;
    treeMaintenanceSmartState.summary = treeMaintenanceSmartSummary(hasTree);
    treeMaintenanceSmartState.results = treeMaintenanceSmartRows();
    // Re-render the whole workspace with the new counts and results in place.
    renderTreeMaintenance();
  });

  actions.append(run);
  card.append(head, body, actions, summary, results);
  return card;
}

function treeMaintenanceSmartSummary(hasTree) {
  const rows = Object.entries(treeMaintenanceScans)
    .map(([key, scan]) => ({ key, scan, value: treeMaintenanceStats[key] }))
    .filter((row) => row.value !== null && row.value !== undefined);
  if (!rows.length) return 'Choose Run Scan to check everything at once.';
  if (!hasTree) return 'Open a GEDCOM first.';
  const found = rows.reduce((total, row) => total + row.value, 0);
  return found
    ? `Scan complete: ${found.toLocaleString()} finding${found === 1 ? '' : 's'} to review across ${rows.filter((row) => row.value).length} check${rows.filter((row) => row.value).length === 1 ? '' : 's'}.`
    : 'Scan complete: no problems found.';
}

function treeMaintenanceSmartRows() {
  return Object.entries(treeMaintenanceScans).map(([key, scan]) => {
    const value = treeMaintenanceStats[key];
    const hasFindings = Boolean(value);
    const row = document.createElement('div');
    row.className = `maintenance-smart-result${hasFindings ? ' is-flagged' : ''}`;
    const label = document.createElement('span');
    label.className = 'maintenance-smart-result-label';
    label.textContent = scan.label;
    const count = document.createElement('span');
    count.className = `maintenance-smart-result-count${hasFindings ? ' is-flagged' : ''}`;
    count.textContent = value === null || value === undefined ? 'Not run' : `${value.toLocaleString()} found`;
    const detail = document.createElement('span');
    detail.className = 'maintenance-smart-result-detail';
    detail.textContent = value === null || value === undefined
      ? 'This check could not run on the open tree.'
      : value === 0 ? 'Nothing to fix here.' : `${scan.result(value)} to review.`;
    row.append(label, count, detail);
    // The count opens the tool that fixes what it counted.
    if (hasFindings) {
      const open = document.createElement('button');
      open.className = 'button button-secondary maintenance-smart-result-open';
      open.type = 'button';
      open.dataset.maintenanceOpen = key;
      setButtonContent(open, 'edit', scan.action);
      open.addEventListener('click', () => treeMaintenanceOpenTool(open, scan.open, [key]));
      row.append(open);
    } else {
      const spacer = document.createElement('span');
      row.append(spacer);
    }
    return row;
  });
}

// ---------- Wiring ----------

window.KinshipTreeMaintenance = {
  open: () => {
    setSettingsOpen(false);
    setTreeMaintenanceMode(true);
    if (state.treeMaintenanceMode) renderTreeMaintenance();
  },
  close: () => setTreeMaintenanceMode(false),
  refresh: () => treeMaintenanceRefresh(Object.keys(treeMaintenanceScans)),
  stats: treeMaintenanceStats
};

// Settings > Tree Maintenance is the only place these tools live now: the
// legacy Tree Management submenu was retired once the workspace covered every
// tool it held.
//
// The click is handled once, by delegation from the Settings panel, so a menu
// that is ever rebuilt cannot leave the entry dead, and a second listener can
// never toggle the dashboard twice. window.KinshipTreeMaintenance.open() is the
// same entry point for anything that opens the page another way.
function openTreeMaintenanceFromMenu() {
  setSettingsOpen(false);
  setTreeMaintenanceMode(true);
  if (!state.treeMaintenanceMode) return;
  // Re-render once the menu has closed, so the page is drawn on screen rather
  // than built while its panel is still being shuffled.
  window.requestAnimationFrame(() => {
    if (state.treeMaintenanceMode) renderTreeMaintenance();
  });
}

const treeMaintenanceMenuButton = document.querySelector('#treeMaintenanceMenuButton');
if (treeMaintenanceMenuButton) {
  treeMaintenanceMenuButton.dataset.treeMaintenance = 'entry';
}
const settingsPanelElement = document.querySelector('#settingsPanel');
if (settingsPanelElement) {
  settingsPanelElement.addEventListener('click', (event) => {
    if (!event.target.closest?.('#treeMaintenanceMenuButton')) return;
    // The menu's own close-on-click handler runs on a timeout; opening here
    // first means the order is always "close menu, then show page".
    event.stopPropagation();
    window.setTimeout(openTreeMaintenanceFromMenu, 0);
  });
}
const treeMaintenanceBackButton = document.querySelector('#treeMaintenanceBackButton');
if (treeMaintenanceBackButton) {
  treeMaintenanceBackButton.addEventListener('click', () => setTreeMaintenanceMode(false));
  setButtonContent(treeMaintenanceBackButton, 'tree', 'Back to tree');
}

// Historic City Names List and Select Map Provider sit directly under Settings;
// both drive exactly the state the legacy items use, so switching provider here
// changes every place link in the app.
const gazetteerTopMenuButton = document.querySelector('#gazetteerTopMenuButton');
if (gazetteerTopMenuButton) {
  gazetteerTopMenuButton.addEventListener('click', () => {
    setSettingsOpen(false);
    window.KinshipHistoricalGazetteer?.openDialog?.();
  });
}
if (typeof setPreferredMapProvider === 'function' && typeof preferredMapProvider === 'function') {
  const providerSelect = document.querySelector('#mapProviderTopSelect');
  const syncProvider = () => { if (providerSelect) providerSelect.value = preferredMapProvider(); };
  syncProvider();
  if (providerSelect) {
    providerSelect.addEventListener('change', () => {
      setPreferredMapProvider(providerSelect.value);
      syncProvider();
      refreshMapProviderLabels();
      showToast(`Place links now open in ${providerSelect.selectedOptions[0].textContent}.`);
    });
  }
}

// The media tools report their own folder-level results when they close.
const duplicateMediaToolDialog = document.querySelector('#duplicateMediaDialog');
if (duplicateMediaToolDialog) {
  duplicateMediaToolDialog.addEventListener('close', () => {
    const summary = document.querySelector('#duplicateMediaSummary')?.textContent || '';
    if (summary) treeMaintenanceMediaNotes.duplicates = summary;
    if (state.treeMaintenanceMode) renderTreeMaintenance();
  });
}
const mediaOrganiseToolDialog = document.querySelector('#mediaOrganiseDialog');
if (mediaOrganiseToolDialog) {
  mediaOrganiseToolDialog.addEventListener('close', () => {
    const status = document.querySelector('#mediaOrganiseStatus')?.textContent || '';
    if (status) treeMaintenanceMediaNotes.organise = status;
    if (state.treeMaintenanceMode) renderTreeMaintenance();
  });
}
// ---------------------------------------------------------------------------
// 20. Media validation (missing files, invalid paths, broken links)
// ---------------------------------------------------------------------------
// Checks every media path recorded in the GEDCOM against the files in the
// linked media folder and sorts the findings into three kinds:
//
//   missing  a path that points at a file the media folder does not contain
//   invalid  a path the app cannot safely link to the folder: empty, a web or
//            network address, or an absolute path outside the media folder
//   broken   a reference that resolves to no file in the folder (a FILE line
//            the app's own media resolver cannot open)
//
// The scan only reads. Nothing here edits the tree, so the same report can be
// produced from the maintenance workspace and from anywhere else that calls
// window.KinshipMediaValidation.scan().

const mediaValidationKinds = {
  missing: { label: 'Missing files', description: 'Recorded in the GEDCOM and a supported attachment type, but not found in the media folder.', icon: 'folder' },
  invalid: { label: 'Invalid paths', description: 'A path the app cannot link to a file in the media folder.', icon: 'info' },
  unsupported: { label: 'Unsupported types', description: 'A file type Kinship Atlas does not handle yet. These are listed for reference and are never counted as missing files.', icon: 'document' },
  broken: { label: 'Unchecked links', description: 'No media folder is linked, so nothing can confirm these files exist.', icon: 'duplicateRelation' }
};

let mediaValidationFindings = [];
let mediaValidationBusy = false;
let mediaValidationSummaryText = '';

function mediaValidationElements() {
  const dialog = document.querySelector('#mediaValidationDialog');
  return {
    dialog,
    summary: dialog.querySelector('#mediaValidationSummary'),
    summaryBox: dialog.querySelector('#mediaValidationSummaryBox'),
    search: dialog.querySelector('#mediaValidationSearch'),
    list: dialog.querySelector('#mediaValidationList'),
    status: dialog.querySelector('#mediaValidationStatus'),
    count: dialog.querySelector('#mediaValidationCount'),
    scan: dialog.querySelector('#mediaValidationScanButton')
  };
}

// True for a path that cannot be a file in the media folder, with the reason.
// A web address is recognised by its scheme. A rooted path ("C:\...",
// "\\server\share", "/home/...") still works when its last part names a file
// the media folder holds, which is what repointGedcomFiles and
// resolveMediaFile do; only a rooted path that names nothing in the folder is
// invalid.
function mediaValidationPathProblem(path, knownNames) {
  const raw = String(path || '').trim().replace(/^"(.*)"$/, '$1').trim();
  if (!raw) return 'The path is empty, so no file can be opened.';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) || /^www\./i.test(raw)) return 'The path is a web address, not a file in the media folder.';
  const windowsRooted = /^[a-z]:[\\/]/i.test(raw);
  const uncRooted = /^\\\\[^\\]+\\/.test(raw);
  const posixRooted = /^\/(?!\/)/.test(raw) && !/^\/media\//i.test(raw);
  if (!windowsRooted && !uncRooted && !posixRooted) return '';
  const segments = raw.replace(/\\/g, '/').split('/').filter(Boolean);
  const fileName = segments.at(-1) || '';
  if (!fileName) return 'The path names a folder, not a file.';
  if (knownNames.has(fileName.toLocaleLowerCase())) return '';
  return 'The path points outside the media folder and no file with that name is in it.';
}

// The last path segment, used as a finding's file name. A recorded path may be
// quoted or use backslashes, so it is split the same way the resolver does.
function mediaValidationFileName(path) {
  const segments = String(path || '').trim().replace(/^"|"$/g, '').replace(/\\/g, '/').split('/');
  return segments[segments.length - 1] || '';
}

// Every file name the media folder holds, lower-cased: the folder handle's
// index when the folder is open in this tab, otherwise the helper's listing.
function mediaValidationKnownNames() {
  const names = new Set();
  for (const [name, files] of state.mediaIndex?.byName || []) {
    if (files?.length) names.add(String(name).toLocaleLowerCase());
  }
  for (const relativePath of state.folderMediaFiles?.keys() || []) {
    const name = relativePath.split('/').at(-1);
    if (name) names.add(name.toLocaleLowerCase());
  }
  return names;
}

// Every media path the tree references: person attachments, life event media
// on people and families, and paths held by "0 @X@ OBJE" records that a
// pointer refers to. Each finding names the person (or family) it affects and
// the life event it sits in, so it can be opened.
function mediaValidationReferences() {
  const references = [];
  // The same path is often reached twice: once as a person's attachment and
  // once as the FILE line inside their life event. The event is the more useful
  // label, so it replaces the plain attachment rather than doubling the row.
  const byKey = new Map();
  const push = (path, owner, recordId, event) => {
    if (!path) return;
    const key = `${recordId}\u0000${normalizeMediaPath(path)}`;
    const existing = byKey.get(key);
    if (existing && !(event && !existing.event)) return;
    byKey.set(key, { path, recordId, owner, event: event || '' });
  };
  for (const person of state.people.values()) {
    for (const path of mediaPathsForPerson(person.id)) push(path, person.name, person.id, '');
  }
  // FILE lines inside a life event, which mediaPathsForPerson may not carry
  // (a census scan, a wedding photo) and which name their event.
  for (const record of state.gedcomRecords) {
    if (record.tag !== 'INDI' && record.tag !== 'FAM') continue;
    const person = record.tag === 'INDI' ? state.people.get(record.xref) : null;
    const family = record.tag === 'FAM' ? state.families.get(record.xref) : null;
    const owner = person ? person.name : family ? `Family ${[family.husbandId, family.wifeId].filter(Boolean).map((id) => state.people.get(id)?.name || `@${id}@`).join(' & ') || `@${record.xref}@`}` : `@${record.xref}@`;
    const recordId = record.tag === 'INDI' ? record.xref : family?.husbandId || family?.wifeId || '';
    let event = '';
    for (const line of record.lines || []) {
      const field = parseGedcomField(line);
      if (!field) continue;
      if (field.level === 1) event = eventTags.has(field.tag) ? field.tag : '';
      if (field.tag !== 'FILE' || !field.value.trim()) continue;
      push(field.value.trim(), owner, recordId, event);
    }
  }
  // A top-level OBJE record holds the FILE paths its pointers stand for.
  const objectFiles = mediaRecordFiles(state.gedcomRecords);
  if (objectFiles.size) {
    for (const record of state.gedcomRecords) {
      if (record.tag !== 'INDI') continue;
      const person = state.people.get(record.xref);
      if (!person) continue;
      for (const line of record.lines || []) {
        const field = parseGedcomField(line);
        if (field?.tag !== 'OBJE') continue;
        const pointer = splitXref(field.value);
        if (!pointer) continue;
        for (const path of objectFiles.get(pointer) || []) push(path, person.name, person.id, '');
      }
    }
  }
  return [...byKey.values()];
}

// The scan itself: read-only, and usable without the dialog. A recorded path is
// judged once, in this order:
//   invalid  the path itself cannot be a file in the media folder
//   missing  the path is usable but the linked folder holds no such file
//   broken   no media folder is linked, so nothing can confirm the file exists;
//            the path is reported as a link that cannot be checked
function scanMediaValidation() {
  if (!state.people.size) throw new Error('Open a GEDCOM first.');
  const linked = treeMaintenanceIsMediaLinked();
  const knownNames = mediaValidationKnownNames();
  const byPath = new Map();
  for (const reference of mediaValidationReferences()) {
    const key = normalizeMediaPath(reference.path);
    const mapKey = key || `\u0000empty:${reference.recordId}:${reference.event}`;
    if (!byPath.has(mapKey)) byPath.set(mapKey, { reference, references: [] });
    byPath.get(mapKey).references.push(reference);
  }
  const findings = [];
  for (const entry of byPath.values()) {
    const path = entry.reference.path;
    const problem = mediaValidationPathProblem(path, knownNames);
    let kind = '';
    let detail = '';
    if (problem) { kind = 'invalid'; detail = problem; }
    else if (resolveMediaFile(path)) { continue; }
    // An unsupported type is never a missing file: the app simply does not
    // handle it, so it is reported separately and only for reference.
    else if (!isSupportedAttachment(path)) { kind = 'unsupported'; detail = 'This file type is not supported yet, so it is not counted as missing.'; }
    else if (linked) { kind = 'missing'; detail = 'The media folder has no file at this path.'; }
    else { kind = 'broken'; detail = 'No media folder is linked, so this reference cannot be checked.'; }
    // One row per reference, so every person affected is named.
    for (const reference of entry.references) {
      findings.push({
        kind,
        detail,
        reference,
        path: reference.path,
        fileName: mediaValidationFileName(reference.path) || reference.path,
        typeLabel: attachmentKindLabel(reference.path),
        owner: reference.owner,
        event: reference.event
      });
    }
  }
  findings.sort((left, right) => (left.fileName + left.path).localeCompare(right.fileName + right.path));
  const counts = { missing: 0, invalid: 0, unsupported: 0, broken: 0 };
  for (const finding of findings) counts[finding.kind] += 1;
  return {
    linked,
    findings,
    counts: {
      ...counts,
      records: new Set(findings.map((finding) => finding.reference.recordId)).size,
      distinctPaths: byPath.size,
      total: findings.length
    }
  };
}

function renderMediaValidation() {
  const ui = mediaValidationElements();
  const filter = normalizeDirectoryName(ui.search.value.trim());
  const counts = { missing: 0, invalid: 0, unsupported: 0, broken: 0 };
  for (const finding of mediaValidationFindings) counts[finding.kind] += 1;
  const findings = filter
    ? mediaValidationFindings.filter((finding) => normalizeDirectoryName(`${finding.path} ${finding.owner}`).includes(filter))
    : mediaValidationFindings;
  ui.summaryBox.hidden = false;
  ui.summaryBox.replaceChildren();
  for (const [kind, meta] of Object.entries(mediaValidationKinds)) {
    const tile = document.createElement('div');
    tile.className = `media-validation-tile${counts[kind] ? ' is-flagged' : ''}`;
    const label = document.createElement('span');
    label.className = 'media-validation-tile-label';
    label.textContent = meta.label;
    const value = document.createElement('strong');
    value.className = 'media-validation-tile-value';
    value.textContent = counts[kind].toLocaleString();
    tile.append(label, value);
    tile.title = meta.description;
    ui.summaryBox.append(tile);
  }
  ui.count.textContent = mediaValidationFindings.length
    ? `${findings.length.toLocaleString()} of ${mediaValidationFindings.length.toLocaleString()} shown`
    : '';
  ui.list.replaceChildren();
  if (!mediaValidationFindings.length) {
    const empty = document.createElement('div');
    empty.className = 'duplicate-finder-empty';
    empty.textContent = 'No problems found: every recorded media path points at a file in the media folder.';
    ui.list.append(empty);
    return;
  }
  if (!findings.length) {
    const empty = document.createElement('div');
    empty.className = 'duplicate-finder-empty';
    empty.textContent = 'No finding matches this filter.';
    ui.list.append(empty);
    return;
  }
  for (const kind of Object.keys(mediaValidationKinds)) {
    const group = findings.filter((finding) => finding.kind === kind);
    if (!group.length) continue;
    const section = document.createElement('section');
    const heading = document.createElement('h4');
    heading.className = 'media-validation-heading';
    heading.textContent = `${mediaValidationKinds[kind].label} · ${group.length}`;
    section.append(heading);
    for (const finding of group) section.append(mediaValidationRow(finding));
    ui.list.append(section);
  }
}

function mediaValidationRow(finding) {
  const row = document.createElement('div');
  row.className = 'media-validation-row';
  const file = document.createElement('span');
  file.className = 'media-validation-file';
  file.textContent = finding.fileName;
  file.title = finding.path;
  const where = document.createElement('span');
  where.className = 'media-validation-where';
  const event = finding.event ? eventNames[finding.event] || finding.event : '';
  where.textContent = `${finding.owner}${event ? ` · ${event}` : ''}`;
  const path = document.createElement('code');
  path.className = 'media-validation-path';
  path.textContent = finding.path || '(empty path)';
  const detail = document.createElement('span');
  detail.className = 'media-validation-detail';
  detail.textContent = `${finding.typeLabel} · ${finding.detail}`;
  const open = document.createElement('button');
  open.className = 'dialog-button dialog-button-quiet media-validation-open';
  open.type = 'button';
  open.textContent = 'Open person';
  open.disabled = !state.people.has(finding.reference.recordId);
  open.addEventListener('click', () => {
    const id = finding.reference.recordId;
    mediaValidationElements().dialog.close();
    setTreeMaintenanceMode(false);
    setFocus(id, true);
  });
  row.append(file, where, path, detail, open);
  return row;
}

function setMediaValidationBusy(on, text = 'Checking media paths…') {
  const ui = mediaValidationElements();
  ui.scan.disabled = Boolean(on);
  ui.dialog.setAttribute('aria-busy', on ? 'true' : 'false');
  ui.list.classList.toggle('is-busy', Boolean(on));
  if (!on) {
    ui.status.replaceChildren();
    return;
  }
  const spinner = document.createElement('span');
  spinner.className = 'media-scan-spinner media-organise-spinner';
  spinner.setAttribute('aria-hidden', 'true');
  ui.status.replaceChildren(spinner, document.createTextNode(text));
}

async function runMediaValidation() {
  const ui = mediaValidationElements();
  if (mediaValidationBusy) return;
  mediaValidationBusy = true;
  setButtonContent(ui.scan, 'scanFace', 'Scanning…');
  setMediaValidationBusy(true);
  try {
    // Let the spinner paint before the synchronous scan runs.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const result = scanMediaValidation();
    mediaValidationFindings = result.findings;
    const total = result.counts.total;
    ui.summary.textContent = !result.linked
    const parts = [
      result.counts.missing ? `${result.counts.missing.toLocaleString()} missing file${result.counts.missing === 1 ? '' : 's'}` : '',
      result.counts.invalid ? `${result.counts.invalid.toLocaleString()} invalid path${result.counts.invalid === 1 ? '' : 's'}` : '',
      result.counts.broken ? `${result.counts.broken.toLocaleString()} unchecked link${result.counts.broken === 1 ? '' : 's'}` : '',
      result.counts.unsupported ? `${result.counts.unsupported.toLocaleString()} unsupported type${result.counts.unsupported === 1 ? '' : 's'} (not counted as missing)` : ''
    ].filter(Boolean);
    ui.summary.textContent = !result.linked
      ? 'No media folder is linked, so the recorded paths are only checked for validity. Link a media folder to find missing files.'
      : parts.length
        ? `${total.toLocaleString()} finding${total === 1 ? '' : 's'}: ${parts.join(', ')}.`
        : 'No problems found: every recorded path is a supported type and every file is in the media folder.';
    ui.status.textContent = result.linked
      ? `Checked against ${treeMaintenanceMediaEntries().size.toLocaleString()} file${treeMaintenanceMediaEntries().size === 1 ? '' : 's'} in the media folder.`
      : '';
    mediaValidationSummaryText = ui.status.textContent;
    renderMediaValidation();
    // Only real problems feed the workspace card: an unsupported type is not
    // something the user can fix here.
    treeMaintenanceStats.mediaValidation = result.counts.missing + result.counts.invalid + result.counts.broken;
  } catch (error) {
    mediaValidationFindings = [];
    ui.summary.textContent = error?.message || 'The media paths could not be checked.';
    ui.list.replaceChildren();
    ui.summaryBox.hidden = true;
    treeMaintenanceStats.mediaValidation = null;
  } finally {
    mediaValidationBusy = false;
    setMediaValidationBusy(false);
    // The busy state clears the status line, so the checked-file count is put
    // back afterwards.
    if (mediaValidationSummaryText) ui.status.textContent = mediaValidationSummaryText;
    setButtonContent(ui.scan, 'scanFace', 'Scan media');
    if (state.treeMaintenanceMode) renderTreeMaintenance();
  }
}

function openMediaValidationDialog() {
  const ui = mediaValidationElements();
  if (!ui.dialog) return;
  mediaValidationFindings = [];
  mediaValidationSummaryText = '';
  ui.search.value = '';
  ui.list.replaceChildren();
  ui.summaryBox.hidden = true;
  ui.summaryBox.replaceChildren();
  ui.count.textContent = '';
  ui.status.replaceChildren();
  ui.summary.textContent = 'Checks every media path recorded in the GEDCOM against the files in the linked media folder.';
  if (!state.people.size) ui.summary.textContent = 'Open a GEDCOM first.';
  setButtonContent(ui.scan, 'scanFace', 'Scan media');
  ui.scan.disabled = false;
  showModalFocused(ui.dialog);
}

window.KinshipMediaValidation = {
  scan: scanMediaValidation,
  open: openMediaValidationDialog,
  findings: () => mediaValidationFindings
};

const mediaValidationDialog = document.querySelector('#mediaValidationDialog');
if (mediaValidationDialog) {
  mediaValidationDialog.querySelector('#closeMediaValidation').addEventListener('click', () => mediaValidationDialog.close());
  mediaValidationDialog.querySelector('#mediaValidationScanButton').addEventListener('click', runMediaValidation);
  mediaValidationDialog.querySelector('#mediaValidationSearch').addEventListener('input', renderMediaValidation);
}
// ---------------------------------------------------------------------------
// 21. Attachment preview (text, safe HTML, and documents opened externally)
// ---------------------------------------------------------------------------
// One viewer for every attachment type the Media Library and the person record
// can show:
//
//   image        the existing image view, unchanged
//   pdf          the browser's own PDF viewer, unchanged
//   text         the file's text inside a <pre>: never parsed as markup
//   html         a sanitised, script-free rendering of the page
//   word / rtf   no in-app renderer, so the file is opened in its default app
//   tif / tiff   an image the browser cannot draw: shown with a type icon
//
// Sanitising is deliberately conservative: everything that can run or fetch is
// removed, and the result is rendered inside a sandboxed iframe with no script
// permission, so a hostile attachment cannot touch the tree.

const attachmentPreviewMaxText = 2 * 1024 * 1024;
const attachmentPreviewAllowedTags = new Set([
  'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'center', 'cite', 'code', 'col', 'colgroup', 'dd', 'div', 'dl', 'dt',
  'em', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'li', 'ol', 'p', 'pre', 's',
  'small', 'span', 'strike', 'strong', 'sub', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul'
]);
const attachmentPreviewDroppedTags = new Set([
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'form', 'input', 'button', 'select',
  'textarea', 'option', 'link', 'meta', 'base', 'svg', 'math', 'audio', 'video', 'source', 'track', 'canvas', 'noscript',
  'template', 'portal'
]);
const attachmentPreviewAllowedAttributes = new Set(['href', 'src', 'alt', 'title', 'colspan', 'rowspan', 'width', 'height', 'align']);

// Removes everything that can execute or reach the network, keeping readable
// structure. Unknown tags are unwrapped (their text is kept) so a document is
// never blank because of one stray element.
function sanitizeAttachmentHtml(source) {
  const parsed = new DOMParser().parseFromString(String(source || ''), 'text/html');
  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.COMMENT_NODE) { child.remove(); continue; }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const tag = child.tagName.toLocaleLowerCase();
      walk(child);
      if (attachmentPreviewDroppedTags.has(tag)) { child.remove(); continue; }
      if (!attachmentPreviewAllowedTags.has(tag)) {
        child.replaceWith(...child.childNodes);
        continue;
      }
      for (const attribute of [...child.attributes]) {
        const name = attribute.name.toLocaleLowerCase();
        const value = attribute.value || '';
        if (!attachmentPreviewAllowedAttributes.has(name)) { child.removeAttribute(attribute.name); continue; }
        if (name === 'href' || name === 'src') {
          // Only same-folder relative paths and ordinary web links survive; a
          // javascript:, data: or vbscript: address never reaches the viewer.
          const safe = /^(https?:|mailto:|#)/i.test(value) || (!/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^\s*javascript:/i.test(value));
          if (!safe) child.removeAttribute(attribute.name);
        }
      }
      if (tag === 'a' && child.getAttribute('href')) {
        child.setAttribute('target', '_blank');
        child.setAttribute('rel', 'noopener noreferrer');
      }
      if (tag === 'img') {
        // A remote image is a network fetch the user did not ask for.
        const src = child.getAttribute('src') || '';
        if (!src || /^(data|javascript|vbscript):/i.test(src)) child.remove();
      }
    }
  };
  walk(parsed.body);
  return parsed.body.innerHTML;
}

// The viewer's elements, all optional so the module works before the dialog
// markup exists (tests load app.js against a bare page).
function attachmentPreviewElements() {
  const dialog = document.querySelector('#attachmentPreviewDialog');
  if (!dialog) return null;
  return {
    dialog,
    title: dialog.querySelector('#attachmentPreviewTitle'),
    meta: dialog.querySelector('#attachmentPreviewMeta'),
    body: dialog.querySelector('#attachmentPreviewBody'),
    external: dialog.querySelector('#attachmentPreviewOpenExternal'),
    locate: dialog.querySelector('#attachmentPreviewLocate')
  };
}

let attachmentPreviewCurrent = null;

// Reads a resolved file as text, with a size guard so a huge log cannot lock
// the tab.
async function attachmentPreviewText(file) {
  if (!file) return '';
  if (file.size > attachmentPreviewMaxText) {
    const slice = file.slice(0, attachmentPreviewMaxText);
    return `${await slice.text()}\n\n[Preview truncated at 2 MB. Open the file to read the rest.]`;
  }
  return file.text();
}

// Shows one attachment. `file` may be null for a recorded path whose file is
// missing, which still gets a card explaining the situation.
async function openAttachmentPreview({ file, path, name, people = [], event = '' }) {
  const ui = attachmentPreviewElements();
  if (!ui) return;
  attachmentPreviewCurrent = { file, path, name };
  const displayName = name || file?.name || String(path || '').split(/[\\/]/).pop() || 'Attachment';
  const kind = attachmentKind(displayName);
  ui.title.textContent = displayName;
  ui.meta.textContent = [
    attachmentKindLabel(displayName),
    people.length ? `Linked to ${people.join(', ')}` : '',
    event
  ].filter(Boolean).join(' · ');
  ui.body.replaceChildren();
  ui.body.dataset.kind = kind || 'unsupported';
  ui.locate.hidden = !path;
  ui.locate.dataset.attachmentPath = path || '';
  ui.external.hidden = !file;
  ui.external.dataset.attachmentExternal = '';

  if (!file) {
    ui.body.append(attachmentPreviewMessage(
      `This file is recorded in the GEDCOM but was not found in the media folder. Link the folder that holds "${displayName}", or run Media Validation to see where it is expected.`
    ));
  } else if (kind === 'text') {
    const text = await attachmentPreviewText(file);
    const pre = document.createElement('pre');
    pre.className = 'attachment-preview-text';
    // textContent, never innerHTML: a .txt file is data, not markup.
    pre.textContent = text || '(This file is empty.)';
    ui.body.append(pre);
  } else if (kind === 'html') {
    const source = await attachmentPreviewText(file);
    const frame = document.createElement('iframe');
    frame.className = 'attachment-preview-html';
    frame.setAttribute('title', `Preview of ${displayName}`);
    // No allow-scripts: even a script that survived sanitising cannot run.
    frame.setAttribute('sandbox', '');
    frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"></head><body>${sanitizeAttachmentHtml(source)}</body></html>`;
    ui.body.append(frame);
    const note = document.createElement('p');
    note.className = 'attachment-preview-note';
    note.textContent = 'Shown as text and layout only: scripts, frames and embedded objects are removed.';
    ui.body.append(note);
  } else if (kind === 'image' && !isRenderableImage(displayName)) {
    ui.body.append(attachmentPreviewCard(displayName, 'This image format (TIF/TIFF) cannot be shown in the browser. Open it in its default application to view it.'));
  } else if (kind === 'image') {
    const image = document.createElement('img');
    image.className = 'attachment-preview-image';
    image.alt = displayName;
    image.src = mediaUrl(file);
    ui.body.append(image);
  } else if (kind === 'pdf') {
    const frame = document.createElement('iframe');
    frame.className = 'attachment-preview-pdf';
    frame.title = `Preview of ${displayName}`;
    frame.src = mediaUrl(file);
    ui.body.append(frame);
  } else if (kind === 'word' || kind === 'document') {
    ui.body.append(attachmentPreviewCard(displayName, 'Word and rich text documents are opened in their default application. Kinship Atlas does not convert them.'));
  } else {
    ui.body.append(attachmentPreviewCard(displayName, 'This file type is not supported yet, so it cannot be previewed here.'));
  }

  ui.external.onclick = () => {
    if (!file) return;
    const opened = window.open(mediaUrl(file), '_blank', 'noopener');
    if (!opened) showToast('The browser blocked the new tab. Allow pop-ups for this page and try again.');
  };
  ui.locate.onclick = () => {
    if (path) openMediaFolderInTab(path);
  };
  if (!ui.dialog.open) showModalFocused(ui.dialog);
}

function attachmentPreviewMessage(text) {
  const note = document.createElement('p');
  note.className = 'attachment-preview-note is-warning';
  note.textContent = text;
  return note;
}

// An icon card, used for types with no in-app renderer and for TIF/TIFF.
function attachmentPreviewCard(name, explanation) {
  const card = document.createElement('div');
  card.className = 'attachment-preview-card';
  const icon = document.createElement('span');
  icon.className = 'attachment-type-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.append(createButtonIcon(attachmentKindIcon(name)));
  const text = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = name;
  const type = document.createElement('span');
  type.className = 'attachment-type-label';
  type.textContent = attachmentKindLabel(name);
  const note = document.createElement('p');
  note.className = 'attachment-preview-note';
  note.textContent = explanation;
  text.append(title, type, note);
  card.append(icon, text);
  return card;
}

// A compact icon tile for lists: the type icon plus a short extension badge.
function attachmentTypeBadge(name, extraClass = '') {
  const badge = document.createElement('span');
  badge.className = `attachment-type-icon${extraClass ? ` ${extraClass}` : ''}`;
  badge.setAttribute('aria-hidden', 'true');
  badge.append(createButtonIcon(attachmentKindIcon(name)));
  const text = document.createElement('span');
  text.className = 'attachment-type-badge-text';
  text.textContent = attachmentBadge(name);
  badge.append(text);
  return badge;
}

const attachmentPreviewDialog = document.querySelector('#attachmentPreviewDialog');
if (attachmentPreviewDialog) {
  attachmentPreviewDialog.querySelector('#closeAttachmentPreview').addEventListener('click', () => attachmentPreviewDialog.close());
}

window.KinshipAttachmentPreview = {
  open: openAttachmentPreview,
  sanitizeHtml: sanitizeAttachmentHtml,
  kinds: () => kinshipAttachmentTypeConfig
};
// ---------------------------------------------------------------------------
// 22. Smart file matching (suggest a person for an unlinked attachment)
// ---------------------------------------------------------------------------
// When a media folder is scanned, files that no GEDCOM record names are listed
// in the Media Library with no person link. Many of them plainly belong to
// someone: "AExample13 PExample14 ExampleFamily3.txt", "AExample6 ExampleFamily1 [I455] - biography.docx".
//
// This module scores each unlinked file against the people in the tree and
// returns the best few suggestions. It is a suggestion only: nothing is linked
// until the user presses the button, which then uses the same person.mediaPaths
// link the rest of the app uses.
//
// Cost: names are normalised once per tree (indexed by every name word), and a
// file is only compared against the people who share a word with it, so a
// 100,000-person tree costs a few lookups per file rather than a full pass.

let smartMatchNameIndexCache = null;

// Lower-case, accent-folded words: "AExample13 PExample14 ExampleFamily3.txt" -> ['AExample13','PExample14','ExampleFamily3'].
function smartMatchWords(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((word) => word.length > 1 && !/^\d+$/.test(word));
}

// People indexed by every word of their name and id, built once per tree.
function smartMatchNameIndex() {
  const cacheKey = `${state.people.size}:${state.families.size}:${state.gedcomDirty ? 'dirty' : 'clean'}`;
  if (smartMatchNameIndexCache?.key === cacheKey) return smartMatchNameIndexCache.index;
  const index = new Map();
  const add = (word, person) => {
    if (!word) return;
    if (!index.has(word)) index.set(word, new Set());
    index.get(word).add(person);
  };
  for (const person of state.people.values()) {
    const words = new Set([
      ...smartMatchWords(person.givenName),
      ...smartMatchWords(person.surname),
      ...smartMatchWords(person.name)
    ]);
    for (const word of words) add(word, person);
    add(String(person.id || '').toLocaleLowerCase(), person);
  }
  smartMatchNameIndexCache = { key: cacheKey, index };
  return index;
}

// How strongly one file name points at one person, 0 when it does not.
//   full name in the file name   strongest
//   surname + any given name     strong
//   surname only                 moderate
//   one name word only           weak
//   GEDCOM id in the file name   strong on its own
function smartMatchScore(fileName, person) {
  const fileText = ` ${smartMatchWords(fileName).join(' ')} `;
  const id = String(person.id || '').toLocaleLowerCase();
  let score = 0;
  if (id && fileText.includes(` ${id} `)) score += 60;
  const fullName = smartMatchWords(person.name).join(' ');
  if (fullName && fullName.length > 3 && fileText.includes(` ${fullName} `)) score += 70;
  const given = smartMatchWords(person.givenName);
  const surname = smartMatchWords(person.surname);
  if (surname.length && surname.every((word) => fileText.includes(` ${word} `))) {
    score += 35;
    if (given.length && given.some((word) => fileText.includes(` ${word} `))) score += 30;
  }
  // A file that merely shares a word ("ExampleFamily3") is only worth mentioning when the
  // word is distinctive: the index tells us how many people carry it.
  if (!score) {
    const shared = [...new Set(smartMatchWords(fileName))].filter((word) => smartMatchNameIndex().get(word)?.has(person));
    if (shared.length) score += 8 * shared.length;
  }
  return score;
}

// The best suggestions for one file: [{ person, score }], strongest first.
function smartMatchSuggestions(fileName, limit = 3) {
  if (!state.people.size) return [];
  const index = smartMatchNameIndex();
  const candidates = new Set();
  for (const word of new Set(smartMatchWords(fileName))) {
    for (const person of index.get(word) || []) candidates.add(person);
  }
  const scored = [];
  for (const person of candidates) {
    const score = smartMatchScore(fileName, person);
    if (score >= 30) scored.push({ person, score });
  }
  scored.sort((left, right) => right.score - left.score || left.person.name.localeCompare(right.person.name));
  // A tie at the top is not a suggestion worth making: two John Smiths are not
  // a better guess than none.
  if (scored.length > 1 && scored[0].score === scored[1].score) return [];
  return scored.slice(0, limit);
}

// Links a file to a person through the app's normal attachment link (shown on
// the person record and saved with the tree's selections). Returns true when
// the person now holds the file.
function linkAttachmentToPerson(personId, relativePath) {
  const person = state.people.get(personId);
  if (!person || !relativePath) return false;
  if (!person.mediaPaths.includes(relativePath)) person.mediaPaths.push(relativePath);
  const additional = state.additionalMedia.get(personId) || [];
  if (!additional.includes(relativePath)) {
    additional.push(relativePath);
    state.additionalMedia.set(personId, additional);
    saveAdditionalMedia();
  }
  state.mediaLibraryCache = null;
  state.mediaLibraryCacheKey = '';
  if (state.treeMaintenanceMode) renderTreeMaintenance();
  render();
  renderMediaLibrary();
  return true;
}

window.KinshipSmartMatch = {
  suggestions: smartMatchSuggestions,
  link: linkAttachmentToPerson,
  words: smartMatchWords
};
// ---------------------------------------------------------------------------
// 22. Favourites (bookmarked people, and the Favourites page)
// ---------------------------------------------------------------------------
// A favourite is one person id plus the date it was added. Nothing is copied
// from the person record: the page reads names, dates and places from the tree
// as it stands, so an edit shows up here immediately and a GEDCOM reload keeps
// every favourite that still exists.
//
// Storage reuses the app's selections framework (readSelection/storeSelection),
// so favourites survive a refresh, a restart, the local helper and the
// selections file. Two shapes are accepted on read:
//
//   { favourites: [{ personId, addedDate }, ...] }   current
//   { favourites: ['I123', 'I456'] }                 older builds
//
// and both are migrated to the current shape on the next save, with no ids
// dropped. The sort choice rides in the same record, so it survives too.

const favouritesStorageKey = 'kinship-atlas:favourites:v1';
const favouritesSortOptions = new Set(['added-desc', 'added-asc', 'surname-asc', 'surname-desc', 'given-asc', 'given-desc', 'year-asc', 'year-desc']);
const favouritesDefaultSort = 'added-desc';

// personId -> addedDate (ISO string, or '' when the record predates dates).
let favouriteEntries = new Map();
let favouritesSort = favouritesDefaultSort;
let favouritesMode = false;
let favouritesLoaded = false;

// Accepts every shape a favourites record has ever had and returns
// [{ personId, addedDate }]. Unknown or malformed entries are skipped, never
// allowed to throw: a corrupt record must not stop the tree loading.
function normalizeFavouriteEntries(record) {
  const raw = record && typeof record === 'object' && !Array.isArray(record) ? record.favourites : record;
  if (!Array.isArray(raw)) return [];
  const entries = [];
  const seen = new Set();
  for (const item of raw) {
    let personId = '';
    let addedDate = '';
    if (typeof item === 'string' || typeof item === 'number') {
      personId = String(item).trim();
    } else if (item && typeof item === 'object') {
      personId = String(item.personId ?? item.id ?? '').trim();
      addedDate = typeof item.addedDate === 'string' ? item.addedDate : '';
    }
    // GEDCOM ids are stored without the @ signs, matching state.people keys.
    personId = personId.replace(/^@|@$/g, '');
    if (!personId || seen.has(personId)) continue;
    seen.add(personId);
    entries.push({ personId, addedDate });
  }
  return entries;
}

function loadFavourites() {
  let record = null;
  try { record = readSelection(favouritesStorageKey); } catch { record = null; }
  const entries = normalizeFavouriteEntries(record);
  favouriteEntries = new Map(entries.map((entry) => [entry.personId, entry.addedDate]));
  const savedSort = record && typeof record === 'object' && !Array.isArray(record) ? record.sort : '';
  favouritesSort = favouritesSortOptions.has(savedSort) ? savedSort : favouritesDefaultSort;
  favouritesLoaded = true;
  syncFavouritesControls();
}

function saveFavourites() {
  const record = {
    // Oldest first in storage; the page sorts for display.
    favourites: [...favouriteEntries.entries()].map(([personId, addedDate]) => ({ personId, addedDate: addedDate || null })),
    sort: favouritesSort
  };
  let saved = false;
  try { saved = storeSelection(favouritesStorageKey, record) !== false; } catch { saved = false; }
  return saved;
}

// Every favourites reader goes through here, so the record is always loaded
// before it is used (and only once per session).
function favouritesMap() {
  if (!favouritesLoaded) loadFavourites();
  return favouriteEntries;
}

function isFavourite(personId) {
  return favouritesMap().has(personId);
}

function favouriteCount() {
  return favouritesMap().size;
}

function favouritesCountText(count) {
  if (!count) return 'No favourite people';
  return `${count.toLocaleString()} favourite ${count === 1 ? 'person' : 'people'}`;
}

// Favourite people that still exist in the open tree, in tree order.
function favouritePeople() {
  const people = [];
  for (const personId of favouritesMap().keys()) {
    const person = state.people.get(personId);
    if (person) people.push(person);
  }
  return people;
}

function toggleFavourite(personId) {
  const person = state.people.get(personId);
  if (!person) return false;
  const favourites = favouritesMap();
  const removing = favourites.has(personId);
  if (removing) favourites.delete(personId);
  else favourites.set(personId, new Date().toISOString());
  const saved = saveFavourites();
  syncFavouritesControls();
  renderDetails();
  renderRoster();
  // The Favourites page is only rebuilt when it is the page on screen.
  if (favouritesMode) renderFavourites();
  const suffix = saved ? '' : ' This browser could not remember it after closing.';
  showToast(removing
    ? `${person.name} removed from favourites.${suffix}`
    : `${person.name} added to favourites.${suffix}`);
  return !removing;
}

// The heart on the person record, and any other control that shows state.
function syncFavouritesControls() {
  const selected = state.people.get(state.selectedId);
  for (const button of document.querySelectorAll('[data-favourite-toggle]')) {
    const personId = button.dataset.favouriteToggle;
    const on = isFavourite(personId);
    button.setAttribute('aria-pressed', String(on));
    button.classList.toggle('is-favourite', on);
    button.title = on ? 'Remove this person from favourites' : 'Add this person to favourites';
    const label = button.querySelector('.favourite-toggle-label');
    if (label) label.textContent = on ? 'Remove Favourite' : 'Add to Favourites';
  }
  const count = document.querySelector('#favouritesCount');
  if (count) count.textContent = favouritesCountText(favouritePeople().length);
  const viewOption = document.querySelector('#viewSwitch option[value="favourites"]');
  if (viewOption) viewOption.textContent = favouriteCount() ? `Favourites (${favouriteCount().toLocaleString()})` : 'Favourites';
  if (selected && !document.querySelector('[data-favourite-toggle]')) renderDetails();
}

// ---------- Sorting ----------

function favouriteSurname(person) {
  return (person.surname || '').trim();
}

function favouriteGiven(person) {
  return (person.givenName || person.name || '').trim();
}

// The birth year as a number, or null when it is not recorded.
function favouriteBirthYear(person) {
  const birth = person.events?.find((event) => event.type === 'BIRT');
  const year = /(\d{4})/.exec(birth?.date || '')?.[1];
  return year ? Number(year) : null;
}

function compareFavourites(left, right, sort) {
  const direction = sort.endsWith('desc') ? -1 : 1;
  const byName = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' });
  if (sort.startsWith('added')) {
    // Missing dates (older records) sort as the oldest, so they gather at the
    // end of "newest first" rather than jumping to the top.
    const a = left.addedDate ? Date.parse(left.addedDate) || 0 : 0;
    const b = right.addedDate ? Date.parse(right.addedDate) || 0 : 0;
    if (a !== b) return (a - b) * direction;
    return byName(left.person.name, right.person.name);
  }
  if (sort.startsWith('surname')) {
    const primary = byName(favouriteSurname(left.person), favouriteSurname(right.person));
    if (primary) return primary * direction;
    const secondary = byName(favouriteGiven(left.person), favouriteGiven(right.person));
    if (secondary) return secondary * direction;
    return (favouriteBirthYear(left.person) ?? 9999) - (favouriteBirthYear(right.person) ?? 9999);
  }
  if (sort.startsWith('given')) {
    const primary = byName(favouriteGiven(left.person), favouriteGiven(right.person));
    if (primary) return primary * direction;
    return byName(favouriteSurname(left.person), favouriteSurname(right.person)) * direction;
  }
  if (sort.startsWith('year')) {
    const a = favouriteBirthYear(left.person);
    const b = favouriteBirthYear(right.person);
    // Unknown years always sit at the end, whichever direction is chosen.
    if (a === null && b === null) return byName(left.person.name, right.person.name);
    if (a === null) return 1;
    if (b === null) return -1;
    if (a !== b) return (a - b) * direction;
    return byName(left.person.name, right.person.name);
  }
  return byName(left.person.name, right.person.name);
}

// ---------- Rendering ----------

function favouritesElements() {
  return {
    view: document.querySelector('#favouritesView'),
    content: document.querySelector('#favouritesContent'),
    search: document.querySelector('#favouritesSearch'),
    sort: document.querySelector('#favouritesSort'),
    count: document.querySelector('#favouritesCount'),
    fileName: document.querySelector('#favouritesFileName')
  };
}

function renderFavourites() {
  const ui = favouritesElements();
  if (!ui.view || !ui.content) return;
  if (ui.sort && ui.sort.value !== favouritesSort) ui.sort.value = favouritesSort;
  if (ui.fileName) ui.fileName.textContent = state.fileName || '';
  if (!state.people.size) {
    if (ui.count) ui.count.textContent = favouritesCountText(0);
    ui.content.replaceChildren(favouritesEmptyState('Open a GEDCOM first: favourites are saved per tree.'));
    return;
  }
  const all = favouritePeople()
    .map((person) => ({ person, addedDate: favouritesMap().get(person.id) || '' }))
    .sort((left, right) => compareFavourites(left, right, favouritesSort));
  const query = normalizeDirectoryName((ui.search?.value || '').trim());
  const shown = query
    ? all.filter((entry) => normalizeDirectoryName(`${entry.person.name} ${entry.person.givenName} ${entry.person.surname} ${entry.person.id}`).includes(query))
    : all;
  if (ui.count) ui.count.textContent = all.length ? favouritesCountText(all.length) : favouritesCountText(0);

  ui.content.replaceChildren();
  if (!all.length) {
    ui.content.append(favouritesEmptyState());
    return;
  }
  if (!shown.length) {
    const empty = document.createElement('p');
    empty.className = 'favourites-empty-note';
    empty.textContent = 'No favourite matches this search.';
    ui.content.append(empty);
    return;
  }
  const grid = document.createElement('div');
  grid.className = 'favourites-grid';
  for (const entry of shown) grid.append(favouritesCard(entry));
  ui.content.append(grid);
}

function favouritesEmptyState(noteText = 'Add people using the Add to Favourites button on any person record.') {
  const box = document.createElement('div');
  box.className = 'favourites-empty';
  const heart = document.createElement('span');
  heart.className = 'favourites-empty-icon';
  heart.setAttribute('aria-hidden', 'true');
  heart.append(createButtonIcon('heart'));
  const heading = document.createElement('h2');
  heading.textContent = 'No favourites yet';
  const note = document.createElement('p');
  note.textContent = noteText;
  box.append(heart, heading, note);
  return box;
}

// One favourite card. The image, initials and lifespan come from the same
// helpers the directory and person record use, so a card never disagrees with
// the rest of the app.
function favouritesCard({ person, addedDate }) {
  const card = document.createElement('article');
  card.className = 'favourites-card';
  card.dataset.favouritePerson = person.id;
  card.tabIndex = 0;
  card.setAttribute('role', 'button');
  card.setAttribute('aria-label', `Open ${person.name}`);
  if (person.id === state.selectedId) card.classList.add('is-selected');

  const media = document.createElement('div');
  media.className = 'favourites-card-media';
  const image = primaryImageFor(person);
  if (image) {
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.decoding = 'async';
    img.alt = '';
    img.src = mediaThumbnailUrl(image.file) || mediaUrl(image.file);
    media.append(img);
  } else {
    const monogram = document.createElement('span');
    monogram.className = 'favourites-card-initials';
    // initials() is the app's own initials helper; the element is named
    // separately so it cannot shadow the function.
    monogram.textContent = initials(person.name);
    media.append(monogram);
  }
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'favourites-card-remove';
  remove.dataset.favouriteRemove = person.id;
  remove.title = `Remove ${person.name} from favourites`;
  remove.setAttribute('aria-label', `Remove ${person.name} from favourites`);
  remove.append(createButtonIcon('heart'));
  remove.addEventListener('click', (event) => {
    // Removing must not also open the person.
    event.stopPropagation();
    toggleFavourite(person.id);
  });
  media.append(remove);

  const body = document.createElement('div');
  body.className = 'favourites-card-body';
  const name = document.createElement('h2');
  name.className = 'favourites-card-name';
  name.textContent = person.name;
  name.title = person.name;
  body.append(name);

  const life = document.createElement('p');
  life.className = 'favourites-card-life';
  life.textContent = lifespan(person) || 'Dates not recorded';
  body.append(life);

  const birth = person.events?.find((event) => event.type === 'BIRT')?.place || '';
  if (birth) {
    const place = document.createElement('p');
    place.className = 'favourites-card-place';
    place.textContent = birth;
    place.title = birth;
    body.append(place);
  }

  const meta = document.createElement('p');
  meta.className = 'favourites-card-meta';
  const id = document.createElement('span');
  id.className = 'favourites-card-id';
  id.textContent = `@${person.id}@`;
  meta.append(id);
  if (addedDate) {
    const added = document.createElement('span');
    added.className = 'favourites-card-added';
    added.textContent = `Added ${favouritesDateLabel(addedDate)}`;
    meta.append(added);
  }
  body.append(meta);

  card.append(media, body);
  card.addEventListener('click', () => openFavouritePerson(person.id));
  card.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    openFavouritePerson(person.id);
  });
  return card;
}

function favouritesDateLabel(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

// Selecting a card behaves exactly like choosing that person anywhere else:
// the tree view comes back with them focused and the person record filled in.
function openFavouritePerson(personId) {
  if (!state.people.has(personId)) return;
  setFavouritesMode(false);
  if (state.mapMode) setMapMode(false);
  setFocus(personId, true);
  renderDetails();
}

// ---------- Page mode ----------

function setFavouritesMode(on) {
  const ui = favouritesElements();
  if (!ui.view) return;
  if (on && !state.people.size) {
    showToast('Open a GEDCOM first: favourites are saved per tree.');
    return;
  }
  // The other full-page views must stand down first: each of them owns the
  // shell's visibility, so closing them is what makes leaving Favourites
  // restore the tree cleanly.
  if (on) {
    if (state.reportsMode) setReportsMode(false);
    if (state.mediaLibraryMode) setMediaLibraryMode(false);
    if (state.mapMode) setMapMode(false);
    if (state.treeMaintenanceMode) setTreeMaintenanceMode(false);
  }
  favouritesMode = Boolean(on);
  ui.view.hidden = !on;
  elements.appShell.hidden = Boolean(on);
  if (on) {
    renderFavourites();
    ui.view.scrollTop = 0;
    syncFavouritesControls();
  }
  syncViewSwitch();
}

function favouritesModeIsOn() {
  return favouritesMode;
}

// ---------- Wiring ----------

window.KinshipFavourites = {
  open: () => setFavouritesMode(true),
  close: () => setFavouritesMode(false),
  toggle: toggleFavourite,
  isFavourite,
  count: favouriteCount,
  refresh: renderFavourites,
  normalize: normalizeFavouriteEntries
};

const favouritesViewElement = document.querySelector('#favouritesView');
if (favouritesViewElement) {
  favouritesViewElement.querySelector('#favouritesBackButton')?.addEventListener('click', () => setFavouritesMode(false));
  favouritesViewElement.querySelector('#favouritesSearch')?.addEventListener('input', renderFavourites);
  favouritesViewElement.querySelector('#favouritesSort')?.addEventListener('change', (event) => {
    const value = event.target.value;
    favouritesSort = favouritesSortOptions.has(value) ? value : favouritesDefaultSort;
    saveFavourites();
    renderFavourites();
  });
}

// The record's heart, delegated from the details panel so a re-render cannot
// leave a stale listener behind.
document.addEventListener('click', (event) => {
  const button = event.target.closest?.('[data-favourite-toggle]');
  if (!button) return;
  event.preventDefault();
  event.stopPropagation();
  toggleFavourite(button.dataset.favouriteToggle);
});

// The favourites record is read as soon as the tree is known to the page.
loadFavourites();
  // ---------------------------------------------------------------------------
  // 18. Historical Gazetteer: offline resolution of historic place names
  // ---------------------------------------------------------------------------
  // Resolves genealogy places from roughly 1700-1970 — former German/Prussian,
  // Austro-Hungarian, Russian-empire and British-isles spellings — onto modern
  // coordinates. Data comes from data/historical-gazetteer.js (window.
  // KINSHIP_HISTORICAL_GAZETTEER), curated from the World Historical Gazetteer,
  // Getty TGN and GeoNames alternate names, and stays editable from the Tools >
  // Historical Gazetteer screen. Everything runs offline; each lookup is one
  // map read after the index is built.

  const historicalGazetteerData = () => window.KINSHIP_HISTORICAL_GAZETTEER || { places: {}, aliases: {}, regions: {} };

  // Normalises a place string the way the alias table is spelled: case-folded,
  // diacritics folded (Königsberg -> Konigsberg), punctuation ignored.
  function normalizeHistoricalPlace(text) {
    return String(text || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\b(kingdom of|province of|duchy of|county of|co\.|free city of|city of)\b/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  let historicalPlaceIndex = null;
  let historicalAliasIndex = null;
  let historicalRegionIndex = null;
  let historicalFuzzyIndex = null;
  let historicalLookupCache = new Map();
  let historicalUserAliases = {};

  // The user's own aliases (added in Tools > Historical Gazetteer) ride in the
  // selections store so they survive restarts like every other preference.
  function loadUserAliases() {
    try { historicalUserAliases = readSelection('kinship-atlas:historical-aliases') || {}; } catch { historicalUserAliases = {}; }
  }

  function saveUserAliases() {
    storeSelection('kinship-atlas:historical-aliases', historicalUserAliases);
  }

  function buildHistoricalIndexes() {
    const data = historicalGazetteerData();
    historicalPlaceIndex = new Map();
    for (const [name, entry] of Object.entries(data.places)) {
      historicalPlaceIndex.set(normalizeHistoricalPlace(name), entry);
    }
    historicalAliasIndex = new Map();
    for (const [alias, target] of Object.entries({ ...data.aliases, ...historicalUserAliases })) {
      const resolved = historicalPlaceIndex.get(normalizeHistoricalPlace(target))
        || (data.regions[target] ? null : null) || data.regions[normalizeHistoricalPlace(target)];
      historicalAliasIndex.set(normalizeHistoricalPlace(alias), { target, region: data.regions[normalizeHistoricalPlace(target)] || null });
    }
    historicalRegionIndex = new Map();
    for (const [name, entry] of Object.entries(data.regions)) {
      historicalRegionIndex.set(normalizeHistoricalPlace(name), entry);
    }
    // Fuzzy index: every known spelling (places + regions + alias keys) by its
    // normalised name, so an exact miss can still find the closest spelling.
    historicalFuzzyIndex = new Map();
    const addFuzzy = (name) => {
      const key = normalizeHistoricalPlace(name);
      if (!key || historicalFuzzyIndex.has(key)) return;
      historicalFuzzyIndex.set(key, name);
    };
    for (const name of Object.keys(data.places)) addFuzzy(name);
    for (const name of Object.keys(data.regions)) addFuzzy(name);
    for (const alias of Object.keys({ ...data.aliases, ...historicalUserAliases })) addFuzzy(alias);
  }

  function rebuildHistoricalIndexes() {
    historicalPlaceIndex = null;
    historicalLookupCache = new Map();
    buildHistoricalIndexes();
  }

  // A place string like "Königsberg, East Prussia" may carry several parts; the
  // strongest result wins: an exact town beats an alias beats a region. Parts
  // are tried last-to-first so trailing country/region text does not mask the
  // town name, but the town (first part) wins when both match.
  function resolveHistoricalPlace(placeText) {
    const raw = String(placeText || '').trim();
    if (!raw) return null;
    if (historicalLookupCache.has(raw)) return historicalLookupCache.get(raw);
    if (!historicalPlaceIndex) buildHistoricalIndexes();
    const parts = raw.split(',').map((part) => part.trim()).filter(Boolean);
    let best = null;
    // Steps 1-3 run per comma part; the earliest (most specific) part wins.
    for (const part of parts) {
      const key = normalizeHistoricalPlace(part);
      if (!key) continue;
      let found = null;
      let kind = '';
      if (historicalPlaceIndex.has(key)) { found = historicalPlaceIndex.get(key); kind = 'town'; }
      else if (historicalAliasIndex.has(key)) {
        const hit = historicalAliasIndex.get(key);
        found = hit.region
          ? { modernName: hit.target, country: 'Historic Region', latitude: hit.region.latitude, longitude: hit.region.longitude, historicalRegion: hit.target, viaAlias: true }
          : null;
        kind = hit.region ? 'region-alias' : 'alias';
        if (!found && historicalPlaceIndex.get(normalizeHistoricalPlace(hit.target))) {
          found = { ...historicalPlaceIndex.get(normalizeHistoricalPlace(hit.target)), viaAlias: true };
        }
      }
      if (!found && historicalRegionIndex.has(key)) { found = { ...historicalRegionIndex.get(key), historicalRegion: part }; kind = 'region'; }
      if (found && !best) best = { ...found, matchedText: part, matchedKind: kind, viaAlias: found.viaAlias || kind === 'alias' };
      // Keep scanning: a later part that names an actual town outranks an
      // earlier region-only hit ("East Prussia, Königsberg" -> Königsberg).
      if (found && best && best.matchedKind !== 'town' && kind === 'town') best = { ...found, matchedText: part, matchedKind: kind, viaAlias: found.viaAlias || kind === 'alias' };
    }
    // Step 4: normalisation fixes spellings like "Co. Clare" -> "County Clare";
    // the indexes were already built normalised, so a miss here falls through
    // to fuzzy matching (step 6).
    if (!best) {
      const joined = normalizeHistoricalPlace(raw);
      if (historicalRegionIndex.has(joined)) best = { ...historicalRegionIndex.get(joined), matchedText: raw, matchedKind: 'region' };
    }
    if (!best) {
      const fuzzy = findHistoricalFuzzy(raw);
      if (fuzzy) {
        const key = normalizeHistoricalPlace(fuzzy.name);
        if (historicalPlaceIndex.has(key)) best = { ...historicalPlaceIndex.get(key), matchedText: fuzzy.name, matchedKind: 'fuzzy', viaAlias: fuzzy.distance > 0, fuzzyDistance: fuzzy.distance };
        else if (historicalRegionIndex.has(key)) best = { ...historicalRegionIndex.get(key), matchedText: fuzzy.name, matchedKind: 'fuzzy', viaAlias: fuzzy.distance > 0, fuzzyDistance: fuzzy.distance };
      }
    }
    const result = best ? {
      latitude: best.latitude,
      longitude: best.longitude,
      label: best.modernName || best.matchedText,
      historicalName: best.matchedText,
      historicalRegion: best.historicalRegion || '',
      country: best.country || '',
      precision: best.matchedKind === 'region' ? 'region' : 'city',
      source: 'historical-gazetteer',
      viaAlias: Boolean(best.viaAlias),
      fuzzyDistance: best.fuzzyDistance || 0,
      startYear: best.startYear ?? null,
      endYear: best.endYear ?? null
    } : null;
    if (historicalLookupCache.size > 2000) historicalLookupCache.clear();
    historicalLookupCache.set(raw, result);
    return result;
  }

  // Levenshtein distance capped at a small budget, so lookups stay fast even
  // with a few thousand names.
  function historicalEditDistance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i += 1) {
      const current = [i];
      let rowMin = i;
      for (let j = 1; j <= b.length; j += 1) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        const value = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
        current.push(value);
        if (value < rowMin) rowMin = value;
      }
      if (rowMin > max) return max + 1;
      previous = current;
    }
    return previous[b.length];
  }

  function findHistoricalFuzzy(placeText) {
    if (!historicalFuzzyIndex) buildHistoricalIndexes();
    const key = normalizeHistoricalPlace(placeText);
    if (!key || key.length < 4) return null;
    // The allowed distance grows with length: 1 typo in a short name, 2 in a
    // long one ("Schneidemuhl" vs "Schneidemühl" is already caught by
    // normalisation, so remaining fuzz is genuine spelling drift).
    const budget = key.length >= 9 ? 2 : 1;
    let bestName = '';
    let bestDistance = budget + 1;
    for (const name of historicalFuzzyIndex.keys()) {
      if (Math.abs(name.length - key.length) > budget) continue;
      const distance = historicalEditDistance(key, name, budget);
      if (distance < bestDistance || (distance === bestDistance && name.length === key.length)) {
        bestDistance = distance;
        bestName = name;
      }
    }
    return bestName && bestDistance <= budget ? { name: bestName, distance: bestDistance } : null;
  }

  // The three tables, in the shape the admin page edits and exports.
  function historicalGazetteerTables() {
    return {
      places: { ...historicalGazetteerData().places },
      aliases: { ...historicalGazetteerData().aliases, ...historicalUserAliases },
      regions: { ...historicalGazetteerData().regions }
    };
  }

  function addHistoricalAlias(alias, target) {
    const cleanAlias = String(alias || '').trim();
    const cleanTarget = String(target || '').trim();
    if (!cleanAlias || !cleanTarget) return false;
    historicalUserAliases[cleanAlias] = cleanTarget;
    saveUserAliases();
    rebuildHistoricalIndexes();
    return true;
  }

  function addHistoricalPlace(name, entry) {
    const data = window.KINSHIP_HISTORICAL_GAZETTEER;
    if (!data || !String(name || '').trim()) return false;
    data.places[String(name).trim()] = {
      modernName: String(entry.modernName || name).trim(),
      country: String(entry.country || '').trim(),
      latitude: Number(entry.latitude),
      longitude: Number(entry.longitude),
      historicalRegion: String(entry.historicalRegion || '').trim(),
      startYear: entry.startYear === '' || entry.startYear == null ? null : Number(entry.startYear),
      endYear: entry.endYear === '' || entry.endYear == null ? null : Number(entry.endYear)
    };
    rebuildHistoricalIndexes();
    return true;
  }

  function editHistoricalPlace(name, entry) {
    const data = window.KINSHIP_HISTORICAL_GAZETTEER;
    const key = String(name || '').trim();
    if (!data || !data.places[key]) return false;
    data.places[key] = { ...data.places[key], ...entry };
    rebuildHistoricalIndexes();
    return true;
  }

  // --- Tools > Historical Gazetteer -----------------------------------------
  // Search, add, edit, test-resolve and import/export the gazetteer tables.
  function openHistoricalGazetteerDialog() {
    if (!window.KINSHIP_HISTORICAL_GAZETTEER) {
      showToast('The historical gazetteer data file was not found next to the app.');
      return;
    }
    loadUserAliases();
    const dialog = document.createElement('dialog');
    dialog.className = 'app-dialog gazetteer-dialog';
    dialog.innerHTML = `
      <header class="gazetteer-header">
        <h2>Historic City Names List</h2>
        <button type="button" class="dialog-close" aria-label="Close">&times;</button>
      </header>
      <p class="gazetteer-hint">Resolves historic place names (1700-1970) — former Prussian, Austro-Hungarian, Russian and British-isles spellings — onto modern map coordinates. Everything is stored and resolved on this device.</p>
      <div class="gazetteer-search-row">
        <input type="search" class="gazetteer-search" placeholder="Test resolve a place, e.g. Königsberg, East Prussia" aria-label="Place to resolve">
        <button type="button" class="dialog-button dialog-button-primary gazetteer-test">Test resolve</button>
      </div>
      <div class="gazetteer-result" hidden></div>
      <div class="gazetteer-tabs" role="tablist">
        <button type="button" class="dialog-button gazetteer-tab is-current" data-gazetteer-tab="places" role="tab" aria-selected="true">Historic places</button>
        <button type="button" class="dialog-button gazetteer-tab" data-gazetteer-tab="aliases" role="tab" aria-selected="false">Aliases</button>
        <button type="button" class="dialog-button gazetteer-tab" data-gazetteer-tab="regions" role="tab" aria-selected="false">Historic regions</button>
      </div>
      <div class="gazetteer-add-row">
        <input type="text" class="gazetteer-add-name" placeholder="Historic name (e.g. Lyck)" aria-label="Historic name">
        <input type="text" class="gazetteer-add-target" placeholder="Modern name or town (e.g. Elk)" aria-label="Modern name">
        <input type="number" class="gazetteer-add-lat" step="any" placeholder="Latitude" aria-label="Latitude">
        <input type="number" class="gazetteer-add-lon" step="any" placeholder="Longitude" aria-label="Longitude">
        <input type="text" class="gazetteer-add-region" placeholder="Region" aria-label="Historical region">
        <button type="button" class="dialog-button dialog-button-primary gazetteer-add">Add</button>
      </div>
      <p class="gazetteer-add-hint">Two names filled: adds an alias from the first to the second. Name plus coordinates: adds a historic place.</p>
      <div class="gazetteer-list" role="tabpanel"></div>
      <div class="dialog-actions">
        <button type="button" class="dialog-button gazetteer-export">Export JSON</button>
        <label class="dialog-button gazetteer-import-label" for="gazetteerImportInput">Import JSON
          <input id="gazetteerImportInput" type="file" accept=".json,application/json" hidden>
        </label>
        <button type="button" class="dialog-button dialog-button-quiet gazetteer-reload">Reload from data file</button>
      </div>
      <p id="gazetteerError" class="form-error" role="alert" hidden></p>
    `;
    const showError = (message) => {
      const box = dialog.querySelector('#gazetteerError');
      box.textContent = message;
      box.hidden = false;
    };
    const clearError = () => { dialog.querySelector('#gazetteerError').hidden = true; };
    const close = () => { dialog.close(); dialog.remove(); };
    dialog.querySelector('.dialog-close').addEventListener('click', close);
    dialog.addEventListener('click', (event) => { if (event.target === dialog) close(); });

    let currentTab = 'places';
    const list = dialog.querySelector('.gazetteer-list');
    const searchInput = dialog.querySelector('.gazetteer-search');
    const resultBox = dialog.querySelector('.gazetteer-result');

    const renderList = () => {
      const tables = historicalGazetteerTables();
      const filter = searchInput.value.trim().toLocaleLowerCase();
      const entries = Object.entries(tables[currentTab] || {})
        .filter(([name]) => !filter || name.toLocaleLowerCase().includes(filter) || JSON.stringify(tables[currentTab][name]).toLocaleLowerCase().includes(filter));
      list.replaceChildren();
      if (!entries.length) {
        const empty = document.createElement('p');
        empty.className = 'gazetteer-empty';
        empty.textContent = filter ? 'No entries match the search.' : 'No entries yet.';
        list.append(empty);
        return;
      }
      for (const [name, entry] of entries) {
        const row = document.createElement('div');
        row.className = 'gazetteer-row';
        const label = document.createElement('span');
        label.className = 'gazetteer-row-name';
        label.textContent = name;
        const detail = document.createElement('span');
        detail.className = 'gazetteer-row-detail';
        detail.textContent = currentTab === 'aliases'
          ? `→ ${typeof entry === 'string' ? entry : JSON.stringify(entry)}`
          : `${entry.modernName || entry.historicalRegion || ''} · ${entry.latitude}, ${entry.longitude}${entry.country ? ` · ${entry.country}` : ''}`;
        const coordsButton = currentTab === 'aliases' ? null : (() => {
          const button = makeButton('', 'gazetteer-map');
          button.type = 'button';
          button.title = `Show "${name}" on the map site`;
          button.setAttribute('aria-label', button.title);
          setButtonContent(button, 'mapPin', '');
          button.addEventListener('click', () => {
            openLocationOnMap(`${entry.latitude},${entry.longitude}`);
          });
          return button;
        })();
        const editButton = makeButton('Edit', 'gazetteer-edit');
        editButton.type = 'button';
        editButton.addEventListener('click', () => {
          const nextLat = window.prompt(`New latitude for ${name}`, entry.latitude);
          if (nextLat === null) return;
          const nextLon = window.prompt(`New longitude for ${name}`, entry.longitude);
          if (nextLon === null) return;
          const lat = Number(nextLat);
          const lon = Number(nextLon);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) { showError('Coordinates must be numbers.'); return; }
          if (currentTab === 'places') {
            editHistoricalPlace(name, { latitude: lat, longitude: lon });
            if (!window.KINSHIP_GAZETTEER_EDITS) window.KINSHIP_GAZETTEER_EDITS = {};
            window.KINSHIP_GAZETTEER_EDITS[name] = { latitude: lat, longitude: lon };
          }
          clearError();
          renderList();
          showToast(`Coordinates for ${name} updated for this session. Export JSON to keep them permanently.`);
        });
        row.append(label, detail);
        if (coordsButton) row.append(coordsButton);
        row.append(editButton);
        list.append(row);
      }
    };

    for (const tab of dialog.querySelectorAll('.gazetteer-tab')) {
      tab.addEventListener('click', () => {
        currentTab = tab.dataset.gazetteerTab;
        for (const other of dialog.querySelectorAll('.gazetteer-tab')) {
          other.classList.toggle('is-current', other === tab);
          other.setAttribute('aria-selected', String(other === tab));
        }
        renderList();
      });
    }
    searchInput.addEventListener('input', renderList);

    dialog.querySelector('.gazetteer-test').addEventListener('click', () => {
      const place = searchInput.value.trim();
      clearError();
      resultBox.hidden = true;
      if (!place) return;
      const started = performance.now();
      const result = resolveHistoricalPlace(place);
      const elapsed = Math.round(performance.now() - started);
      resultBox.hidden = false;
      if (!result) {
        resultBox.textContent = `No match for "${place}" (${elapsed} ms). Add it as a historic place or alias below.`;
        return;
      }
      resultBox.innerHTML = '';
      const line = document.createElement('div');
      line.textContent = `✓ ${result.label} — ${result.latitude}, ${result.longitude} (${result.country || 'no country'})${result.historicalRegion ? ` · ${result.historicalRegion}` : ''}${result.viaAlias ? ' · via alias' : ''}${result.fuzzyDistance ? ` · fuzzy match (distance ${result.fuzzyDistance})` : ''}`;
      line.className = 'gazetteer-result-line';
      const timing = document.createElement('div');
      timing.className = 'gazetteer-result-timing';
      timing.textContent = `${result.precision} · resolved in ${elapsed} ms`;
      resultBox.append(line, timing);
    });
    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); dialog.querySelector('.gazetteer-test').click(); }
    });

    dialog.querySelector('.gazetteer-add').addEventListener('click', () => {
      const name = dialog.querySelector('.gazetteer-add-name').value.trim();
      const target = dialog.querySelector('.gazetteer-add-target').value.trim();
      const lat = dialog.querySelector('.gazetteer-add-lat').value.trim();
      const lon = dialog.querySelector('.gazetteer-add-lon').value.trim();
      const region = dialog.querySelector('.gazetteer-add-region').value.trim();
      clearError();
      if (!name) { showError('Enter the historic name to add.'); return; }
      if (lat && lon) {
        if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon))) { showError('Coordinates must be numbers.'); return; }
        addHistoricalPlace(name, { modernName: target || name, country: '', latitude: lat, longitude: lon, historicalRegion: region });
        showToast(`${name} added to the historic places table.`);
      } else if (target) {
        addHistoricalAlias(name, target);
        showToast(`${name} → ${target} saved as an alias.`);
      } else {
        showError('Fill the modern name (for an alias) or both coordinates (for a historic place).');
        return;
      }
      for (const input of dialog.querySelectorAll('.gazetteer-add-row input')) input.value = '';
      renderList();
    });

    // Export writes the merged tables (built-in + user aliases + session edits).
    dialog.querySelector('.gazetteer-export').addEventListener('click', () => {
      const tables = historicalGazetteerTables();
      if (window.KINSHIP_GAZETTEER_EDITS) {
        for (const [name, edit] of Object.entries(window.KINSHIP_GAZETTEER_EDITS)) {
          if (tables.places[name]) Object.assign(tables.places[name], edit);
        }
      }
      const payload = JSON.stringify({
        historicalGazetteer: tables.places,
        placeAliases: tables.aliases,
        historicalRegions: tables.regions
      }, null, 2);
      const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'historical-gazetteer-export.json';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    dialog.querySelector('#gazetteerImportInput').addEventListener('change', async (event) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      clearError();
      try {
        const parsed = JSON.parse(await file.text());
        const places = parsed.historicalGazetteer || parsed.places || {};
        const aliases = parsed.placeAliases || parsed.aliases || {};
        const regions = parsed.historicalRegions || parsed.regions || {};
        const data = window.KINSHIP_HISTORICAL_GAZETTEER;
        let added = 0;
        for (const [name, entry] of Object.entries(places)) {
          if (typeof entry?.latitude !== 'number') continue;
          data.places[name] = { modernName: entry.modernName || name, country: entry.country || '', latitude: entry.latitude, longitude: entry.longitude, historicalRegion: entry.historicalRegion || '', startYear: entry.startYear ?? null, endYear: entry.endYear ?? null };
          added += 1;
        }
        for (const [alias, target] of Object.entries(aliases)) {
          if (typeof target !== 'string') continue;
          historicalUserAliases[alias] = target;
          added += 1;
        }
        for (const [name, entry] of Object.entries(regions)) {
          if (typeof entry?.latitude !== 'number') continue;
          data.regions[name] = entry;
          added += 1;
        }
        saveUserAliases();
        rebuildHistoricalIndexes();
        renderList();
        showToast(`Imported ${added} gazetteer entries. Export JSON to keep them permanently.`);
      } catch (error) {
        showError(`The file could not be imported (${error.message}).`);
      }
    });

    dialog.querySelector('.gazetteer-reload').addEventListener('click', () => {
      // Reloading the script tag is not possible offline in a loaded page; the
      // honest reset is clearing user aliases and session edits.
      historicalUserAliases = {};
      saveUserAliases();
      window.KINSHIP_GAZETTEER_EDITS = {};
      rebuildHistoricalIndexes();
      renderList();
      showToast('User aliases and session coordinate edits cleared; built-in data restored.');
    });

    renderList();
    document.body.append(dialog);
    dialog.showModal();
  }

  // Public surface: map.js and future screens call these without reaching into
  // the bundle's internals.
  window.KinshipHistoricalGazetteer = {
    resolve: resolveHistoricalPlace,
    tables: historicalGazetteerTables,
    addAlias: addHistoricalAlias,
    addPlace: addHistoricalPlace,
    editPlace: editHistoricalPlace,
    openDialog: openHistoricalGazetteerDialog,
    setProvider: setPreferredMapProvider
  };
  loadUserAliases();
  buildHistoricalIndexes();
})();
