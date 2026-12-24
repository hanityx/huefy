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

Use `npm run test:smoke` for the short Studio and extension journeys on both engines. Run
`node scripts/qa/run-playwright-gated.mjs` for the complete offline CI check. Engine and feed
tags select the applicable cases before launch; unexpected skips, retries that only pass on
replay, or a missing required journey fail the check.

`npm run test:feed` uses a preview on port 4175 and mocks gallery requests, including publishing, likes, and deletion. It doesn’t need a backend.

For API tests, see [local backend setup](../docs/ARCHITECTURE.md#run-locally). `npm run test:api` reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from your shell. Write tests require a disposable project and `HUEFY_SUPABASE_LIVE_WRITE_SMOKE=1`. The signed-in like test also needs `HUEFY_SUPABASE_ACCESS_TOKEN`.

## Test the VS Code extension

To test a fresh install, use the VSIX from `npm run extension:package`:

```sh
node extensions/vscode/test/runInstalledTest.mjs path/to/huefy.vsix
```

The test opens VS Code with a temporary profile. To test an upgrade, set `HUEFY_UPGRADE_FROM` to the path of the previous VSIX.

## Exports

Run `npm run build` and `npm run cli:build` before `npm run qa:exports`. The checks compare web downloads with CLI output.

On macOS, `qa:exports` requires Ghostty by default. To skip missing native validators, run `npm run qa:exports -- --allow-missing-native-validators`.
