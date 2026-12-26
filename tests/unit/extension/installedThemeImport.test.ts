import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildInstalledThemeSnapshot,
  listInstalledThemes,
  listInstalledThemesWithPreviews,
  type InstalledThemeExtensionSource,
} from "../../../extensions/vscode/src/themeArtifacts/installedThemes";
import { createStudioDraftStorage } from "../../../extensions/vscode/src/host/studioDraftStorage";
import {
  createWebviewMessageHandler,
  parseThemeMessage,
} from "../../../extensions/vscode/src/host/messageHandler";
import { parseVsCodeThemeValue } from "../../../src/shared/infra/vscode";
import { cloneTheme, defaultTheme } from "../../../src/shared/model/models";

const tempDirs: string[] = [];

type MockWindow = {
  acquireVsCodeApi?: () => { postMessage: (message: unknown) => void };
  addEventListener?: (type: string, handler: EventListenerOrEventListenerObject) => void;
  removeEventListener?: (type: string, handler: EventListenerOrEventListenerObject) => void;
};

const getWindowTarget = () => globalThis as typeof globalThis & { window?: MockWindow };

afterEach(async () => {
  vi.resetModules();
  delete getWindowTarget().window;
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

const createInstalledThemeFixtures = async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "huefy-installed-"));
  tempDirs.push(root);

  const extA = path.join(root, "ext-a");
  const extB = path.join(root, "ext-b");
  await fs.mkdir(path.join(extA, "themes"), { recursive: true });
  await fs.mkdir(path.join(extB, "themes"), { recursive: true });

  // Base theme with JSONC comments and trailing commas (common in built-in VS Code themes).
  await fs.writeFile(
    path.join(extA, "themes", "base.json"),
    `{
      // Base background comment
      "colors": {
        "editor.background": "#1e1e1e",
        "editor.foreground": "#d4d4d4",
      },
      /* Block comment */
      "tokenColors": [
        { "scope": "keyword.control", "settings": { "foreground": "#569cd6" } },
        { "scope": "keyword.operator", "settings": { "foreground": "#ff9900" } },
      ],
      "semanticTokenColors": {
        "property": "#9cdcfe",
      },
    }`,
    "utf8",
  );

  await fs.writeFile(
    path.join(extA, "themes", "dark-plus.json"),
    JSON.stringify({
      include: "./base.json",
      colors: {
        "editor.selectionBackground": "#264f78",
      },
      semanticTokenColors: {
        function: { foreground: "#dcdcaa" },
      },
    }),
    "utf8",
  );

  await fs.writeFile(
    path.join(extB, "themes", "tokyo.json"),
    JSON.stringify({
      colors: {
        "editor.background": "#1a1b26",
        "editor.foreground": "#c0caf5",
      },
      tokenColors: [{ scope: "string", settings: { foreground: "#9ece6a" } }],
    }),
    "utf8",
  );

  const extensions: InstalledThemeExtensionSource[] = [
    {
      extensionId: "enkia.tokyo-night",
      extensionName: "Tokyo Night",
      extensionPath: extB,
      themes: [
        { label: "Tokyo Night", uiTheme: "vs-dark", path: "./themes/tokyo.json" },
        // Duplicate entry should be deduplicated.
        { label: "Tokyo Night", uiTheme: "vs-dark", path: "./themes/tokyo.json" },
        // Path traversal attempt must be rejected.
        { label: "Evil Traversal", uiTheme: "vs-dark", path: "../../etc/passwd" },
      ],
    },
    {
      extensionId: "vscode.theme-defaults",
      extensionName: "Default Themes",
      extensionPath: extA,
      themes: [
        {
          id: "Default Dark+",
          label: "Dark+",
          uiTheme: "vs-dark",
          path: "./themes/dark-plus.json",
        },
      ],
    },
  ];

  return { extensions };
};

describe("VS Code installed theme dynamic explorer (C1)", () => {
  it("enumerates local installed themes deduplicated, sorted, marking active theme, and rejecting traversal", async () => {
    const { extensions } = await createInstalledThemeFixtures();

    const listed = listInstalledThemes(extensions, "Default Dark+");

    expect(listed).toEqual([
      {
        id: "vscode.theme-defaults::Default Dark+",
        label: "Dark+",
        uiTheme: "vs-dark",
        extensionId: "vscode.theme-defaults",
        extensionName: "Default Themes",
        isActive: true,
      },
      {
        id: "enkia.tokyo-night::Tokyo Night",
        label: "Tokyo Night",
        uiTheme: "vs-dark",
        extensionId: "enkia.tokyo-night",
        extensionName: "Tokyo Night",
        isActive: false,
      },
    ]);
  });

  it("loads an installed theme snapshot cleanly via include inheritance + JSONC fallback", async () => {
    const { extensions } = await createInstalledThemeFixtures();

    const snapshot = await buildInstalledThemeSnapshot({
      themeId: "vscode.theme-defaults::Default Dark+",
      extensions,
      activeColorTheme: "Tokyo Night",
    });

    expect(snapshot.name).toBe("Dark+");
    expect(snapshot.colors).toEqual({
      "editor.background": "#1e1e1e",
      "editor.foreground": "#d4d4d4",
      "editor.selectionBackground": "#264f78",
    });

    const parsed = parseVsCodeThemeValue(snapshot, cloneTheme(defaultTheme));
    expect(parsed.ui.background).toBe("#1e1e1e");
    expect(parsed.ui.selection).toBe("#264f78");
    expect(parsed.tokens.keyword.color).toBe("#569cd6");
    expect(parsed.tokens.operator.color).toBe("#ff9900");
    expect(parsed.tokens.property.color).toBe("#9cdcfe");
    expect(parsed.tokens.function.color).toBe("#dcdcaa");

    await expect(
      buildInstalledThemeSnapshot({
        themeId: "nonexistent::theme",
        extensions,
      }),
    ).rejects.toThrow("Installed theme not found");
  });

  it("routes list-installed-themes and load-installed-theme with matching requestId and themeId", async () => {
    expect(parseThemeMessage({ type: "list-installed-themes", requestId: "list-1" })).toEqual({
      type: "list-installed-themes",
      requestId: "list-1",
    });
    expect(
      parseThemeMessage({
        type: "load-installed-theme",
        themeId: "enkia.tokyo-night::Tokyo Night",
        requestId: "load-1",
      }),
    ).toEqual({
      type: "load-installed-theme",
      themeId: "enkia.tokyo-night::Tokyo Night",
      requestId: "load-1",
    });

    const posted: unknown[] = [];
    const { extensions } = await createInstalledThemeFixtures();
    const storage = createStudioDraftStorage({ getStore: () => null });

    const handler = createWebviewMessageHandler({
      postToPanel: async (msg) => {
        posted.push(msg);
        return true;
      },
      applyLiveThemePayload: async () => undefined,
      applyThemePayloadByMode: async () => undefined,
      revertTheme: async () => undefined,
      postCurrentThemeSnapshot: async () => undefined,
      postInstalledThemes: async (requestId) => {
        posted.push({
          type: "installed-themes",
          themes: listInstalledThemes(extensions, "Tokyo Night"),
          activeThemeLabel: "Tokyo Night",
          requestId,
        });
      },
      postInstalledThemeSnapshot: async (themeId, requestId) => {
        const snapshot = await buildInstalledThemeSnapshot({ themeId, extensions });
        posted.push({
          type: "current-theme-snapshot",
          payload: snapshot,
          themeId,
          requestId,
        });
      },
      studioDraftStorage: storage,
      hasAppliedState: () => false,
      copyText: async () => undefined,
      flushPendingApplyRecipe: async () => undefined,
    });

    await handler.handleMessage({ type: "list-installed-themes", requestId: "list-7" });
    await handler.handleMessage({
      type: "load-installed-theme",
      themeId: "enkia.tokyo-night::Tokyo Night",
      requestId: "load-8",
    });

    expect(posted[0]).toMatchObject({
      type: "installed-themes",
      activeThemeLabel: "Tokyo Night",
      requestId: "list-7",
    });
    expect(posted[1]).toMatchObject({
      type: "current-theme-snapshot",
      themeId: "enkia.tokyo-night::Tokyo Night",
      requestId: "load-8",
    });
  });

  it("exposes frontend bridge helpers for listing, loading, and subscribing to installed themes", async () => {
    const postMessage = vi.fn();
    const listeners = new Map<string, EventListener>();
    getWindowTarget().window = {
      acquireVsCodeApi: () => ({ postMessage }),
      addEventListener: (type, fn) => listeners.set(type, fn as EventListener),
      removeEventListener: (type) => listeners.delete(type),
    };

    const bridge = await import("../../../src/shared/infra/vscodeBridge");
    const received = vi.fn();
    const unsubscribe = bridge.subscribeToInstalledThemesMessages(received);

    bridge.listInstalledThemes("req-list");
    bridge.loadInstalledTheme("enkia.tokyo-night::Tokyo Night", "req-load");

    expect(postMessage).toHaveBeenNthCalledWith(1, {
      type: "list-installed-themes",
      requestId: "req-list",
    });
    expect(postMessage).toHaveBeenNthCalledWith(2, {
      type: "load-installed-theme",
      themeId: "enkia.tokyo-night::Tokyo Night",
      requestId: "req-load",
    });

    const onMsg = listeners.get("message");
    expect(onMsg).toBeDefined();
    onMsg?.(
      new MessageEvent("message", {
        data: {
          type: "installed-themes",
          requestId: "req-list",
          activeThemeLabel: "Dark+",
          themes: [
            {
              id: "vscode.theme-defaults::Default Dark+",
              label: "Dark+",
              extensionId: "vscode.theme-defaults",
              isActive: true,
            },
          ],
        },
      }),
    );

    expect(received).toHaveBeenCalledWith({
      type: "installed-themes",
      requestId: "req-list",
      activeThemeLabel: "Dark+",
      themes: [
        {
          id: "vscode.theme-defaults::Default Dark+",
          label: "Dark+",
          extensionId: "vscode.theme-defaults",
          isActive: true,
        },
      ],
    });

    unsubscribe();
  });

  it("extracts real preview swatches and exact measured rolesFound (0..14) from installed files on disk", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "huefy-preview-test-"));
    tempDirs.push(root);
    const themesDir = path.join(root, "themes");
    await fs.mkdir(themesDir, { recursive: true });

    await fs.writeFile(
      path.join(themesDir, "nordic-specimen.json"),
      `{
        // Real installed specimen with distinct #7AA2F7 keyword (NOT stock Nord #81A1C1)
        "colors": {
          "editor.background": "#121620",
          "editor.foreground": "#d8dee9",
          "editor.selectionBackground": "#243044"
        },
        "tokenColors": [
          { "scope": "keyword", "settings": { "foreground": "#7AA2F7" } },
          { "scope": "string", "settings": { "foreground": "#9ECE6A" } }
        ]
      }`,
      "utf8",
    );
    await fs.writeFile(path.join(themesDir, "broken.json"), "{ invalid json", "utf8");

    const extensions: InstalledThemeExtensionSource[] = [
      {
        extensionId: "huefy.nordic-specimen",
        extensionPath: root,
        themes: [
          {
            label: "Nordic Specimen Dark",
            uiTheme: "vs-dark",
            path: "./themes/nordic-specimen.json",
          },
          { label: "Broken Theme", uiTheme: "vs-dark", path: "./themes/broken.json" },
        ],
      },
    ];

    const list = await listInstalledThemesWithPreviews(extensions, "Nordic Specimen Dark");
    const nordic = list.find((e) => e.label === "Nordic Specimen Dark");
    const broken = list.find((e) => e.label === "Broken Theme");

    expect(nordic?.preview).toBeDefined();
    expect(nordic?.preview?.bg).toBe("#121620");
    expect(nordic?.preview?.fg).toBe("#d8dee9");
    expect(nordic?.preview?.keyword).toBe("#7aa2f7");
    expect(nordic?.preview?.string).toBe("#9ece6a");
    expect(nordic?.preview?.rolesFound).toBe(5);

    expect(broken?.preview?.rolesFound).toBe(0);

    // Loading a broken theme rejects cleanly instead of returning an empty doc
    await expect(
      buildInstalledThemeSnapshot({
        themeId: "huefy.nordic-specimen::Broken Theme",
        extensions,
      }),
    ).rejects.toThrow();
  });
});
