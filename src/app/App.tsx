import { useLayoutEffect } from "react";
import { useAppController } from "@/app/controller/useAppController";
import { AppShell } from "@/app/shell/AppShell";
import { applyPageMeta } from "@/features/gallery/pageMeta";
import { readProductRoute } from "@/shared/infra/productRoute";
import { isRunningInVsCodeWebview } from "@/shared/infra/vscodeBridge";
import { DEFAULT_SITE_URL, getSeoLocaleMeta } from "@/shared/model/seoMeta";

function App() {
  const controller = useAppController();
  const locale = controller?.toolbarProps?.locale ?? "en";
  const routeLocale = readProductRoute().locale;

  useLayoutEffect(() => {
    if (isRunningInVsCodeWebview()) return;
    const seo = getSeoLocaleMeta(locale);
    const canonicalPath = routeLocale ? `/${seo.slug}/studio` : "/studio";
    applyPageMeta({
      title: seo.studio.title,
      description: seo.studio.description,
      canonicalUrl: `${DEFAULT_SITE_URL}${canonicalPath}`,
      ogImage: `${DEFAULT_SITE_URL}${seo.ogImage}`,
      ogLocale: seo.ogLocale,
    });
  }, [locale, routeLocale]);

  // Buffer cold-first `huefy:open-dock` clicks fired from the eager toolbar
  // before lazy-loaded BuilderPanel mounts its dock listener, then replay once.
  useLayoutEffect(() => {
    if (typeof window === "undefined") return;
    let dockReady = false;
    let pendingDetail: unknown = null;

    const onOpenDock = (event: Event) => {
      if (dockReady) return;
      pendingDetail = (event as CustomEvent).detail;
    };

    const onDockReady = () => {
      dockReady = true;
      if (pendingDetail === null) return;
      const detail = pendingDetail;
      pendingDetail = null;
      window.dispatchEvent(new CustomEvent("huefy:open-dock", { detail }));
    };

    const onDockUnmounted = () => {
      dockReady = false;
    };

    window.addEventListener("huefy:open-dock", onOpenDock);
    window.addEventListener("huefy:dock-ready", onDockReady);
    window.addEventListener("huefy:dock-unmounted", onDockUnmounted);
    return () => {
      pendingDetail = null;
      window.removeEventListener("huefy:open-dock", onOpenDock);
      window.removeEventListener("huefy:dock-ready", onDockReady);
      window.removeEventListener("huefy:dock-unmounted", onDockUnmounted);
    };
  }, []);

  return <AppShell {...controller} />;
}

export default App;
