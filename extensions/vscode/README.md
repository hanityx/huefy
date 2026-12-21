# Huefy for VS Code

Edit your theme beside the file you’re working on.

![Editing a theme in Huefy for VS Code](/public/vscode/huefy-vscode-demo.webp)

Live Studio opens beside your first text editor after installation. To bring it back, run **Huefy: Live Studio** from the Command Palette.

1. Click the theme name and pick an installed theme or a starter palette.
2. Turn on **Live** and drag the color wheel. With Live off, click **Apply** when you’re ready.
3. **Revert** removes Huefy’s colors from VS Code without discarding your draft. Use **Reset draft** in Studio to reset the draft to its source. Turn off **Live** first to reset only the draft.

In a wide panel, **Expand composer** moves the color wheel to the right. Press **Esc** to return it to the bottom.

## Save and export

Pin a variation for later. Under **Export**, use **Copy palette JSON** for a VS Code theme or **Export JSON** for a Huefy draft. You can also copy a settings snippet. For terminal and JetBrains exports, use [the web studio](https://huefy.tech/studio) or the `huefy` CLI.

## Fonts

Pick an installed font from the font menu. **Restore original** brings back your previous `editor.fontFamily`, including fallbacks.

## Other commands

- **Huefy: Revert Applied Theme** restores colors even after restarting VS Code.
- **Huefy: Open Focus Panel** closes open editors, both sidebars, and the bottom panel to give Studio the whole window.

## Settings

Studio, Packs, and web links layer colors over your current theme. If VS Code still has the old Huefy theme selected, use **Preferences: Color Theme** to choose your base theme.

On macOS, turn on `huefy.applyIterm2OnApply` to send colors to the active iTerm2 session when you apply a theme from Studio, Packs, or a web link. **Live** previews stay in VS Code.
