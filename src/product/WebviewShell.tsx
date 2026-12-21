import { useCallback, useEffect, useRef, useState } from "react";
import { ExtensionExplore } from "@/product/ExtensionExplore";
import { ExtensionStudio } from "@/product/ExtensionStudio";
import {
  postRecipeConsumedToVsCode,
  postWebviewReadyToVsCode,
  subscribeToLoadRecipeMessages,
} from "@/shared/infra/vscodeBridge";
import { BrandMark, Button, ErrorBoundary } from "@/shared/ui";
import styles from "./WebviewShell.module.css";

import {
  loadExtensionStudioLocale,
  translateExtensionStudio,
  type ExtensionStudioCopyKey,
} from "@/product/extensionStudioCopy";

type WebviewView = "create" | "explore";
type PendingDeeplinkRecipe = {
  sequence: number;
  commandId: string;
  hostCommandId?: string;
  recipe: string;
};

const VIEW_META: Record<
  WebviewView,
  { label: ExtensionStudioCopyKey; description: ExtensionStudioCopyKey }
> = {
  create: {
    label: "nav.studio",
    description: "nav.stageApply",
  },
  explore: {
    label: "nav.packs",
    description: "explore.title",
  },
};

export function WebviewShell() {
  // VS Code webview ALWAYS opens Studio directly (never Feed).
  const [view, setView] = useState<WebviewView>("create");
  const [disconnected, setDisconnected] = useState(false);
  const [studioResetKey, setStudioResetKey] = useState(0);
  const [exploreResetKey, setExploreResetKey] = useState(0);
  const [deeplinkRecipe, setDeeplinkRecipe] = useState<PendingDeeplinkRecipe | null>(null);
  const consumedRecipeCommandsRef = useRef<Set<string>>(new Set());
  const localRecipeSeqRef = useRef(0);
  const [locale] = useState(loadExtensionStudioLocale);
  const tx = (key: ExtensionStudioCopyKey) => translateExtensionStudio(locale, key);
  const active = VIEW_META[view];

  const handleConsumeDeeplinkRecipe = useCallback((commandId: string, hostCommandId?: string) => {
    consumedRecipeCommandsRef.current.add(commandId);
    if (hostCommandId) {
      postRecipeConsumedToVsCode(hostCommandId);
    }
    setDeeplinkRecipe((current) => (current?.commandId === commandId ? null : current));
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeToLoadRecipeMessages((message) => {
      const resolvedCommandId = message.commandId ?? `local-recipe-${++localRecipeSeqRef.current}`;
      if (consumedRecipeCommandsRef.current.has(resolvedCommandId)) {
        if (message.commandId) {
          postRecipeConsumedToVsCode(message.commandId);
        }
        return;
      }
      setView("create");
      setDeeplinkRecipe((current) => {
        if (current?.commandId === resolvedCommandId) {
          return current;
        }
        return {
          sequence: (current?.sequence ?? 0) + 1,
          commandId: resolvedCommandId,
          ...(message.commandId ? { hostCommandId: message.commandId } : {}),
          recipe: message.recipe,
        };
      });
    });

    // The previous panel can stay clickable for several seconds during host restart.
    // Only arm this after a real handshake and retain the draft while disconnected.
    let timeout: number | undefined;
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type !== "host-alive") return;
      setDisconnected(false);
      window.clearTimeout(timeout);
      timeout = window.setTimeout(() => setDisconnected(true), 2500);
    };
    window.addEventListener("message", onMessage);
    postWebviewReadyToVsCode();
    return () => {
      unsubscribe();
      window.removeEventListener("message", onMessage);
      window.clearTimeout(timeout);
    };
  }, []);

  const brandNav = (
    <div className={styles.brand}>
      <span className={styles.brandMarkWrap}>
        <BrandMark className={styles.brandMark} size={17} />
        <strong className={styles.title}>Huefy</strong>
      </span>
      <nav className={styles.tabs} aria-label={tx("nav.views")}>
        {(Object.keys(VIEW_META) as WebviewView[]).map((key) => (
          <Button
            key={key}
            variant="ghost"
            size="sm"
            className={`${styles.tab} ${view === key ? styles.tabActive : ""}`}
            aria-current={view === key ? "page" : undefined}
            onClick={() => setView(key)}
          >
            {tx(VIEW_META[key].label)}
          </Button>
        ))}
      </nav>
    </div>
  );

  return (
    <div className={styles.shell} data-route="webview-shell" lang={locale}>
      {disconnected ? (
        <div role="status" className={styles.disconnected}>
          {tx("state.draftCheckingHost")}
        </div>
      ) : null}
      {view === "explore" ? (
        <header inert={disconnected} className={styles.chrome} aria-label={tx("nav.panel")}>
          <div className={styles.chromeInner}>{brandNav}</div>
        </header>
      ) : null}

      <main inert={disconnected} className={styles.stage} aria-label={tx(active.description)}>
        {/* Keep Studio mounted across Packs switch so draft + variants persist and live pauses cleanly */}
        <section
          className={`${styles.surface} ${view !== "create" ? styles.surfaceHidden : ""}`}
          aria-hidden={view !== "create" || undefined}
        >
          <ErrorBoundary
            key={`ext-studio-${studioResetKey}`}
            title={tx("errors.studioTitle")}
            message={tx("errors.studioMessage")}
            actionLabel={tx("errors.retryStudio")}
            onReset={() => setStudioResetKey((k) => k + 1)}
          >
            <ExtensionStudio
              isActive={view === "create"}
              deeplinkRecipe={deeplinkRecipe}
              onConsumeDeeplinkRecipe={handleConsumeDeeplinkRecipe}
              headerBrandSlot={brandNav}
            />
          </ErrorBoundary>
        </section>
        {view === "explore" ? (
          <section className={styles.surface}>
            <ErrorBoundary
              key={`ext-explore-${exploreResetKey}`}
              title={tx("errors.packsTitle")}
              message={tx("errors.packsMessage")}
              actionLabel={tx("errors.retryPacks")}
              onReset={() => setExploreResetKey((k) => k + 1)}
            >
              <ExtensionExplore />
            </ErrorBoundary>
          </section>
        ) : null}
      </main>
    </div>
  );
}
