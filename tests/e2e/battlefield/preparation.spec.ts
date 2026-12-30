import { expect, test } from "../fixtures/game";

test("MODE-001: 開始画面でモードを選び、対局中に現在モードが分かる", async ({ page }) => {
  await page.goto("/");
  const briefing = page.getByRole("dialog", { name: "新しい軍議" });
  await expect(briefing.getByRole("radio", { name: /^イージー/ })).toBeChecked();
  await expect(briefing).toContainText("敵が強くなるわけではありません");
  await expect(briefing).toContainText("停止中は戦況を隠し");

  await briefing.getByRole("radio", { name: /^ハード/ }).check();
  await briefing.getByRole("button", { name: /河畔の戦いの編成を決める/ }).click();
  await page.getByRole("button", { name: /おまかせ/ }).click();
  await expect(page.getByText("モード：ハード")).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);
});

test("MODE-002: 開戦前は時計が止まり、初期軍令を出して開戦で時計が動き出す", async ({ preparationPage: page }) => {
  await expect(page.getByText("開戦前", { exact: true })).toBeVisible();
  await page.clock.runFor(3000);
  await expect(page.locator("header").getByText("06:00:00")).toBeVisible();

  await page.getByRole("button", { name: /新規軍令/ }).click();
  await expect(page.getByRole("button", { name: /斥候を派遣/ })).toBeDisabled();
  await page.getByRole("button", { name: "武将に命令" }).click();
  await page.locator('g[aria-label^="中軍・"]').click();
  await page.getByRole("button", { name: /^待機せよ/ }).click();
  await page.getByRole("button", { name: "敵を見たらこちらから仕掛けるな" }).click();

  await page.getByRole("button", { name: "部隊", exact: true }).click();
  const unit = page.getByRole("dialog", { name: "味方部隊" })
    .getByRole("listitem").filter({ hasText: "中軍" });
  await expect(unit).toContainText("現在の命令：待機せよ");
  await expect(unit).toContainText("命令の到着見込み：到着済み");
  await page.getByRole("button", { name: "閉じる" }).click();

  await page.getByRole("button", { name: "⚔ 開戦" }).click();
  await page.clock.runFor(2000);
  await expect(page.locator("header").getByText("06:00:02")).toBeVisible();
});

test("MODE-003: ハードモードでは斥候を同時に2隊までしか派遣できない", async ({ page }) => {
  await page.goto("/");
  const briefing = page.getByRole("dialog", { name: "新しい軍議" });
  await briefing.getByRole("radio", { name: /^ハード/ }).check();
  await briefing.getByRole("button", { name: /河畔の戦いの編成を決める/ }).click();
  await page.getByRole("button", { name: /おまかせ/ }).click();
  await page.getByRole("button", { name: "⚔ 開戦" }).click();

  await page.getByRole("button", { name: /新規軍令/ }).click();
  await expect(page.getByText("あと2隊派遣できます（上限2隊）。")).toBeVisible();
  await page.getByRole("button", { name: /斥候を派遣/ }).click();
  await page.getByLabel("6,7 街道").first().click();

  await page.getByRole("button", { name: /新規軍令/ }).click();
  await expect(page.getByText("あと1隊派遣できます（上限2隊）。")).toBeVisible();
  await page.getByRole("button", { name: /斥候を派遣/ }).click();
  await page.getByLabel("7,7 街道").first().click();

  await page.getByRole("button", { name: /新規軍令/ }).click();
  await expect(page.getByRole("button", { name: /斥候を派遣/ })).toBeDisabled();
  await expect(page.getByText(/同時派遣上限（2隊）/)).toBeVisible();
});
