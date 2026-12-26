import { describe, expect, it } from "vitest";
import { translateExtensionStudio } from "../../../src/extension/extensionStudioCopy";
import type { Locale } from "../../../src/shared/model/i18n";

describe("ExtensionStudio copy & unified store wiring", () => {
  it("translates VS Code webview controls for Korean", () => {
    expect(translateExtensionStudio("ko", "action.apply")).toBe("VS Code에 적용");
    expect(translateExtensionStudio("ko", "action.revert")).toBe("적용 취소");
    expect(translateExtensionStudio("ko", "nav.packs")).toBe("테마 팩");
    expect(translateExtensionStudio("ko", "live.shortOn")).toBe("라이브");
    expect(translateExtensionStudio("ko", "live.shortOff")).toBe("라이브");
    expect(translateExtensionStudio("ko", "picker.baseLabel")).toBe("기준");
  });

  it("translates VS Code webview controls for Brazilian Portuguese", () => {
    expect(translateExtensionStudio("pt-BR", "action.apply")).toBe("Aplicar no VS Code");
    expect(translateExtensionStudio("pt-BR", "action.revert")).toBe("Reverter");
    expect(translateExtensionStudio("pt-BR", "nav.studio")).toBe("Studio");
    expect(translateExtensionStudio("pt-BR", "nav.packs")).toBe("Pacotes");
    expect(translateExtensionStudio("pt-BR", "picker.baseLabel")).toBe("Origem");
  });

  it("describes source-load failure without implying any local draft was lost", () => {
    expect(translateExtensionStudio("en", "picker.failedSource")).toContain(
      "Your draft is unchanged.",
    );
    expect(translateExtensionStudio("ko", "picker.failedSource")).toContain("초안은 그대로예요.");
    expect(translateExtensionStudio("pt-BR", "picker.failedSource")).toContain(
      "Seu rascunho não foi alterado.",
    );
    expect(translateExtensionStudio("fr" as Locale, "picker.failedSource")).toBe(
      translateExtensionStudio("en", "picker.failedSource"),
    );
  });

  it("falls back to English for unsupported runtime locale strings", () => {
    expect(translateExtensionStudio("fr" as Locale, "action.apply")).toBe("Apply to VS Code");
    expect(translateExtensionStudio("fr" as Locale, "picker.baseLabel")).toBe("Source");
  });
});
