export type PreviewLanguage =
  | "js"
  | "jsx"
  | "ts"
  | "tsx"
  | "json"
  | "css"
  | "python"
  | "markdown"
  | "html"
  | "shell"
  | "yaml"
  | "sql"
  | "text";
export type PreviewPresetId = PreviewLanguage;

export type PreviewPreset = {
  id: PreviewPresetId;
  label: string;
  language: PreviewLanguage;
  fileName: string;
  code: string;
};

export const previewPresets = Object.freeze<PreviewPreset[]>([
  {
    id: "js",
    label: "JavaScript",
    language: "js",
    fileName: "rateLimiter.js",
    code: `import { performance } from "node:perf_hooks";

// sliding-window rate limiter
const WINDOW_MS = 60_000;
const MAX_HITS = 100;

const buckets = new Map();

export function rateLimit(key) {
  const now = performance.now();
  const hits = buckets.get(key) ?? [];
  const recent = hits.filter((t) => now - t < WINDOW_MS);

  if (recent.length >= MAX_HITS) {
    return { ok: false, retryAfter: Math.ceil((recent[0] + WINDOW_MS - now) / 1000) };
  }

  recent.push(now);
  buckets.set(key, recent);
  return { ok: true, remaining: MAX_HITS - recent.length };
}

setInterval(() => {
  const cutoff = performance.now() - WINDOW_MS;
  for (const [key, hits] of buckets) {
    if (hits.every((t) => t < cutoff)) buckets.delete(key);
  }
}, WINDOW_MS).unref();
`,
  },
  {
    id: "jsx",
    label: "JSX",
    language: "jsx",
    fileName: "StatusCard.jsx",
    code: `export function StatusCard({ title, tone = "safe" }) {
  return (
    <section className={"status-card status-card--" + tone}>
      <h2>{title}</h2>
      <button type="button">Apply theme</button>
    </section>
  );
}
`,
  },
  {
    id: "ts",
    label: "TypeScript",
    language: "ts",
    fileName: "session.ts",
    code: `import { createHash } from "node:crypto";
import type { User, Session } from "@/shared/model/types";

// 24h in milliseconds
const TTL = 1000 * 60 * 60 * 24;

export class SessionStore {
  private readonly cache = new Map<string, Session>();

  constructor(private readonly secret: string) {}

  async create(user: User): Promise<Session> {
    const token = createHash("sha256")
      .update(\`\${user.id}:\${Date.now()}:\${this.secret}\`)
      .digest("hex");

    const session: Session = {
      token,
      userId: user.id,
      role: user.role ?? "member",
      expiresAt: Date.now() + TTL,
    };

    this.cache.set(token, session);
    return session;
  }

  isValid(token: string): boolean {
    const found = this.cache.get(token);
    return found != null && found.expiresAt > Date.now();
  }
}
`,
  },
  {
    id: "tsx",
    label: "TSX",
    language: "tsx",
    fileName: "ThemeCard.tsx",
    code: `import { useMemo, useState } from "react";
import type { ThemeRecipe } from "@/shared/domain/themeRecipe";
import { recipeToPalette } from "@/shared/domain/themeRecipe";

type Props = {
  recipe: ThemeRecipe;
  likes: number;
  onApply: (recipe: ThemeRecipe) => void;
};

export function ThemeCard({ recipe, likes, onApply }: Props) {
  const [hovered, setHovered] = useState(false);
  const palette = useMemo(() => recipeToPalette(recipe), [recipe]);

  return (
    <article
      className="theme-card"
      data-active={hovered}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="swatches">
        {palette.map((color, i) => (
          <span key={i} style={{ background: color }} />
        ))}
      </div>
      <footer>
        <span>{likes > 0 ? \`♥ \${likes}\` : "New theme"}</span>
        <button type="button" onClick={() => onApply(recipe)}>
          Apply
        </button>
      </footer>
    </article>
  );
}
`,
  },
  {
    id: "json",
    label: "JSON",
    language: "json",
    fileName: "theme.json",
    code: `{
  "name": "Huefy",
  "version": 2,
  "features": ["live-apply", "preset-preview", "token-diff"],
  "flags": {
    "stable": true,
    "beta": false
  }
}
`,
  },
  {
    id: "css",
    label: "CSS",
    language: "css",
    fileName: "panel.css",
    code: `:root {
  --bg: #0b1221;
  --fg: #e6f1ff;
  --accent: #10b981;
}

.panel {
  background: var(--bg);
  color: var(--fg);
  border: 1px solid color-mix(in srgb, var(--accent), transparent 65%);
  transition: box-shadow 160ms ease;
}
`,
  },
  {
    id: "python",
    label: "Python",
    language: "python",
    fileName: "theme_preview.py",
    code: `from dataclasses import dataclass

@dataclass
class ThemeStats:
    changed: int
    total: int


def summary(stats: ThemeStats) -> str:
    ratio = stats.changed / max(stats.total, 1)
    return f"changed={stats.changed}, ratio={ratio:.2%}"
`,
  },
  {
    id: "markdown",
    label: "Markdown",
    language: "markdown",
    fileName: "README.md",
    code: `# Huefy Preview

- Live apply in VS Code webview
- Token lock / random explore
- Reference diff summary

Sample code:

    const status = "preview";
    console.log(status);
`,
  },
  {
    id: "html",
    label: "HTML",
    language: "html",
    fileName: "index.html",
    code: `<!doctype html>
<html lang="en">
  <body>
    <main class="layout">
      <h1>Huefy</h1>
      <button data-action="apply">Apply Theme</button>
    </main>
  </body>
</html>
`,
  },
  {
    id: "shell",
    label: "Shell",
    language: "shell",
    fileName: "theme-check.sh",
    code: `#!/usr/bin/env bash
set -euo pipefail

echo "apply huefy preview"
npm run build
`,
  },
  {
    id: "yaml",
    label: "YAML",
    language: "yaml",
    fileName: "theme-preview.yml",
    code: `theme:
  name: Huefy
  liveApply: true
tokens:
  keyword: "#7dabca"
  string: "#a7d4c6"
`,
  },
  {
    id: "sql",
    label: "SQL",
    language: "sql",
    fileName: "preview.sql",
    code: `select role, count(*) as total
from users
group by role
order by total desc;
`,
  },
  {
    id: "text",
    label: "Plain text",
    language: "text",
    fileName: "notes.txt",
    code: `Huefy lets you paste any snippet here.
Switch the code template or edit this buffer to match your workflow.
`,
  },
]);

export const defaultPreviewPresetId = previewPresets[0].id;

export const findPreviewPreset = (id: PreviewPresetId) =>
  previewPresets.find((preset) => preset.id === id) ?? previewPresets[0];

export const resolvePreviewPresetId = (input: string): PreviewPresetId => {
  const preset = previewPresets.find((item) => item.id === input);
  return preset ? preset.id : defaultPreviewPresetId;
};

const FILE_NAME_TO_LANGUAGE: Record<string, PreviewLanguage> = {
  js: "js",
  mjs: "js",
  cjs: "js",
  jsx: "jsx",
  ts: "ts",
  mts: "ts",
  cts: "ts",
  tsx: "tsx",
  json: "json",
  css: "css",
  py: "python",
  md: "markdown",
  mdx: "markdown",
  html: "html",
  htm: "html",
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  yml: "yaml",
  yaml: "yaml",
  sql: "sql",
  txt: "text",
  text: "text",
};

export const resolvePreviewLanguageForFileName = (
  fileName: string,
  fallbackLanguage: PreviewLanguage,
): PreviewLanguage => {
  const trimmed = fileName.trim().toLowerCase();
  const extension = trimmed.includes(".") ? (trimmed.split(".").pop() ?? "") : "";
  return FILE_NAME_TO_LANGUAGE[extension] ?? fallbackLanguage;
};
