# Tests and builds

Run commands from the repository root after [setup](../.github/CONTRIBUTING.md). The export tests in `npm run check` require Python 3.11+.

| Task | Command |
| --- | --- |
| Check imports, lint, build web and CLI, run unit tests | `npm run check` |
| Include extension dependencies and compilation | `npm run check:full` |
| Check shared controls and design tokens | `npm run design:audit:gate` |
| Test in a VS Code extension host | `npm run test:extension` |
| Build the VSIX | `npm run extension:package` |
| Check license notices | `node scripts/generate-third-party-notices.mjs --check` |

## Browser tests

```sh
npx playwright install chromium webkit
npm run test:e2e
npm run test:feed
npm run test:visual
```

`npm run test:feed` builds a separate preview on port 4175. Playwright mocks the gallery, publish, like, and delete requests. CI runs both browser suites.

`npm run test:api` reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from your shell. Run write checks on a disposable project with `HUEFY_SUPABASE_LIVE_WRITE_SMOKE=1`. The signed-in like test also needs `HUEFY_SUPABASE_ACCESS_TOKEN`.

## Release checks for saved state

Use the same candidate throughout. Record the commit and local diff, VSIX SHA-256, host/browser versions, starting data, first mismatch and final readback. Keep mock, installed and database results separate. A skipped check is not a pass.

**Extension.** [VSIX release checks](../.github/workflows/vsix-release.yml) runs on pushes to `release/**` branches or manually from Actions. It builds once and tests the same VSIX on Linux, Windows and macOS. Publish the top-level VSIX from the release ref only if all three jobs pass; the file under `upgrade-from/` is the previous Marketplace release. Update its pinned version and SHA-256 together for the next release. This workflow does not publish anything.

The [recovery property](../tests/unit/extension/vscodeSettingsRecovery.test.ts) exercises Live/Apply sequences, interrupted journal writes and independent edits to the same rule. Preserve the fast-check seed, path and smallest failing input. For local checks, run the development host and the actual VSIX separately (desktop session required):

```sh
npm test -- tests/unit/extension/vscodeSettingsRecovery.test.ts
node extensions/vscode/test/runIsolatedTest.mjs
node extensions/vscode/test/runInstalledTest.mjs path/to/candidate.vsix
HUEFY_UPGRADE_FROM=path/to/previous.vsix node extensions/vscode/test/runInstalledTest.mjs path/to/candidate.vsix
```

Set `HUEFY_VSCODE_EXECUTABLE_PATH` to test a specific VS Code binary. The install test uses disposable profiles, not your editor settings. The upgrade run applies the previous version's colors before installing the candidate into that profile. Both shorthand and object colors must revert in the editor and on disk. Revert must keep the draft, Reset must restore its source, and an independent italic edit must survive restart.

**Web.** Use a [local full-stack instance](../docs/ARCHITECTURE.md#run-locally) with anonymous publishing enabled, the current migrations and an empty disposable database. Point both client and API there, not to production. This test performs real writes. Use the local server's actual port:

```sh
HUEFY_QA_URL=http://127.0.0.1:3000 PLAYWRIGHT_NO_WEBSERVER=1 HUEFY_SUPABASE_LIVE_WRITE_SMOKE=1 \
  npx playwright test tests/real-use --workers=1 --retries=0
```

The [retry test](../tests/real-use/anonymous-publish.spec.ts) delivers the same publish concurrently, drops the replies, retries in a second tab, checks a clean reader and loses the first delete reply. Per browser, expect one publication, two delete attempts and no remaining theme. A late replay must not recreate it. Check the disposable DB before and after:

```sql
select action, count(*) from public.anon_publish_events group by action;
select count(*) from public.themes;
select count(*) as receipts, count(theme_id) as still_live from public.anon_publish_receipts;
```

## Exports

Run `npm run build` and `npm run cli:build` before `npm run qa:exports`. The checks compare web downloads with CLI output.

On macOS, `qa:exports` requires Ghostty by default. To skip missing native validators, run `npm run qa:exports -- --allow-missing-native-validators`.
