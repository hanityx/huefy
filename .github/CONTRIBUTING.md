# Contributing

With [Node.js 26](../.nvmrc), run `npm ci` and then `npm run dev` from the repo root to start [Studio](http://localhost:5173/studio).

To test the gallery API locally, follow the [backend setup](../docs/ARCHITECTURE.md#backend).

## Work on the VS Code extension

Run `npm run extension:install` from the repo root. Open the repo in VS Code, press **F5**, then run **Huefy: Live Studio** in the new window.

## Pull requests

For wording-only edits to existing strings in [the web catalogs](../src/shared/model/i18n) (`es`, `ja`, `ko`, `pt-BR`, `zh-CN`), keep keys and `{{placeholders}}` intact. Run `npm test -- i18n localeReviewMetadata copyTone`. CI also checks formatting, lint and types without running browser or extension tests.

For all other changes, run `npm run check` (requires Python 3.11+) and [test the part you changed](../scripts/README.md). In the PR, describe what changed and how you tested it.
