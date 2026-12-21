import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../../..");
const readText = (relativePath: string) => fs.readFileSync(path.join(root, relativePath), "utf8");

const readJson = <T>(relativePath: string): T => JSON.parse(readText(relativePath)) as T;

const readPngSize = (relativePath: string) => {
  const buffer = fs.readFileSync(path.join(root, relativePath));
  expect(buffer.subarray(0, 8)).toEqual(
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  );
  expect(buffer[25]).toBe(6);
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
};

describe("Huefy branding", () => {
  it("brands the web shell and social cards as Huefy", () => {
    const html = readText("index.html");

    expect(html).toContain("<title>Huefy");
    expect(html).toContain('property="og:site_name" content="Huefy"');
    expect(html).toContain('property="og:title" content="Huefy');
    expect(html).toContain('name="twitter:title" content="Huefy');
    expect(html).toContain('property="og:url" content="https://huefy.tech/"');
    expect(html).toContain('href="/favicon.png?v=20261219"');
    expect(html).toContain('property="og:image" content="https://huefy.tech/og/en.png"');
    expect(html).toContain('name="twitter:image" content="https://huefy.tech/og/en.png"');
  });

  it("brands the VS Code editor without advertising a placeholder as a selectable theme", () => {
    const manifest = readJson<{
      name: string;
      displayName: string;
      publisher: string;
      contributes: {
        commands: Array<{ title: string }>;
        configuration: { title: string; properties: Record<string, { description: string }> };
      };
    }>("extensions/vscode/package.json");

    expect(manifest.name).toBe("huefy");
    expect(manifest.displayName).toBe("Huefy");
    expect(manifest.publisher).toBe("huefy");
    expect(manifest.contributes).not.toHaveProperty("themes");
    expect(Object.keys(manifest.contributes.configuration.properties)).not.toContain(
      "huefy.applyMode",
    );
    expect(manifest.contributes.configuration.title).toBe("Huefy");
    for (const tag of ["", ".zh-cn", ".es", ".pt-br", ".ja", ".ko"]) {
      const nls = readJson<Record<string, string>>(`extensions/vscode/package.nls${tag}.json`);
      expect(
        manifest.contributes.commands
          .map(({ title }) => nls[title.slice(1, -1)])
          .every((title) => title.startsWith("Huefy:")),
      ).toBe(true);
    }
  });

  it("ships the supplied PNG icon for every favicon/icon entry point", () => {
    const iconPaths = ["public/favicon.png", "public/huefy-icon.png", "extensions/vscode/icon.png"];

    for (const iconPath of iconPaths) {
      const size = readPngSize(iconPath);
      expect(size.width).toBe(size.height);
      expect(size.width).toBeGreaterThanOrEqual(128);
    }

    expect(fs.existsSync(path.join(root, "public/favicon.svg"))).toBe(false);
    expect(fs.existsSync(path.join(root, "public/huefy-icon.svg"))).toBe(false);
  });
});
