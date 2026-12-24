import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const WEB_NOTICES = ["docs/THIRD_PARTY_LICENSES.md", "public/THIRD_PARTY_LICENSES.md"] as const;
const EXTENSION_NOTICE = "extensions/vscode/THIRD_PARTY_LICENSES.md";

// Verbatim "Copyright ..." lines from each upstream starter theme LICENSE file.
const STARTER_THEME_COPYRIGHT_LINES = [
  "Copyright (c) 2015 - present Microsoft Corporation",
  "Copyright (c) 2016 Dracula Theme",
  "Copyright (c) 2013-2022 Binaryify",
  "Copyright (c) 2015 Mahmoud Ali",
  "Copyright (c) 2016-present Sven Greb <development@svengreb.de> (https://www.svengreb.de)",
  "Copyright (c) 2018-present Enkia",
  "Copyright (c) 2021 Catppuccin",
  "Copyright (c) 2020 Primer",
  "Copyright © 2017 JD",
  "Copyright (c) 2021 Rosé Pine",
  "Copyright (c) 2021 Tommaso Laurenzi",
  "Copyright (c) 2016 Ike Kurghinyan",
  "Copyright (c) 2011 Ethan Schoonover",
  "Copyright (c) 2019 sainnhe",
  "Copyright (c) 2018 Sarah Drasner",
  "Copyright (c) 2023 Rauno Freiberg",
  "Copyright (c) 2023 drcmda",
] as const;

describe("third-party notices", () => {
  it("ships the Codicons font bundled by monaco-editor", () => {
    expect(
      existsSync("node_modules/monaco-editor/esm/vs/base/browser/ui/codicons/codicon/codicon.ttf"),
    ).toBe(true);
  });

  it("lists the offline WebView dependencies without attributing web-only assets", () => {
    const notice = readFileSync(EXTENSION_NOTICE, "utf8");
    expect(notice).toContain("jsonc-parser");
    expect(notice).toContain("culori");
    expect(notice).not.toMatch(/monaco-editor|codicon\.ttf|@sentry\/|@tanstack\//);
  });

  it.each(WEB_NOTICES)("%s attributes codicon.ttf under CC BY 4.0, not MIT", (file) => {
    const notice = readFileSync(file, "utf8");

    expect(notice).not.toContain("`codicon.ttf`, Microsoft Corporation, MIT License");
    expect(notice).toContain("## Bundled Icon Font (Creative Commons Attribution 4.0)");
    expect(notice).toMatch(
      /\| \*\*Codicons\*\* \(`codicon\.ttf`\) \| `monaco-editor@[^`]+` \| Copyright \(c\) Microsoft Corporation \| <https:\/\/github\.com\/microsoft\/vscode-codicons> \| \[CC BY 4\.0\]\(https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/\) \| No \(redistributed unmodified\) \|/,
    );
    expect(notice).toContain(
      "### Creative Commons Attribution 4.0 International (CC BY 4.0) — Codicons",
    );
    expect(notice).toContain("Legal code: https://creativecommons.org/licenses/by/4.0/legalcode");
    expect(notice).toContain("Modifications: none.");
  });

  it.each([...WEB_NOTICES, EXTENSION_NOTICE])(
    "%s keeps upstream copyright lines for every MIT starter palette",
    (file) => {
      const notice = readFileSync(file, "utf8");
      const section = notice.slice(
        notice.indexOf("## Curated MIT Starter Theme Palettes"),
        notice.indexOf("## Full License & Embedded Upstream Notices"),
      );

      expect(section).toContain(
        "is not affiliated with, endorsed by, or sponsored by any upstream theme authors",
      );
      expect(section).toContain("| Upstream Copyright Notice(s) |");
      for (const line of STARTER_THEME_COPYRIGHT_LINES) {
        expect(section).toContain(line);
      }
      expect(section).toContain("`https://github.com/tokyo-night/tokyo-night-vscode-theme`");
    },
  );
});
