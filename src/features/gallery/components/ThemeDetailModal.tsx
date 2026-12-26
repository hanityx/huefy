import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { encodeRecipeParam, recipeToPalette } from "@/shared/domain/themeRecipe";
import { deleteThemeAnon } from "@/shared/infra/supabaseFeed";
import { getAnonDeleteToken, hasAnonDeleteToken } from "@/shared/infra/anonDeleteTokens";
import type { Locale } from "@/shared/model/i18n";
import { Button, PreviewFrame } from "@/shared/ui";
import type { FeedItem } from "@/features/gallery/feedSamples";
import {
  buildProfileHref,
  buildStudioHref,
  navigateProductHref,
} from "@/shared/infra/productRoute";
import { HeartIcon, RemixIcon } from "./FeedActionIcons";
import { resolveCodeSpecimen } from "./feedCodeSpecimens";
import { defaultProductTranslator, moodLabel, type ProductTranslator } from "./feedProductText";
import styles from "./ThemeDetailModal.module.css";

const FOCUSABLE_SELECTOR =
  "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";

function useModalFocusTrap(dialogRef: RefObject<HTMLDivElement | null>, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const prevFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const tabbable = (root: HTMLElement) =>
      Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) =>
          el.tabIndex >= 0 &&
          el.getClientRects().length > 0 &&
          getComputedStyle(el).visibility !== "hidden",
      );
    const panel = dialogRef.current;
    if (panel) (tabbable(panel)[0] ?? panel).focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        return onCloseRef.current();
      }
      const root = dialogRef.current;
      if (event.key !== "Tab" || !root) return;
      const focusables = tabbable(root);
      event.preventDefault();
      if (!focusables.length) return root.focus();
      const cur =
        document.activeElement instanceof HTMLElement
          ? focusables.indexOf(document.activeElement)
          : -1;
      const base = cur === -1 ? (event.shiftKey ? 0 : -1) : cur;
      const next = (base + (event.shiftKey ? -1 : 1) + focusables.length) % focusables.length;
      focusables[next].focus();
    };

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown, true);
      if (prevFocused && document.contains(prevFocused)) prevFocused.focus();
    };
  }, [dialogRef]);
}

export type ThemeDetailModalProps = {
  item: FeedItem;
  liked: boolean;
  displayLikes: number;
  interactive: boolean;
  webview?: boolean;
  onClose: () => void;
  onToggleLike: (id?: string) => void;
  onInstall: (id?: string) => void;
  onApply?: (recipeParam: string, id?: string) => boolean | void;
  onDeleted?: (themeId: string) => void;
  t?: ProductTranslator;
  locale?: Locale;
};

function ThemeDetailModalFooter(props: ThemeDetailModalProps & { themeName: string }) {
  const {
    item,
    liked,
    interactive,
    webview = false,
    t = defaultProductTranslator,
    locale = "en",
    themeName,
  } = props;
  const [deletePhase, setDeletePhase] = useState<"idle" | "confirm" | "deleting">("idle");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const themeId = item.recipe.id;
  const recipeParam = encodeRecipeParam(item.recipe);
  const studioHref = buildStudioHref(recipeParam);
  const canDelete = Boolean(!webview && interactive && themeId && hasAnonDeleteToken(themeId));

  const handleDelete = async () => {
    if (!themeId || deletePhase === "deleting") return;
    if (deletePhase === "idle") {
      setDeletePhase("confirm");
      setDeleteError(null);
      return;
    }
    const token = getAnonDeleteToken(themeId);
    if (!token) return setDeletePhase("idle");
    setDeletePhase("deleting");
    setDeleteError(null);
    try {
      await deleteThemeAnon(themeId, token);
      props.onDeleted?.(themeId);
      props.onClose();
    } catch {
      setDeleteError(t("themeDetail.deleteFailed"));
    } finally {
      setDeletePhase("idle");
    }
  };

  const deleteLabel = t(
    deletePhase === "deleting"
      ? "themeDetail.deleting"
      : deletePhase === "confirm"
        ? "themeDetail.deleteConfirm"
        : "themeDetail.delete",
  );

  return (
    <footer className={styles.modalFooter}>
      {canDelete && (
        <Button
          type="button"
          variant="ghost"
          tone="danger"
          className={styles.modalActionBtn}
          disabled={deletePhase === "deleting"}
          onClick={() => void handleDelete()}
        >
          {deleteLabel}
        </Button>
      )}
      {deleteError && (
        <span role="alert" className={styles.deleteError}>
          {deleteError}
        </span>
      )}
      <Button
        type="button"
        variant="secondary"
        tone={liked ? "danger" : "neutral"}
        className={styles.modalActionBtn}
        onClick={() => interactive && props.onToggleLike(themeId)}
        disabled={!interactive}
        aria-pressed={liked}
      >
        <HeartIcon filled={liked} className={styles.actionIcon} />
        <span>{t("feed.like")}</span>
        <span className={styles.actionCount}>{props.displayLikes.toLocaleString(locale)}</span>
      </Button>
      {webview ? (
        <Button
          type="button"
          variant="primary"
          className={styles.modalActionBtn}
          aria-label={t("feed.applyAria", { theme: themeName })}
          onClick={() => {
            props.onApply?.(recipeParam, themeId);
            props.onInstall(themeId);
          }}
        >
          {t("feed.apply")}
        </Button>
      ) : (
        <Button
          href={studioHref}
          variant="primary"
          className={styles.modalActionBtn}
          aria-label={`${t("feed.remix")}: ${themeName}`}
          onClick={(event) => {
            if (navigateProductHref(event, studioHref)) props.onInstall(themeId);
          }}
        >
          <RemixIcon className={styles.actionIcon} />
          <span>{t("feed.remix")}</span>
        </Button>
      )}
    </footer>
  );
}

export function ThemeDetailModal(props: ThemeDetailModalProps) {
  const { item, onClose, t = defaultProductTranslator, locale = "en" } = props;
  const p = useMemo(() => recipeToPalette(item.recipe), [item.recipe]);
  const paletteDots = useMemo(() => [p.keyword, p.function, p.string, p.number, p.error], [p]);
  const specimen = resolveCodeSpecimen(item);
  const authorHref = buildProfileHref(item.handle);
  const seedLabel = item.recipe.seed.toString(16).padStart(6, "0").slice(-6).toUpperCase();
  const themeName = item.recipe.name ?? t("feed.untitled");
  const isLightTheme = item.recipe.appearance === "light";
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useModalFocusTrap(dialogRef, onClose);

  return (
    <div
      className={styles.modalBackdrop}
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className={styles.modalPanel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="feed-theme-detail-title"
        tabIndex={-1}
      >
        <header className={styles.modalHeader}>
          <div>
            <h2 id="feed-theme-detail-title" className={styles.modalTitle}>
              {themeName}
            </h2>
            <div className={styles.modalMeta}>
              {item.handle === "community" ? (
                <span>{t("feed.communityAuthor")}</span>
              ) : (
                <a
                  href={authorHref}
                  className={styles.modalAuthorLink}
                  onClick={(event) => navigateProductHref(event, authorHref)}
                >
                  @{item.handle}
                </a>
              )}
              <span>
                {t(isLightTheme ? "composer.appearanceLight" : "composer.appearanceDark")}
              </span>
              <span>{moodLabel(item.recipe.mood, t)}</span>
              <span>H{item.recipe.hue}</span>
              <span>#{seedLabel}</span>
              <span>
                {t("feed.installsCount", { count: item.installs.toLocaleString(locale) })}
              </span>
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className={styles.modalClose}
            aria-label={t("feed.closeDetail")}
            onClick={onClose}
          >
            ×
          </Button>
        </header>
        <div className={styles.modalBody}>
          <PreviewFrame
            palette={p}
            paletteDots={paletteDots}
            isLightTheme={isLightTheme}
            fileName={specimen.fileName}
            size="lg"
            surface="flush"
            className={styles.modalPreview}
            aria-label={t("feed.codePreview", { theme: themeName })}
          >
            {specimen.render(p)}
          </PreviewFrame>
        </div>
        <ThemeDetailModalFooter {...props} themeName={themeName} />
      </div>
    </div>
  );
}
