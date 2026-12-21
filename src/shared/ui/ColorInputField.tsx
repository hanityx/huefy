import { useId, type ReactNode, type KeyboardEvent } from "react";
import { cn } from "@/shared/ui/cn";
import styles from "./ColorInputField.module.css";

export type ColorInputFieldProps = {
  label: ReactNode;
  color: string;
  hexValue: string;
  hexError?: string;
  ariaLabel?: string;
  hexAriaLabel?: string;
  pickerAriaLabel?: string;
  onColorInput?: (color: string) => void;
  onColorChange?: (color: string) => void;
  onColorBlur?: () => void;
  onHexInput?: (value: string) => void;
  onHexChange?: (value: string) => void;
  onHexBlur?: () => void;
  onHexKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  className?: string;
  controlsClassName?: string;
  colorClassName?: string;
  hexClassName?: string;
  labelClassName?: string;
  middleSlot?: ReactNode;
  hexInputMode?: "text" | "numeric";
};

export function ColorInputField({
  label,
  color,
  hexValue,
  hexError,
  ariaLabel,
  hexAriaLabel,
  pickerAriaLabel,
  onColorInput,
  onColorChange,
  onColorBlur,
  onHexInput,
  onHexChange,
  onHexBlur,
  onHexKeyDown,
  className,
  controlsClassName,
  colorClassName,
  hexClassName,
  labelClassName,
  middleSlot,
  hexInputMode = "text",
}: ColorInputFieldProps) {
  const hexErrorId = useId();
  const baseAriaLabel = ariaLabel ?? (typeof label === "string" ? label : undefined);

  return (
    <fieldset className={cn(styles.field, className)}>
      <legend className={cn(styles.label, labelClassName)}>{label}</legend>
      <div className={cn(styles.controls, controlsClassName)}>
        <input
          type="color"
          className={cn(styles.color, colorClassName)}
          value={color}
          aria-label={
            pickerAriaLabel ?? (baseAriaLabel ? `${baseAriaLabel} color picker` : undefined)
          }
          onInput={(event) => onColorInput?.(event.currentTarget.value)}
          onChange={(event) => onColorChange?.(event.currentTarget.value)}
          onBlur={onColorBlur}
        />
        {middleSlot}
        <input
          type="text"
          inputMode={hexInputMode}
          spellCheck={false}
          className={cn(styles.hex, hexClassName)}
          value={hexValue}
          aria-label={hexAriaLabel ?? (baseAriaLabel ? `${baseAriaLabel} HEX value` : undefined)}
          aria-invalid={hexError ? true : undefined}
          aria-describedby={hexError ? hexErrorId : undefined}
          onChange={(event) => {
            onHexInput?.(event.currentTarget.value);
            onHexChange?.(event.currentTarget.value);
          }}
          onBlur={onHexBlur}
          onKeyDown={onHexKeyDown}
        />
      </div>
      {hexError && (
        <p id={hexErrorId} className={styles.hexError} role="alert">
          {hexError}
        </p>
      )}
    </fieldset>
  );
}
