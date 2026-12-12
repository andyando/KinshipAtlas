# Kinship Atlas

Kinship Atlas is a private, local family-tree viewer and editor for GEDCOM files. It runs in your web browser on your own device: your GEDCOM file and media are read from folders you choose and are never uploaded. The repository also includes an evidence-led research workspace (templates, research standards and privacy rules) for documenting family history.

No family data is included in this repository. Version history is shown in the app under **Help > About Kinship Atlas** and recorded in [tree-app/version.js](tree-app/version.js).

## Install

Kinship Atlas does not need installing system-wide and can live in any folder you choose: a local drive, a synced folder, or a USB stick. All of its paths are relative to its own folder.

1. Copy the `tree-app` folder to the location you want, and rename it if you like.
2. Keep the packaged application files together in that folder, including `index.html`, `app.js`, `release-check.js`, `map.js`, `public-records.js`, `styles.css`, `version.js`, `favicon.svg`, `data/`, `flags/`, `helpers/`, face-detection assets and `launcher/kinship-atlas.ico`, plus `Kinship Atlas.exe` on Windows. Maintainer/source layout is documented in [tree-app/docs/PROJECT-STRUCTURE.md](tree-app/docs/PROJECT-STRUCTURE.md); runtime entry files stay at the app-folder root for portable installs.
3. Keep your GEDCOM file and media folder wherever suits you. They do not need to be inside the app folder unless you use the optional `Primary GEDCOM` and `Primary Media Library` folders described below.

Requirements:

- A current browser. Edge and Chrome can write edits straight back to the GEDCOM file and media folder you open. Browsers without local folder access, such as Brave or Firefox, ask where to save or download a copy, unless the app is run through the launcher or the Node.js helper.
- Optional: Windows, for `Kinship Atlas.exe`. Optional: [Node.js](https://nodejs.org/), for `server.js` and the tests.

## Run

Choose one of these:

- **Open `index.html` directly** in a browser. Choose **Open GEDCOM** and select a GEDCOM export (for example from RootsMagic), or **Create new GEDCOM** to start a new tree.
- **Windows launcher: `Kinship Atlas.exe`.** Beside the program, you can optionally add a `Primary GEDCOM` folder (the first `.ged` file in it opens automatically) and a `Primary Media Library` folder containing one media folder (for example `<GEDCOM name>_media`). At start-up the launcher writes `primary-data.js` from these folders. If a media folder is present, it starts a local helper on `127.0.0.1` (ports 8765–8769), which can add and delete media, save the GEDCOM (keeping the previous version in `Primary GEDCOM\Backups`) and save preferences; otherwise it just opens `index.html`. Use **Settings > Exit Kinship Atlas** to stop the helper.
- **Node.js helper:** run `node server.js "<media folder>" [port]` from the app folder, then open `http://127.0.0.1:8765/` (or the port you chose). This is useful for browsers without folder-write access, such as Brave.

To open the same tree every time, use **Settings > Update defaults** to choose a default GEDCOM, media folder and home person. They are saved in `kinship-defaults.json` beside the app.

### Updating the application

Choose **Settings > Check for application updates** in any current browser. The checker contacts public GitHub Releases but never writes local application files or executes downloads. A newer release must have a numbered version history, a Windows installer, its Sigstore bundle and `SHA256SUMS`. The menu opens the release page; installation is a separate, user-approved step.

Download `KinshipAtlas-Setup-VERSION.exe`, its `.exe.bundle.json` and `SHA256SUMS` from the same release. Verify the SHA-256 checksum and Sigstore provenance before running setup. Checksums alone are not publisher authentication. With [cosign](https://docs.sigstore.dev/cosign/system_config/installation/) installed, verification for version 1.9.0 is:

```powershell
$file = 'KinshipAtlas-Setup-1.9.0.exe'
$expected = (Get-Content .\SHA256SUMS | Where-Object { $_ -match ('  ' + [regex]::Escape($file) + '$') })
if (@($expected).Count -ne 1) { throw 'Missing or duplicate installer checksum.' }
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $file).Hash.ToLower() -ne $expected.Substring(0, 64)) { throw 'Checksum mismatch.' }
cosign verify-blob --bundle "$file.bundle.json" --certificate-identity 'https://github.com/andyando/KinshipAtlas/.github/workflows/release-installer.yml@refs/tags/v1.9.0' --certificate-oidc-issuer 'https://token.actions.githubusercontent.com' $file
if ($LASTEXITCODE -ne 0) { throw 'Provenance verification failed. Do not run setup.' }
```

Change the version in both the filename and expected certificate identity for later releases; do not use a wildcard signer identity. A bundle previously generated for `Kinship Atlas.exe` does not authenticate this installer. **Sigstore is not Windows Authenticode signing**: Windows may show an unknown publisher and antivirus acceptance is not guaranteed. Keep protection enabled and investigate detections rather than adding exclusions.

Back up the installed folder, save GEDCOM edits, use **Settings > Exit Kinship Atlas**, and close its tabs before running setup. Choose the existing folder containing `index.html` (not its parent, GEDCOM or media folder), or an empty folder for a new copy. Setup requires no administrator access, creates no uninstaller or shortcuts, and replaces only its explicitly packaged app files, including the launcher. It does not delete obsolete files or package GEDCOMs, media, `primary-data.js`, defaults or selections. Keep personal media outside reserved application asset folders (`flags`, `data`, `launcher`); custom files colliding with packaged app filenames would be replaced. Setup rejects junction/symlink destination folders and unallocated installed versions or downgrades. Reopen the app afterwards.

The old browser updater was quarantined by Defender. Do not restore it to migrate: obtain the new verified installer directly from GitHub Releases. Existing releases without installer assets cannot be installed by this new menu.

If a check fails, the app keeps the error and a latest-release download link visible. The browser cannot observe the separate installer's outcome. Incomplete setup displays manual-update guidance (silent setup records it in its log when logging is enabled). Download the verified release from https://github.com/andyando/KinshipAtlas/releases/latest and apply application files to your existing folder containing `index.html`; preserve GEDCOM, media, `primary-data.js`, defaults and selections. Never bypass an antivirus warning to complete an update.

### Building and publishing a portable installer

Install Inno Setup 6, then run `.\tree-app\installer\build-installer.ps1` from the repository root. The build rebuilds the launcher and packages a fixed runtime list plus tracked flag SVGs; it never sweeps local media or preferences. Output goes to ignored `dist/`. A local build is unsigned until signed separately; changing any executable after signing invalidates its bundle.

Run `node tree-app/installer/build-linux-installers.js` to build the Linux x86-64 `.run` and Debian/Ubuntu `amd64` `.deb` packages. It downloads the pinned official Node.js 22.23.5 runtime, checks its published SHA-256, includes its license and caches the archive under ignored `dist/cache/`. Node.js and `tar` are required on the build machine; recipients do not need Node.js. Both platforms share the explicit runtime allowlist, including `public-records.js` and `data/historical-gazetteer.js`. `dist/SHA256SUMS` covers the current version's available installers, not older files left in `dist/`.

### Linux installation and upgrades

Save edits and exit the running app before upgrading. Back up the existing folder. Use a current browser; Chrome/Chromium supports the app's file-picker saving workflow. Linux uses the Node helper for media and preferences; choose your GEDCOM with **Open GEDCOM** after launch.

- **Portable installer:** run `sh KinshipAtlas-Setup-1.29.0-linux-x64.run` and enter an empty new folder or the existing app folder containing `index.html`. For an explicit path, run `sh KinshipAtlas-Setup-1.29.0-linux-x64.run --target "/existing/Kinship Atlas"`. No administrator access is needed. Start `"your app folder/Start Kinship Atlas.sh"`; add `--media-dir "/your/media/folder"` if needed. The default is `Primary Media Library`, or its sole subfolder. The helper prints its local address if `xdg-open` cannot open the browser.
- **Debian/Ubuntu:** use `sudo apt install ./KinshipAtlas-1.29.0-linux-amd64.deb`. The package installs a launcher under `/usr`, not user data. Start **Kinship Atlas** from the application menu, or run `kinship-atlas --install-dir "/existing/Kinship Atlas"`. The first interactive launch asks for the writable app folder and remembers it under `${XDG_CONFIG_HOME:-$HOME/.config}/kinship-atlas/install-dir`. Subsequent launches use that folder and apply a newer packaged build there. Different users keep separate folder choices. Removing the `.deb` does not remove these app/data folders.

Both Linux formats replace only allowlisted application files. They never package or overwrite `kinship-selections.json`, `kinship-defaults.json`, `primary-data.js`, GEDCOMs or media; unknown custom files remain in place. They reject symbolic-link destinations, non-app nonempty folders and versions outside the release history. The portable updater stages replacements and restores previous app files if a replacement fails. Linux x86-64 requires glibc 2.28 or newer, libstdc++ and libgcc; `xdg-utils` is recommended for opening the browser. ARM and musl-only distributions are not supported by these packages.

Installer tests use made-up data: `node --test tree-app/tests/installer-files.test.js tree-app/tests/releases.test.js`, and `.\tree-app\tests\installer.test.ps1 -Installer ".\dist\KinshipAtlas-Setup-1.29.0.exe"`. In a **disposable Linux environment**, set `KINSHIP_LINUX_RUN` and optionally `KINSHIP_LINUX_DEB` to absolute installer paths, then run `node --test tree-app/tests/linux-installer.test.cjs`. The Debian test installs the package into that environment's `/usr`; do not run it on a live installation.

### Publishing verified installers

The public source contains fictional examples only. Keep real GEDCOMs, bootstrap files, preferences, media, local snapshots and QA screenshots out of Git. The Windows launcher is generated by `tree-app/launcher/build-launcher.ps1` and is no longer tracked.

DPLA and Europeana relay searches on Windows require your own `KINSHIP_DPLA_API_KEY` and `KINSHIP_EUROPEANA_API_KEY` environment variables, respectively. Configure them locally before starting the launcher; do not put credentials in source, frontend files or installer packages. A missing key produces an explicit configuration error. Previously published credentials must be revoked or rotated with their providers; removing them from Git does not revoke them.

For automated signing, commit the changes and push a new tag such as `v1.29.0` matching the top entry in `version.js`. The **Build portable installers** GitHub Actions workflow runs tests, builds all three installers, signs each using Sigstore's GitHub OIDC identity, verifies the bundles, and attaches installers, bundles and checksums to a **draft** release. A separate Linux job tests the downloaded `.run` and `.deb`, including preference preservation and the remembered app folder. It requires repository Actions and workflow token write access; no personal signing token is embedded. Wait for **both jobs** to succeed, inspect results and scan/test the installers before publishing the draft as a stable release. Do not publish first or reuse an immutable release: assets must be attached before publication. The workflow never uploads the family archive, the Node download cache or the locally created launcher signing bundle.

If uploading fails because a release is already published/immutable, rerunning that tag cannot add assets. Commit the fix and use a new version/tag matching `version.js`, wait for the workflow to attach all assets to its draft, then publish. The workflow retains available build files under **Artifacts > portable-installer** even when release upload fails; verify signing succeeded before using those files.

## Using the app

### Timeline View

Choose **Change View > Timeline View** to replace the central canvas without losing the selected person, directory or person record. It combines recorded personal events, shared marriage/divorce events, family milestones (including half-siblings), explicitly approved historical links and the same relevant historical events as Life Events. Historical context remains interpretation, never a GEDCOM fact. Relevant matches remain suggestions; hidden and rejected links are excluded. **Approved Historical Events Only** and timeline-generated biographies still exclude all suggestions.

Filter by event category or family relationship. Sibling wedding entries include the recorded spouse or partner; details link to both people and show when a partner is not recorded. Select a row for recorded dates, notes, sources, linked media and related people, or historical significance, approval status, commentary, citations and theme tags. Zoom and 5/10/20/50-year scales change the visible period; jumps locate recorded milestones or the present year without inventing events. Entire Lifetime includes family milestones outside the person's lifespan and an undated group. Original uncertain dates are preserved; year windows include possible range overlap.

**Generate Biography From Timeline** reuses Biography Builder, starting in Detailed style with the full chronology rather than the current filters/page. It keeps only approved historical context across style changes, preserves researcher-selected periods and uses source-checked possible lifetime overlap for automatic section placement. The ordinary Biography Builder still supports its existing labelled suggestions in Detailed style. Historical themes are the linked event's existing tags/impact metadata, not a new theme-management system.

Timeline models reference existing records and use the shared family index, per-person/category/year indexes, bounded caches and 100-row pages. Research rows have a reserved category for future integration; journal entries, hypotheses and tasks are not automatically inserted. The lifetime historical summary requires usable birth/death bounds and checked, undisputed historical dates; approved links remain available in the main timeline even when that summary cannot establish overlap.

Focused validation: `node --test tree-app/tests/timeline.test.js tree-app/tests/biography-builder.test.js`, and `node --test tree-app/tools/qa/timeline.browser.test.cjs`. Browser QA uses fabricated data and blocks external requests. Large-tree thresholds measure timeline preprocessing and cached lookups, not the entire application's directory rendering.

### Shared Family Events

Use the icon-labelled **Add Family Event** button in a person record, or **Settings > Administration > Family Events**, to create one shared record rather than duplicating GEDCOM life events. Record its title, category, date range, place, description and primary person's role/comments. Search/select people by name, with recorded birth/death details to distinguish matches; no person IDs need to be entered. Dates may be a year, year/month or full date.

Choose existing sources by title or enter a **New source title**. New GEDCOM source records are created only when the event is confirmed and saved; cancelling does not create sources or personal facts. **Choose existing attachment** searches the linked media folder by filename. **Add attachments** stages supported photos, PDFs and documents for upload on Save. New files are copied to the selected writable media folder using the existing file-storage helper; existing files stay in place. Removing an attachment/source link does not delete its file/source record. Family and Historical Event detail popups use 184 px square image thumbnails (a 300% increase from 46 px), shrinking to fit narrow containers. Life Events and other views retain the original 46 px thumbnails. Family Event details hide the internal ID and offer a location map button using your selected map provider. Life Events cards show the title, dates and location with a map button, without participant-status or primary-person summary text. In the attachment picker, choose an attached or newly uploaded image as the **primary card image** for all linked people, or choose **No primary card image**. Removing the chosen attachment link clears the card image without deleting the file. Historical Event editors offer the same attachment controls, including a **primary card image** shown on the historical event card in the Life Events of people the event is shown for, and their detail popup displays linked media. Historical Event detail popups open scrolled to the top and have a ✕ close button in the top right. Family Event details omit the Participants count and the Created and Modified dates. In Historical Events administration, each event's **View** panel lists its linked sources with their citations: **Edit source details** changes a shared source, **Edit citation** changes checked fields and conflicting evidence, and **Link a source** cites an existing source or creates a new one in the same form. Sources not cited by any event are listed under **Unlinked sources** for editing or deletion.

Select parents, partners, siblings (including half-siblings), children, grandchildren or **All Descendants**, with optional manual inclusions/exclusions. Descendants have no generation limit, and cycles/shared ancestry do not duplicate participants. **Preview participants**, review counts and roles, then explicitly confirm before saving. Rule or primary-person changes invalidate confirmation. Previews display the first 100 names; the confirmed snapshot contains all selected people. Refreshing an existing event shows additions/removals before confirmation. New relatives are never silently added.

Automatic relative/descendant links are **Associated**, not proof they participated or inherited an influence. Manage each link's role, participation status and notes through **Participants / Linked People**. The primary person cannot be removed; changing their link role updates the shared primary-role metadata. Deleting an event removes only that shared record and its links, not people, GEDCOM events, source records or media.

Shared references appear only within the person record's Life Events section (not a separate Family Events section), Timeline (including **Family Events Only** and **Show Family Events**), and the existing Biography Builder's appropriate sections. Pre-birth associations explicitly disclaim personal participation/inherited influence. Sources and media remain attached references. Family/Timeline/Research/Family Narrative/Ancestor report views are private, chronological Family Event supplements; they do not replace the general report or biography systems. **Tree Maintenance > Family Event Analysis** shows category/decade counts, linked people, missing sources, average/largest participant groups and unavailable references.

Records are stored once per GEDCOM filename in private selections storage, with compact participant links and cached relationship/person indexes. **Export Family Events** creates a private JSON backup; **Import** requires review/confirmation, rejects conflicting event IDs atomically and never overwrites existing records or matches/remaps person IDs. Import only into the intended tree; unavailable references are retained and labelled unavailable, without exposing technical IDs. GEDCOM exports do not contain these separate records, so keep a private Family Events backup.

Participant, Administration, report and Timeline lists use 100-row pages; Life Events shows up to 100 shared references with a link to the full report. A synthetic 100,000-person, 100,000-generation chain fits in approximately 1.42 MB and uses iterative expansion and indexed reads. The existing local helper has a **5 MB total selections payload limit**: several large snapshots or other stored research can exceed it, and saves then report an error without replacing existing records. This benchmark does not measure whole-app directory rendering.

Focused verification: `node --test tree-app/tests/family-events.test.js tree-app/tests/biography-builder.test.js tree-app/tests/timeline.test.js tree-app/tools/qa/timeline.browser.test.cjs`. Browser QA uses fabricated data and blocks external requests.

### Opening, creating and importing trees

From the start page, choose **Create new GEDCOM** to enter a first person and optional birth details. Kinship Atlas creates a one-person starter, asks where to save it when the browser supports a save picker (otherwise it downloads the file), and opens the new tree in the app.

**Settings > Tree Maintenance > GEDCOM Maintenance > Import New GEDCOM records > Choose GEDCOM** previews people from another GEDCOM who are related to the open tree. Unambiguous exact first-name, surname and birth-date matches reuse existing people, including equivalent standard full-date formats. Identical or similar/sounds-like names with the same birth year require review; About and Abt. do not change the stated year, but original dates remain visible. Choose an existing person, import as a separate person, or skip each possible match. Import stays disabled until every possible match has a choice, and only new people related through those choices are added. Name/year similarity is a suggestion, not proof of identity. You can optionally merge missing life events, places, sources, notes and media into each matched person; this is separately chosen, only adds missing details, and keeps the tree's value wherever the file differs. See **Help > Opening & importing GEDCOM files** for details.

### Exploring the family tree

Use the directory search or click a person/relationship to recenter the map; recorded life events, places, occupations, partners, parents, siblings, children, and linked media appear in the detail panel. The view reflects GEDCOM entries and is not an independent verification of them.

Set a primary person in their details to enable **Home Person**, which always returns to that person in Relationship View, including from Map View, Reports, or the Media library. Relationship cards wrap full names on a separate row so photos and country flags do not truncate them.

Enable **Show siblings** above the Relationship map to include the selected person's recorded siblings alongside them and their partners. Sibling cards are labelled and can be clicked to recenter the map; the children and grandchildren remain those of the selected person. The option starts off and applies as you browse people until you turn it on; **Start Again** turns it back off.

When the selected person has no recorded children, the Relationship map includes their recorded great-grandparents as an additional ancestor row. Each couple is stacked with the recorded wife above the husband and one connector from the pair to each grandparent child; a lone recorded parent is shown without an empty placeholder. People with children keep the usual grandparents-to-grandchildren layout.

Child-to-grandchild connector lines are hidden when the grandchildren occupy multiple rows, keeping large families readable. The lines return when the grandchildren fit on one row.

Use the directory’s birth/death country selectors, **Occupation Type** selector, and year-range sliders to filter people. Occupation Type uses the same 27 inferred categories as Reports and matches anyone with at least one occupation entry in the chosen category; it combines with name, surname, country, and year filters. **All occupation types** removes that restriction. Unknown / Miscellaneous matches unmapped nonblank occupation entries, not people without occupation entries. Results are grouped by surname; expand or collapse each surname to browse its people. Country and year options are derived from recognized country names and dates present in the loaded GEDCOM.

### Display views and settings

Use the **View** selector in the top bar to switch among:

- **Tree View:** the interactive relationship map around the selected person, with the directory and person record alongside it.
- **Map View:** a world map of people with recognized recorded places. Click a pin to open that person; when a primary person is set, use the map filters to focus on their bloodline, either parent's side, or descendants.
- **Pedigree View:** the selected person and up to four generations of recorded ancestors. Click an ancestor to follow that line; zoom the chart or print it on A4.
- **Reports:** tree statistics, media coverage, country counts and occupation summaries; reports can be printed.
- **Media:** the library of files linked in the GEDCOM.
- **Favourites:** browse favourite people, notable life events, saved historic events and saved family events in separate tabs. Add or remove people from their person record and save or remove Historical and Family Events from their detail windows. Event favourites are private selections scoped to the current GEDCOM filename; notable life events are marked in their life-event editor. Family Event images open in an attachment viewer with previous/next navigation and an option to open the current image in a new tab.
- **Research Centre:** a research management workspace rather than a list of people. It opens on a dashboard of grouped **Research Opportunities** (missing birth and death events and places, marriages, parents, children, sources, media, profile images, occupations, biographies, residence, burial, immigration, naturalisation, census, military, probate and obituaries) with counts only; click a category to see the people it affects, one page at a time. The dashboard also shows the backlog summary, tree-wide statistics and **What should I research next?**, the highest queue scores. Further tabs are **Opportunities**, **Backlog**, **Research Board** (a kanban of Backlog, In Progress, Waiting, Brick Wall and Completed where each card is a person), **Brick Walls**, **Sources**, **Workspace** and **Completed**.

### Research Centre

Every person has two scores. The **Research Score** (0-100) measures profile completeness from centrally weighted criteria: birth and death events (15% each), marriage (10%), parents (10%), children (5%), birth and death places (5% each), attached sources (10%), attached media (5%), a primary profile image (5%), a biography (5%), occupation (3%) and residence (3%), with 4% reserved for completed research tasks. It is drawn as a circular ring coloured in bands: red to 25%, orange to 50%, yellow to 75%, light green to 90%, green above. The **Research Queue Score** (0-100) measures priority from a low research score, favourite status, brick-wall status, missing birth, death, parents, sources, profile image or biography, open tasks, a high priority flag, recent activity and backlog status, and comes with a recommendation such as **Research Immediately**.

**Add To Research Backlog** on any person record (beside **Set as Primary Person** and **Add to Favourites**) starts a research record: the date and both scores are captured and suggested tasks are offered. The button then reads **Remove From Research Backlog**. A research record stores the person's GEDCOM id only; notes, tasks, status, priority, brick-wall flag, strategy and history live beside it and are saved with the tree. The **Workspace** tab shows a person's scores, missing information, tasks, notes, suggested sources and pre-filled research links, and its activity timeline. The **Missing Information** cards sit below the notes and auto-fit to the window width, one card per gap, each naming the record that would fill it and offering **Add Task**; a task added that way carries the gap and the action in its wording. The Research Score also appears on the person record beside the GEDCOM id; clicking it opens that person's workspace (or, for someone not yet in the backlog, their preview with the add action).

Sources come from `data/research-sources.js`, a data-only catalogue (FamilySearch, Ancestry, Find a Grave, Trove, Ryerson Index, the Australian state BDM registries, GRO, FreeBMD, Findmypast, ScotlandsPeople, IrishGenealogy, Archion, Matricula, CompGen, Geneteka, Szukaj w Archiwach, NARA, Library and Archives Canada, Geneanet, WieWasWie, Europeana, DPLA, Internet Archive, Google Books, the Library of Congress, Open Archives and WikiTree). Recommendations are matched on the person's recorded country and the missing record type, and search links are filled in from their name, years and places. Add, disable or re-prioritise sources in the **Sources** tab without changing any code.

### Administration, event types and media classification

**Settings > Administration** collects the configuration that describes how the app works rather than what is in the tree. It has three sections: **Keyword Classification Rules**, **Historic City Names List** and **Change Media Folder**. The last two used to be Settings entries of their own and now live here; the tools themselves are unchanged.

**Keyword Classification Rules** is a configurable dictionary that maps a keyword or phrase to a media classification. Each rule has a keyword, a target classification, a priority, an Enabled switch and a description. Rules can be added, edited, deleted, disabled, and imported or exported as JSON. A rule can only target a classification the Media Library already knows. Matching is whole-word and case-insensitive, so "medal" does not match "medallion"; when several rules match, the highest priority wins and the longer keyword breaks a tie.

**Settings > Tree Maintenance > Find Media/Attachment Classifications** uses those rules. For each attachment it reads the titles, authors and text of the sources recorded against the events (and the person) that cite the file, proposes a classification, and shows the current classification, the suggestion, the matched keyword, the reason and the source name. Every match starts selected; rows can be unticked or re-pointed at a different classification, then **Update Selected Matches** or **Update All Matches** applies them. **Undo Last Update** restores the previous values for the whole batch.

### Living people and research scoring

A person is treated as **potentially living** when no death is recorded and their birth year is within 90 years of the current year. For those people the death criteria (death event and death location) are removed from the Research Score's denominator and the remaining criteria are re-normalised, so a well-documented living person can reach 100% instead of being capped by an absent death. Death, burial, probate and obituary opportunities and tasks are suppressed for them, and they are not pushed up the Research Queue Score for having no death record. A person with no birth year is not assumed living.

**Naturalisation** is only suggested when the recorded birth country and death country both exist and differ. It is an optional opportunity and does not contribute to the Research Score.

### Life events

**Travel** records a date, free-text **Place of departure**, **Place of arrival** and **Details**, with the usual sources and attachments. It is saved as `EVEN` with `TYPE Travel`, arrival in `2 PLAC`, departure in `2 _DEPARTURE` and details on the event line. Both places are shown in the person record. Changing to another event type warns before removing the departure field; the arrival is kept as Place. Travel uses a ship SVG, Award/Certificate/Honour/Medal a trophy, and Military a ribbon and medal.

Dates in source citations are separate from life-event dates. Editing and saving an event date does not change citation dates, and citation metadata does not replace the displayed event date.

The life-event editor includes **Membership**, stored as `EVEN` with `TYPE Membership`, for an organisation or society membership with description, date, place, sources and media. **Membership** is also an attachment classification, with a default keyword rule for classification review. **Biography** is a typed `EVEN` with an optional `TITL` headline and a long, multi-paragraph `NOTE` (each further paragraph is a `CONT` line), edited in a tall text area; a Biography event counts towards the Research Score. **Award/Certificate/Honour/Medal** is a typed `EVEN` for medals, honours, certificates and accreditations. The media classification formerly called Certificate is now **Award/Certificate/Honour/Medal** and the one formerly called Petition is now **Election/Petition**; the stored ids are unchanged, so existing classifications carry over, and records saved under either old label are migrated on load.

**Religious** life events offer a **Religion** dropdown, stored as `2 RELI` within the typed event. The person record displays the selected religion in the event details and its SVG symbol beside gender, using the latest dated selection. Tied or overlapping latest dates show all their distinct selections; if none has a usable date, all distinct undated selections are shown. No religion is inferred from free text or other records. **Edit life event > Delete life event > Confirm delete life event** removes that event and its nested GEDCOM details while retaining source records and media files. Removing a shared marriage/divorce event keeps the family relationship.

**Find Media/Attachment Classifications** includes a small image-preview column, with badges for documents or missing files. It excludes all attachments already classified as Portrait, even when a keyword suggests a different classification.

The Research Workspace no longer renders the activity timeline (the history is still recorded). Suggested research tasks can be accepted one at a time with **Add** beside each, or all at once with **Accept all**; **Clear suggestions** dismisses the rest.

### Building app.js

`app.js` is assembled from `src/modules/*.js` by `node tree-app/tools/build-app.js`, in the order `src/modules.json` lists. That order is authoritative: the app is one IIFE opened by `00-header.js` and closed by `18-historical-gazetteer.js`, so anything listed after the closer would run outside the IIFE and silently do nothing. The build therefore **fails** rather than guessing:

- a module file on disk that `modules.json` does not list aborts the build and names it;
- a listed module missing from disk aborts the build;
- a module placed after the IIFE closer, a broken IIFE bound, or a violated rule in `modules.json`'s `orderRules` aborts the build;
- an assembled `app.js` that does not parse aborts the build before anything is written.

Adding a module means creating the file and registering it in `modules.json` at the right position, with an `orderRules` entry when its position matters. `node tree-app/tools/run-tests.js` runs the whole suite, including `tests/build-manifest.test.js`, which proves each of those failures.

With Playwright and its Chromium browser available, run `node --test tree-app/tools/qa/research-navigation.browser.test.cjs` for Welcome portraits, preserved person selection, Maintenance media tools, Research Centre navigation/scrolling, and shared journal/hypothesis editing and migration across reloads. It intercepts all requests and uses made-up data and a stub face detector, never the local family files. Set `KINSHIP_QA_APP_DIR` to an absolute app-folder path to check a portable copy instead of the workspace.

The **Settings** menu also provides **Open GEDCOM**, **Select Media Folder** and **Media library**. **Settings > Tree Maintenance** opens a maintenance workspace in the main panel: a Maintenance centre overview (people, families, locations, media, potential duplicates, orphan records), then **Optimisation** (Smart Cleanup, which runs every check at once and offers a button beside each count to open the tool that fixes it), **Data Quality** (orphan records, missing birth country, duplicate people, duplicate relationships), **GEDCOM Maintenance** (update defaults, import new GEDCOM records) and **Media Maintenance** (media library, scan faces, update profile images, organise media files, find duplicate images, media validation, attachment classifications), followed by tree **Statistics**. **Settings > Historic City Names List** manages historic-to-modern place names, and **Settings > Select Map Provider** chooses the site place links open on (Google Maps, OpenStreetMap, Bing Maps or MapQuest). Use **Theme** to change the appearance, **Check for application updates** to check for a newer release, **Start Again** to close the current tree (it does not delete files, but unsaved edits are discarded), and **Exit Kinship Atlas** to save preferences and stop the local helper.

### Editing people and saving

In a person’s details, choose **Edit person details** to update the displayed name, sex, birth/death dates, and birth/death locations, or **Edit GEDCOM fields** to edit every field line in that individual record, including custom tags, by level, tag, and value. Enter dates in GEDCOM format (for example, `12 MAR 1883` or `ABT 1883`), or use the calendar picker for an exact date. **Add field** inserts another GEDCOM field; **Save changes** applies the edit to the current tree and **Cancel** discards it. **Add relative** creates a new person linked as a parent, child, sibling, or partner, with duplicate-name confirmation when needed. Use **Save GEDCOM** to write the edited records to a file; unrelated records and tags are preserved.

### Photos, documents and media

In the life-event editor, **Link media already attached to this person** lets you select an existing attachment (including media linked to another event). Choose **Link selected media**, then save the event. The file is referenced in the GEDCOM without being copied or uploaded; the same file can belong to multiple events. Removing a pending selection does not unlink it from other events. The media folder is only needed for previews, not for reusing a recorded path.

**Link media** lets you select an existing folder or create a sibling `<GEDCOM name>_media` folder inside a parent folder you choose. The app matches GEDCOM file references to files in that folder and displays the primary image on each person card. Supported attachments are images (JPG, JPEG, PNG, GIF, WEBP, BMP, TIF, TIFF) and documents (PDF, TXT, DOC, DOCX, RTF, HTML, HTM); the list lives in `data/attachment-types.json` so the app, the local helper and the launcher always agree. Click a person’s hero image to open the larger preview (up to 700 pixels high), or use **Reframe photo** to adjust its circular crop and upload a replacement portrait; replacements become the person’s primary hero image and are attached as **Portrait** media. Use **Media** or **Settings > Media library** to review every attachment referenced anywhere in the GEDCOM, preview files, classify them, see linked people and primary-card selections, choose another linked image as a card image, or permanently delete a file and its GEDCOM links. The toolbar’s **File type** filter narrows the list to images, PDFs, Word documents, text files, HTML files or other documents, and the search box matches type names as well as filenames. Documents appear as icon cards showing their type and the people they belong to; **Open** previews TXT files inline and HTML files in a script-free viewer, and opens Word and RTF files in their default application. **Locate File** opens the media folder at the file’s place. A file with no recorded person link whose name matches someone is offered as a suggestion, which is only linked when you press **Link**. Available classifications include Electoral roll and Petition. Missing files are listed but cannot be previewed or deleted until found in a linked media folder. In a person’s details, add photos, PDFs or documents to the selected folder; the app writes them there with collision-safe filenames. Use the trash icon on a media item to unlink it from that person; the file itself remains in the folder.

### Reports and data checks

**Reports** summarises the tree, including media coverage and how many people have or do not have a birth country and a death country. The death country count only includes people with a recorded death date, so anyone who may be living is left out. Use the printer button to print the reports.

**Settings > Tree Maintenance > Media Validation** checks every media path recorded in the GEDCOM against the linked media folder. It reports **missing files** (a supported attachment the folder does not hold), **invalid paths** (empty, a web or network address, or a path outside the folder naming nothing in it), **unsupported types** (listed for reference and never counted as missing) and **unchecked links** (no folder is linked). Each finding names the person and life event and offers **Open person**.

**Reports > Most popular occupations** uses 27 controlled categories and counts each person once per category. These are report-only keyword inferences: original GEDCOM wording is preserved, a standard occupation is derived, and a category is assigned. Hover over a bar to review **original description -> standard occupation**. Specific roles take priority: Bank Clerk is Finance, Merchants Clerk is Clerical, Marine Engineer is Engineering, Printing Director is Printing, and Commercial Traveller is Sales. Text after the first comma is treated as supplementary detail rather than matched as an occupation. Laborer/Labourer spellings are combined. Unmapped nonblank entries go to **Unknown / Miscellaneous**, not assumed to be non-occupations. **Spinster** is grouped under Domestic / Unpaid as requested but remains a recorded status, not proof of an occupation. Multiple categories per person are possible, so chart totals may exceed the number of people. The top ten appear initially; **Show all** expands the list, and printed reports include every populated category.

The categories are Agriculture & Farming; Engineering & Technical; Education & Academia; Healthcare & Medical; Science & Research; Government & Public Service; Law & Judiciary; Finance & Banking; Clerical & Administration; Printing & Publishing; Construction & Building Trades; Manufacturing & Industrial; Mining & Resources; Transport & Railways; Maritime & Shipping; Retail & Commerce; Merchants, Import & Export; Hospitality & Tourism; Sales & Business Development; Management & Executive; Trades & Craftsmanship; Protective Services; Arts, Music & Media; Labouring & General Work; Religious Occupations; Domestic / Unpaid; and Unknown / Miscellaneous.

**Settings > Tree Maintenance > Missing Birth Country** lists everyone whose birth place is blank or does not contain a recognized country name, using the same matching as the directory's birth country selector. Type a new or corrected birth location for one or more people; each row previews the detected country as you type. **Save changes** writes the edited birth places to the GEDCOM (adding a birth event when none exists) and refreshes the list, so only people still without a recognized country remain. Filter the list by name or place, or click a name to close the list and open that person. Unsaved edits prompt before the list is closed.

Within that list, **Suggest countries with GeoNames** looks up each existing birth location on [GeoNames](https://www.geonames.org/) and offers up to three countries to append (United Kingdom results are shown as England, Scotland, Wales or Northern Ireland). It needs a free GeoNames account with free web services enabled on the account's "Manage account" page; the username is remembered in this browser only. The lookup is off until you tick the consent box each time the list is opened, and it sends only the birth-location text over HTTPS, without names, dates, or other details. GeoNames uses modern country names, so check historical places before accepting. Clicking a suggestion fills in the field as an unsaved edit; nothing is written to the GEDCOM until **Save changes**.

### Help and version history

The **Help** menu opens built-in guides (Getting started; Opening & importing GEDCOM files; Exploring the family tree; Editing people & saving; Photos, documents & media; Map View, Reports & data checks; Defaults & home person), covering each part of the app. **Help > About Kinship Atlas** shows the app's version and version history.

### Where the app stores information

The app does not upload or modify the selected GEDCOM unless you explicitly save edits with **Save GEDCOM**. To restore the current tree across refresh or browser back/forward, its GEDCOM text, unsaved state, and supported media-folder handle are cached in this browser tab’s IndexedDB. **Clear** deletes that active session; it does not delete media files or per-tree image/link preferences. Card-image choices, added-media links, and media classifications are saved in browser storage keyed to the GEDCOM contents. When using the local helper, those preferences are also mirrored to `kinship-selections.json` beside the app so they can travel with a copied app folder; the file stores person IDs/names, media paths, and classifications, not GEDCOM text or media contents. If browser permission for a restored folder is no longer granted, select it again.

The helper's selections file is read directly into memory rather than copied wholesale into browser storage, so a full browser quota does not prevent saved preferences from loading. Saving GEDCOM edits moves the current preferences to the new content key instead of duplicating them for every revision. Helper read/write failures are reported, an unreadable selections file is not overwritten, and **Exit Kinship Atlas** waits for pending preference saves. Keep `kinship-selections.json` with the app when copying it to a new folder. When updating another existing copy, copy only application files: never replace its existing `kinship-selections.json`, which contains its hero-image choices and media classifications. Do not delete browser storage to troubleshoot unless this file has been backed up.

### External services

For a person with recorded death details, **Search Public Records** searches external collections for that person. Search one service or all of them at once from the same dialog:

- **Open Archives** (`api.openarch.nl`) — Dutch civil registration and church books; record URLs come from the API when available.
- **WikiTree** (`api.wikitree.com`) — every request sends `appId=KinshipAtlas`; responses are fetched via JSONP because the API does not allow cross-site fetches.
- **Europeana** (`api.europeana.eu`) — the API key (`wskey`) is held server-side by the Kinship Atlas backend (`launcher/KinshipAtlas.cs`) and injected into relayed requests; the frontend never contains it.
- **Digital Public Library of America** (`api.dp.la/v2/items`) — the API key is held server-side in the Kinship Atlas backend; clickable links use the `isShownAt` field, not media URLs.
- Requests are attempted directly from the browser first; if a provider blocks browser access via CORS the same request is relayed through the Kinship Atlas backend at `/api/public-records/{provider}`. No public proxy services (AllOrigins, cors-anywhere, corsproxy.io, etc.) are used.
- **Internet Archive** (`archive.org/advancedsearch.php`) — no API key; record links use `archive.org/details/{identifier}`.
- **Find A Grave** — opens a search page using the first given name, surname, and available birth/death years and death place. Middle names are omitted; Kinship Atlas does not scrape results.

Provider endpoints and keys are declared once in `tree-app/public-records.js` (`PROVIDER_CONFIG`). Each provider is a self-contained module with a single search entry point that returns a normalised list of `{ service, title, description, url, sourceId }` records, so adding a service means adding one object and one fetch function. Searches run in parallel with a 15-second timeout per request; failures are reported per service and never block another provider. Results stream into the dialog as each provider finishes. This is an external disclosure: your search is sent from your browser directly to those services.

Country flags and map data are stored locally; the app makes no remote requests to render them. Apart from the Search Public Records lookups and the optional GeoNames lookup, nothing leaves your device.

## Development

Run the tests with `node --test tree-app/tests/*.test.js` from the repository root. Tests use only made-up data.

Versions are recorded in [tree-app/version.js](tree-app/version.js) as `MAJOR.MINOR.PATCH`, newest first. For each release, add a new entry at the top with its date and a plain-language list of changes. Increase PATCH for small fixes and adjustments, MINOR (resetting PATCH to 0) for new features, or MAJOR (resetting MINOR and PATCH to 0) for large or incompatible changes. `node --test tree-app/tests/*.test.js` checks that entries are well formed and in order.

The Help guides are written into `tree-app/index.html` as `#helpDialog` articles; when a feature changes, update its guide too. After editing `tree-app/launcher/KinshipAtlas.cs`, rebuild `Kinship Atlas.exe` with `tree-app/launcher/build-launcher.ps1`, which uses the C# compiler included with Windows.

Third-party assets and data sources, including the Wikimedia Commons flag licenses and required GeoNames attribution, are documented in [Third-party notices](tree-app/THIRD-PARTY-NOTICES.md).

## Research workspace

Alongside the app, this repository provides a framework for careful, evidence-led genealogy research. It contains no family facts.

1. Read [Privacy](PRIVACY.md) and [Research standards](RESEARCH_STANDARDS.md).
2. Keep your family archive (records, scans, photos, DNA results and research notes) in a folder of your choice, outside this repository. Work with its files in place, keep its existing organisation, and save new research notes in its research folder.
3. Use a template from `templates/` for a person profile, source record, research question or research log, and save the completed file in your archive.
4. Give each source a stable ID (for example, `S-0001`) and cite that ID wherever its evidence is discussed.
5. Keep the claim, evidence, reasoning, confidence, conflicts and next steps distinct. Record unsuccessful searches as well as useful results.

Repository map:

- `tree-app/`: the Kinship Atlas app, launcher source and tests.
- `templates/`: blank, reusable research forms; keep them free of personal data.
- `private/`: optional local staging area for working files; ignored by Git.
- `PRIVACY.md`: handling rules, especially for living relatives.
- `RESEARCH_STANDARDS.md`: evidence, citation and confidence conventions.
- `.github/copilot-instructions.md`: rules for AI-assisted work in this repository.

## Keeping your data private

Git is set to ignore GEDCOM files (`*.ged`, `*.gedcom`), the launcher's generated `primary-data.js`, the `Primary Media Library` folder and other `*_media` folders, `kinship-defaults.json`, `kinship-selections.json` and the `private/` folder. Do not store family records inside the repository folder, and run `git status` and review every staged file before committing.

Git ignore rules only reduce accidental commits; they do not apply to folders outside the repository, encrypt files, prevent cloud sync, or secure backups. Review sync and backup settings and use encrypted storage for sensitive material. Do not publish the repository, your archive or any export without reviewing every file.
