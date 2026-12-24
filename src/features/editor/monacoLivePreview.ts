import { tokenKeys, type Theme, type TokenKey } from "@/shared/model/models";

export type MonacoLivePreviewTelemetry = {
  livePreviewActive: boolean;
  paintsTotal: number;
  commitsTotal: number;
  remeasureFontsCalls: number;
};

type GlobalWithMonacoTelemetry = typeof globalThis & {
  __huefyMonacoTelemetry?: MonacoLivePreviewTelemetry;
};

export type MonacoFontSetLike = {
  ready?: Promise<unknown>;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
};

const getThemeColorSignature = (theme: Theme): string =>
  [
    theme.appearanceHint?.mode,
    theme.ui.background,
    theme.ui.foreground,
    theme.ui.activeLine,
    theme.ui.selection,
    ...tokenKeys.map((key) => theme.tokens[key].color),
  ]
    .join("|")
    .toLowerCase();

export const resolveMonacoTokenTypeToRole = (tokenType: string): TokenKey | null => {
  const normalized = tokenType.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized.startsWith("comment")) return "comment";
  if (normalized.startsWith("string.key")) return "property";
  if (normalized.startsWith("string") || normalized.startsWith("regexp")) return "string";
  if (normalized.startsWith("keyword.operator")) return "operator";
  if (normalized.startsWith("keyword") || normalized.startsWith("tag")) return "keyword";
  if (normalized.startsWith("number") || normalized.startsWith("constant")) return "number";
  if (
    normalized.startsWith("type") ||
    normalized.startsWith("class") ||
    normalized.startsWith("interface") ||
    normalized.startsWith("enum") ||
    normalized.startsWith("namespace")
  ) {
    return "type";
  }
  if (normalized.startsWith("function") || normalized.startsWith("method")) return "function";
  if (
    normalized.startsWith("property") ||
    normalized.startsWith("attribute") ||
    normalized.startsWith("member") ||
    normalized.startsWith("key")
  ) {
    return "property";
  }
  if (normalized.startsWith("operator") || normalized.startsWith("delimiter")) return "operator";
  if (normalized.startsWith("invalid")) return "error";
  if (
    normalized.startsWith("variable") ||
    normalized.startsWith("identifier") ||
    normalized.startsWith("parameter") ||
    normalized.startsWith("support.variable")
  ) {
    return "variable";
  }
  return null;
};

export const createMonacoTelemetry = (): MonacoLivePreviewTelemetry => ({
  livePreviewActive: false,
  paintsTotal: 0,
  commitsTotal: 0,
  remeasureFontsCalls: 0,
});

export const getOrCreateMonacoTelemetry = (
  targetGlobal: typeof globalThis = globalThis,
): MonacoLivePreviewTelemetry => {
  const scoped = targetGlobal as GlobalWithMonacoTelemetry;
  if (!scoped.__huefyMonacoTelemetry) {
    scoped.__huefyMonacoTelemetry = createMonacoTelemetry();
  }
  return scoped.__huefyMonacoTelemetry;
};

export const attachMonacoFontRemeasure = (
  fontSet: MonacoFontSetLike | null | undefined,
  onRemeasure: () => void,
): (() => void) => {
  if (!fontSet) {
    return () => {};
  }

  let disposed = false;
  const runRemeasure = () => {
    if (disposed) return;
    onRemeasure();
  };

  if (fontSet.ready) {
    void fontSet.ready.then(runRemeasure).catch(() => {});
  }
  fontSet.addEventListener?.("loadingdone", runRemeasure);

  return () => {
    disposed = true;
    fontSet.removeEventListener?.("loadingdone", runRemeasure);
  };
};

export type MonacoLivePreviewController = ReturnType<typeof createMonacoLivePreviewController>;

export function createMonacoLivePreviewController({
  initialTheme,
  paintTheme,
  telemetry = createMonacoTelemetry(),
}: {
  initialTheme: Theme;
  paintTheme: (theme: Theme) => void;
  telemetry?: MonacoLivePreviewTelemetry;
}) {
  // The editor was created with initialTheme. A frame can change the painted
  // palette without committing an edit, and release can carry a final move.
  let painted = getThemeColorSignature(initialTheme);
  let committed = painted;

  function paintIfChanged(theme: Theme) {
    const next = getThemeColorSignature(theme);
    if (next === painted) return;
    paintTheme(theme);
    painted = next;
    telemetry.paintsTotal += 1;
  }

  return {
    updateLiveTheme(theme: Theme) {
      telemetry.livePreviewActive = true;
      paintIfChanged(theme);
    },
    commitTheme(theme: Theme) {
      telemetry.livePreviewActive = false;
      paintIfChanged(theme);
      if (committed === painted) return;
      committed = painted;
      telemetry.commitsTotal += 1;
    },
    recordRemeasureFonts() {
      telemetry.remeasureFontsCalls += 1;
    },
    dispose() {
      telemetry.livePreviewActive = false;
    },
  };
}
