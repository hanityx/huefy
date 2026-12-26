import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildInstalledFontsSnapshot,
  extractPrimaryFontFamily,
  formatVsCodeEditorFontFamily,
  inspectFontFileFaces,
  scanInstalledMonospaceFonts,
} from "../../../extensions/vscode/src/host/installedFonts";
import {
  createWebviewMessageHandler,
  parseThemeMessage,
} from "../../../extensions/vscode/src/host/messageHandler";
import {
  buildListInstalledFontsMessage,
  buildSetEditorFontMessage,
  parseBridgeResultMessage,
  parseInstalledFontsMessage,
} from "../../../src/shared/infra/vscodeBridgeMessages";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

const encodeUtf16Be = (text: string): Buffer => {
  const buf = Buffer.alloc(text.length * 2);
  for (let i = 0; i < text.length; i += 1) {
    buf.writeUInt16BE(text.charCodeAt(i), i * 2);
  }
  return buf;
};

const buildSyntheticSfnt = ({
  familyName,
  typographicFamily,
  isFixedPitch = true,
  panoseMono = false,
}: {
  familyName: string;
  typographicFamily?: string;
  isFixedPitch?: boolean;
  panoseMono?: boolean;
}): Buffer => {
  const records: Array<{ nameId: number; data: Buffer }> = [
    { nameId: 1, data: encodeUtf16Be(familyName) },
  ];
  if (typographicFamily) {
    records.push({ nameId: 16, data: encodeUtf16Be(typographicFamily) });
  }

  const nameHeaderSize = 6 + records.length * 12;
  const stringsBuf = Buffer.concat(records.map((r) => r.data));
  const nameTable = Buffer.alloc(nameHeaderSize + stringsBuf.length);
  nameTable.writeUInt16BE(0, 0);
  nameTable.writeUInt16BE(records.length, 2);
  nameTable.writeUInt16BE(nameHeaderSize, 4);

  let strOffset = 0;
  records.forEach((rec, idx) => {
    const base = 6 + idx * 12;
    nameTable.writeUInt16BE(3, base); // Windows
    nameTable.writeUInt16BE(1, base + 2); // Unicode BMP
    nameTable.writeUInt16BE(0x0409, base + 4); // en-US
    nameTable.writeUInt16BE(rec.nameId, base + 6);
    nameTable.writeUInt16BE(rec.data.length, base + 8);
    nameTable.writeUInt16BE(strOffset, base + 10);
    rec.data.copy(nameTable, nameHeaderSize + strOffset);
    strOffset += rec.data.length;
  });

  const postTable = Buffer.alloc(32);
  postTable.writeUInt32BE(0x00020000, 0);
  postTable.writeUInt32BE(isFixedPitch ? 1 : 0, 12);

  const os2Table = Buffer.alloc(42);
  if (panoseMono) {
    os2Table[35] = 9;
  }

  const tables: Array<{ tag: string; data: Buffer }> = [
    { tag: "OS/2", data: os2Table },
    { tag: "name", data: nameTable },
    { tag: "post", data: postTable },
  ];

  const headerSize = 12 + tables.length * 16;
  const totalSize = headerSize + tables.reduce((sum, t) => sum + t.data.length, 0);
  const sfnt = Buffer.alloc(totalSize);
  sfnt.writeUInt32BE(0x00010000, 0);
  sfnt.writeUInt16BE(tables.length, 4);

  let dataOffset = headerSize;
  tables.forEach((table, idx) => {
    const recOffset = 12 + idx * 16;
    sfnt.write(table.tag, recOffset, 4, "ascii");
    sfnt.writeUInt32BE(dataOffset, recOffset + 8);
    sfnt.writeUInt32BE(table.data.length, recOffset + 12);
    table.data.copy(sfnt, dataOffset);
    dataOffset += table.data.length;
  });

  return sfnt;
};

describe("installedFonts host scanner & helpers", () => {
  it("extracts primary font family and formats clean VS Code editor.fontFamily stacks", () => {
    expect(extractPrimaryFontFamily("'JetBrains Mono', 'SF Mono', Consolas, monospace")).toBe(
      "JetBrains Mono",
    );
    expect(extractPrimaryFontFamily("monospace")).toBe("");
    expect(formatVsCodeEditorFontFamily("Fira Code")).toBe(
      "'Fira Code', 'SF Mono', Menlo, Monaco, Consolas, monospace",
    );
    expect(formatVsCodeEditorFontFamily("Menlo")).toBe(
      "Menlo, 'SF Mono', Monaco, Consolas, monospace",
    );
    expect(formatVsCodeEditorFontFamily("Bad;Font{}")).toBeNull();
  });

  it("parses synthetic SFNT fonts, prefers typographic family, maps .SF NS Mono, and filters proportional faces", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "huefy-fonts-test-"));
    tempDirs.push(dir);

    writeFileSync(
      path.join(dir, "jetbrains-medium.ttf"),
      buildSyntheticSfnt({
        familyName: "JetBrains Mono Medium",
        typographicFamily: "JetBrains Mono",
        isFixedPitch: true,
      }),
    );
    writeFileSync(
      path.join(dir, "sfnsmono.ttf"),
      buildSyntheticSfnt({
        familyName: ".SF NS Mono",
        isFixedPitch: true,
      }),
    );
    writeFileSync(
      path.join(dir, "panose-mono.otf"),
      buildSyntheticSfnt({
        familyName: "Custom Grid",
        isFixedPitch: false,
        panoseMono: true,
      }),
    );
    writeFileSync(
      path.join(dir, "proportional.ttf"),
      buildSyntheticSfnt({
        familyName: "Helvetica Neue",
        isFixedPitch: false,
        panoseMono: false,
      }),
    );
    writeFileSync(
      path.join(dir, "propo-nerd.ttf"),
      buildSyntheticSfnt({
        familyName: "MesloLGS Nerd Font Propo",
        isFixedPitch: true,
      }),
    );

    const singleFaces = await inspectFontFileFaces(path.join(dir, "jetbrains-medium.ttf"));
    expect(singleFaces).toEqual([
      { family: "JetBrains Mono", isFixedPitch: true, isPanoseMono: false },
    ]);

    const families = await scanInstalledMonospaceFonts([dir]);
    expect(families).toEqual(["Custom Grid", "JetBrains Mono", "SF Mono"]);

    const snapshot = buildInstalledFontsSnapshot(families, "'D2Coding', Menlo, monospace", true);
    expect(snapshot.activeFontFamily).toBe("D2Coding");
    expect(snapshot.fonts[0]).toEqual({ family: "D2Coding", isActive: true });
    expect(snapshot.fonts.map((f) => f.family)).toEqual([
      "D2Coding",
      "Custom Grid",
      "JetBrains Mono",
      "SF Mono",
    ]);
  });

  it("handles list-installed-fonts and set-editor-font through the extension protocol and bridge parsers", async () => {
    const listMsg = buildListInstalledFontsMessage("req-list-1");
    expect(parseThemeMessage(listMsg)).toEqual({
      type: "list-installed-fonts",
      requestId: "req-list-1",
    });

    const setMsg = buildSetEditorFontMessage("Hack", "req-set-1");
    expect(parseThemeMessage(setMsg)).toEqual({
      type: "set-editor-font",
      fontFamily: "Hack",
      requestId: "req-set-1",
    });

    const restoreMsg = buildSetEditorFontMessage("'JetBrains Mono', monospace", "req-set-2", {
      restoreRaw: true,
    });
    expect(parseThemeMessage(restoreMsg)).toEqual({
      type: "set-editor-font",
      fontFamily: "'JetBrains Mono', monospace",
      restoreRaw: true,
      requestId: "req-set-2",
    });

    const posted: unknown[] = [];
    const setEditorFont = vi.fn(async (family: string, opts?: { restoreRaw?: boolean }) => ({
      activeFontFamily: opts?.restoreRaw ? "JetBrains Mono" : family,
      rawFontFamily: opts?.restoreRaw ? family : `'${family}', monospace`,
      hasExplicitSetting: true,
    }));

    const handler = createWebviewMessageHandler({
      postToPanel: async (msg) => {
        posted.push(msg);
        return true;
      },
      applyLiveThemePayload: async () => {},
      applyThemePayloadByMode: async () => {},
      revertTheme: async () => {},
      postCurrentThemeSnapshot: async () => {},
      postInstalledThemes: async () => {},
      postInstalledThemeSnapshot: async () => {},
      postInstalledFonts: async (requestId) => {
        posted.push({
          type: "installed-fonts",
          ok: true,
          fonts: [{ family: "JetBrains Mono", isActive: true }, { family: "Hack" }],
          activeFontFamily: "JetBrains Mono",
          rawFontFamily: "'JetBrains Mono', monospace",
          hasExplicitSetting: true,
          ...(requestId ? { requestId } : {}),
        });
      },
      setEditorFont,
      studioDraftStorage: {
        read: async () => ({ ok: true, draft: null }),
        save: async () => ({ ok: true, savedAt: 1, revision: 1 }),
        clear: async () => ({ ok: true, savedAt: 1, revision: 1 }),
        readPending: async () => null,
        writePending: async () => {},
        clearPending: async () => {},
      },
      hasAppliedState: () => false,
      copyText: async () => {},
      flushPendingApplyRecipe: async () => {},
    });

    await handler.handleMessage(listMsg);
    const parsedList = parseInstalledFontsMessage(posted[0]);
    expect(parsedList).toEqual({
      type: "installed-fonts",
      ok: true,
      fonts: [{ family: "JetBrains Mono", isActive: true }, { family: "Hack" }],
      activeFontFamily: "JetBrains Mono",
      rawFontFamily: "'JetBrains Mono', monospace",
      hasExplicitSetting: true,
      requestId: "req-list-1",
    });

    await handler.handleMessage(setMsg);
    expect(setEditorFont).toHaveBeenCalledWith("Hack", { restoreRaw: false });
    const parsedSetResult = parseBridgeResultMessage(posted[1]);
    expect(parsedSetResult).toEqual({
      type: "set-editor-font-result",
      requestId: "req-set-1",
      ok: true,
      error: undefined,
      activeFontFamily: "Hack",
      rawFontFamily: "'Hack', monospace",
      hasExplicitSetting: true,
    });
  });

  it("forwards host-authoritative canRestoreOriginal and workspace overrides, staying compatible with older hosts", async () => {
    const posted: unknown[] = [];
    const handler = createWebviewMessageHandler({
      postToPanel: async (msg) => {
        posted.push(msg);
        return true;
      },
      applyLiveThemePayload: async () => {},
      applyThemePayloadByMode: async () => {},
      revertTheme: async () => {},
      postCurrentThemeSnapshot: async () => {},
      postInstalledThemes: async () => {},
      postInstalledThemeSnapshot: async () => {},
      setEditorFont: async () => ({
        activeFontFamily: "Menlo",
        rawFontFamily: "'Menlo', 'SF Mono', 'Monaco', 'Consolas', monospace",
        hasExplicitSetting: true,
        hasWorkspaceOverride: false,
        canRestoreOriginal: true,
      }),
      studioDraftStorage: {
        read: async () => ({ ok: true, draft: null }),
        save: async () => ({ ok: true, savedAt: 1, revision: 1 }),
        clear: async () => ({ ok: true, savedAt: 1, revision: 1 }),
        readPending: async () => null,
        writePending: async () => {},
        clearPending: async () => {},
      },
      hasAppliedState: () => false,
      copyText: async () => {},
      flushPendingApplyRecipe: async () => {},
    });

    await handler.handleMessage(buildSetEditorFontMessage("Menlo", "req-menlo"));
    expect(parseBridgeResultMessage(posted[0])).toMatchObject({
      type: "set-editor-font-result",
      ok: true,
      activeFontFamily: "Menlo",
      hasWorkspaceOverride: false,
      canRestoreOriginal: true,
    });

    expect(
      parseInstalledFontsMessage({
        type: "installed-fonts",
        ok: true,
        fonts: [],
        activeFontFamily: "Menlo",
        rawFontFamily: "",
        hasExplicitSetting: true,
        hasWorkspaceOverride: true,
        canRestoreOriginal: true,
      }),
    ).toMatchObject({ hasWorkspaceOverride: true, canRestoreOriginal: true });

    const legacy = parseInstalledFontsMessage({
      type: "installed-fonts",
      ok: true,
      fonts: [],
      activeFontFamily: "Menlo",
      rawFontFamily: "",
      hasExplicitSetting: false,
    });
    expect(legacy).not.toHaveProperty("canRestoreOriginal");
    expect(legacy).not.toHaveProperty("hasWorkspaceOverride");
  });
});
