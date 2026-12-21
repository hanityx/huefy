import { useState, type ReactNode } from "react";
import { ColorInputField } from "@/shared/ui/ColorInputField";

const SIX_DIGIT_HEX_PATTERN = /^#?[0-9a-fA-F]{6}$/;

const normalizeSixDigitHex = (raw: string): string | null => {
  const trimmed = raw.trim();
  if (!SIX_DIGIT_HEX_PATTERN.test(trimmed)) return null;
  const bare = trimmed.startsWith("#") ? trimmed.slice(1) : trimmed;
  return `#${bare.toLowerCase()}`;
};

const isSameHexValue = (left: string, right: string): boolean => {
  const a = normalizeSixDigitHex(left);
  const b = normalizeSixDigitHex(right);
  return a !== null && b !== null && a === b;
};

export type FineTuneHexFieldProps = {
  label: string;
  color: string;
  /** When set, commit valid text only on Enter/blur; explain invalid formats in place. */
  hexValidationMessage?: string;
  hexAriaLabel?: string;
  pickerAriaLabel?: string;
  middleSlot?: ReactNode;
  onCommitColor: (nextHex: string) => void;
  className?: string;
  controlsClassName?: string;
  colorClassName?: string;
  hexClassName?: string;
  labelClassName?: string;
};

export function FineTuneHexField({
  label,
  color,
  hexValidationMessage,
  hexAriaLabel,
  pickerAriaLabel,
  middleSlot,
  onCommitColor,
  className,
  controlsClassName,
  colorClassName,
  hexClassName,
  labelClassName,
}: FineTuneHexFieldProps) {
  const canonicalUpper = color.toUpperCase();
  const [prevCanonical, setPrevCanonical] = useState(canonicalUpper);
  const [draft, setDraft] = useState(canonicalUpper);
  const [invalid, setInvalid] = useState(false);

  if (prevCanonical !== canonicalUpper) {
    setPrevCanonical(canonicalUpper);
    setDraft(canonicalUpper);
    setInvalid(false);
  }

  const commitIfValidAndChanged = (candidate: string, normalizeOnExit: boolean) => {
    const normalized = normalizeSixDigitHex(candidate);
    if (!normalized) {
      if (normalizeOnExit) {
        if (hexValidationMessage) setInvalid(true);
        else setDraft(canonicalUpper);
      }
      return;
    }
    setInvalid(false);
    if (isSameHexValue(normalized, color)) {
      if (normalizeOnExit) {
        setDraft(canonicalUpper);
      }
      return;
    }
    onCommitColor(normalized);
  };

  return (
    <ColorInputField
      label={label}
      color={color}
      hexValue={draft}
      hexError={invalid ? hexValidationMessage : undefined}
      ariaLabel={label}
      hexAriaLabel={hexAriaLabel}
      pickerAriaLabel={pickerAriaLabel}
      middleSlot={middleSlot}
      className={className}
      controlsClassName={controlsClassName}
      colorClassName={colorClassName}
      hexClassName={hexClassName}
      labelClassName={labelClassName}
      onColorChange={(next) => {
        const normalized = normalizeSixDigitHex(next);
        if (!normalized) return;
        if (hexValidationMessage) {
          setInvalid(false);
          setDraft(normalized.toUpperCase());
        }
        if (isSameHexValue(normalized, color)) return;
        setDraft(normalized.toUpperCase());
        onCommitColor(normalized);
      }}
      onHexChange={(next) => {
        setDraft(next);
        if (hexValidationMessage) {
          setInvalid(false);
          return;
        }
        const trimmed = next.trim();
        if (trimmed.startsWith("#") && trimmed.length === 7) {
          commitIfValidAndChanged(trimmed, false);
        }
      }}
      onHexBlur={() => {
        commitIfValidAndChanged(draft, true);
      }}
      onHexKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commitIfValidAndChanged(draft, true);
          return;
        }
        if (event.key === "Escape") {
          if (draft.toUpperCase() !== canonicalUpper) {
            event.preventDefault();
            event.stopPropagation();
            setDraft(canonicalUpper);
            setInvalid(false);
          }
        }
      }}
    />
  );
}
