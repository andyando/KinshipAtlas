// Kinship Atlas version history, shown in Help > About Kinship Atlas.
// Versions are MAJOR.MINOR.PATCH. For every release, add a new entry at the top of `releases` (newest first):
//   - increase MAJOR (reset MINOR and PATCH to 0) for large or incompatible changes, such as a new data format;
//   - increase MINOR (reset PATCH to 0) for new features;
//   - increase PATCH for small fixes and adjustments to existing features.
// Dates are YYYY-MM-DD. The first entry is the current version.
window.KINSHIP_VERSION = {
  releases: [
    {
      version: '1.55.1',
      date: '2026-12-08',
      changes: [
        'Correct other-parent spouse choices when adding relatives, automatically select a sole spouse for a child, and place the optional parent choice below Select person.'
      ]
    },
    {
      version: '1.55.0',
      date: '2026-12-07',
      changes: [
        'Add a Family Events switch and align the Life Events display switches.'
      ]
    },
    {
      version: '1.54.0',
      date: '2026-12-07',
      changes: [
        'Show relatives’ recorded births and deaths during a person’s lifetime in Life Events and detailed biographies.',
        'Choose an existing partner or leave the partner unknown when recording a marriage.'
      ]
    },
    {
      version: '1.53.0',
      date: '2026-12-07',
      changes: [
        'Add ascending and descending sorting to Administration tables and lists.'
      ]
    },
    {
      version: '1.52.11',
      date: '2026-12-07',
      changes: [
        'Add the COVID-19 pandemic as a worldwide historical event with a linked source.'
      ]
    },
    {
      version: '1.52.10',
      date: '2026-12-07',
      changes: [
        'Add Wikipedia sources and country matching to the East Prussia and Versailles historical events, while preserving uncertain dates.'
      ]
    },
    {
      version: '1.52.9',
      date: '2026-12-07',
      changes: [
        'Keep historical event edits when saving sources or citations and allow the event to be saved afterwards.'
      ]
    },
    {
      version: '1.52.8',
      date: '2026-12-07',
      changes: [
        'Add six historical events about East Prussia and the Treaty of Versailles.'
      ]
    },
    {
      version: '1.52.7',
      date: '2026-12-06',
      changes: [
        'Use consistent headings, text, controls and table styling across Administration tabs.'
      ]
    },
    {
      version: '1.52.6',
      date: '2026-12-06',
      changes: [
        'Manage the Historic City Names List directly on its Administration page instead of opening a separate window.'
      ]
    },
    {
      version: '1.52.5',
      date: '2026-12-06',
      changes: [
        'Match the Welcome screen headings, text, panels and buttons to the Administration style.'
      ]
    },
    {
      version: '1.52.4',
      date: '2026-12-06',
      changes: [
        'Use the Administration tab and button style for the Favourites categories.'
      ]
    },
    {
      version: '1.52.3',
      date: '2026-12-06',
      changes: [
        'Match Family Event detail buttons to the other event dialogs and highlight delete actions consistently across the app.'
      ]
    },
    {
      version: '1.52.2',
      date: '2026-12-06',
      changes: [
        'Make the Family Event image viewer taller and use one scrollable image area.'
      ]
    },
    {
      version: '1.52.1',
      date: '2026-12-06',
      changes: [
        'Move Family Event image viewer controls above the image so they remain easy to reach.'
      ]
    },
    {
      version: '1.52.0',
      date: '2026-12-06',
      changes: [
        'Save and remove favourite Historical and Family Events, and browse them alongside favourite people and notable life events in the Favourites tabs.',
        'Family Event details now match Historical Event styling and offer a larger linked-image viewer with previous and next controls.'
      ]
    },
    {
      version: '1.51.0',
      date: '2026-12-05',
      changes: [
        'Historical event popups now open scrolled to the top and have a close (✕) button in the top right.',
        'Historical Events administration shows each event\'s linked sources with its citations, so you can edit a source, edit a citation, link an existing source or create a new source in one place. The separate sources table is replaced by an Unlinked sources list.',
        'Choose a primary card image for a historical event; it appears on the event card in the Life Events of people the event is shown for.',
        'Family Event popups no longer show the Participants count or the Created and Modified dates.'
      ]
    },
    {
      version: '1.50.0',
      date: '2026-12-05',
      changes: [
        'Simplify Family Event cards in Life Events by removing category, participant status and primary-person summary text.',
        'Choose an attached image as the shared Family Event primary card image, including newly uploaded images.',
        'Show Family Event locations with map buttons directly on Life Events cards.'
      ]
    },
    {
      version: '1.49.2',
      date: '2026-12-05',
      changes: [
        'Keep enlarged attachment thumbnails only in Family and Historical Event detail popups; restore original 46-pixel thumbnails in Life Events and other views.'
      ]
    },
    {
      version: '1.49.1',
      date: '2026-12-05',
      changes: [
        'Fix Family Event cards wrapping into a narrow column in Life Events.',
        'Hide the internal Family Event ID in details and add location map buttons using the selected map provider.',
        'Increase attached-image thumbnails by 300 percent, from 46 to 184 pixels, while keeping them responsive.'
      ]
    },
    {
      version: '1.49.0',
      date: '2026-12-05',
      changes: [
        'Choose Family Event people by name and sources by title, with new source creation instead of technical ID fields.',
        'Add new or existing attachments to Family Events and Historical Events using file and media pickers.',
        'Keep Family Events in Life Events only, match the Add Family Event button icon and size, and lighten text-entry backgrounds across themes.'
      ]
    },
    {
      version: '1.48.0',
      date: '2026-12-05',
      changes: [
        'Add shared Family Events with primary people, participant preview and confirmed family-network or unlimited descendant linking.',
        'Manage shared records, participant roles, sources, media references, categories and private JSON backups in Administration.',
        'Show Family Events consistently in person records, Life Events, Timeline, Biography Builder, private reports and Maintenance analysis.'
      ]
    },
    {
      version: '1.47.1',
      date: '2026-12-05',
      changes: [
        'Show the same relevant historical events in Timeline View as Life Events, while keeping approved-only filtering and biography output.',
        'Show the recorded spouse or partner on sibling wedding timeline entries and in their details.'
      ]
    },
    {
      version: '1.47.0',
      date: '2026-12-05',
      changes: [
        'Add Timeline View alongside the existing views, following the selected person with life events, family milestones and approved historical context.',
        'Add timeline filters, year scales, chronological jumps, paged events and source-aware details.',
        'Generate detailed biographies from the complete timeline using approved historical links and commentary only, without changing personal facts or link approvals.'
      ]
    },
    {
      version: '1.46.1',
      date: '2026-12-05',
      changes: [
        'Use the person-flag country resolver for historical event matching, so abbreviated Prussian birthplaces match Prussia without being treated as Germany.'
      ]
    },
    {
      version: '1.46.0',
      date: '2026-12-05',
      changes: [
        'Detect matching dated Residence events when identical text is stored as a description on one copy and a note on the other.',
        'Include Duplicate Life Events in Smart Cleanup scans and review results.',
        'Allow editable, comma-separated historical country matching labels while retaining citation conflicts and explicit link approval.'
      ]
    },
    {
      version: '1.45.0',
      date: '2026-12-05',
      changes: [
        'Add Property and Police Record/Court Papers life event types and mappings for their former Other event names.',
        'Move Duplicate Life Events to Data Quality and check exact undated Residence duplicates.',
        'Simplify historical life event summaries and add sourced Boer War and Königsberg November pogrom events.'
      ]
    },
    {
      version: '1.44.2',
      date: '2026-12-05',
      changes: [
        'Simplify historical life event titles and give personal life events a separate theme colour.',
        'Add a subtle books background to the Royal Archive toolbar.'
      ]
    },
    {
      version: '1.44.1',
      date: '2026-12-04',
      changes: [
        'Open historical life events to see their full details and sources.',
        'Simplify historical event summaries and match the switch label size to other tree controls.'
      ]
    },
    {
      version: '1.44.0',
      date: '2026-12-04',
      changes: [
        'Match historical events to birth, migration and death-country periods as well as worldwide events.',
        'Give historical life events a background that follows the selected theme.'
      ]
    },
    {
      version: '1.43.2',
      date: '2026-12-04',
      changes: [
        'Edit historical event details in the table, including each part of the place.',
        'Improve historical event and citation form spacing and preserve source-checked values when details change.'
      ]
    },
    {
      version: '1.43.1',
      date: '2026-12-04',
      changes: [
        'Use a switch for historical life events and simplify their labels.',
        'Show historical events in an administration table and make source management directly accessible.'
      ]
    },
    {
      version: '1.43.0',
      date: '2026-12-04',
      changes: [
        'Show source-checked historical context alongside life events, with a visibility toggle and matching suggestions in detailed biographies.',
        'Hide the historical context tab without deleting its saved links and present historical sources in a table.'
      ]
    },
    {
      version: '1.42.0',
      date: '2026-12-04',
      changes: [
        'Added researcher-selected biography life periods, source-aware lifetime context, and supporting or contradicting historical links to hypotheses.',
        'Expanded historical timelines, research leads, queue scoring, analysis and reports while keeping context separate from personal facts.'
      ]
    },
    {
      version: '1.41.0',
      date: '2026-12-04',
      changes: [
        'Added historical event editing, JSON import and export, person links with approval, and historical context in biographies and timelines.',
        'Added links to research notes and hypotheses, plus a historical event analysis in Tree Maintenance.'
      ]
    },
    {
      version: '1.40.1',
      date: '2026-12-04',
      changes: [
        'Added more historical events with source-checked dates and places, preserving the precision of the available evidence.'
      ]
    },
    {
      version: '1.40.0',
      date: '2026-12-04',
      changes: [
        'Added historical source and citation management in Administration, including field-specific evidence and conflicting accounts.'
      ]
    },
    {
      version: '1.39.0',
      date: '2026-12-04',
      changes: [
        'Expanded the initial historical events collection with attributed dates and places, and recorded additional uncertainty and conflicting evidence.'
      ]
    },
    {
      version: '1.38.0',
      date: '2026-12-04',
      changes: [
        'Added an initial historical events repository with supplied starter events, selected sourced events, and field-specific citations in Administration. Conflicting evidence is retained; historical context is not treated as a personal fact.'
      ]
    },
    {
      version: '1.37.2',
      date: '2026-12-04',
      changes: [
        'Fixed Change View leaving the Maintenance workspace visible when returning to Tree View.'
      ]
    },
    {
      version: '1.37.1',
      date: '2026-12-03',
      changes: [
        'Highlighted Change View instead of Home Person and gave the view menu matching toolbar styling and icons.'
      ]
    },
    {
      version: '1.37.0',
      date: '2026-12-03',
      changes: [
        'Simplified the top toolbar: added a circular Welcome home icon, refreshed the Home Person icon, renamed the view selector to Change View and removed the Media Folder link.'
      ]
    },
    {
      version: '1.36.1',
      date: '2026-12-03',
      changes: [
        'Made the person record life-events list more compact by hiding source citations and showing only the first 60 characters of notes. Full notes and sources remain in the event editor and GEDCOM.'
      ]
    },
    {
      version: '1.36.0',
      date: '2026-12-03',
      changes: [
        'Added Obituary life events with a dove SVG, optional event name, description, notes, sources and media.',
        'Added Reclassify Existing Life Events with grouped preview, explicit confirmation, known-name mappings, standard Web Address naming and before/after counts. Original descriptions, obituary titles and complete supporting records are preserved.',
        'Added read-only Life Event Type Analysis with type totals, Other event names, affected-person counts and suggested mappings. Reports now use the same event catalogue as the app; Arrival and Departure are not incorrectly counted as Other.'
      ]
    },
    {
      version: '1.35.0',
      date: '2026-12-02',
      changes: [
        'Added Employment and Name life events, stored as typed GEDCOM events without changing a person record name. Existing Employment events are recognised automatically; Convert Other Life Events now maps Name Change to Name while preserving the event details.',
        'Added a Membership identity-card SVG and a Name text-field-and-cursor SVG. Employment uses the briefcase icon.',
        'Reduced the Parchment toolbar artwork to 15% opacity; text, controls and custom-banner overrides remain unchanged.'
      ]
    },
    {
      version: '1.34.0',
      date: '2026-12-02',
      changes: [
        'Moved the Research Opportunities card grid from Dashboard to Opportunities, including Conflicting Facts and Timeline Gaps, and removed the duplicate vertical category list. All opportunities now uses a circular SVG back icon.',
        'Moved source-library management to Settings > Administration > Research Sources, keeping existing custom sources, enable/disable choices and priorities.',
        'Added globe artwork to the Parchment toolbar at 75% opacity, with fully opaque text and controls and existing custom-banner overrides preserved.'
      ]
    },
    {
      version: '1.33.0',
      date: '2026-12-02',
      changes: [
        'Added Duplicate Life Events under GEDCOM Maintenance. Scan the entire tree for same-type, same-date events with conservative fuzzy matching, confidence scores and side-by-side evidence review.',
        'Choose individual duplicate events or select across all result pages, then confirm the deletion counts before removing anything. Retained events, unselected events, source records and media files are kept; the GEDCOM and derived views refresh afterwards.'
      ]
    },
    {
      version: '1.32.0',
      date: '2026-12-02',
      changes: [
        'Added Convert Other Life Events under GEDCOM Maintenance: review and bulk-convert event names that match an available type, keeping dates, notes, sources, attachments and other fields. Unmatched or ambiguous names and family events are left for manual review.',
        'Military and Military Service events are no longer treated as conflicting facts; multiple service events are normal.'
      ]
    },
    {
      version: '1.31.3',
      date: '2026-12-02',
      changes: [
        'Simplified Conflicting Facts person cards by removing source details and per-card status dropdowns. Conflict tasks now show the conflicting values and Open Relevant Event buttons; saved task details survive reloads. Added a back icon to All opportunities.'
      ]
    },
    {
      version: '1.31.2',
      date: '2026-12-02',
      changes: [
        'Conflicting Facts and Timeline Gaps now use the same category rows and paged person cards as other Research Opportunities, with Add to backlog and Open in tree actions. Findings are grouped into one card per person; conflict evidence, saved statuses and the gap cutoff remain available.'
      ]
    },
    {
      version: '1.31.1',
      date: '2026-12-02',
      changes: [
        'Simplified Research Centre: Conflicting Facts and Timeline Gaps now appear only as expandable categories inside Research Opportunities, not as separate Dashboard or Opportunities panels.',
        'Occupations are never treated as conflicting facts. Timeline Gaps now defaults to 80 years or more, including gaps exactly equal to the selected cutoff; saved custom cutoffs are retained.',
        'Moved person-specific recommendation reasons and suggested record types onto relevant Workspace Research Task cards, including immigration and migration guidance. Removed the separate Research Recommendations opportunity.'
      ]
    },
    {
      version: '1.31.0',
      date: '2026-12-02',
      changes: [
        'Partial GEDCOM imports now preserve links to existing parents and grandparents whose INDI records are omitted from the import file, without creating duplicate people.',
        'Research analytics now shares indexed family events, source indexes and a bounded per-person cache. Normal cache hits do not rescan events; editing one person rebuilds only affected entries. Developer cache diagnostics can be enabled with window.KINSHIP_ANALYTICS_DEBUG = true.',
        'Conflicting Facts now compares exact dates and related events without flagging successive jobs or separate marriages. Review the values, cited sources and events, and save or reopen each finding as open, investigating, resolved or ignored.',
        'Timeline Gaps now has a saved per-tree threshold, initially 15 years. It respects approximate date ranges and recorded deaths, and shows the surrounding events and suggested missing records.',
        'Research Recommendations now uses recorded journeys, occupations, military events, timeline gaps, source coverage, Research Journal and open Hypotheses. Recommendations explain their reason and suggest record types and configured source-library entries without changing Research Score or Queue Score or running searches automatically.',
        'Research Centre finding lists and counts now share one cached summary. Person and journal edits update affected profiles, shared family edits refresh both spouses, and queue edits do not rescan the tree.'
      ]
    },
    {
      version: '1.30.4',
      date: '2026-12-02',
      changes: [
        'Improved Hypotheses confidence bars in the Person Record and Research Workspace: larger, vertically centred percentage labels no longer get clipped, and bars have a consistent height and a tidy maximum width.'
      ]
    },
    {
      version: '1.30.3',
      date: '2026-12-02',
      changes: [
        'The World Map timeline now shows people alive in the selected year instead of keeping everyone born earlier. Recorded death years are respected; without a death year, people disappear 100 years after birth. All years still shows everyone, including people without birth years.',
        'Replaced the 1x, 2x and 4x timeline playback symbols with the supplied icons, with readable light and dark colours and a pause indicator for the active speed.'
      ]
    },
    {
      version: '1.30.2',
      date: '2026-12-02',
      changes: [
        'Replaced the Heritage toolbar artwork with the supplied leaf-and-fern pattern at 25% opacity. Text and controls remain fully opaque; Pink Fern and custom banners are unchanged.'
      ]
    },
    {
      version: '1.30.1',
      date: '2026-12-02',
      changes: [
        'Heritage now uses the supplied family-tree and fern artwork on the top toolbar at 25% transparency, without fading its text or controls. Custom banner images still take precedence.'
      ]
    },
    {
      version: '1.30.0',
      date: '2026-12-02',
      changes: [
        'Welcome cards now show square hero portraits at 150% of their previous size, using the saved image framing for each person.',
        'Added Settings > Theme > Pink Fern: a pink-led palette with complementary plum, blue and gold colours, and a fern-patterned top toolbar at 25% transparency.'
      ]
    },
    {
      version: '1.29.4',
      date: '2026-12-02',
      changes: [
        'Fixed editing and deleting additional Marriage or Divorce life events stored against an individual person. These no longer ask for hidden spouse details or change the shared family event; source records, media files and relationships are kept.'
      ]
    },
    {
      version: '1.29.3',
      date: '2026-12-01',
      changes: [
        'Research Journal Add journal entry and Add hypothesis actions now use the shared button styling in both the Person Record and Research Centre.',
        'Fixed light-coloured buttons in Dark Mode, including relationship links, media actions, image selection and Help navigation. Media bulk classification and primary actions now use readable dark theme colours, including hover, selected and disabled states.'
      ]
    },
    {
      version: '1.29.2',
      date: '2026-12-01',
      changes: [
        'Completed the public-history privacy cleanup by removing additional obsolete media inventories and diagnostic reports.',
        'Includes the fictional examples, locally configured provider credentials and HTTPS validation fixes from 1.29.1, with rebuilt Windows and Linux installers that preserve existing family files.'
      ]
    },
    {
      version: '1.29.1',
      date: '2026-12-01',
      changes: [
        'Replaced identifying examples with fictional fixtures and removed obsolete snapshots, manual QA files and screenshots from the public source.',
        'Public-records API credentials are no longer embedded in the Windows launcher. DPLA and Europeana require locally configured environment variables; HTTPS certificate validation is enabled.',
        'The Windows launcher is now built from source for releases rather than stored in Git. Installers continue to preserve existing family files and selections.'
      ]
    },
    {
      version: '1.29.0',
      date: '2026-12-01',
      changes: [
        'The Research Centre Workspace and Person Record now share the same editable Research Journal and Hypotheses. Changes made in either view appear in both.',
        'Existing Workspace notes are preserved as labelled journal entries, without inventing a research date. Failed saves keep the previous notes and show an error.',
        'Fixed Windows media paths being shortened incorrectly when the application folder uses a Windows short-name alias or dot segments.',
        'Includes updated Windows and Linux installers that preserve selections, defaults, GEDCOMs and media when updating an existing application folder.'
      ]
    },
    {
      version: '1.28.1',
      date: '2026-12-01',
      changes: [
        'Updated the Windows installer and added Linux x86-64 portable and Debian installers with a bundled Node.js runtime. Install over your chosen existing app folder without replacing selections, defaults, GEDCOMs or media.',
        'Installer packages now include the public-records and offline historical-gazetteer scripts. The Linux launcher opens the local app in your browser and remembers the chosen writable application folder when launched through the Debian package.'
      ]
    },
    {
      version: '1.28.0',
      date: '2026-12-01',
      changes: [
        'Added Travel life events with date, place of departure, place of arrival and details. Travel records keep their route in the GEDCOM and show both places in the person record.',
        'Award/Certificate/Honour/Medal now uses a trophy SVG, Travel uses a ship and Military uses a ribbon-and-medal SVG.',
        'Fixed source-citation dates overwriting the displayed life-event date after saving. Event date edits now remain visible, while the separate citation dates are kept unchanged.'
      ]
    },
    {
      version: '1.27.0',
      date: '2026-12-01',
      changes: [
        'The attachment classification review now includes small image previews and always leaves Portrait-classified attachments out of its suggestions.',
        'Edit life event now shows its Delete life event button, with a second-click confirmation. Deletion removes the event from the GEDCOM while keeping source records, media files and family relationships.',
        'Religious life events now offer a Religion dropdown, stored on the event in the GEDCOM. The person record displays the matching SVG symbol beside gender for the latest dated selection; tied or undated choices are shown together when no unique latest selection can be established.'
      ]
    },
    {
      version: '1.26.0',
      date: '2026-12-01',
      changes: [
        'GEDCOM import now recognises equivalent full birth-date formats and requires review for identical or similar/sounds-like first names and surnames with the same birth year. About and Abt. do not change the compared year; original dates are kept for review.',
        'For every possible match, choose an existing person, import a separate person or skip. Import is blocked until every choice is made, family links and counts update with those choices, and merging extra details remains optional.',
        'Added Membership as a life event and an attachment classification, including a Membership keyword classification rule.'
      ]
    },
    {
      version: '1.25.2',
      date: '2026-12-01',
      changes: [
        'Text and HTML attachment previews now read the actual helper-served file instead of an empty index placeholder. Read failures are shown explicitly, and Locate file uses the local helper to reveal the resolved attachment.',
        'Renamed the Welcome panel to Favourites & Notable Events.',
        'Renamed Tree Repair to GEDCOM Maintenance and moved it above Media Maintenance. Media Library now sits under Media Maintenance, and Import New GEDCOM records moved from the Settings root into GEDCOM Maintenance.'
      ]
    },
    {
      version: '1.25.1',
      date: '2026-12-01',
      changes: [
        'Fixed duplicate deletion in person folders containing square brackets, and kept removal errors visible. Media used by card images or life events remains protected.',
        'Attachment classification controls now fit within each thumbnail without overlapping the profile-image button.',
        'Media Validation ignores the tree file and discovers new attachments in person subfolders, including files added since the app opened.',
        'Organise media files now prefers existing linked person folders over newly generated names, avoids guessing between ambiguous files and preserves links and separate files when folders are consolidated.'
      ]
    },
    {
      version: '1.25.0',
      date: '2026-12-01',
      changes: [
        'Fixed Find duplicate images failing with a folder error when duplicate groups were found.',
        'Media Validation now offers Delete link for each missing file or invalid path, and Delete all broken links for the full results. Removal requires confirmation, rechecks the media folder, removes only the broken GEDCOM file references and saves through the normal GEDCOM workflow; files on disk are kept.',
        'Find Media/Attachment Classifications now shows only suggestions that differ from the current classification.',
        'Empty Orphan records and Remove duplicate relationships results now appear in a bold, coloured result box.'
      ]
    },
    {
      version: '1.24.0',
      date: '2026-12-01',
      changes: [
        'Added Scan faces and Update profile images to Maintenance > Media Maintenance. The Maintenance face scan covers the whole media folder, including unlinked images and subfolders, without using library filters.',
        'Clicking the Kinship Atlas logo or name now returns to Welcome from Attached media and every other view without clearing the selected person or navigation history.',
        'Welcome now uses the space previously occupied by the person record, and hides the relationship-map heading. Opening a person or another view restores the normal layout.'
      ]
    },
    {
      version: '1.23.1',
      date: '2026-12-01',
      changes: [
        'Welcome portraits now refresh when media finishes loading, without needing to leave and return to the screen.',
        'Fixed Research Centre navigation to Notable Events and back to Welcome using the Kinship Atlas logo or name; research statistics are shown only on the Statistics tab.',
        'The Research Centre heading and tabs stay visible at every screen size, with only the content below scrolling and the bottom of the page kept within the window.'
      ]
    },
    {
      version: '1.23.0',
      date: '2026-11-28',
      changes: [
        'People who may still be living (no death, born within 90 years) are no longer flagged for death research: death, burial, probate and obituary opportunities and tasks are suppressed, and the Research Score re-normalises to the criteria that apply instead of counting an absent death as a gap.',
        'Naturalisation is now only suggested when the recorded birth and death countries differ, and it no longer contributes to the Research Score.',
        'The Research Workspace no longer shows the Activity Timeline; the history is still recorded for a future view.',
        'Suggested research tasks can be accepted individually with Add beside each one; Accept all and Clear suggestions remain.',
        'Added the Biography life event: a title and a long, multi-paragraph story saved as a GEDCOM NOTE with continuation lines, with media and sources, and counted towards the Research Score.',
        'Added the Award/Certificate/Honour/Medal life event for medals, honours, certificates and accreditations.',
        'Renamed the media classifications Certificate to Award/Certificate/Honour/Medal and Petition to Election/Petition; existing records keep their stored ids and older labels migrate on load.',
        'Added Settings > Administration, which now holds the Keyword Classification Rules, the Historic City Names List and Change Media Folder (the last two moved from Settings).',
        'Added Tree Maintenance > Find Media/Attachment Classifications: reads the sources cited by each attachment, matches their titles and text against the keyword rules, and proposes a classification for review before anything changes, with Undo for the last batch.'
      ]
    },
    {
      version: '1.22.0',
      date: '2026-11-28',
      changes: [
        'The Research Score now appears on the person record beside the GEDCOM id; clicking it opens that person in the Research Centre (their workspace, or a preview with Add to backlog for someone not yet in the backlog).',
        'Fixed several Research Centre buttons that looked greyed out: the quiet button style is designed for the dark top bar and now only applies there, so Back to backlog, Open in tree, Remove from backlog, Add task, Delete, Disable and Remove read normally on the light page.',
        'A task added from a missing-information gap now names the gap and the action (for example "Find Death Record - missing death events") instead of the placeholder "Research this gap"; adding one for a person outside the backlog adds them first so the task is kept.',
        'Missing Information now sits below Research Notes and renders as a card grid that fits as many columns as the window allows, with every card showing what is missing, what record would fill it, the suggested action and an Add Task button.',
        'The Home Person button now returns to that person in the tree from the Research Centre and Favourites, both of which otherwise keep the app shell hidden.',
        'Added Go to Research Centre to the welcome screen, with an icon, and a home icon to Go to Home/Default Person in Tree.',
        'Search Public Records is retired: every service it searched (Open Archives, WikiTree, Europeana, DPLA, Internet Archive and Find a Grave) is in the Research Centre source library, and the Research Centre workspace recommends them and builds the search links.',
        'Build hardening: an unregistered module in src/modules now aborts the build with a clear message instead of being appended, and ordering rules (the historical gazetteer must stay last, and others declared in modules.json) are enforced. A manifest that would assemble an app.js that does not parse also fails the build. This also found and removed a duplicated gazetteer module that had been shipping dead code.'
      ]
    },
    {
      version: '1.21.0',
      date: '2026-11-28',
      changes: [
        'Added the Research Centre, a new View destination that turns the open tree into a research plan: it shows grouped opportunities and counts only, and lists people only when you drill into a category, search or open the backlog.',
        'Every person now has a Research Score (0-100, profile completeness) shown as a colour-banded ring, and a Research Queue Score (0-100, how soon to research them) with a recommendation such as Research Immediately.',
        'The dashboard shows 20 opportunity categories, the backlog summary, tree-wide statistics and a What should I research next? list of the highest queue scores.',
        'Added Add To Research Backlog / Remove From Research Backlog to every person record, beside Set as Primary Person and Add to Favourites; adding records the date and both scores and offers suggested tasks.',
        'Added a person-based Research Board kanban (Backlog, In Progress, Waiting, Brick Wall, Completed) where one card is one person and drag-and-drop moves them.',
        'Added a Research Workspace per person: scores, missing information, tasks, notes, brick-wall strategy, suggested sources, pre-filled research links and an activity timeline.',
        'Added a Brick Wall view, Research Priorities (Critical, High, Medium, Low), favourites filters and Completed research.',
        'Added a data-driven source library (data/research-sources.js) covering international, Australian, British, Irish, German, Polish, US, Canadian, French and Dutch archives, with enable/disable, priority overrides and custom sources.',
        'Research records are saved per tree through the selections framework, keyed by person id only, so no person data is duplicated and an edit shows up everywhere immediately.'
      ]
    },
    {
      version: '1.20.0',
      date: '2026-11-27',
      changes: [
        'Added Favourites: bookmark people with Add to Favourites on any person record and reach them from the new Favourites view in the View dropdown.',
        'The Favourites page shows a responsive card for each person, with photo or initials, lifespan, birth place, GEDCOM ID and when they were added; click a card to open that person, or remove them straight from the card.',
        'Favourites can be searched by name or GEDCOM ID and sorted by recently added, surname, first name or birth year; the sort choice is remembered.',
        'Favourites are saved with the tree and survive a refresh, a restart and a GEDCOM reload; records saved by an older version as a plain list of ids are migrated automatically.',
        'A small heart marks favourite people in the directory and on pedigree cards.',
        'Fixed Tree Maintenance opening from the Media library or Reports: the page was shown but the app shell stayed hidden, so nothing appeared. It now closes those views first and always restores the shell, and the menu entry is wired once by delegation so it cannot go dead.',
        'The View dropdown now lists Favourites.'
      ]
    },
    {
      version: '1.19.0',
      date: '2026-11-27',
      changes: [
        'Documents are now first-class attachments: .txt, .doc, .docx, .rtf, .html and .htm files in the media folder are indexed, listed, linked, searched and validated like images and PDFs, and TIF/TIFF images are supported too.',
        'Media Validation no longer reports a document as a missing file solely because of its type; unsupported types are counted separately and only a file that is genuinely absent is listed as missing.',
        'The person record section Attached media is now Attached files and shows documents with a type icon, their type and who they belong to.',
        'TXT files preview inline and HTML files preview in a sanitised, script-free viewer; Word and RTF documents open in their default application.',
        'The Media Library gains a File type filter (Images, PDF, Word documents, Text files, HTML files) and searches type names as well as filenames.',
        'Files with no recorded link are matched to a likely person by name and offered as a suggestion; nothing is linked until you confirm.',
        'One central list (data/attachment-types.json) now defines the supported attachment types for the app, the local helper and the Windows launcher.'
      ]
    },
    {
      version: '1.18.3',
      date: '2026-11-27',
      changes: [
        'Added Settings > Tree Maintenance: a maintenance workspace listing every cleanup, repair and verification tool as a card, with a Maintenance centre overview and tree statistics.',
        'Smart Cleanup runs orphan, duplicate-people, duplicate-relationship and missing-country checks in one pass; each count opens the tool that fixes those findings.',
        'Added Media Validation, which checks every recorded media path and reports missing files, invalid paths and broken links.',
        'Find duplicate images now reports a file only when it has more than one copy in the same folder: a person\'s own folder, the media folder root or the archive folder. Copies in different people\'s folders are no longer flagged.',
        'Settings gained Historic City Names List and Select Map Provider (now including Bing Maps and MapQuest) as direct menu items.',
        'The Select Map Provider dropdown keeps the Settings menu open while it is used, and every place link names the newly chosen provider.',
        'Removed the old Tree Management submenu: all of its tools now live in Tree Maintenance.'
      ]
    },
    {
      version: '1.18.2',
      date: '2026-11-26',
      changes: [
        'Relationship-map parent lines now take their colour from the parent couple, so children with the same two parents share one colour even when their links come from separate family records.',
        'Add Relative gained an optional other-parent field: adding a child to someone with a spouse offers that spouse (pre-selected when there is exactly one), and the same option appears when adding a parent without a family.',
        'On the Add Relative screen the birth place sits under the birth date and the death place under the death date.',
        'Selecting an existing person on Add Relative searches and lists by name and dates only; GEDCOM IDs are no longer shown.'
      ]
    },
    {
      version: '1.18.1',
      date: '2026-11-22',
      changes: [
        'Added a Media Folder link beside the GEDCOM name: it opens this tree\'s media folder in File Explorer.',
        'Organise media files now reads media paths from an older copy of the tree against the current media folder, so files are found instead of reported missing; the GEDCOM\'s own file line is no longer listed.',
        'Find duplicate images now works in Kinship Atlas.exe: its helper compares files on disk and reports sizes and owners.',
        'Kinship Atlas.exe sends the page the GEDCOM already loaded, so its organise and duplicate requests stay small and start promptly.'
      ]
    },
    {
      version: '1.18.0',
      date: '2026-11-22',
      changes: [
        'Added Settings > Find duplicate images: lists files with identical contents (any file name), with thumbnails and links to open each file, and deletes or archives the copies you tick.',
        'A duplicate group is left alone when any copy is a card image or attached to a life event; removed copies are unlinked from every person and event.',
        'Media previews and the media library now refresh after files are moved or removed, instead of showing broken images until the page is reloaded.',
        'Served media carries a version, so the browser never keeps an image from a file\'s old place.'
      ]
    },
    {
      version: '1.17.0',
      date: '2026-11-22',
      changes: [
        'Added Settings > Organise media files: moves every image and PDF into its person folder, creates missing folders, copies files linked to several people, and archives files no person uses.',
        'Added a Check media folder preview and an archive folder name, and pointed every GEDCOM file path at the file\'s new place when the tree is saved.',
        'Included the same organiser in the local helper and a terminal command (helpers/media-organise-cli.mjs) for folders the browser cannot write to.',
        'Left files already in their person\'s folder untouched, so running the check twice changes nothing.',
        'Excluded the archive folder and unlinked files it holds from the media library.'
      ]
    },
    {
      version: '1.16.2',
      date: '2026-11-20',
      changes: [
        'Kept the local media helper running while the browser is idle or the computer is asleep, so card and media preferences remain saveable.',
        'Made Exit Kinship Atlas close normally only after attempting to save preferences, with a confirmation option when the helper is unavailable.',
        'Limited the Media Library to 60 items per page to improve scrolling in large libraries, while keeping search and filters across all pages.',
        'Removed the idle Saved indicator from the top bar; Save to GEDCOM now appears only when there are changes to save.'
      ]
    },
    {
      version: '1.16.1',
      date: '2026-11-19',
      changes: [
        'Fixed offline MediaPipe face scanning in the packaged app and local helper by serving and installing the detector runtime, WASM files and face model.',
        'Scan Faces now rechecks the currently shown media list with progress feedback, ignores obsolete zero-face results, and opens a review before individually or bulk applying the Portrait label.',
        'Improved detection sensitivity and image resolution for small faces in historical portraits and group photographs.',
        'Fixed launcher-provided media files so face scanning uses the same readable local URL as the image preview.',
        'Reduced false face matches on written records and scans by requiring stronger detector confidence and rejecting weak page-edge detections.',
        'Added a face icon to Scan faces and Select all / Deselect all controls to the face results review, with readable enabled and disabled states.',
        'Profile card image review now finds attached Portrait media whose current hero is not a Portrait, then supports individual and bulk selection before updating.',
        'Changed hero images on person records, Relationship Map and Pedigree to square crops, and updated Reframe photo so the default square fills the full image width.'
      ]
    },
    {
      version: '1.16.0',
      date: '2026-11-14',
      changes: [
        'Replaced Search WikiTree with Search Public Records: one dialog that queries Open Archives, WikiTree, Europeana, Digital Public Library of America, Internet Archive and Find A Grave.',
        'Added Search All Sources, which runs every provider in parallel and streams results as each finishes.',
        'Per-service status shows Ready, Searching, Results found, No matching results found, or an error message; links open each original record in a new tab.',
        'Updated the Help, About privacy notes and README for the new services.'
      ]
    },
    {
      version: '1.15.0',
      date: '2026-11-13',
      changes: [
        'Added a View selector for Tree, Map, Pedigree, Reports and Media, including an ancestor pedigree chart.',
        'Added dark and light appearance controls and a tool to review and remove duplicate relationships.',
        'Updated the in-app Help and README with the available views and Settings options.'
      ]
    },
    {
      version: '1.14.1',
      date: '2026-11-08',
      changes: [
        'Made the duplicate-name warning when adding a relative bold and red so it is easier to notice.',
        'Fixed missing siblings in person records and the tree view when children share recorded parents across separate family records.',
        'Kept the selected person and partners together in the tree view, with siblings outside the couple on their relative\'s side rather than between them.'
      ]
    },
    {
      version: '1.14.0',
      date: '2026-11-08',
      changes: [
        'Added Naturalization as a life event type.',
        'Click Parent not identified in a person record to create a new parent or select an existing person for that family.'
      ]
    },
    {
      version: '1.13.0',
      date: '2026-11-07',
      changes: [
        'World Map now distinguishes father\'s side (blue), mother\'s side (pink), both sides (purple), the primary person and descendants (gold), and others (green), with colour swatches in the bottom legend and segmented mixed clusters.',
        'Added a family-tree icon beside the Bloodline only slider.',
        'Added icon sliders below Bloodline only for Mother\'s side, Father\'s side and Descendants. All start off; enabled groups combine and respect Directory filters.',
        'Alphabetized media classifications and added Religious as a life event type.'
      ]
    },
    {
      version: '1.12.0',
      date: '2026-11-06',
      changes: [
        'World Map highlights the primary person and blood relatives in purple, including mixed-group indicators and a legend. Unspecified parent relationships are presumed biological.',
        'Added a Bloodline only map slider switch, off by default, to hide people outside the primary person\'s bloodline.',
        'Removed the separate starred Home person option from person records, retaining primary-person controls and existing saved startup preferences.'
      ]
    },
    {
      version: '1.11.2',
      date: '2026-11-06',
      changes: [
        'Fixed a Directory rendering error introduced by the middle-name search change that prevented trees from opening.'
      ]
    },
    {
      version: '1.11.1',
      date: '2026-11-06',
      changes: [
        'Directory searches now match first and last names even when recorded middle names are omitted.'
      ]
    },
    {
      version: '1.11.0',
      date: '2026-11-06',
      changes: [
        'Life events can now link media already attached to the person, reusing the same file across multiple events without uploading it again.'
      ]
    },
    {
      version: '1.10.1',
      date: '2026-11-06',
      changes: [
        'Made the existing-person selection list taller and full-width so matching people are easier to read and select.'
      ]
    },
    {
      version: '1.10.0',
      date: '2026-11-06',
      changes: [
        'Add relative can now search and link existing GEDCOM people as parents or partners/spouses without creating duplicate people.'
      ]
    },
    {
      version: '1.9.3',
      date: '2026-11-06',
      changes: [
        'Date entry now clearly supports year-only or month-and-year dates alongside exact-date pickers, including new trees and relatives.'
      ]
    },
    {
      version: '1.9.2',
      date: '2026-11-06',
      changes: [
        'Failed update checks and incomplete setup now explain how to manually update the installation folder and provide the latest GitHub release link.'
      ]
    },
    {
      version: '1.9.1',
      date: '2026-11-06',
      changes: [
        'Person records now show the recorded birth country beside the hero image, and the death country when it differs.'
      ]
    },
    {
      version: '1.9.0',
      date: '2026-11-06',
      changes: [
        'Replaced browser file-writing updates with GitHub release checks and a portable-folder Windows installer distributed with checksums and Sigstore provenance.'
      ]
    },
    {
      version: '1.8.2',
      date: '2026-11-06',
      changes: [
        'Added an icon to Check for application updates and a subtle repeating family-tree background to the welcome page.'
      ]
    },
    {
      version: '1.8.1',
      date: '2026-11-06',
      changes: [
        'Resized the About window to use one scrollbar and keep its Close button at the top.'
      ]
    },
    {
      version: '1.8.0',
      date: '2026-11-06',
      changes: [
        'Added Settings > Check for application updates for installing published, numbered GitHub releases without changing GEDCOM files, media, defaults or image selections.'
      ]
    },
    {
      version: '1.7.2',
      date: '2026-11-06',
      changes: [
        'Replaced thirteen PNG country flags with Wikimedia Commons SVGs and documented their source and license terms.'
      ]
    },
    {
      version: '1.7.1',
      date: '2026-11-06',
      changes: [
        'The example folder path shown when asking for a media folder\'s location is now a general example rather than a specific drive.'
      ]
    },
    {
      version: '1.7.0',
      date: '2026-11-06',
      changes: [
        'Importing new GEDCOM records can now optionally merge extra details into people who are already in the tree (same first name, last name and birth date). The preview lists each match with the number of additional life events and other details; tick the people to merge. Only missing details are added, and where the file differs the tree\'s value is kept and shown.'
      ]
    },
    {
      version: '1.6.0',
      date: '2026-11-06',
      changes: [
        'The Help menu now has guides: Getting started; Opening & importing GEDCOM files; Exploring the family tree; Editing people & saving; Photos, documents & media; Map View, Reports & data checks; and Defaults & home person. Each opens in a help window with a topic list for moving between guides.'
      ]
    },
    {
      version: '1.5.0',
      date: '2026-11-06',
      changes: [
        'The Kinship Atlas logo pulses and turns 45 degrees each time a different person is selected. Motion is turned off when the device is set to reduce motion.'
      ]
    },
    {
      version: '1.4.2',
      date: '2026-11-06',
      changes: [
        'The Welcome page button "View Home Person Relationship Map" is now labelled "Go to Home/Default Person in Tree".'
      ]
    },
    {
      version: '1.4.1',
      date: '2026-11-06',
      changes: [
        'The GEDCOM file name in the top bar can be clicked to open Update defaults.',
        'Settings > Update defaults and Settings > Select/Change media folder now have icons.'
      ]
    },
    {
      version: '1.4.0',
      date: '2026-11-06',
      changes: [
        'The Welcome page art is now animated: the family network turns slowly, its orbits spin, and the nodes and lines gently pulse. Motion is turned off when the device is set to reduce motion.'
      ]
    },
    {
      version: '1.3.1',
      date: '2026-11-06',
      changes: [
        'Versions now have three parts (MAJOR.MINOR.PATCH), so small fixes get their own number; earlier versions are shown as 1.0.0 to 1.3.0.',
        'The Reports death country count now includes only people with a recorded death date, leaving out anyone who may be living.'
      ]
    },
    {
      version: '1.3.0',
      date: '2026-11-06',
      changes: [
        'Reports shows how many people have or do not have a birth country, and a death country, separating places with no recognised country from places that are not recorded.'
      ]
    },
    {
      version: '1.2.0',
      date: '2026-11-06',
      changes: [
        'Show siblings is now on by default in the relationship map.'
      ]
    },
    {
      version: '1.1.0',
      date: '2026-11-06',
      changes: [
        'Added Help > About Kinship Atlas, showing the app version and this version history.',
        'The Welcome page links to the Home Person Relationship Map when a primary person is set, and its guidance text is larger.',
        'Added Settings > People without a birth country, to list, edit, and save birth locations that do not identify a country.',
        'Added optional GeoNames country suggestions for those birth locations, with a button to accept each suggestion before saving.',
        'Fixed: photos and PDFs added with "Add photo or PDF" now appear straight away, with the media list expanded and the new files highlighted.',
        'Fixed: a new upload with the same name as a file in a media subfolder now shows without refreshing the tab.'
      ]
    },
    {
      version: '1.0.0',
      date: '2026-11-03',
      changes: [
        'First recorded version: the relationship map, Map View, Reports, Media library, GEDCOM editing and saving, and the local helper and launcher, as they stood on 3 November 2026. Earlier changes were not versioned.'
      ]
    }
  ]
};
