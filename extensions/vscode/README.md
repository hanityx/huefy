# Huefy for VS Code

Edit your theme beside the file you’re working on.

![Editing a theme in Huefy for VS Code](/public/vscode/huefy-vscode-demo.webp)

Live Studio opens to the right of your first text editor after installation. To reopen it, run **Huefy: Live Studio** from the Command Palette.

1. Click the theme name to choose an installed theme or a starter palette.
2. The wheel starts in **All** mode. Drag it to adjust the unlocked colors together, or select **Comment** to change just the comments.
3. Turn on **Live** to see changes in your code as you edit, or leave it off and click **Apply** when you’re ready.

**Expand composer** shows the lightness and chroma sliders and six palette suggestions. Press **Esc** to return to the dock.

## Undo, revert, or start over

- **Undo** and **Redo** step through your edits. One drag counts as one edit.
- **Revert** restores your previous VS Code colors. You keep your draft and any manual changes you made in VS Code after applying it.
- **Reset draft** starts over from the theme you picked. Turn off **Live** first if you want to change only the draft.

## Save and export

Pin a variation for later. Under **Export**, use **Copy palette JSON** for a VS Code theme or **Export JSON** for a Huefy draft. You can also copy a settings snippet. For terminal and JetBrains exports, use [the web studio](https://huefy.tech/studio) or the `huefy` CLI.

## Fonts

Pick an installed font from the font menu. **Restore original** brings back your previous `editor.fontFamily`, including fallbacks.

## Other commands

- **Huefy: Revert Applied Theme** restores colors even after restarting VS Code.
- **Huefy: Open Focus Panel** closes open editors, both sidebars, and the bottom panel to give Studio the whole window.

## Settings

Huefy applies colors on top of your current VS Code theme. If you used the bundled **Huefy** theme in an earlier version, choose a different one with **Preferences: Color Theme**.

If **Apply** or **Live** is blocked, check the workspace or theme-specific setting named in the message. Update or remove the conflicting color and try again.

On macOS, turn on `huefy.applyIterm2OnApply` to send colors to the active iTerm2 session when you apply a theme from Studio, Packs, or a web link. **Live** previews stay in VS Code.
