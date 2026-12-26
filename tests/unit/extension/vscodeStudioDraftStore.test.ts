import { describe, expect, it } from "vitest";
import { parseStudioDraftStateMessage } from "../../../src/shared/infra/vscodeBridgeMessages";
import { validateStudioDraftPayload } from "../../../src/extension/drafts/studioDraftPayload";
import {
  MAX_STUDIO_DRAFT_BYTES,
  MAX_STUDIO_SAVED_VARIANTS,
  STUDIO_DRAFT_STATE_KEY,
  createStudioDraftStorage,
  validateStudioDraft,
  type StoredStudioDraftPayload,
  type StoredTheme,
  type StudioDraftBackingStore,
} from "../../../extensions/vscode/src/host/studioDraftStorage";

const makeTheme = (name: string, bg = "#0b1221"): StoredTheme => ({
  name,
  ui: {
    background: bg,
    foreground: "#dfe8f5",
    selection: "#264f78",
    activeLine: "#1f2a3d",
  },
  typography: {
    editorFontFamily: "JetBrains Mono",
    editorFontSize: 15,
    editorLineHeight: 1.6,
    editorLigatures: true,
    terminalFontFamily: "JetBrains Mono",
    terminalFontSize: 14,
    terminalLineHeight: 1.2,
  },
  tokens: {
    keyword: { color: "#7cd4c6" },
    string: { color: "#a8dadc" },
    number: { color: "#f1faee" },
    comment: { color: "#6c757d" },
    type: { color: "#ee5a6f" },
    function: { color: "#f7b731" },
    variable: { color: "#dfe8f5" },
    operator: { color: "#dfe8f5" },
    property: { color: "#9cdcfe" },
    error: { color: "#ff6b6b" },
  },
  meta: {
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  },
});

const makeDraft = (bg = "#101420", updatedAt = 1700000001000): StoredStudioDraftPayload => ({
  version: 1,
  sourceTheme: makeTheme("Base"),
  editingTheme: makeTheme("Edited", bg),
  sourceLabel: "Default Dark Modern",
  updatedAt,
});

describe("host studioDraftStorage (serial cross-panel globalState)", () => {
  it("distinguishes an absent draft from a corrupt one before the restore listener runs", () => {
    const message = { type: "studio-draft-state", ok: true };
    expect(parseStudioDraftStateMessage({ ...message, draft: null })?.ok).toBe(true);
    expect(parseStudioDraftStateMessage({ ...message, draft: [] })?.ok).toBe(false);
  });

  it.each([
    { sourceLabel: "s".repeat(201) },
    { sourceId: "s".repeat(241) },
    { baseRevision: -1 },
    { updatedAt: null },
    { version: 2 },
  ])("does not silently turn an invalid draft into a different valid edit: %j", (override) => {
    const raw = { ...makeDraft(), ...override };
    expect(validateStudioDraft(raw).ok).toBe(false);
    expect(validateStudioDraftPayload(raw)).toBeNull();
  });

  it("round-trips a v1 draft without leaking webview state into storage", () => {
    const raw = {
      ...makeDraft("#F0A"),
      sourceLabel: "s".repeat(200),
      baseRevision: 0,
      editId: "v:1",
    };
    const decoded = validateStudioDraftPayload(raw);
    expect(decoded).not.toHaveProperty("editId");
    expect(decoded?.editingTheme.ui.background).toBe("#ff00aa");
    expect(validateStudioDraft(decoded)).toEqual({ ok: true, draft: decoded });
  });

  it("preserves meta.lockedRoles, rejects invalid lockedRoles, and migrates legacy token.locked on host draft validation", () => {
    const lockedDraft = makeDraft();
    lockedDraft.editingTheme.meta = {
      ...lockedDraft.editingTheme.meta,
      lockedRoles: ["keyword", "background", "keyword"],
    };
    const valid = validateStudioDraft(lockedDraft);
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.draft.editingTheme.meta.lockedRoles).toEqual(["background", "keyword"]);
    }

    const badRoleDraft = {
      ...makeDraft(),
      editingTheme: {
        ...makeTheme("Bad lock"),
        meta: { createdAt: 1, updatedAt: 2, lockedRoles: ["not-a-role"] },
      },
    };
    expect(validateStudioDraft(badRoleDraft).ok).toBe(false);

    const legacyDraft = {
      ...makeDraft(),
      editingTheme: {
        ...makeTheme("Legacy lock"),
        tokens: {
          ...makeTheme("Legacy lock").tokens,
          keyword: { color: "#7cd4c6", locked: true },
          string: { color: "#a8dadc", locked: false },
        },
      },
    };
    const migrated = validateStudioDraft(legacyDraft);
    expect(migrated.ok).toBe(true);
    if (migrated.ok) {
      expect(migrated.draft.editingTheme.meta.lockedRoles).toEqual(["keyword"]);
      expect("locked" in migrated.draft.editingTheme.tokens.keyword).toBe(false);
    }
  });

  it("serializes cross-panel writes so an older slow save never overwrites a newer save", async () => {
    const backing = new Map<string, unknown>();
    const writeOrder: string[] = [];

    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const store: StudioDraftBackingStore = {
      get: (key) => backing.get(key),
      update: async (key, value) => {
        const draft = value as StoredStudioDraftPayload | undefined;
        const bg = draft?.editingTheme.ui.background ?? "cleared";
        writeOrder.push(`start:${bg}`);
        if (bg === "#111111") {
          await firstGate;
        }
        backing.set(key, value);
        writeOrder.push(`end:${bg}`);
      },
    };

    const storage = createStudioDraftStorage({ getStore: () => store });

    // Panel 1 starts slow write, Panel 2 immediately queues newer write, Panel 2 reads.
    const save1 = storage.saveDraft(makeDraft("#111111", 100));
    const save2 = storage.saveDraft(makeDraft("#222222", 200));
    const readAfter = storage.readDraft();

    releaseFirst();

    const [res1, res2, readRes] = await Promise.all([save1, save2, readAfter]);
    expect(res1.ok).toBe(true);
    expect(res2.ok).toBe(true);
    expect(writeOrder).toEqual(["start:#111111", "end:#111111", "start:#222222", "end:#222222"]);
    expect(readRes.ok).toBe(true);
    if (readRes.ok) {
      expect(readRes.draft?.editingTheme.ui.background).toBe("#222222");
    }
  });

  it("recovers cleanly after a backing store failure and preserves previous valid state", async () => {
    const backing = new Map<string, unknown>();
    let shouldFail = false;

    const store: StudioDraftBackingStore = {
      get: (key) => backing.get(key),
      update: async (key, value) => {
        if (shouldFail) throw new Error("globalState write failed");
        backing.set(key, value);
      },
    };

    const storage = createStudioDraftStorage({ getStore: () => store });

    const first = await storage.saveDraft(makeDraft("#112233", 100));
    expect(first.ok).toBe(true);

    shouldFail = true;
    const failed = await storage.saveDraft(makeDraft("#445566", 200));
    expect(failed.ok).toBe(false);

    // Previous valid draft remains untouched in backing store.
    const afterFailure = await storage.readDraft();
    expect(afterFailure.ok).toBe(true);
    if (afterFailure.ok) {
      expect(afterFailure.draft?.editingTheme.ui.background).toBe("#112233");
    }

    // Subsequent retry succeeds without wedging the serial chain.
    shouldFail = false;
    const retry = await storage.saveDraft(makeDraft("#445566", 200));
    expect(retry.ok).toBe(true);
    const afterRetry = await storage.readDraft();
    expect(afterRetry.ok).toBe(true);
    if (afterRetry.ok) {
      expect(afterRetry.draft?.editingTheme.ui.background).toBe("#445566");
    }
  });

  it("rejects invalid schemas, >10 savedVariants, corrupt stored data, and oversized drafts", async () => {
    const backing = new Map<string, unknown>();
    const store: StudioDraftBackingStore = {
      get: (key) => backing.get(key),
      update: async (key, value) => {
        backing.set(key, value);
      },
    };
    const storage = createStudioDraftStorage({ getStore: () => store });

    // Wrong version
    const wrongVersion = await storage.saveDraft({ ...makeDraft(), version: 2 });
    expect(wrongVersion.ok).toBe(false);

    // Invalid hex color
    const badHexDraft = makeDraft();
    badHexDraft.editingTheme.ui.background = "not-a-hex";
    expect((await storage.saveDraft(badHexDraft)).ok).toBe(false);

    // More than 10 saved variants
    const tooManyVariants: StoredStudioDraftPayload = {
      ...makeDraft(),
      savedVariants: Array.from({ length: MAX_STUDIO_SAVED_VARIANTS + 1 }, (_, i) => ({
        id: `v-${i}`,
        name: `Variant ${i}`,
        theme: makeTheme(`Variant ${i}`),
        updatedAt: 1700000000000 + i,
      })),
    };
    const tooManyRes = await storage.saveDraft(tooManyVariants);
    expect(tooManyRes.ok).toBe(false);

    // Oversized payload rejected before touching backing store
    const tinyLimitValidation = validateStudioDraft(makeDraft(), 64);
    expect(tinyLimitValidation.ok).toBe(false);
    expect(MAX_STUDIO_DRAFT_BYTES).toBe(128 * 1024);

    // Corrupt data already in globalState returns structured error without throwing
    backing.set(STUDIO_DRAFT_STATE_KEY, { version: 1, sourceTheme: "corrupt" });
    const corruptRead = await storage.readDraft();
    expect(corruptRead.ok).toBe(false);
  });
});
