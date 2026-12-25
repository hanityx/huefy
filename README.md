# Huefy

Design a theme for your editor and terminal.

[Open Studio](https://huefy.tech/studio) · [VS Code extension](extensions/vscode/README.md)

![Editing a theme in Huefy Studio](docs/assets/studio-demo.webp)

If the comments in a theme are hard to read, select **Comment** and drag the color wheel to change just that color. Choose **All** to adjust the unlocked colors together. Switch between **Original** and **Edited** to compare the same code.

Start with one of 30 palettes or import a VS Code theme. Adjust 14 colors in OKLCH, preview them in the terminal, and export to VS Code, JetBrains, Neovim, iTerm2, Windows Terminal, Alacritty, Kitty, Ghostty, or cmux.

In the VS Code extension, turn on **Live** to try colors in your own code. **Revert** restores your previous colors without discarding your draft.

## Export from the command line

```sh
npm ci
npm run cli:build
node dist-cli/huefy.mjs export --default --format all --out ./dist-theme
```

This writes nine files to `dist-theme/`. Replace `--default` with a Huefy recipe or a self-contained VS Code theme file (JSON or JSONC). Use `--format bundle` for just the six terminals.

Select **Neovim .lua** in Studio or use `--format neovim` (alias `nvim`). Save the file under `colors/` in your Neovim config directory and run `:colorscheme <filename-without-extension>`.

For a separate installer, select **Neovim installer .lua** or use `--format nvimInstaller`. Run `nvim -l <name>-install.lua`. It refuses to overwrite an existing theme and deletes the downloaded installer after a successful copy. The installer is excluded from `--format all`.

Alternatively, run `npm run install:nvim -- ./theme.json` to install from a local recipe. Add `--overwrite` to replace an existing file.

## License

MIT
