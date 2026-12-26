import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, TextField } from "@/shared/ui";
import {
  buildFeedHref,
  buildThemeHref,
  PRODUCT_ROUTE_CHANGE_EVENT,
} from "@/shared/infra/productRoute";
import {
  canRetry,
  pendingPublications,
  publicationStorage,
  type PendingPublication,
} from "@/shared/infra/pendingPublications";
import {
  publishThemeAnon,
  PublishApiError,
  type PublishErrorCode,
} from "@/shared/infra/supabaseFeed";
import type { ThemeRecipe } from "@/shared/domain/themeRecipe";
import type { MessageKey } from "@/shared/model/i18n";
import type { ColorComposerProps } from "./composer/ColorComposer.types";
import { composerClass } from "./composer/colorComposerStyles";

const ANON_HANDLE_STORAGE_KEY = "huefy:anon-handle:v1";

const sanitizeEnglishTitleInput = (raw: string): string =>
  raw.replace(/[^A-Za-z0-9 .+-]/g, "").slice(0, 32);

const sanitizeEnglishHandleInput = (raw: string): string =>
  raw
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "")
    .slice(0, 24);

const loadSavedAnonHandle = (): string => {
  if (typeof window === "undefined") return "";
  try {
    return sanitizeEnglishHandleInput(window.localStorage.getItem(ANON_HANDLE_STORAGE_KEY) ?? "");
  } catch {
    return "";
  }
};

const saveAnonHandle = (handle: string): void => {
  if (typeof window === "undefined") return;
  try {
    if (!handle) {
      window.localStorage.removeItem(ANON_HANDLE_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(ANON_HANDLE_STORAGE_KEY, handle);
  } catch {
    /* ignore */
  }
};

const messages: Record<PublishErrorCode, MessageKey> = {
  invalid_title: "publish.errorInvalidTitle",
  title_not_allowed: "publish.errorTitleNotAllowed",
  invalid_handle: "publish.errorInvalidHandle",
  handle_not_allowed: "publish.errorHandleNotAllowed",
  handle_reserved: "publish.errorHandleReserved",
  rate_limited: "publish.errorRateLimited",
  publish_disabled: "publish.errorDisabled",
  publication_removed: "publish.removed",
  unconfirmed: "publish.unconfirmed",
  storage_unavailable: "publish.errorStorageUnavailable",
  expired: "publish.expired",
  failed: "composer.publishFailed",
};

type PublishDialogProps = {
  t: ColorComposerProps["t"];
  recipe: ThemeRecipe;
  suggestedName?: string;
  onClose: () => void;
};

export function PublishDialog({ t, recipe, suggestedName, onClose }: PublishDialogProps) {
  const [publishTitleInput, setPublishTitleInput] = useState(() => {
    const title = sanitizeEnglishTitleInput(suggestedName?.trim() ?? "").trim();
    return title.length >= 2 ? title : "";
  });
  const [publishHandleInput, setPublishHandleInput] = useState(loadSavedAnonHandle);
  const [publishSubmitting, setPublishSubmitting] = useState(false);
  const [publishError, setPublishError] = useState<PublishErrorCode | null>(null);
  const [initialStorage] = useState(publicationStorage);
  const [storage, setStorage] = useState(initialStorage);
  const [pending, setPending] = useState(pendingPublications);
  const publishStorageBlocked = storage === "none" || publishError === "storage_unavailable";
  const publishDialogRef = useRef<HTMLDivElement | null>(null);
  const intent = useRef(new Map<string, string>());

  useEffect(() => {
    publishDialogRef.current?.querySelector<HTMLInputElement>("input")?.focus();
    const recheck = () => {
      const available = publicationStorage();
      // Returning from another tab must not weaken an already open form.
      setStorage(initialStorage === "local" && available === "session" ? "none" : available);
      setPending(pendingPublications());
      setPublishError((error) => (error === "storage_unavailable" ? null : error));
    };
    window.addEventListener("focus", recheck);
    return () => window.removeEventListener("focus", recheck);
  }, [initialStorage]);

  const submitAnonPublish = async (retry?: PendingPublication) => {
    if (publishSubmitting || (!retry && publishStorageBlocked)) return;
    const trimmed = sanitizeEnglishTitleInput(publishTitleInput).replace(/\s+/g, " ").trim();
    const cleanedHandle = sanitizeEnglishHandleInput(publishHandleInput);
    if (
      !retry &&
      (trimmed.length < 2 ||
        trimmed.length > 32 ||
        !/^[A-Za-z0-9 .+-]+$/.test(trimmed) ||
        !/[A-Za-z]/.test(trimmed))
    ) {
      setPublishError("invalid_title");
      return;
    }
    if (
      !retry &&
      cleanedHandle.length > 0 &&
      (!/^[a-z0-9][a-z0-9._-]{0,22}[a-z0-9]$/.test(cleanedHandle) || cleanedHandle.includes(".."))
    ) {
      setPublishError("invalid_handle");
      return;
    }
    setPublishSubmitting(true);
    setPublishError(null);
    try {
      const result = await publishThemeAnon({
        name: trimmed,
        handle: cleanedHandle,
        recipe,
        parentId: recipe.parentId,
        intent: intent.current,
        sessionOnly: storage === "session",
        retry,
        startNew: publishError === "expired" && !retry,
      });
      saveAnonHandle(retry ? (retry.data.handle ?? "") : cleanedHandle);
      onClose();
      window.history.pushState(null, "", buildThemeHref(result.theme.id));
      window.dispatchEvent(new Event(PRODUCT_ROUTE_CHANGE_EVENT));
      window.scrollTo({ top: 0, behavior: "auto" });
    } catch (error) {
      setPublishError(error instanceof PublishApiError ? error.code : "failed");
      setPending(pendingPublications());
    } finally {
      setPublishSubmitting(false);
    }
  };

  return createPortal(
    <div
      className={composerClass("publish-dialog-backdrop")}
      data-theme={recipe.appearance}
      role="presentation"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !publishSubmitting) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !publishSubmitting) {
          onClose();
        }
      }}
    >
      <div
        ref={publishDialogRef}
        className={composerClass("publish-dialog")}
        role="dialog"
        aria-modal="true"
        aria-labelledby="huefy-publish-dialog-title"
      >
        <h2 id="huefy-publish-dialog-title" className={composerClass("publish-dialog-title")}>
          {t("publish.modalTitle")}
        </h2>
        <form
          className={composerClass("publish-dialog-form")}
          onSubmit={(event) => {
            event.preventDefault();
            void submitAnonPublish();
          }}
        >
          <TextField
            label={t("publish.titleLabel")}
            hint={publishError === "invalid_title" ? undefined : t("publish.errorInvalidTitle")}
            placeholder={t("publish.titlePlaceholder")}
            value={publishTitleInput}
            maxLength={32}
            spellCheck={false}
            autoCapitalize="words"
            disabled={publishSubmitting}
            onBeforeInput={(event) => {
              const data = (event.nativeEvent as InputEvent).data;
              if (
                data &&
                /[^A-Za-z0-9 .+-]/.test(data) &&
                sanitizeEnglishTitleInput(data).trim().length === 0
              ) {
                event.preventDefault();
              }
            }}
            onChange={(event) => {
              setPublishTitleInput(sanitizeEnglishTitleInput(event.currentTarget.value));
              setPublishError(null);
            }}
            onCompositionEnd={(event) => {
              setPublishTitleInput(sanitizeEnglishTitleInput(event.currentTarget.value));
            }}
          />
          <TextField
            label={t("publish.handleLabel")}
            placeholder={t("publish.handlePlaceholder")}
            value={publishHandleInput}
            maxLength={24}
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            disabled={publishSubmitting}
            onBeforeInput={(event) => {
              const data = (event.nativeEvent as InputEvent).data;
              if (
                data &&
                /[^A-Za-z0-9._@-]/.test(data) &&
                sanitizeEnglishHandleInput(data).length === 0
              ) {
                event.preventDefault();
              }
            }}
            onChange={(event) => {
              setPublishHandleInput(sanitizeEnglishHandleInput(event.currentTarget.value));
              setPublishError(null);
            }}
            onCompositionEnd={(event) => {
              setPublishHandleInput(sanitizeEnglishHandleInput(event.currentTarget.value));
            }}
          />
          <p className={composerClass("publish-dialog-note")}>
            {t(storage === "session" ? "publish.sessionOnly" : "publish.keepKey")}
          </p>
          {pending.map((item) =>
            canRetry(item) ? (
              <Button
                key={item.requestId}
                type="button"
                variant="secondary"
                size="sm"
                disabled={publishSubmitting}
                onClick={() => void submitAnonPublish(item)}
              >
                {t("publish.retry", { name: item.data.name })}
              </Button>
            ) : (
              <p key={item.requestId} className={composerClass("publish-dialog-note")}>
                {item.data.name}: {t("publish.expired")}
              </p>
            ),
          )}
          {publishStorageBlocked && (
            <p
              role="alert"
              className={composerClass("publish-dialog-error")}
              data-testid="publish-storage-blocked"
            >
              {t("publish.errorStorageUnavailable")}
            </p>
          )}
          {publishError && publishError !== "storage_unavailable" && (
            <p role="alert" className={composerClass("publish-dialog-error")}>
              {t(messages[publishError])}
              {publishError === "expired" && (
                <>
                  {" "}
                  <a href={buildFeedHref()} target="_blank" rel="noopener noreferrer">
                    {t("toolbar.feed")}
                  </a>
                </>
              )}
            </p>
          )}
          <div className={composerClass("publish-dialog-actions")}>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={publishSubmitting}
              onClick={onClose}
            >
              {t("publish.cancel")}
            </Button>
            <Button
              type="submit"
              size="sm"
              variant="primary"
              disabled={publishSubmitting || publishStorageBlocked}
            >
              {t(
                publishSubmitting
                  ? "publish.submitting"
                  : publishError === "expired"
                    ? "publish.startNew"
                    : "publish.submit",
              )}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
