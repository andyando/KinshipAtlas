# ExampleFamily2 Ancestry Research

A private, evidence-led workspace for documenting family history. No family facts have been pre-filled. The existing family archive lives at `G:\Family`; work with it in place and do not duplicate or move its contents.

## Start here

1. Read [Privacy](PRIVACY.md) and [Research standards](RESEARCH_STANDARDS.md).
2. Treat `G:\Family` as the canonical archive. Save newly authored research notes and reports under `G:\Family\08_Research` by default; use `01_People`, `04_Records`, or other existing folders when the requested output belongs there.
3. Use a template from `templates/` when creating a person profile, source record, research question, or research log. Write the completed file to the appropriate folder in `G:\Family` unless asked otherwise.
4. Give each source a stable ID (for example, `S-0001`) and cite that ID wherever its evidence is discussed.
5. Keep the claim, evidence, reasoning, confidence, conflicts, and next steps distinct. Record unsuccessful searches as well as useful results.

## Workspace map

- `templates/`: blank, reusable research forms; keep them free of personal data.
- `G:\Family`: existing local archive, used in place and outside this workspace's Git boundary.
- `private/`: optional local staging area; ignored by Git. Prefer the canonical archive for completed work.
- `PRIVACY.md`: handling rules, especially for living relatives.
- `RESEARCH_STANDARDS.md`: evidence, citation, and confidence conventions.
- `.github/copilot-instructions.md`: rules for AI-assisted work in this workspace.

## Local Tree App

Open [Kinship Atlas](tree-app/index.html) directly in a browser; no server or installation is required. Choose **Open GEDCOM** and select the GEDCOM export from RootsMagic. **Link media** lets you select an existing folder or create a sibling `<GEDCOM name>_media` folder inside a parent folder you choose. The app matches GEDCOM file references to files in that folder and displays the primary image on each person card. Use **Media** or **Settings > Media library** to review media referenced anywhere in the GEDCOM, preview files, classify them, see linked people and primary-card selections, choose another linked image as a card image, or permanently delete a file and its GEDCOM links. Missing files are listed but cannot be previewed or deleted until found in a linked media folder.

**Reports > Most popular occupations** uses 27 controlled categories and counts each person once per category. These are report-only keyword inferences: original GEDCOM wording is preserved, a standard occupation is derived, and a category is assigned. Hover over a bar to review **original description -> standard occupation**. Specific roles take priority: Bank Clerk is Finance, Merchants Clerk is Clerical, Marine Engineer is Engineering, Printing Director is Printing, and Commercial Traveller is Sales. Text after the first comma is treated as supplementary detail rather than matched as an occupation. Laborer/Labourer spellings are combined. Unmapped nonblank entries go to **Unknown / Miscellaneous**, not assumed to be non-occupations. **Spinster** is grouped under Domestic / Unpaid as requested but remains a recorded status, not proof of an occupation. Multiple categories per person are possible, so chart totals may exceed the number of people. The top ten appear initially; **Show all** expands the list, and printed reports include every populated category.

The categories are Agriculture & Farming; Engineering & Technical; Education & Academia; Healthcare & Medical; Science & Research; Government & Public Service; Law & Judiciary; Finance & Banking; Clerical & Administration; Printing & Publishing; Construction & Building Trades; Manufacturing & Industrial; Mining & Resources; Transport & Railways; Maritime & Shipping; Retail & Commerce; Merchants, Import & Export; Hospitality & Tourism; Sales & Business Development; Management & Executive; Trades & Craftsmanship; Protective Services; Arts, Music & Media; Labouring & General Work; Religious Occupations; Domestic / Unpaid; and Unknown / Miscellaneous.

Use the directory’s birth/death country selectors, **Occupation Type** selector, and year-range sliders to filter people. Occupation Type uses the same 27 inferred categories as Reports and matches anyone with at least one occupation entry in the chosen category; it combines with name, surname, country, and year filters. **All occupation types** removes that restriction. Unknown / Miscellaneous matches unmapped nonblank occupation entries, not people without occupation entries. Results are grouped by surname; expand or collapse each surname to browse its people. Country and year options are derived from recognized country names and dates present in the loaded GEDCOM.

**Settings > People without a birth country** lists everyone whose birth place is blank or does not contain a recognized country name, using the same matching as the directory's birth country selector. Type a new or corrected birth location for one or more people; each row previews the detected country as you type. **Save changes** writes the edited birth places to the GEDCOM (adding a birth event when none exists) and refreshes the list, so only people still without a recognized country remain. Filter the list by name or place, or click a name to close the list and open that person. Unsaved edits prompt before the list is closed.

Within that list, **Suggest countries with GeoNames** looks up each existing birth location on [GeoNames](https://www.geonames.org/) and offers up to three countries to append (United Kingdom results are shown as England, Scotland, Wales or Northern Ireland). It needs a free GeoNames account with free web services enabled on the account's "Manage account" page; the username is remembered in this browser only. The lookup is off until you tick the consent box each time the list is opened, and it sends only the birth-location text over HTTPS, without names, dates, or other details. GeoNames uses modern country names, so check historical places before accepting. Clicking a suggestion fills in the field as an unsaved edit; nothing is written to the GEDCOM until **Save changes**.

**Help > About Kinship Atlas** shows the app's version and version history. Versions are recorded in [tree-app/version.js](tree-app/version.js) as `MAJOR.MINOR`, newest first. For each release, add a new entry at the top with its date and a plain-language list of changes. Increase MINOR for new features and fixes, or increase MAJOR and reset MINOR to 0 for large or incompatible changes. `node --test tree-app/tests/*.test.js` checks that entries are well formed and in order. When copying the app to another folder, include `version.js` with `index.html`, `app.js`, and `styles.css`.

Set a primary person in their details to enable **Home Person**, which always returns to that person in Relationship View, including from Map View, Reports, or the Media library. Relationship cards wrap full names on a separate row so photos and country flags do not truncate them.

Child-to-grandchild connector lines are hidden when the grandchildren occupy multiple rows, keeping large families readable. The lines return when the grandchildren fit on one row.

Enable **Show siblings** above the Relationship map to include the selected person's recorded siblings alongside them and their partners. Sibling cards are labelled and can be clicked to recenter the map; the children and grandchildren remain those of the selected person. The option starts off and applies as you browse people until you turn it off or use **Start Again**.

When the selected person has no recorded children, the Relationship map includes their recorded great-grandparents as an additional ancestor row. Each couple is stacked with the recorded wife above the husband and one connector from the pair to each grandparent child; a lone recorded parent is shown without an empty placeholder. People with children keep the usual grandparents-to-grandchildren layout.

From the start page, choose **Create new GEDCOM** to enter a first person and optional birth details. Kinship Atlas creates a one-person starter, asks where to save it when the browser supports a save picker (otherwise it downloads the file), and opens the new tree in the app.

In a person’s details, choose **Edit person details** to update the displayed name, sex, birth/death dates, and birth/death locations, or **Edit GEDCOM fields** to edit every field line in that individual record, including custom tags, by level, tag, and value. Enter dates in GEDCOM format (for example, `12 MAR 1883` or `ABT 1883`), or use the calendar picker for an exact date. **Add field** inserts another GEDCOM field; **Save changes** applies the edit to the current tree and **Cancel** discards it. **Add relative** creates a new person linked as a parent, child, sibling, or partner, with duplicate-name confirmation when needed. Use **Save GEDCOM** to write the edited records to a file; unrelated records and tags are preserved.

The app does not upload or modify the selected GEDCOM unless you explicitly save edits with **Save GEDCOM**. To restore the current tree across refresh or browser back/forward, its GEDCOM text, unsaved state, and supported media-folder handle are cached in this browser tab’s IndexedDB. **Clear** deletes that active session; it does not delete media files or per-tree image/link preferences. **Link media** can select an existing folder or create a sibling `<GEDCOM name>_media` folder inside a parent folder you choose. In a person’s details, add photos or PDFs to the selected folder; the app writes them there with collision-safe filenames. Use the trash icon on a media item to unlink it from that person; the file itself remains in the folder. Card-image choices, added-media links, and media classifications are saved in browser storage keyed to the GEDCOM contents. When using the local helper, those preferences are also mirrored to `kinship-selections.json` beside the app so they can travel with a copied app folder; the file stores person IDs/names, media paths, and classifications, not GEDCOM text or media contents. If browser permission for a restored folder is no longer granted, select it again. Use the directory search or click a person/relationship to recenter the map; recorded life events, places, occupations, partners, parents, siblings, children, and linked media appear in the detail panel. The view reflects GEDCOM entries and is not an independent verification of them.

The helper's selections file is read directly into memory rather than copied wholesale into browser storage, so a full browser quota does not prevent saved preferences from loading. Saving GEDCOM edits moves the current preferences to the new content key instead of duplicating them for every revision. Helper read/write failures are reported, an unreadable selections file is not overwritten, and **Exit Kinship Atlas** waits for pending preference saves. Keep `kinship-selections.json` with the app when copying it; do not delete browser storage to troubleshoot unless this file has been backed up.

Country flags use locally stored SVGs from [flag-icons](https://github.com/lipis/flag-icons), released under the MIT license included in `tree-app/flags/LICENSE`; the app makes no remote requests to render them.

For a person with recorded death details, **Search WikiTree** sends available first name, last name, birth year, death year, and birth and death countries to WikiTree. Review those details and check the consent box first. When Kinship Atlas is opened as a local file, it submits the search to WikiTree in a new tab to avoid browser restrictions on API requests from local files; a fallback link remains available if the new tab is blocked. When the WikiTree API is available, matches appear in the dialog with links to profiles. This is an external disclosure, so review the details before searching.

## Suggested private folders

The archive already has folders for people, records, photos, DNA, research, and processed material. Keep its existing organization; do not create a parallel archive under `private/` unless requested.

## Important limitation

Git ignore rules reduce accidental commits within this workspace; they do not apply to `G:\Family`, encrypt files, prevent cloud sync, or secure backups. Review sync and backup settings and use encrypted storage for sensitive material. Do not publish the workspace or archive contents without reviewing every file and export.
