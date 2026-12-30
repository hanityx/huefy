import { describe, expect, it } from "vitest";
import { pickerItems } from "../../../src/extension/extensionSourceModel";
import { famousThemes } from "../../../src/shared/model/famousThemes";
import { LOCALE_OPTIONS, translate } from "../../../src/shared/model/i18n";
import { defaultTheme } from "../../../src/shared/model/models";
import { parseVsCodeThemeValue } from "../../../src/shared/infra/vscodeParser";

describe("Extension source options", () => {
  it.each(LOCALE_OPTIONS)(
    "shows the same sample notes as the web picker in $value",
    ({ value }) => {
      const { ordered } = pickerItems("samples", [], undefined, "Sample", "", value);
      const notes = new Map(ordered.map((item) => [item.id, item.subline]));
      for (const { id } of famousThemes) {
        expect(notes.get(id), id).toBe(translate(value, `famous.${id}.note`));
      }
    },
  );

  it("does not invent full coverage for a loaded theme when the host supplies no measurements", () => {
    const installed = [
      {
        id: "light",
        label: "Solar",
        extensionId: "local.light",
        extensionName: "Vendor",
        uiTheme: "vs",
      },
      {
        id: "dark",
        label: "Shadow",
        extensionId: "local.dark",
        extensionName: "Vendor",
        uiTheme: "vs-dark",
      },
    ];
    const { dark, light, ordered } = pickerItems(
      "installed",
      installed,
      "light",
      "Sample",
      " VeNdOr ",
    );
    expect(ordered.map((item) => item.id)).toEqual(["dark", "light"]);
    expect(dark[0].isEditingSource).toBe(false);
    expect(dark[0].isHostActive).toBe(false);
    expect(light[0].isEditingSource).toBe(true);
    expect(light[0].isHostActive).toBe(false);
    expect(light[0].palette).toBeUndefined();
  });

  it("distinguishes the active VS Code theme from the Studio editing base without OR-ing them", () => {
    const installed = [
      {
        id: "vscode.theme-defaults::Dark+",
        label: "Dark+",
        extensionId: "vscode.theme-defaults",
        uiTheme: "vs-dark",
        isActive: false,
      },
      {
        id: "vscode.theme-defaults::Light+",
        label: "Light+",
        extensionId: "vscode.theme-defaults",
        uiTheme: "vs",
        isActive: true,
      },
    ];
    const { dark, light } = pickerItems(
      "installed",
      installed,
      "vscode.theme-defaults::Dark+",
      "Sample",
      "",
    );
    expect(dark[0]).toMatchObject({ isEditingSource: true, isHostActive: false });
    expect(light[0]).toMatchObject({ isEditingSource: false, isHostActive: true });
  });

  it("filters samples separately and resolves omitted roles from the current draft, not the preview", () => {
    const [item] = pickerItems("samples", [], "nord", "샘플", "NoRd").ordered;
    expect(item.source).toBe("sample");
    if (item.source !== "sample") throw new Error("Expected a sample");
    expect(item.extensionDisplay).toBe("샘플");
    expect(item.isEditingSource).toBe(true);
    expect(item.isHostActive).toBe(false);
    expect(item.palette?.rolesFound).toBeGreaterThan(0);
    const draft = {
      ...defaultTheme,
      typography: { ...defaultTheme.typography, terminalFontSize: 21 },
    };
    const imported = parseVsCodeThemeValue(item.sampleValue, draft);
    expect(imported.ui.background).toBe(item.palette?.bg);
    expect(imported.typography.terminalFontSize).toBe(21);
  });

  it("matches installed themes across NFC and NFD Korean forms without Hangul Jamo false positives", () => {
    const installed = [
      {
        id: "local.nfc::여름",
        label: "여름 다크".normalize("NFC"),
        extensionId: "local.nfc",
        uiTheme: "vs-dark",
      },
      {
        id: "local.nfd::여름",
        label: "여름 라이트".normalize("NFD"),
        extensionId: "local.nfd",
        uiTheme: "vs",
      },
      {
        id: "local.other::역",
        label: "역전 테마".normalize("NFC"),
        extensionId: "local.other",
        uiTheme: "vs-dark",
      },
    ];
    expect(
      pickerItems("installed", installed, undefined, "Sample", "여름".normalize("NFD")).ordered.map(
        (item) => item.id,
      ),
    ).toEqual(["local.nfc::여름", "local.nfd::여름"]);
    expect(
      pickerItems("installed", installed, undefined, "Sample", "여름".normalize("NFC")).ordered.map(
        (item) => item.id,
      ),
    ).toEqual(["local.nfc::여름", "local.nfd::여름"]);
    expect(
      pickerItems("installed", installed, undefined, "Sample", "여".normalize("NFC")).ordered.map(
        (item) => item.id,
      ),
    ).toEqual(["local.nfc::여름", "local.nfd::여름"]);
  });
});
