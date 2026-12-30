# Changelog

## 0.1.3

- Unified Studio undo and redo history across theme switches, and aligned **Reset draft** after opening a shared link to that link's colors.
- Preserved color locks across draft recovery, multi-window merges, save-conflict replays, resets, and VS Code theme switches.
- Scoped `huefy.applyIterm2OnApply` to application settings and tightened webview CSP.
- Unified settings apply and revert tracking while keeping compatibility with existing recovery journals.
- Removed the separate Focus Panel command, renamed the Studio tab to **Huefy**, and kept the theme title and role swatches visible at narrower split widths.

## 0.1.2

- **Live** now stays smooth while dragging the wheel: dock buttons no longer flash disabled, the status header stays on one line, and live writes pace cleanly with an immediate flush on release.
- Fixed false timeout banners when turning **Live** off right after quick edits, and paused **Live** cleanly on rejected writes or when switching to **Packs**.
- Fixed recovery of older settings journals carried over from earlier versions, and added a confirmed **Discard recovery record** option (with automatic backup) if a journal file is corrupted.
- Exported Studio JSON drafts now include edited palettes and pinned variants; overlapping saves across windows are preserved instead of overwritten.
- Bundled only Studio and Packs inside the offline webview (`connect-src 'none'`), cutting VSIX size from about 4.2 MB to 0.9 MB.

## 0.1.1

- The wheel now starts in **All** mode and adjusts unlocked colors together. Select a role to change just that color.
- **Undo**, **Redo**, and **Expand composer** are available in narrow panels too.
- **Revert** restores your VS Code colors and keeps your draft. Use **Reset draft** to start over from the original theme.
- **Apply** and **Live** now stop if a workspace or theme-specific setting would override your colors. The message identifies the setting to change.
- Fixed cases where VS Code colors couldn’t be restored after a restart or a failed settings save.
- Fixed missing colors in light themes, incorrect contrast feedback, and duplicate pin names.
- Removed the bundled **Huefy** theme and the `huefy.applyMode` setting. Huefy now applies colors to your current theme. If **Huefy** was selected, choose another theme with **Preferences: Color Theme**.

## 0.1.0

- Live Studio opens beside your code once after installation. It keeps your tabs, terminal, and keyboard focus in place.
- Start with an installed theme or one of 30 starter palettes. Try 12 themes in **Packs**.
- Switch between installed fonts and restore your previous font settings after a restart.
- Pin variations and copy a theme, settings snippet, or draft as JSON.
- Use Studio in English, Simplified Chinese, Spanish, Brazilian Portuguese, Japanese, or Korean.
- Fixed **Revert** leaving Live on when run from the Command Palette.
- Fixed overlapping controls that blocked **Restore original** in narrow editor groups.

## 0.0.2

- Open Studio beside your code or in the Focus Panel. Use the OKLCH wheel to preview, apply, and revert colors.
- Live preview now preserves font family, size, and line height in the editor and terminal.
