import { describe, expect, it } from "vitest";

import {
  BASE_COLOR_THEME,
  buildApplyPlan,
  buildRevertPlan,
  HUEFY_THEME_LABEL,
  hasThemePayloadEntries,
  makeEmptyAppliedState,
} from "../../../extensions/vscode/src/themeArtifacts/themeApply";

const EMPTY_PAYLOAD = {
  "workbench.colorCustomizations": {},
  "editor.tokenColorCustomizations": {},
  "editor.semanticTokenColorCustomizations": {},
  "editor.fontFamily": undefined,
  "editor.fontSize": undefined,
  "editor.lineHeight": undefined,
  "editor.fontLigatures": undefined,
  "terminal.integrated.fontFamily": undefined,
  "terminal.integrated.fontSize": undefined,
  "terminal.integrated.lineHeight": undefined,
};

describe("theme payload guard", () => {
  it("rejects an empty apply payload", () => {
    expect(hasThemePayloadEntries(EMPTY_PAYLOAD)).toBe(false);
  });

  it("accepts semantic-only and typography-only payloads", () => {
    expect(
      hasThemePayloadEntries({
        ...EMPTY_PAYLOAD,
        "editor.semanticTokenColorCustomizations": {
          rules: { function: { foreground: "#abcdef" } },
        },
      }),
    ).toBe(true);

    expect(
      hasThemePayloadEntries({
        ...EMPTY_PAYLOAD,
        "editor.fontFamily": "Fira Code",
      }),
    ).toBe(true);
  });
});

describe("theme overlay apply plan (base preservation & absent original settings)", () => {
  it("never writes or backs up workbench.colorTheme on overlay apply and preserves original backups", () => {
    const plan = buildApplyPlan({
      appliedState: null,
      current: {
        colorTheme: "Solarized Dark",
        colorThemeExisted: true,
        workbench: {
          "editor.background": "#111111",
          "sideBar.background": "#222222",
        },
        token: {
          comments: "#333333",
        },
        semantic: {
          variable: "#444444",
        },
        settings: {
          "editor.fontSize": 14,
          "editor.lineHeight": 20,
          "terminal.integrated.fontSize": 12,
        },
        rootExisted: { workbench: true, token: true, semantic: true },
      },
      payload: {
        "workbench.colorCustomizations": {
          "editor.background": "#101010",
          "editor.foreground": "#f1f1f1",
        },
        "editor.tokenColorCustomizations": {
          comments: "#00ff00",
        },
        "editor.semanticTokenColorCustomizations": {
          variable: "#ff00ff",
        },
        "editor.fontFamily": "Fira Code",
        "editor.fontSize": 16,
        "editor.lineHeight": 24,
        "editor.fontLigatures": true,
        "terminal.integrated.fontFamily": "Hack",
        "terminal.integrated.fontSize": 15,
        "terminal.integrated.lineHeight": 18,
      },
    });

    expect(plan.shouldWriteColorTheme).toBe(false);
    expect(plan.appliedState.colorTheme).toBeNull();
    expect(plan.workbench).toEqual({
      "editor.background": "#101010",
      "editor.foreground": "#f1f1f1",
      "sideBar.background": "#222222",
    });
    expect(plan.token).toEqual({ comments: "#00ff00" });
    expect(plan.semantic).toEqual({ variable: "#ff00ff" });
    expect(plan.appliedState.workbench["editor.background"]).toEqual({
      existed: true,
      value: "#111111",
      appliedValue: "#101010",
    });
    expect(plan.appliedState.workbench["editor.foreground"]).toEqual({
      existed: false,
      appliedValue: "#f1f1f1",
    });
    expect(plan.appliedState.settings["editor.fontSize"]).toEqual({
      existed: true,
      value: 14,
      appliedValue: 16,
    });
  });

  it("reverts absent original roots to undefined without touching workbench.colorTheme", () => {
    const plan = buildApplyPlan({
      appliedState: null,
      current: {
        colorThemeExisted: false,
        workbench: {},
        token: {},
        semantic: {},
        settings: {},
        rootExisted: { workbench: false, token: false, semantic: false },
      },
      payload: {
        ...EMPTY_PAYLOAD,
        "workbench.colorCustomizations": { "editor.background": "#101010" },
      },
      colorsOnly: true,
    });

    expect(plan.shouldWriteColorTheme).toBe(false);
    expect(plan.appliedState.colorTheme).toBeNull();

    const revert = buildRevertPlan({
      appliedState: plan.appliedState,
      current: {
        colorThemeExisted: false,
        workbench: plan.workbench,
        token: {},
        semantic: {},
        settings: {},
      },
    });

    expect(revert).not.toBeNull();
    expect(revert?.shouldWriteColorTheme).toBe(false);
    expect(revert?.workbench).toEqual({});
    expect(revert?.workbenchRootValue).toBeUndefined();
  });

  it("preserves the first backup across repeated live updates while advancing appliedValue", () => {
    const first = buildApplyPlan({
      appliedState: null,
      current: {
        colorTheme: "Solarized Dark",
        workbench: { "editor.background": "#111111" },
        token: {},
        semantic: {},
        settings: {},
      },
      payload: {
        ...EMPTY_PAYLOAD,
        "workbench.colorCustomizations": { "editor.background": "#101010" },
      },
      colorsOnly: true,
    });

    const second = buildApplyPlan({
      appliedState: first.appliedState,
      current: {
        colorTheme: "Solarized Dark",
        workbench: first.workbench,
        token: first.token,
        semantic: first.semantic,
        settings: {},
      },
      payload: {
        ...EMPTY_PAYLOAD,
        "workbench.colorCustomizations": { "editor.background": "#202020" },
      },
      colorsOnly: true,
    });

    expect(second.appliedState.workbench["editor.background"]).toEqual({
      existed: true,
      value: "#111111",
      appliedValue: "#202020",
    });
  });
});

describe("slot ownership and legacy colorTheme compatibility", () => {
  it("restores a saved slot backup only while Huefy is still selected", () => {
    const appliedState = makeEmptyAppliedState();
    appliedState.colorTheme = {
      existed: true,
      value: "Tokyo Night",
      appliedValue: HUEFY_THEME_LABEL,
    };

    // When current colorTheme is still Huefy -> restores Tokyo Night.
    const revertMatching = buildRevertPlan({
      appliedState,
      current: {
        colorTheme: HUEFY_THEME_LABEL,
        colorThemeExisted: true,
        workbench: {},
        token: {},
        semantic: {},
        settings: {},
      },
    });
    expect(revertMatching?.shouldWriteColorTheme).toBe(true);
    expect(revertMatching?.colorTheme).toBe("Tokyo Night");

    // When user switched to Default Dark Modern -> preserves user choice!
    const revertUserSwitched = buildRevertPlan({
      appliedState,
      current: {
        colorTheme: BASE_COLOR_THEME,
        colorThemeExisted: true,
        workbench: {},
        token: {},
        semantic: {},
        settings: {},
      },
    });
    expect(revertUserSwitched?.shouldWriteColorTheme).toBe(false);

    // When user explicitly removed workbench.colorTheme -> preserves removal!
    const revertUserRemoved = buildRevertPlan({
      appliedState,
      current: {
        colorThemeExisted: false,
        workbench: {},
        token: {},
        semantic: {},
        settings: {},
      },
    });
    expect(revertUserRemoved?.shouldWriteColorTheme).toBe(false);
  });

  it("restores legacy journal colorTheme (without appliedValue) ONLY when current is Default Dark Modern or Huefy", () => {
    const legacyState = makeEmptyAppliedState();
    legacyState.colorTheme = {
      existed: true,
      value: "Solarized Dark",
    };

    const onDefaultDarkModern = buildRevertPlan({
      appliedState: legacyState,
      current: {
        colorTheme: BASE_COLOR_THEME,
        colorThemeExisted: true,
        workbench: {},
        token: {},
        semantic: {},
        settings: {},
      },
    });
    expect(onDefaultDarkModern?.shouldWriteColorTheme).toBe(true);
    expect(onDefaultDarkModern?.colorTheme).toBe("Solarized Dark");

    const onHuefy = buildRevertPlan({
      appliedState: legacyState,
      current: {
        colorTheme: HUEFY_THEME_LABEL,
        colorThemeExisted: true,
        workbench: {},
        token: {},
        semantic: {},
        settings: {},
      },
    });
    expect(onHuefy?.shouldWriteColorTheme).toBe(true);
    expect(onHuefy?.colorTheme).toBe("Solarized Dark");

    // Different current theme -> preserved.
    const onOtherTheme = buildRevertPlan({
      appliedState: legacyState,
      current: {
        colorTheme: "Catppuccin Mocha",
        colorThemeExisted: true,
        workbench: {},
        token: {},
        semantic: {},
        settings: {},
      },
    });
    expect(onOtherTheme?.shouldWriteColorTheme).toBe(false);

    // Explicit removal -> preserved.
    const onRemoved = buildRevertPlan({
      appliedState: legacyState,
      current: {
        colorThemeExisted: false,
        workbench: {},
        token: {},
        semantic: {},
        settings: {},
      },
    });
    expect(onRemoved?.shouldWriteColorTheme).toBe(false);
  });

  it("returns null when there is nothing to revert", () => {
    expect(
      buildRevertPlan({
        appliedState: makeEmptyAppliedState(),
        current: {
          workbench: {},
          token: {},
          semantic: {},
          settings: {},
        },
      }),
    ).toBeNull();
  });
});
