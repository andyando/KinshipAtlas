# Kinship Atlas project layout
`tree-app` is both the portable runtime folder and the application source project. Keep the runtime entry points at its root so `index.html`, the Windows launcher, the Node helper, and portable installs continue to work without a build or path rewrite.

## Runtime files
- `index.html` — browser entry page.
- `app.js` — generated deployable application script. Edit its canonical sources under `src/modules/`, then run `node tree-app/tools/build-app.js` from the repository root.
- `styles.css`, `map.js`, `public-records.js`, `release-check.js`, `version.js` — runtime styles, map layer, public-record providers, update checker, and version history.
- `server.js` — optional local Node helper; `Kinship Atlas.exe` — generated Windows launcher (run `launcher/build-launcher.ps1`; not tracked in Git). Linux packages include `Start Kinship Atlas.sh`, `launcher/linux-launcher.js` and a bundled Node runtime under `runtime/node/`.
- `favicon.svg`, `welcome-pattern.svg`, `data/`, `flags/`, and `launcher/kinship-atlas.ico` — runtime assets.
- `primary-data.js`, `kinship-defaults.json`, `kinship-selections.json`, GEDCOMs, and media folders — local/user data; do not move, publish, or package them.

## Maintainer files
- `src/modules/`, `src/modules.json` — canonical ordered application sources and build manifest. Module `00b-attachment-types.js` defines the supported attachment types and must stay before `01-state.js`; its JSON mirror `data/attachment-types.json` is what the local helper and the Windows launcher read, and a test fails if the two lists disagree. Modules `19-tree-maintenance.js`, `20-media-validation.js`, `21-attachment-preview.js` and `22-smart-match.js` must stay after the modules they call; `22-favourites.js` (the Favourites page and its heart buttons) follows them. The historical gazetteer stays last because it closes the application closure. The legacy Tree Management submenu was retired once the workspace covered every tool it held.
- `tests/` — Node tests and the PowerShell runner. Run `node --test tree-app/tests/*.test.js` or `powershell -NoProfile -ExecutionPolicy Bypass -File tree-app/tests/run-tests.ps1` from the repository root.
- `data/historical-gazetteer.json`, `data/place-aliases.json`, `data/historical-regions.json` — editable source tables for the offline Historical Gazetteer; `node data/build-historical-gazetteer.js` regenerates `data/historical-gazetteer.js` from them.
- `installer/` — shared fixed runtime allowlist, Windows Inno Setup inputs, Linux `.run`/`.deb` cross-builder and preference-preserving staged installer. Generated setup includes and release outputs are ignored. Debian's system launcher provisions/updates each user's chosen writable app folder, not family data under `/usr`.
- Legacy root-level QA probes, screenshots, the unused tree motif, an old script backup and an obsolete signing bundle were moved to the local Git-ignored `private/legacy-app-qa-2026-12-01/` archive. Screenshots contain identifying family details and must not be published. Current synthetic browser regressions remain in `tools/qa/`.
- `launcher/` — C# launcher source and its build scripts.
- `docs/` — project guidance and design notes; superseded and one-off documents are kept under `docs/archive/`.
- `tools/maintenance/scratch/` — archived one-off debug scripts and logs; nothing here is loaded or packaged.
- Obsolete tracked snapshots, personal-path analysis scripts and manual QA output were removed during the privacy cleanup. Keep any future local backups and diagnostic output Git-ignored; never restore identifying historical files into the public tree.
- `tools/build-app.js` — rebuilds deployable `app.js` from the canonical modules. `tools/qa/` retains synthetic browser regressions; historical maintenance tools remain under `tools/maintenance/`. None are packaged or loaded by the application.

Keep runtime files at the root: moving the application entry files into a `src/` or `public/` directory would break the current portable-folder contract and the launcher's fixed paths.
