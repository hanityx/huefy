import { formatContrastRatio } from "@/shared/domain/wcagAutoFix";
import { getWcagMilestone } from "@/features/builder/colorComposerLogic";
import { getContrastRatio } from "@/shared/domain/colorEngine";
import type { RecipeRole } from "@/shared/domain/themeRecipe";
import type { FineTuneUiRole } from "@/shared/infra/vscode";
import { tokenKeys, type Theme, type TokenKey } from "@/shared/model/models";
import { Button, FineTuneHexField } from "@/shared/ui";
import type { BuilderPanelProps } from "./BuilderPanel.types";
import styles from "./BuilderPanel.module.css";

type FineTuneRole = { kind: "ui"; key: FineTuneUiRole } | { kind: "token"; key: TokenKey };

const EDITOR_ROLES: readonly {
  key: FineTuneUiRole;
  labelKey: "quick.background" | "quick.foreground" | "uiBase.selection" | "uiBase.activeLine";
}[] = [
  { key: "background", labelKey: "quick.background" },
  { key: "foreground", labelKey: "quick.foreground" },
  { key: "selection", labelKey: "uiBase.selection" },
  { key: "activeLine", labelKey: "uiBase.activeLine" },
];

type Props = Pick<BuilderPanelProps, "theme" | "tokenLabel" | "t"> & {
  baseCompareTheme: Theme;
  changedRoleSet: ReadonlySet<string>;
  activeRoleKey: RecipeRole | null;
  handleSelectRole: (role: RecipeRole) => void;
  handleUpdateUiRole: (role: FineTuneUiRole, hex: string) => void;
  handleUpdateTokenRole: (role: TokenKey, hex: string) => void;
};

export function BuilderFineTunePanel({
  theme,
  baseCompareTheme,
  changedRoleSet,
  activeRoleKey,
  tokenLabel,
  t,
  handleSelectRole,
  handleUpdateUiRole,
  handleUpdateTokenRole,
}: Props) {
  const renderFineTuneRow = ({ kind, key }: FineTuneRole, label: string) => {
    const isToken = kind === "token";
    const hex = isToken ? theme.tokens[key].color : theme.ui[key];
    const isModified = isToken
      ? changedRoleSet.has(`token.${key}`)
      : changedRoleSet.has(`ui.${key}`);
    const isActive = activeRoleKey === key;
    const ratio =
      isToken || key === "foreground"
        ? getContrastRatio(hex, theme.ui.background)
        : getContrastRatio(theme.ui.foreground, hex);
    const grade = getWcagMilestone(ratio);
    const fails = (isToken || key === "foreground") && ratio < 4.5;
    // Builder syntax badges distinguish 3:1 Large from failures. Editor
    // surfaces intentionally use the foreground-only warning treatment.
    const gradeClass = (isToken ? grade === "Fail" : fails)
      ? styles["role-grade-fail"]
      : isToken && grade === "Large"
        ? styles["role-grade-warn"]
        : "";
    const commitColor = (next: string) => {
      if (isToken) handleUpdateTokenRole(key, next);
      else handleUpdateUiRole(key, next);
    };
    return (
      <div
        key={key}
        className={`${styles["role-row"]} ${isActive ? styles["role-row-active"] : ""}`}
      >
        <FineTuneHexField
          label={label}
          hexAriaLabel={t("composer.hexValue", { role: label })}
          pickerAriaLabel={t("composer.colorPicker", { role: label })}
          color={hex}
          onCommitColor={commitColor}
          className={styles["role-swatch-field"]}
          controlsClassName={styles["role-field-controls"]}
          colorClassName={styles["role-swatch-color"]}
          hexClassName={styles["role-hex-input"]}
          labelClassName={styles["sr-only"]}
          middleSlot={
            <Button
              variant="ghost"
              size="sm"
              className={styles["role-name"]}
              aria-pressed={isActive}
              onClick={() => handleSelectRole(key)}
            >
              <span>{label}</span>
              {isModified ? <span className={styles["modified-dot"]} /> : null}
            </Button>
          }
        />
        <span className={`${styles["role-cr"]} ${fails ? styles["role-cr-fail"] : ""}`}>
          <span>{formatContrastRatio(ratio)}:1</span>
          <span className={`${styles["role-grade"]} ${gradeClass}`}>{grade}</span>
        </span>
        {isModified ? (
          <Button
            variant="ghost"
            size="sm"
            className={styles["role-reset-btn"]}
            aria-label={`${t("action.reset")} ${label}`}
            onClick={(event) => {
              event.stopPropagation();
              commitColor(isToken ? baseCompareTheme.tokens[key].color : baseCompareTheme.ui[key]);
            }}
          >
            ↺
          </Button>
        ) : (
          <span className={styles["role-reset-spacer"]} aria-hidden="true" />
        )}
      </div>
    );
  };

  const syntaxColLeft = tokenKeys.slice(0, 5);
  const syntaxColRight = tokenKeys.slice(5);

  return (
    <div className={styles["finetune-cols"]}>
      <section className={styles["finetune-group"]}>
        <div className={styles["dock-panel-kicker"]}>{t("studio.groupEditor")}</div>
        <div className={styles["finetune-list"]}>
          {EDITOR_ROLES.map(({ key, labelKey }) =>
            renderFineTuneRow({ kind: "ui", key }, t(labelKey)),
          )}
        </div>
      </section>

      <section className={`${styles["finetune-group"]} ${styles["finetune-syntax-section"]}`}>
        <div className={styles["dock-panel-kicker"]}>{t("studio.groupSyntax")}</div>
        <div className={styles["finetune-syntax-grid"]}>
          <div className={styles["finetune-syntax-col"]}>
            {syntaxColLeft.map((key) => renderFineTuneRow({ kind: "token", key }, tokenLabel(key)))}
          </div>
          <div
            className={`${styles["finetune-syntax-col"]} ${styles["finetune-syntax-col-divider"]}`}
          >
            {syntaxColRight.map((key) =>
              renderFineTuneRow({ kind: "token", key }, tokenLabel(key)),
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
