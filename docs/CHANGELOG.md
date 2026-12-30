# Changelog

## 0.1.3

- Preserved edited web Studio drafts for **Undo** after opening or reopening a shared link, including when backup storage fails.
- Unified color locks and Studio undo/redo history across the web app and the VS Code extension, keeping locks intact on reload.
- Preserved gallery search and filters after navigating Back in Safari, kept typed characters intact under load in the code editor, and added dedicated canonical URLs for `/studio` and `/themes`.
- Disabled browser auto-translation to prevent DOM crashes, simplified publish dialog validation copy, and tightened web CSP and request validation.

[VS Code extension changes](../extensions/vscode/CHANGELOG.md)

## 0.1.2

- Two Studio tabs editing the same draft now merge safely instead of overwriting each other; conflicting edits are kept as a pin.
- Retrying an unconfirmed publish reuses the same request across tabs (including Safari via IndexedDB), clears legacy v1 locks once a fresh publish is confirmed, and lets you back up a theme's delete key.
- Exported workbench colors are now checked against the surface they actually render on, so some derived UI colors may shift for better legibility.
- Added smoother VS Code Live wheel dragging, recovery of legacy settings journals, and an offline-only extension webview.

[VS Code extension changes](../extensions/vscode/CHANGELOG.md)

## 0.1.1

- The color wheel starts in **All** mode. Select a role to change one color, or lock colors you want to keep. You can undo a whole drag in one step.
- The lightness and chroma sliders now show the selected color’s values. Code, line numbers, and the minimap update together as you drag.
- Imported and remixed themes now keep custom colors.
- Retrying a timed-out publish request no longer creates a duplicate or brings back a theme you just deleted.

[VS Code extension changes](../extensions/vscode/CHANGELOG.md)

## 0.1.0

- Import a VS Code theme, compare edits with the original, and preview terminal colors.
- Export to eight apps from Studio or the CLI.
- Publish to the [gallery](https://huefy.tech/themes) without an account. You can delete a theme from the browser you used to publish it.

## 0.0.2

- Edit colors beside your code in VS Code, apply them, or revert to your previous colors.
- Live preview now leaves editor and terminal font settings alone.
