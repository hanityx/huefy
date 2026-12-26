import { findEditorFontOption } from "@/shared/model/editorFonts";

export type EditorFontLoadStatus = "idle" | "loading" | "loaded" | "error";

export type EditorFontFaceLike = {
  family: string;
  weight?: string;
  style?: string;
  status: string;
  load?: () => Promise<unknown>;
};

export type EditorFontFaceSetLike = {
  load?: (font: string, text?: string) => Promise<unknown>;
  ready?: Promise<unknown>;
  add?: (face: EditorFontFaceLike) => unknown;
  delete?: (face: EditorFontFaceLike) => boolean;
  dispatchEvent?: (event: Event) => boolean;
  [Symbol.iterator]?: () => Iterator<EditorFontFaceLike>;
};

export type EditorFontLoaderMap = Record<string, () => Promise<unknown>>;

type FontFaceRuleSpec = {
  family: string;
  src: string;
  baseUrl: string;
  descriptors: FontFaceDescriptors;
};

type FontFaceConstructorLike = new (
  family: string,
  source: string,
  descriptors?: FontFaceDescriptors,
) => EditorFontFaceLike;

const DEFAULT_FONT_LOADERS: EditorFontLoaderMap = {
  "JetBrains Mono": () =>
    Promise.all([
      import("@fontsource/jetbrains-mono/latin-400.css"),
      import("@fontsource/jetbrains-mono/latin-500.css"),
      import("@fontsource/jetbrains-mono/latin-600.css"),
    ]),
  "Fira Code": () =>
    Promise.all([
      import("@fontsource/fira-code/latin-400.css"),
      import("@fontsource/fira-code/latin-500.css"),
      import("@fontsource/fira-code/latin-600.css"),
    ]),
  "Cascadia Code": () =>
    Promise.all([
      import("@fontsource/cascadia-code/latin-400.css"),
      import("@fontsource/cascadia-code/latin-500.css"),
      import("@fontsource/cascadia-code/latin-600.css"),
    ]),
  "Monaspace Neon": () =>
    Promise.all([
      import("@fontsource/monaspace-neon/latin-400.css"),
      import("@fontsource/monaspace-neon/latin-500.css"),
      import("@fontsource/monaspace-neon/latin-600.css"),
    ]),
  "Victor Mono": () =>
    Promise.all([
      import("@fontsource/victor-mono/latin-400.css"),
      import("@fontsource/victor-mono/latin-500.css"),
      import("@fontsource/victor-mono/latin-600.css"),
    ]),
  "Maple Mono": () =>
    Promise.all([
      import("@fontsource/maple-mono/latin-400.css"),
      import("@fontsource/maple-mono/latin-500.css"),
      import("@fontsource/maple-mono/latin-600.css"),
    ]),
  "Commit Mono": () =>
    Promise.all([
      import("@fontsource/commit-mono/latin-400.css"),
      import("@fontsource/commit-mono/latin-500.css"),
      import("@fontsource/commit-mono/latin-600.css"),
    ]),
  "IBM Plex Mono": () =>
    Promise.all([
      import("@fontsource/ibm-plex-mono/latin-400.css"),
      import("@fontsource/ibm-plex-mono/latin-500.css"),
      import("@fontsource/ibm-plex-mono/latin-600.css"),
    ]),
  "Source Code Pro": () =>
    Promise.all([
      import("@fontsource/source-code-pro/latin-400.css"),
      import("@fontsource/source-code-pro/latin-500.css"),
      import("@fontsource/source-code-pro/latin-600.css"),
    ]),
  "Intel One Mono": () =>
    Promise.all([
      import("@fontsource/intel-one-mono/latin-400.css"),
      import("@fontsource/intel-one-mono/latin-500.css"),
      import("@fontsource/intel-one-mono/latin-600.css"),
    ]),
  "Roboto Mono": () =>
    Promise.all([
      import("@fontsource/roboto-mono/latin-400.css"),
      import("@fontsource/roboto-mono/latin-500.css"),
      import("@fontsource/roboto-mono/latin-600.css"),
    ]),
  Inconsolata: () =>
    Promise.all([
      import("@fontsource/inconsolata/latin-400.css"),
      import("@fontsource/inconsolata/latin-500.css"),
      import("@fontsource/inconsolata/latin-600.css"),
    ]),
  "Martian Mono": () =>
    Promise.all([
      import("@fontsource/martian-mono/latin-400.css"),
      import("@fontsource/martian-mono/latin-500.css"),
      import("@fontsource/martian-mono/latin-600.css"),
    ]),
  "Red Hat Mono": () =>
    Promise.all([
      import("@fontsource/red-hat-mono/latin-400.css"),
      import("@fontsource/red-hat-mono/latin-500.css"),
      import("@fontsource/red-hat-mono/latin-600.css"),
    ]),
  "DM Mono": () =>
    Promise.all([
      import("@fontsource/dm-mono/latin-400.css"),
      import("@fontsource/dm-mono/latin-500.css"),
    ]),
  "Azeret Mono": () =>
    Promise.all([
      import("@fontsource/azeret-mono/latin-400.css"),
      import("@fontsource/azeret-mono/latin-500.css"),
      import("@fontsource/azeret-mono/latin-600.css"),
    ]),
};

const FONT_WEIGHTS_TO_LOAD = [400, 500, 600] as const;
const CSS_FONT_FACE_RULE = 5;

const loadedFonts = new Set<string>();
const inFlightFontLoads = new Map<string, Promise<boolean>>();
const fontStatusMap = new Map<string, EditorFontLoadStatus>();
const fontFaceSpecsByFamily = new Map<string, FontFaceRuleSpec[]>();
const recoveredFacesByFamily = new Map<string, EditorFontFaceLike[]>();
const statusListeners = new Set<() => void>();
let retrySequence = 0;

const normalizeFamilyName = (raw: string): string =>
  raw
    .trim()
    .replace(/^["']+|["']+$/g, "")
    .trim()
    .toLowerCase();

const isRegularWeight = (weight?: string): boolean => {
  const normalized = (weight ?? "400").trim().toLowerCase();
  return normalized === "400" || normalized === "normal" || normalized === "";
};

const isIterableFontSet = (
  fontSet?: EditorFontFaceSetLike | null,
): fontSet is EditorFontFaceSetLike & Iterable<EditorFontFaceLike> =>
  Boolean(fontSet && typeof fontSet[Symbol.iterator] === "function");

const getMatchingFaces = (
  family: string,
  fontSet?: EditorFontFaceSetLike | null,
): EditorFontFaceLike[] => {
  if (!isIterableFontSet(fontSet)) return [];
  const target = normalizeFamilyName(family);
  const matches: EditorFontFaceLike[] = [];
  for (const face of fontSet) {
    if (normalizeFamilyName(face.family) === target) {
      matches.push(face);
    }
  }
  return matches;
};

const hasVerifiedLoadedRegularFace = (
  family: string,
  fontSet?: EditorFontFaceSetLike | null,
): boolean => {
  const matches = getMatchingFaces(family, fontSet);
  if (matches.length === 0) return false;
  const regularFaces = matches.filter((face) => isRegularWeight(face.weight));
  if (regularFaces.length > 0) {
    return regularFaces.some((face) => face.status === "loaded");
  }
  return matches.some((face) => face.status === "loaded");
};

const hasErroredFaces = (family: string, fontSet?: EditorFontFaceSetLike | null): boolean =>
  getMatchingFaces(family, fontSet).some((face) => face.status === "error");

const notifyStatusListeners = () => {
  for (const listener of statusListeners) {
    listener();
  }
};

const setFontStatus = (family: string, status: EditorFontLoadStatus) => {
  if (fontStatusMap.get(family) === status) return;
  fontStatusMap.set(family, status);
  notifyStatusListeners();
};

const collectFontFaceSpecsFromDocument = (
  family: string,
  styleSheets?: ArrayLike<CSSStyleSheet>,
): { specs: FontFaceRuleSpec[]; dedicatedSheets: CSSStyleSheet[] } => {
  const sheets =
    styleSheets ?? (typeof document !== "undefined" ? document.styleSheets : undefined);
  if (!sheets) return { specs: [], dedicatedSheets: [] };

  const target = normalizeFamilyName(family);
  const specs: FontFaceRuleSpec[] = [];
  const dedicatedSheets: CSSStyleSheet[] = [];
  const fallbackBase =
    typeof document !== "undefined" && document.baseURI ? document.baseURI : "http://127.0.0.1/";

  for (let i = 0; i < sheets.length; i += 1) {
    const sheet = sheets[i];
    if (!sheet) continue;
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    if (!rules || rules.length === 0) continue;

    let allMatchingFontFace = true;
    let matchedAny = false;
    const sheetBase = sheet.href || fallbackBase;

    for (let j = 0; j < rules.length; j += 1) {
      const rule = rules[j] as CSSFontFaceRule | undefined;
      if (!rule || rule.type !== CSS_FONT_FACE_RULE || !rule.style) {
        allMatchingFontFace = false;
        continue;
      }
      const ruleFamily = normalizeFamilyName(rule.style.getPropertyValue("font-family") ?? "");
      if (ruleFamily !== target) {
        allMatchingFontFace = false;
        continue;
      }
      matchedAny = true;
      const src = rule.style.getPropertyValue("src")?.trim() ?? "";
      if (!src) continue;
      const weight = rule.style.getPropertyValue("font-weight")?.trim();
      const style = rule.style.getPropertyValue("font-style")?.trim();
      const display = rule.style.getPropertyValue("font-display")?.trim();
      const unicodeRange = rule.style.getPropertyValue("unicode-range")?.trim();
      const descriptors: FontFaceDescriptors = {};
      if (weight) descriptors.weight = weight;
      if (style) descriptors.style = style;
      if (
        display === "auto" ||
        display === "block" ||
        display === "fallback" ||
        display === "optional" ||
        display === "swap"
      ) {
        descriptors.display = display;
      }
      if (unicodeRange) descriptors.unicodeRange = unicodeRange;

      specs.push({
        family,
        src,
        baseUrl: sheetBase,
        descriptors,
      });
    }

    if (matchedAny && allMatchingFontFace) {
      dedicatedSheets.push(sheet);
    }
  }

  return { specs, dedicatedSheets };
};

export const rewriteFontFaceSrcForRetry = (
  src: string,
  baseUrl: string,
  retryToken: number,
): string =>
  src.replace(/url\(\s*(?:"([^"]+)"|'([^']+)'|([^)\s]+))\s*\)/gi, (full, q1, q2, q3) => {
    const rawUrl: string = (q1 ?? q2 ?? q3 ?? "").trim();
    if (!rawUrl || /^data:/i.test(rawUrl)) {
      return full;
    }
    try {
      const resolved = new URL(rawUrl, baseUrl);
      resolved.searchParams.set("huefy_font_retry", String(retryToken));
      return `url("${resolved.toString()}")`;
    } catch {
      return full;
    }
  });

const tryRecoverErroredFontFaces = async (
  family: string,
  fontSet: EditorFontFaceSetLike | null | undefined,
  options?: {
    fontFaceConstructor?: FontFaceConstructorLike;
    styleSheets?: ArrayLike<CSSStyleSheet>;
  },
): Promise<boolean> => {
  if (!fontSet || typeof fontSet.add !== "function") return false;
  const FaceCtor =
    options?.fontFaceConstructor ??
    (typeof FontFace !== "undefined"
      ? (FontFace as unknown as FontFaceConstructorLike)
      : undefined);
  if (!FaceCtor) return false;

  const collected = collectFontFaceSpecsFromDocument(family, options?.styleSheets);
  if (collected.specs.length > 0) {
    fontFaceSpecsByFamily.set(family, collected.specs);
  }
  const specs = fontFaceSpecsByFamily.get(family) ?? [];
  if (specs.length === 0) return false;

  const retryToken = ++retrySequence;
  const createdFaces: EditorFontFaceLike[] = [];

  for (const spec of specs) {
    const rewrittenSrc = rewriteFontFaceSrcForRetry(spec.src, spec.baseUrl, retryToken);
    createdFaces.push(new FaceCtor(family, rewrittenSrc, spec.descriptors));
  }

  const settled = await Promise.allSettled(
    createdFaces.map((face) =>
      typeof face.load === "function" ? face.load() : Promise.resolve(face),
    ),
  );

  const loadedFaces: EditorFontFaceLike[] = [];
  for (let i = 0; i < createdFaces.length; i += 1) {
    const outcome = settled[i];
    const face = createdFaces[i];
    if (outcome?.status === "fulfilled" && face.status === "loaded") {
      loadedFaces.push(face);
    }
  }

  const regularLoaded =
    loadedFaces.some((face) => isRegularWeight(face.weight)) ||
    (loadedFaces.length > 0 && !specs.some((spec) => isRegularWeight(spec.descriptors.weight)));

  if (!regularLoaded) {
    return false;
  }

  // Remove any previously added recovered faces for this family before installing the new ones.
  const previousRecovered = recoveredFacesByFamily.get(family) ?? [];
  for (const oldFace of previousRecovered) {
    try {
      fontSet.delete?.(oldFace);
    } catch {
      // Ignore delete failures on custom FontFaceSet doubles.
    }
  }

  for (const face of loadedFaces) {
    fontSet.add(face);
  }
  recoveredFacesByFamily.set(family, loadedFaces);

  // Disable dedicated @font-face-only error stylesheets so stale status="error" faces clear out.
  for (const sheet of collected.dedicatedSheets) {
    try {
      sheet.disabled = true;
    } catch {
      // Ignore read-only stylesheets.
    }
  }

  if (fontSet.ready) {
    try {
      await fontSet.ready;
    } catch {
      // Ignore ready rejection in constrained environments.
    }
  }

  if (typeof fontSet.dispatchEvent === "function" && typeof Event !== "undefined") {
    try {
      fontSet.dispatchEvent(new Event("loadingdone"));
    } catch {
      // Non-critical in environments where FontFaceSet.dispatchEvent rejects plain Event.
    }
  }

  return true;
};

const loadAndVerifyFontFaces = async (
  family: string,
  fontSet?: EditorFontFaceSetLike | null,
  options?: {
    fontFaceConstructor?: FontFaceConstructorLike;
    styleSheets?: ArrayLike<CSSStyleSheet>;
  },
): Promise<boolean> => {
  if (!fontSet) return true;

  // Snapshot @font-face specs right after CSS import so later retries still have URLs.
  const collected = collectFontFaceSpecsFromDocument(family, options?.styleSheets);
  if (collected.specs.length > 0) {
    fontFaceSpecsByFamily.set(family, collected.specs);
  }

  // If faces for this family already entered status="error" from an earlier failed attempt,
  // Chromium will not re-fetch CSS-connected FontFaces on fontSet.load() — construct fresh FontFaces.
  if (hasErroredFaces(family, fontSet)) {
    return tryRecoverErroredFontFaces(family, fontSet, options);
  }

  let regularLoadRejected = false;
  let anyLoadSucceededWithFace = false;
  let anyFaceStatusError = false;

  if (typeof fontSet.load === "function") {
    const outcomes = await Promise.allSettled(
      FONT_WEIGHTS_TO_LOAD.map((weight) => fontSet.load?.(`${weight} 15px "${family}"`)),
    );

    outcomes.forEach((outcome, idx) => {
      const weight = FONT_WEIGHTS_TO_LOAD[idx];
      if (outcome.status === "rejected") {
        if (weight === 400) regularLoadRejected = true;
        return;
      }
      if (Array.isArray(outcome.value)) {
        for (const item of outcome.value as EditorFontFaceLike[]) {
          if (item && typeof item === "object" && "status" in item) {
            if (item.status === "loaded") anyLoadSucceededWithFace = true;
            if (item.status === "error") anyFaceStatusError = true;
          }
        }
      }
    });
  }

  if (fontSet.ready) {
    try {
      await fontSet.ready;
    } catch {
      // Ignore FontFaceSet.ready rejection in constrained runtimes.
    }
  }

  if (isIterableFontSet(fontSet)) {
    if (hasVerifiedLoadedRegularFace(family, fontSet)) {
      return true;
    }
    // If regular weight failed or faces landed in error, do not report success; let caller evict & retry later.
    return false;
  }

  if (regularLoadRejected || (anyFaceStatusError && !anyLoadSucceededWithFace)) {
    return false;
  }

  return true;
};

export const ensureEditorFontLoaded = async (
  fontFamily: string,
  options?: {
    fontSet?: EditorFontFaceSetLike | null;
    loaders?: EditorFontLoaderMap;
    fontFaceConstructor?: FontFaceConstructorLike;
    styleSheets?: ArrayLike<CSSStyleSheet>;
  },
): Promise<boolean> => {
  const trimmed = fontFamily.trim();
  if (!trimmed) return false;

  const option = findEditorFontOption(trimmed);
  const canonicalFamily = option?.family ?? trimmed;
  const fontSet =
    options?.fontSet !== undefined
      ? options.fontSet
      : typeof document !== "undefined"
        ? (document.fonts as unknown as EditorFontFaceSetLike)
        : undefined;

  if (option?.source === "bundled") {
    const ok = await loadAndVerifyFontFaces(canonicalFamily, fontSet, options);
    if (ok) {
      setFontStatus(canonicalFamily, "loaded");
    }
    return ok;
  }

  const loaders = options?.loaders ?? DEFAULT_FONT_LOADERS;
  const loader = loaders[canonicalFamily];
  if (!loader) {
    return false;
  }

  const useDefaultCache = options?.loaders === undefined;
  if (useDefaultCache) {
    if (loadedFonts.has(canonicalFamily)) {
      if (!isIterableFontSet(fontSet) || hasVerifiedLoadedRegularFace(canonicalFamily, fontSet)) {
        return true;
      }
      loadedFonts.delete(canonicalFamily);
    }
    const inFlight = inFlightFontLoads.get(canonicalFamily);
    if (inFlight) {
      return inFlight;
    }
  }

  setFontStatus(canonicalFamily, "loading");

  const task = (async () => {
    try {
      await loader();
      const loaded = await loadAndVerifyFontFaces(canonicalFamily, fontSet, options);
      if (!loaded) {
        if (useDefaultCache) {
          loadedFonts.delete(canonicalFamily);
        }
        setFontStatus(canonicalFamily, "error");
        return false;
      }
      if (useDefaultCache) {
        loadedFonts.add(canonicalFamily);
      }
      setFontStatus(canonicalFamily, "loaded");
      return true;
    } catch (error) {
      if (useDefaultCache) {
        loadedFonts.delete(canonicalFamily);
      }
      setFontStatus(canonicalFamily, "error");
      throw error;
    } finally {
      if (useDefaultCache) {
        inFlightFontLoads.delete(canonicalFamily);
      }
    }
  })();

  if (useDefaultCache) {
    inFlightFontLoads.set(canonicalFamily, task);
  }

  return task;
};

export const getEditorFontStatus = (family: string): EditorFontLoadStatus => {
  const canonical = findEditorFontOption(family)?.family ?? family.trim();
  const option = findEditorFontOption(canonical);
  if (option?.source === "bundled") return "loaded";
  if (option?.source === "local") return "idle";
  return fontStatusMap.get(canonical) ?? "idle";
};

export const subscribeEditorFontStatus = (listener: () => void): (() => void) => {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
};

export const resetEditorFontLoaderForTests = (): void => {
  loadedFonts.clear();
  inFlightFontLoads.clear();
  fontStatusMap.clear();
  fontFaceSpecsByFamily.clear();
  recoveredFacesByFamily.clear();
  statusListeners.clear();
  retrySequence = 0;
};
