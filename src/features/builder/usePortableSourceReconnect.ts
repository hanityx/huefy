import { useCallback, useLayoutEffect, useRef, useState } from "react";
import {
  computePortableSourceId,
  getPortableSourceMeta,
  parsePortableThemeCandidate,
  type BuilderThemeImportError,
} from "./builderThemeImport";
import type { PortableSourceEditor } from "./BuilderPanel.types";

type Candidate = { document: Record<string, unknown>; label: string; id: string };
type Feedback = { error: BuilderThemeImportError } | { candidate: Candidate } | null;

/** Desktop and mobile reconnect controls share one latest choice for this Studio. */
export function usePortableSourceReconnect(source?: PortableSourceEditor) {
  const [feedback, setFeedback] = useState<Feedback>(null);
  const sequence = useRef(0);
  const ownerOfChoice = useRef<string | null>(null);
  const expectedId = source && getPortableSourceMeta(source)?.expectedId;
  const available = Boolean(
    source?.active && source.resumeUnavailable && !source.baselineUnavailable,
  );

  // A pending read must not revive feedback or attach a document to another draft.
  const resetKey = `${available}:${expectedId ?? ""}`;
  const [feedbackKey, setFeedbackKey] = useState(resetKey);
  if (feedbackKey !== resetKey) {
    setFeedbackKey(resetKey);
    setFeedback(null);
  }
  useLayoutEffect(
    () => () => {
      sequence.current += 1;
      ownerOfChoice.current = null;
    },
    [available, expectedId],
  );

  const abandon = useCallback((owner: string) => {
    if (ownerOfChoice.current !== owner) return;
    ownerOfChoice.current = null;
    sequence.current += 1;
    setFeedback(null);
  }, []);

  const selectFile = async (file: File | null, owner: string) => {
    if (!file || !available || !source) return;
    const choice = ++sequence.current;
    ownerOfChoice.current = owner;
    const current = () => choice === sequence.current;
    setFeedback(null);
    try {
      const raw = await file.text();
      if (!current()) return;
      const parsed = parsePortableThemeCandidate(raw, file.name.replace(/\.jsonc?$/i, ""));
      if (!parsed.ok) {
        setFeedback({ error: parsed.error });
        return;
      }
      const digest = globalThis.crypto?.subtle;
      if (!digest) {
        setFeedback({ error: "studio.importJsonError" });
        return;
      }
      const id = await computePortableSourceId(parsed.document, parsed.label, digest);
      if (!current()) return;
      if (expectedId && id !== expectedId) {
        setFeedback({ candidate: { document: parsed.document, label: parsed.label, id } });
      } else if (!source.importOriginal(parsed.document, parsed.label, id)) {
        setFeedback({ error: "studio.portableBaselineUnavailable" });
      }
    } catch {
      if (current()) setFeedback({ error: "studio.importJsonError" });
    }
  };

  const dismiss = () => {
    ownerOfChoice.current = null;
    sequence.current += 1;
    setFeedback(null);
  };
  const importAsNew = () => {
    if (!source || !available || !feedback || !("candidate" in feedback)) return;
    const { document, label, id } = feedback.candidate;
    dismiss();
    if (!source.importOriginal(document, label, id))
      setFeedback({ error: "studio.portableBaselineUnavailable" });
  };
  return { feedback, selectFile, dismiss, importAsNew, abandon };
}

export type PortableSourceReconnect = ReturnType<typeof usePortableSourceReconnect>;
