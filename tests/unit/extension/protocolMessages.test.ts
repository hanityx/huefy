import { describe, expect, it } from "vitest";
import {
  MAX_LOAD_RECIPE_MESSAGE_CHARS,
  WEBVIEW_TO_HOST_MESSAGE_TYPES,
  type HostToWebviewMessage,
  type WebviewToHostMessage,
} from "../../../extensions/vscode/src/protocol/messages";
import { parseThemeMessage } from "../../../extensions/vscode/src/host/messageHandler";
import { MAX_LOAD_RECIPE_MESSAGE_CHARS as BRIDGE_MAX_RECIPE_CHARS } from "../../../src/shared/infra/vscodeBridgeMessages";
import { ALLOWLIST } from "../../../scripts/check-import-cycles.mjs";

describe("shared VS Code bridge protocol contract", () => {
  it("exports all 15 webview-to-host message types and parses each in host/messageHandler", () => {
    expect(WEBVIEW_TO_HOST_MESSAGE_TYPES).toHaveLength(15);
    expect(new Set(WEBVIEW_TO_HOST_MESSAGE_TYPES).size).toBe(15);

    for (const type of WEBVIEW_TO_HOST_MESSAGE_TYPES) {
      const parsed = parseThemeMessage({ type });
      expect(parsed?.type).toBe(type);
    }

    expect(parseThemeMessage({ type: "unknown-message" })).toBeNull();
    expect(BRIDGE_MAX_RECIPE_CHARS).toBe(MAX_LOAD_RECIPE_MESSAGE_CHARS);
  });

  it("keeps protocol message types structurally compatible across webview and host", () => {
    const outgoing: WebviewToHostMessage = { type: "webview-ready" };
    const incoming: HostToWebviewMessage = { type: "host-alive" };
    expect(outgoing.type).toBe("webview-ready");
    expect(incoming.type).toBe("host-alive");
  });

  it("keeps check-import-cycles allowlist empty", () => {
    expect([...ALLOWLIST]).toEqual([]);
  });
});
