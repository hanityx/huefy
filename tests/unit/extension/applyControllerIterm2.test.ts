import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  applyMode: "overlay",
  colorTheme: "",
  inspect: vi.fn(),
  selectTheme: vi.fn(),
  notice: vi.fn(),
  applyOverlay: vi.fn<(payload: unknown, options?: unknown) => Promise<void>>(
    async () => undefined,
  ),
  applySlot: vi.fn<(payload: unknown) => Promise<void>>(async () => undefined),
  applyLive: vi.fn<(payload: unknown) => Promise<void>>(async () => undefined),
  applyIterm2Palette: vi.fn<(workbench: unknown) => Promise<void>>(async () => undefined),
  showWarningMessage: vi.fn<(message: string) => Promise<void>>(async () => undefined),
}));

vi.mock("vscode", () => ({
  commands: { executeCommand: mocks.selectTheme },
  workspace: {
    getConfiguration: () => ({
      get: (key: string, fallback: unknown) =>
        key === "colorTheme" ? mocks.colorTheme : key === "applyMode" ? mocks.applyMode : fallback,
      inspect: mocks.inspect,
      update: async () => undefined,
    }),
  },
  window: {
    showWarningMessage: mocks.showWarningMessage,
    showInformationMessage: mocks.notice,
  },
  l10n: {
    t: (message: string, ...args: unknown[]) =>
      message.replace(/\{(\d+)\}/g, (_match, index: string) => String(args[Number(index)] ?? "")),
  },
  ConfigurationTarget: { Global: 1 },
}));

vi.mock("../../../extensions/vscode/src/host/iterm2Apply", () => ({
  applyIterm2Palette: mocks.applyIterm2Palette,
}));

vi.mock("../../../extensions/vscode/src/themeArtifacts/settingsTransaction", () => ({
  createSettingsTransactionManager: () => ({
    applyOverlay: mocks.applyOverlay,
    applySlot: mocks.applySlot,
    applyLive: mocks.applyLive,
    revert: vi.fn(async () => ({ reverted: false })),
    reloadJournal: vi.fn(),
    hasAppliedState: () => false,
    getAppliedState: () => null,
    runExclusive: vi.fn(),
  }),
}));

import { createThemeApplyController } from "../../../extensions/vscode/src/controllers/applyController";
import type { ExtensionState } from "../../../extensions/vscode/src/host/extensionState";

const payload = {
  "workbench.colorCustomizations": { "terminal.background": "#101010" },
  "editor.tokenColorCustomizations": {},
} as never;

const createController = () => createThemeApplyController({} as ExtensionState);

describe("applyThemePayloadByMode iTerm2 auto-apply", () => {
  beforeEach(() => {
    mocks.colorTheme = "";
    mocks.inspect.mockReset();
    mocks.notice.mockReset().mockResolvedValue(undefined);
    mocks.selectTheme.mockClear();
    mocks.applyMode = "overlay";
    mocks.applyOverlay.mockClear();
    mocks.applySlot.mockClear();
    mocks.applyLive.mockClear();
    mocks.applyIterm2Palette.mockReset();
    mocks.applyIterm2Palette.mockResolvedValue(undefined);
    mocks.showWarningMessage.mockClear();
  });

  it("prevents half-applied palettes without blocking unrelated or identical overrides", async () => {
    const controller = createController();
    mocks.colorTheme = "Dark Modern";
    mocks.inspect.mockReturnValue({ workspaceValue: { "terminal.background": "#222222" } });
    await expect(controller.applyThemePayloadByMode(payload)).rejects.toThrow(
      /Workspace settings.*terminal.background/,
    );
    mocks.inspect.mockReturnValue({
      globalValue: { "[Dark*]": { "terminal.background": "#333333" } },
    });
    await expect(controller.applyLiveThemePayload(payload)).rejects.toThrow(
      /User settings.*terminal.background/,
    );
    expect(mocks.applyOverlay).not.toHaveBeenCalled();
    expect(mocks.applyLive).not.toHaveBeenCalled();
    expect(mocks.applyIterm2Palette).not.toHaveBeenCalled();
    mocks.inspect.mockReturnValue({
      workspaceValue: { "editor.background": "#333333", "terminal.background": "#101010" },
    });
    await controller.applyThemePayloadByMode(payload);
    expect(mocks.applyOverlay).toHaveBeenCalledOnce();
  });

  it("offers the native picker for an unowned legacy theme, without guessing a replacement", async () => {
    mocks.colorTheme = "Huefy";
    const controller = createController();
    await controller.revertTheme();
    expect(mocks.selectTheme).not.toHaveBeenCalled();
    mocks.notice.mockImplementationOnce(async (_message, action) => action);
    await controller.revertTheme();
    expect(mocks.selectTheme).toHaveBeenCalledWith("workbench.action.selectTheme");
  });

  it("runs iTerm2 apply for colorsOnly (Studio / Pack / deeplink) applies", async () => {
    mocks.applyMode = "slot";
    await createController().applyThemePayloadByMode(payload, { colorsOnly: true });

    expect(mocks.applyOverlay).toHaveBeenCalledWith(payload, { colorsOnly: true });
    expect(mocks.applySlot).not.toHaveBeenCalled();
    expect(mocks.applyIterm2Palette).toHaveBeenCalledTimes(1);
    expect(mocks.applyIterm2Palette).toHaveBeenCalledWith({ "terminal.background": "#101010" });
  });

  it("ignores legacy slot preferences even on full applies and still sends iTerm2 colors", async () => {
    mocks.applyMode = "slot";
    await createController().applyThemePayloadByMode(payload);

    expect(mocks.applySlot).not.toHaveBeenCalled();
    expect(mocks.applyOverlay).toHaveBeenCalledOnce();
    expect(mocks.applyIterm2Palette).toHaveBeenCalledTimes(1);
  });

  it("warns without failing the theme apply when iTerm2 apply throws", async () => {
    mocks.applyIterm2Palette.mockRejectedValueOnce(new Error("osascript denied"));

    await expect(
      createController().applyThemePayloadByMode(payload, { colorsOnly: true }),
    ).resolves.toBeUndefined();

    expect(mocks.applyOverlay).toHaveBeenCalledTimes(1);
    expect(mocks.showWarningMessage).toHaveBeenCalledTimes(1);
    expect(mocks.showWarningMessage.mock.calls[0]?.[0]).toContain("osascript denied");
  });

  it("never sends live orb-drag updates to iTerm2", async () => {
    await createController().applyLiveThemePayload(payload);

    expect(mocks.applyLive).toHaveBeenCalledWith(payload, undefined);
    expect(mocks.applyIterm2Palette).not.toHaveBeenCalled();
  });
});
