import { downloadAndUnzipVSCode } from "@vscode/test-electron";

// These suites only exercise local settings. Never prompt for the user's
// keychain or activate sign-in providers in an unattended test host.
export const testHostArgs = [
  "--disable-extensions",
  "--use-inmemory-secretstorage",
  "--disable-extension",
  "vscode.github",
  "--disable-extension",
  "vscode.github-authentication",
  "--disable-extension",
  "GitHub.copilot-chat",
];

export const DEFAULT_TEST_VSCODE_VERSION = "1.151.1";

export const resolveTestHost = () => {
  const executablePath = process.env.HUEFY_VSCODE_EXECUTABLE_PATH?.trim();
  if (executablePath) return executablePath;
  const version = process.env.HUEFY_VSCODE_VERSION?.trim() || DEFAULT_TEST_VSCODE_VERSION;
  return downloadAndUnzipVSCode(version);
};
