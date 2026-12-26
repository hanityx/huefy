import { describe, expect, it, vi } from "vitest";
import { createStudioDraftJournal } from "@/extension/drafts/studioDraftJournal";
import { lockedRolesOf, withLockedRoles, type ThemeRole } from "@/shared/model/models";
import type { ResolveDraftConflict } from "../../../extensions/vscode/src/host/studioDraftRecovery";
import { createStudioDraftStorage } from "../../../extensions/vscode/src/host/studioDraftStorage";
import { gate, panel, profile } from "./draftRecoveryHarness";

const locksOf = (p: ReturnType<typeof panel>) => lockedRolesOf(p.state().editing.theme);

// A window whose host save fails leaves only its pending recovery file behind.
async function interrupted(saved: readonly ThemeRole[] = []) {
  const f = profile();
  const seed = { ...f.seed, editingTheme: withLockedRoles(f.seed.editingTheme, saved) };
  await f.makeStorage().saveDraft(seed);
  let failing = false;
  const window = panel(
    f.makeStorage(async () => {
      if (failing) throw new Error("disk unavailable before commit");
    }),
  );
  await window.flush();
  failing = true;
  return { f, seed, window };
}

describe("color locks in pending draft recovery", () => {
  it("recovers an edit that only locked a color", async () => {
    const { f, window } = await interrupted();
    window.store.setLockedRoles(["keyword"]);
    await window.close();
    const reopened = panel(f.makeStorage());
    await reopened.flush();
    expect(locksOf(reopened)).toEqual(["keyword"]);
    expect(f.pending()).toHaveLength(0);
    await reopened.close();
  });

  it("recovers a color edit together with its lock", async () => {
    const { f, window } = await interrupted();
    window.store.setTokenColor("keyword", "#112233");
    window.store.setLockedRoles(["keyword"]);
    await window.close();
    const reopened = panel(f.makeStorage());
    await reopened.flush();
    expect(reopened.state().editing.theme.tokens.keyword.color).toBe("#112233");
    expect(locksOf(reopened)).toEqual(["keyword"]);
    await reopened.close();
  });

  it("merges locks and unlocks from two windows without asking", async () => {
    const { f, seed, window } = await interrupted(["comment", "type"]);
    window.store.setLockedRoles(["type", "keyword"]);
    await window.close();
    await f.makeStorage().saveDraft({
      ...seed,
      editingTheme: withLockedRoles(seed.editingTheme, ["comment", "type", "string"]),
      baseRevision: 1,
    });
    const resolve = vi.fn<ResolveDraftConflict>();
    const reopened = panel(f.makeStorage(), resolve);
    await reopened.flush();
    expect(locksOf(reopened)).toEqual(["keyword", "string", "type"]);
    expect(resolve).not.toHaveBeenCalled();
    await reopened.close();
  });

  it("keeps both locks when two open windows lock different colors", async () => {
    const f = profile();
    await f.makeStorage().saveDraft(f.seed);
    const a = panel(f.makeStorage());
    const b = panel(f.makeStorage());
    await a.flush();
    await b.flush();
    a.store.setLockedRoles(["keyword"]);
    await a.flush();
    b.store.setLockedRoles(["string"]);
    await b.flush();
    expect(locksOf(b)).toEqual(["keyword", "string"]);
    const saved = await f.makeStorage().readDraft();
    expect(saved).toMatchObject({
      draft: { editingTheme: { meta: { lockedRoles: ["keyword", "string"] } } },
    });
    await a.close();
    await b.close();
  });

  it("asks instead of dropping a lock when another window replaced the theme", async () => {
    const { f, seed, window } = await interrupted();
    window.store.setLockedRoles(["keyword"]);
    await window.close();
    const other = { ...seed.editingTheme, name: "Another theme" };
    await f.makeStorage().saveDraft({
      ...seed,
      sourceTheme: other,
      editingTheme: other,
      baseRevision: 1,
    });
    const resolve = vi.fn<ResolveDraftConflict>(async () => undefined);
    const reopened = panel(f.makeStorage(), resolve);
    await reopened.flush();
    expect(resolve).toHaveBeenCalledWith(
      expect.objectContaining({ conflicts: ["source theme"], overflow: false }),
    );
    expect(f.pending().length).toBeGreaterThan(0);
    await reopened.close();
  });

  it.each([
    { kind: "lock", roles: ["string", "number"], expected: ["keyword", "string", "number"] },
    { kind: "unlock", roles: [], expected: ["keyword"] },
  ] as const)("keeps the $kind made while a conflict reload is running", async (c) => {
    const f = profile();
    await f.makeStorage().saveDraft(f.seed);
    const a = panel(f.makeStorage());
    const b = panel(f.makeStorage());
    await a.flush();
    await b.flush();
    a.store.setLockedRoles(["keyword"]);
    await a.flush();
    let toggled = false;
    b.store.subscribe(() => {
      if (toggled || b.state().draftPersistence.status !== "restoring") return;
      toggled = true;
      b.store.setLockedRoles(c.roles);
    });
    b.store.setLockedRoles(["string"]);
    await b.flush();
    expect(toggled).toBe(true);
    expect(locksOf(b)).toEqual(c.expected);
    const saved = await f.makeStorage().readDraft();
    expect(saved.ok && saved.draft?.editingTheme.meta.lockedRoles).toEqual(c.expected);
    await a.close();
    await b.close();
  });

  it("recovers a second lock made while the first one was still being saved", async () => {
    const f = profile();
    await f.makeStorage().saveDraft(f.seed);
    const resume = gate();
    let blocked = false;
    const window = panel(
      f.makeStorage(async () => {
        if (!blocked) return;
        await resume.entered;
        throw new Error("disk unavailable before commit");
      }),
    );
    await window.flush();
    blocked = true;
    window.store.setLockedRoles(["keyword"]);
    window.store.setLockedRoles(["keyword", "string"]);
    const closed = window.close();
    resume.release();
    await closed;
    const reopened = panel(f.makeStorage());
    await reopened.flush();
    expect(locksOf(reopened)).toEqual(["keyword", "string"]);
    await reopened.close();
  });

  it("restores a cached lock and unlock, and ignores values it does not know", () => {
    const { seed } = profile();
    const before = withLockedRoles(seed.editingTheme, ["comment"]);
    const journal = createStudioDraftJournal();
    journal.recordRoleEdits(before, withLockedRoles(before, ["keyword"]), [], 1);
    const restored = createStudioDraftJournal();
    expect(restored.restoreCachedDelta({ ...journal.serialize() }, 1)).toBe(true);
    expect(lockedRolesOf(restored.replayRoles(before))).toEqual(["keyword"]);
    const unknown = { roles: { "lock.comment": "maybe", "lock.nothing": "true" } };
    expect(createStudioDraftJournal().restoreCachedDelta(unknown, 1)).toBe(false);
  });

  it("replays a lock, an unlock and a later color over a host that cannot merge", async () => {
    // Without a recovery folder the host only reports the conflict and its own draft.
    let saved: unknown;
    const host = () =>
      createStudioDraftStorage({
        getMirrorDir: () => undefined,
        getStore: () => ({
          get: <T>() => saved as T,
          update: async (_key: string, value: unknown) => {
            saved = value;
          },
        }),
      });
    const { seed } = profile();
    await host().saveDraft({
      ...seed,
      editingTheme: withLockedRoles(seed.editingTheme, ["comment"]),
    });
    const a = panel(host());
    const b = panel(host());
    await a.flush();
    await b.flush();
    b.store.setTokenColor("string", "#00ff00");
    await b.flush();
    a.store.setLockedRoles(["comment", "keyword"]);
    await a.flush();
    expect(locksOf(a)).toEqual(["keyword", "comment"]);

    // A color edit alone must not bring back the locks this window started with.
    b.store.setTokenColor("string", "#00ee00");
    await b.flush();
    expect(locksOf(b)).toEqual(["keyword", "comment"]);
    b.store.setTokenColor("string", "#00dd00");
    await b.flush();
    a.store.setLockedRoles(["keyword"]);
    await a.flush();
    expect(locksOf(a)).toEqual(["keyword"]);

    a.store.setTokenColor("number", "#123456");
    await a.flush();
    expect(locksOf(a)).toEqual(["keyword"]);
    expect(a.state().draftPersistence.status).toBe("saved");
    expect(saved).toMatchObject({
      editingTheme: {
        meta: { lockedRoles: ["keyword"] },
        tokens: { string: { color: "#00dd00" }, number: { color: "#123456" } },
      },
    });
    await a.close();
    await b.close();
  });
});
