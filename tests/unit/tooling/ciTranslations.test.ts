import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";

it("reserves the fast path for literal catalog edits across PR and push ranges", () => {
  const cwd = mkdtempSync(path.join(tmpdir(), "huefy-translation-ci-"));
  const catalog = path.join(cwd, "src/shared/model/i18n/es.ts");
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const snapshot = (parent?: string) => {
    git("add", "-A");
    const tree = git("write-tree");
    const ancestry = parent ? ["-p", parent] : [];
    return git("commit-tree", tree, ...ancestry, "-m", "fixture");
  };
  const fast = (event: string, base: string, head: string) => {
    const result = spawnSync(process.execPath, [path.resolve("scripts/ci-translations.mjs")], {
      cwd,
      env: { ...process.env, GITHUB_EVENT_NAME: event, BASE_SHA: base, HEAD_SHA: head },
      encoding: "utf8",
    });
    expect(result.stderr).toBe("");
    return result.status === 0;
  };
  try {
    git("init", "--quiet");
    git("config", "user.name", "Fixture");
    git("config", "user.email", "fixture@example.invalid");
    mkdirSync(path.dirname(catalog), { recursive: true });
    writeFileSync(catalog, 'export const ES = {\n  "key": "A",\n};\n');
    const base = snapshot();
    writeFileSync(catalog, 'export const ES = {\n  "key":\n    "B",\n};\n');
    const copy = snapshot(base);
    expect(fast("push", base, copy)).toBe(true);
    expect(fast("workflow_dispatch", base, copy)).toBe(false);
    expect(fast("push", base, base)).toBe(false);

    writeFileSync(catalog, 'export const ES = {\n  "key": "B" + getText(),\n};\n');
    expect(fast("push", base, snapshot(copy))).toBe(false);
    unlinkSync(catalog);
    expect(fast("push", base, snapshot(copy))).toBe(false);

    writeFileSync(catalog, 'export const ES = {\n  "key": "A",\n};\n');
    writeFileSync(catalog + ".bak", "outside the allowlist");
    const upstream = snapshot(base);
    expect(fast("pull_request", upstream, copy)).toBe(true);
    expect(fast("push", upstream, copy)).toBe(false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}, 20_000);
