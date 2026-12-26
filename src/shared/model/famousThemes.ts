import { MESSAGE_CATALOGS } from "@/shared/model/i18n/catalogs";

export type FamousThemeId =
  | "vscode-dark-plus"
  | "dracula"
  | "one-dark-pro"
  | "nord"
  | "tokyo-night"
  | "tokyo-night-storm"
  | "catppuccin-mocha"
  | "catppuccin-macchiato"
  | "catppuccin-frappe"
  | "github-dark-default"
  | "github-dark-dimmed"
  | "gruvbox-dark"
  | "rose-pine"
  | "rose-pine-moon"
  | "kanagawa-wave"
  | "ayu-dark"
  | "solarized-dark"
  | "monokai"
  | "everforest-dark"
  | "night-owl"
  | "vesper"
  | "poimandres"
  | "vscode-light-plus"
  | "catppuccin-latte"
  | "github-light-default"
  | "rose-pine-dawn"
  | "gruvbox-light"
  | "solarized-light"
  | "tokyo-night-day"
  | "one-light";

type FamousThemeAppearance = "dark" | "light";
export type FamousThemeAppearanceFilter = "all" | FamousThemeAppearance;

export type FamousTheme = {
  readonly id: FamousThemeId;
  readonly label: string;
  readonly appearance: FamousThemeAppearance;
  readonly license: "MIT";
  readonly tags: readonly string[];
  readonly json: string;
};

type StarterPaletteSpec = {
  id: FamousThemeId;
  label: string;
  name: string;
  appearance: FamousThemeAppearance;
  tags: readonly string[];
  colors: {
    background: string;
    foreground: string;
    selection: string;
    activeLine: string;
  };
  tokens: {
    keyword: string;
    string: string;
    number: string;
    comment: string;
    type: string;
    function: string;
    variable: string;
    operator: string;
    property: string;
    error: string;
  };
};

const buildStarterTheme = (spec: StarterPaletteSpec): FamousTheme =>
  Object.freeze({
    id: spec.id,
    label: spec.label,
    appearance: spec.appearance,
    license: "MIT",
    tags: Object.freeze([...spec.tags]),
    json: JSON.stringify(
      {
        name: spec.name,
        type: spec.appearance,
        colors: {
          "editor.background": spec.colors.background,
          "editor.foreground": spec.colors.foreground,
          "editor.selectionBackground": spec.colors.selection,
          "editor.lineHighlightBackground": spec.colors.activeLine,
        },
        tokenColors: [
          { scope: ["keyword"], settings: { foreground: spec.tokens.keyword } },
          { scope: ["string"], settings: { foreground: spec.tokens.string } },
          { scope: ["constant.numeric"], settings: { foreground: spec.tokens.number } },
          { scope: ["comment"], settings: { foreground: spec.tokens.comment } },
          { scope: ["entity.name.type"], settings: { foreground: spec.tokens.type } },
          { scope: ["entity.name.function"], settings: { foreground: spec.tokens.function } },
          { scope: ["variable"], settings: { foreground: spec.tokens.variable } },
          { scope: ["keyword.operator"], settings: { foreground: spec.tokens.operator } },
          { scope: ["variable.other.property"], settings: { foreground: spec.tokens.property } },
          { scope: ["invalid"], settings: { foreground: spec.tokens.error } },
        ],
      },
      null,
      2,
    ),
  });

export const famousThemes = Object.freeze<FamousTheme[]>([
  buildStarterTheme({
    id: "vscode-dark-plus",
    label: "VS Code Dark+",
    name: "Dark+ (default dark)",
    appearance: "dark",
    tags: ["vscode", "default", "baseline", "microsoft"],
    colors: {
      background: "#1e1e1e",
      foreground: "#d4d4d4",
      selection: "#264f78",
      activeLine: "#2d2d30",
    },
    tokens: {
      keyword: "#569cd6",
      string: "#ce9178",
      number: "#b5cea8",
      comment: "#6a9955",
      type: "#4ec9b0",
      function: "#dcdcaa",
      variable: "#9cdcfe",
      operator: "#d4d4d4",
      property: "#9cdcfe",
      error: "#f44747",
    },
  }),
  buildStarterTheme({
    id: "dracula",
    label: "Dracula",
    name: "Dracula",
    appearance: "dark",
    tags: ["purple", "vivid", "contrast", "vampire"],
    colors: {
      background: "#282a36",
      foreground: "#f8f8f2",
      selection: "#44475a",
      activeLine: "#2f3240",
    },
    tokens: {
      keyword: "#ff79c6",
      string: "#f1fa8c",
      number: "#bd93f9",
      comment: "#6272a4",
      type: "#8be9fd",
      function: "#50fa7b",
      variable: "#f8f8f2",
      operator: "#ff79c6",
      property: "#8be9fd",
      error: "#ff5555",
    },
  }),
  buildStarterTheme({
    id: "one-dark-pro",
    label: "One Dark Pro",
    name: "One Dark Pro",
    appearance: "dark",
    tags: ["atom", "balanced", "classic"],
    colors: {
      background: "#282c34",
      foreground: "#abb2bf",
      selection: "#3e4451",
      activeLine: "#2c313c",
    },
    tokens: {
      keyword: "#c678dd",
      string: "#98c379",
      number: "#d19a66",
      comment: "#5c6370",
      type: "#e5c07b",
      function: "#61afef",
      variable: "#e06c75",
      operator: "#56b6c2",
      property: "#d19a66",
      error: "#be5046",
    },
  }),
  buildStarterTheme({
    id: "nord",
    label: "Nord",
    name: "Nord",
    appearance: "dark",
    tags: ["arctic", "cool", "blue", "muted"],
    colors: {
      background: "#2e3440",
      foreground: "#d8dee9",
      selection: "#434c5e",
      activeLine: "#3b4252",
    },
    tokens: {
      keyword: "#81a1c1",
      string: "#a3be8c",
      number: "#b48ead",
      comment: "#616e88",
      type: "#8fbcbb",
      function: "#88c0d0",
      variable: "#d8dee9",
      operator: "#81a1c1",
      property: "#8fbcbb",
      error: "#bf616a",
    },
  }),
  buildStarterTheme({
    id: "tokyo-night",
    label: "Tokyo Night",
    name: "Tokyo Night",
    appearance: "dark",
    tags: ["tokyo", "indigo", "neon", "night"],
    colors: {
      background: "#1a1b26",
      foreground: "#a9b1d6",
      selection: "#33467c",
      activeLine: "#292e42",
    },
    tokens: {
      keyword: "#bb9af7",
      string: "#9ece6a",
      number: "#ff9e64",
      comment: "#565f89",
      type: "#2ac3de",
      function: "#7aa2f7",
      variable: "#c0caf5",
      operator: "#89ddff",
      property: "#73daca",
      error: "#f7768e",
    },
  }),
  buildStarterTheme({
    id: "tokyo-night-storm",
    label: "Tokyo Night Storm",
    name: "Tokyo Night Storm",
    appearance: "dark",
    tags: ["tokyo", "storm", "indigo", "slate"],
    colors: {
      background: "#24283b",
      foreground: "#c0caf5",
      selection: "#364a82",
      activeLine: "#292e42",
    },
    tokens: {
      keyword: "#bb9af7",
      string: "#9ece6a",
      number: "#ff9e64",
      comment: "#565f89",
      type: "#2ac3de",
      function: "#7aa2f7",
      variable: "#c0caf5",
      operator: "#89ddff",
      property: "#73daca",
      error: "#f7768e",
    },
  }),
  buildStarterTheme({
    id: "catppuccin-mocha",
    label: "Catppuccin Mocha",
    name: "Catppuccin Mocha",
    appearance: "dark",
    tags: ["catppuccin", "pastel", "mocha", "cozy"],
    colors: {
      background: "#1e1e2e",
      foreground: "#cdd6f4",
      selection: "#45475a",
      activeLine: "#313244",
    },
    tokens: {
      keyword: "#cba6f7",
      string: "#a6e3a1",
      number: "#fab387",
      comment: "#6c7086",
      type: "#f9e2af",
      function: "#89b4fa",
      variable: "#cdd6f4",
      operator: "#89dceb",
      property: "#b4befe",
      error: "#f38ba8",
    },
  }),
  buildStarterTheme({
    id: "catppuccin-macchiato",
    label: "Catppuccin Macchiato",
    name: "Catppuccin Macchiato",
    appearance: "dark",
    tags: ["catppuccin", "pastel", "macchiato"],
    colors: {
      background: "#24273a",
      foreground: "#cad3f5",
      selection: "#494d64",
      activeLine: "#363a4f",
    },
    tokens: {
      keyword: "#c6a0f6",
      string: "#a6da95",
      number: "#f5a97f",
      comment: "#6e738d",
      type: "#eed49f",
      function: "#8aadf4",
      variable: "#cad3f5",
      operator: "#91d7e3",
      property: "#b7bdf8",
      error: "#ed8796",
    },
  }),
  buildStarterTheme({
    id: "catppuccin-frappe",
    label: "Catppuccin Frappé",
    name: "Catppuccin Frappé",
    appearance: "dark",
    tags: ["catppuccin", "pastel", "frappe", "soft"],
    colors: {
      background: "#303446",
      foreground: "#c6d0f5",
      selection: "#51576d",
      activeLine: "#414559",
    },
    tokens: {
      keyword: "#ca9ee6",
      string: "#a6d189",
      number: "#ef9f76",
      comment: "#737994",
      type: "#e5c890",
      function: "#8caaee",
      variable: "#c6d0f5",
      operator: "#99d1db",
      property: "#babbf1",
      error: "#e78284",
    },
  }),
  buildStarterTheme({
    id: "github-dark-default",
    label: "GitHub Dark Default",
    name: "GitHub Dark Default",
    appearance: "dark",
    tags: ["github", "primer", "clean", "contrast"],
    colors: {
      background: "#0d1117",
      foreground: "#e6edf3",
      selection: "#264f78",
      activeLine: "#161b22",
    },
    tokens: {
      keyword: "#ff7b72",
      string: "#a5d6ff",
      number: "#79c0ff",
      comment: "#8b949e",
      type: "#ffa657",
      function: "#d2a8ff",
      variable: "#e6edf3",
      operator: "#ff7b72",
      property: "#79c0ff",
      error: "#f85149",
    },
  }),
  buildStarterTheme({
    id: "github-dark-dimmed",
    label: "GitHub Dark Dimmed",
    name: "GitHub Dark Dimmed",
    appearance: "dark",
    tags: ["github", "primer", "dimmed", "low-contrast"],
    colors: {
      background: "#22272e",
      foreground: "#adbac7",
      selection: "#314763",
      activeLine: "#2d333b",
    },
    tokens: {
      keyword: "#f47067",
      string: "#96d0ff",
      number: "#6cb6ff",
      comment: "#768390",
      type: "#f69d50",
      function: "#dcbdfb",
      variable: "#adbac7",
      operator: "#f47067",
      property: "#6cb6ff",
      error: "#e5534b",
    },
  }),
  buildStarterTheme({
    id: "gruvbox-dark",
    label: "Gruvbox Dark",
    name: "Gruvbox Dark",
    appearance: "dark",
    tags: ["gruvbox", "retro", "warm", "earthy"],
    colors: {
      background: "#282828",
      foreground: "#ebdbb2",
      selection: "#504945",
      activeLine: "#3c3836",
    },
    tokens: {
      keyword: "#fb4934",
      string: "#b8bb26",
      number: "#d3869b",
      comment: "#928374",
      type: "#fabd2f",
      function: "#8ec07c",
      variable: "#83a598",
      operator: "#fe8019",
      property: "#83a598",
      error: "#fb4934",
    },
  }),
  buildStarterTheme({
    id: "rose-pine",
    label: "Rosé Pine",
    name: "Rosé Pine",
    appearance: "dark",
    tags: ["rose", "pine", "muted", "minimal"],
    colors: {
      background: "#191724",
      foreground: "#e0def4",
      selection: "#403d52",
      activeLine: "#26233a",
    },
    tokens: {
      keyword: "#31748f",
      string: "#f6c177",
      number: "#c4a7e7",
      comment: "#6e6a86",
      type: "#9ccfd8",
      function: "#ebbcba",
      variable: "#e0def4",
      operator: "#908caa",
      property: "#9ccfd8",
      error: "#eb6f92",
    },
  }),
  buildStarterTheme({
    id: "rose-pine-moon",
    label: "Rosé Pine Moon",
    name: "Rosé Pine Moon",
    appearance: "dark",
    tags: ["rose", "pine", "moon", "twilight"],
    colors: {
      background: "#232136",
      foreground: "#e0def4",
      selection: "#44415a",
      activeLine: "#2a273f",
    },
    tokens: {
      keyword: "#3e8fb0",
      string: "#f6c177",
      number: "#c4a7e7",
      comment: "#6e6a86",
      type: "#9ccfd8",
      function: "#ea9a97",
      variable: "#e0def4",
      operator: "#908caa",
      property: "#9ccfd8",
      error: "#eb6f92",
    },
  }),
  buildStarterTheme({
    id: "kanagawa-wave",
    label: "Kanagawa Wave",
    name: "Kanagawa Wave",
    appearance: "dark",
    tags: ["kanagawa", "wave", "ink", "japanese"],
    colors: {
      background: "#1f1f28",
      foreground: "#dcd7ba",
      selection: "#2d4f67",
      activeLine: "#2a2a37",
    },
    tokens: {
      keyword: "#957fb8",
      string: "#98bb6c",
      number: "#d27e99",
      comment: "#727169",
      type: "#7aa89f",
      function: "#7e9cd8",
      variable: "#dcd7ba",
      operator: "#c0a36e",
      property: "#e6c384",
      error: "#e82424",
    },
  }),
  buildStarterTheme({
    id: "ayu-dark",
    label: "Ayu Dark",
    name: "Ayu Dark",
    appearance: "dark",
    tags: ["ayu", "amber", "obsidian", "crisp"],
    colors: {
      background: "#0b0e14",
      foreground: "#bfbdb6",
      selection: "#253340",
      activeLine: "#131721",
    },
    tokens: {
      keyword: "#ff8f40",
      string: "#aad94c",
      number: "#d2a6ff",
      comment: "#636a72",
      type: "#59c2ff",
      function: "#ffb454",
      variable: "#bfbdb6",
      operator: "#f29668",
      property: "#39bae6",
      error: "#d95757",
    },
  }),
  buildStarterTheme({
    id: "solarized-dark",
    label: "Solarized Dark",
    name: "Solarized Dark",
    appearance: "dark",
    tags: ["solarized", "teal", "classic", "scientific"],
    colors: {
      background: "#002b36",
      foreground: "#93a1a1",
      selection: "#073642",
      activeLine: "#073642",
    },
    tokens: {
      keyword: "#859900",
      string: "#2aa198",
      number: "#d33682",
      comment: "#657b83",
      type: "#b58900",
      function: "#268bd2",
      variable: "#839496",
      operator: "#859900",
      property: "#268bd2",
      error: "#dc322f",
    },
  }),
  buildStarterTheme({
    id: "monokai",
    label: "Monokai",
    name: "Monokai",
    appearance: "dark",
    tags: ["monokai", "classic", "vivid", "magenta"],
    colors: {
      background: "#272822",
      foreground: "#f8f8f2",
      selection: "#49483e",
      activeLine: "#3e3d32",
    },
    tokens: {
      keyword: "#f92672",
      string: "#e6db74",
      number: "#ae81ff",
      comment: "#75715e",
      type: "#66d9ef",
      function: "#a6e22e",
      variable: "#f8f8f2",
      operator: "#f92672",
      property: "#fd971f",
      error: "#f92672",
    },
  }),
  buildStarterTheme({
    id: "everforest-dark",
    label: "Everforest Dark",
    name: "Everforest Dark",
    appearance: "dark",
    tags: ["everforest", "green", "forest", "calm"],
    colors: {
      background: "#2d353b",
      foreground: "#d3c6aa",
      selection: "#543a48",
      activeLine: "#343f44",
    },
    tokens: {
      keyword: "#e67e80",
      string: "#a7c080",
      number: "#d699b6",
      comment: "#859289",
      type: "#dbbc7f",
      function: "#83c092",
      variable: "#d3c6aa",
      operator: "#e69875",
      property: "#7fbbb3",
      error: "#e67e80",
    },
  }),
  buildStarterTheme({
    id: "night-owl",
    label: "Night Owl",
    name: "Night Owl",
    appearance: "dark",
    tags: ["night", "owl", "navy", "accessible"],
    colors: {
      background: "#011627",
      foreground: "#d6deeb",
      selection: "#1d3b53",
      activeLine: "#0b2942",
    },
    tokens: {
      keyword: "#c792ea",
      string: "#ecc48d",
      number: "#f78c6c",
      comment: "#637777",
      type: "#ffcb8b",
      function: "#82aaff",
      variable: "#d6deeb",
      operator: "#7fdbca",
      property: "#addb67",
      error: "#ef5350",
    },
  }),
  buildStarterTheme({
    id: "vesper",
    label: "Vesper",
    name: "Vesper",
    appearance: "dark",
    tags: ["vesper", "minimal", "obsidian", "peppermint"],
    colors: {
      background: "#101010",
      foreground: "#ffffff",
      selection: "#2e2e2e",
      activeLine: "#1c1c1c",
    },
    tokens: {
      keyword: "#a0a0a0",
      string: "#99ffe4",
      number: "#ffc799",
      comment: "#707070",
      type: "#ffc799",
      function: "#ffc799",
      variable: "#ffffff",
      operator: "#a0a0a0",
      property: "#d4d4d4",
      error: "#ff8080",
    },
  }),
  buildStarterTheme({
    id: "poimandres",
    label: "Poimandres",
    name: "Poimandres",
    appearance: "dark",
    tags: ["poimandres", "minimal", "mint", "semantic"],
    colors: {
      background: "#1b1e28",
      foreground: "#a6accd",
      selection: "#303340",
      activeLine: "#252b37",
    },
    tokens: {
      keyword: "#5de4c7",
      string: "#5de4c7",
      number: "#5de4c7",
      comment: "#767c9d",
      type: "#add7ff",
      function: "#add7ff",
      variable: "#e4f0fb",
      operator: "#91b4d5",
      property: "#89ddff",
      error: "#d0679d",
    },
  }),
  buildStarterTheme({
    id: "vscode-light-plus",
    label: "VS Code Light+",
    name: "Light+ (default light)",
    appearance: "light",
    tags: ["vscode", "default", "baseline", "microsoft"],
    colors: {
      background: "#ffffff",
      foreground: "#000000",
      selection: "#add6ff",
      activeLine: "#f3f3f3",
    },
    tokens: {
      keyword: "#0000ff",
      string: "#a31515",
      number: "#098658",
      comment: "#008000",
      type: "#267f99",
      function: "#795e26",
      variable: "#001080",
      operator: "#000000",
      property: "#001080",
      error: "#cd3131",
    },
  }),
  buildStarterTheme({
    id: "catppuccin-latte",
    label: "Catppuccin Latte",
    name: "Catppuccin Latte",
    appearance: "light",
    tags: ["catppuccin", "latte", "pastel", "soft"],
    colors: {
      background: "#eff1f5",
      foreground: "#4c4f69",
      selection: "#ccd0da",
      activeLine: "#e6e9ef",
    },
    tokens: {
      keyword: "#8839ef",
      string: "#40a02b",
      number: "#fe640b",
      comment: "#7c7f93",
      type: "#df8e1d",
      function: "#1e66f5",
      variable: "#4c4f69",
      operator: "#04a5e5",
      property: "#7287fd",
      error: "#d20f39",
    },
  }),
  buildStarterTheme({
    id: "github-light-default",
    label: "GitHub Light Default",
    name: "GitHub Light Default",
    appearance: "light",
    tags: ["github", "primer", "clean", "white"],
    colors: {
      background: "#ffffff",
      foreground: "#1f2328",
      selection: "#b6e3ff",
      activeLine: "#f6f8fa",
    },
    tokens: {
      keyword: "#cf222e",
      string: "#0a3069",
      number: "#0550ae",
      comment: "#6e7781",
      type: "#953800",
      function: "#8250df",
      variable: "#1f2328",
      operator: "#cf222e",
      property: "#0550ae",
      error: "#a40e26",
    },
  }),
  buildStarterTheme({
    id: "rose-pine-dawn",
    label: "Rosé Pine Dawn",
    name: "Rosé Pine Dawn",
    appearance: "light",
    tags: ["rose", "pine", "dawn", "warm"],
    colors: {
      background: "#faf4ed",
      foreground: "#575279",
      selection: "#dfdad9",
      activeLine: "#f2e9e1",
    },
    tokens: {
      keyword: "#286983",
      string: "#ea9d34",
      number: "#907aa9",
      comment: "#797593",
      type: "#56949f",
      function: "#d7827e",
      variable: "#575279",
      operator: "#797593",
      property: "#56949f",
      error: "#b4637a",
    },
  }),
  buildStarterTheme({
    id: "gruvbox-light",
    label: "Gruvbox Light",
    name: "Gruvbox Light",
    appearance: "light",
    tags: ["gruvbox", "retro", "warm", "parchment"],
    colors: {
      background: "#fbf1c7",
      foreground: "#3c3836",
      selection: "#d5c4a1",
      activeLine: "#ebdbb2",
    },
    tokens: {
      keyword: "#9d0006",
      string: "#79740e",
      number: "#8f3f71",
      comment: "#7c6f64",
      type: "#b57614",
      function: "#427b58",
      variable: "#076678",
      operator: "#af3a03",
      property: "#076678",
      error: "#9d0006",
    },
  }),
  buildStarterTheme({
    id: "solarized-light",
    label: "Solarized Light",
    name: "Solarized Light",
    appearance: "light",
    tags: ["solarized", "classic", "cream", "scientific"],
    colors: {
      background: "#fdf6e3",
      foreground: "#586e75",
      selection: "#eee8d5",
      activeLine: "#eee8d5",
    },
    tokens: {
      keyword: "#859900",
      string: "#2aa198",
      number: "#d33682",
      comment: "#839496",
      type: "#b58900",
      function: "#268bd2",
      variable: "#586e75",
      operator: "#859900",
      property: "#268bd2",
      error: "#dc322f",
    },
  }),
  buildStarterTheme({
    id: "tokyo-night-day",
    label: "Tokyo Night Day",
    name: "Tokyo Night Day",
    appearance: "light",
    tags: ["tokyo", "day", "cool", "blue"],
    colors: {
      background: "#e1e2e7",
      foreground: "#3760bf",
      selection: "#b7c1e3",
      activeLine: "#d5d6db",
    },
    tokens: {
      keyword: "#9854f1",
      string: "#587539",
      number: "#b15c00",
      comment: "#6172b0",
      type: "#007197",
      function: "#2e7de9",
      variable: "#3760bf",
      operator: "#006a83",
      property: "#387068",
      error: "#f52a65",
    },
  }),
  buildStarterTheme({
    id: "one-light",
    label: "One Light",
    name: "One Light",
    appearance: "light",
    tags: ["atom", "one", "clean", "balanced"],
    colors: {
      background: "#fafafa",
      foreground: "#383a42",
      selection: "#e5e5e6",
      activeLine: "#f0f0f1",
    },
    tokens: {
      keyword: "#a626a4",
      string: "#50a14f",
      number: "#986801",
      comment: "#696c77",
      type: "#c18401",
      function: "#4078f2",
      variable: "#e45649",
      operator: "#0184bc",
      property: "#986801",
      error: "#ca1243",
    },
  }),
]);

export const defaultFamousThemeId = famousThemes[0].id;

export const isFamousThemeId = (input: string): input is FamousThemeId =>
  famousThemes.some((theme) => theme.id === input);

export const resolveFamousThemeId = (input: string): FamousThemeId => {
  const theme = famousThemes.find((item) => item.id === input);
  return theme ? theme.id : defaultFamousThemeId;
};

const normalizeSearchText = (value: string): string =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

// Keep search results stable when switching display languages.
const appearanceTerms = new Map<string, FamousThemeAppearance>();
for (const messages of Object.values(MESSAGE_CATALOGS)) {
  appearanceTerms.set(normalizeSearchText(messages["composer.appearanceDark"]), "dark");
  appearanceTerms.set(normalizeSearchText(messages["composer.appearanceLight"]), "light");
}

const searchIndex = new Map(
  famousThemes.map((theme) => {
    const notes = Object.values(MESSAGE_CATALOGS).map((messages) =>
      normalizeSearchText(messages[`famous.${theme.id}.note`]),
    );
    const text = normalizeSearchText(
      [theme.label, theme.id, theme.appearance, ...theme.tags].join(" "),
    );
    return [theme.id, { text, notes }] as const;
  }),
);

export const filterFamousThemes = (
  themes: readonly FamousTheme[],
  query: string,
  appearance: FamousThemeAppearanceFilter = "all",
): FamousTheme[] => {
  const phrase = normalizeSearchText(query.trim());
  const tokens = phrase.split(/\s+/);

  return themes.filter((theme) => {
    if (appearance !== "all" && theme.appearance !== appearance) return false;
    if (!phrase) return true;
    const entry = searchIndex.get(theme.id);
    if (!entry) return false;
    // "Dark red" can describe a light theme even though "dark" alone is a filter.
    if (tokens.length > 1 && entry.notes.some((note) => note.includes(phrase))) return true;
    return tokens.every((token) => {
      const mode = appearanceTerms.get(token);
      if (mode) return theme.appearance === mode;
      return entry.text.includes(token) || entry.notes.some((note) => note.includes(token));
    });
  });
};
