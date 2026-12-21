import { test, expect } from "@playwright/test";

const examples = [
  ["en-US", "en", "Studio", "Packs", "DRAFT", "Theme packs", "Apply theme"],
  ["zh-cn", "zh-CN", "Studio", "主题包", "草稿", "主题包", "应用主题"],
  ["es-MX", "es", "Studio", "Paquetes", "BORRADOR", "Paquetes de temas", "Aplicar tema"],
  ["pt-BR", "pt-BR", "Studio", "Pacotes", "RASCUNHO", "Pacotes de temas", "Aplicar tema"],
  ["ja-JP", "ja", "Studio", "テーマパック", "下書き", "テーマパック", "テーマを適用"],
  ["ko-KR", "ko", "Studio", "테마 팩", "초안", "테마 모음", "테마 적용"],
  ["fr-FR", "en", "Studio", "Packs", "DRAFT", "Theme packs", "Apply theme"],
] as const;

const pickerCases = {
  en: ["Light", "Dark navy", "{count} themes"],
  "zh-CN": ["浅色", "深靛蓝", "主题数量：{count}"],
  es: ["Claro", "Fondo azul marino", "Temas: {count}"],
  "pt-BR": ["Claro", "Fundo azul-marinho", "{count} temas"],
  ja: ["ライト", "ダークネイビー", "テーマ：{count} 件"],
  ko: ["라이트", "다크 네이비", "테마 {count}개"],
} as const;

// Only stub the host transport. Navigation, markup, focus and translation use the real built React UI.
for (const [hostLanguage, locale, studio, packs, draft, heading, apply] of examples) {
  test("Studio and Packs follow the host locale " + hostLanguage, async ({ page }, testInfo) => {
    await page.addInitScript(() => {
      window.acquireVsCodeApi = () => ({
        postMessage: () => {},
        getState: () => ({}),
        setState: () => {},
      });
    });
    await page.route("**/*", async (route) => {
      if (route.request().resourceType() !== "document") return route.continue();
      const response = await route.fetch();
      const body = (await response.text()).replace(
        "<html",
        '<html data-huefy-vscode-locale="' + hostLanguage + '"',
      );
      return route.fulfill({ response, body });
    });
    await page.goto("/");
    const shell = page.locator('[data-route="webview-shell"]');
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(shell).toHaveAttribute("lang", locale);
    await expect(shell.getByText(draft, { exact: true }).first()).toBeVisible();
    await expect(
      shell.getByRole("navigation").getByRole("button", { name: studio, exact: true }),
    ).toHaveAttribute("aria-current", "page");
    const [light, description, packCount] = pickerCases[locale];
    await shell.getByTestId("ext-source-trigger").click();
    const picker = page.getByTestId("ext-theme-picker");
    await picker.getByRole("tab").last().click();
    const search = picker.getByRole("combobox");
    await expect(search).toHaveAttribute("placeholder", new RegExp(light));
    await search.fill("Catppuccin " + light);
    await expect(picker.getByRole("option")).toHaveCount(1);
    await expect(picker.getByRole("option")).toContainText("Catppuccin Latte");
    await search.fill(description);
    await expect(
      picker.getByRole("option").filter({ hasText: "Tokyo Night" }).first(),
    ).toContainText(description);
    await search.press("Escape");
    await expect(picker).toBeHidden();
    await shell.getByRole("navigation").getByRole("button", { name: packs, exact: true }).click();
    await expect(shell.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    const gallery = shell.locator('[data-route="extension-explore"]');
    const firstPack = gallery.getByRole("article").first();
    const firstPackName = await firstPack.locator("strong").innerText();
    const firstApply = firstPack.getByRole("button");
    await expect(firstApply).toBeVisible();
    await expect(firstApply).toHaveText(apply);
    await expect(firstApply).toHaveAccessibleName(new RegExp(firstPackName));
    const count = await gallery.getByRole("article").count();
    await expect(gallery.getByRole("status")).toHaveText(
      packCount.replace("{count}", String(count)),
    );
    await testInfo.attach("packs-" + locale, {
      body: await page.screenshot({ animations: "disabled" }),
      contentType: "image/png",
    });
    await shell.getByRole("navigation").getByRole("button", { name: studio, exact: true }).click();
    await expect(shell.getByText(draft, { exact: true }).first()).toBeVisible();
    if (locale === "pt-BR") {
      await shell.getByRole("button", { name: "Ajuste fino", exact: true }).click();
      await expect(
        shell.getByRole("textbox", { name: "Valor HEX de Fundo", exact: true }),
      ).toBeVisible();
    }
  });
}
