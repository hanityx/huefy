type EditorFontSource = "bundled" | "on-demand" | "local";

export type EditorFontOption = {
  readonly family: string;
  readonly label: string;
  readonly source: EditorFontSource;
  readonly packageName: string | null;
  readonly license: string;
  readonly ligatures: boolean;
};

export const EDITOR_FONT_OPTIONS: readonly EditorFontOption[] = Object.freeze([
  Object.freeze({
    family: "Geist Mono",
    label: "Geist Mono",
    source: "bundled",
    packageName: "@fontsource/geist-mono",
    license: "SIL OFL 1.1",
    ligatures: true,
  }),
  Object.freeze({
    family: "JetBrains Mono",
    label: "JetBrains Mono",
    source: "on-demand",
    packageName: "@fontsource/jetbrains-mono",
    license: "SIL OFL 1.1",
    ligatures: true,
  }),
  Object.freeze({
    family: "Fira Code",
    label: "Fira Code",
    source: "on-demand",
    packageName: "@fontsource/fira-code",
    license: "SIL OFL 1.1",
    ligatures: true,
  }),
  Object.freeze({
    family: "Cascadia Code",
    label: "Cascadia Code",
    source: "on-demand",
    packageName: "@fontsource/cascadia-code",
    license: "SIL OFL 1.1",
    ligatures: true,
  }),
  Object.freeze({
    family: "Monaspace Neon",
    label: "Monaspace Neon",
    source: "on-demand",
    packageName: "@fontsource/monaspace-neon",
    license: "SIL OFL 1.1",
    ligatures: true,
  }),
  Object.freeze({
    family: "Victor Mono",
    label: "Victor Mono",
    source: "on-demand",
    packageName: "@fontsource/victor-mono",
    license: "SIL OFL 1.1",
    ligatures: true,
  }),
  Object.freeze({
    family: "Maple Mono",
    label: "Maple Mono",
    source: "on-demand",
    packageName: "@fontsource/maple-mono",
    license: "SIL OFL 1.1",
    ligatures: true,
  }),
  Object.freeze({
    family: "Commit Mono",
    label: "Commit Mono",
    source: "on-demand",
    packageName: "@fontsource/commit-mono",
    license: "SIL OFL 1.1",
    ligatures: true,
  }),
  Object.freeze({
    family: "IBM Plex Mono",
    label: "IBM Plex Mono",
    source: "on-demand",
    packageName: "@fontsource/ibm-plex-mono",
    license: "SIL OFL 1.1",
    ligatures: false,
  }),
  Object.freeze({
    family: "Source Code Pro",
    label: "Source Code Pro",
    source: "on-demand",
    packageName: "@fontsource/source-code-pro",
    license: "SIL OFL 1.1",
    ligatures: false,
  }),
  Object.freeze({
    family: "Intel One Mono",
    label: "Intel One Mono",
    source: "on-demand",
    packageName: "@fontsource/intel-one-mono",
    license: "SIL OFL 1.1",
    ligatures: false,
  }),
  Object.freeze({
    family: "Roboto Mono",
    label: "Roboto Mono",
    source: "on-demand",
    packageName: "@fontsource/roboto-mono",
    license: "SIL OFL 1.1",
    ligatures: false,
  }),
  Object.freeze({
    family: "Inconsolata",
    label: "Inconsolata",
    source: "on-demand",
    packageName: "@fontsource/inconsolata",
    license: "SIL OFL 1.1",
    ligatures: false,
  }),
  Object.freeze({
    family: "Martian Mono",
    label: "Martian Mono",
    source: "on-demand",
    packageName: "@fontsource/martian-mono",
    license: "SIL OFL 1.1",
    ligatures: false,
  }),
  Object.freeze({
    family: "Red Hat Mono",
    label: "Red Hat Mono",
    source: "on-demand",
    packageName: "@fontsource/red-hat-mono",
    license: "SIL OFL 1.1",
    ligatures: false,
  }),
  Object.freeze({
    family: "DM Mono",
    label: "DM Mono",
    source: "on-demand",
    packageName: "@fontsource/dm-mono",
    license: "SIL OFL 1.1",
    ligatures: false,
  }),
  Object.freeze({
    family: "Azeret Mono",
    label: "Azeret Mono",
    source: "on-demand",
    packageName: "@fontsource/azeret-mono",
    license: "SIL OFL 1.1",
    ligatures: false,
  }),
  Object.freeze({
    family: "SF Mono",
    label: "SF Mono (Local)",
    source: "local",
    packageName: null,
    license: "Local OS font (not bundled)",
    ligatures: false,
  }),
]);

export const findEditorFontOption = (family: string): EditorFontOption | undefined => {
  const normalized = family.trim().toLowerCase();
  return EDITOR_FONT_OPTIONS.find((option) => option.family.toLowerCase() === normalized);
};
