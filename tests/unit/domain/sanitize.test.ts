import { describe, expect, it } from "vitest";
import { defaultTheme, lockedRolesOf, withLockedRoles } from "../../../src/shared/model/models";
import { sanitizeTheme } from "../../../src/shared/model/sanitize";

describe("sanitizeTheme", () => {
  it("returns fallback clone for non-object input", () => {
    const sanitized = sanitizeTheme(null, defaultTheme);

    expect(sanitized).toEqual(defaultTheme);
    expect(sanitized).not.toBe(defaultTheme);
  });

  it("fills invalid token colors, migrates legacy token locks to meta.lockedRoles, and preserves valid values", () => {
    const sanitized = sanitizeTheme(
      {
        name: " custom ",
        ui: {
          background: "not-a-color",
          foreground: "#ffffff",
        },
        tokens: {
          keyword: { color: "oops", locked: true },
          string: { color: "#112233", locked: false },
        },
      },
      defaultTheme,
    );

    expect(sanitized.name).toBe("custom");
    expect(sanitized.ui.background).toBe(defaultTheme.ui.background);
    expect(sanitized.ui.foreground).toBe("#ffffff");
    expect(sanitized.tokens.keyword).toEqual({ color: defaultTheme.tokens.keyword.color });
    expect(sanitized.tokens.string).toEqual({ color: "#112233" });
    expect(sanitized.meta.lockedRoles).toEqual(["keyword"]);
  });

  it("normalizes 3-digit and hashless hex values", () => {
    const sanitized = sanitizeTheme(
      {
        ui: {
          background: "#abc",
          foreground: "A1B2C3",
          selection: "#DEF",
          activeLine: "112233",
        },
      },
      defaultTheme,
    );

    expect(sanitized.ui.background).toBe("#aabbcc");
    expect(sanitized.ui.foreground).toBe("#a1b2c3");
    expect(sanitized.ui.selection).toBe("#ddeeff");
    expect(sanitized.ui.activeLine).toBe("#112233");
  });

  it("ignores invalid legacy locked flags and trims name", () => {
    const sanitized = sanitizeTheme(
      {
        name: "  Example Theme  ",
        tokens: {
          keyword: { color: "#445566", locked: "yes" },
        },
      },
      defaultTheme,
    );

    expect(sanitized.name).toBe("Example Theme");
    expect(sanitized.tokens.keyword).toEqual({ color: "#445566" });
    expect(sanitized.meta.lockedRoles).toBeUndefined();
  });

  it("canonicalizes meta.lockedRoles and prefers explicit meta.lockedRoles over legacy token locks", () => {
    const canonical = sanitizeTheme(
      {
        meta: {
          lockedRoles: ["keyword", "invalid-role", "background", "keyword"],
        },
      },
      defaultTheme,
    );
    expect(canonical.meta.lockedRoles).toEqual(["background", "keyword"]);

    const explicitEmpty = sanitizeTheme(
      {
        tokens: { keyword: { color: "#445566", locked: true } },
        meta: { lockedRoles: [] },
      },
      defaultTheme,
    );
    expect(explicitEmpty.meta.lockedRoles).toBeUndefined();
    expect(lockedRolesOf(explicitEmpty)).toEqual([]);
  });

  it("maps the legacy draft name to the current default name", () => {
    const sanitized = sanitizeTheme(
      {
        name: ["Huefy", "Draft"].join(" "),
      },
      defaultTheme,
    );

    expect(sanitized.name).toBe(defaultTheme.name);
  });

  it("preserves fallback lockedRoles for non-object input without leaking them onto unlocked drafts", () => {
    const fallback = withLockedRoles(defaultTheme, ["keyword"]);

    expect(sanitizeTheme(null, fallback).meta.lockedRoles).toEqual(["keyword"]);

    const sanitized = sanitizeTheme(
      {
        tokens: {
          keyword: { color: "#445566" },
        },
      },
      fallback,
    );

    expect(sanitized.tokens.keyword).toEqual({ color: "#445566" });
    expect(sanitized.meta.lockedRoles).toBeUndefined();
  });

  it("uses fallback meta values when incoming meta is invalid", () => {
    const fallback = {
      ...defaultTheme,
      meta: {
        createdAt: 111,
        updatedAt: 222,
      },
    };

    const sanitized = sanitizeTheme(
      {
        meta: {
          createdAt: "bad",
          updatedAt: null,
        },
      },
      fallback,
    );

    expect(sanitized.meta.createdAt).toBe(111);
    expect(sanitized.meta.updatedAt).toBe(222);
  });
});
