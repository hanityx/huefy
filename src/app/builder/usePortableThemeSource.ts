import { useCallback, useEffect, useMemo, useState } from "react";
import { downloadContent } from "@/app/exports/useThemeExports";
import { registerPortableSourceMeta } from "@/features/builder/builderThemeImport";
import { toFileBaseName } from "@/shared/infra/fileName";
import {
  buildPreservedVsCodeDocument,
  inspectPortableSource,
  normalizePortableRgb,
} from "@/shared/infra/portableVsCodeTheme";
import { loadPortableSourceBaseline, savePortableSourceBaseline } from "@/shared/infra/storage";
import { parseVsCodeThemeValue } from "@/shared/infra/vscodeParser";
import {
  tokenKeys,
  withPaletteBase,
  withoutPortableSource,
  type PortableSourceRole,
  type Theme,
} from "@/shared/model/models";
import type { PortableSourceEditor } from "@/shared/ui/panelContracts";

type PortableBaseline = { id: string; theme: Theme };
type Session = {
  base: PortableBaseline;
  document: Record<string, unknown>;
  baselineSaved: boolean;
};

// LandingRoot unmounts Studio on same-document route changes. Keep only the
// active original in this tab's module, never in browser storage. A real page
// reload starts a fresh module and still requires the same file to be attached.
let tabSourceSession: Session | null = null;

const projectOriginal = (document: Record<string, unknown>, fallback: Theme) =>
  parseVsCodeThemeValue(document, {
    ...fallback,
    tokens: Object.fromEntries(
      tokenKeys.map((key) => [key, { ...fallback.tokens[key], locked: false }]),
    ) as Theme["tokens"],
  });

const samePaletteAndTypography = (a: Theme, b: Theme): boolean =>
  (Object.keys(a.ui) as Array<keyof Theme["ui"]>).every((key) => a.ui[key] === b.ui[key]) &&
  tokenKeys.every((key) => a.tokens[key].color === b.tokens[key].color) &&
  (Object.keys(a.typography) as Array<keyof Theme["typography"]>).every(
    (key) => a.typography[key] === b.typography[key],
  );

export const usePortableThemeSource = ({
  theme,
  pushTheme,
  showOriginal,
}: {
  theme: Theme;
  pushTheme: (theme: Theme) => void;
  showOriginal: (theme: Theme) => void;
}): PortableSourceEditor => {
  const pointer = theme.meta.portableSource;
  const [session, setSession] = useState<Session | null>(() =>
    pointer && tabSourceSession?.base.id === pointer.id ? tabSourceSession : null,
  );
  const [remembered, setRemembered] = useState<PortableBaseline | null>(() => {
    const id = theme.meta.portableSource?.id;
    const saved = id && loadPortableSourceBaseline(id);
    return id && saved ? { id, theme: saved } : null;
  });
  // Tracks whether the attached session was observed clean in this tab session
  // (meaning Undo can still step back over subsequent general palette edits).
  const [sessionObservedCleanId, setSessionObservedCleanId] = useState<string | null>(null);
  const current = pointer && session?.base.id === pointer.id ? session : null;
  // Replacing the source or resetting to a non-portable theme drops the old original.
  if (session && !current) setSession(null);
  if (sessionObservedCleanId && !pointer?.id) setSessionObservedCleanId(null);
  useEffect(() => {
    tabSourceSession = current;
  }, [current]);
  const pointerId = pointer?.id;
  const savedComparison = useMemo(() => {
    if (!pointerId) return null;
    if (remembered?.id === pointerId) return remembered.theme;
    // A recovery pin carries its own comparison palette. The single active
    // baseline may already belong to a different file in another tab.
    if (theme.meta.pinId && theme.meta.paletteBase) return { ...theme, ...theme.meta.paletteBase };
    return loadPortableSourceBaseline(pointerId);
  }, [pointerId, remembered, theme]);
  const sourceName = current?.base.theme.name ?? savedComparison?.name ?? null;

  const importOriginal = useCallback(
    (document: Record<string, unknown>, label: string, id: string) => {
      // Reattaching the exact or reformatted semantic file must not reset edits.
      if (theme.meta.portableSource?.id === id) {
        const saved = savedComparison;
        if (!saved) return false;
        const base = { id, theme: saved };
        setSession({ base, document, baselineSaved: true });
        setRemembered(base);
        showOriginal(saved);
        return true;
      }
      const fallback = withoutPortableSource(theme);
      const original = withPaletteBase(projectOriginal(document, { ...fallback, name: label }));
      const base: PortableBaseline = { id, theme: original };
      setRemembered(base);
      setSession({ base, document, baselineSaved: savePortableSourceBaseline(id, original) });
      setSessionObservedCleanId(id);
      pushTheme({ ...original, meta: { ...original.meta, portableSource: { id, edits: {} } } });
      return true;
    },
    [theme, savedComparison, pushTheme, showOriginal],
  );

  const editable = useMemo(() => current && inspectPortableSource(current.document), [current]);
  const planned = useMemo(() => {
    if (!current || !pointer) return null;
    const document = buildPreservedVsCodeDocument(current.document, pointer.edits);
    if (!document) return null;
    return { document, theme: projectOriginal(document, current.base.theme) };
  }, [current, pointer]);

  const diverged = Boolean(
    current && (!planned || !samePaletteAndTypography(theme, planned.theme)),
  );
  if (current && !diverged && sessionObservedCleanId !== current.base.id) {
    setSessionObservedCleanId(current.base.id);
  }

  const canUndoDivergence = Boolean(current && sessionObservedCleanId === current.base.id);

  const editOriginal = useCallback(
    (role: PortableSourceRole, raw: string): boolean => {
      if (!current || !pointer || !editable || diverged) return false;
      const rgb = normalizePortableRgb(raw);
      const ability = editable[role];
      if (!rgb || "reason" in ability) return false;
      if ((pointer.edits[role] ?? ability.rgb) === rgb) return true;
      const edits = { ...pointer.edits, [role]: rgb };
      if (rgb === ability.rgb && !ability.multiple) delete edits[role];
      const nextDocument = buildPreservedVsCodeDocument(current.document, edits);
      if (!nextDocument) return false;
      // Display effective palette by applying source alpha once, using the
      // unedited source baseline for roles not declared by the source.
      const projected = projectOriginal(nextDocument, current.base.theme);
      pushTheme({
        ...projected,
        tokens: Object.fromEntries(
          tokenKeys.map((key) => [
            key,
            { ...projected.tokens[key], locked: theme.tokens[key].locked },
          ]),
        ) as Theme["tokens"],
        meta: { ...theme.meta, portableSource: { id: pointer.id, edits } },
      });
      return true;
    },
    [current, pointer, editable, diverged, pushTheme, theme],
  );

  const restoreOriginalEdits = useCallback((): boolean => {
    if (!current || !pointer || !planned) return false;
    setSessionObservedCleanId(current.base.id);
    pushTheme({
      ...planned.theme,
      tokens: Object.fromEntries(
        tokenKeys.map((key) => [
          key,
          { ...planned.theme.tokens[key], locked: theme.tokens[key].locked },
        ]),
      ) as Theme["tokens"],
      meta: { ...theme.meta, portableSource: { id: pointer.id, edits: pointer.edits } },
    });
    return true;
  }, [current, planned, pointer, pushTheme, theme]);

  const downloadOriginal = useCallback(() => {
    if (!planned || !current || diverged) return false;
    downloadContent(
      toFileBaseName(current.base.theme.name) + "-edited-original-color-theme.json",
      JSON.stringify(planned.document, null, 2) + "\n",
      "application/json",
    );
    return true;
  }, [current, diverged, planned]);

  const editor: PortableSourceEditor = {
    active: Boolean(pointer),
    sourceName,
    editable,
    diverged,
    resumeUnavailable: Boolean(pointer && !current),
    baselineUnavailable: Boolean(pointer && !current && !savedComparison),
    storageIssue: current?.baselineSaved === false,
    edits: pointer?.edits ?? {},
    importOriginal,
    editOriginal,
    downloadOriginal,
  };

  registerPortableSourceMeta(editor, {
    expectedId: pointer?.id ?? null,
    canUndoDivergence,
    restoreOriginalEdits,
  });

  return editor;
};
