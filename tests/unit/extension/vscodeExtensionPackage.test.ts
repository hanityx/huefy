import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("VS Code extension package scripts", () => {
  it("cleans generated extension output before compiling", () => {
    const packageJson = JSON.parse(readFileSync("extensions/vscode/package.json", "utf8")) as {
      scripts?: Record<string, string>;
    };

    expect(packageJson.scripts?.clean).toContain("rmSync('out'");
    expect(packageJson.scripts?.compile).toMatch(/npm run clean && tsc -p \./);
  });

  it("keeps marketplace command surface focused on user-facing actions", () => {
    const packageJson = JSON.parse(readFileSync("extensions/vscode/package.json", "utf8")) as {
      activationEvents?: string[];
      contributes?: { commands?: Array<{ command?: string; title?: string }> };
    };
    const activationEvents = packageJson.activationEvents ?? [];
    const commands = packageJson.contributes?.commands?.map((command) => command.command) ?? [];

    expect(activationEvents).toEqual([
      "onStartupFinished",
      "onUri",
      "onCommand:huefy.openPanel",
      "onCommand:huefy.openFocusPanel",
      "onCommand:huefy.revertAppliedTheme",
      "onWebviewPanel:huefy.panel",
    ]);
    expect(activationEvents).not.toContain("onCommand:huefy.applyQaFullTheme");
    expect(activationEvents).not.toContain("onCommand:huefy.applyPreviewTypography");
    expect(activationEvents).not.toContain("onCommand:huefy.openTestSamples");

    expect(commands).toEqual([
      "huefy.openPanel",
      "huefy.openFocusPanel",
      "huefy.revertAppliedTheme",
    ]);

    const defaultNls = JSON.parse(
      readFileSync("extensions/vscode/package.nls.json", "utf8"),
    ) as Record<string, string>;
    expect(
      packageJson.contributes?.commands?.map(({ command, title }) => ({
        command,
        title: defaultNls[title!.slice(1, -1)],
      })),
    ).toEqual([
      { command: "huefy.openPanel", title: "Huefy: Live Studio" },
      { command: "huefy.openFocusPanel", title: "Huefy: Open Focus Panel" },
      { command: "huefy.revertAppliedTheme", title: "Huefy: Revert Applied Theme" },
    ]);
  });

  it("references the repository's animated demo from the extension README", () => {
    const readme = readFileSync("extensions/vscode/README.md", "utf8");
    const demoPath = "public/vscode/huefy-vscode-demo.webp";

    expect(readme).toContain(`](/${demoPath})`);
    expect(readme).not.toContain("Local Development");
    expect(readme).not.toContain("npm run");
    expect(statSync(demoPath).size).toBeLessThan(4 * 1024 * 1024);
  });

  it("bundles verbatim upstream SIL OFL 1.1 notices for Geist Sans and Geist Mono in both extension and web public assets", () => {
    const upstreamMono = readFileSync("node_modules/@fontsource/geist-mono/LICENSE", "utf8");
    const upstreamSans = readFileSync("node_modules/@fontsource/geist-sans/LICENSE", "utf8");
    const extNotice = readFileSync("extensions/vscode/THIRD_PARTY_LICENSES.md", "utf8");
    const webNotice = readFileSync("public/THIRD_PARTY_LICENSES.md", "utf8");
    const vscodeIgnore = readFileSync("extensions/vscode/.vscodeignore", "utf8");

    expect(readFileSync("extensions/vscode/LICENSES/OFL-1.1-Geist-Mono.txt", "utf8")).toBe(
      upstreamMono,
    );
    expect(readFileSync("extensions/vscode/LICENSES/OFL-1.1-Geist-Sans.txt", "utf8")).toBe(
      upstreamSans,
    );
    expect(readFileSync("public/LICENSES/OFL-1.1-Geist-Mono.txt", "utf8")).toBe(upstreamMono);
    expect(readFileSync("public/LICENSES/OFL-1.1-Geist-Sans.txt", "utf8")).toBe(upstreamSans);

    expect(extNotice).toContain("LICENSES/OFL-1.1-Geist-Mono.txt");
    expect(extNotice).toContain("LICENSES/OFL-1.1-Geist-Sans.txt");
    expect(extNotice).toContain("SIL Open Font License 1.1");
    expect(webNotice).toContain("LICENSES/OFL-1.1-Geist-Mono.txt");
    expect(webNotice).toContain("LICENSES/OFL-1.1-Geist-Sans.txt");
    expect(vscodeIgnore).not.toMatch(/^LICENSES\/\*\*/m);
    expect(vscodeIgnore).not.toMatch(/^THIRD_PARTY_LICENSES\.md$/m);
  });

  it("scopes huefy.applyIterm2OnApply to application level so untrusted workspaces cannot enable it", () => {
    const packageJson = JSON.parse(readFileSync("extensions/vscode/package.json", "utf8")) as {
      contributes?: {
        configuration?: {
          properties?: Record<string, { type?: string; default?: unknown; scope?: string }>;
        };
      };
    };
    const setting =
      packageJson.contributes?.configuration?.properties?.["huefy.applyIterm2OnApply"];
    expect(setting?.type).toBe("boolean");
    expect(setting?.default).toBe(false);
    expect(setting?.scope).toBe("application");
  });
});
