import { useCallback, useMemo } from "react";
import type { ExportFormat } from "@/features/export/exportFormats";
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
  exportTerminalBundle: () => void;
  exportTarget: (targetId: ExportTargetId) => void;
  exportFormat: (format: ExportFormat) => void;
};

const TARGET_TOAST_KEYS: Readonly<Record<ExportTargetId, MessageKey>> = Object.freeze({
  jetbrains: "export.actionHelper.jetbrains",
  nvim: "export.actionHelper.nvim",
  zed: "export.actionHelper.zed",
  iterm2: "toast.iterm2Downloaded",
  windowsterminal: "toast.windowsTerminalDownloaded",
  alacritty: "toast.alacrittyDownloaded",
  kitty: "toast.kittyDownloaded",
  ghostty: "export.actionHelper.ghostty",
  cmux: "export.actionHelper.cmux",
  wezterm: "export.actionHelper.wezterm",
  warp: "export.actionHelper.warp",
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

  const exportFormat = useCallback(
    (format: ExportFormat) => {
      switch (format) {
        case "vscodejson":
          exportThemeJson();
          return;
        case "settings":
          void copyConfig();
          return;
        case "terminalbundle":
          exportTerminalBundle();
          return;
        default:
          exportTarget(format);
          return;
      }
    },
    [copyConfig, exportTarget, exportTerminalBundle, exportThemeJson],
  );

  return useMemo(
    () => ({
      copyConfig,
      exportThemeJson,
      exportTerminalBundle,
      exportTarget,
      exportFormat,
    }),
    [copyConfig, exportFormat, exportTarget, exportTerminalBundle, exportThemeJson],
  );
};
