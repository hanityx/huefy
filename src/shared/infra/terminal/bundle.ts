import type { Theme } from "@/shared/model/models";
import { buildTerminalFiles } from "@/shared/targets";

export type TerminalBundleFile = {
  filename: string;
  content: string;
  type: string;
};

export const buildTerminalBundleFiles = (theme: Theme): TerminalBundleFile[] =>
  buildTerminalFiles(theme).map(({ filename, content, mimeType }) => ({
    filename,
    content,
    type: mimeType,
  }));
