import { execFileSync } from "node:child_process";

const catalog = /^src\/shared\/model\/i18n\/(es|ja|ko|pt-BR|zh-CN)\.ts$/;
const modifiedFile = /^:100644 100644 ([a-f0-9]{40}) ([a-f0-9]{40}) M$/;

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" });
}

// Mask only complete quoted values (including Prettier's wrapped form). Keys,
// imports, comments, template literals and any executable expressions stay visible.
function catalogStructure(blob) {
  const entry = /^(  "[\w.-]+":)(?: |\n    )(?:"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*'),$/gm;
  return git("cat-file", "blob", blob).replace(entry, '$1 "",');
}

function translationsOnly(event, base, head) {
  if (event !== "push" && event !== "pull_request") return false;
  if (![base, head].every((sha) => /^[a-f0-9]{40}$/.test(sha))) return false;

  // PRs compare the branch to its fork point; a push includes every pushed commit.
  const range = event === "pull_request" ? ["--merge-base", base, head] : [base, head];
  const diff = git("diff", "--raw", "-z", "--no-abbrev", "--no-renames", ...range, "--");
  if (!diff) return false;
  const fields = diff.split("\0");
  fields.pop(); // Final NUL.
  for (let i = 0; i < fields.length; i += 2) {
    const match = modifiedFile.exec(fields[i]);
    if (!match || !catalog.test(fields[i + 1])) return false;
    if (catalogStructure(match[1]) !== catalogStructure(match[2])) return false;
  }
  return true;
}

const { GITHUB_EVENT_NAME, BASE_SHA, HEAD_SHA } = process.env;
if (!translationsOnly(GITHUB_EVENT_NAME, BASE_SHA, HEAD_SHA)) process.exitCode = 1;
