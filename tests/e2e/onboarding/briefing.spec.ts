import { expect, test } from "../fixtures/game";

test("GUIDE-001: 初回案内から戦場を選んで対局を始める", async ({ page }) => {
  await page.goto("/");

  const briefing = page.getByRole("dialog", { name: "新しい軍議" });
  await expect(briefing).toContainText("勝利条件");
  await expect(briefing).toContainText("敵総大将を倒して敵本陣を占拠すれば勝利");
  await expect(briefing).toContainText("両軍の本陣には総大将（兵力100名）がいます");
  await expect(briefing).toContainText("地図の「総」は総大将");
  await expect(briefing).toContainText("敵の位置は、味方の視認や斥候の報告で分かります");
  await expect(briefing).toContainText("命令は伝令が届けて初めて有効になります");
  await expect(briefing).toContainText("命令が届くまでは、武将が状況に応じて独自に行動します");
  await briefing.getByRole("button", { name: /田字路の戦いの編成を決める/ }).click();
  await page.getByRole("button", { name: /おまかせ/ }).click();

  await expect(page.getByRole("dialog", { name: "新しい軍議" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /田字路の戦い/ })).toBeVisible();
});

test("GUIDE-004: 編成画面で軍団数と武将ごとの兵力を決めて対局を始める", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("dialog", { name: "新しい軍議" })
    .getByRole("button", { name: /河畔の戦いの編成を決める/ }).click();

  const formation = page.getByRole("dialog", { name: /編成/ });
  await expect(formation).toContainText("総兵力は1500兵で固定");
  await expect(formation).not.toContainText(/敵.{0,6}(軍団|配分)|集中型|分散型|均等型|混合型/);
  const increase = formation.getByRole("button", { name: "軍団を増やす" });
  for (let corps = 3; corps < 6; corps += 1) await increase.click();
  await expect(formation.getByText("6軍団")).toBeVisible();
  await expect(increase).toBeDisabled();
  await expect(formation.getByRole("spinbutton")).toHaveCount(6);

  await formation.getByRole("button", { name: "夏侯明の兵力を100増やす" }).click();
  await expect(formation.getByRole("alert")).toBeVisible();
  const confirm = formation.getByRole("button", { name: "この編成で開戦前軍令へ" });
  await expect(confirm).toBeDisabled();

  await formation.getByRole("button", { name: "均等配分に戻す" }).click();
  await confirm.click();
  await expect(page.getByRole("dialog", { name: /編成/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /河畔の戦い/ })).toBeVisible();
});

test("GUIDE-002: 対局中にヘルプを再表示しても状態を保つ", async ({ gamePage: page }) => {
  await page.getByRole("button", { name: "▶ 再開" }).click();
  await page.clock.runFor(2000);
  await page.getByRole("button", { name: "Ⅱ 停止" }).click();
  const timeBeforeHelp = await page.locator("header").locator("strong").textContent();
  await page.getByRole("button", { name: "ヘルプ" }).click();

  const briefing = page.getByRole("dialog", { name: "ヘルプ" });
  await expect(briefing).toContainText("勝利条件");
  await expect(briefing).toContainText("敵総大将を倒して敵本陣を占拠すれば勝利");
  await expect(briefing).toContainText("両軍の本陣には総大将（兵力100名）がいます");
  await expect(briefing).toContainText("地図の「総」は総大将");
  await expect(briefing).toContainText("命令は伝令が届けて初めて有効になります");
  await expect(briefing.getByRole("button", { name: /の編成を決める/ })).toHaveCount(0);
  await page.clock.runFor(5000);
  await briefing.getByRole("button", { name: "閉じる" }).click();

  await expect(page.getByRole("heading", { name: /河畔の戦い/ })).toBeVisible();
  await expect(page.getByText("停止中")).toBeVisible();
  await expect(page.locator("header").locator("strong")).toHaveText(timeBeforeHelp ?? "");
});

test("GUIDE-003: 命令選択時に移動・攻撃・防御の違いを説明する", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("dialog", { name: "新しい軍議" })
    .getByRole("button", { name: /河畔の戦いの編成を決める/ }).click();
  await page.getByRole("button", { name: /おまかせ/ }).click();
  await page.getByRole("button", { name: /新規軍令/ }).click();
  await page.getByRole("button", { name: "武将に命令" }).click();
  await page.locator('g[aria-label^="中軍・"]').click();

  const orders = page.getByRole("dialog", { name: "命令を選択" });
  await expect(orders).toContainText("指定地点へ進み、着いたらその場に留まります。敵を見た時の行動は次の画面で選び、到着後もその方針が続きます。");
  await expect(orders).toContainText("指定地点（または敵）へ進み、敵を撃破するまで追います。終わったらその場に留まります。");
  await expect(orders).toContainText("命令が届いた時点の場所を守ります。");
  await expect(orders).toContainText("選んだ地点へ後退します。");
});
