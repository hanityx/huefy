import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "@/shared/ui/useToast";
import type { ThemeRecipe } from "@/shared/domain/themeRecipe";
import { publishTheme, supabaseConfigured } from "@/shared/infra/supabaseFeed";
import { isGithubAuthEnabled } from "@/shared/infra/supabaseConfig";
import {
  consumeVerifiedAuthCallback,
  isSignedIn,
  signInWithGitHub,
} from "@/shared/infra/supabaseAuth";
import { Toast } from "@/shared/ui";
import type { ColorComposerProps } from "./composer/ColorComposer.types";
import {
  savePendingPublishRecipe,
  takePendingPublishRecipe,
} from "./composer/ColorComposerPublishIntent";
import { composerClass } from "./composer/colorComposerStyles";
import { PublishDialog } from "./PublishDialog";

export function useStudioPublish(t: ColorComposerProps["t"], suggestedName?: string) {
  const publishRef = useRef<() => void>(null);
  const [publication, setPublication] = useState<ThemeRecipe | null>(null);
  const { toast, showToast } = useToast(3500);
  const signedIn = isGithubAuthEnabled() && isSignedIn();

  const submit = useCallback(
    async (recipe: ThemeRecipe) => {
      try {
        await publishTheme({
          handle: "",
          name: recipe.name ?? "Untitled",
          recipe,
          parentId: recipe.parentId ?? null,
        });
        showToast(t("composer.publishSuccess"));
      } catch {
        showToast(t("composer.publishFailed"));
      }
    },
    [showToast, t],
  );

  useEffect(() => {
    if (!supabaseConfigured || !signedIn || !consumeVerifiedAuthCallback()) return;
    const pending = takePendingPublishRecipe();
    if (pending) void submit(pending);
  }, [signedIn, submit]);

  const open = async (recipe: ThemeRecipe) => {
    if (!isGithubAuthEnabled()) return setPublication(recipe);
    if (isSignedIn()) return submit(recipe);
    savePendingPublishRecipe(recipe);
    try {
      await signInWithGitHub(window.location.href);
    } catch {
      takePendingPublishRecipe();
      showToast(t("composer.publishFailed"));
    }
  };

  const label = t(
    isGithubAuthEnabled() && !signedIn ? "composer.publishAuthAria" : "composer.publishToFeed",
  );
  return {
    publishRef,
    publish: supabaseConfigured ? { open, label } : undefined,
    publicationUI: (
      <>
        {publication && (
          <PublishDialog
            recipe={publication}
            suggestedName={suggestedName}
            t={t}
            onClose={() => setPublication(null)}
          />
        )}
        <Toast {...toast} className={composerClass("color-composer-toast")} />
      </>
    ),
  };
}
