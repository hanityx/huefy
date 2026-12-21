import { describe, expect, it } from "vitest";
import { EN_MESSAGES, type MessageKey } from "../../../src/shared/model/i18n/en";
import { MESSAGE_CATALOGS } from "../../../src/shared/model/i18n/catalogs";
import { LOCALE_OPTIONS } from "../../../src/shared/model/i18n";

const placeholders = (text: string) => text.match(/\{\{\w+\}\}/g)?.sort() ?? [];

describe("i18n catalogs", () => {
  it("registers every locale option in the message catalog map", () => {
    expect(Object.keys(MESSAGE_CATALOGS).sort()).toEqual(
      LOCALE_OPTIONS.map((option) => option.value).sort(),
    );
    expect(MESSAGE_CATALOGS.en).toBe(EN_MESSAGES);
  });

  it("maintains exact key parity, non-empty values, and placeholder parity across all six catalogs", () => {
    const canonicalKeys = (Object.keys(EN_MESSAGES) as MessageKey[]).sort();
    expect(canonicalKeys).toHaveLength(445);

    for (const { value } of LOCALE_OPTIONS) {
      const messages = MESSAGE_CATALOGS[value];
      expect(Object.keys(messages).sort(), value).toEqual(canonicalKeys);
      for (const key of canonicalKeys) {
        const text = messages[key];
        expect(text?.trim(), `${value}:${key}`).toBeTruthy();
        expect(placeholders(text ?? ""), `${value}:${key}`).toEqual(placeholders(EN_MESSAGES[key]));
      }
    }
  });

  it("localizes the missing-comparison explanation and generated JSON action in every catalog", () => {
    for (const { value } of LOCALE_OPTIONS) {
      const messages = MESSAGE_CATALOGS[value];
      expect(messages["studio.portableBaselineUnavailableWithDownload"]).toContain("Huefy");
      expect(messages["studio.portableDownloadEditedPalette"]).toContain("JSON");
      expect(messages["studio.portableBaselineUnavailableWithDownload"]).not.toBe(
        messages["studio.portableBaselineUnavailable"],
      );
    }
    expect(MESSAGE_CATALOGS.ko["studio.portableDownloadEditedPalette"]).toBe(
      "편집 팔레트 JSON 다운로드",
    );
  });

  it("describes swatch selection separately from locking in every catalog", () => {
    const actionKeys = [
      "composer.actionSelect",
      "composer.actionSelectLocked",
      "composer.actionLock",
      "composer.actionUnlock",
    ] as const;
    for (const { value } of LOCALE_OPTIONS) {
      const messages = MESSAGE_CATALOGS[value];
      expect(new Set(actionKeys.map((key) => messages[key])).size, value).toBe(actionKeys.length);
      expect(messages["composer.actionSelectLocked"], value).toContain(
        messages["composer.actionSelect"].toLocaleLowerCase(value),
      );
      expect(messages["composer.chipTitle"], value).toMatch(/\{\{action\}\}$/);
      expect(messages["composer.chipAria"], value).toMatch(/\{\{action\}\}$/);
    }
    expect(MESSAGE_CATALOGS.en["composer.actionSelectLocked"]).toBe("Locked, select role");
    expect(MESSAGE_CATALOGS.ko["composer.actionSelectLocked"]).toBe("잠김, 역할 선택");
  });

  it("localizes locked wheel feedback and blocked-storage publish errors across all catalogs", () => {
    for (const { value } of LOCALE_OPTIONS) {
      const messages = MESSAGE_CATALOGS[value];
      expect(messages["composer.wheelLocked"], value).toContain("{{role}}");
      expect(messages["publish.errorStorageUnavailable"], value).toContain("localStorage");
      expect(messages["publish.errorStorageUnavailable"], value).toContain("sessionStorage");
    }
  });

  it("localizes threshold-aware unfixable and locked contrast feedback across all six catalogs", () => {
    for (const { value } of LOCALE_OPTIONS) {
      const messages = MESSAGE_CATALOGS[value];
      expect(placeholders(messages["studio.toolsContrastAllPass"]), value).toEqual(["{{level}}"]);
      expect(messages["studio.toolsContrastUnreachable"], value).toContain("{{level}}");
      expect(messages["studio.toolsContrastUnreachable"], value).toContain("{{target}}");
      expect(messages["studio.toolsContrastUnreachable"], value).toContain("{{max}}");
      expect(messages["studio.toolsContrastUnreachableBtn"], value).toContain("{{max}}");
      expect(messages["studio.toolsContrastMaxRolesBtn"], value).toContain("{{max}}");
      expect(messages["studio.toolsContrastLockedBlocked"], value).toContain("{{target}}");
      expect(messages["studio.toolsContrastLockedBtn"], value).toContain("{{level}}");
      expect(messages["studio.toolsContrastUnreachableBtn"], value).not.toBe(
        messages["studio.toolsAllPassBtn"],
      );
      expect(messages["studio.toolsContrastLockedBtn"], value).not.toBe(
        messages["studio.toolsAllPassBtn"],
      );
    }
  });
});
