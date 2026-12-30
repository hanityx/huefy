import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const root = fileURLToPath(new URL("../../../", import.meta.url));

it("keeps shared UI, strict script, React and accessibility lint gates", () => {
  const tmp = mkdtempSync(join(tmpdir(), "huefy-lint-"));
  const write = (path: string, source: string) => {
    mkdirSync(dirname(join(tmp, path)), { recursive: true });
    writeFileSync(join(tmp, path), source);
  };
  const lint = () => {
    const result = spawnSync(
      process.execPath,
      [join(root, "node_modules/oxlint/bin/oxlint"), "--format=json", "src", "cli"],
      {
        cwd: tmp,
        encoding: "utf-8",
      },
    );
    expect(result.error).toBeUndefined();
    expect(result.signal).toBeNull();
    expect(result.stdout, result.stderr).toMatch(/^\{/);
    return [result.status, JSON.parse(result.stdout).diagnostics] as const;
  };

  try {
    symlinkSync(join(root, "node_modules"), join(tmp, "node_modules"), "junction");
    mkdirSync(join(tmp, "scripts/lint"), { recursive: true });
    for (const file of [
      "oxlint.config.mts",
      "scripts/lint/shared-ui.mjs",
      "scripts/lint/strict-module.mjs",
    ]) {
      copyFileSync(join(root, file), join(tmp, file));
    }
    const preview = "src/extension/CodePreviewCanvas.tsx";
    const real = readFileSync(join(root, preview), "utf-8");
    write(preview, real);
    write("src/shared/ui/Example.tsx", "export function Example(){return <button/>}");
    write("src/extension/ExtensionStudio.tsx", "export function Example(){return <input/>}");
    write("cli/script.ts", "const n = 0o52; console.log(n)");
    expect(lint()).toEqual([0, []]);

    const withoutAllowance = real.replace(
      /\/\/ oxlint-disable-next-line a11y\/no-noninteractive-tabindex.*\n/,
      "\n",
    );
    expect(withoutAllowance).not.toBe(real);
    write(preview, withoutAllowance);
    write(
      "src/Example.tsx",
      "export function Example(){ if (flag) useEffect(()=>{}); return <button/> }",
    );
    write("cli/script.ts", "const n = 052; console.log(n)");
    const [status, diagnostics] = lint();
    expect(status).toBe(1);
    expect(diagnostics.map(({ code }: { code: string }) => code).sort()).toEqual([
      "a11y(no-noninteractive-tabindex)",
      "hooks(rules-of-hooks)",
      "huefy-syntax(strict-module)",
      "shared-ui(no-native-controls)",
    ]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}, 20_000);

it("blocks direct browser storage access outside the allowlist while permitting storage infra and tests", () => {
  const tmp = mkdtempSync(join(tmpdir(), "huefy-storage-lint-"));
  const write = (filePath: string, source: string) => {
    mkdirSync(dirname(join(tmp, filePath)), { recursive: true });
    writeFileSync(join(tmp, filePath), source);
  };
  const lint = (...targets: string[]) => {
    const result = spawnSync(
      process.execPath,
      [join(root, "node_modules/oxlint/bin/oxlint"), "--format=json", ...targets],
      {
        cwd: tmp,
        encoding: "utf-8",
      },
    );
    expect(result.error).toBeUndefined();
    expect(result.signal).toBeNull();
    expect(result.stdout, result.stderr).toMatch(/^\{/);
    return [result.status, JSON.parse(result.stdout).diagnostics] as const;
  };

  try {
    symlinkSync(join(root, "node_modules"), join(tmp, "node_modules"), "junction");
    mkdirSync(join(tmp, "scripts/lint"), { recursive: true });
    for (const file of [
      "oxlint.config.mts",
      "scripts/lint/shared-ui.mjs",
      "scripts/lint/strict-module.mjs",
    ]) {
      copyFileSync(join(root, file), join(tmp, file));
    }

    write(
      "src/shared/infra/storage.ts",
      "export const read = (k: string) => window.localStorage.getItem(k) ?? localStorage.getItem(k);\n",
    );
    write(
      "tests/unit/example.test.ts",
      "export const read = (k: string) => window.localStorage.getItem(k) ?? localStorage.getItem(k);\n",
    );
    expect(lint("src/shared/infra/storage.ts", "tests/unit/example.test.ts")).toEqual([0, []]);

    write(
      "src/features/disallowed.ts",
      [
        'export const a = () => window.localStorage.getItem("k");',
        'export const b = () => window.sessionStorage.getItem("k");',
        'export const c = () => globalThis.localStorage.getItem("k");',
        'export const d = () => globalThis.sessionStorage.getItem("k");',
        'export const e = () => localStorage.getItem("k");',
        'export const f = () => sessionStorage.getItem("k");',
      ].join("\n") + "\n",
    );
    const [status, diagnostics] = lint("src/features/disallowed.ts");
    expect(status).toBe(1);
    const codes = diagnostics.map(({ code }: { code: string }) => code);
    expect(codes.filter((code: string) => code === "eslint(no-restricted-properties)").length).toBe(
      4,
    );
    expect(codes.filter((code: string) => code === "eslint(no-restricted-globals)").length).toBe(2);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}, 20_000);
