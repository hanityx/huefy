import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";

export type WebviewHtmlOptions = {
  extensionFsPath: string;
  cspSource: string;
  initialLocale?: string;
  resolveAssetUri: (assetFsPath: string) => string;
  pathExists?: (candidatePath: string) => boolean;
  readFile?: (filePath: string, encoding: "utf8") => Promise<string>;
};

export const buildWebviewContentSecurityPolicy = (cspSource: string) =>
  [
    "default-src 'none'",
    `img-src ${cspSource} data:`,
    `style-src ${cspSource} 'unsafe-inline'`,
    `font-src ${cspSource}`,
    `script-src ${cspSource}`,
    "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");

export const getDistFsPath = (
  extensionFsPath: string,
  pathExists: (candidatePath: string) => boolean = existsSync,
) => {
  const packagedDistPath = path.join(extensionFsPath, "dist");
  if (pathExists(packagedDistPath)) {
    return packagedDistPath;
  }

  return path.join(extensionFsPath, "..", "..", "dist");
};

export const injectContentSecurityPolicy = (html: string, cspSource: string) =>
  html.replace(
    "<head>",
    `<head><meta http-equiv="Content-Security-Policy" content="${buildWebviewContentSecurityPolicy(
      cspSource,
    )}">`,
  );

const sanitizeHtmlAttribute = (value: string) =>
  value
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "-")
    .slice(0, 32);

export const injectInitialLocale = (html: string, initialLocale?: string) => {
  if (!initialLocale) return html;

  const safeLocale = sanitizeHtmlAttribute(initialLocale);
  if (!safeLocale) return html;

  return html.replace(/<html([^>]*)>/i, (full, attributes: string) => {
    if (/\sdata-huefy-vscode-locale=/i.test(attributes)) return full;
    return `<html${attributes} data-huefy-vscode-locale="${safeLocale}">`;
  });
};

export const rewriteAssetUris = (
  html: string,
  distFsPath: string,
  resolveAssetUri: (assetFsPath: string) => string,
) =>
  html.replace(/(src|href)="([^"]+)"/g, (full, attr: string, value: string) => {
    if (
      value.startsWith("http://") ||
      value.startsWith("https://") ||
      value.startsWith("data:") ||
      value.startsWith("#")
    ) {
      return full;
    }

    const normalized = value.replace(/^\.\//, "").replace(/^\//, "");
    return `${attr}="${resolveAssetUri(path.join(distFsPath, normalized))}"`;
  });

export const buildMissingBuildHtml = () => `
      <!doctype html>
      <html>
      <body style="font-family: sans-serif; padding: 16px;">
        <h2>Huefy build not found</h2>
        <p>Run <code>npm run build</code> in the project root, then reopen this panel.</p>
      </body>
      </html>
    `;

export const getWebviewHtml = async ({
  extensionFsPath,
  cspSource,
  initialLocale,
  resolveAssetUri,
  pathExists = existsSync,
  readFile = fs.readFile,
}: WebviewHtmlOptions) => {
  const distFsPath = getDistFsPath(extensionFsPath, pathExists);
  const indexPath = path.join(distFsPath, "index.html");

  try {
    const html = await readFile(indexPath, "utf8");
    return rewriteAssetUris(
      injectInitialLocale(injectContentSecurityPolicy(html, cspSource), initialLocale),
      distFsPath,
      resolveAssetUri,
    );
  } catch {
    return buildMissingBuildHtml();
  }
};
