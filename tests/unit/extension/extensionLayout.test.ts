import { describe, expect, it } from "vitest";

import { resolvePanelColumnIntent } from "../../../extensions/vscode/src/host/layout";

describe("VS Code extension layout policy", () => {
  it("opens the Huefy controller beside a real editor file", () => {
    expect(resolvePanelColumnIntent({ hasActiveTextEditor: true })).toBe("beside");
  });

  it("opens in the primary editor group when no text editor is open", () => {
    expect(resolvePanelColumnIntent({ hasActiveTextEditor: false })).toBe("one");
  });
});
