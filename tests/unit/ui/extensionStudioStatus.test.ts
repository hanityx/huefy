import { describe, expect, it } from "vitest";
import { translateExtensionStudio } from "../../../src/extension/extensionStudioCopy";
import { presentExtensionStudioStatus } from "../../../src/extension/extensionStudioStatus";
import { translate } from "../../../src/shared/model/i18n";
import { createStudioDraftStore } from "../../../src/extension/drafts/studioDraftStore";
import type {
  HostRevertedMessage,
  StudioDraftPayload,
  StudioDraftStateMessage,
} from "../../../src/shared/infra/vscodeBridge";
import { cloneTheme, defaultTheme } from "../../../src/shared/model/models";

type StatusInput = Parameters<typeof presentExtensionStudioStatus>[0];

const present = (
  draft: Partial<StatusInput["draft"]> = {},
  host: Partial<StatusInput["host"]> = {},
  contents: Partial<Pick<StatusInput, "changedCount" | "hasVariants" | "hasSessionEdits">> = {},
) =>
  presentExtensionStudioStatus(
    {
      draft: {
        status: "restoring",
        hydrated: false,
        cachedInWebview: false,
        failedAction: null,
        canRetry: false,
        lastError: null,
        ...draft,
      },
      host: {
        status: "idle",
        lastError: null,
        pendingKind: null,
        liveEnabled: false,
        lastAppliedAt: null,
        hasHostAppliedState: false,
        ...host,
      },
      changedCount: 0,
      hasVariants: false,
      ...contents,
    },
    (key, params) => translateExtensionStudio("en", key, params),
  );

describe("Extension Studio status presentation", () => {
  it("distinguishes local cache, empty restore, variants, saving and disk acknowledgement", () => {
    expect(present().draft.text).toBe("checking VS Code…");
    expect(present({ cachedInWebview: true }, {}, { changedCount: 1 }).draft.text).toBe(
      "local copy · checking…",
    );
    expect(present({ status: "idle", hydrated: true }).draft.text).toBe("no saved draft");
    expect(present({ status: "idle", hydrated: true }, {}, { hasVariants: true }).draft.text).toBe(
      "not saved to VS Code",
    );
    expect(present({ status: "saving", hydrated: true }, {}, { changedCount: 2 }).draft.text).toBe(
      "saving...",
    );
    expect(present({ status: "saved", hydrated: true }, {}, { changedCount: 2 }).draft.text).toBe(
      "2 edits · saved",
    );
    expect(present({ status: "saved", hydrated: true }, {}, { changedCount: 1 }).draft.text).toBe(
      "1 edit · saved",
    );
    expect(present({ status: "saved", hydrated: true }).draft.text).toBe("saved");
  });

  it("uses singular grammar for single edit and single role fix in EN and PT-BR", () => {
    const presentIn = (locale: "en" | "pt-BR", changedCount: number) =>
      presentExtensionStudioStatus(
        {
          draft: {
            status: "saved",
            hydrated: true,
            cachedInWebview: false,
            failedAction: null,
            canRetry: false,
            lastError: null,
          },
          host: {
            status: "idle",
            lastError: null,
            pendingKind: null,
            liveEnabled: false,
            lastAppliedAt: null,
            hasHostAppliedState: false,
          },
          changedCount,
          hasVariants: false,
        },
        (key, params) => translateExtensionStudio(locale, key, params),
      ).draft.text;

    expect(presentIn("en", 1)).toBe("1 edit · saved");
    expect(presentIn("en", 2)).toBe("2 edits · saved");
    expect(presentIn("pt-BR", 1)).toBe("1 edição · salvo");
    expect(presentIn("pt-BR", 2)).toBe("2 edições · salvo");
    expect(translate("en", "studio.toolsFixRole", { count: 1 })).toBe("Fix 1 role");
    expect(translate("pt-BR", "studio.toolsFixRole", { count: 1 })).toBe("Corrigir 1 função");
    expect(translate("en", "composer.fromBaseEditedOne", { name: "Nord", count: 1 })).toBe(
      "from Nord · 1 edit",
    );
    expect(translate("pt-BR", "composer.fromBaseEditedOne", { name: "Nord", count: 1 })).toBe(
      "de Nord · 1 edição",
    );
  });

  it("routes the banner to draft recovery before an independent Apply/Revert failure", () => {
    const failedHost = { status: "unknown" } as const;
    const restore = present(
      { status: "error", failedAction: "restore", canRetry: true },
      failedHost,
    );
    expect(restore.draft).toEqual({ text: "restore failed", danger: true });
    expect(restore.applied).toEqual({ text: "Unknown", danger: true });
    expect(restore.recovery).toEqual({
      message: "Couldn't restore the saved draft from VS Code.",
      action: "retryDraft",
    });
    const save = present({ status: "error", failedAction: "save", canRetry: true }, failedHost);
    expect(save.recovery).toEqual({
      message: "Draft not saved. Your edits are kept in this session.",
      action: "retryDraft",
    });
    const hostOnly = present({ status: "saved", hydrated: true }, failedHost);
    expect(hostOnly.draft).toEqual({ text: "saved", danger: false });
    expect(hostOnly.recovery).toEqual({
      message: "VS Code didn't respond. Draft kept · Live paused.",
      action: "retryHost",
    });
  });

  it("shows a host refusal verbatim without claiming timeout or a successful write", () => {
    const message =
      "Blocked by Workspace settings overriding workbench.colorCustomizations / editor.background.";
    const draft = { status: "saved", hydrated: true } as const;
    const blocked = present(draft, { status: "error", lastError: message });
    expect(blocked.recovery).toEqual({ message, action: "retryHost" });
    expect(blocked.applied).toEqual({ text: "Unapplied", danger: true });
    expect(blocked.live.summaryLabel).toBe("Off");
    expect(present(draft, { status: "unchanged" }).applied).toEqual({
      text: "No changes",
      danger: false,
    });
  });

  it("dismisses a non-retryable capacity message rather than firing a host action", () => {
    const capacity = present(
      { status: "error", lastError: "Variant limit reached" },
      { status: "error" },
    );
    expect(capacity.draft.text).toBe("Variant limit reached");
    expect(capacity.recovery).toEqual({
      message: "Variant limit reached",
      action: "dismissDraftError",
    });
  });

  it("keeps pending actions, Live and acknowledgement formatting independent from draft IO", () => {
    const slowDraft = { status: "saving", hydrated: true } as const;
    expect(
      present(slowDraft, { status: "pending", pendingKind: "apply", liveEnabled: true }),
    ).toMatchObject({
      busy: true,
      applyLabel: "Applying...",
      revertLabel: "Revert",
      draft: { text: "saving...", danger: false },
      live: { summaryLabel: "On", actionLabel: "Live" },
    });
    expect(present(slowDraft, { status: "pending", pendingKind: "revert" })).toMatchObject({
      busy: true,
      applyLabel: "Apply",
      revertLabel: "Reverting...",
      live: { summaryLabel: "Off" },
    });
    expect(
      present(slowDraft, {
        status: "pending",
        pendingKind: "live",
        liveEnabled: true,
        hasHostAppliedState: true,
        lastAppliedAt: new Date(2026, 11, 14, 9, 7).getTime(),
      }),
    ).toMatchObject({
      busy: false,
      applyLabel: "Apply",
      revertLabel: "Revert",
      applied: { text: "09:07", danger: false },
      live: { summaryLabel: "On", actionLabel: "Live" },
    });
    const ack = present(
      { status: "error", failedAction: "save" },
      {
        status: "applied",
        lastAppliedAt: new Date(2026, 11, 14, 9, 7).getTime(),
      },
    );
    expect(ack.applied).toEqual({ text: "09:07", danger: false });
    expect(ack.recovery?.action).toBe("retryDraft");
  });

  it("shows Checking before hydration, Previous apply on restart with hasHostAppliedState, and Unapplied changes on session edits", () => {
    expect(present({ status: "restoring", hydrated: false }).applied).toEqual({
      text: "Checking…",
      danger: false,
    });
    expect(present({ status: "error", hydrated: false, failedAction: "restore" }).applied).toEqual({
      text: "Unknown",
      danger: false,
    });
    expect(
      present({ status: "idle", hydrated: true }, { hasHostAppliedState: false }).applied,
    ).toEqual({
      text: "Unapplied",
      danger: false,
    });

    // Full VS Code restart: host has applied-state.v1.json, no lastAppliedAt in this session.
    // Neither an unchanged draft nor an unapplied edited draft may claim "Applied" or "Unapplied".
    expect(
      present(
        { status: "saved", hydrated: true },
        { status: "idle", hasHostAppliedState: true, lastAppliedAt: null },
      ).applied,
    ).toEqual({ text: "Previous apply", danger: false });
    expect(
      present(
        { status: "saved", hydrated: true },
        { status: "unapplied", hasHostAppliedState: true, lastAppliedAt: null },
        { changedCount: 1, hasSessionEdits: false },
      ).applied,
    ).toEqual({ text: "Previous apply", danger: false });

    // Editing after Apply in this session (lastAppliedAt set) or after restore (hasSessionEdits: true) -> Unapplied changes.
    expect(
      present(
        { status: "saved", hydrated: true },
        {
          status: "unapplied",
          hasHostAppliedState: true,
          lastAppliedAt: new Date(2026, 11, 14, 9, 7).getTime(),
        },
      ).applied,
    ).toEqual({ text: "Unapplied changes", danger: false });
    expect(
      present(
        { status: "saved", hydrated: true },
        { status: "unapplied", hasHostAppliedState: true, lastAppliedAt: null },
        { changedCount: 1, hasSessionEdits: true },
      ).applied,
    ).toEqual({ text: "Unapplied changes", danger: false });
  });

  it("full VS Code restart shows Previous apply for both unchanged and unapplied edited drafts, transitions to Unapplied changes on edit, and clears to Unapplied on host-reverted or hasAppliedState: false", () => {
    const createRestartStore = () => {
      let onDraftState: ((msg: StudioDraftStateMessage) => void) | undefined;
      let onHostReverted: ((msg: HostRevertedMessage) => void) | undefined;
      const postedRestores: string[] = [];

      const store = createStudioDraftStore({
        now: () => 1_700_000_000_000,
        transport: {
          isAvailable: () => true,
          readCachedDraft: () => undefined,
          writeCachedDraft: () => true,
          requestStudioDraft: (requestId) => {
            postedRestores.push(requestId);
            return true;
          },
          saveStudioDraft: () => true,
          clearStudioDraft: () => true,
          postApplyFineTune: () => true,
          postRevertTheme: () => true,
          postClearLiveApplyQueue: () => true,
          requestCurrentThemeSnapshot: () => true,
          listInstalledThemes: () => true,
          loadInstalledTheme: () => true,
          subscribeResults: () => () => {},
          subscribeDraftState: (cb) => {
            onDraftState = cb;
            return () => {};
          },
          subscribeSnapshot: () => () => {},
          subscribeInstalledThemes: () => () => {},
          subscribeHostReverted: (cb) => {
            onHostReverted = cb;
            return () => {};
          },
        },
      });

      const getAppliedBadge = (locale: "en" | "ko" | "ja" | "zh-CN" | "es" | "pt-BR" = "en") => {
        const s = store.getState();
        return presentExtensionStudioStatus(
          {
            draft: s.draftPersistence,
            host: s.hostApply,
            changedCount: s.editing.changedRoles.length,
            hasVariants: s.savedVariants.length > 0,
            hasSessionEdits: s.editGeneration > 0,
          },
          (key, params) => translateExtensionStudio(locale, key, params),
        ).applied;
      };

      return {
        store,
        getAppliedBadge,
        getRestoreId: () => postedRestores[0],
        emitDraftState: (msg: StudioDraftStateMessage) => onDraftState?.(msg),
        emitHostReverted: (msg: HostRevertedMessage) => onHostReverted?.(msg),
      };
    };

    // Case 1: Restart with an unapplied edited draft (#121418 -> #552299) + prior apply record.
    const editedRestart = createRestartStore();
    editedRestart.store.start();
    expect(editedRestart.getAppliedBadge("en")).toEqual({ text: "Checking…", danger: false });
    expect(editedRestart.getAppliedBadge("ko")).toEqual({ text: "확인 중…", danger: false });

    const sourceTheme = cloneTheme(defaultTheme);
    const editedTheme = cloneTheme(defaultTheme);
    editedTheme.ui.background = "#552299";
    const editedDraft: StudioDraftPayload = {
      version: 1,
      sourceTheme,
      editingTheme: editedTheme,
      updatedAt: 1_699_999_999_000,
      revision: 3,
    };

    editedRestart.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: editedDraft,
      hasAppliedState: true,
      requestId: editedRestart.getRestoreId(),
    });

    expect(editedRestart.store.getState().hostApply.hasHostAppliedState).toBe(true);
    expect(editedRestart.store.getState().hostApply.lastAppliedAt).toBeNull();
    expect(editedRestart.store.getState().hostApply.status).toBe("unapplied");
    expect(editedRestart.getAppliedBadge("en")).toEqual({ text: "Previous apply", danger: false });
    expect(editedRestart.getAppliedBadge("ko")).toEqual({ text: "이전 적용", danger: false });
    expect(editedRestart.getAppliedBadge("ja")).toEqual({ text: "前回の適用", danger: false });
    expect(editedRestart.getAppliedBadge("zh-CN")).toEqual({ text: "上次应用", danger: false });
    expect(editedRestart.getAppliedBadge("es")).toEqual({
      text: "Aplicación previa",
      danger: false,
    });
    expect(editedRestart.getAppliedBadge("pt-BR")).toEqual({
      text: "Aplicação anterior",
      danger: false,
    });

    // Editing after restart while Live is Off transitions to Unapplied changes (not Unapplied).
    editedRestart.store.setUiColor("foreground", "#d8dee9");
    expect(editedRestart.store.getState().hostApply.hasHostAppliedState).toBe(true);
    expect(editedRestart.store.getState().hostApply.status).toBe("unapplied");
    expect(editedRestart.getAppliedBadge("en")).toEqual({
      text: "Unapplied changes",
      danger: false,
    });
    expect(editedRestart.getAppliedBadge("ko")).toEqual({ text: "미적용 변경", danger: false });

    // Host-initiated revert clears hasHostAppliedState and displays Unapplied.
    editedRestart.emitHostReverted({
      type: "host-reverted",
      reverted: true,
      revertedAt: 1_700_000_005_000,
    });
    expect(editedRestart.store.getState().hostApply.hasHostAppliedState).toBe(false);
    expect(editedRestart.getAppliedBadge("en")).toEqual({ text: "Unapplied", danger: false });
    expect(editedRestart.getAppliedBadge("ko")).toEqual({ text: "미적용", danger: false });
    editedRestart.store.dispose();

    // Case 2: Restart with an unchanged draft (and draft: null) + hasAppliedState: true, then hasAppliedState: false sync.
    const unchangedRestart = createRestartStore();
    unchangedRestart.store.start();
    const unchangedDraft: StudioDraftPayload = {
      version: 1,
      sourceTheme: cloneTheme(defaultTheme),
      editingTheme: cloneTheme(defaultTheme),
      updatedAt: 1_699_999_998_000,
      revision: 2,
    };
    unchangedRestart.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: unchangedDraft,
      hasAppliedState: true,
      requestId: unchangedRestart.getRestoreId(),
    });
    expect(unchangedRestart.store.getState().hostApply.hasHostAppliedState).toBe(true);
    expect(unchangedRestart.store.getState().hostApply.lastAppliedAt).toBeNull();
    expect(unchangedRestart.store.getState().hostApply.status).toBe("idle");
    expect(unchangedRestart.getAppliedBadge("en")).toEqual({
      text: "Previous apply",
      danger: false,
    });

    unchangedRestart.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      hasAppliedState: false,
    });
    expect(unchangedRestart.store.getState().hostApply.hasHostAppliedState).toBe(false);
    expect(unchangedRestart.getAppliedBadge("en")).toEqual({ text: "Unapplied", danger: false });
    unchangedRestart.store.dispose();
  });
});
