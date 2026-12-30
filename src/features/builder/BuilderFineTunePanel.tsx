import { formatContrastRatio } from "@/shared/domain/wcagAutoFix";
import { getWcagMilestone } from "@/features/builder/composer/colorComposerLogic";
import { getContrastRatio } from "@/shared/domain/colorEngine";
import type { RecipeRole } from "@/shared/domain/themeRecipe";
import type { FineTuneUiRole } from "@/shared/infra/vscode";
import { tokenMessageKey } from "@/shared/model/i18n";
import { tokenKeys, type Theme, type TokenKey } from "@/shared/model/models";
import { Button, FineTuneHexField } from "@/shared/ui";
import type { BuilderPanelProps } from "./BuilderPanel.types";
import dockStyles from "./BuilderStudioDock.module.css";
import styles from "./BuilderFineTunePanel.module.css";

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

type Props = Pick<BuilderPanelProps, "theme" | "mutations" | "t"> & {
  original: Theme;
  changedRoleSet: ReadonlySet<string>;
  activeRoleKey: RecipeRole | null;
  handleSelectRole: (role: RecipeRole) => void;
};

export function BuilderFineTunePanel({
  theme,
  original,
  mutations,
  changedRoleSet,
  activeRoleKey,
  t,
  handleSelectRole,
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
      if (isToken) mutations.setTokenColor(key, next);
      else mutations.setUiColor(key, next);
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
              commitColor(isToken ? original.tokens[key].color : original.ui[key]);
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
        <div className={dockStyles["dock-panel-kicker"]}>{t("studio.groupEditor")}</div>
        <div className={styles["finetune-list"]}>
          {EDITOR_ROLES.map(({ key, labelKey }) =>
            renderFineTuneRow({ kind: "ui", key }, t(labelKey)),
          )}
        </div>
      </section>

      <section className={`${styles["finetune-group"]} ${styles["finetune-syntax-section"]}`}>
        <div className={dockStyles["dock-panel-kicker"]}>{t("studio.groupSyntax")}</div>
        <div className={styles["finetune-syntax-grid"]}>
          <div className={styles["finetune-syntax-col"]}>
            {syntaxColLeft.map((key) =>
              renderFineTuneRow({ kind: "token", key }, t(tokenMessageKey(key))),
            )}
          </div>
          <div
            className={`${styles["finetune-syntax-col"]} ${styles["finetune-syntax-col-divider"]}`}
          >
            {syntaxColRight.map((key) =>
              renderFineTuneRow({ kind: "token", key }, t(tokenMessageKey(key))),
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
