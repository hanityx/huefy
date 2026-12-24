import { expect, test, type Page } from "@playwright/test";
// Expected display labels from the six supported catalogs, independent of application translation at runtime.
const appearanceLabels = {
  en: ["Dark", "Light"],
  ko: ["다크", "라이트"],
  ja: ["ダーク", "ライト"],
  "zh-CN": ["深色", "浅色"],
  "pt-BR": ["Escuro", "Claro"],
  es: ["Oscuro", "Claro"],
} as const;

const item = {
  id: "7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f",
  handle: "fjord.fixture",
  name: "Fjord QA",
  recipe: { schema: 1, name: "Fjord QA", hue: 218, mood: "safe", appearance: "dark", seed: 47 },
  parent_id: null,
  install_count: 2,
  like_count: 3,
  created_at: "2026-12-18T00:00:00.000Z",
};
const ownerToken = "a".repeat(43);

const fixture = async (page: Page) => {
  let deleted = false;
  let appearance: "dark" | "light" = "dark";
  let name = item.name;
  let readsAfterDelete = 0;
  let acceptedDeletes = 0;
  await page.route("**/rest/v1/rpc/**", async (route) => {
    const request = route.request();
    const rpcName = new URL(request.url()).pathname.split("/").at(-1);
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-client-info",
      "Access-Control-Allow-Methods": "OPTIONS, POST",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const body = request.postDataJSON();
    const row = { ...item, name, recipe: { ...item.recipe, name, appearance } };
    const keyMatches =
      rpcName === "feed_ranked"
        ? !body.search_query || name.toLowerCase().includes(String(body.search_query).toLowerCase())
        : rpcName === "themes_by_handle"
          ? body.profile_handle === item.handle
          : rpcName === "theme_detail"
            ? body.theme === item.id
            : null;
    if (keyMatches === null)
      return route.fulfill({ status: 404, headers, json: { error: "unrecognized_fixture_rpc" } });
    if (rpcName === "themes_by_handle" && body.profile_handle === item.handle && deleted)
      readsAfterDelete++;
    return route.fulfill({ status: 200, headers, json: !deleted && keyMatches ? [row] : [] });
  });
  await page.route("**/api/theme-delete", async (route) => {
    const payload = route.request().postDataJSON();
    const owns = payload?.themeId === item.id && payload?.deleteToken === ownerToken;
    if (owns) {
      deleted = true;
      acceptedDeletes++;
    }
    return route.fulfill({ status: owns ? 200 : 404, json: { deleted: owns } });
  });
  return {
    setName: (next: string) => {
      name = next;
    },
    setAppearance: (next: "dark" | "light") => {
      appearance = next;
    },
    readsAfterDelete: () => readsAfterDelete,
    acceptedDeletes: () => acceptedDeletes,
  };
};

test.describe("owned profile themes use confirmed server state", { tag: "@feed-fixture" }, () => {
  test.use({ locale: "en-US" });
  test("a valid 32-character title keeps the full Close control reachable at 320px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    const backend = await fixture(page);
    const name = "W".repeat(32);
    backend.setName(name);
    await page.goto(`/theme/${item.id}`);
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      321,
    );
    const titleLines = await page.getByRole("heading", { name, exact: true }).evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return [...range.getClientRects()].map((rect) => ({ left: rect.left, right: rect.right }));
    });
    expect(titleLines.every((box) => box.left >= -1 && box.right <= 321)).toBe(true);
    await page.goto("/themes");
    const card = page
      .locator("article")
      .filter({ has: page.getByRole("heading", { name, exact: true }) });
    await card.getByRole("button", { name: `Preview: ${name}`, exact: true }).press("Enter");
    const dialog = page.getByRole("dialog"),
      close = dialog.locator("header button");
    const panel = await dialog.boundingBox(),
      button = await close.boundingBox();
    expect(panel).not.toBeNull();
    expect(button).not.toBeNull();
    expect(button!.x).toBeGreaterThanOrEqual(panel!.x - 1);
    expect(button!.x + button!.width).toBeLessThanOrEqual(
      Math.min(320, panel!.x + panel!.width) + 1,
    );
    await close.press("Enter");
    await expect(dialog).toHaveCount(0);
  });

  test("owner can delete from a profile without refreshing away a stale card @check-delete", async ({
    page,
  }) => {
    const backend = await fixture(page);
    await page.addInitScript(
      ({ id, token }) => {
        if (sessionStorage.getItem("profile-owner-seeded")) return;
        localStorage.setItem(
          "huefy:delete-tokens:v1",
          JSON.stringify([{ id, token, savedAt: Date.now() }]),
        );
        sessionStorage.setItem("profile-owner-seeded", "1");
      },
      { id: item.id, token: ownerToken },
    );
    await page.goto(`/profile/${item.handle}`);
    await page.getByRole("button", { name: `Preview: ${item.name}`, exact: true }).press("Enter");
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await dialog.getByRole("button", { name: "Confirm delete", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator("article")).toHaveCount(0);
    await expect.poll(backend.readsAfterDelete).toBeGreaterThan(0);
    expect(backend.acceptedDeletes()).toBe(1);
    await page.reload();
    await expect(page.getByRole("heading", { name: `@${item.handle}` })).toBeVisible();
    await expect(page.locator("article")).toHaveCount(0);
  });
});

for (const locale of ["ko", "ja", "zh-CN", "pt-BR", "es", "en"] as const) {
  test.describe(`theme detail language: ${locale}`, { tag: "@feed-fixture" }, () => {
    test.use({ locale });
    test("card and detail use the chosen appearance name; Remix keeps the visible localized label", async ({
      page,
    }) => {
      const backend = await fixture(page);
      for (const [i, appearance] of (["dark", "light"] as const).entries()) {
        backend.setAppearance(appearance);
        await page.goto("/themes");
        const card = page.locator("article").first();
        const label = appearanceLabels[locale][i];
        await expect(card.getByText(label, { exact: true })).toBeVisible();
        await card.locator('button[aria-label*="Fjord QA"]').first().press("Enter");
        const dialog = page.getByRole("dialog");
        await expect(dialog.locator("header").getByText(label, { exact: true })).toBeVisible();
        await expect(
          dialog.getByRole("link", { name: `Remix: ${item.name}`, exact: true }),
        ).toHaveText("Remix");
        await page.keyboard.press("Escape");
      }
    });
  });
}
