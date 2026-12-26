// Source-side oracle for the independent archive verifier. Node is pinned in .nvmrc.
// Use the product registry and source dictionaries, not the archive under verification.
import { EXTENSION_DISPLAY_LOCALES } from "../../src/shared/model/i18n/types.ts";

const witnesses = {};
for (const tag of EXTENSION_DISPLAY_LOCALES) {
  const { default: copy } = await import(
    new URL(`../../src/extension/studio-locales/${tag}.ts`, import.meta.url)
  );
  const labels = [copy["action.apply"], copy["errors.studioTitle"]];
  if (!labels.every((value) => typeof value === "string" && value.trim())) {
    throw new Error("Missing Studio release witnesses for " + tag);
  }
  witnesses[tag] = labels;
}
process.stdout.write(JSON.stringify(witnesses));
