import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";
import { ALLOWLIST } from "../../../scripts/check-import-cycles.mjs";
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

const runCycleCheck = (...targetDirs: string[]) =>
  spawnSync(process.execPath, ["./scripts/check-import-cycles.mjs", ...targetDirs], {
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
      "src/shared/domain/color.ts": 'import { App } from "@/extension/App";',
      "src/extension/App.tsx": "export const App = () => <div />;",
    });
    const result = runCycleCheck(path.join(root, "src"));
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("shared/domain/color.ts");
    expect(result.stderr).toContain("extension/App.tsx");
  });

  it("keeps the import direction allowlist empty", () => {
    expect(ALLOWLIST.size).toBe(0);
  });

  it("blocks forbidden layer direction imports across shared, features, app, extension, and host", async () => {
    const modelToDomain = await createFixture({
      "src/shared/model/a.ts": 'import { b } from "@/shared/domain/b";\nexport const a = b;\n',
      "src/shared/domain/b.ts": "export const b = 1;\n",
    });
    const modelRes = runCycleCheck(path.join(modelToDomain, "src"));
    expect(modelRes.status).toBe(1);
    expect(modelRes.stderr).toContain("model does not import domain");
    expect(modelRes.stderr).toContain("src/shared/model/a.ts -> src/shared/domain/b.ts");

    const featuresToApp = await createFixture({
      "src/features/a.ts": 'import { b } from "@/app/b";\nexport const a = b;\n',
      "src/app/b.ts": "export const b = 1;\n",
    });
    const featuresRes = runCycleCheck(path.join(featuresToApp, "src"));
    expect(featuresRes.status).toBe(1);
    expect(featuresRes.stderr).toContain("features must not import screens");
    expect(featuresRes.stderr).toContain("src/features/a.ts -> src/app/b.ts");

    const srcToHost = await createFixture({
      "src/a.ts": 'import { b } from "../extensions/vscode/src/host/b";\nexport const a = b;\n',
      "extensions/vscode/src/host/b.ts": "export const b = 1;\n",
    });
    const srcToHostRes = runCycleCheck(
      path.join(srcToHost, "src"),
      path.join(srcToHost, "extensions/vscode/src"),
    );
    expect(srcToHostRes.status).toBe(1);
    expect(srcToHostRes.stderr).toContain("only protocol is shared with the host");
    expect(srcToHostRes.stderr).toContain("src/a.ts -> extensions/vscode/src/host/b.ts");

    const pureDomain = await createFixture({
      "src/shared/domain/a.ts": 'import { b } from "@/shared/infra/b";\nexport const a = b;\n',
      "src/shared/infra/b.ts": "export const b = 1;\n",
    });
    const pureRes = runCycleCheck(path.join(pureDomain, "src"));
    expect(pureRes.status).toBe(1);
    expect(pureRes.stderr).toContain("model and domain are pure");

    const hostToSrc = await createFixture({
      "extensions/vscode/src/host/a.ts":
        'import { b } from "../../../../src/shared/b";\nexport const a = b;\n',
      "src/shared/b.ts": "export const b = 1;\n",
    });
    const hostToSrcRes = runCycleCheck(
      path.join(hostToSrc, "src"),
      path.join(hostToSrc, "extensions/vscode/src"),
    );
    expect(hostToSrcRes.status).toBe(1);
    expect(hostToSrcRes.stderr).toContain("the host does not import the web app");

    const protocolToHost = await createFixture({
      "extensions/vscode/src/protocol/a.ts":
        'import { b } from "../host/b";\nexport const a = b;\n',
      "extensions/vscode/src/host/b.ts": "export const b = 1;\n",
    });
    const protocolRes = runCycleCheck(path.join(protocolToHost, "extensions/vscode/src"));
    expect(protocolRes.status).toBe(1);
    expect(protocolRes.stderr).toContain("protocol is the bottom of the host");

    const extensionToApp = await createFixture({
      "src/extension/a.ts": 'import { b } from "@/app/b";\nexport const a = b;\n',
      "src/app/b.ts": "export const b = 1;\n",
    });
    const extensionRes = runCycleCheck(path.join(extensionToApp, "src"));
    expect(extensionRes.status).toBe(1);
    expect(extensionRes.stderr).toContain("extension must not import app");

    const galleryToBuilder = await createFixture({
      "src/features/gallery/a.ts":
        'import { b } from "@/features/builder/b";\nexport const a = b;\n',
      "src/features/builder/b.ts": "export const b = 1;\n",
    });
    const galleryRes = runCycleCheck(path.join(galleryToBuilder, "src"));
    expect(galleryRes.status).toBe(1);
    expect(galleryRes.stderr).toContain("gallery must not import builder");
    expect(galleryRes.stderr).toContain("src/features/gallery/a.ts -> src/features/builder/b.ts");

    const appToExt = await createFixture({
      "src/app/Other.tsx": 'import { ext } from "@/extension/studio";\nexport const x = ext;\n',
      "src/app/LandingRoot.tsx":
        'import { ext } from "@/extension/studio";\nexport const y = ext;\n',
      "src/extension/studio.ts": "export const ext = 1;\n",
    });
    const appToExtRes = runCycleCheck(path.join(appToExt, "src"));
    expect(appToExtRes.status).toBe(1);
    expect(appToExtRes.stderr).toContain("app only lazy-loads extension from LandingRoot");
    expect(appToExtRes.stderr).toContain("src/app/Other.tsx -> src/extension/studio.ts");
    expect(appToExtRes.stderr).not.toContain("LandingRoot.tsx");

    const allowedRoot = await createFixture({
      "src/app/LandingRoot.tsx":
        'import { ext } from "@/extension/studio";\nexport const y = ext;\n',
      "src/extension/studio.ts":
        'import { msg } from "../../extensions/vscode/src/protocol/msg";\nexport const ext = msg;\n',
      "extensions/vscode/src/protocol/msg.ts": "export const msg = 1;\n",
    });
    const allowedRes = runCycleCheck(
      path.join(allowedRoot, "src"),
      path.join(allowedRoot, "extensions/vscode/src"),
    );
    expect(allowedRes.status).toBe(0);
  });

  it("wires the cycle guard into the main check script", async () => {
    const pkg = JSON.parse(await fs.readFile(path.join(repoRoot, "package.json"), "utf8")) as {
      scripts?: Record<string, string>;
    };

    expect(pkg.scripts?.["check:cycles"]).toContain("src api cli extensions/vscode/src");
    expect(pkg.scripts?.check).toContain("npm run check:cycles");
  });
});
