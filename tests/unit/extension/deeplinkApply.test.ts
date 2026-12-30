import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyEncodedRecipeToVsCodeHost,
  themeFromEncodedRecipe,
} from "../../../src/shared/infra/vscodeLiveApplyHost";
import {
  DEFAULT_RECIPE,
  encodeRecipeParam,
  serializeRecipe,
} from "../../../src/shared/domain/themeRecipe";
import { createStudioDraftStore } from "../../../src/extension/drafts/studioDraftStore";
import { validateStudioDraftPayload } from "../../../src/extension/drafts/studioDraftPayload";
import { cloneTheme, defaultTheme } from "../../../src/shared/model/models";
import {
  postApplyThemeToVsCode,
  type StudioDraftPayload,
  type StudioDraftStateMessage,
} from "../../../src/shared/infra/vscodeBridge";

vi.mock("../../../src/shared/infra/vscodeBridge", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/shared/infra/vscodeBridge")>()),
  postApplyThemeToVsCode: vi.fn(),
}));

const encode = (recipe = DEFAULT_RECIPE) => btoa(serializeRecipe(recipe));

const createHydratedStore = () => {
  let draftStateListener: ((message: StudioDraftStateMessage) => void) | null = null;
  const postedSaves: StudioDraftPayload[] = [];
  let restoreId: string | undefined;

  const store = createStudioDraftStore({
    transport: {
      isAvailable: () => true,
      readCachedDraft: () => null,
      writeCachedDraft: () => true,
      postApplyFineTune: () => true,
      postRevertTheme: () => true,
      postClearLiveApplyQueue: () => true,
      requestStudioDraft: (requestId) => {
        restoreId = requestId;
        return true;
      },
      saveStudioDraft: (draft) => {
        postedSaves.push(draft);
        return true;
      },
      clearStudioDraft: () => true,
      requestCurrentThemeSnapshot: () => true,
      listInstalledThemes: () => true,
      loadInstalledTheme: () => true,
      subscribeResults: () => () => {},
      subscribeDraftState: (listener) => {
        draftStateListener = listener;
        return () => {
          draftStateListener = null;
        };
      },
      subscribeSnapshot: () => () => {},
      subscribeInstalledThemes: () => () => {},
    },
  });
  store.start();
  draftStateListener?.({
    type: "studio-draft-state",
    ok: true,
    draft: null,
    requestId: restoreId,
  });
  return { store, postedSaves };
};

describe("deeplink recipe apply", () => {
  afterEach(() => vi.clearAllMocks());

  it("derives a theme from a valid encoded recipe", () => {
    const theme = themeFromEncodedRecipe(encode());
    expect(theme).not.toBeNull();
    expect(theme?.ui.background).toMatch(/^#/);
    expect(theme?.tokens.keyword.color).toMatch(/^#/);
  });

  it("derives a theme from UTF-8 recipe names", () => {
    const theme = themeFromEncodedRecipe(
      encodeRecipeParam({
        ...DEFAULT_RECIPE,
        name: "서울 Syntax",
        hue: 244,
      }),
    );

    expect(theme).not.toBeNull();
    expect(theme?.ui.background).toMatch(/^#/);
  });

  it("returns null for malformed base64 or recipe", () => {
    expect(themeFromEncodedRecipe("@@@not-base64@@@")).toBeNull();
    expect(themeFromEncodedRecipe(btoa("not json"))).toBeNull();
  });

  it("posts an apply message for a valid recipe and reports success", () => {
    expect(applyEncodedRecipeToVsCodeHost(encode())).toBe(true);
    expect(postApplyThemeToVsCode).toHaveBeenCalledTimes(1);
  });

  it("does not post for an invalid recipe", () => {
    expect(applyEncodedRecipeToVsCodeHost("@@@")).toBe(false);
    expect(postApplyThemeToVsCode).not.toHaveBeenCalled();
  });
});

describe("deeplink store history and draft reset", () => {
  it("resets edits after a deeplink back to the deeplink colors and persists a valid host draft", () => {
    const { store, postedSaves } = createHydratedStore();
    const prior = cloneTheme(defaultTheme);
    prior.name = "Prior Theme";
    prior.ui.background = "#10141c";
    store.applyImportedSourceTheme(prior, {
      id: "ext.prior",
      label: "Prior Theme",
      kind: "installed",
    });

    const deeplink = cloneTheme(defaultTheme);
    deeplink.name = "Shared Ocean";
    deeplink.ui.background = "#0e1a24";
    deeplink.tokens.keyword.color = "#6ee7b7";

    expect(store.applyDeeplinkTheme(deeplink).sent).toBe(true);
    expect(store.getState()).toMatchObject({
      canUndo: true,
      source: {
        label: "Shared Ocean",
        kind: "sample",
        theme: { ui: { background: "#0e1a24" }, tokens: { keyword: { color: "#6ee7b7" } } },
      },
      editing: {
        theme: { ui: { background: "#0e1a24" }, tokens: { keyword: { color: "#6ee7b7" } } },
        changedRoles: [],
        hasChangesFromSource: false,
      },
    });
    expect(validateStudioDraftPayload(postedSaves.at(-1))).not.toBeNull();

    store.setUiColor("background", "#221133");
    store.setTokenColor("keyword", "#ff66aa");
    expect(store.getState().editing.hasChangesFromSource).toBe(true);

    expect(store.resetEditingToSource()).toEqual({ changed: true });
    expect(store.getState().editing.theme.ui.background).toBe("#0e1a24");
    expect(store.getState().editing.theme.tokens.keyword.color).toBe("#6ee7b7");
    expect(store.getState().editing.changedRoles).toEqual([]);
    expect(store.getState().editing.hasChangesFromSource).toBe(false);
    store.dispose();
  });

  it("restores the pre-deeplink draft and source when undoing immediately after opening a deeplink", () => {
    const { store } = createHydratedStore();
    const prior = cloneTheme(defaultTheme);
    prior.name = "Prior Theme";
    prior.ui.background = "#10141c";
    store.applyImportedSourceTheme(prior, {
      id: "ext.prior",
      label: "Prior Theme",
      kind: "installed",
    });
    store.setTokenColor("keyword", "#e05297");

    const deeplink = cloneTheme(defaultTheme);
    deeplink.name = "Shared Ocean";
    deeplink.ui.background = "#0e1a24";
    deeplink.tokens.keyword.color = "#6ee7b7";

    expect(store.applyDeeplinkTheme(deeplink).sent).toBe(true);
    expect(store.getState().canUndo).toBe(true);

    expect(store.undo()).toEqual({ changed: true });
    expect(store.getState()).toMatchObject({
      canRedo: true,
      source: {
        id: "ext.prior",
        label: "Prior Theme",
        kind: "installed",
        theme: { ui: { background: "#10141c" } },
      },
      editing: {
        theme: { ui: { background: "#10141c" }, tokens: { keyword: { color: "#e05297" } } },
        changedRoles: ["token.keyword"],
        hasChangesFromSource: true,
      },
    });

    expect(store.redo()).toEqual({ changed: true });
    expect(store.getState()).toMatchObject({
      source: {
        label: "Shared Ocean",
        kind: "sample",
        theme: { ui: { background: "#0e1a24" } },
      },
      editing: {
        theme: { ui: { background: "#0e1a24" }, tokens: { keyword: { color: "#6ee7b7" } } },
        changedRoles: [],
        hasChangesFromSource: false,
      },
    });
    store.dispose();
  });
});
