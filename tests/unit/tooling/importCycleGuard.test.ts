import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";
import { extractImportSpecifiers } from "../../../scripts/importCycleGuard.mjs";

const tempDirs: string[] = [];
const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map(async (dir) => {
      await fs.rm(dir, { recursive: true, force: true });
    }),
  );
});

const createFixture = async (files: Record<string, string>) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "huefy-cycles-"));
  tempDirs.push(root);

  await Promise.all(
    Object.entries(files).map(async ([relativePath, content]) => {
      const nextPath = path.join(root, relativePath);
      await fs.mkdir(path.dirname(nextPath), { recursive: true });
      await fs.writeFile(nextPath, content, "utf8");
    }),
  );

  return root;
};

const runCycleCheck = (targetDir: string) =>
  spawnSync(process.execPath, ["./scripts/check-import-cycles.mjs", targetDir], {
    cwd: repoRoot,
    encoding: "utf8",
  });

describe("check-import-cycles", () => {
  it("keeps type edges for layering but only counts real runtime imports for packaging", () => {
    const source = [
      'import type { Theme } from "types";',
      'export { type Palette } from "./colors.js";',
      'import "@fontsource/geist-mono/400.css";',
      "const example = \"import('demo')\";",
      'export const lazy = () => import("editor");',
    ].join("\n");
    const runtime = ["@fontsource/geist-mono/400.css", "editor"];
    expect(extractImportSpecifiers(source, "fixture.ts", { runtimeOnly: true })).toEqual(runtime);
    expect(extractImportSpecifiers(source, "fixture.ts")).toEqual([
      "types",
      "./colors.js",
      ...runtime,
    ]);
  });

  it("passes when the target graph has no cycles (including @/ aliases)", async () => {
    const root = await createFixture({
      "src/app/entry.ts":
        'import "./state";\nimport { util } from "@/shared/util";\nexport const entry = util;\n',
      "src/app/state.ts": 'import "./panel/index";\nexport const state = true;\n',
      "src/app/panel/index.ts": "export const panel = true;\n",
      "src/shared/util.ts": "export const util = true;\n",
    });

    const result = runCycleCheck(path.join(root, "src"));

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("No import cycles found");
  });

  it("fails with a readable cycle path when relative imports are cyclic", async () => {
    const root = await createFixture({
      "src/app/a.ts": 'import "./b";\nexport const a = true;\n',
      "src/app/b.ts": 'import "./c";\nexport const b = true;\n',
      "src/app/c.ts": 'import "./a";\nexport const c = true;\n',
    });

    const result = runCycleCheck(path.join(root, "src/app"));
    const output = `${result.stdout}\n${result.stderr}`;

    expect(result.status).not.toBe(0);
    expect(output).toContain("Import cycles detected");
    expect(output).toContain("a.ts");
    expect(output).toContain("b.ts");
    expect(output).toContain("c.ts");
  });

  it("fails when @/ aliased imports form a cross-directory cycle", async () => {
    const root = await createFixture({
      "src/features/alpha/a.ts": 'import { b } from "@/shared/beta";\nexport const a = b;\n',
      "src/shared/beta/index.ts": 'import { a } from "@/features/alpha/a";\nexport const b = a;\n',
    });

    const result = runCycleCheck(path.join(root, "src"));
    const output = `${result.stdout}\n${result.stderr}`;

    expect(result.status).not.toBe(0);
    expect(output).toContain("Import cycles detected");
    expect(output).toContain("features/alpha/a.ts");
    expect(output).toContain("shared/beta/index.ts");
  });

  it("fails when dotted basenames like *.types form a cycle", async () => {
    const root = await createFixture({
      "src/app/panel/usePanelComposition.types.ts":
        'import { helper } from "@/app/panel/state.helpers";\nexport type Comp = typeof helper;\n',
      "src/app/panel/state.helpers.ts":
        'import type { Comp } from "@/app/panel/usePanelComposition.types";\nexport const helper: Comp | null = null;\n',
    });

    const result = runCycleCheck(path.join(root, "src"));
    const output = `${result.stdout}\n${result.stderr}`;

    expect(result.status).not.toBe(0);
    expect(output).toContain("Import cycles detected");
    expect(output).toContain("usePanelComposition.types.ts");
    expect(output).toContain("state.helpers.ts");
  });

  it("resolves .js to TypeScript and finds a lazy re-export cycle, not sample code", async () => {
    const root = await createFixture({
      "src/shared/a.ts": 'export { b } from "./b.js";',
      "src/shared/b.ts": 'export const b = () => import("./a.js");',
      "src/shared/demo.ts": "export const demo = `import './demo'`;",
    });
    const result = runCycleCheck(path.join(root, "src"));
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("shared/a.ts");
    expect(result.stderr).not.toContain("demo.ts");
  });

  it("rejects UI dependencies from shared code even without a cycle", async () => {
    const root = await createFixture({
      "src/shared/domain/color.ts": 'import { App } from "@/product/App";',
      "src/product/App.tsx": "export const App = () => <div />;",
    });
    const result = runCycleCheck(path.join(root, "src"));
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("shared/domain/color.ts");
    expect(result.stderr).toContain("product/App.tsx");
  });

  it("wires the cycle guard into the main check script", async () => {
    const pkg = JSON.parse(await fs.readFile(path.join(repoRoot, "package.json"), "utf8")) as {
      scripts?: Record<string, string>;
    };

    expect(pkg.scripts?.["check:cycles"]).toContain("src api cli extensions/vscode/src");
    expect(pkg.scripts?.check).toContain("npm run check:cycles");
  });
});
