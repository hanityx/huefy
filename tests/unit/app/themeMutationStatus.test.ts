import { describe, expect, it, vi } from "vitest";
import {
  getPopularThemeAppliedStatus,
  type ThemeMutationTranslator,
} from "../../../src/app/mutations/themeMutationStatus";

const createTranslator = (): ThemeMutationTranslator =>
  vi.fn((key, params) => `${key}${params ? `:${JSON.stringify(params)}` : ""}`);

describe("themeMutationStatus", () => {
  it("builds popular theme applied status messages with resolved labels", () => {
    const t = createTranslator();

    expect(getPopularThemeAppliedStatus(t, "Nord")).toBe(
      'status.popularThemeApplied:{"label":"Nord"}',
    );
  });
});
