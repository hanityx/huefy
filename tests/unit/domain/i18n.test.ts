import { describe, expect, it } from "vitest";
import {
  famousThemeNoteMessageKey,
  LOCALE_OPTIONS,
  resolveLocale,
  tokenMessageKey,
  translate,
} from "../../../src/shared/model/i18n";

describe("i18n", () => {
  it("resolves locale with safe defaults", () => {
    expect(resolveLocale(undefined)).toBe("en");
    expect(resolveLocale("ko-KR")).toBe("ko");
    expect(resolveLocale(" KO ")).toBe("ko");
    expect(resolveLocale("ja-JP")).toBe("ja");
    expect(resolveLocale("es-MX")).toBe("es");
    expect(resolveLocale("pt-PT")).toBe("pt-BR");
    expect(resolveLocale("pt-BR")).toBe("pt-BR");
    expect(resolveLocale("pt-br")).toBe("pt-BR");
    expect(resolveLocale("pt")).toBe("pt-BR");
    expect(resolveLocale("zh-cn")).toBe("zh-CN");
    expect(resolveLocale("zh")).toBe("zh-CN");
    expect(resolveLocale("zh-Hans-CN")).toBe("zh-CN");
    expect(resolveLocale("zh-Hans-HK")).toBe("zh-CN");
    expect(resolveLocale("en-US")).toBe("en");

    // Unsupported locales fall back gracefully to English.
    expect(resolveLocale("fr-FR")).toBe("en");
    expect(resolveLocale("de-AT")).toBe("en");
    expect(resolveLocale("ru-RU")).toBe("en");
    expect(resolveLocale("zh-TW")).toBe("en");
    expect(resolveLocale("ZH_mo")).toBe("en");
    expect(resolveLocale("zh-Hant-HK")).toBe("en");
    expect(resolveLocale("kok-IN")).toBe("en"); // Konkani is not Korean.
    expect(resolveLocale("es-!")).toBe("en");
  });

  it("builds strongly-typed message keys", () => {
    expect(tokenMessageKey("keyword")).toBe("token.keyword");
    expect(famousThemeNoteMessageKey("nord")).toBe("famous.nord.note");
  });

  it("interpolates template params", () => {
    const message = translate("en", "composer.fromBaseEdited", { name: "Nord", count: 3 });
    expect(message).toBe("from Nord · 3 edits");
  });

  it("replaces missing template params with empty strings", () => {
    const message = translate("en", "composer.fromBaseEdited", { name: "Nord" });
    expect(message).toBe("from Nord ·  edits");
  });

  it("treats unknown locale-like values as english", () => {
    expect(resolveLocale("it-IT")).toBe("en");
    expect(resolveLocale("")).toBe("en");
  });

  it("exposes the six unified locales in global developer ranking order with pure native labels", () => {
    expect(LOCALE_OPTIONS).toEqual([
      { value: "en", label: "English" },
      { value: "zh-CN", label: "简体中文" },
      { value: "es", label: "Español" },
      { value: "pt-BR", label: "Português (Brasil)" },
      { value: "ja", label: "日本語" },
      { value: "ko", label: "한국어" },
    ]);
    for (const option of LOCALE_OPTIONS) {
      expect(option.label).not.toMatch(/beta/i);
    }
  });

  it("translates vscode shell labels for both locales", () => {
    expect(translate("en", "preview.shell.explorer")).toBe("Explorer");
    expect(translate("ko", "preview.shell.explorer")).toBe("탐색기");
    expect(translate("en", "preview.shell.commandPalette")).toBe("command palette");
    expect(translate("ko", "preview.shell.commandPalette")).toBe("명령 팔레트");
  });

  it("labels generated appearance variants without carrying a mismatched base theme name", () => {
    expect(translate("en", "composer.generatedLight")).toBe("Light palette");
    expect(translate("ko", "composer.generatedLight")).toBe("라이트 팔레트");
    expect(translate("en", "composer.generatedDark")).toBe("Dark palette");
    expect(translate("ko", "composer.generatedDark")).toBe("다크 팔레트");
    expect(translate("es", "composer.generatedLight")).toBe("Paleta clara");
    expect(translate("pt-BR", "composer.generatedLight")).toBe("Paleta clara");
  });

  it("keeps product navigation names stable across all six locales", () => {
    for (const { value } of LOCALE_OPTIONS) {
      expect(translate(value, "toolbar.feed")).toBe("Themes");
      expect(translate(value, "feed.like")).toBe("Like");
      expect(translate(value, "feed.unlike")).toBe("Unlike");
      expect(translate(value, "feed.remix")).toBe("Remix");
    }
  });

  it("uses native developer UI terminology across zh-CN, es, pt-BR, and ja", () => {
    expect(translate("zh-CN", "browserExplorer.samples")).toBe("代码示例");
    expect(translate("zh-CN", "token.keyword")).toBe("关键字");
    expect(translate("zh-CN", "token.number")).toBe("数字");
    expect(translate("zh-CN", "token.function")).toBe("函数");
    expect(translate("zh-CN", "token.operator")).toBe("运算符");
    expect(translate("zh-CN", "token.property")).toBe("属性");
    expect(translate("zh-CN", "composer.appearanceLight")).toBe("浅色");
    expect(translate("zh-CN", "composer.appearanceDark")).toBe("深色");
    expect(translate("zh-CN", "composer.ariaLabel")).toBe("配色器");

    expect(translate("es", "token.string")).toBe("Cadena");
    expect(translate("es", "quick.lockToken")).toBe("Bloquear token");
    expect(translate("es", "instant.pin")).toBe("Fijar");
    expect(translate("es", "composer.appearanceLight")).toBe("Claro");

    expect(translate("pt-BR", "token.string")).toBe("String");
    expect(translate("pt-BR", "preview.shell.liveBadge")).toBe("AO VIVO");
    expect(translate("pt-BR", "action.deletePin")).toBe("Excluir pin");
    expect(translate("pt-BR", "composer.appearanceLight")).toBe("Claro");

    expect(translate("ja", "quick.background")).toBe("背景");
    expect(translate("ja", "preview.shell.explorer")).toBe("エクスプローラー");
    expect(translate("ja", "token.number")).toBe("数値");
    expect(translate("ja", "token.type")).toBe("型");
    expect(translate("ja", "token.function")).toBe("関数");
    expect(translate("ja", "token.operator")).toBe("演算子");
    expect(translate("ja", "composer.appearanceDark")).toBe("ダーク");
  });

  it("keeps release-critical themes and composer copy explicit across all six locales", () => {
    expect(translate("en", "feed.status.live")).toBe("Live themes");
    expect(translate("zh-CN", "feed.status.live")).toBe("实时主题");
    expect(translate("es", "feed.status.live")).toBe("Temas en directo");
    expect(translate("pt-BR", "feed.status.live")).toBe("Temas ao vivo");
    expect(translate("ja", "feed.status.live")).toBe("ライブテーマ");
    expect(translate("ko", "feed.status.live")).toBe("실시간 테마");

    expect(translate("en", "composer.markUsable")).toBe("Record usage intent");
    expect(translate("zh-CN", "composer.markUsable")).toBe("记录使用意向");
    expect(translate("es", "composer.markUsable")).toBe("Registrar intención de uso");
    expect(translate("pt-BR", "composer.markUsable")).toBe("Registrar intenção de uso");
    expect(translate("ja", "composer.markUsable")).toBe("利用意向を記録");
    expect(translate("ko", "composer.markUsable")).toBe("사용 의향 기록");

    expect(translate("en", "composer.copyPalette")).toBe("Copy palette JSON");
    expect(translate("ko", "composer.copyPalette")).toBe("팔레트 JSON 복사");
  });

  it("provides descriptive accessible names for compact feed actions", () => {
    expect(translate("en", "feed.applyAria", { theme: "Violet Carbon" })).toBe(
      "Apply Violet Carbon in VS Code",
    );
    expect(translate("ko", "feed.applyAria", { theme: "Violet Carbon" })).toBe(
      "Violet Carbon을 VS Code에 적용",
    );
    expect(translate("en", "feed.selected")).toBe("Selected");
    expect(translate("ko", "feed.selected")).toBe("선택됨");
  });

  it("localizes studio dock subtitles, composer metadata, and CVD labels in Korean", () => {
    expect(translate("ko", "composer.fromBase", { name: "Reference Theme" })).toBe(
      "기준: Reference Theme",
    );
    expect(translate("ko", "composer.fromBaseEdited", { name: "Reference Theme", count: 13 })).toBe(
      "기준: Reference Theme · 13개 수정",
    );
    expect(
      translate("ko", "composer.candidateProgress", { name: "Glacier", index: 1, total: 6 }),
    ).toBe("Glacier · 1 / 6");
    expect(translate("ko", "composer.rolesHeading")).toBe("역할");
    expect(translate("ko", "studio.sheetToolsSubtitle")).toBe("접근성·페어링");
    expect(translate("ko", "studio.toolsLightnessOnlyNote")).toBe(
      "명도만 조정해요. 색상과 채도는 유지됩니다.",
    );
    expect(translate("ko", "studio.toolsCloseCount", { count: 3 })).toBe("유사 3쌍");
    expect(translate("ko", "studio.cvdNormal")).toBe("기본");
    expect(translate("ko", "studio.cvdProtan")).toBe("적색약");
    expect(translate("ko", "studio.cvdDeutan")).toBe("녹색약");
    expect(translate("ko", "studio.cvdTritan")).toBe("청색약");
  });
});
