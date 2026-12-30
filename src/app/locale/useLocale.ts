import { useEffect, useState } from "react";
import type { Locale } from "@/shared/model/i18n";
import { applyDocumentLocale, loadLocale, saveLocale } from "@/shared/infra/storage";
import {
  PRODUCT_ROUTE_CHANGE_EVENT,
  parseLocalePrefixFromPathname,
  replaceLocaleInPathname,
} from "@/shared/infra/productRoute";

export const useLocale = () => {
  const [locale, setLocaleState] = useState<Locale>(() => {
    const loaded = loadLocale();
    applyDocumentLocale(loaded);
    return loaded;
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncFromLocation = () => {
      const urlLocale = parseLocalePrefixFromPathname(window.location.pathname);
      if (!urlLocale) return;
      setLocaleState((current) => {
        if (current === urlLocale) return current;
        applyDocumentLocale(urlLocale);
        return urlLocale;
      });
    };
    window.addEventListener("popstate", syncFromLocation);
    window.addEventListener(PRODUCT_ROUTE_CHANGE_EVENT, syncFromLocation);
    return () => {
      window.removeEventListener("popstate", syncFromLocation);
      window.removeEventListener(PRODUCT_ROUTE_CHANGE_EVENT, syncFromLocation);
    };
  }, []);

  return {
    locale,
    setLocale: (nextLocale: Locale) => {
      setLocaleState(nextLocale);
      applyDocumentLocale(nextLocale);
      saveLocale(nextLocale);
      if (typeof window !== "undefined" && typeof window.location?.pathname === "string") {
        const currentLocale = parseLocalePrefixFromPathname(window.location.pathname);
        if (currentLocale) {
          const nextPath = replaceLocaleInPathname(window.location.pathname, nextLocale);
          if (
            nextPath !== window.location.pathname &&
            typeof window.history?.replaceState === "function"
          ) {
            const suffix = `${window.location.search ?? ""}${window.location.hash ?? ""}`;
            window.history.replaceState(null, "", `${nextPath}${suffix}`);
            window.dispatchEvent(new Event(PRODUCT_ROUTE_CHANGE_EVENT));
          }
        }
      }
    },
  };
};
