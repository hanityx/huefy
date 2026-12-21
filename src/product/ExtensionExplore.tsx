import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { applyThemeToVsCodeHost } from "@/shared/infra/vscodeLiveApplyHost";
import {
  postRevertThemeToVsCode,
  subscribeToHostRevertedMessages,
  subscribeToVsCodeBridgeResultMessages,
} from "@/shared/infra/vscodeBridge";
import { recipeToPalette, recipeToSlice, type ThemeRecipe } from "@/shared/domain/themeRecipe";
import { defaultTheme, type Theme } from "@/shared/model/models";
import { Button } from "@/shared/ui";
import {
  loadExtensionStudioLocale,
  translateExtensionStudio,
  type ExtensionStudioCopyKey,
} from "@/product/extensionStudioCopy";
import { SAMPLE, sortSampleItems } from "@/product/feedSamples";
import styles from "./ExtensionStudio.module.css";

const makeTheme = (recipe: ThemeRecipe): Theme => {
  const { ui, tokens } = recipeToSlice(recipe);
  return {
    ...defaultTheme,
    name: recipe.name ?? "Huefy Theme",
    ui,
    tokens,
  };
};

export function ExtensionExplore() {
  const [locale] = useState(() => loadExtensionStudioLocale());
  const tx = useCallback(
    (key: ExtensionStudioCopyKey, params?: Record<string, string | number>) =>
      translateExtensionStudio(locale, key, params),
    [locale],
  );
  const [status, setStatus] = useState<string | null>(null);
  const [pendingRequestId, setPendingRequestId] = useState<string | null>(null);
  const [pendingThemeName, setPendingThemeName] = useState<string | null>(null);
  const items = useMemo(() => sortSampleItems(SAMPLE, "Popular").slice(0, 12), []);

  useEffect(() => {
    const unsubscribe = subscribeToVsCodeBridgeResultMessages((message) => {
      if (message.requestId !== pendingRequestId) return;
      setPendingRequestId(null);
      setPendingThemeName(null);
      if (message.type === "revert-result") {
        setStatus(
          message.ok
            ? tx(message.reverted === false ? "status.nothingToRevert" : "status.reverted")
            : tx("status.revertFailed", { error: message.error ?? tx("status.unknown") }),
        );
        return;
      }
      if (message.type !== "apply-result") return;
      setStatus(
        message.ok
          ? tx("explore.status.applied", { name: pendingThemeName ?? "Huefy Theme" })
          : tx("explore.status.applyFailed", { error: message.error ?? tx("status.unknown") }),
      );
    });
    const unsubscribeHostReverted = subscribeToHostRevertedMessages((message) => {
      setPendingRequestId(null);
      setPendingThemeName(null);
      if (message.reverted !== false) {
        setStatus(tx("status.reverted"));
      }
    });
    return () => {
      unsubscribe();
      unsubscribeHostReverted();
    };
  }, [pendingRequestId, pendingThemeName, tx]);

  const nextRequestId = () => {
    return `explore-apply-${crypto.randomUUID()}`;
  };

  return (
    <section className={styles.explore} data-route="extension-explore">
      <div className={styles.exploreHeader}>
        <h1>{tx("explore.title")}</h1>
        <div className={styles.errorBannerActions}>
          <span className={styles.status} role="status" aria-live="polite">
            {status ?? tx("explore.status.ready", { count: items.length })}
          </span>
          <Button
            variant="secondary"
            size="sm"
            className={styles.secondaryAction}
            disabled={pendingRequestId !== null}
            title={tx("action.revertHint")}
            onClick={() => {
              const requestId = nextRequestId();
              setPendingRequestId(requestId);
              setPendingThemeName(null);
              postRevertThemeToVsCode(requestId);
              setStatus(tx("status.reverting"));
            }}
          >
            {tx("action.revert")}
          </Button>
        </div>
      </div>
      <div className={styles.exploreList}>
        {items.map((item) => {
          const palette = recipeToPalette(item.recipe);
          const themeName = item.recipe.name ?? "Huefy Theme";
          return (
            <article
              key={item.id ?? `${themeName}-${item.recipe.seed}`}
              className={styles.themeRow}
            >
              <div className={styles.themeName}>
                <strong>{themeName}</strong>
                <span>{tx("explore.meta", { hue: item.recipe.hue, handle: item.handle })}</span>
                <span className={styles.themeSwatches} aria-hidden="true">
                  {[palette.background, palette.keyword, palette.string, palette.function].map(
                    (color, index) => (
                      <span
                        key={`${item.recipe.seed}-${color}-${index}`}
                        className={styles.exploreSwatchDot}
                        style={{ "--swatch-color": color } as CSSProperties}
                      />
                    ),
                  )}
                </span>
              </div>
              <Button
                variant="secondary"
                size="sm"
                className={styles.secondaryAction}
                disabled={pendingRequestId !== null}
                aria-label={
                  pendingRequestId && pendingThemeName === themeName
                    ? tx("explore.status.applying", { name: themeName })
                    : tx("a11y.applyPackTheme", { name: themeName })
                }
                onClick={() => {
                  const requestId = nextRequestId();
                  setPendingRequestId(requestId);
                  setPendingThemeName(themeName);
                  applyThemeToVsCodeHost(makeTheme(item.recipe), requestId, { colorsOnly: true });
                  setStatus(tx("explore.status.applying", { name: themeName }));
                }}
              >
                {pendingRequestId ? tx("explore.action.applying") : tx("explore.action.apply")}
              </Button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
