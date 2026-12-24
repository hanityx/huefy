import { downloadContent } from "@/shared/infra/downloadContent";
import { useCallback, type Dispatch, type SetStateAction } from "react";
import { toFileBaseName } from "@/shared/infra/fileName";
import {
  buildAlacrittyToml,
  buildItermcolors,
  buildKittyConf,
  buildWindowsTerminalJson,
} from "@/shared/infra/terminal";
import { buildSettingsSnippet, buildVsCodeThemeJson } from "@/shared/infra/vscode";
import {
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
  setStatus: Dispatch<SetStateAction<string>>;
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

export const useThemeExports = ({
  theme,
  t,
  showToast,
  setStatus,
}: UseThemeExportsParams): ThemeExports => {
  const copyConfig = useCallback(async () => {
    const snippet = buildSettingsSnippet(theme);

    try {
      await navigator.clipboard.writeText(snippet);
      setStatus(t("status.configCopied"));
      showToast(t("toast.snippetCopied"));
    } catch {
      setStatus(t("status.clipboardUnavailable"));
      showToast(t("toast.clipboardUnavailable"));
    }
  }, [setStatus, showToast, t, theme]);

  const exportThemeJson = useCallback(() => {
    const payload = JSON.stringify(buildVsCodeThemeJson(theme), null, 2);
    downloadContent(`${toFileBaseName(theme.name)}-color-theme.json`, payload, "application/json");
    showToast(t("toast.themeDownloaded"));
  }, [showToast, t, theme]);

  const exportIterm2 = useCallback(() => {
    downloadContent(
      `${toFileBaseName(theme.name)}.itermcolors`,
      buildItermcolors(theme),
      "application/xml",
    );
    showToast(t("toast.iterm2Downloaded"));
  }, [showToast, t, theme]);

  const exportWindowsTerminal = useCallback(() => {
    downloadContent(
      `${toFileBaseName(theme.name)}-windows-terminal.json`,
      buildWindowsTerminalJson(theme),
      "application/json",
    );
    showToast(t("toast.windowsTerminalDownloaded"));
  }, [showToast, t, theme]);

  const exportAlacritty = useCallback(() => {
    downloadContent(
      `${toFileBaseName(theme.name)}-alacritty.toml`,
      buildAlacrittyToml(theme),
      "text/plain;charset=utf-8",
    );
    showToast(t("toast.alacrittyDownloaded"));
  }, [showToast, t, theme]);

  const exportKitty = useCallback(() => {
    downloadContent(
      `${toFileBaseName(theme.name)}-kitty.conf`,
      buildKittyConf(theme),
      "text/plain;charset=utf-8",
    );
    showToast(t("toast.kittyDownloaded"));
  }, [showToast, t, theme]);

  const exportTarget = useCallback(
    (targetId: ExportTargetId) => {
      const built = exportThemeTarget(theme, targetId);
      downloadContent(built.filename, built.content, built.mimeType);
      showToast(t(TARGET_TOAST_KEYS[targetId]));
    },
    [showToast, t, theme],
  );

  const exportGhostty = useCallback(() => {
    exportTarget("ghostty");
  }, [exportTarget]);

  const exportCmux = useCallback(() => {
    exportTarget("cmux");
  }, [exportTarget]);

  const exportJetBrains = useCallback(() => {
    exportTarget("jetbrains");
  }, [exportTarget]);

  // Single combined JSON bundle archive avoids triggering 4+ simultaneous browser downloads.
  const exportTerminalBundle = useCallback(() => {
    const archive = buildTerminalBundleArchive(theme);
    downloadContent(archive.filename, archive.content, archive.mimeType);
    setStatus(t("status.terminalBundleExported"));
    showToast(t("toast.terminalBundleDownloaded"));
  }, [setStatus, showToast, t, theme]);

  return {
    copyConfig,
    exportThemeJson,
    exportIterm2,
    exportWindowsTerminal,
    exportAlacritty,
    exportKitty,
    exportTerminalBundle,
    exportGhostty,
    exportCmux,
    exportJetBrains,
    exportTarget,
  };
};
