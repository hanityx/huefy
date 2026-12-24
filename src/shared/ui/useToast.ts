import { useCallback, useEffect, useRef, useState } from "react";

export type ToastState = {
  message: string;
  visible: boolean;
};

export const useToast = (durationMs = 2600) => {
  const [toast, setToast] = useState<ToastState>({
    message: "",
    visible: false,
  });
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback(
    (message: string) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }

      setToast({ message, visible: true });
      toastTimerRef.current = window.setTimeout(() => {
        setToast({ message: "", visible: false });
        toastTimerRef.current = null;
      }, durationMs);
    },
    [durationMs],
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  return {
    toast,
    showToast,
  };
};
