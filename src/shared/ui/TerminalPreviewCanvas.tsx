import { formatContrastRatio } from "@/shared/domain/wcagAutoFix";
import { memo, useMemo, useState } from "react";
import { deriveAnsiPalette, type AnsiPalette } from "@/shared/domain/ansiPalette";
import { getContrastRatio } from "@/shared/domain/colorMath";
import type { Theme } from "@/shared/model/models";
import { Button } from "@/shared/ui/Button";
import { cn } from "@/shared/ui/cn";
import {
  ANSI_SWATCH_ITEMS,
  getMinChromaticContrast,
  type AnsiSwatchItem,
} from "@/shared/ui/terminalPreviewVars";
import styles from "./TerminalPreviewCanvas.module.css";

export type TerminalPreviewCanvasProps = {
  theme: Theme;
  palette?: AnsiPalette;
  ariaLabel?: string;
  targetSyncNote?: string;
  className?: string;
};

const SWATCH_CLASS_BY_INDEX = [
  styles.swatch0,
  styles.swatch1,
  styles.swatch2,
  styles.swatch3,
  styles.swatch4,
  styles.swatch5,
  styles.swatch6,
  styles.swatch7,
  styles.swatch8,
  styles.swatch9,
  styles.swatch10,
  styles.swatch11,
  styles.swatch12,
  styles.swatch13,
  styles.swatch14,
  styles.swatch15,
] as const;

const NORMAL_SWATCHES = ANSI_SWATCH_ITEMS.filter((item) => item.group === "normal");
const BRIGHT_SWATCHES = ANSI_SWATCH_ITEMS.filter((item) => item.group === "bright");

const formatContrast = (ratio: number) => `${formatContrastRatio(ratio)}:1`;

export const TerminalPreviewCanvas = memo(function TerminalPreviewCanvas({
  theme,
  palette,
  ariaLabel = "Terminal live preview",
  targetSyncNote = "VS Code Terminal · Ghostty · iTerm2",
  className,
}: TerminalPreviewCanvasProps) {
  const ansi = useMemo(() => palette ?? deriveAnsiPalette(theme), [palette, theme]);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [pinnedIndex, setPinnedIndex] = useState<number | null>(null);

  const minContrast = useMemo(
    () => `1–6, 9–14 min ${formatContrast(getMinChromaticContrast(ansi))}`,
    [ansi],
  );
  const activeIndex = hoveredIndex ?? pinnedIndex;
  const activeSwatch = activeIndex !== null ? (ANSI_SWATCH_ITEMS[activeIndex] ?? null) : null;

  const activeDetails = useMemo(() => {
    if (!activeSwatch) return null;
    const hex = ansi[activeSwatch.key];
    const ratio = getContrastRatio(hex, ansi.background);
    return {
      swatch: activeSwatch,
      hex,
      ratioLabel: formatContrast(ratio),
    };
  }, [activeSwatch, ansi]);

  const renderSwatch = (item: AnsiSwatchItem) => {
    const hex = ansi[item.key];
    const ratioLabel = formatContrast(getContrastRatio(hex, ansi.background));
    const description = `${item.index} ${item.label} · ${hex} · ${ratioLabel}`;
    const isActive = activeIndex === item.index;

    return (
      <Button
        key={item.key}
        variant="ghost"
        size="sm"
        className={cn(styles.swatchBtn, isActive && styles.swatchBtnActive)}
        aria-label={description}
        aria-pressed={pinnedIndex === item.index}
        title={description}
        data-ansi-index={item.index}
        data-ansi-hex={hex}
        onMouseEnter={() => setHoveredIndex(item.index)}
        onMouseLeave={() => setHoveredIndex((prev) => (prev === item.index ? null : prev))}
        onFocus={() => setHoveredIndex(item.index)}
        onBlur={() => setHoveredIndex((prev) => (prev === item.index ? null : prev))}
        onClick={() => setPinnedIndex((prev) => (prev === item.index ? null : item.index))}
      >
        <span
          className={cn(styles.swatchChip, SWATCH_CLASS_BY_INDEX[item.index])}
          aria-hidden="true"
        />
      </Button>
    );
  };

  return (
    <div
      className={cn(styles.canvas, className)}
      role="region"
      aria-label={ariaLabel}
      data-preview-engine="terminal"
      data-testid="terminal-preview-canvas"
    >
      <div
        className={styles.transcript}
        // oxlint-disable-next-line a11y/no-noninteractive-tabindex -- Scrollable terminal preview region must be keyboard-focusable
        tabIndex={0}
      >
        {/* 1. Git status + unified diff (Red / Green / Yellow / Cyan / Blue / Magenta) */}
        <div className={styles.block}>
          <div className={styles.line}>
            <span className={styles.promptDir}>~/huefy</span>
            <span className={styles.promptBranch}>main</span>
            <span className={styles.promptOk}>✓</span>
            <span className={styles.promptGlyph}>❯</span>
            <span className={styles.cmdText}>
              git status <span className={styles.cmdFlag}>-sb</span> &amp;&amp; git diff{" "}
              <span className={styles.cmdFlag}>-U1</span> src/shared/domain/ansiPalette.ts
            </span>
          </div>
          <div className={styles.lineCode}>
            <span className={styles.muted}>## </span>
            <span className={styles.brightGreen}>main</span>
            <span className={styles.muted}>...origin/main</span>
          </div>
          <div className={styles.lineCode}>
            <span className={styles.yellow}> M </span>
            <span className={styles.cmdText}>src/shared/domain/ansiPalette.ts</span>
          </div>
          <div className={styles.lineCode}>
            <span className={styles.green}> A </span>
            <span className={styles.cmdText}>src/shared/ui/TerminalPreviewCanvas.tsx</span>
          </div>
          <div className={styles.lineCode}>
            <span className={styles.cyan}>
              @@ -71,3 +71,4 @@ export const deriveAnsiPalette = (theme: Theme) =&gt; {"{"}
            </span>
          </div>
          <div className={styles.lineCode}>
            <span className={styles.red}>
              - brightRed: adjustOklch(tokens.error.color, {"{ dl: +0.1 }"}),
            </span>
          </div>
          <div className={styles.lineCode}>
            <span className={styles.green}>
              + brightRed: deriveBrightVariant(red.normal, bg, isDark),
            </span>
          </div>
          <div className={styles.lineCode}>
            <span className={styles.muted}>
              + // WCAG AA &gt;= 4.5:1 floor across dark &amp; light terminals
            </span>
          </div>
        </div>

        {/* 2. Vitest run (PASS / WARN / FAIL / dim timings / bright accents) */}
        <div className={styles.block}>
          <div className={styles.line}>
            <span className={styles.promptDir}>~/huefy</span>
            <span className={styles.promptBranch}>main</span>
            <span className={styles.promptGlyph}>❯</span>
            <span className={styles.cmdText}>
              vitest run <span className={styles.cmdArg}>tests/ansiPalette.test.ts</span>
            </span>
          </div>
          <div className={styles.line}>
            <span className={cn(styles.badge, styles.badgeRun)}>RUN</span>
            <span className={styles.muted}>v5.1.2</span>
            <span className={styles.muted}>/workspace/huefy</span>
          </div>
          <div className={styles.line}>
            <span className={cn(styles.badge, styles.badgePass)}>PASS</span>
            <span className={styles.cmdText}>tests/ansiPalette.test.ts</span>
            <span className={styles.muted}>(6 tests)</span>
            <span className={styles.brightYellow}>18ms</span>
          </div>
          <div className={styles.line}>
            <span className={cn(styles.badge, styles.badgeWarn)}>WARN</span>
            <span className={styles.yellow}>1 muted comment lifted to 3.0:1 readability floor</span>
          </div>
          <div className={styles.line}>
            <span className={cn(styles.badge, styles.badgeFail)}>FAIL</span>
            <span className={styles.brightRed}>legacy-washout.fixture.ts</span>
            <span className={styles.muted}>expected &gt;= 4.50:1, got 2.14:1</span>
          </div>
          <div className={styles.line}>
            <span className={styles.muted}>Tests</span>
            <span className={cn(styles.brightGreen, styles.bold)}>44 passed</span>
            <span className={styles.muted}>·</span>
            <span className={styles.muted}>ANSI AA</span>
            <span className={styles.brightCyan}>{minContrast}</span>
            <span className={styles.muted}>·</span>
            <span className={styles.brightMagenta}>palette synced</span>
          </div>
        </div>

        {/* 3. ls -la (Blue dirs, Cyan links, Green exec, Magenta selected file) + active prompt */}
        <div className={styles.block}>
          <div className={styles.line}>
            <span className={styles.promptDir}>~/huefy</span>
            <span className={styles.promptBranch}>main</span>
            <span className={styles.promptGlyph}>❯</span>
            <span className={styles.cmdText}>
              ls <span className={styles.cmdFlag}>-la</span>
            </span>
          </div>
          <div className={styles.lineCode}>
            <span className={styles.muted}>drwxr-xr-x 14 dev staff 448B </span>
            <span className={cn(styles.brightBlue, styles.bold)}>src/</span>
          </div>
          <div className={styles.lineCode}>
            <span className={styles.muted}>lrwxr-xr-x 1 dev staff 12B </span>
            <span className={styles.cyan}>latest</span>
            <span className={styles.muted}> -&gt; </span>
            <span className={styles.blue}>dist/studio</span>
          </div>
          <div className={styles.lineCode}>
            <span className={styles.muted}>-rwxr-xr-x 1 dev staff 4.2KB </span>
            <span className={styles.green}>scripts/qa-exports.sh*</span>
          </div>
          <div className={styles.lineCode}>
            <span className={styles.muted}>-rw-r--r-- 1 dev staff 1.8KB </span>
            <span className={styles.selection}>huefy-theme.itermcolors</span>
            <span className={styles.muted}> </span>
            <span className={styles.magenta}>palette.ghostty</span>
          </div>
        </div>

        {/* 4. Active prompt line with crisp block cursor */}
        <div className={styles.block}>
          <div className={styles.line}>
            <span className={styles.promptDir}>~/huefy</span>
            <span className={styles.promptBranch}>main</span>
            <span className={styles.promptActiveGlyph}>❯</span>
            <span className={styles.cmdText}>huefy export</span>
            <span className={styles.cmdFlag}> --default --format </span>
            <span className={styles.brightWhite}>ghostty</span>
            <span className={styles.cursor} aria-hidden="true">
              {" "}
            </span>
          </div>
        </div>
      </div>

      {/* Compact ANSI 16 swatch strip + hover/pinned hex & contrast readout */}
      <div className={styles.paletteFooter} data-testid="terminal-ansi-bar">
        <div className={styles.swatchGroups}>
          <div className={styles.swatchGroup}>
            <span className={styles.groupLabel}>0–7</span>
            <div className={styles.swatchRow}>{NORMAL_SWATCHES.map(renderSwatch)}</div>
          </div>
          <div className={styles.swatchGroup}>
            <span className={styles.groupLabel}>8–15</span>
            <div className={styles.swatchRow}>{BRIGHT_SWATCHES.map(renderSwatch)}</div>
          </div>
        </div>

        <div className={styles.readoutSlot}>
          <div
            className={styles.readout}
            aria-hidden={!!activeDetails}
            data-testid={activeDetails ? undefined : "terminal-ansi-readout"}
          >
            <span className={styles.readoutMeta}>{targetSyncNote}</span>
            <span className={styles.readoutStrong}>{minContrast}</span>
          </div>
          {activeDetails && (
            <div className={styles.readout} data-testid="terminal-ansi-readout">
              <span className={styles.readoutStrong}>
                {activeDetails.swatch.index} {activeDetails.swatch.label}
              </span>
              <span className={styles.readoutMeta}>{activeDetails.hex}</span>
              <span className={styles.readoutStrong}>{activeDetails.ratioLabel}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
