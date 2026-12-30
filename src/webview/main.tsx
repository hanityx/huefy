import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@/baseStyles";
import { WebviewShell } from "@/extension/WebviewShell";
import { applyDocumentLocale, loadDisplayLocale } from "@/shared/infra/storage";
import { translate } from "@/shared/model/i18n";
import { ErrorBoundary } from "@/shared/ui";

const locale = loadDisplayLocale();
applyDocumentLocale(locale);
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary
      title={translate(locale, "errorBoundary.routeTitle")}
      message={translate(locale, "errorBoundary.retryView")}
      actionLabel={translate(locale, "feed.retry")}
      onReset={() => applyDocumentLocale(locale)}
    >
      <WebviewShell />
    </ErrorBoundary>
  </StrictMode>,
);
