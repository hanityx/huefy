import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const copyFileCandidates = [
  "src/extension/extensionStudioCopy.ts",
  ...readdirSync("src/extension/studio-locales")
    .filter((f) => f.endsWith(".ts"))
    .map((f) => "src/extension/studio-locales/" + f),
  ...readdirSync("extensions/vscode")
    .filter((f) => /^package\.nls.*\.json$/.test(f))
    .map((f) => "extensions/vscode/" + f),
  ...readdirSync("extensions/vscode/l10n")
    .filter((f) => f.endsWith(".json"))
    .map((f) => "extensions/vscode/l10n/" + f),

  "src/shared/model/i18n/en.ts",
  "src/shared/model/i18n/zh-CN.ts",
  "src/shared/model/i18n/es.ts",
  "src/shared/model/i18n/pt-BR.ts",
  "src/shared/model/i18n/ja.ts",
  "src/shared/model/i18n/ko.ts",
  "src/shared/model/models.ts",
  "src/shared/model/preview.ts",
  "extensions/vscode/package.json",
  "extensions/vscode/README.md",
  "extensions/vscode/src/extension.ts",
] as const;

const copyFiles = copyFileCandidates.filter((filePath) => existsSync(filePath));

const bannedCopyPatterns = [
  /되돌릴 수 있는/,
  /Huefy 항목만 제거/,
  /오버라이드/,
  /오버레이/,
  /준비됨/,
  /준비 완료/,
  /미리보기에 반영/,
  /비교 화면에/,
  /형식을 확인/,
  /클립보드를 사용할 수/,
  /있습니다/,
  /할 수 있/,
  /수 있어/,
  /reversible/i,
  /only removes/i,
  /Ready to load/,
  /Preview changes are ready/,
  /Ready to apply/,
  /ready for manual import/i,
  /JSON overrides/i,
  /token and UI overrides/i,
  /overlay \(patch/i,
  /Could not load/i,
  /You can retry/i,
  /You can save/i,
  /Huefy Draft/,
  /zsh ·/,
  /Vercel dev/,
  /localhost:3000/,
  /localhost:3001/,
  /Network: http/,
  /watching \S+/,
  /감시 모드/,
  /watch mode active/i,
  /watch ativo/i,
  /observación activo/i,
  /surveillance actif/i,
  /Beobachtungsmodus aktiv/i,
  /will change/i,
  /Export a native/i,
  /Exports one/i,
  /Supabase/,
  /Mark as usable/i,
  /Usability marked/i,
  /사용 가능/,
  /적용해\./,
  /실행해\./,
  /복사해\./,
  /조정해\./,
  /다뤄\./,
  /불안정해요/,
  /없어요/,
  /비어 있어요/,
] as const;

describe("user-facing copy tone", () => {
  it("keeps web and VS Code extension copy free of blocked filler phrases", () => {
    const offenders = copyFiles.flatMap((filePath) => {
      const source = readFileSync(filePath, "utf8");
      return bannedCopyPatterns.flatMap((pattern) => {
        const match = source.match(pattern);
        return match ? [`${filePath}: ${pattern} -> ${match[0]}`] : [];
      });
    });

    expect(offenders).toEqual([]);
  });
});
