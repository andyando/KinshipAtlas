# Rolling back application changes

The old tracked rollback snapshots were removed during the privacy cleanup.
Do not restore pre-cleanup history or snapshots into the public repository.

Use a reviewed, privacy-clean release or a distinct local Git-ignored backup
when recovering application code. Preserve GEDCOMs, media, research notes and
local selections; restoring application code must not replace family files.

After restoring canonical modules, regenerate `app.js` and validate:

```powershell
node .\tree-app\tools\build-app.js
.\tree-app\launcher\build-launcher.ps1
node --test .\tree-app\tests\*.test.js
```

Use only fictional records for browser smoke tests and screenshots.
