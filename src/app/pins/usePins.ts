import { withPaletteBase, withoutPortableSource } from "@/shared/model/models";
import {
  useCallback,
  useEffect,
  useRef,
  useReducer,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { MessageKey } from "@/shared/model/i18n";
import type { Theme } from "@/shared/model/models";
import type { ThemeMutationInput } from "@/app/history/history";
import { planPinApply, toPinLabelParams } from "@/app/pins/pinPlans";
import {
  appendStoredPin,
  loadPins,
  PIN_DELETE_TOMBSTONE_PREFIX,
  PIN_ITEM_KEY_PREFIX,
  PINS_STORAGE_EVENT_KEY,
  removeStoredPin,
} from "@/shared/infra/storage";

type Translator = (key: MessageKey, params?: Record<string, string | number>) => string;

type UsePinsParams = {
  theme: Theme;
  pins: Theme[];
  setPins: Dispatch<SetStateAction<Theme[]>>;
  pushHistory: (next: ThemeMutationInput) => void;
  setStatus: Dispatch<SetStateAction<string>>;
  showToast: (message: string) => void;
  t: Translator;
};

export const usePins = ({
  theme,
  pins,
  setPins,
  pushHistory,
  setStatus,
  showToast,
  t,
}: UsePinsParams) => {
  const pinsRef = useRef(pins);
  // Selecting the same pin again still replaces the whole shared draft.
  const [pinApplication, markPinApplied] = useReducer((count: number) => count + 1, 0);

  useEffect(() => {
    pinsRef.current = pins;
  }, [pins]);

  const commitPins = useCallback(
    (nextPins: Theme[]) => {
      pinsRef.current = nextPins;
      setPins(nextPins);
    },
    [setPins],
  );

  // Sync pin additions/removals from sibling Studio tabs via storage events.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onStorage = (event: StorageEvent) => {
      if (
        event.key !== null &&
        event.key !== PINS_STORAGE_EVENT_KEY &&
        !event.key.startsWith(PIN_ITEM_KEY_PREFIX) &&
        !event.key.startsWith(PIN_DELETE_TOMBSTONE_PREFIX)
      ) {
        return;
      }
      commitPins(loadPins());
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("storage", onStorage);
    };
  }, [commitPins]);

  const pinCurrent = useCallback(() => {
    const result = appendStoredPin(withoutPortableSource(theme));
    if (result.kind === "limit") {
      commitPins(result.pins);
      showToast(t("toast.pinLimit"));
      return;
    }
    if (!result.ok || result.kind === "error") {
      commitPins(result.pins);
      showToast(t("studio.storageSaveFailed"));
      return;
    }
    commitPins(result.pins);
    showToast(t("toast.pinnedCurrent"));
  }, [commitPins, showToast, t, theme]);

  const applyPin = useCallback(
    (index: number) => {
      const plan = planPinApply(pinsRef.current, index);
      if (!plan) return;
      const pin = plan.nextTheme;
      markPinApplied();
      pushHistory(pin.meta.paletteBase ? pin : withPaletteBase(pin));
      setStatus(t("status.appliedPin", plan.labelParams));
      showToast(t("status.appliedPin", plan.labelParams));
    },
    [pushHistory, setStatus, showToast, t],
  );

  const removePin = useCallback(
    (index: number) => {
      const target = pinsRef.current[index];
      if (!target) return;
      const result = removeStoredPin(target, index);
      commitPins(result.pins);
      if (!result.ok) {
        showToast(t("studio.storageSaveFailed"));
        return;
      }
      if (!result.removed) return;
      const labelParams = toPinLabelParams(index);
      setStatus(t("status.removedPin", labelParams));
      showToast(t("toast.removedPin", labelParams));
    },
    [commitPins, setStatus, showToast, t],
  );

  return {
    pinApplication,
    pinCurrent,
    applyPin,
    removePin,
  };
};
