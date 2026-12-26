import { useCallback, useMemo } from "react";
import { downloadContent } from "@/shared/infra/downloadContent";
import { buildSettingsSnippet } from "@/shared/infra/vscode";
import {
  buildVsCodeTargetFile,
  buildTerminalBundleArchive,
  exportThemeTarget,
  type ExportTargetId,
} from "@/shared/targets";
import type { MessageKey } from "@/shared/model/i18n";
import type { Theme } from "@/shared/model/models";

type Translator = (key: MessageKey, params?: Record<string, string | number>) => string;

type UseThemeExportsParams = {
  theme: Theme;
  t: Translator;
  showToast: (message: string) => void;
};

export type ThemeExports = {
  copyConfig: () => Promise<void>;
  exportThemeJson: () => void;
  exportIterm2: () => void;
  exportWindowsTerminal: () => void;
  exportAlacritty: () => void;
  exportKitty: () => void;
  exportTerminalBundle: () => void;
  exportGhostty?: () => void;
  exportCmux?: () => void;
  exportJetBrains?: () => void;
  exportTarget?: (targetId: ExportTargetId) => void;
};

const TARGET_TOAST_KEYS: Readonly<Record<ExportTargetId, MessageKey>> = Object.freeze({
  iterm2: "toast.iterm2Downloaded",
  windowsterminal: "toast.windowsTerminalDownloaded",
  alacritty: "toast.alacrittyDownloaded",
  kitty: "toast.kittyDownloaded",
  ghostty: "export.actionHelper.ghostty",
  cmux: "export.actionHelper.cmux",
  jetbrains: "export.actionHelper.jetbrains",
});

export { downloadContent };

export const useThemeExports = ({ theme, t, showToast }: UseThemeExportsParams): ThemeExports => {
  const copyConfig = useCallback(async () => {
    const snippet = buildSettingsSnippet(theme);

    try {
      await navigator.clipboard.writeText(snippet);
      showToast(t("toast.snippetCopied"));
    } catch {
      showToast(t("toast.clipboardUnavailable"));
    }
  }, [showToast, t, theme]);

  const exportThemeJson = useCallback(() => {
    const file = buildVsCodeTargetFile(theme);
    downloadContent(file.filename, file.content, file.mimeType);
    showToast(t("toast.themeDownloaded"));
  }, [showToast, t, theme]);

  const exportTarget = useCallback(
    (targetId: ExportTargetId) => {
      const built = exportThemeTarget(theme, targetId);
      downloadContent(built.filename, built.content, built.mimeType);
      showToast(t(TARGET_TOAST_KEYS[targetId]));
    },
    [showToast, t, theme],
  );

  const exportTerminalBundle = useCallback(() => {
    const archive = buildTerminalBundleArchive(theme);
    downloadContent(archive.filename, archive.content, archive.mimeType);
    showToast(t("toast.terminalBundleDownloaded"));
  }, [showToast, t, theme]);

  return useMemo(
    () => ({
      copyConfig,
      exportThemeJson,
      exportIterm2: () => exportTarget("iterm2"),
      exportWindowsTerminal: () => exportTarget("windowsterminal"),
      exportAlacritty: () => exportTarget("alacritty"),
      exportKitty: () => exportTarget("kitty"),
      exportTerminalBundle,
      exportGhostty: () => exportTarget("ghostty"),
      exportCmux: () => exportTarget("cmux"),
      exportJetBrains: () => exportTarget("jetbrains"),
      exportTarget,
    }),
    [copyConfig, exportThemeJson, exportTerminalBundle, exportTarget],
  );
};
