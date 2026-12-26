import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  canonicalizePortableJson,
  createBuilderThemeImportFlow,
} from "../../../src/features/builder/builderThemeImport";
import { buildPreservedVsCodeDocument } from "../../../src/shared/infra/portableVsCodeTheme";
import { defaultTheme } from "../../../src/shared/model/models";
import { serializeStudioDraftExport } from "../../../src/extension/drafts/studioDraftPayload";

type ImportTarget = Parameters<
  ReturnType<typeof createBuilderThemeImportFlow>["importThemeText"]
>[2];

const makeTarget = () => ({
  portableSource: {
    importOriginal: vi.fn<NonNullable<ImportTarget["portableSource"]>["importOriginal"]>(
      () => true,
    ),
  },
  onApplyPopularTheme: vi.fn<ImportTarget["onApplyPopularTheme"]>(),
  onLoadReferenceJson: vi.fn<NonNullable<ImportTarget["onLoadReferenceJson"]>>(),
  onResult: vi.fn<ImportTarget["onResult"]>(),
});

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const goodTheme = '{"colors":{"editor.background":"#223344"}}';
const fakeHash = new Uint8Array([0x12, 0x34]).buffer;

describe("Builder theme import flow", () => {
  it("uses the edited palette in a Studio backup without treating pins as VS Code fields", async () => {
    const target = makeTarget();
    const editingTheme = structuredClone(defaultTheme);
    editingTheme.name = "Edited";
    editingTheme.tokens.comment.color = "#aad4ef";
    const raw = serializeStudioDraftExport({
      version: 1,
      sourceTheme: defaultTheme,
      editingTheme,
      updatedAt: 10,
      savedVariants: [{ id: "mine", name: "Pin", updatedAt: 8, theme: defaultTheme }],
    });
    await createBuilderThemeImportFlow().importThemeText(raw, "Backup", target);
    expect(target.onResult).toHaveBeenCalledWith(null);
    const [original] = target.portableSource.importOriginal.mock.calls[0]!;
    expect(original).toMatchObject({
      name: "Edited",
      semanticTokenColors: { comment: { foreground: "#aad4ef" } },
    });
    expect(original).not.toHaveProperty("sourceTheme");
    expect(original).not.toHaveProperty("savedVariants");
  });

  it("hands off the exact JSONC source identity and leaves raw portable document fields intact", async () => {
    const flow = createBuilderThemeImportFlow();
    const target = makeTarget();
    const source = [
      "{",
      "  // The original file, not the rendered RGB projection",
      '  "name": "  Evening 글  ",',
      '  "colors": {"editor.background":"#223344","editor.selectionBackground":"#587bb640","terminal.selectionBackground":"#587bb640"},',
      '  "tokenColors": [{"scope":"keyword","settings":{"foreground":"#77aaff","fontStyle":"bold"}}],',
      '  "extra": {"retained": true},',
      "}",
    ].join("\n");
    const input = " \n" + source + "\n ";
    const file = { name: "File.JSONC", text: async () => input };

    await flow.importThemeFile(file, target);

    const [original] = target.portableSource.importOriginal.mock.calls[0]!;
    const id = createHash("sha256")
      .update(canonicalizePortableJson({ label: "Evening 글", document: original }), "utf8")
      .digest("hex");
    expect(target.portableSource.importOriginal).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ extra: { retained: true } }),
      "Evening 글",
      id,
    );
    const originalText = JSON.stringify(original);
    expect(buildPreservedVsCodeDocument(original, { selection: "#4477aa" })).toEqual({
      ...original,
      colors: { ...(original.colors as object), "editor.selectionBackground": "#4477aa40" },
    });
    expect(original).toMatchObject({
      colors: {
        "editor.selectionBackground": "#587bb640",
        "terminal.selectionBackground": "#587bb640",
      },
    });
    expect(JSON.stringify(original)).toBe(originalText);
    expect(target.onResult).toHaveBeenCalledExactlyOnceWith(null);
    expect(target.onApplyPopularTheme).not.toHaveBeenCalled();
    expect(target.onLoadReferenceJson).not.toHaveBeenCalled();

    // Formatting-only changes (comments, whitespace, newlines, key order) keep the same semantic id.
    await flow.importThemeText(input, "Paste label", target);
    expect(target.portableSource.importOriginal.mock.calls[1]?.[2]).toBe(id);
    const reformatted = [
      "{",
      '    "extra": { "retained": true },',
      '    "tokenColors": [ { "settings": { "fontStyle": "bold", "foreground": "#77aaff" }, "scope": "keyword" } ],',
      '    "colors": { "terminal.selectionBackground": "#587bb640", "editor.background": "#223344", "editor.selectionBackground": "#587bb640" },',
      '    "name": "  Evening 글  "',
      "}",
    ].join("\r\n");
    await flow.importThemeText(reformatted, "Paste label", target);
    expect(target.portableSource.importOriginal.mock.calls[2]?.[2]).toBe(id);

    // Changing a semantic value produces a different id.
    await flow.importThemeText(input.replace("#223344", "#223355"), "Paste label", target);
    expect(target.portableSource.importOriginal.mock.calls[3]?.[2]).not.toBe(id);
  });

  it.each([
    [" ", "studio.importEmptyError"],
    ['{"unexpected":', "studio.importJsonError"],
    ["[]", "studio.importJsonError"],
    [
      '{"include":" parent.json ","colors":{"editor.background":"#111111"}}',
      "studio.importCompanionError",
    ],
    ['{"tokenColors":"./tokens.json"}', "studio.importCompanionError"],
    ['{"colors":{"unrecognized.color":"#112233"}}', "studio.importJsonError"],
  ] as const)("rejects %j without dispatching an import: %s", async (source, expected) => {
    const digest = vi.fn(async () => fakeHash);
    const flow = createBuilderThemeImportFlow(() => ({ digest }));
    const target = makeTarget();

    await flow.importThemeText(source, "Fallback", target);

    expect(target.onResult).toHaveBeenCalledExactlyOnceWith(expected);
    expect(target.portableSource.importOriginal).not.toHaveBeenCalled();
    expect(target.onApplyPopularTheme).not.toHaveBeenCalled();
    expect(target.onLoadReferenceJson).not.toHaveBeenCalled();
    expect(digest).not.toHaveBeenCalled();
  });

  it.each(["no-digest", "no-portable-source"] as const)(
    "keeps fallback callback order and JSONC text (%s)",
    async (mode) => {
      const digest = vi.fn(async () => fakeHash);
      const flow = createBuilderThemeImportFlow(() =>
        mode === "no-digest" ? undefined : { digest },
      );
      const baseTarget = makeTarget();
      const target =
        mode === "no-portable-source" ? { ...baseTarget, portableSource: undefined } : baseTarget;
      // An empty document is intentionally allowed by the legacy fallback, not
      // by portable source import which requires a convertible palette.
      const raw = '{ // legacy fallback\n"name": "  ", }';
      await flow.importThemeFile(
        { name: "Preset.v2.JSONC", text: async () => " " + raw + " " },
        target,
      );
      expect(target.onApplyPopularTheme).toHaveBeenCalledExactlyOnceWith(raw, "Preset.v2");
      expect(target.onLoadReferenceJson).toHaveBeenCalledExactlyOnceWith(raw);
      expect(target.onApplyPopularTheme.mock.invocationCallOrder[0]).toBeLessThan(
        target.onLoadReferenceJson.mock.invocationCallOrder[0]!,
      );
      expect(target.onResult).toHaveBeenCalledExactlyOnceWith(null);
      expect(baseTarget.portableSource.importOriginal).not.toHaveBeenCalled();
      expect(digest).not.toHaveBeenCalled();
    },
  );

  it("reports unreadable files, failed digest, and failed original reattach instead of applying a generic theme", async () => {
    const rejectedDigest = vi.fn(async () => {
      throw new Error("digest unavailable");
    });
    const flow = createBuilderThemeImportFlow(() => ({ digest: rejectedDigest }));
    const target = makeTarget();

    await flow.importThemeFile(
      {
        name: "Unreadable.json",
        text: async () => {
          throw new Error("unreadable source");
        },
      },
      target,
    );
    expect(target.onResult).toHaveBeenCalledExactlyOnceWith("studio.importJsonError");
    expect(rejectedDigest).not.toHaveBeenCalled();

    await flow.importThemeText(goodTheme, "Fallback", target);
    expect(rejectedDigest).toHaveBeenCalledTimes(1);
    expect(target.onResult).toHaveBeenCalledTimes(2);
    expect(target.onResult).toHaveBeenLastCalledWith("studio.importJsonError");

    const healthyFlow = createBuilderThemeImportFlow(() => ({ digest: async () => fakeHash }));
    target.portableSource.importOriginal.mockReturnValueOnce(false);
    await healthyFlow.importThemeText(goodTheme, "No baseline", target);
    expect(target.portableSource.importOriginal).toHaveBeenCalledExactlyOnceWith(
      { colors: { "editor.background": "#223344" } },
      "No baseline",
      "1234",
    );
    expect(target.onResult).toHaveBeenCalledTimes(3);
    expect(target.onResult).toHaveBeenLastCalledWith("studio.portableBaselineUnavailable");
    expect(target.onApplyPopularTheme).not.toHaveBeenCalled();
  });

  it("keeps a newer selection when an earlier file or its digest finishes late", async () => {
    const firstDigest = deferred<ArrayBuffer>();
    const digest = vi
      .fn<SubtleCrypto["digest"]>()
      .mockImplementationOnce(() => firstDigest.promise)
      .mockResolvedValue(fakeHash);
    const flow = createBuilderThemeImportFlow(() => ({ digest }));
    const oldFile = deferred<string>();
    const target = makeTarget();
    const oldFileImport = flow.importThemeFile(
      { name: "Earlier.json", text: () => oldFile.promise },
      target,
    );
    const earlierPaste = flow.importThemeText(goodTheme, "Middle", target);
    await flow.importThemeText(goodTheme, "Newest", target);
    firstDigest.resolve(new Uint8Array([0xab]).buffer);
    oldFile.resolve(goodTheme);
    await Promise.all([earlierPaste, oldFileImport]);

    expect(digest).toHaveBeenCalledTimes(2);
    expect(target.portableSource.importOriginal).toHaveBeenCalledExactlyOnceWith(
      { colors: { "editor.background": "#223344" } },
      "Newest",
      "1234",
    );
    expect(target.onResult).toHaveBeenCalledExactlyOnceWith(null);
  });

  it("lets even an invalid newer selection supersede a pending digest", async () => {
    const pendingDigest = deferred<ArrayBuffer>();
    const flow = createBuilderThemeImportFlow(() => ({ digest: () => pendingDigest.promise }));
    const target = makeTarget();
    const pending = flow.importThemeText(goodTheme, "Superseded", target);
    await flow.importThemeText("not JSON", "Newest", target);
    pendingDigest.resolve(fakeHash);
    await pending;
    expect(target.portableSource.importOriginal).not.toHaveBeenCalled();
    expect(target.onResult).toHaveBeenCalledExactlyOnceWith("studio.importJsonError");
  });

  it("drops a stale error on clear/selection change and treats the file picker cancel as a no-op", async () => {
    const source = deferred<string>();
    const ready = deferred<ArrayBuffer>();
    const flow = createBuilderThemeImportFlow(() => ({ digest: () => ready.promise }));
    const target = makeTarget();
    const failLate = flow.importThemeFile({ name: "Old.json", text: () => source.promise }, target);
    flow.cancelPendingImport();
    source.reject(new Error("old file failed"));
    await failLate;
    expect(target.onResult).not.toHaveBeenCalled();

    const finish = flow.importThemeText(goodTheme, "Paste", target);
    await flow.importThemeFile(null, target);
    ready.resolve(fakeHash);
    await finish;
    expect(target.onResult).toHaveBeenCalledExactlyOnceWith(null);
    expect(target.portableSource.importOriginal).toHaveBeenCalledTimes(1);
  });
});
