# Adding a language

The web app starts with the browser language. VS Code uses its display language. Both fall back to English.

1. Add the language tag to `Locale`, `LOCALE_OPTIONS`, and `EXTENSION_DISPLAY_LOCALES` in [types.ts](../src/shared/model/i18n/types.ts).
2. Translate the web app’s [English messages](../src/shared/model/i18n/en.ts) in a sibling file and register it in [catalogs.ts](../src/shared/model/i18n/catalogs.ts).
3. Translate [Studio and Packs](../src/extension/studio-locales/en.ts) and register the file in [extensionStudioCopy.ts](../src/extension/extensionStudioCopy.ts).
4. In `extensions/vscode/`, add `package.nls.<tag>.json` for commands and settings and `l10n/bundle.l10n.<tag>.json` for notifications.
5. Add the locale and expected labels to `examples` in [portable-locales.spec.ts](../tests/e2e/portable-locales.spec.ts) and [webview-locales.spec.ts](../tests/e2e/webview-locales.spec.ts).

Use `pt-BR` and `zh-CN` in TypeScript, `pt-br` and `zh-cn` in VS Code filenames. Translate accessibility labels too. Keep command IDs, theme names, and placeholders (`{{name}}` or `{0}`) intact.

## Check the translation

After [extension setup](../.github/CONTRIBUTING.md#work-on-the-vs-code-extension), install the [test browsers](../scripts/README.md#browser-tests) and run:

```sh
npm test
npx playwright test tests/e2e/portable-locales.spec.ts tests/e2e/webview-locales.spec.ts
npm run extension:package
```

Run `python3 scripts/release/verify-vsix-locales.py` with the path to the VSIX printed by the build. With the language pack installed, check the Command Palette and a narrow Studio panel in VS Code.
