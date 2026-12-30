import { getContrastRatio } from "@/shared/domain/colorEngine";
import type { RecipeRole } from "@/shared/domain/themeRecipe";
import { formatContrastRatio } from "@/shared/domain/wcagAutoFix";
import type { FineTuneUiRole } from "@/shared/infra/vscode";
import { tokenMessageKey } from "@/shared/model/i18n";
import type { Theme, TokenKey } from "@/shared/model/models";
import { Button, FineTuneHexField } from "@/shared/ui";
import {
  EDITOR_ROLES,
  SYNTAX_COL_1,
  SYNTAX_COL_2,
  type FineTuneRole,
  type SharedTranslate,
  type StudioTranslate,
} from "./studioConstants";
import styles from "./ExtensionStudioSheets.module.css";

type FineTuneRoleRowProps = {
  role: FineTuneRole;
  label: string;
  editingTheme: Theme;
  sourceTheme: Theme;
  changedRoleSet: ReadonlySet<string>;
  activeRoleKey: RecipeRole | null;
  onSelectRole: (role: RecipeRole) => void;
  onSetTokenColor: (key: TokenKey, hex: string) => void;
  onSetUiColor: (key: FineTuneUiRole, hex: string) => void;
  tx: StudioTranslate;
  sharedT: SharedTranslate;
};

function FineTuneRoleRow({
  role,
  label,
  editingTheme,
  sourceTheme,
  changedRoleSet,
  activeRoleKey,
  onSelectRole,
  onSetTokenColor,
  onSetUiColor,
  tx,
  sharedT,
}: FineTuneRoleRowProps) {
  const { kind, key } = role;
  const isToken = kind === "token";
  const hex = isToken ? editingTheme.tokens[key].color : editingTheme.ui[key];
  const isMod = isToken ? changedRoleSet.has(`token.${key}`) : changedRoleSet.has(`ui.${key}`);
  const ratio =
    isToken || key === "foreground" ? getContrastRatio(hex, editingTheme.ui.background) : null;
  const fails = ratio !== null && ratio < 4.5;
  const isAaa = ratio !== null && ratio >= 7.0;
  const commitColor = (next: string) => {
    if (isToken) onSetTokenColor(key, next);
    else onSetUiColor(key, next);
  };

  return (
    <div className={`${styles.roleRow} ${activeRoleKey === key ? styles.roleRowActive : ""}`}>
      <FineTuneHexField
        label={label}
        hexAriaLabel={sharedT("composer.hexValue", { role: label })}
        pickerAriaLabel={sharedT("composer.colorPicker", { role: label })}
        color={hex}
        hexValidationMessage={tx("error.hexFormat")}
        onCommitColor={commitColor}
        className={styles.roleSwatchField}
        controlsClassName={styles.roleFieldControls}
        colorClassName={styles.roleSwatchColor}
        hexClassName={styles.roleHexInput}
        labelClassName={styles.srOnly}
        middleSlot={
          <Button
            variant="ghost"
            size="sm"
            className={styles.roleName}
            aria-pressed={activeRoleKey === key}
            onClick={() => onSelectRole(key)}
          >
            <span>{label}</span>
            {isMod ? <span className={styles.modifiedDot} /> : null}
          </Button>
        }
      />
      <span className={styles.roleCrGroup}>
        {ratio !== null ? (
          <>
            <span className={`${styles.roleCr} ${fails ? styles.roleCrFail : ""}`}>
              {formatContrastRatio(ratio)}
            </span>
            <span
              className={`${styles.roleGrade} ${fails ? styles.roleGradeFail : styles.roleGradePass}`}
            >
              {fails ? "Fail" : isAaa ? "AAA" : "AA"}
            </span>
          </>
        ) : null}
      </span>
      {isMod ? (
        <Button
          variant="ghost"
          size="sm"
          className={styles.roleResetBtn}
          aria-label={tx("a11y.resetRole", { label })}
          onClick={(event) => {
            event.stopPropagation();
            commitColor(isToken ? sourceTheme.tokens[key].color : sourceTheme.ui[key]);
          }}
        >
          ↺
        </Button>
      ) : (
        <span className={styles.roleResetSpacer} aria-hidden="true" />
      )}
    </div>
  );
}

type ExtensionStudioFineTuneSheetProps = {
  editingTheme: Theme;
  sourceTheme: Theme;
  changedRoleSet: ReadonlySet<string>;
  activeRoleKey: RecipeRole | null;
  onSelectRole: (role: RecipeRole) => void;
  onSetTokenColor: (key: TokenKey, hex: string) => void;
  onSetUiColor: (key: FineTuneUiRole, hex: string) => void;
  tx: StudioTranslate;
  sharedT: SharedTranslate;
};

export function ExtensionStudioFineTuneSheet({
  editingTheme,
  sourceTheme,
  changedRoleSet,
  activeRoleKey,
  onSelectRole,
  onSetTokenColor,
  onSetUiColor,
  tx,
  sharedT,
}: ExtensionStudioFineTuneSheetProps) {
  const rowProps = {
    editingTheme,
    sourceTheme,
    changedRoleSet,
    activeRoleKey,
    onSelectRole,
    onSetTokenColor,
    onSetUiColor,
    tx,
    sharedT,
  };

  return (
    <div className={styles.finetuneCols}>
      <section className={styles.finetuneGroup}>
        <span className={styles.kicker}>{sharedT("studio.groupEditor")}</span>
        <div className={styles.finetuneList}>
          {EDITOR_ROLES.map(({ key, labelKey }) => (
            <FineTuneRoleRow
              key={key}
              role={{ kind: "ui", key }}
              label={tx(labelKey)}
              {...rowProps}
            />
          ))}
        </div>
      </section>

      <section className={`${styles.finetuneGroup} ${styles.sheetColDivider}`}>
        <span className={styles.kicker}>{sharedT("studio.groupSyntax")}</span>
        <div className={styles.finetuneList}>
          {SYNTAX_COL_1.map((key) => (
            <FineTuneRoleRow
              key={key}
              role={{ kind: "token", key }}
              label={sharedT(tokenMessageKey(key))}
              {...rowProps}
            />
          ))}
        </div>
      </section>

      <section className={`${styles.finetuneGroup} ${styles.sheetColDivider}`}>
        <span className={styles.kicker} aria-hidden="true">
          &nbsp;
        </span>
        <div className={styles.finetuneList}>
          {SYNTAX_COL_2.map((key) => (
            <FineTuneRoleRow
              key={key}
              role={{ kind: "token", key }}
              label={sharedT(tokenMessageKey(key))}
              {...rowProps}
            />
          ))}
        </div>
      </section>
    </div>
  );
}
