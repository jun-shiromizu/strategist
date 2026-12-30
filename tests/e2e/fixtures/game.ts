import { expect, test as base, type Page } from "@playwright/test";

export const test = base.extend<{ gamePage: Page; preparationPage: Page }>({
  // 敵編成パターンの乱数シードを固定し、おまかせ編成では従来どおり均等型の敵と戦うようにする。
  page: async ({ page }, use) => {
    await page.addInitScript(() => {
      crypto.getRandomValues = <T extends ArrayBufferView | null>(array: T): T => {
        if (array) new Uint8Array(array.buffer, array.byteOffset, array.byteLength).fill(0);
        return array;
      };
    });
    await use(page);
  },
  preparationPage: async ({ page }, use) => {
    await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
    await page.goto("/");
    await page.clock.pauseAt(new Date("2026-01-02T00:00:00Z"));
    await expect(page.getByRole("heading", { name: "風聞 FUUBUN" })).toBeVisible();
    await page.getByRole("dialog", { name: "新しい軍議" })
      .getByRole("button", { name: /河畔の戦いの編成を決める/ }).click();
    await page.getByRole("button", { name: /おまかせ/ }).click();
    await use(page);
  },
  gamePage: async ({ preparationPage: page }, use) => {
    await page.getByRole("button", { name: "⚔ 開戦" }).click();
    await page.getByRole("button", { name: "Ⅱ 停止" }).click();
    await use(page);
  },
});

export { expect };
