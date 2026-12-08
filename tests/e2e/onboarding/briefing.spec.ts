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
  await briefing.getByRole("button", { name: /田字路の戦いを開始/ }).click();

  await expect(page.getByRole("dialog", { name: "新しい軍議" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /田字路の戦い/ })).toBeVisible();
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
  await expect(briefing.getByRole("button", { name: /を開始/ })).toHaveCount(0);
  await page.clock.runFor(5000);
  await briefing.getByRole("button", { name: "閉じる" }).click();

  await expect(page.getByRole("heading", { name: /河畔の戦い/ })).toBeVisible();
  await expect(page.getByText("停止中")).toBeVisible();
  await expect(page.locator("header").locator("strong")).toHaveText(timeBeforeHelp ?? "");
});

test("GUIDE-003: 命令選択時に移動・攻撃・防御の違いを説明する", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("dialog", { name: "新しい軍議" })
    .getByRole("button", { name: /河畔の戦いを開始/ }).click();
  await page.getByRole("button", { name: /新規軍令/ }).click();
  await page.getByRole("button", { name: "武将に命令" }).click();
  await page.locator('g[aria-label^="中軍・"]').click();

  const orders = page.getByRole("dialog", { name: "命令を選択" });
  await expect(orders).toContainText("指定地点へ進みます。敵を発見した時の行動は、次の画面で選びます。");
  await expect(orders).toContainText(/「敵を見たら撃破」を選ぶと、見つけた敵に接近して攻撃します/);
  await expect(orders).toContainText("命令が届いた時点の場所を守ります。");
  await expect(orders).toContainText("選んだ地点へ後退します。");
});
