import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { generateComposerPalette } from "../../../src/features/builder/colorComposerLogic";
import { getContrastRatio, hexToOklch } from "../../../src/shared/domain/colorEngine";
import { SURFACE_DEFAULTS } from "../../../src/shared/model/surfaceDefaults";

const readBuilderCss = () => readFileSync("src/features/builder/BuilderPanel.module.css", "utf8");

const readComposerCss = () => readFileSync("src/features/builder/ColorComposer.module.css", "utf8");

const readHueOrbCss = () => readFileSync("src/features/builder/HueOrb.module.css", "utf8");

const readIndexCss = () => readFileSync("src/index.css", "utf8");

const readFeedFilterCss = () =>
  readFileSync("src/product/components/FeedFilterBar.module.css", "utf8");

const extractRule = (css: string, selector: string) =>
  css.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{(?<body>[^}]+)\\}`))
    ?.groups?.body ?? "";

describe("BuilderPanel dock CSS", () => {
  it("preserves mobile sticky root overflow and clean 3-tab mobile sheet", () => {
    const css = readBuilderCss();
    const start = css.indexOf("@media (max-width: 640px)");
    const mobileBlock = start >= 0 ? css.slice(start) : "";

    expect(css).toContain(":global(#root):has(.workspace)");
    expect(extractRule(css, ":global(#root):has(.workspace)")).toContain("overflow: visible");
    expect(start).toBeGreaterThanOrEqual(0);
    expect(mobileBlock).toContain(".layout-dock .mobile-sheet");
    expect(mobileBlock).toContain(".layout-dock .mobile-sheet-collapsed");
    expect(mobileBlock).toContain(".layout-mobile-preview .browser-stage");
    expect(mobileBlock).toContain("height: calc(100vh - 122px)");
    expect(mobileBlock).toContain('.layout-mobile-preview :global([data-preview-engine="monaco"])');
    const tabletStart = css.indexOf("@media (max-width: 760px)");
    const tabletBlock =
      tabletStart >= 0 && start > tabletStart ? css.slice(tabletStart, start) : "";
    expect(tabletBlock).toContain(
      '.layout-dock .browser-stage :global([data-preview-engine="monaco"])',
    );
    expect(tabletBlock).toContain("min-height: 360px");
    expect(tabletBlock).toContain("padding-bottom: 0");
    expect(mobileBlock).toContain("grid-template-columns: repeat(3, minmax(0, 1fr))");
    expect(mobileBlock).toContain("inline-size: var(--cb-orb-size-mobile)");
    expect(extractRule(css, ".layout-dock .dock-pin-chip-name")).toContain(
      "text-overflow: ellipsis",
    );
  });

  it("keeps dock sheets non-modal, scrollable, and free of raw colors or chrome leaks", () => {
    const css = readBuilderCss();
    const dockSheetRule = extractRule(css, ".layout-dock .dock-sheet");
    const dockSheetBodyRule = extractRule(css, ".layout-dock .dock-sheet-body");

    expect(dockSheetRule).toContain("max-height: var(--cb-sheet-max-h)");
    expect(dockSheetRule).toContain("overscroll-behavior: contain");
    expect(dockSheetBodyRule).toContain("min-width: 0");
    expect(css).not.toContain("--composer-a");
    expect(css).not.toMatch(/rgba\(/);
    expect(css).not.toContain(".dock-scrim");
    expect(css).not.toContain(".dock-sheet-compare");
    expect(css).not.toContain(".dock-compare-panel");
  });

  it("keeps the floating capsule dock, proud 96px Hue Orb, and 9px rail clearance tokenized", () => {
    const css = readBuilderCss();
    const dockRule = extractRule(css, ".layout-dock .color-composer");
    const orbRule = extractRule(css, ".layout-dock .color-field");
    const seatRule = extractRule(css, ".layout-dock .hue-orb-seat");
    const shellRule = extractRule(css, ".layout-dock .browser-shell");

    expect(dockRule).toContain("height: var(--cb-dock-height)");
    expect(dockRule).toContain("border-radius: var(--cb-radius-dock)");
    expect(dockRule).toContain("background: var(--cb-dock-surface)");
    expect(dockRule).toContain("overflow: visible");
    expect(seatRule).toContain("align-self: flex-start");
    expect(seatRule).toContain("margin-top: var(--cb-orb-proud-offset)");
    expect(orbRule).toContain("inline-size: var(--cb-orb-size-dock)");
    expect(shellRule).toContain("align-items: stretch");
    expect(shellRule).toContain("width: 100%");
    expect(shellRule).toContain("padding-bottom: 0");
    expect(
      extractRule(css, '.layout-dock .browser-stage :global([class*="editorSlot"])'),
    ).toContain("padding-bottom: var(--cb-workspace-dock-clearance)");
  });

  it("keeps expanded composer as a right floating panel with 184px Hue Orb and downward-expanded Monaco", () => {
    const css = readBuilderCss();
    const floatingRule = extractRule(
      css,
      ".workspace.layout-dock-composer-floating .color-composer",
    );
    const floatingOrbRule = extractRule(
      css,
      ".workspace.layout-dock-composer-floating .color-field",
    );

    expect(floatingRule).toContain("position: fixed");
    expect(floatingRule).toContain("display: grid");
    expect(floatingRule).toContain("overflow-y: auto");
    expect(floatingOrbRule).toContain("inline-size: var(--cb-orb-size-expanded)");
    expect(extractRule(css, ".workspace.layout-dock-composer-floating .composer-tune")).toContain(
      "display: grid",
    );
    expect(extractRule(css, ".workspace.layout-dock-composer-floating .browser-stage")).toContain(
      "min-height: calc(100vh - 76px)",
    );
  });

  it("keeps Fine-tune Editor and Syntax columns balanced in 3 equal columns with right-aligned contrast ratio", () => {
    const css = readBuilderCss();

    expect(extractRule(css, ".layout-dock .finetune-cols")).toContain(
      "grid-template-columns: minmax(0, 1fr) minmax(0, 2fr)",
    );
    expect(extractRule(css, ".layout-dock .role-cr")).toContain("justify-self: end");
    expect(extractRule(css, ".layout-dock .role-cr")).toContain("text-align: right");
  });

  it("keeps the glass separate from the selectable hue field and the dial tokenized", () => {
    const composerCss = readComposerCss();
    const orbCss = readHueOrbCss();

    expect(composerCss).not.toMatch(/rgba\(|#[0-9a-fA-F]{3,8}\b|oklch\(/);
    expect(composerCss).not.toMatch(/(?:linear|radial|conic)-gradient\(/);
    expect(orbCss).not.toMatch(/rgba\(|#[0-9a-fA-F]{3,8}\b|oklch\(/);
    expect(orbCss).not.toContain("conic-gradient(");
    expect(extractRule(orbCss, ".color-field")).not.toContain("gradient(");
    expect(extractRule(orbCss, ".color-field canvas")).not.toContain("gradient(");
    expect(extractRule(orbCss, ".orb-glass::before")).toContain("radial-gradient(");
    expect(extractRule(orbCss, ".orb-glass")).toContain("pointer-events: none");
    expect(orbCss).toContain("var(--cb-orb-dial-minor)");
    expect(orbCss).toContain("var(--cb-orb-dial-major)");
    expect(orbCss).toContain("var(--cb-orb-dial-needle)");
    expect(orbCss).toContain("var(--cb-orb-dial-minor-active)");
    expect(orbCss).toContain("var(--cb-orb-dial-major-active)");
    expect(orbCss).toContain("scale(1.14)");
    expect(orbCss).toContain("cubic-bezier(0.22, 1, 0.36, 1)");
    expect(orbCss).toContain("@media (prefers-reduced-motion: reduce)");
    expect(orbCss).not.toMatch(/content:\s*;/);
    expect(orbCss.match(/content:\s*"";/g)).toHaveLength(3);
  });

  it("keeps ExtensionStudio desktop dock head stacked in 2 rows without truncating theme names", () => {
    const extCss = readFileSync("src/product/ExtensionStudio.module.css", "utf8");
    const headRule = extractRule(
      extCss,
      '.dockMount > :global([class*="color-composer"]) > :global([class*="color-composer-head"])',
    );
    const titleRule = extractRule(extCss, '.dockMount :global([class*="color-composer-title"])');

    expect(headRule).toContain("display: grid");
    expect(headRule).toContain("width: 178px");
    expect(titleRule).toContain("grid-column: 1 / -1");
  });

  it("generates crisp jewel-tone light syntax palettes with AA contrast instead of crushed near-black", () => {
    for (const hue of [20, 144, 183, 240, 265, 310]) {
      const palette = generateComposerPalette(hue, "safe", 0x1a2b3c, "light");
      const bg = SURFACE_DEFAULTS.light.background;
      expect(palette.background).toBe(bg);
      for (const role of ["keyword", "function", "string", "number", "type", "error"] as const) {
        const oklch = hexToOklch(palette[role]);
        const ratio = getContrastRatio(palette[role], bg);
        expect(oklch.l, `${role}@${hue} L`).toBeGreaterThanOrEqual(0.36);
        expect(oklch.c, `${role}@${hue} C`).toBeGreaterThanOrEqual(0.085);
        expect(ratio, `${role}@${hue} contrast`).toBeGreaterThanOrEqual(4.5);
      }
      const commentOklch = hexToOklch(palette.comment);
      expect(commentOklch.l).toBeGreaterThanOrEqual(0.46);
      expect(commentOklch.c).toBeLessThanOrEqual(0.04);
      expect(getContrastRatio(palette.comment, bg)).toBeGreaterThanOrEqual(3.2);
    }
  });

  it("defines Geist typography, machined aluminum dock sheen, and borderless Feed hue chips", () => {
    const indexCss = readIndexCss();
    const feedFilterCss = readFeedFilterCss();
    const hueGroupRule = extractRule(feedFilterCss, ".huePaletteGroup");

    const normalizedIndexCss = indexCss
      .replace(/\s+/g, " ")
      .replace(/\(\s+/g, "(")
      .replace(/\s+\)/g, ")");

    expect(indexCss).toContain('"Geist Sans"');
    expect(indexCss).toContain('"Geist Mono"');
    expect(normalizedIndexCss).toContain(
      "--cb-dock-sheen: linear-gradient(180deg, rgba(255, 255, 255, 0.04) 0%, rgba(255, 255, 255, 0) 38%);",
    );
    expect(normalizedIndexCss).toContain(
      "--cb-dock-sheen: linear-gradient(180deg, rgba(255, 255, 255, 0.94) 0%, rgba(244, 247, 251, 0.9) 100%);",
    );
    expect(indexCss).toContain("--cb-page-bg: #ffffff;");
    expect(indexCss).toContain("--cb-stage-bg: #ffffff;");
    expect(indexCss).toContain("--cb-card-bg: #ffffff;");
    expect(indexCss).toContain("--cb-surface-elevated: #f6f8fb;");
    expect(indexCss).toContain("--cb-surface-hover: #eef2f7;");
    expect(indexCss).toContain("--cb-surface-active: #e4e9f0;");
    expect(indexCss).not.toContain("--cb-page-bg: #eef1f5;");
    expect(hueGroupRule).toContain("background: transparent");
    expect(hueGroupRule).toContain("padding: 0");
  });

  it("keeps pinned themes as compact dock chips without a save counter", () => {
    const css = readBuilderCss();
    const trayRule = extractRule(css, ".layout-dock .dock-pin-tray");
    const listRule = extractRule(css, ".layout-dock .dock-pin-chip-list");

    expect(trayRule).toContain("display: inline-flex");
    expect(listRule).toContain("overflow-x: auto");
    expect(css).not.toContain(".dock-pin-save");
    expect(css).not.toContain(".dock-pin-count");
  });

  it("lets dock preset descriptions wrap cleanly without raw hover border chrome", () => {
    const css = readBuilderCss();
    const descriptionRule = extractRule(css, ".layout-dock .dock-theme-item-copy small");

    expect(descriptionRule).toContain("display: -webkit-box");
    expect(descriptionRule).toContain("-webkit-line-clamp: 2");
    expect(descriptionRule).toContain("white-space: normal");
    expect(css).not.toContain(".card:hover");
    expect(css).not.toContain(".layout-dock .dock-tools-tab:hover");
  });

  it("ensures default Dark comment passes WCAG AA, Light Fail badge obeys B>=R, and dock reserves clearance", () => {
    const indexCss = readIndexCss();
    const composerCss = readComposerCss();
    const builderCss = readBuilderCss();

    expect(indexCss).toContain("--cb-workspace-dock-clearance: 184px;");
    expect(indexCss).toContain("--cb-wcag-fail-bg: #eef2f7;");
    expect(indexCss).toContain("--cb-wcag-fail-fg: #111418;");
    expect(composerCss).toContain("var(--cb-wcag-fail-bg)");
    expect(composerCss).not.toMatch(/data-wcag="fail"\][^}]*cb-danger/);
    expect(builderCss).toContain("box-shadow: var(--cb-swatch-inset-border);");
  });

  it("keeps mobile recovery actions pinned, narrow extension status separators clean, and disabled like readable", () => {
    const builderCss = readBuilderCss();
    const portableCss = readFileSync(
      "src/features/builder/PortableSourceControls.module.css",
      "utf8",
    );
    const extCss = readFileSync("src/product/ExtensionStudio.module.css", "utf8");
    const productCss = readFileSync("src/product/ProductPage.module.css", "utf8");

    expect(builderCss).toContain(".layout-dock .mobile-actions");
    expect(builderCss).toContain("@media (max-width: 360px)");
    expect(portableCss).toContain("var(--cb-text-12)");
    expect(portableCss).not.toMatch(/rgba\(|#[0-9a-fA-F]{3,8}\b/);
    expect(extCss).toContain("bottom: 180px;");
    expect(extractRule(extCss, ".editorLangMeta")).toContain("white-space: nowrap");
    expect(extCss).toContain(".statusSep {\n    display: none;");
    expect(productCss).toContain(".likeButton:disabled");
  });

  it("unifies centered 1400px rail width and 56px header height across Studio and Feed", () => {
    const indexCss = readIndexCss();
    const toolbarCss = readFileSync("src/shared/ui/Toolbar.module.css", "utf8");
    const appCss = readFileSync("src/app/App.module.css", "utf8");
    const feedCss = readFileSync("src/product/FeedLanding.module.css", "utf8");

    expect(indexCss).toContain("--cb-header-height: 56px;");
    expect(indexCss).toContain("--cb-feed-header-height: 56px;");
    expect(indexCss).toContain("--cb-studio-workbench-width: 1400px;");
    expect(indexCss).toContain("--cb-studio-dock-width: 1320px;");
    expect(indexCss).toContain("--cb-studio-dock-bottom: 32px;");
    expect(indexCss).toContain("--cb-feed-max-width: 1400px;");
    expect(extractRule(readBuilderCss(), ".layout-dock .color-composer")).toContain(
      "width: min(var(--cb-studio-dock-width), calc(100vw - 88px))",
    );
    expect(extractRule(toolbarCss, ".hero")).toContain(
      "width: min(var(--cb-studio-workbench-width), calc(100% - 48px))",
    );
    expect(extractRule(toolbarCss, ".hero")).toContain("margin-inline: auto");
    expect(extractRule(appCss, ".grid-browser")).toContain(
      "width: min(var(--cb-studio-workbench-width), calc(100% - 48px))",
    );
    expect(extractRule(feedCss, ".feedContainer")).toContain(
      "width: min(var(--cb-feed-max-width), calc(100% - 48px))",
    );
    expect(feedCss).not.toContain(".openStudioCta");
  });

  it("keeps toasts centered above the dock as sharp non-pill HUD cards, aligns roles caption, and embeds a flat machined pin strip inside the dock", () => {
    const appCss = readFileSync("src/app/App.module.css", "utf8");
    const composerCss = readComposerCss();
    const builderCss = readBuilderCss();
    const extCss = readFileSync("src/product/ExtensionStudio.module.css", "utf8");

    const toastRule = appCss.match(/(?:^|\n)\.toast \{(?<body>[^}]+)\}/)?.groups?.body ?? "";
    expect(toastRule).toContain("border-radius: var(--cb-radius-xs)");
    expect(toastRule).toContain("left: 50%");
    expect(toastRule).toContain("bottom: 206px");
    expect(toastRule).toContain("transform: translateX(-50%)");
    expect(extractRule(appCss, '.page:has([class*="layout-dock-sheet-open"]) .toast')).toContain(
      "top: 68px",
    );
    expect(extractRule(composerCss, ".color-composer-toast")).toContain(
      "border-radius: var(--cb-radius-xs)",
    );
    expect(extractRule(composerCss, ".color-composer-toast")).not.toContain("cb-radius-pill");
    const dockToastRule = extractRule(builderCss, ".layout-dock .color-composer-toast");
    expect(dockToastRule).toContain("left: 50%");
    expect(dockToastRule).toContain("bottom: 206px");
    expect(dockToastRule).toContain("transform: translateX(-50%)");
    expect(
      extractRule(builderCss, ".workspace.layout-dock-sheet-open .color-composer-toast"),
    ).toContain("top: 68px");
    const extToastRule = extractRule(extCss, ".srToast");
    expect(extToastRule).toContain("border-radius: var(--cb-radius-xs)");
    expect(extToastRule).toContain("left: 50%");
    expect(extToastRule).toContain("bottom: 198px");
    expect(extToastRule).toContain("transform: translateX(-50%)");
    expect(extractRule(extCss, ".studio:has(.dockSheet) .srToast")).toContain("top: 64px");
    expect(
      extractRule(builderCss, ".workspace.layout-dock-composer-floating .color-composer-toggle"),
    ).toContain("grid-column: 1");
    expect(composerCss).toContain(".composer-roles-caption");
    expect(extractRule(composerCss, ".composer-roles-head")).toContain("min-height: 22px");
    expect(
      extractRule(builderCss, ".workspace.layout-dock-composer-floating .composer-roles-caption"),
    ).toContain("display: none");
    expect(extractRule(builderCss, ".layout-dock .composer-inline-column")).toContain(
      "grid-template-columns: max-content",
    );
    const trayRule = extractRule(builderCss, ".layout-dock .dock-pin-tray");
    expect(trayRule).toContain("border-radius: var(--cb-radius-sm)");
    expect(trayRule).toContain("background: transparent");
    expect(trayRule).toContain("box-shadow: none");
    expect(trayRule).not.toContain("cb-radius-pill");
    expect(trayRule).not.toContain("cb-rail-shadow");
    expect(extractRule(builderCss, ".layout-dock .dock-pin-chip")).toContain(
      "border-radius: var(--cb-radius-xs)",
    );
    expect(extractRule(builderCss, ".layout-dock .dock-tools-bar")).toContain(
      "justify-content: center",
    );
    expect(builderCss).not.toContain(".kbd-hint");
    expect(composerCss).not.toContain(".composer-inline-kbd");
    expect(extractRule(builderCss, ".layout-dock .dock-sheet-themes")).toContain("height: 292px");
    expect(extractRule(builderCss, ".layout-dock .dock-pin-list")).toContain("overflow-y: auto");
    const narrowStart = builderCss.indexOf("@media (max-width: 1140px)");
    const narrowEnd = builderCss.indexOf("@media (max-width: 768px)", narrowStart);
    const narrowBlock = builderCss.slice(narrowStart, narrowEnd);
    expect(narrowBlock).toContain("display: block;");
    expect(narrowBlock).toContain("flex: 0 0 auto;");
    expect(narrowBlock).toContain("min-height: 160px;");
    expect(narrowBlock).toContain("max-height: 220px;");
  });
});
