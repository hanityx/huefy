export type EditorFontLoadStatus = "idle" | "loading" | "loaded" | "error";

export type EditorFontFaceSetLike = {
  load?: (font: string, text?: string) => Promise<unknown>;
  ready?: Promise<unknown>;
};

export type EditorFontLoaderMap = Record<string, () => Promise<unknown>>;

// Extension webview build uses only the bundled Geist Sans / Geist Mono faces
// and never mounts the web-only EditorFontSwitcher, so keep dynamic @fontsource/*
// font chunks out of the packaged VSIX bundle.
export const ensureEditorFontLoaded: (
  fontFamily: string,
  options?: {
    fontSet?: EditorFontFaceSetLike | null;
    loaders?: EditorFontLoaderMap;
  },
) => Promise<boolean> = async () => false;

export const getEditorFontStatus: (family: string) => EditorFontLoadStatus = () => "loaded";

export const subscribeEditorFontStatus: (listener: () => void) => () => void = () => () => {};

export const resetEditorFontLoaderForTests = (): void => {};
