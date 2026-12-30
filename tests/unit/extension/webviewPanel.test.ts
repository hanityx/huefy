import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildMissingBuildHtml,
  buildWebviewContentSecurityPolicy,
  getDistFsPath,
  getWebviewHtml,
  injectContentSecurityPolicy,
  injectInitialLocale,
  rewriteAssetUris,
} from "../../../extensions/vscode/src/host/webviewPanel";

describe("webviewPanel helpers", () => {
  it("prefers packaged dist when present", () => {
    const extensionFsPath = "/tmp/huefy-extension";
    const packagedDistPath = path.join(extensionFsPath, "dist");

    const resolved = getDistFsPath(
      extensionFsPath,
      (candidatePath) => candidatePath === packagedDistPath,
    );

    expect(resolved).toBe(packagedDistPath);
  });

  it("falls back to the repo dist directory when packaged dist is missing", () => {
    const extensionFsPath = "/tmp/huefy-extension";

    const resolved = getDistFsPath(extensionFsPath, () => false);

    expect(resolved).toBe(path.join(extensionFsPath, "..", "..", "dist"));
  });

  it("injects the expected CSP meta tag into the html head", () => {
    const html = "<!doctype html><html><head></head><body></body></html>";

    const next = injectContentSecurityPolicy(html, "vscode-webview://test");

    expect(next).toContain(buildWebviewContentSecurityPolicy("vscode-webview://test"));
    expect(next).toContain('meta http-equiv="Content-Security-Policy"');
  });

  it("keeps Studio and Packs offline and locks down base-uri and form-action", () => {
    const csp = buildWebviewContentSecurityPolicy("vscode-webview://test");
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("form-action 'none'");
  });

  it("injects VS Code display language without inline script", () => {
    const html = '<!doctype html><html lang="en"><head></head><body></body></html>';

    const next = injectInitialLocale(html, "en-US");

    expect(next).toContain('lang="en"');
    expect(next).toContain('data-huefy-vscode-locale="en-US"');
    expect(next).not.toContain("<script>");
  });

  it("rewrites only relative asset references", () => {
    const html = `
      <script src="./assets/app.js"></script>
      <link href="/assets/app.css" rel="stylesheet">
      <img src="data:image/png;base64,abc">
      <a href="https://example.com/docs">Docs</a>
      <a href="#section">Jump</a>
    `;

    const next = rewriteAssetUris(
      html,
      "/tmp/dist",
      (assetFsPath) => `webview://${assetFsPath.split(path.sep).join("/")}`,
    );

    expect(next).toContain('src="webview:///tmp/dist/assets/app.js"');
    expect(next).toContain('href="webview:///tmp/dist/assets/app.css"');
    expect(next).toContain('src="data:image/png;base64,abc"');
    expect(next).toContain('href="https://example.com/docs"');
    expect(next).toContain('href="#section"');
  });

  it("loads html with rewritten assets and CSP", async () => {
    const html =
      '<!doctype html><html><head></head><body><script src="./assets/app.js"></script></body></html>';

    const next = await getWebviewHtml({
      extensionFsPath: "/tmp/huefy-extension",
      cspSource: "vscode-webview://test",
      initialLocale: "en-US",
      pathExists: () => true,
      readFile: async () => html,
      resolveAssetUri: (assetFsPath) => `webview://${assetFsPath.split(path.sep).join("/")}`,
    });

    expect(next).toContain('meta http-equiv="Content-Security-Policy"');
    expect(next).toContain('data-huefy-vscode-locale="en-US"');
    expect(next).toContain('src="webview:///tmp/huefy-extension/dist/assets/app.js"');
  });

  it("returns fallback html when the dist html is missing", async () => {
    const next = await getWebviewHtml({
      extensionFsPath: "/tmp/huefy-extension",
      cspSource: "vscode-webview://test",
      readFile: async () => {
        throw new Error("missing");
      },
      resolveAssetUri: (assetFsPath) => assetFsPath,
    });

    expect(next).toContain("Huefy build not found");
    expect(next).toBe(buildMissingBuildHtml());
  });
});
