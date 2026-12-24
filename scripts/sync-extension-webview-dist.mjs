import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));

export const getExtensionWebviewBuildSpec = (repoRoot = REPO_ROOT) => ({
  command: process.execPath,
  args: [
    path.join(repoRoot, "node_modules", "vite", "bin", "vite.js"),
    "build",
    path.join(repoRoot, "src", "webview"),
    "--config",
    path.join(repoRoot, "vite.config.ts"),
    "--outDir",
    path.join(repoRoot, "extensions", "vscode", "dist"),
    "--emptyOutDir",
  ],
  env: {
    HUEFY_VITE_BASE: "./",
    HUEFY_EXTENSION_WEBVIEW: "1",
    VITE_SUPABASE_URL: "",
    VITE_SUPABASE_ANON_KEY: "",
    VITE_ENABLE_GITHUB_AUTH: "",
    VITE_SENTRY_DSN: "",
  },
});

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const { command, args, env } = getExtensionWebviewBuildSpec();
  const options = { cwd: REPO_ROOT, stdio: "inherit" };
  execFileSync(command, ["scripts/generate-third-party-notices.mjs", "--check"], options);
  execFileSync(command, args, { ...options, env: { ...process.env, ...env } });
}
