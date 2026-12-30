import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  EXTENSION_STUDIO_COPY,
  translateExtensionStudio,
  type ExtensionStudioCopyKey,
} from "../../../src/extension/extensionStudioCopy";
import { resolveLocale, translate } from "../../../src/shared/model/i18n";
import { EXTENSION_DISPLAY_LOCALES as locales } from "../../../src/shared/model/i18n/types";

const read = (file: string): Record<string, string> =>
  JSON.parse(readFileSync("extensions/vscode/" + file, "utf8"));
const named = (s: string) => s.match(/\{\{\w+\}\}/g)?.sort() ?? [];
const numbered = (s: string) => s.match(/\{\d+\}/g)?.sort() ?? [];

describe("shipped locale contract", () => {
  it("registers every authored Studio dictionary for the editor and the release audit", () => {
    const files = readdirSync("src/extension/studio-locales")
      .filter((f) => f.endsWith(".ts"))
      .map((f) => f.slice(0, -3));
    expect(files.sort()).toEqual([...locales].sort());
    expect(Object.keys(EXTENSION_STUDIO_COPY).sort()).toEqual([...locales].sort());
  });

  it.each(locales)("keeps every Studio key, interpolation and technical brand in %s", (locale) => {
    const en = EXTENSION_STUDIO_COPY.en!;
    const messages = EXTENSION_STUDIO_COPY[locale]!;
    expect(Object.keys(messages).sort()).toEqual(Object.keys(en).sort());
    for (const k of Object.keys(en) as ExtensionStudioCopyKey[]) {
      expect(messages[k].trim(), locale + ":" + k).not.toBe("");
      expect(named(messages[k]), locale + ":" + k).toEqual(named(en[k]));
    }
    expect(translateExtensionStudio(locale, "action.apply")).toContain("VS Code");
    expect(translateExtensionStudio(locale, "status.applied", { name: "Dracula" })).toContain(
      "Dracula",
    );
    expect(translate(locale, "studio.portable.rgb", { role: "RGB-Fixture" })).toContain(
      "RGB-Fixture",
    );
  });

  it.each(locales)("has the matching VS Code native manifest and host bundle for %s", (locale) => {
    const suffix = locale === "en" ? "" : "." + locale.toLowerCase();
    expect(resolveLocale(locale.toLowerCase())).toBe(locale);
    for (const prefix of ["package.nls", "l10n/bundle.l10n"]) {
      const en = read(prefix + ".json");
      const actual = read(prefix + suffix + ".json");
      expect(Object.keys(actual).sort()).toEqual(Object.keys(en).sort());
      for (const [key, val] of Object.entries(actual)) {
        expect(val.trim(), locale + ":" + key).not.toBe("");
        expect(numbered(val), locale + ":" + key).toEqual(numbered(en[key]));
      }
    }
  });

  it("maps each manifest placeholder to English", () => {
    const manifest = JSON.parse(readFileSync("extensions/vscode/package.json", "utf8"));
    const refs = [...JSON.stringify(manifest).matchAll(/"%([^%"]+)%"/g)].map((m) => m[1]);
    expect(refs.sort()).toEqual(Object.keys(read("package.nls.json")).sort());
    expect(manifest.l10n).toBe("./l10n");
  });
});
