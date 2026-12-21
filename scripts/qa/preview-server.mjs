import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".map": "application/json; charset=utf-8",
};

export const resolveChromiumExecutablePath = () => {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.HUEFY_CHROME_BIN,
  ].filter(Boolean);

  return candidates.find((candidate) => fs.existsSync(candidate));
};

export const startStaticPreviewServer = async ({
  distDir = path.join(process.cwd(), "dist"),
  host = "127.0.0.1",
  port = 0,
} = {}) => {
  const resolvedDist = path.resolve(distDir);
  const indexPath = path.join(resolvedDist, "index.html");
  if (!fs.existsSync(indexPath)) {
    throw new Error(`Missing built dist directory at ${indexPath}. Run npm run build first.`);
  }

  const server = http.createServer((req, res) => {
    try {
      const reqUrl = new URL(req.url ?? "/", `http://${host}`);
      let pathname = decodeURIComponent(reqUrl.pathname);
      if (pathname === "/") pathname = "/index.html";

      const candidate = path.resolve(resolvedDist, `.${pathname}`);
      const insideDist =
        candidate === resolvedDist || candidate.startsWith(`${resolvedDist}${path.sep}`);

      let filePath =
        insideDist && fs.existsSync(candidate) && fs.statSync(candidate).isFile()
          ? candidate
          : null;

      if (!filePath) {
        const ext = path.extname(pathname);
        // Profile handles can contain dots (e.g. sample.34); they aren't file extensions.
        if (!ext || ext === ".html" || /^\/(?:[a-z-]+\/)?profile\/[^/]+\/?$/i.test(pathname)) {
          filePath = indexPath;
        }
      }

      if (!filePath) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not Found");
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[ext] ?? "application/octet-stream",
        "Cache-Control": "no-store",
      });
      fs.createReadStream(filePath).pipe(res);
    } catch (error) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(error instanceof Error ? error.message : String(error));
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve());
  });

  const address = server.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  const origin = `http://${host}:${actualPort}`;

  return {
    origin,
    port: actualPort,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
  };
};
