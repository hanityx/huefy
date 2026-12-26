import { defineConfig } from "oxlint";
import js from "@eslint/js";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";

// TypeScript and the TS-aware variants supply these checks; see strict-module for module parsing.
const skipCore = new Set([
  "constructor-super",
  "getter-return",
  "no-array-constructor",
  "no-class-assign",
  "no-const-assign",
  "no-dupe-args",
  "no-dupe-class-members",
  "no-dupe-keys",
  "no-func-assign",
  "no-import-assign",
  "no-new-native-nonconstructor",
  "no-new-symbol",
  "no-obj-calls",
  "no-octal",
  "no-redeclare",
  "no-setter-return",
  "no-this-before-super",
  "no-undef",
  "no-unreachable",
  "no-unsafe-negation",
  "no-unused-expressions",
  "no-unused-vars",
  "no-with",
]);
const core = Object.fromEntries(
  Object.entries(js.configs.recommended.rules).filter(([name]) => !skipCore.has(name)),
);
const aliasRules = (rules, alias) =>
  Object.fromEntries(
    Object.entries(rules).map(([name, value]) => [alias + name.slice(name.indexOf("/")), value]),
  );

export default defineConfig({
  plugins: ["eslint", "typescript"],
  categories: { correctness: "off" },
  options: { reportUnusedDisableDirectives: "warn" },
  ignorePatterns: [
    "dist/**",
    "dist-cli/**",
    "coverage/**",
    ".vscode-test/**",
    "output/**",
    "extensions/vscode/dist/**",
    "extensions/vscode/out/**",
    "tests/__screenshots__/**",
  ],
  jsPlugins: [
    { name: "a11y", specifier: "eslint-plugin-jsx-a11y" },
    { name: "hooks", specifier: "eslint-plugin-react-hooks" },
    { name: "refresh", specifier: "eslint-plugin-react-refresh" },
    "./scripts/lint/shared-ui.mjs",
    "./scripts/lint/strict-module.mjs",
  ],
  env: { browser: true },
  overrides: [
    {
      files: ["**/*.ts", "**/*.tsx", "**/*.js", "**/*.mjs"],
      rules: { "huefy-syntax/strict-module": "error" },
    },
    {
      files: ["**/*.ts", "**/*.tsx"],
      rules: {
        ...core,
        ...aliasRules(jsxA11y.flatConfigs.recommended.rules, "a11y"),
        ...aliasRules(reactHooks.configs.flat.recommended.rules, "hooks"),
        ...aliasRules(reactRefresh.configs.vite.rules, "refresh"),
        "no-var": "error",
        "prefer-const": "error",
        "prefer-rest-params": "error",
        "prefer-spread": "error",
        "shared-ui/no-native-controls": "error",
        "typescript/ban-ts-comment": "error",
        "typescript/no-array-constructor": "error",
        "typescript/no-duplicate-enum-values": "error",
        "typescript/no-empty-object-type": "error",
        "typescript/no-explicit-any": "error",
        "typescript/no-extra-non-null-assertion": "error",
        "typescript/no-misused-new": "error",
        "typescript/no-namespace": "error",
        "typescript/no-non-null-asserted-optional-chain": "error",
        "typescript/no-require-imports": "error",
        "typescript/no-this-alias": "error",
        "typescript/no-unnecessary-type-constraint": "error",
        "typescript/no-unsafe-declaration-merging": "error",
        "typescript/no-unsafe-function-type": "error",
        "typescript/no-unused-expressions": "error",
        "typescript/no-unused-vars": [
          "error",
          { args: "after-used", caughtErrors: "all", vars: "all", reportVarsOnlyUsedAsTypes: true },
        ],
        "typescript/no-wrapper-object-types": "error",
        "typescript/prefer-as-const": "error",
        "typescript/prefer-namespace-keyword": "error",
        "typescript/triple-slash-reference": "error",
      },
    },
    {
      files: ["src/shared/ui/**/*.ts", "src/shared/ui/**/*.tsx"],
      rules: { "shared-ui/no-native-controls": "off" },
    },
    {
      files: ["src/extension/ExtensionStudio.tsx"],
      rules: { "shared-ui/no-native-controls": ["error", "allow-input"] },
    },
    {
      files: [
        "src/**/*.ts",
        "src/**/*.tsx",
        "api/**/*.ts",
        "api/**/*.tsx",
        "cli/**/*.ts",
        "cli/**/*.tsx",
        "extensions/vscode/src/**/*.ts",
        "extensions/vscode/src/**/*.tsx",
      ],
      rules: {
        "no-restricted-globals": [
          "error",
          {
            name: "localStorage",
            message: "Use src/shared/infra/storage.ts instead of direct browser storage access.",
          },
          {
            name: "sessionStorage",
            message: "Use src/shared/infra/storage.ts instead of direct browser storage access.",
          },
        ],
        "no-restricted-properties": [
          "error",
          {
            object: "window",
            property: "localStorage",
            message: "Use src/shared/infra/storage.ts instead of direct browser storage access.",
          },
          {
            object: "window",
            property: "sessionStorage",
            message: "Use src/shared/infra/storage.ts instead of direct browser storage access.",
          },
          {
            object: "globalThis",
            property: "localStorage",
            message: "Use src/shared/infra/storage.ts instead of direct browser storage access.",
          },
          {
            object: "globalThis",
            property: "sessionStorage",
            message: "Use src/shared/infra/storage.ts instead of direct browser storage access.",
          },
        ],
      },
    },
    {
      files: [
        "src/shared/infra/storage.ts",
        "src/shared/infra/clientSession.ts",
        "src/shared/infra/pendingPublications.ts",
        "src/shared/infra/supabaseAuth.ts",
        "src/features/builder/composer/ColorComposer.tsx",
        "src/features/builder/composer/ColorComposerPublishIntent.ts",
        "src/features/builder/PublishDialog.tsx",
        "src/features/export/exportFormats.ts",
        "src/features/gallery/useFeedLikes.ts",
      ],
      rules: {
        "no-restricted-globals": "off",
        "no-restricted-properties": "off",
      },
    },
  ],
});
