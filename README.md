# Huefy

Design a theme for your editor and terminal.

[Open Studio](https://huefy.tech/studio) · [VS Code extension](extensions/vscode/README.md)

![Editing a theme in Huefy Studio](docs/assets/studio-demo.webp)

If the comments in a theme are hard to read, select **Comment** and drag the color wheel to change just that color. Choose **All** to adjust the unlocked colors together. Switch between **Original** and **Edited** to compare the same code.

Start with one of 30 palettes or import a VS Code theme. Adjust 14 colors in OKLCH, preview them in the terminal, and export to VS Code, JetBrains, Zed, iTerm2, Windows Terminal, Alacritty, Kitty, Ghostty, or cmux.

In the VS Code extension, turn on **Live** to try colors in your own code. **Revert** restores your previous colors without discarding your draft.

## Export from the command line

```sh
npm ci
npm run cli:build
node dist-cli/huefy.mjs export --default --format all --out ./dist-theme
```

This writes nine files to `dist-theme/`. Replace `--default` with a Huefy recipe or a self-contained VS Code theme file (JSON or JSONC). Use `--format bundle` for just the six terminals.

## Zed

Select **Zed .json** in Studio or export a theme from the CLI.

```sh
node dist-cli/huefy.mjs export --default --format zed --out ./dist-theme
```

Copy the generated `*-zed.json` into the `themes` folder in your Zed configuration directory and select the theme by name in Zed’s theme selector.

## License

MIT
