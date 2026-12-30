# Huefy architecture

A [`ThemeRecipe`](../src/shared/domain/themeRecipe.ts) stores a hue, mood, seed, light or dark mode, and any colors the author chose explicitly. The seed makes a shared theme reproducible. Explicit colors take precedence over generated ones.

## From a drag to a file

1. [Studio](../src/features/builder/composer/ColorComposer.tsx) edits a palette of 14 colors. The site’s menus and buttons use separate `--cb-*` tokens so changing the palette keeps the controls readable.
2. [Monaco preview](../src/features/editor/monacoLivePreview.ts) updates the code, gutter, and minimap together as you drag. Releasing the pointer adds one edit to the undo history.
3. The web app and [CLI](../cli/huefy.ts) share the [VS Code exporter](../src/shared/infra/vscodePayload.ts) and [target registry](../src/shared/targets/index.ts).

The CLI builds `vscode` separately. The registry handles `jetbrains`, `nvim` (alias `neovim`), `zed`, `iterm2`, `windowsterminal` (alias `windows`), `alacritty`, `kitty`, `ghostty`, `cmux`, `wezterm`, and `warp`.

## Inside VS Code

The [webview](../src/extension/ExtensionStudio.tsx) sends edits to the [extension host](../extensions/vscode/src/controllers/applyController.ts). During a drag, the [queue](../extensions/vscode/src/host/liveApplyQueue.ts) keeps only the newest pending preview. Revert clears pending previews before restoring colors.

The host records the old and applied values under a profile lock. It writes `applied-state.v1.json` first, then updates `globalState`. Revert reads the file first and preserves later manual edits. Font changes have a separate restore action.

## Where code belongs

- `src/app` wires up routes, history, and state. Only `src/app/LandingRoot.tsx` lazy-loads `src/extension`.
- `src/extension` holds the VS Code webview screens, locale catalogs (`studio-locales`), and extension-only draft persistence (`drafts`).
- `src/features` groups `builder`, `editor`, `export`, and `gallery`. Gallery does not import `builder`, and features do not import `app` or `extension`.
- `src/shared` holds cross-feature code: pure types and constants in `model`, pure color and palette logic in `domain`, browser/network/VS Code bridge helpers in `infra`, exporter implementations in `targets`, and reusable controls in `ui`.
- `extensions/vscode/src/protocol` is the only host folder shared with `src`, `cli`, and `api`.

## Backend

The gallery reads themes from Supabase. Anonymous publishing, deletion, and likes go through [Vercel functions](../api/) that check the request origin and JSON body, then hash the IP address for rate limiting.

If you retry a publish request after a timeout, the browser reuses the request ID. The [publish endpoint](../api/publish.ts) uses that ID to return the existing theme instead of creating a duplicate.

The browser keeps the delete token. Clearing site data can remove it. If only session storage works, closing the tab removes it too.

Public GET routes serve theme metadata (`/api/theme-page`), share images (`/api/theme-og`), and the theme sitemap (`/api/sitemap-themes`).

### Run locally

1. Start Docker and run [`supabase start`](https://supabase.com/docs/guides/local-development/cli/getting-started) from the repo root.
2. Copy [`.env.example`](../.env.example) to `.env.local`. Set `VITE_SUPABASE_URL` and `SUPABASE_URL` to the local project URL. Set `VITE_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` to the corresponding local keys.
3. Run `openssl rand -hex 32` twice. Use one value for `HUEFY_IP_SALT` and the other for `HUEFY_LIKE_IP_SALT`.
4. Run [`vercel dev`](https://vercel.com/docs/cli/dev) for Studio and the API. For the frontend alone, use `npm run dev`.

Vite bundles `VITE_*` values into the browser app. Keep server keys out of those variables.
