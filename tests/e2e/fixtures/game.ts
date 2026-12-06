import { expect, test as base, type Page } from "@playwright/test";

export const test = base.extend<{ gamePage: Page }>({
  gamePage: async ({ page }, use) => {
    await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
    await page.goto("/");
    await page.clock.pauseAt(new Date("2026-01-02T00:00:00Z"));
    await expect(page.getByRole("heading", { name: "風聞 FUUBUN" })).toBeVisible();
    await page.getByRole("dialog", { name: "新しい軍議" })
      .getByRole("button", { name: /河畔の戦いを開始/ }).click();
    await use(page);
  },
});

export { expect };
