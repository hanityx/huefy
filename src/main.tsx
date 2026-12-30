import { scheduleSentryInitialization } from "@/instrument";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@/baseStyles";
import { LandingRoot } from "@/app/LandingRoot";
import { ServerStateProvider } from "@/features/gallery/serverStateQueries";
import { applyDocumentLocale, loadDisplayLocale } from "@/shared/infra/storage";
import { isGithubAuthEnabled } from "@/shared/infra/supabaseConfig";

const boot = async () => {
  // Exchange PKCE callback only when GitHub OAuth is enabled (disabled by default in v1).
  if (isGithubAuthEnabled()) {
    const { consumeAuthRedirect } = await import("@/shared/infra/supabaseAuth");
    await consumeAuthRedirect();
  }
  applyDocumentLocale(loadDisplayLocale());

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <ServerStateProvider>
        <LandingRoot />
      </ServerStateProvider>
    </StrictMode>,
  );
  scheduleSentryInitialization();
};

void boot();
