import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const VALIDATOR_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(VALIDATOR_DIR, "../../..");
const DEFAULT_WT_SCHEMA_PATH = path.resolve(
  VALIDATOR_DIR,
  "..",
  "fixtures",
  "windows-terminal-profiles.schema.json",
);
const OFFICIAL_WT_SCHEMA_URL =
  "https://raw.githubusercontent.com/microsoft/terminal/105bb39c99541ebe0e3a52ba4e8815b6d2bac2b9/doc/cascadia/profiles.schema.json";

const loadOfficialWindowsTerminalSchema = async (wtSchemaPath) => {
  if (wtSchemaPath && fs.existsSync(wtSchemaPath)) {
    return {
      source: wtSchemaPath,
      schema: JSON.parse(fs.readFileSync(wtSchemaPath, "utf8")),
    };
  }
  if (!wtSchemaPath && fs.existsSync(DEFAULT_WT_SCHEMA_PATH)) {
    return {
      source: DEFAULT_WT_SCHEMA_PATH,
      schema: JSON.parse(fs.readFileSync(DEFAULT_WT_SCHEMA_PATH, "utf8")),
    };
  }
  const response = await fetch(OFFICIAL_WT_SCHEMA_URL, {
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch official Windows Terminal schema: HTTP ${response.status}`);
  }
  const schema = await response.json();
  return { source: OFFICIAL_WT_SCHEMA_URL, schema };
};

export const validateWindowsTerminalAgainstOfficialSchema = async ({
  schemeObj,
  ajvDir,
  wtSchemaPath,
  requireWtSchema,
}) => {
  const issues = [];
  let ajvMod = null;
  let ajvFormatsMod = null;

  const tryRequire = (baseDir) => {
    const req = createRequire(path.join(baseDir, "package.json"));
    const Ajv2020 = req("ajv/dist/2020").default ?? req("ajv/dist/2020");
    const addFormats = req("ajv-formats").default ?? req("ajv-formats");
    return { Ajv2020, addFormats };
  };

  for (const dir of [ajvDir, process.cwd(), REPO_ROOT].filter(Boolean)) {
    try {
      const loaded = tryRequire(dir);
      ajvMod = loaded.Ajv2020;
      ajvFormatsMod = loaded.addFormats;
      break;
    } catch {
      // try next search root
    }
  }

  if (!ajvMod || !ajvFormatsMod) {
    if (requireWtSchema) {
      return {
        ok: false,
        status: "missing-validator",
        issues: [
          "Ajv 2020-12 / ajv-formats not available for official Windows Terminal JSON Schema validation",
        ],
      };
    }
    return {
      ok: true,
      status: "skipped-no-ajv",
      issues: [],
    };
  }

  let loadedSchema;
  try {
    loadedSchema = await loadOfficialWindowsTerminalSchema(wtSchemaPath);
  } catch (err) {
    if (requireWtSchema) {
      return {
        ok: false,
        status: "schema-fetch-failed",
        issues: [err instanceof Error ? err.message : String(err)],
      };
    }
    return {
      ok: true,
      status: "skipped-network",
      issues: [],
    };
  }

  const ajv = new ajvMod({ strict: false, allErrors: true });
  ajvFormatsMod(ajv);
  // Official WT schema uses format: "color" on #/$defs/Color alongside the regex pattern.
  ajv.addFormat("color", /^#[A-Fa-f0-9]{3}(?:[A-Fa-f0-9]{3})?$/);

  const schemeListItemSchema = {
    $schema: loadedSchema.schema.$schema,
    $defs: loadedSchema.schema.$defs,
    $ref: "#/$defs/SchemeList/items",
  };
  const validateScheme = ajv.compile(schemeListItemSchema);
  const validateSettings = ajv.compile(loadedSchema.schema);

  const validScheme = validateScheme(schemeObj);
  if (!validScheme) {
    issues.push(
      `Official WT SchemeList/items rejected Huefy scheme: ${JSON.stringify(validateScheme.errors)}`,
    );
  }

  const wrappedSettings = {
    defaultProfile: "{00000000-0000-0000-0000-000000000000}",
    profiles: [
      {
        guid: "{00000000-0000-0000-0000-000000000000}",
        name: "Huefy QA Profile",
        colorScheme: schemeObj.name,
      },
    ],
    schemes: [schemeObj],
  };

  const validSettings = validateSettings(wrappedSettings);
  if (!validSettings) {
    issues.push(
      `Official WT full profiles.schema.json rejected settings with Huefy scheme: ${JSON.stringify(validateSettings.errors)}`,
    );
  }

  // Negative oracle: prove the official schema actually rejects unknown properties and bad hex colors.
  const badUnknownKey = { ...schemeObj, unsupportedHuefyProp: "#ffffff" };
  if (validateScheme(badUnknownKey)) {
    issues.push("Official WT schema negative oracle failed: accepted unknown property");
  }
  const badColor = { ...schemeObj, background: "#12345" };
  if (validateScheme(badColor)) {
    issues.push("Official WT schema negative oracle failed: accepted malformed 5-digit hex");
  }

  return {
    ok: issues.length === 0,
    status: issues.length === 0 ? "verified" : "failed",
    schemaSource: loadedSchema.source,
    schemaId: loadedSchema.schema.$id ?? null,
    negativeOraclePassed: !validateScheme(badUnknownKey) && !validateScheme(badColor),
    issues,
  };
};
