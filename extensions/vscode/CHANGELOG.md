# Changelog

## 0.1.1 · Unreleased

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
