import { describe, expect, it } from "vitest";
import { collectUnnamedA11yControls } from "../../../scripts/qa/qa-helpers.mjs";
import { summarizePlaywrightJsonReport } from "../../../scripts/qa/run-playwright-gated.mjs";

type UnnamedAuditResult = {
  available: boolean;
  inspectedCount: number | null;
  unnamed: unknown[] | null;
};

describe("Non-vacuous a11y guards", () => {
  it("reports unavailable (null) instead of empty array when Playwright accessibility snapshot API is unavailable", async () => {
    const missingApi = (await collectUnnamedA11yControls({})) as UnnamedAuditResult;
    expect(missingApi.available).toBe(false);
    expect(missingApi.inspectedCount).toBeNull();
    expect(missingApi.unnamed).toBeNull();

    const nullSnap = (await collectUnnamedA11yControls({
      ariaSnapshotJSON: async () => null,
    })) as UnnamedAuditResult;
    expect(nullSnap.available).toBe(false);
    expect(nullSnap.inspectedCount).toBeNull();
    expect(nullSnap.unnamed).toBeNull();
  });
});

describe("Playwright gated count verifier", () => {
  const desktop = "chromium-desktop";
  const mobile = "webkit-mobile";
  const pass = (projectName: string) => ({
    projectName,
    status: "expected",
    results: [{ status: "passed" }],
  });

  it("rejects a mostly skipped run even if both engines met the old floors", () => {
    const tests = [
      ...Array.from({ length: 10 }, () => pass(desktop)),
      ...Array.from({ length: 6 }, () => pass(mobile)),
      ...Array.from({ length: 353 }, () => ({ ...pass(mobile), status: "skipped" })),
    ];
    expect(summarizePlaywrightJsonReport({ suites: [{ specs: [{ tests }] }] }).ok).toBe(false);
  });

  it("requires each critical journey on each engine, not a replacement pass", () => {
    const verify = (secondTag: string) =>
      summarizePlaywrightJsonReport(
        {
          suites: [
            {
              specs: [
                { tags: ["check-reload"], tests: [pass(desktop)] },
                { tags: [secondTag], tests: [pass(mobile)] },
              ],
            },
          ],
        },
        { [desktop]: 1, [mobile]: 1 },
        { requiredTags: ["check-reload"] },
      );
    expect(verify("check-reload").ok).toBe(true);
    expect(verify("other").issues).toEqual([expect.stringContaining(mobile)]);
  });

  it("rejects an unexpected skip even when the other tests are green", () => {
    const tests = [pass(desktop), { ...pass(desktop), status: "skipped" }];
    const report = { suites: [{ specs: [{ tests }] }] };
    expect(summarizePlaywrightJsonReport(report, { [desktop]: 1 }).ok).toBe(false);
  });

  it("respects declared failures without allowing unexpected passes", () => {
    const projectName = "chromium-desktop";
    const check = (status: string, result: string) =>
      summarizePlaywrightJsonReport(
        {
          suites: [
            {
              specs: [
                {
                  tests: [
                    {
                      projectName,
                      status,
                      expectedStatus: "failed",
                      results: [{ status: result }],
                    },
                  ],
                },
              ],
            },
          ],
        },
        { [projectName]: 1 },
      );
    expect(check("expected", "failed").ok).toBe(true);
    expect(check("unexpected", "passed").ok).toBe(false);
  });

  it("keeps retries and missing attempts out of clean pass counts", () => {
    const projectName = "webkit-mobile";
    const tests = [
      { projectName, status: "flaky", results: [{ status: "failed" }, { status: "passed" }] },
      { projectName, status: "expected", results: [] },
      { projectName, status: "expected", results: [{ status: "passed" }] },
    ];
    const summary = summarizePlaywrightJsonReport(
      { suites: [{ suites: [{ specs: [{ tests }] }] }] },
      { [projectName]: 2 },
    );
    expect(summary.ok).toBe(false);
    expect(summary.issues).toContain('Project "webkit-mobile" had 1 flaky test(s)');
    expect(summary.byProject[projectName]).toEqual({
      executed: 2,
      passed: 1,
      flaky: 1,
      failed: 0,
      skipped: 1,
    });
  });

  it("fails if a required project has too few attempts, even without a skip", () => {
    const report = { suites: [{ specs: [{ tests: [pass(desktop)] }] }] };
    const summary = summarizePlaywrightJsonReport(report, { [desktop]: 1, [mobile]: 1 });
    expect(summary.issues).toEqual([expect.stringContaining(mobile)]);
    expect(summarizePlaywrightJsonReport(report, { [desktop]: 1 }).ok).toBe(true);
  });
});
