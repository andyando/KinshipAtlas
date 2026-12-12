  // ---------------------------------------------------------------------------
  // 23f. Biography Builder
  // ---------------------------------------------------------------------------
  // Generates a narrative biography for one person from facts already stored in
  // the tree: life events, relationships, sources, media, the research journal
  // and hypotheses. It is a generated VIEW: nothing is written to the GEDCOM.
  //
  // Rules enforced by construction:
  //   * Every sentence is built from a recorded value. Nothing is invented.
  //   * A missing date, place or relationship simply omits that clause.
  //   * Sections with no content are dropped, so the output never shows an
  //     empty "Military Service" heading for someone who never served.
  //   * Journal notes appear only when explicitly tagged "significant".
  //   * Hypotheses are clearly separated from facts and only active ones show.
  //
  // The engine returns plain data (biographyBuild). Rendering (biographyRender)
  // and printing (biographyPrint) are separate, so tests exercise the narrative
  // without a DOM.

  const biographySettingsStorageKey = 'kinship-atlas:biography-settings:v1';

  // Same data, four lengths. "standard" is the default.
  const biographyStyles = [
    { id: 'brief', label: 'Brief Summary' },
    { id: 'standard', label: 'Standard Biography' },
    { id: 'detailed', label: 'Detailed Biography' },
    { id: 'book', label: 'Book Chapter' }
  ];

  // Everything defaults on; a saved record only overrides what it names.
  function biographyDefaultSettings() {
    return {
      includeResearchNotes: true,
      includeSources: true,
      includeTimeline: true,
      includeHypotheses: true,
      printPhotos: true,
      style: 'standard'
    };
  }

  function biographyNormalizeSettings(saved) {
    const settings = biographyDefaultSettings();
    if (!saved || typeof saved !== 'object') return settings;
    for (const key of ['includeResearchNotes', 'includeSources', 'includeTimeline', 'includeHypotheses', 'printPhotos']) {
      if (typeof saved[key] === 'boolean') settings[key] = saved[key];
    }
    if (biographyStyles.some((style) => style.id === saved.style)) settings.style = saved.style;
    return settings;
  }

  function biographyLoadSettings() {
    let saved = null;
    try { saved = readSelection(biographySettingsStorageKey); } catch { saved = null; }
    return biographyNormalizeSettings(saved);
  }

  function biographySaveSettings(settings) {
    const normalized = biographyNormalizeSettings(settings);
    let ok = false;
    try { ok = storeSelection(biographySettingsStorageKey, normalized) !== false; } catch { ok = false; }
    return { settings: normalized, saved: ok };
  }

  // ---- Text helpers (pure) ----

  // A GEDCOM date split into its parts, without ever completing a missing one.
  // "12 MAR 1842" -> { day: 12, month: 'March', year: 1842, text: '12 MAR 1842',
  // qualifier: '' }. "ABT 1842" keeps its qualifier so the prose can say "about".
  function biographyDateParts(date) {
    const text = String(date || '').trim();
    const result = { day: null, month: '', year: null, text, qualifier: '', range: false };
    if (!text) return result;
    const upper = text.toLocaleUpperCase();
    if (/^(BET|FROM)\b/.test(upper)) result.range = true;
    else if (/^(BEF|AFT|ABT|ABOUT|CAL|EST|C)\b/.test(upper)) {
      result.qualifier = upper.split(/\s+/)[0].replace('ABOUT', 'ABT');
      if (result.qualifier === 'C') result.qualifier = 'ABT';
    }
    const monthNames = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    const full = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const yearMatch = upper.match(/\b(\d{4})\b/);
    if (yearMatch) result.year = Number(yearMatch[1]);
    const monthMatch = upper.match(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\b/);
    if (monthMatch) result.month = full[monthNames.indexOf(monthMatch[1])];
    const dayMatch = upper.match(/\b(\d{1,2})\s+(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)/);
    if (dayMatch) result.day = Number(dayMatch[1]);
    return result;
  }

  // A date as it reads inside a sentence. The original string is never
  // reinterpreted: a year-only date stays a year, an "ABT" stays "about".
  function biographyDatePhrase(date) {
    const parts = biographyDateParts(date);
    if (!parts.text) return '';
    if (parts.range) return parts.text.toLowerCase().replace(/\b(bet|from|and|to)\b/gi, (word) => word.toLowerCase());
    const qualifier = { ABT: 'about ', BEF: 'before ', AFT: 'after ', CAL: 'about ', EST: 'about ' }[parts.qualifier] || '';
    if (parts.day && parts.month && parts.year) return `${qualifier}${parts.day} ${parts.month} ${parts.year}`;
    if (parts.month && parts.year) return `${qualifier}${parts.month} ${parts.year}`;
    if (parts.year) return `${qualifier}${parts.year}`;
    return parts.text;
  }

  function biographyYear(date) {
    return biographyDateParts(date).year;
  }

  // "a" / "an" chosen by the first sound of the following word.
  function biographyArticle(word) {
    return /^[aeiou]/i.test(String(word || '').trim()) ? 'an' : 'a';
  }

  function biographySentence(text) {
    const value = String(text || '').trim();
    if (!value) return '';
    return /[.!?]$/.test(value) ? value : `${value}.`;
  }

  function biographyJoin(parts) {
    const items = parts.filter(Boolean);
    if (items.length <= 1) return items.join('');
    if (items.length === 2) return `${items[0]} and ${items[1]}`;
    return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
  }

  // "1842–1912", "b. 1842", "d. 1912", or "" when neither year is known.
  function biographyLifespan(birthDate, deathDate) {
    const birth = biographyYear(birthDate);
    const death = biographyYear(deathDate);
    if (birth && death) return `${birth}–${death}`;
    if (birth) return `b. ${birth}`;
    if (death) return `d. ${death}`;
    return '';
  }

  // A count as words for small numbers, digits above ten.
  const biographyNumberWords = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  function biographyCount(count) {
    return count >= 0 && count < biographyNumberWords.length ? biographyNumberWords[count] : String(count);
  }

  // ---- Data gathering (pure reads, no DOM) ----

  // The events that describe a life, grouped by fact key. Marriage and divorce
  // come from the FAM records (see marriageEventsFor) so a marriage is never
  // missed just because it is stored on the family rather than the person.
  function biographyEventsFor(person) {
    const events = [...(person?.events || []), ...(typeof marriageEventsFor === 'function' ? marriageEventsFor(person) : [])].filter(Boolean);
    return events.map((event) => ({
      type: String(event.type || '').toUpperCase(),
      detail: event.detail || '',
      title: event.title || '',
      date: event.date || '',
      place: event.place || '',
      value: event.value || '',
      notes: Array.isArray(event.notes) ? event.notes.filter(Boolean) : [],
      sources: Array.isArray(event.sources) ? event.sources : [],
      mediaPaths: Array.isArray(event.mediaPaths) ? event.mediaPaths : [],
      spouseId: event.spouseId || '',
      familyId: event.familyId || '',
      notable: Boolean(event.notable)
    }));
  }

  // The fact key for an event, matching the analytics engine so the biography and
  // the Research Centre agree about what an event is.
  function biographyFactKey(event) {
    if (typeof analyticsFactKey === 'function') return analyticsFactKey(event);
    return String(event?.type || '').toLowerCase();
  }

  function biographyEventsOfKey(events, key) {
    return events.filter((event) => biographyFactKey(event) === key);
  }

  // A person's relationships, resolved to names and years. Only recorded people
  // appear; an unrecorded parent slot is simply absent, never invented.
  function biographyRelations(person) {
    const read = (id) => {
      const related = state.people.get(id);
      if (!related) return null;
      const birth = related.events.find((event) => event.type === 'BIRT')?.date || '';
      const death = related.events.find((event) => event.type === 'DEAT')?.date || '';
      return { id, name: related.name, sex: related.sex, birthDate: birth, deathDate: death, lifespan: biographyLifespan(birth, death) };
    };
    const parents = (typeof parentsOf === 'function' ? parentsOf(person.id) : []).map(read).filter(Boolean);
    const siblings = (typeof siblingsOf === 'function' ? siblingsOf(person.id) : []).map(read).filter(Boolean);
    const partners = (typeof partnersOf === 'function' ? partnersOf(person.id) : []).map((entry) => {
      const info = read(entry.id);
      if (!info) return null;
      info.family = entry.family || null;
      return info;
    }).filter(Boolean);
    const children = (typeof childrenOf === 'function' ? childrenOf(person.id) : []).map(read).filter(Boolean);
    return { parents, siblings, partners, children };
  }

  // Journal entries the user has explicitly marked significant. There is no
  // dedicated flag on a journal entry, so the marker is a tag named
  // "significant" (any case). Everything else stays out of the biography.
  function biographySignificantJournal(personId) {
    if (typeof journalEntries !== 'function') return [];
    return journalEntries(personId).filter((entry) =>
      (entry.tags || []).some((tag) => String(tag).trim().toLocaleLowerCase() === 'significant'));
  }

  // Only active theories: an open or likely hypothesis. Verified ones have become
  // facts, and rejected ones are not current research questions.
  function biographyActiveHypotheses(personId) {
    if (typeof hypothesesFor !== 'function') return [];
    return hypothesesFor(personId).filter((hypothesis) => hypothesis.status === 'open' || hypothesis.status === 'likely');
  }

  // Distinct places in the order they appear, used for "primary location".
  function biographyPrimaryLocation(events) {
    const rank = { birth: 0, residence: 1, death: 2, burial: 3, census: 4 };
    const candidates = [];
    for (const event of events) {
      if (!event.place) continue;
      const key = biographyFactKey(event);
      if (!(key in rank)) continue;
      candidates.push({ place: event.place, rank: rank[key], year: biographyYear(event.date) || 0 });
    }
    candidates.sort((left, right) => left.rank - right.rank || left.year - right.year);
    return candidates.length ? candidates[0].place : '';
  }

  // The distinct places a person is recorded at, for Travel and Migration.
  function biographyPlaces(events) {
    const seen = new Map();
    for (const event of events) {
      const place = String(event.place || '').trim();
      if (!place) continue;
      if (!seen.has(place)) seen.set(place, { place, firstYear: biographyYear(event.date), keys: new Set() });
      const entry = seen.get(place);
      entry.keys.add(biographyFactKey(event));
      if (!entry.firstYear && biographyYear(event.date)) entry.firstYear = biographyYear(event.date);
    }
    return [...seen.values()].sort((left, right) => (left.firstYear || 9999) - (right.firstYear || 9999));
  }

  // ---- Narrative engine (pure) ----

  // Builds the biography for one person. `settings` and `style` default to the
  // saved preference, but may be passed in so tests and the live settings panel
  // share one code path.
  function biographyBuild(person, options = {}) {
    if (!person) return null;
    const settings = biographyNormalizeSettings(options.settings || biographyLoadSettings());
    const style = biographyStyles.some((entry) => entry.id === (options.style || settings.style)) ? (options.style || settings.style) : 'standard';
    const events = biographyEventsFor(person);
    const relations = biographyRelations(person);
    const birthEvent = biographyEventsOfKey(events, 'birth')[0] || null;
    const deathEvent = biographyEventsOfKey(events, 'death')[0] || null;
    const birthDate = birthEvent?.date || '';
    const deathDate = deathEvent?.date || '';
    const lifespan = biographyLifespan(birthDate, deathDate);
    const primaryLocation = biographyPrimaryLocation(events);
    const photo = typeof primaryImageFor === 'function' ? primaryImageFor(person) : null;
    const journal = settings.includeResearchNotes ? biographySignificantJournal(person.id) : [];
    const hypotheses = settings.includeHypotheses ? biographyActiveHypotheses(person.id) : [];
    const historicalTimeline = !options.approvedHistoricalOnly && style === 'detailed' && typeof historicalRelevantTimeline === 'function'
      ? historicalRelevantTimeline(person) : null;
    const relevantIds = historicalTimeline ? new Set(historicalTimeline.map((item) => item.event.id)) : null;
    const historicalContext = (typeof historicalApprovedContext === 'function' ? historicalApprovedContext(person.id) : [])
      .filter(({ event }) => !relevantIds || relevantIds.has(event.id));
    const familyContext = typeof familyEventsFor === 'function' ? familyEventsFor(person.id) : [];
    const relationshipEvents = style === 'detailed' && typeof timelineRelationshipEvents === 'function'
      ? timelineRelationshipEvents(person) : [];
    const sourceIds = [...new Set([...biographySourceIds(person, events), ...familyContext.flatMap(({ event }) => event.sources)])];

    const ctx = {
      person, events, relations, settings, style, birthEvent, deathEvent, birthDate, deathDate, lifespan,
      primaryLocation, journal, hypotheses, historicalContext, historicalTimeline, familyContext, birthYear: biographyYear(birthDate), deathYear: biographyYear(deathDate)
    };

    const sections = [];
    const timelineLifeEvents = options.timelineModel?.byKind?.get('life')?.map((row) => row.event) || person.events;
    const assignedPeriods = new Map(historicalContext.map(({ event, link }) => [link,
      (link.periods || []).length ? link.periods : options.approvedHistoricalOnly && typeof timelineHistoricalPeriod === 'function'
        && biographyPossibleLifetimeOverlap(event, events) ? [timelineHistoricalPeriod(person, event, timelineLifeEvents)] : []]));
    const periodSections = {
      overview: ['birth'], childhood: ['childhood'], education: ['education'], occupation: ['occupation'],
      military: ['military'], travel: ['migration'], marriage: ['marriage'], later: ['residence', 'retirement'], death: ['death']
    };
    const push = (section, id = '', title = '') => {
      const categorySections = { Business: 'occupation', Agriculture: 'occupation', Financial: 'occupation',
        Property: 'later', Migration: 'travel', Settlement: 'travel', Military: 'military', Education: 'education',
        Community: 'community', Religion: 'community', Organisation: 'community', 'Family Milestone': 'marriage', 'Family Gathering': 'marriage', Custom: 'overview' };
      const shared = familyContext.filter(({ event }) => (style === 'brief' ? 'overview' : categorySections[event.category] || 'overview') === (id || section?.id));
      if (shared.length) {
        section = section || { id, title, paragraphs: [] };
        section.entries = [...(section.entries || []), ...shared.map(({ event, link }) => familyEventBiographyEntry(event, link))];
      }
      const related = historicalContext.filter(({ link }) => assignedPeriods.get(link).some((period) => (periodSections[id] || []).includes(period)));
      if (related.length) {
        section = section || { id, title, paragraphs: [] };
        section.paragraphs.push(options.approvedHistoricalOnly
          ? 'The following approved historical context is shown with this life period. Chronological overlap does not establish personal experience or influence.'
          : 'The researcher associated the following historical context with this life period; it does not establish personal experience.');
        section.entries = [...(section.entries || []), ...related.map(biographyHistoricalEntry)];
      }
      if (!section) return;
      const hasContent = (section.paragraphs && section.paragraphs.some(Boolean))
        || (section.lists && section.lists.some((list) => list.items && list.items.length))
        || (section.entries && section.entries.length);
      if (hasContent) sections.push(section);
    };

    push(biographySectionOverview(ctx), 'overview', 'Overview');
    if (style !== 'brief') {
      push(biographySectionFamily(ctx));
      push(biographySectionChildhood(ctx), 'childhood', 'Childhood and Early Life');
      push(biographySectionEducation(ctx), 'education', 'Education');
      push(biographySectionOccupation(ctx), 'occupation', 'Occupation');
      push(biographySectionMilitary(ctx), 'military', 'Military Service');
      push(biographySectionMigration(ctx), 'travel', 'Travel and Migration');
      push(biographySectionMarriage(ctx), 'marriage', 'Marriage and Family');
      push(biographySectionAchievements(ctx));
      push(biographySectionCommunity(ctx), 'community', 'Community and Family Organisations');
      push(biographySectionLaterLife(ctx), 'later', 'Later Life');
    }
    push(biographySectionDeath(ctx), 'death', 'Death and Legacy');
    if (relationshipEvents.length) push({
      id: 'relationship-events', title: 'Relationship Events During Lifetime',
      paragraphs: ['These recorded events may overlap the lifespan; uncertain dates are shown as recorded.'],
      entries: relationshipEvents.map((item) => ({ title: item.title, date: item.event.date,
        text: item.event.place || '', relationshipEvent: true }))
    });
    if (historicalContext.length) {
      push({
        id: 'historical-context',
        title: 'Historical Context',
        paragraphs: ['The following approved context is research interpretation, not a personal fact.'],
        entries: historicalContext.map(biographyHistoricalEntry)
      });
    }
    if (historicalTimeline) {
      const suggestions = historicalTimeline.filter((item) => item.status === 'suggested');
      if (suggestions.length) push({
        id: 'historical-suggestions', title: 'Suggested Historical Context',
        paragraphs: ['These unapproved suggestions match recorded place labels or worldwide events. They do not establish personal experience or impact.'],
        entries: suggestions.map((item) => ({
          title: `${item.event.title} — ${item.boundary}`, date: item.date,
          text: `${item.reason}. Sources: ${item.sourceIds.join(', ')}.`
        }))
      });
    }
    const lifetimeContext = historicalContext.filter(({ event }) => biographyPossibleLifetimeOverlap(event, events));
    if (lifetimeContext.length) push({
      id: 'historical-lifetime', title: 'Historical Events During Lifetime',
      paragraphs: ['These approved events may overlap the recorded lifespan. Dates may be uncertain; overlap does not establish personal experience or impact.'],
      entries: lifetimeContext.slice().sort((a, b) => (a.event.category || 'Other').localeCompare(b.event.category || 'Other')
        || a.event.startDate.localeCompare(b.event.startDate))
        .map((item) => ({ ...biographyHistoricalEntry(item), title: `${item.event.category || 'Other'} — ${item.event.title}` }))
    });
    if (settings.includeResearchNotes) {
      push(biographySectionResearchNotes(ctx));
      push(biographySectionHypotheses(ctx));
    }

    const timeline = settings.includeTimeline ? options.timelineModel
      ? options.timelineModel.rows.filter((row) => row.kind !== 'historical' || !options.approvedHistoricalOnly || row.status === 'approved')
        .map((row) => ({ year: row.year ?? 'Undated',
        label: `${row.date ? `${row.date}: ` : ''}${row.title}${row.sharedFamilyEvent ? ` - Family Event (${row.link.relationshipType}; ${row.link.participationStatus})` : row.kind === 'family' ? ` - ${state.people.get(row.ownerId)?.name || 'Unavailable person'}` : ''}`,
        place: row.sharedFamilyEvent ? row.event.location : row.kind === 'historical' ? '' : row.event.place || '', historical: row.kind === 'historical', familyEvent: row.sharedFamilyEvent === true }))
      : biographyTimeline(ctx) : [];

    return {
      personId: person.id,
      name: person.name,
      style,
      settings,
      header: {
        photoPath: photo?.path || '',
        photoFile: photo?.file || null,
        name: person.name,
        birth: biographyDatePhrase(birthDate),
        birthPlace: birthEvent?.place || '',
        death: biographyDatePhrase(deathDate),
        deathPlace: deathEvent?.place || '',
        lifespan,
        primaryLocation
      },
      sections,
      timeline,
      sources: { count: sourceIds.length, ids: sourceIds },
      hypotheses,
      journal,
      generatedAt: Date.now()
    };
  }

  function biographyHistoricalEntry({ event, link }) {
    const citations = (event.citations || []).map((citation) => {
      const conflicts = (citation.conflicts || []).map((conflict) => `${conflict.field}: ${conflict.value}${conflict.notes ? ` (${conflict.notes})` : ''}`).join('; ');
      return `${citation.sourceId} [checked: ${(citation.fields || []).join(', ') || 'not specified'}]${citation.notes ? `: ${citation.notes}` : ''}${conflicts ? `. Conflicting evidence: ${conflicts}` : ''}`;
    });
    const date = event.endDate && event.endDate !== event.startDate
      ? event.startDate ? `${event.startDate} – ${event.endDate}` : `End: ${event.endDate}`
      : event.startDate || '';
    return {
      title: event.title, date,
      text: [link.commentary, (event.tags || []).length ? `Historical themes: ${event.tags.join(', ')}.` : '',
        citations.length ? `Sources: ${citations.join('; ')}` : 'No historical citations recorded.'].filter(Boolean).join(' ')
    };
  }

  function biographyPossibleLifetimeOverlap(event, personalEvents) {
    if (typeof analyticsDateRange !== 'function' || !event.startDate) return false;
    if (Number(event.startDate.slice(0, 4)) < 1000 || (event.endDate && Number(event.endDate.slice(0, 4)) < 1000)) return false;
    const citations = event.citations || [];
    if (!citations.some((citation) => (citation.fields || []).includes('startDate'))
        || (event.endDate && !citations.some((citation) => (citation.fields || []).includes('endDate')))
        || citations.some((citation) => (citation.conflicts || []).some((conflict) => ['startDate', 'endDate'].includes(conflict.field)))) return false;
    const bounds = (date) => {
      const [year, month, day] = date.split('-').map(Number);
      return { from: Date.UTC(year, (month || 1) - 1, day || 1),
        to: day ? Date.UTC(year, month - 1, day) : month ? Date.UTC(year, month, 0) : Date.UTC(year, 11, 31) };
    };
    const birthDates = biographyEventsOfKey(personalEvents, 'birth').map((item) => analyticsDateRange(item.date));
    const deathDates = biographyEventsOfKey(personalEvents, 'death').map((item) => analyticsDateRange(item.date));
    if (!birthDates.length || !deathDates.length || [...birthDates, ...deathDates].some((range) =>
      !range || !Number.isFinite(range.from) || !Number.isFinite(range.to))) return false;
    const earliestBirth = Math.min(...birthDates.map((range) => range.from));
    const latestDeath = Math.max(...deathDates.map((range) => range.to));
    const start = bounds(event.startDate);
    const end = bounds(event.endDate || event.startDate);
    return earliestBirth <= latestDeath && start.from <= latestDeath && end.to >= earliestBirth;
  }

  // Every distinct source cited by the person or any of their events.
  function biographySourceIds(person, events) {
    const ids = new Set(person?.sourceIds || []);
    for (const event of events) for (const id of event.sources || []) ids.add(id);
    for (const partner of (person?.spouseFamilyIds || [])) {
      const family = state.families.get(partner);
      if (family?.sourceIds) for (const id of family.sourceIds) ids.add(id);
    }
    return [...ids].filter(Boolean);
  }

  // Pronouns from the recorded sex; neutral "they/their" when unknown or other.
  function biographyPronouns(person) {
    const sex = person?.sex;
    if (sex === 'M') return { subject: 'he', object: 'him', possessive: 'his', be: 'was', has: 'had' };
    if (sex === 'F') return { subject: 'she', object: 'her', possessive: 'her', be: 'was', has: 'had' };
    return { subject: 'they', object: 'them', possessive: 'their', be: 'was', has: 'had' };
  }

  // The name prose uses after the full name is introduced.
  function biographyShortName(person) {
    const given = String(person?.givenName || '').trim().split(/\s+/)[0];
    return given || String(person?.name || '').trim() || 'This person';
  }

  // A place clause: " in Melbourne, Victoria, Australia", or "" when unrecorded.
  function biographyPlaceClause(place, preposition = 'in') {
    const value = String(place || '').trim();
    return value ? ` ${preposition} ${value}` : '';
  }

  // "They" / "He" / "She" as the first word of a sentence.
  function biographySubject(person) {
    const subject = biographyPronouns(person).subject;
    return subject === 'they' ? 'They' : `${subject[0].toUpperCase()}${subject.slice(1)}`;
  }

  // The subject in lower case, for use after a name.
  function biographyVerb(person) {
    return biographyPronouns(person).subject === 'they' ? 'were' : 'was';
  }

  // ---- Section: Overview ----

  function biographySectionOverview(ctx) {
    const { person, birthEvent, deathEvent, birthDate, deathDate, relations, style } = ctx;
    const p = biographyPronouns(person);
    const name = person.name;
    const short = biographyShortName(person);
    const paragraphs = [];

    // Opening: birth, place and date, only from recorded facts.
    const birthParts = [];
    const birthPhrase = biographyDatePhrase(birthDate);
    const birthPlace = birthEvent?.place || '';
    if (birthPlace && birthPhrase) birthParts.push(`was born${biographyPlaceClause(birthPlace)} in ${birthPhrase}`);
    else if (birthPlace) birthParts.push(`was born${biographyPlaceClause(birthPlace)}`);
    else if (birthPhrase) birthParts.push(`was born in ${birthPhrase}`);
    if (birthParts.length) paragraphs.push(biographySentence(`${name} ${birthParts[0]}`));

    // Parents named only when recorded, in birth order rather than array order
    // so the father is not arbitrarily second.
    if (relations.parents.length === 1) {
      paragraphs.push(biographySentence(`${biographySubject(person)} ${biographyVerb(person)} the child of ${relations.parents[0].name}`));
    } else if (relations.parents.length === 2) {
      paragraphs.push(biographySentence(`${biographySubject(person)} ${biographyVerb(person)} the child of ${relations.parents[0].name} and ${relations.parents[1].name}`));
    } else if (relations.parents.length > 2) {
      paragraphs.push(biographySentence(`${biographySubject(person)} ${biographyVerb(person)} the child of ${biographyJoin(relations.parents.map((parent) => parent.name))}`));
    }

    // Death summary.
    const deathPhrase = biographyDatePhrase(deathDate);
    const deathPlace = deathEvent?.place || '';
    if (deathPhrase && deathPlace) paragraphs.push(biographySentence(`${short} died${biographyPlaceClause(deathPlace)} in ${deathPhrase}`));
    else if (deathPhrase) paragraphs.push(biographySentence(`${short} died in ${deathPhrase}`));
    else if (deathPlace) paragraphs.push(biographySentence(`${short} died${biographyPlaceClause(deathPlace)}`));

    // A single-line life summary for brief style and as a fallback opening.
    if (!paragraphs.length) {
      paragraphs.push(biographySentence(`${name} appears in the records, though few life events have been recorded`));
    }

    if (style === 'brief') {
      const occupation = biographyEventsOfKey(ctx.events, 'occupation')[0]?.value;
      if (occupation) paragraphs.push(biographySentence(`${p.subject === 'they' ? 'They' : `${p.subject[0].toUpperCase()}${p.subject.slice(1)}`} worked as ${biographyArticle(occupation)} ${occupation.toLocaleLowerCase()}`));
      const marriage = biographyEventsOfKey(ctx.events, 'marriage')[0];
      if (marriage) {
        const spouse = marriage.spouseId && state.people.get(marriage.spouseId);
        const year = biographyYear(marriage.date);
        if (spouse) paragraphs.push(biographySentence(`${short} married ${spouse.name}${year ? ` in ${year}` : ''}`));
      }
      if (relations.children.length) paragraphs.push(biographySentence(`The couple had ${biographyCount(relations.children.length)} ${relations.children.length === 1 ? 'child' : 'children'}`));
    }

    return { id: 'overview', title: 'Overview', paragraphs };
  }

  // ---- Section: Family ----

  // The relationship summaries, as short factual lists (Checkpoint 3).
  function biographySectionFamily(ctx) {
    const { relations } = ctx;
    const lists = [];
    const personLine = (info) => [info.name, info.lifespan && `(${info.lifespan})`].filter(Boolean).join(' ');
    const group = (label, people) => {
      if (!people.length) return null;
      return { label, summary: `${people.length} known`, items: people.map(personLine) };
    };
    const parents = group('Parents', relations.parents);
    if (parents) lists.push(parents);
    const partners = group('Spouses', relations.partners);
    if (partners) lists.push(partners);
    if (relations.children.length) {
      const count = relations.children.length;
      lists.push({ label: 'Children', summary: `${count} known ${count === 1 ? 'child' : 'children'}`, items: relations.children.map(personLine) });
    }
    const siblings = group('Siblings', relations.siblings);
    if (siblings) lists.push(siblings);
    return { id: 'family', title: 'Family', paragraphs: [], lists };
  }

  // ---- Section: Childhood and Early Life ----

  function biographySectionChildhood(ctx) {
    const { person, birthEvent, relations, events, birthYear, style } = ctx;
    const p = biographyPronouns(person);
    const short = biographyShortName(person);
    const paragraphs = [];

    // Baptism or christening, with its date and place when recorded.
    for (const [key, word] of [['baptism', 'baptised'], ['christening', 'christened']]) {
      const event = biographyEventsOfKey(events, key)[0];
      if (!event) continue;
      const date = biographyDatePhrase(event.date);
      const place = event.place ? ` at ${event.place}` : '';
      if (date) paragraphs.push(biographySentence(`${p.subject === 'they' ? 'They were' : `${p.subject[0].toUpperCase()}${p.subject.slice(1)} was`} ${word}${place} in ${date}`));
      else if (place) paragraphs.push(biographySentence(`${short} was ${word}${place}`));
    }

    // Siblings present in childhood: a count, factual only.
    if (relations.siblings.length && style !== 'brief') {
      paragraphs.push(biographySentence(`${p.subject === 'they' ? 'They grew' : `${p.subject[0].toUpperCase()}${p.subject.slice(1)} grew`} up with ${biographyCount(relations.siblings.length)} ${relations.siblings.length === 1 ? 'sibling' : 'siblings'}`));
    }

    // Early residence: any residence event within the first recorded years.
    const residences = biographyEventsOfKey(events, 'residence')
      .filter((event) => biographyYear(event.date) && (!birthYear || biographyYear(event.date) - birthYear <= 25));
    if (residences.length) {
      const first = residences[0];
      paragraphs.push(biographySentence(`The earliest recorded residence was${biographyPlaceClause(first.place)}${biographyYear(first.date) ? ` in ${biographyYear(first.date)}` : ''}`));
    }

    if (!paragraphs.length) return null;
    return { id: 'childhood', title: 'Childhood and Early Life', paragraphs };
  }

  // ---- Section: Education ----

  function biographySectionEducation(ctx) {
    const { events, person } = ctx;
    const p = biographyPronouns(person);
    const paragraphs = [];
    for (const event of biographyEventsOfKey(events, 'education')) {
      const what = String(event.value || event.detail || '').trim();
      const date = biographyDatePhrase(event.date);
      const place = event.place ? ` at ${event.place}` : '';
      if (what) paragraphs.push(biographySentence(`${p.subject === 'they' ? 'They received' : `${p.subject[0].toUpperCase()}${p.subject.slice(1)} received`} ${biographyArticle(what)} ${what.toLocaleLowerCase()}${place}${date ? ` in ${date}` : ''}`));
      else if (event.place) paragraphs.push(biographySentence(`Education is recorded${place}${date ? ` in ${date}` : ''}`));
    }
    for (const event of biographyEventsOfKey(events, 'graduation')) {
      const what = String(event.value || event.detail || '').trim();
      const date = biographyDatePhrase(event.date);
      const place = event.place ? ` from ${event.place}` : '';
      paragraphs.push(biographySentence(what
        ? `Graduated ${what}${place}${date ? ` in ${date}` : ''}`
        : `${p.subject === 'they' ? 'They graduated' : `${p.subject[0].toUpperCase()}${p.subject.slice(1)} graduated`}${place}${date ? ` in ${date}` : ''}`));
    }
    if (!paragraphs.length) return null;
    return { id: 'education', title: 'Education', paragraphs };
  }

  // ---- Section: Occupation ----

  function biographySectionOccupation(ctx) {
    const { events, person } = ctx;
    const p = biographyPronouns(person);
    const paragraphs = [];
    const occupations = biographyEventsOfKey(events, 'occupation').filter((event) => String(event.value || '').trim());
    if (occupations.length === 1) {
      const event = occupations[0];
      const date = biographyDatePhrase(event.date);
      const place = event.place ? ` at ${event.place}` : '';
      paragraphs.push(biographySentence(`${p.subject === 'they' ? 'They worked' : `${p.subject[0].toUpperCase()}${p.subject.slice(1)} worked`} as ${biographyArticle(event.value)} ${event.value.toLocaleLowerCase()}${place}${date ? ` in ${date}` : ''}`));
    } else if (occupations.length > 1) {
      // Several recorded occupations: a chronological sentence, no invented continuity.
      const ordered = [...occupations].sort((left, right) => (biographyYear(left.date) || 9999) - (biographyYear(right.date) || 9999));
      const first = ordered[0];
      const parts = [`${p.subject === 'they' ? 'They worked' : `${p.subject[0].toUpperCase()}${p.subject.slice(1)} worked`} at various times as ${biographyArticle(first.value)} ${first.value.toLocaleLowerCase()}`];
      for (const event of ordered.slice(1)) {
        const year = biographyYear(event.date);
        parts.push(year ? `later as ${biographyArticle(event.value)} ${event.value.toLocaleLowerCase()} in ${year}` : `and also as ${biographyArticle(event.value)} ${event.value.toLocaleLowerCase()}`);
      }
      paragraphs.push(biographySentence(parts.join(', ').replace(/, and also as/, ' and also as')));
    }
    // Employment events (typed EVEN) use their own value.
    for (const event of events.filter((item) => item.type === 'EVEN' && /employ/i.test(item.detail || ''))) {
      const what = String(event.value || '').trim();
      if (!what) continue;
      const year = biographyYear(event.date);
      paragraphs.push(biographySentence(`${p.subject === 'they' ? 'They were employed' : `${p.subject[0].toUpperCase()}${p.subject.slice(1)} was employed`} as ${biographyArticle(what)} ${what.toLocaleLowerCase()}${year ? ` in ${year}` : ''}`));
    }
    const retirement = biographyEventsOfKey(events, 'retirement')[0];
    if (retirement) {
      const year = biographyYear(retirement.date);
      paragraphs.push(biographySentence(`${p.subject === 'they' ? 'They retired' : `${p.subject[0].toUpperCase()}${p.subject.slice(1)} retired`}${year ? ` in ${year}` : ''}`));
    }
    if (!paragraphs.length) return null;
    return { id: 'occupation', title: 'Occupation', paragraphs };
  }

  // ---- Section: Military Service ----

  function biographySectionMilitary(ctx) {
    const { events, person } = ctx;
    const p = biographyPronouns(person);
    const paragraphs = [];
    const military = events.filter((event) => biographyFactKey(event) === 'military');
    for (const event of military) {
      const what = String(event.value || event.title || event.detail || '').trim();
      const date = biographyDatePhrase(event.date);
      const place = event.place ? ` at ${event.place}` : '';
      paragraphs.push(biographySentence(what
        ? `Served ${what}${place}${date ? ` in ${date}` : ''}`
        : `${p.subject === 'they' ? 'They served' : `${p.subject[0].toUpperCase()}${p.subject.slice(1)} served`} in the military${place}${date ? ` in ${date}` : ''}`));
    }
    if (!paragraphs.length) return null;
    return { id: 'military', title: 'Military Service', paragraphs };
  }

  // ---- Section: Travel and Migration ----

  function biographySectionMigration(ctx) {
    const { events, person, birthYear, style } = ctx;
    const paragraphs = [];
    const moves = [];
    for (const [key, verb] of [['emigration', 'Emigrated'], ['immigration', 'Immigrated'], ['travel', 'Travelled']]) {
      for (const event of biographyEventsOfKey(events, key)) {
        const year = biographyYear(event.date);
        const from = event.departure ? ` from ${event.departure}` : '';
        const to = event.place ? ` to ${event.place}` : '';
        const detail = event.value && event.value !== event.place ? ` ${event.value}` : '';
        moves.push({ year, text: `${verb}${from}${to}${year ? ` in ${year}` : ''}${detail}`.trim() });
      }
    }
    if (moves.length) {
      moves.sort((left, right) => (left.year || 9999) - (right.year || 9999));
      paragraphs.push(...moves.map((move) => biographySentence(move.text)));
    }
    // A person recorded in several places but with no migration event: note the
    // places only, without inventing a journey between them.
    if (!moves.length && style !== 'brief') {
      const places = biographyPlaces(events).filter((entry) => !['birth', 'death'].includes([...entry.keys][0]));
      if (places.length > 1 && birthYear) {
        const names = places.map((entry) => (entry.firstYear ? `${entry.place} (${entry.firstYear})` : entry.place));
        paragraphs.push(biographySentence(`Records place ${biographyShortName(person)}${' '}in ${biographyJoin(names)}`));
      }
    }
    if (!paragraphs.length) return null;
    return { id: 'travel', title: 'Travel and Migration', paragraphs };
  }

  // ---- Section: Marriage and Family ----

  function biographySectionMarriage(ctx) {
    const { events, person, relations } = ctx;
    const p = biographyPronouns(person);
    const short = biographyShortName(person);
    const paragraphs = [];
    const subject = p.subject === 'they' ? 'They' : `${p.subject[0].toUpperCase()}${p.subject.slice(1)}`;
    const marriages = biographyEventsOfKey(events, 'marriage');
    for (const marriage of marriages) {
      const spouse = marriage.spouseId ? state.people.get(marriage.spouseId) : null;
      const year = biographyYear(marriage.date);
      const place = marriage.place ? ` at ${marriage.place}` : '';
      if (spouse) paragraphs.push(biographySentence(`${subject} married ${spouse.name}${place}${year ? ` in ${year}` : ''}`));
      else if (year || place) paragraphs.push(biographySentence(`${subject} married${place}${year ? ` in ${year}` : ''}`));
    }
    // Divorce, factual.
    for (const divorce of biographyEventsOfKey(events, 'divorce')) {
      const year = biographyYear(divorce.date);
      paragraphs.push(biographySentence(`${subject}${divorce.spouseId && state.people.get(divorce.spouseId) ? ` and ${state.people.get(divorce.spouseId).name}` : ''} divorced${year ? ` in ${year}` : ''}`));
    }
    // Children: a count and, in longer styles, their names.
    if (relations.children.length) {
      const count = relations.children.length;
      const lead = marriages.length ? 'The couple had' : `${short} had`;
      paragraphs.push(biographySentence(`${lead} ${biographyCount(count)} ${count === 1 ? 'child' : 'children'}`));
      if (ctx.style === 'detailed' || ctx.style === 'book') {
        paragraphs.push(biographySentence(`The children were ${biographyJoin(relations.children.map((child) => child.name))}`));
      }
    }
    if (!paragraphs.length) return null;
    return { id: 'marriage', title: 'Marriage and Family', paragraphs };
  }

  // ---- Section: Achievements and Awards ----

  function biographySectionAchievements(ctx) {
    const { events, person } = ctx;
    const p = biographyPronouns(person);
    const paragraphs = [];
    for (const event of events.filter((item) => biographyFactKey(item) === 'award')) {
      const what = String(event.value || event.title || event.detail || '').trim();
      const year = biographyYear(event.date);
      if (what) paragraphs.push(biographySentence(`${p.subject === 'they' ? 'They received' : `${p.subject[0].toUpperCase()}${p.subject.slice(1)} received`} ${biographyArticle(what)} ${what.toLocaleLowerCase()}${year ? ` in ${year}` : ''}`));
    }
    if (!paragraphs.length) return null;
    return { id: 'achievements', title: 'Achievements and Awards', paragraphs };
  }

  // ---- Section: Community Involvement ----

  function biographySectionCommunity(ctx) {
    const { events, person } = ctx;
    const p = biographyPronouns(person);
    const paragraphs = [];
    for (const event of events.filter((item) => item.type === 'EVEN' && /membership|community/i.test(item.detail || ''))) {
      const what = String(event.value || event.detail || '').trim();
      const year = biographyYear(event.date);
      if (what) paragraphs.push(biographySentence(`${p.subject === 'they' ? 'They were a member of' : `${p.subject[0].toUpperCase()}${p.subject.slice(1)} was a member of`} ${what}${year ? ` in ${year}` : ''}`));
    }
    for (const event of biographyEventsOfKey(events, 'religious')) {
      const what = String(event.value || event.detail || '').trim();
      const year = biographyYear(event.date);
      if (what) paragraphs.push(biographySentence(`${p.subject === 'they' ? 'They were' : `${p.subject[0].toUpperCase()}${p.subject.slice(1)} was`} recorded as ${what}${year ? ` in ${year}` : ''}`));
    }
    if (!paragraphs.length) return null;
    return { id: 'community', title: 'Community Involvement', paragraphs };
  }

  // ---- Section: Later Life ----

  function biographySectionLaterLife(ctx) {
    const { events, person, birthYear, deathYear, primaryLocation } = ctx;
    const p = biographyPronouns(person);
    const paragraphs = [];
    const subject = p.subject === 'they' ? 'They' : `${p.subject[0].toUpperCase()}${p.subject.slice(1)}`;
    // Residences in later life: those in the last third of the recorded span.
    const spanStart = birthYear;
    const spanEnd = deathYear || new Date().getFullYear();
    const lateFrom = spanStart && spanEnd ? spanStart + Math.round((spanEnd - spanStart) * 0.6) : null;
    const residences = biographyEventsOfKey(events, 'residence')
      .filter((event) => biographyYear(event.date) && (!lateFrom || biographyYear(event.date) >= lateFrom));
    for (const event of residences) {
      paragraphs.push(biographySentence(`${subject} lived${biographyPlaceClause(event.place)} in ${biographyYear(event.date)}`));
    }
    if (!paragraphs.length && primaryLocation && ctx.style !== 'brief') {
      paragraphs.push(biographySentence(`${subject} ${biographyPronouns(person).subject === 'they' ? 'are' : 'is'} last recorded${biographyPlaceClause(primaryLocation)}`));
    }
    const retirement = biographyEventsOfKey(events, 'retirement')[0];
    if (retirement && biographyYear(retirement.date)) {
      paragraphs.push(biographySentence(`${subject} retired in ${biographyYear(retirement.date)}`));
    }
    if (!paragraphs.length) return null;
    return { id: 'later', title: 'Later Life', paragraphs };
  }

  // ---- Section: Death and Legacy ----

  function biographySectionDeath(ctx) {
    const { events, person, deathDate, deathEvent } = ctx;
    const short = biographyShortName(person);
    const paragraphs = [];
    const deathPhrase = biographyDatePhrase(deathDate);
    const deathPlace = deathEvent?.place || '';
    if (deathPhrase) paragraphs.push(biographySentence(`${short} died${biographyPlaceClause(deathPlace)} in ${deathPhrase}`));
    else if (deathPlace) paragraphs.push(biographySentence(`${short} died${biographyPlaceClause(deathPlace)}`));
    const burial = biographyEventsOfKey(events, 'burial')[0];
    if (burial) {
      const year = biographyYear(burial.date);
      paragraphs.push(biographySentence(`${short} was buried${biographyPlaceClause(burial.place)}${year ? ` in ${year}` : ''}`));
    }
    const cremation = biographyEventsOfKey(events, 'cremation')[0];
    if (cremation) {
      const year = biographyYear(cremation.date);
      paragraphs.push(biographySentence(`${short} was cremated${biographyPlaceClause(cremation.place)}${year ? ` in ${year}` : ''}`));
    }
    const probate = biographyEventsOfKey(events, 'probate')[0];
    if (probate) {
      const year = biographyYear(probate.date);
      paragraphs.push(biographySentence(`Probate was recorded${biographyPlaceClause(probate.place)}${year ? ` in ${year}` : ''}`));
    }
    if (!paragraphs.length) return null;
    return { id: 'death', title: 'Death and Legacy', paragraphs };
  }

  // ---- Section: Research Notes (significant journal entries only) ----

  function biographySectionResearchNotes(ctx) {
    const { journal, style } = ctx;
    if (!journal.length) return null;
    const limit = style === 'brief' ? 2 : style === 'detailed' || style === 'book' ? journal.length : 5;
    const entries = journal.slice(0, limit).map((entry) => ({
      date: entry.date || '',
      title: entry.title || '',
      text: entry.notes || '',
      type: (journalEntryTypes.find((item) => item.id === entry.type) || {}).label || entry.type
    }));
    return { id: 'research', title: 'Research Notes', paragraphs: ['The following research notes were marked as significant.'], entries };
  }

  // ---- Section: Current Research Questions / Hypotheses ----

  function biographySectionHypotheses(ctx) {
    const { hypotheses } = ctx;
    if (!hypotheses.length) return null;
    const entries = hypotheses.map((hypothesis) => ({
      title: hypothesis.title,
      text: hypothesis.description || '',
      status: (hypothesisStatuses.find((item) => item.id === hypothesis.status) || {}).label || hypothesis.status,
      confidence: hypothesis.confidence
    }));
    return { id: 'hypotheses', title: 'Current Research Questions', paragraphs: ['The following remain unproven theories and are not established facts.'], entries };
  }

  // ---- Timeline (Checkpoint 4) ----

  // Key dated events only, oldest first. Duplicates of the same fact/year/place
  // collapse, and at most one residence per year is shown, so the list never
  // becomes an event dump.
  function biographyTimeline(ctx) {
    const { events, historicalContext = [], historicalTimeline = null } = ctx;
    const verbFor = (event) => {
      const key = biographyFactKey(event);
      return biographyTimelineLabels[key] || null;
    };
    const chosen = [];
    const seen = new Set();
    const sorted = events
      .filter((event) => biographyYear(event.date) && verbFor(event))
      .sort((left, right) => biographyYear(left.date) - biographyYear(right.date));
    for (const event of sorted) {
      const year = biographyYear(event.date);
      const label = biographyTimelineLabel(event);
      const place = event.place || '';
      const key = `${year}|${label}|${place}`;
      if (seen.has(key)) continue;
      if (biographyFactKey(event) === 'residence' && chosen.some((row) => row.year === year && row.label === label)) continue;
      seen.add(key);
      chosen.push({ year, label, place, notable: event.notable });
    }
    if (historicalTimeline) {
      for (const item of historicalTimeline) chosen.push({
        year: Number(item.date.slice(0, 4)), label: `Historical context: ${item.event.title} — ${item.boundary}`,
        place: '', historical: true
      });
    } else for (const { event } of historicalContext) {
      if (event.startDate) chosen.push({ year: Number(event.startDate.slice(0, 4)), label: `Historical context: ${event.title}`, place: '', historical: true });
    }
    for (const { event, link } of ctx.familyContext || []) chosen.push({
      year: event.startDate ? Number(event.startDate.slice(0, 4)) : null,
      label: `Family Event: ${event.title} (${link.relationshipType}; ${link.participationStatus})`, place: event.location, familyEvent: true
    });
    // Notables first within the same year, then the usual order.
    return chosen.sort((left, right) => (left.year ?? Infinity) - (right.year ?? Infinity));
  }

  const biographyTimelineLabels = {
    birth: 'Birth', death: 'Death', marriage: 'Marriage', divorce: 'Divorce', occupation: 'Occupation',
    residence: 'Residence', education: 'Education', graduation: 'Graduation', military: 'Military Service',
    immigration: 'Immigration', emigration: 'Emigration', naturalisation: 'Naturalisation', burial: 'Burial',
    cremation: 'Cremation', census: 'Census', baptism: 'Baptism', christening: 'Christening',
    confirmation: 'Confirmation', will: 'Will', probate: 'Probate', award: 'Award', travel: 'Travel',
    retirement: 'Retirement'
  };

  function biographyTimelineLabel(event) {
    const key = biographyFactKey(event);
    if (key === 'occupation' && String(event.value || '').trim()) return `Occupation · ${event.value.trim()}`;
    return biographyTimelineLabels[key] || '';
  }

  // ---- Rendering (DOM) ----

  let biographyOpenPersonId = '';

  function biographyDialog() {
    return document.querySelector('#biographyDialog');
  }

  // Opens the Biography Builder for one person. The preview is built once per
  // open; changing style or settings rebuilds it in place without a GEDCOM write.
  let biographyFromTimeline = false;

  function openBiographyBuilder(personId, options = {}) {
    const person = state.people.get(personId);
    if (!person) return;
    const dialog = biographyDialog();
    if (!dialog) return;
    biographyOpenPersonId = personId;
    biographyFromTimeline = Boolean(options.fromTimeline);
    state.biographyPersonId = personId;
    state.biographySettings = biographyLoadSettings();
    if (biographyFromTimeline) state.biographySettings.style = 'detailed';
    const printButton = dialog.querySelector('#biographyPrint');
    if (printButton) printButton.dataset.biographyPrint = personId;
    const settingsButton = dialog.querySelector('#biographySettingsToggle');
    if (settingsButton) {
      const panel = dialog.querySelector('#biographySettingsPanel');
      if (panel) panel.hidden = true;
      settingsButton.setAttribute('aria-expanded', 'false');
    }
    biographySyncStyleSelect(dialog, state.biographySettings.style);
    biographySyncSettingsInputs(dialog, state.biographySettings);
    biographyRenderPreview();
    showModalFocused(dialog);
    if (typeof activityResearch === 'function') activityResearch('biography-opened', personId, person.name);
  }

  function closeBiographyBuilder() {
    biographyDialog()?.close();
  }

  function biographySyncStyleSelect(dialog, style) {
    const select = dialog.querySelector('#biographyStyle');
    if (!select) return;
    if (!select.options.length) for (const item of biographyStyles) select.append(new Option(item.label, item.id));
    select.value = style;
  }

  function biographySyncSettingsInputs(dialog, settings) {
    for (const key of ['includeResearchNotes', 'includeSources', 'includeTimeline', 'includeHypotheses', 'printPhotos']) {
      const input = dialog.querySelector(`#biographySetting-${key}`);
      if (input) input.checked = Boolean(settings[key]);
    }
  }

  // The current settings, read from the settings panel.
  function biographyReadSettings(dialog) {
    const settings = biographyNormalizeSettings(state.biographySettings);
    for (const key of ['includeResearchNotes', 'includeSources', 'includeTimeline', 'includeHypotheses', 'printPhotos']) {
      const input = dialog.querySelector(`#biographySetting-${key}`);
      if (input) settings[key] = input.checked;
    }
    const style = dialog.querySelector('#biographyStyle')?.value;
    if (biographyStyles.some((item) => item.id === style)) settings.style = style;
    return settings;
  }

  function biographyRenderPreview() {
    const dialog = biographyDialog();
    const body = dialog?.querySelector('#biographyBody');
    if (!body) return;
    const person = state.people.get(biographyOpenPersonId || state.biographyPersonId);
    if (!person) {
      body.replaceChildren(biographyEmpty('Select a person to generate a biography.'));
      return;
    }
    let biography;
    try {
      biography = biographyBuild(person, { settings: state.biographySettings, approvedHistoricalOnly: biographyFromTimeline,
        timelineModel: biographyFromTimeline ? timelineFor(person) : null });
    } catch (error) {
      console.error('The biography could not be generated.', error);
      body.replaceChildren(biographyEmpty('The biography could not be generated for this person.'));
      return;
    }
    biographyRenderBody(body, biography);
    const personEl = dialog.querySelector('#biographySubtitle');
    if (personEl) {
      const count = biography.sections.length;
      personEl.textContent = `${person.name}${biography.header.lifespan ? ` · ${biography.header.lifespan}` : ''} · ${count} ${count === 1 ? 'section' : 'sections'}`;
    }
  }

  function biographyEmpty(text) {
    const p = document.createElement('p');
    p.className = 'biography-empty';
    p.textContent = text;
    return p;
  }

  // The rendered biography: header, sections, timeline, source count. Everything
  // is built with text nodes so a name or note can never inject markup.
  function biographyRenderBody(container, biography) {
    container.replaceChildren();
    const article = document.createElement('article');
    article.className = 'biography-article';
    article.dataset.biographyStyle = biography.style;

    // Header: photo, name, birth, death, lifespan, primary location.
    const header = document.createElement('header');
    header.className = 'biography-header';
    if (bioPhotoShow(biography)) {
      const photo = document.createElement('div');
      photo.className = 'biography-photo';
      if (biography.header.photoFile && typeof mediaUrl === 'function') {
        const img = document.createElement('img');
        if (biographyOpenPersonId || state.biographyPersonId) {
          const framing = typeof loadHeroFrameState === 'function'
            ? loadHeroFrameState(biography.personId, biography.header.photoFile) : null;
          img.src = mediaUrl(biography.header.photoFile);
          img.alt = `${biography.name} photograph`;
          if (framing && typeof createHeroFrameRenderer === 'function') createHeroFrameRenderer(framing).paintHero(img);
        }
        photo.append(img);
      } else {
        photo.textContent = initials(biography.name);
        photo.classList.add('is-placeholder');
      }
      header.append(photo);
    }
    const headerText = document.createElement('div');
    headerText.className = 'biography-header-text';
    const name = document.createElement('h1');
    name.textContent = biography.name;
    headerText.append(name);
    const facts = document.createElement('dl');
    facts.className = 'biography-facts';
    const addFact = (label, value) => {
      if (!value) return;
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = value;
      facts.append(dt, dd);
    };
    const birthValue = [biography.header.birth, biography.header.birthPlace].filter(Boolean).join(' · ');
    const deathValue = [biography.header.death, biography.header.deathPlace].filter(Boolean).join(' · ');
    addFact('Born', birthValue);
    addFact('Died', deathValue);
    addFact('Lifespan', biography.header.lifespan);
    addFact('Primary location', biography.header.primaryLocation);
    if (facts.childElementCount) headerText.append(facts);
    header.append(headerText);
    article.append(header);

    // Sections, one block each; only those with content were kept by the engine.
    for (const section of biography.sections) {
      article.append(biographySectionNode(section));
    }

    // Timeline summary.
    if (biography.timeline.length) article.append(biographyTimelineNode(biography.timeline));

    // Sources: count only, with the linked list folded away.
    if (biography.settings.includeSources && biography.sources.count) {
      article.append(biographySourcesNode(biography));
    }

    const footer = document.createElement('p');
    footer.className = 'biography-generated';
    footer.textContent = `Generated from the records in ${state.fileName || 'this tree'}. This biography is a reading of the stored facts and is not written to the GEDCOM.`;
    article.append(footer);

    container.append(article);
  }

  function bioPhotoShow(biography) {
    return biography.settings.printPhotos === true || biography.settings.printPhotos === undefined;
  }

  function biographySectionNode(section) {
    const wrapper = document.createElement('section');
    wrapper.className = `biography-section biography-section-${section.id}`;
    if (typeof CSS !== 'undefined' && CSS.escape) wrapper.setAttribute('data-section', section.id);
    const heading = document.createElement('h2');
    heading.textContent = section.title;
    wrapper.append(heading);
    if (section.paragraphs) {
      for (const text of section.paragraphs.filter(Boolean)) {
        const p = document.createElement('p');
        p.textContent = text;
        wrapper.append(p);
      }
    }
    if (section.lists) {
      for (const list of section.lists) {
        const group = document.createElement('div');
        group.className = 'biography-relation-group';
        const label = document.createElement('h3');
        label.textContent = list.label;
        const count = document.createElement('span');
        count.className = 'biography-relation-count';
        count.textContent = list.summary || '';
        label.append(' ', count);
        group.append(label);
        const ul = document.createElement('ul');
        for (const item of list.items) {
          const li = document.createElement('li');
          li.textContent = item;
          ul.append(li);
        }
        group.append(ul);
        wrapper.append(group);
      }
    }
    if (section.entries) {
      const list = document.createElement('ul');
      list.className = 'biography-entries';
      for (const entry of section.entries) {
        const li = document.createElement('li');
        if (entry.relationshipEvent) li.classList.add('relationship-event-reference');
        if (entry.familyEvent) {
          li.classList.add('family-event-reference');
          const badge = document.createElement('span'); badge.className = 'family-event-badge'; badge.textContent = 'Family Event';
          li.append(badge);
        }
        const head = document.createElement('div');
        head.className = 'biography-entry-head';
        const title = document.createElement('strong');
        title.textContent = [entry.title, entry.status && `[${entry.status}]`].filter(Boolean).join(' ');
        head.append(title);
        if (entry.date) {
          const date = document.createElement('span');
          date.className = 'biography-entry-date';
          date.textContent = entry.date;
          head.append(date);
        }
        if (typeof entry.confidence === 'number') {
          const confidence = document.createElement('span');
          confidence.className = 'biography-entry-confidence';
          confidence.textContent = `${entry.confidence}% confidence`;
          head.append(confidence);
        }
        li.append(head);
        if (entry.text) {
          const body = document.createElement('p');
          body.textContent = entry.text;
          li.append(body);
        }
        if (entry.familyEvent && entry.mediaPaths?.length) {
          const media = renderEventMedia({ mediaPaths: entry.mediaPaths });
          if (media) li.append(media);
        }
        list.append(li);
      }
      wrapper.append(list);
    }
    return wrapper;
  }

  function biographyTimelineNode(timeline) {
    const wrapper = document.createElement('section');
    wrapper.className = 'biography-section biography-section-timeline';
    wrapper.setAttribute('data-section', 'timeline');
    const heading = document.createElement('h2');
    heading.textContent = 'Timeline';
    wrapper.append(heading);
    const ol = document.createElement('ol');
    ol.className = 'biography-timeline';
    for (const row of timeline) {
      const li = document.createElement('li');
      if (row.historical) li.className = 'historical-timeline-historical';
      if (row.familyEvent) li.classList.add('family-event-reference');
      const year = document.createElement('span');
      year.className = 'biography-timeline-year';
      year.textContent = Number.isFinite(row.year) ? String(row.year) : 'Undated';
      const label = document.createElement('span');
      label.className = 'biography-timeline-label';
      label.textContent = row.place ? `${row.label} — ${row.place}` : row.label;
      li.append(year, label);
      ol.append(li);
    }
    wrapper.append(ol);
    return wrapper;
  }

  function biographySourcesNode(biography) {
    const wrapper = document.createElement('section');
    wrapper.className = 'biography-section biography-section-sources';
    wrapper.setAttribute('data-section', 'sources');
    const heading = document.createElement('h2');
    heading.textContent = 'Sources Used';
    const count = document.createElement('p');
    count.className = 'biography-source-count';
    count.textContent = `Sources consulted: ${biography.sources.count}`;
    wrapper.append(heading, count);
    const titles = biography.sources.ids
      .map((id) => state.sources.get(id))
      .filter(Boolean)
      .sort((left, right) => String(left.title || '').localeCompare(String(right.title || '')));
    if (titles.length) {
      const details = document.createElement('details');
      details.className = 'biography-source-details';
      const summary = document.createElement('summary');
      summary.textContent = 'Show linked sources';
      const ul = document.createElement('ul');
      for (const source of titles) {
        const li = document.createElement('li');
        li.textContent = source.title ? `${source.title} (${source.id})` : String(source.id);
        ul.append(li);
      }
      details.append(summary, ul);
      wrapper.append(details);
    }
    return wrapper;
  }


  // ---- Interaction ----

  function biographyOnStyleChange(value) {
    const dialog = biographyDialog();
    if (!dialog) return;
    const settings = biographyReadSettings(dialog);
    settings.style = biographyStyles.some((item) => item.id === value) ? value : 'standard';
    state.biographySettings = settings;
    biographySaveSettings(settings);
    biographyRenderPreview();
  }

  function biographyOnSettingChange() {
    const dialog = biographyDialog();
    if (!dialog) return;
    const settings = biographyReadSettings(dialog);
    state.biographySettings = settings;
    biographySaveSettings(settings);
    biographyRenderPreview();
  }

  function biographyToggleSettingsPanel() {
    const dialog = biographyDialog();
    if (!dialog) return;
    const panel = dialog.querySelector('#biographySettingsPanel');
    const button = dialog.querySelector('#biographySettingsToggle');
    if (!panel || !button) return;
    const open = panel.hidden;
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  }

  // Copies the generated prose to the clipboard as plain text, so it can be
  // pasted into a document. Nothing is written to the tree.
  async function biographyCopyText() {
    const person = state.people.get(biographyOpenPersonId || state.biographyPersonId);
    if (!person) return;
    const biography = biographyBuild(person, { settings: state.biographySettings });
    const text = biographyPlainText(biography);
    try {
      await navigator.clipboard.writeText(text);
      showToast('Biography copied to the clipboard.');
    } catch {
      showToast('The clipboard is not available in this browser. Use Print and save as PDF instead.');
    }
  }

  function biographyPlainText(biography) {
    const lines = [biography.name];
    const facts = [biography.header.birth && `Born ${biography.header.birth}${biography.header.birthPlace ? `, ${biography.header.birthPlace}` : ''}`,
      biography.header.death && `Died ${biography.header.death}${biography.header.deathPlace ? `, ${biography.header.deathPlace}` : ''}`,
      biography.header.primaryLocation && `Primary location: ${biography.header.primaryLocation}`].filter(Boolean);
    if (facts.length) lines.push('', facts.join(' · '));
    for (const section of biography.sections) {
      lines.push('', section.title);
      for (const p of section.paragraphs || []) if (p) lines.push(p);
      for (const list of section.lists || []) {
        lines.push(`${list.label}${list.summary ? `: ${list.summary}` : ''}`);
        for (const item of list.items) lines.push(`- ${item}`);
      }
      for (const entry of section.entries || []) {
        lines.push(`- ${[entry.title, entry.date, entry.status].filter(Boolean).join(' · ')}`);
        if (entry.text) lines.push(`  ${entry.text}`);
      }
    }
    if (biography.timeline.length) {
      lines.push('', 'Timeline');
      for (const row of biography.timeline) lines.push(`${Number.isFinite(row.year) ? row.year : 'Undated'} ${row.label}${row.place ? ` — ${row.place}` : ''}`);
    }
    if (biography.settings.includeSources && biography.sources.count) lines.push('', `Sources consulted: ${biography.sources.count}`);
    return lines.join('\n');
  }

  // ---- Print ----

  // The print is the browser's own print dialog (Save as PDF lives there). The
  // biography dialog is open, so the print stylesheet shows only the article and
  // hides the rest of the app until printing finishes.
  function biographyPrint() {
    const dialog = biographyDialog();
    const article = dialog?.querySelector('.biography-article');
    if (!article) return;
    const restoreTheme = typeof forcePrintLightTheme === 'function' ? forcePrintLightTheme() : () => {};
    document.body.classList.add('print-biography');
    if (typeof setPrintPageOrientation === 'function') setPrintPageOrientation(null);
    const footer = elements.printFooter;
    const previousFooter = footer ? footer.textContent : '';
    const person = state.people.get(biographyOpenPersonId || state.biographyPersonId);
    if (footer) {
      const printedOn = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
      footer.textContent = `Biography · ${person?.name || ''} · ${state.fileName} · Printed ${printedOn} from Kinship Atlas · Private family research; may include living people.`;
    }
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      window.removeEventListener('afterprint', cleanup);
      document.body.classList.remove('print-biography');
      if (typeof setPrintPageOrientation === 'function') setPrintPageOrientation(null);
      if (footer) footer.textContent = previousFooter;
      restoreTheme();
    };
    window.addEventListener('afterprint', cleanup);
    try {
      window.print();
    } finally {
      // A browser that does not fire afterprint would otherwise leave the app hidden.
      window.setTimeout(cleanup, 1500);
    }
  }

  // ---- Wiring ----

  // Event wiring for the Biography Builder dialog. Buttons are identified by id
  // or data attribute so the module owns its own interactive behaviour without
  // touching the shared click dispatcher beyond the opener. Guarded so the
  // narrative engine can be loaded without a DOM (the Node tests do exactly
  // that).
  function biographyWireDialog() {
    if (typeof document === 'undefined') return;
    const dialog = document.querySelector('#biographyDialog');
    if (!dialog) return;
    dialog.addEventListener('click', (event) => {
      if (event.target.closest('#biographyPrint, [data-biography-print]')) {
        biographyPrint();
        return;
      }
      if (event.target.closest('#biographyCopy')) {
        biographyCopyText();
        return;
      }
      if (event.target.closest('#biographySettingsToggle')) {
        biographyToggleSettingsPanel();
        return;
      }
    });
    dialog.querySelector('#biographyStyle')?.addEventListener('change', (event) => biographyOnStyleChange(event.target.value));
    for (const input of dialog.querySelectorAll('#biographySettingsPanel input[type="checkbox"]')) {
      input.addEventListener('change', biographyOnSettingChange);
    }
  }
  biographyWireDialog();
