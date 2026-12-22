import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildTerminalBundleFiles } from "../src/shared/infra/terminal/bundle";
import { buildAlacrittyToml } from "../src/shared/infra/terminal/alacritty";
import { buildItermcolors } from "../src/shared/infra/terminal/iterm2";
import { buildKittyConf } from "../src/shared/infra/terminal/kitty";
import { buildWindowsTerminalJson } from "../src/shared/infra/terminal/windowsTerminal";
import { buildVsCodeThemeJson } from "../src/shared/infra/vscode";
import { toFileBaseName } from "../src/shared/infra/fileName";
import type { Theme } from "../src/shared/model/models";
import { exportThemeTarget, listExportTargets } from "../src/shared/targets/index";
import { writeExportFiles, type EmitOptions } from "./atomicEmit";
import {
  loadLocalTheme,
  resolveThemeRow,
  themeFromRecipe,
  type SupabaseConfig,
} from "./themeSource";

export { resolveThemeRow, themeFromRecipe };

type TerminalFormat =
  | "bundle"
  | "all"
  | "vscode"
  | "iterm2"
  | "windows"
  | "windowsterminal"
  | "alacritty"
  | "kitty"
  | "ghostty"
  | "cmux"
  | "jetbrains";

export const CLI_VERSION = "0.1.0";

type ExportOptions = {
  format: TerminalFormat;
  outDir: string | null;
  overwrite: boolean;
};

type InstallOptions = ExportOptions & SupabaseConfig;

const FORMATS = new Set<TerminalFormat>([
  "bundle",
  "all",
  "vscode",
  "iterm2",
  "windows",
  "windowsterminal",
  "alacritty",
  "kitty",
  "ghostty",
  "cmux",
  "jetbrains",
]);

const usage = `Usage:
  huefy install <theme-id|@handle[/theme-name]> [--format bundle|all|vscode|jetbrains|iterm2|windows|windowsterminal|alacritty|kitty|ghostty|cmux] [--out <dir>] [--overwrite]
  huefy export <theme-or-recipe.json|--default> [--format all|bundle|vscode|jetbrains|iterm2|windows|windowsterminal|alacritty|kitty|ghostty|cmux] [--out <dir>] [--overwrite]
  huefy --version | -v

Export input: Huefy theme or recipe JSON, or a self-contained VS Code theme JSON/JSONC.
Missing mapped roles use Huefy defaults; companion files are not read.

Environment (install):
  HUEFY_SUPABASE_URL, HUEFY_SUPABASE_ANON_KEY (fallback: VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)

Examples:
  huefy install e493a882-95fb-4ead-ba91-62b506dd26ff --format ghostty
  huefy install @huefy/Slate-Studio --format jetbrains --out ./huefy-theme
  huefy export --default --format all --out ./dist-theme --overwrite
`;

const envValue = (key: string) => {
  const value = process.env[key];
  return value && value.trim() ? value.trim() : "";
};

const parseSharedOptions = (
  argv: string[],
  startIndex: number,
  defaultFormat: TerminalFormat,
): ExportOptions => {
  const options: ExportOptions = {
    format: defaultFormat,
    outDir: null,
    overwrite: false,
  };

  for (let i = startIndex; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--format") {
      const next = argv[++i] as TerminalFormat | undefined;
      if (!next || !FORMATS.has(next)) {
        throw new Error(`Unsupported format. Expected one of: ${Array.from(FORMATS).join(", ")}`);
      }
      options.format = next;
    } else if (arg === "--out") {
      const next = argv[++i];
      if (!next || next.startsWith("--")) throw new Error("--out requires a directory path");
      options.outDir = next;
    } else if (arg === "--overwrite" || arg === "--force") {
      options.overwrite = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
};

export const parseInstallArgs = (argv: string[]): { target: string; options: InstallOptions } => {
  if (argv[0] !== "install" || !argv[1] || argv.includes("--help") || argv.includes("-h")) {
    throw new Error(usage);
  }

  const shared = parseSharedOptions(argv, 2, "bundle");
  const options: InstallOptions = {
    ...shared,
    supabaseUrl: envValue("HUEFY_SUPABASE_URL") || envValue("VITE_SUPABASE_URL"),
    supabaseAnonKey: envValue("HUEFY_SUPABASE_ANON_KEY") || envValue("VITE_SUPABASE_ANON_KEY"),
  };

  return { target: argv[1], options };
};

export const parseExportArgs = (argv: string[]): { source: string; options: ExportOptions } => {
  if (argv[0] !== "export" || !argv[1] || argv.includes("--help") || argv.includes("-h")) {
    throw new Error(usage);
  }

  const options = parseSharedOptions(argv, 2, "all");
  return { source: argv[1], options };
};

const buildVsCodeTargetFile = (theme: Theme) => ({
  filename: `${toFileBaseName(theme.name)}-color-theme.json`,
  content: `${JSON.stringify(buildVsCodeThemeJson(theme), null, 2)}\n`,
  type: "application/json",
});

export const buildFormatFiles = (theme: Theme, format: TerminalFormat) => {
  const baseName = toFileBaseName(theme.name);
  if (format === "bundle") return buildTerminalBundleFiles(theme);
  if (format === "all") {
    return [
      buildVsCodeTargetFile(theme),
      ...listExportTargets().map((descriptor) => {
        const built = descriptor.build(theme);
        return { filename: built.filename, content: built.content, type: built.mimeType };
      }),
    ];
  }
  if (format === "vscode") {
    return [buildVsCodeTargetFile(theme)];
  }
  if (format === "iterm2") {
    return [
      {
        filename: `${baseName}.itermcolors`,
        content: buildItermcolors(theme),
        type: "application/xml",
      },
    ];
  }
  if (format === "windows" || format === "windowsterminal") {
    return [
      {
        filename: `${baseName}-windows-terminal.json`,
        content: buildWindowsTerminalJson(theme),
        type: "application/json",
      },
    ];
  }
  if (format === "alacritty") {
    return [
      {
        filename: `${baseName}-alacritty.toml`,
        content: buildAlacrittyToml(theme),
        type: "text/plain;charset=utf-8",
      },
    ];
  }
  if (format === "ghostty" || format === "cmux" || format === "jetbrains") {
    const built = exportThemeTarget(theme, format);
    return [{ filename: built.filename, content: built.content, type: built.mimeType }];
  }
  return [
    {
      filename: `${baseName}-kitty.conf`,
      content: buildKittyConf(theme),
      type: "text/plain;charset=utf-8",
    },
  ];
};

export const renderFilesForStdout = (files: { filename: string; content: string }[]) => {
  if (files.length === 0) return "";
  if (files.length === 1) {
    return `${files[0].content.trimEnd()}\n`;
  }
  return (
    files.map((file) => `# --- ${file.filename} ---\n${file.content.trimEnd()}`).join("\n\n") + "\n"
  );
};

export const emitFiles = async (
  files: { filename: string; content: string }[],
  outDir: string | null,
  options: EmitOptions = {},
) => {
  if (outDir) {
    await writeExportFiles(files, outDir, options);
    console.log(`Wrote ${files.length} Huefy target file(s) to ${outDir}`);
    return;
  }

  process.stdout.write(renderFilesForStdout(files));
};

export const runCli = async (argv: string[]) => {
  if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(usage);
    return;
  }
  if (argv[0] === "--version" || argv[0] === "-v") {
    process.stdout.write(`${CLI_VERSION}\n`);
    return;
  }
  if (argv[0] === "export") {
    const { source, options } = parseExportArgs(argv);
    const theme = await loadLocalTheme(source);
    const files = buildFormatFiles(theme, options.format);
    await emitFiles(files, options.outDir, { overwrite: options.overwrite });
    return;
  }

  const { target, options } = parseInstallArgs(argv);
  const row = await resolveThemeRow(target, options);
  const theme = themeFromRecipe(row);
  const files = buildFormatFiles(theme, options.format);
  await emitFiles(files, options.outDir, { overwrite: options.overwrite });
};

const normalizeEntryPath = (targetPath: string, platform: NodeJS.Platform): string => {
  if (platform === "win32") {
    const cleaned = targetPath.replace(/^\/([A-Za-z]:[\\/])/, "$1");
    return path.win32.normalize(cleaned).toLowerCase();
  }
  return path.normalize(targetPath);
};

const moduleUrlToPath = (moduleUrl: string): string => {
  try {
    return fileURLToPath(moduleUrl);
  } catch {
    return decodeURIComponent(new URL(moduleUrl).pathname);
  }
};

export const isCliEntrypoint = (
  moduleUrl: string,
  argvPath: string | undefined = process.argv[1],
  realpath: (targetPath: string) => string = realpathSync,
  platform: NodeJS.Platform = process.platform,
) => {
  if (!argvPath) return false;
  const modulePath = moduleUrlToPath(moduleUrl);
  try {
    return (
      normalizeEntryPath(realpath(modulePath), platform) ===
      normalizeEntryPath(realpath(argvPath), platform)
    );
  } catch {
    return (
      normalizeEntryPath(path.resolve(modulePath), platform) ===
      normalizeEntryPath(path.resolve(argvPath), platform)
    );
  }
};

if (isCliEntrypoint(import.meta.url)) {
  runCli(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
