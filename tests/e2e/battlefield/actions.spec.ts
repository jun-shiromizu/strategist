import { expect, test } from "../fixtures/game";

test("BATTLE-025: #44-1 同じ戦場を選び直すと戦闘報告一覧が折りたたまれる", async ({ page }) => {
  await page.goto("/");
  const briefing = page.getByRole("dialog", { name: "新しい軍議" });
  await briefing.getByRole("radio", { name: /^ハード/ }).check();
  await briefing.getByRole("button", { name: /河畔の戦いの編成を決める/ }).click();
  await page.getByRole("button", { name: /おまかせ/ }).click();
  const details = page.locator(".combat-reports");
  await details.locator("summary").click();
  await expect(details).toHaveAttribute("open", "");
  await page.getByRole("button", { name: "新しい軍議" }).click();
  await briefing.getByRole("button", { name: /河畔の戦いの編成を決める/ }).click();
  await page.getByRole("button", { name: /おまかせ/ }).click();
  await expect(details).not.toHaveAttribute("open", "");
  await expect(details.locator("summary")).toHaveText("過去の戦闘報告（0件）");
});

for (const [id, width, height] of [["BATTLE-023", 443, 960], ["BATTLE-024", 960, 443]] as const) {
  test(`${id}: #44-1 #44-2 #44-3 #44-4 戦闘報告と凡例が変化しても地図が動かない`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
    await page.goto("/");
    await page.clock.pauseAt(new Date("2026-01-02T00:00:00Z"));
    const briefing = page.getByRole("dialog", { name: "新しい軍議" });
    await briefing.getByRole("radio", { name: /^ハード/ }).check();
    await briefing.getByRole("button", { name: /河畔の戦いの編成を決める/ }).click();
    await page.getByRole("button", { name: /おまかせ/ }).click();
    await page.getByRole("button", { name: "⚔ 開戦" }).click();

    const map = page.getByRole("img", { name: "情報制限付き戦場マップ" });
    const tile = map.locator(".map-tile").first();
    const summary = page.locator(".combat-reports summary");
    const details = page.locator(".combat-reports");
    const legend = page.getByText("点線は過去の戦闘報告");
    // 縦長では過去の戦闘報告と凡例がメニューに退避している
    if (height > width) await page.getByText("メニュー", { exact: true }).click();
    await expect(summary).toHaveText("過去の戦闘報告（0件）");
    await expect(details).not.toHaveAttribute("open", "");
    await expect(legend).toBeHidden();
    const initialMap = await map.boundingBox();
    const initialTile = await tile.boundingBox();
    expect(initialMap).not.toBeNull();
    expect(initialTile).not.toBeNull();
    const expectMapStable = async () => {
      expect(await map.boundingBox()).toEqual(initialMap);
      expect(await tile.boundingBox()).toEqual(initialTile);
    };
    const assertReportCountMatchesList = async () => {
      const count = await page.locator(".combat-report-list > span").count();
      await expect(summary).toHaveText(`過去の戦闘報告（${count}件）`);
      return count;
    };

    await page.clock.runFor(70_000);
    expect(await assertReportCountMatchesList()).toBeGreaterThan(0);
    await expect(legend).toBeVisible();
    await expectMapStable();
    await summary.focus();
    await page.keyboard.press("Enter");
    await expect(details).toHaveAttribute("open", "");
    await expectMapStable();
    await page.clock.runFor(20_000);
    await assertReportCountMatchesList();
    await expectMapStable();
    await page.clock.runFor(10_000);
    await assertReportCountMatchesList();
    await expectMapStable();
    const list = page.getByRole("region", { name: "過去の戦闘報告" });
    for (let index = 0; index < 12 && !(await list.evaluate((element) =>
      element.scrollHeight > element.clientHeight,
    )); index += 1) {
      await page.clock.runFor(10_000);
      await assertReportCountMatchesList();
      await expectMapStable();
    }
    await expect.poll(() => list.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
    await list.focus();
    await page.keyboard.press("End");
    await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await summary.focus();
    await page.keyboard.press("Enter");
    await expect(details).not.toHaveAttribute("open", "");
    await expectMapStable();
  });
}

test("BATTLE-001: 開戦時は未発見の敵を表示しない", async ({ gamePage: page }) => {
  await expect(page.getByText("停止中")).toBeVisible();
  await expect(page.getByRole("img", { name: "情報制限付き戦場マップ" })).toBeVisible();
  await expect(page.locator('[aria-label^="視認中の敵 ("]')).toHaveCount(0);
  await expect(page.getByText("敵先鋒")).toHaveCount(0);
  await expect(page.getByText(/実線は味方部隊が視認中の敵/)).toBeVisible();
  await page.getByRole("button", { name: /斥候報告/ }).click();
  await expect(page.getByRole("dialog", { name: "斥候報告" }))
    .toContainText("報告はまだありません。");
});

test("BATTLE-002: 時間を再開・停止し速度を変更する", async ({ gamePage: page }) => {
  await page.getByRole("button", { name: "4x" }).click();
  await expect(page.getByRole("button", { name: "4x" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "▶ 再開" }).click();
  await page.clock.runFor(1000);
  await expect(page.locator("header").getByText("06:00:04")).toBeVisible();
  await page.getByRole("button", { name: "Ⅱ 停止" }).click();
  await page.clock.runFor(1000);
  await expect(page.locator("header").getByText("06:00:04")).toBeVisible();
  await expect(page.getByText("停止中")).toBeVisible();
  await page.getByRole("button", { name: /新規軍令/ }).click();
  await expect(page.getByRole("dialog", { name: "新規軍令" })).toBeVisible();
  await page.getByRole("button", { name: "軍令を閉じる" }).click();
});

test("BATTLE-003: 通行不能な地点を拒否して斥候を派遣する", async ({ gamePage: page }) => {
  await page.getByRole("button", { name: /新規軍令/ }).click();
  await page.getByRole("button", { name: "斥候を派遣" }).click();
  await expect(page.getByRole("status")).toContainText("斥候の行き先を選択");
  await page.locator('g[aria-label="11,1 河川"]').click();
  await expect(page.getByRole("alert")).toContainText("河川は通行できません");
  await page.locator('g[aria-label="6,7 街道"]').click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveCount(0);
  await expect(page.getByText(/本陣から斥候を地点 \(6, 7\) へ派遣しました/)).toBeVisible();
});

test("BATTLE-004: 命令は伝令が到着してから部隊に反映される", async ({ gamePage: page }) => {
  await page.getByRole("button", { name: /新規軍令/ }).click();
  await page.getByRole("button", { name: "武将に命令" }).click();
  await page.locator('g[aria-label^="中軍・"]').click();
  await page.getByRole("button", { name: "待機せよ" }).click();
  await page.getByRole("button", { name: "敵を見たらこちらから仕掛けるな" }).click();

  await page.getByRole("button", { name: "部隊", exact: true }).click();
  let unit = page.getByRole("dialog", { name: "味方部隊" }).getByRole("listitem").filter({ hasText: "中軍" });
  await expect(unit).toContainText("現在の命令：なし");
  await page.getByRole("button", { name: "閉じる" }).click();
  await page.getByRole("button", { name: "▶ 再開" }).click();
  await page.clock.runFor(5000);
  await page.getByRole("button", { name: "Ⅱ 停止" }).click();
  await page.getByRole("button", { name: "部隊", exact: true }).click();
  unit = page.getByRole("dialog", { name: "味方部隊" }).getByRole("listitem").filter({ hasText: "中軍" });
  await expect(unit).toContainText("現在の命令：待機せよ");
});

test("BATTLE-005: 新しい戦場を選ぶと時間と速度を初期化する", async ({ gamePage: page }) => {
  await page.getByRole("button", { name: "4x" }).click();
  await page.getByRole("button", { name: "▶ 再開" }).click();
  await page.clock.runFor(1000);
  await expect(page.locator("header").getByText("06:00:04")).toBeVisible();
  await page.getByRole("button", { name: "新しい軍議" }).click();
  await page.getByRole("dialog", { name: "新しい軍議" })
    .getByRole("button", { name: /田字路の戦いの編成を決める/ }).click();
  await page.getByRole("button", { name: /おまかせ/ }).click();
  await expect(page.getByRole("heading", { name: /田字路の戦い/ })).toBeVisible();
  await expect(page.locator("header").getByText("06:00:00")).toBeVisible();
  await expect(page.getByText("開戦前", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "1x" })).toHaveAttribute("aria-pressed", "true");
});

test("BATTLE-006: 斥候の発見は報告が到着するまで表示されない", async ({ gamePage: page }) => {
  await page.getByRole("button", { name: /新規軍令/ }).click();
  await page.getByRole("button", { name: "斥候を派遣" }).click();
  await page.locator('g[aria-label="16,5 平地"]').click();
  await page.getByRole("button", { name: "▶ 再開" }).click();
  await page.clock.runFor(40_000);
  await expect(page.getByRole("button", { name: "斥候報告 (0)" })).toBeVisible();
  await page.clock.runFor(12_000);
  await page.getByRole("button", { name: "斥候報告 (1)" }).click();
  const report = page.getByRole("dialog", { name: "斥候報告" });
  await expect(report).toContainText("敵中軍");
  await expect(report).toContainText("兵力推定");
  await expect(report).toContainText("信頼度");
  await expect(report).toContainText("敵将：曹湛（均衡型らしい）");
  await expect(report.getByText("武力")).toHaveCount(0);
  await expect(report).toContainText("観測 06:00:26 · 到着 06:00:52");
  await expect(report).toContainText("目的地：地点 (16, 5)");
  await expect(report).toContainText("発見場所（斥候）：地点");
  await expect(report).toContainText("敵の位置：地点");
  await expect(report).toContainText("帰還理由：敵発見のため帰還");
  await page.clock.runFor(40_000);
  await expect(report).toContainText("1分6秒前の情報");
});

test("BATTLE-026: #69-1 #69-4 縦長画面でマップが画面幅いっぱいで、終局前後も実寸が変わらない", async ({ gamePage: page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // スクロール位置に依存しないよう、文書上の座標で比較する
  const mapRect = () => page.locator("svg.battlefield").evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x + window.scrollX, y: rect.y + window.scrollY, width: rect.width, height: rect.height };
  });
  const before = await mapRect();
  expect(before.x).toBe(0);
  expect(before.width).toBe(390);

  await page.getByText("メニュー", { exact: true }).click();
  await page.getByRole("button", { name: /新規軍令/ }).click();
  await page.getByRole("button", { name: "武将に命令" }).click();
  await expect(page.locator("details.portrait-menu")).not.toHaveAttribute("open", "");
  await page.locator('g[aria-label^="中軍・"]').click();
  await page.getByRole("button", { name: "攻撃せよ" }).click();
  await page.getByRole("button", { name: "敵を見たら撃破した上で作戦遂行せよ" }).click();
  await page.locator('g[aria-label="19,7 平地"]').click();
  await page.getByRole("button", { name: "▶ 再開" }).click();
  const outcome = page.getByRole("heading", { name: /戦場の種明かし/ });
  for (let elapsed = 0; elapsed < 600_000 && await outcome.count() === 0; elapsed += 10_000) {
    await page.clock.runFor(10_000);
  }

  const controls = page.getByRole("region", { name: "時間操作" });
  await expect(page.locator("header")).toContainText(/勝利|引き分け|敗北/);
  await expect(controls.getByLabel("時刻を選択")).toBeVisible();
  await expect(controls.getByText(/振り返り時刻/)).toBeVisible();
  await expect(page.getByRole("img", { name: /実際の戦場マップ/ })).toBeVisible();
  const after = await mapRect();
  expect(after).toEqual(before);
});

test("BATTLE-027: #73-1 縦長の案内と実際の戦闘バナーでマップが動かず重ならない", async ({ page }) => {
  await page.setViewportSize({ width: 443, height: 960 });
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.goto("/");
  await page.clock.pauseAt(new Date("2026-01-02T00:00:00Z"));
  await page.getByRole("dialog", { name: "新しい軍議" })
    .getByRole("button", { name: /河畔の戦いの編成を決める/ }).click();
  await page.getByRole("button", { name: /おまかせ/ }).click();
  await page.getByRole("button", { name: "⚔ 開戦" }).click();
  await page.getByRole("button", { name: "Ⅱ 停止" }).click();

  const map = page.locator("svg.battlefield");
  const documentPosition = () => map.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x + window.scrollX, y: rect.y + window.scrollY, width: rect.width, height: rect.height };
  });
  const before = await documentPosition();
  const statusArea = page.locator(".portrait-status-area");
  await expect(statusArea).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  await page.getByRole("button", { name: /新規軍令/ }).click();
  await page.getByRole("button", { name: "斥候を派遣" }).click();

  await expect(statusArea).toContainText("斥候の行き先を選択");
  expect(await documentPosition()).toEqual(before);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.locator(".topbar h1")).toBeInViewport();
  await statusArea.getByRole("button", { name: "取消" }).click();

  await page.getByRole("button", { name: /新規軍令/ }).click();
  await page.getByRole("button", { name: "武将に命令" }).click();
  await page.locator('g[aria-label^="中軍・"]').click();
  await page.getByRole("button", { name: "攻撃せよ" }).click();
  await page.getByRole("button", { name: "敵を見たら撃破した上で作戦遂行せよ" }).click();
  await page.locator('g[aria-label="16,7 街道"]').click();
  expect(await documentPosition()).toEqual(before);

  await page.getByRole("button", { name: "4x" }).click();
  await page.getByRole("button", { name: "▶ 再開" }).click();
  const banner = statusArea.locator(".battle-banner");
  for (let tick = 0; tick < 1000 && await banner.count() === 0; tick += 1) {
    await page.clock.runFor(250);
  }

  await expect(banner).toBeVisible();
  expect(await documentPosition()).toEqual(before);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  const bannerRect = await banner.boundingBox();
  const mapRect = await map.boundingBox();
  expect(bannerRect).not.toBeNull();
  expect(mapRect).not.toBeNull();
  expect(bannerRect!.y + bannerRect!.height).toBeLessThanOrEqual(mapRect!.y);
  await expect(page.locator(".map-panel .battle-banner")).toHaveCount(0);
});

test("BATTLE-028: #73-1 小画面で見えるマスにフォーカスし選択エラーを全文表示する", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.goto("/");
  await page.clock.pauseAt(new Date("2026-01-02T00:00:00Z"));
  const briefing = page.getByRole("dialog", { name: "新しい軍議" });
  await briefing.getByRole("radio", { name: /^ハード/ }).check();
  await briefing.getByRole("button", { name: /河畔の戦いの編成を決める/ }).click();
  await page.getByRole("button", { name: /おまかせ/ }).click();
  await page.getByRole("button", { name: "⚔ 開戦" }).click();

  const statusArea = page.locator(".portrait-status-area");
  const initialStatusHeight = await statusArea.evaluate((element) => element.getBoundingClientRect().height);
  await page.getByRole("button", { name: /新規軍令/ }).click();
  await page.getByRole("button", { name: "斥候を派遣" }).click();

  const focusedTile = page.locator('.map-tile[role="button"]:focus');
  await expect(focusedTile).toHaveCount(1);
  const focusedBounds = await focusedTile.boundingBox();
  expect(focusedBounds).not.toBeNull();
  expect(focusedBounds!.x).toBeGreaterThanOrEqual(-1);
  expect(focusedBounds!.y).toBeGreaterThanOrEqual(-1);
  expect(focusedBounds!.x + focusedBounds!.width).toBeLessThanOrEqual(321);
  expect(focusedBounds!.y + focusedBounds!.height).toBeLessThanOrEqual(569);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  const target = page.getByLabel("16,5 平地", { exact: true });
  await expect(target).toBeInViewport();
  await target.click();
  await page.getByRole("button", { name: /新規軍令/ }).click();
  await page.getByRole("button", { name: "斥候を派遣" }).click();
  await page.getByLabel("16,5 平地", { exact: true }).click();

  const error = statusArea.getByRole("alert");
  await expect(error).toHaveText("その地点へはすでに斥候が向かっています。別の地点を選んでください。");
  expect(await statusArea.evaluate((element) => element.getBoundingClientRect().height)).toBe(initialStatusHeight);
  const visibility = await error.evaluate((element) => {
    const area = element.closest(".portrait-status-area")!;
    const errorRect = element.getBoundingClientRect();
    const areaRect = area.getBoundingClientRect();
    return {
      top: errorRect.top >= areaRect.top,
      bottom: errorRect.bottom <= areaRect.bottom,
      contentFits: element.scrollHeight <= element.clientHeight,
    };
  });
  expect(visibility).toEqual({ top: true, bottom: true, contentFits: true });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("BATTLE-007: 終戦後に実際の戦場と記録を振り返る", async ({ gamePage: page }) => {
  await page.getByRole("button", { name: /新規軍令/ }).click();
  await page.getByRole("button", { name: "武将に命令" }).click();
  await page.locator('g[aria-label^="中軍・"]').click();
  await page.getByRole("button", { name: "攻撃せよ" }).click();
  await page.getByRole("button", { name: "敵を見たら撃破した上で作戦遂行せよ" }).click();
  await page.locator('g[aria-label="19,7 平地"]').click();
  await page.getByRole("button", { name: "▶ 再開" }).click();
  const outcome = page.getByRole("heading", { name: /戦場の種明かし/ });
  for (let elapsed = 0; elapsed < 600_000 && await outcome.count() === 0; elapsed += 10_000) {
    await page.clock.runFor(10_000);
  }
  await expect(outcome).toBeVisible();
  await expect(page.getByRole("img", { name: /実際の戦場マップ/ })).toBeVisible();
  await page.getByRole("button", { name: "種明かしの詳細" }).click();
  const details = page.getByRole("dialog", { name: "種明かしの詳細" });
  await expect(details).toContainText("実際の出来事");
  await expect(details).toContainText("味方");
  await expect(details).toContainText("敵");
});

test("BATTLE-008: 軍令をキーボードで取り消せる", async ({ gamePage: page }) => {
  await page.getByRole("button", { name: /新規軍令/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "新規軍令" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "新規軍令" })).toHaveCount(0);
});

test("BATTLE-009: 短い画面でも凡例の説明を全文読める", async ({ gamePage: page }) => {
  await page.setViewportSize({ width: 700, height: 500 });
  const footer = page.locator(".map-footer");

  await expect(footer).toBeVisible();
  await expect.poll(() => footer.evaluate((element) => {
    const content = [element, ...element.querySelectorAll("span")];
    return content.every((item) =>
      item.scrollWidth <= item.clientWidth && item.scrollHeight <= item.clientHeight,
    );
  })).toBe(true);
});

test("BATTLE-010: 縦長画面でも凡例の説明を最後まで読める", async ({ gamePage: page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  const footer = page.locator(".map-footer");

  await page.getByText("メニュー", { exact: true }).click();
  await expect(footer).toBeVisible();
  await expect(footer).toContainText("敵＝敵本陣");
  await expect.poll(() => footer.evaluate((element) => {
    const content = [element, ...element.querySelectorAll("span")];
    return content.every((item) =>
      item.scrollWidth <= item.clientWidth && item.scrollHeight <= item.clientHeight,
    );
  })).toBe(true);
});

test("BATTLE-011: 部隊一覧で武将の性格と能力値、総大将の状態を確認する", async ({ gamePage: page }) => {
  await expect(page.locator('[aria-label="総大将 劉烈 兵力100"]')).toBeVisible();
  await expect(page.locator('[aria-label="敵総大将 敵将・董厳 兵力100"]')).toBeVisible();
  await expect(page.getByText("総大将", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "部隊", exact: true }).click();
  const units = page.getByRole("dialog", { name: "味方部隊" });
  await expect(units).toContainText("総大将 · 劉烈");
  await expect(units).toContainText("100兵 · 本陣を守備");
  await expect(units).toContainText("命令対象外");
  const vanguard = units.locator(".report-list li").filter({ hasText: "先鋒隊 · 夏侯明" });
  await expect(vanguard).toContainText("性格：勇猛");
  await vanguard.getByText("能力値の詳細").click();
  await expect(vanguard).toContainText("武力78");
});

async function issueMoveOrder(page: import("@playwright/test").Page, unitName: string, destination: string) {
  await page.getByRole("button", { name: /新規軍令/ }).click();
  await page.getByRole("button", { name: "武将に命令" }).click();
  await page.locator(`g[aria-label^="${unitName}・"]`).click();
  await page.getByRole("button", { name: "移動せよ" }).click();
  await page.getByRole("button", { name: "敵を見たらこちらから仕掛けるな" }).click();
  await page.locator(`g[aria-label="${destination}"]`).click();
}

async function issueWaitOrder(page: import("@playwright/test").Page, unitName: string) {
  await page.getByRole("button", { name: /新規軍令/ }).click();
  await page.getByRole("button", { name: "武将に命令" }).click();
  await page.locator(`g[aria-label^="${unitName}・"]`).click();
  await page.getByRole("button", { name: "待機せよ" }).click();
  await page.getByRole("button", { name: "敵を見たらこちらから仕掛けるな" }).click();
}

test("BATTLE-012: 命令目的地と伝令到着見込みを確認する", async ({ gamePage: page }) => {
  await issueMoveOrder(page, "中軍", "9,7 街道");
  const firstDestination = page.getByLabel("中軍の命令目的地 (9, 7)");
  await expect(firstDestination).toBeVisible();

  await page.getByRole("button", { name: "部隊", exact: true }).click();
  const unit = page.getByRole("dialog", { name: "味方部隊" })
    .getByRole("listitem").filter({ hasText: "中軍" });
  await expect(unit).toContainText("命令の目的地：(9, 7)");
  await expect(unit).toContainText("伝令の到着見込み：あと約4秒");
  await page.getByRole("button", { name: "閉じる" }).click();

  await page.getByRole("button", { name: "▶ 再開" }).click();
  await page.clock.runFor(4000);
  await expect(firstDestination).toBeVisible();
  await page.clock.runFor(9000);
  await expect(firstDestination).toHaveCount(0);
});

test("BATTLE-013: 新しい命令で古い目的地マーカーを置き換える", async ({ gamePage: page }) => {
  await issueMoveOrder(page, "中軍", "9,7 街道");
  await issueMoveOrder(page, "中軍", "8,7 街道");

  await expect(page.getByLabel("中軍の命令目的地 (9, 7)")).toHaveCount(0);
  await expect(page.getByLabel("中軍の命令目的地 (8, 7)")).toBeVisible();
  await page.getByRole("button", { name: "部隊", exact: true }).click();
  const unit = page.getByRole("dialog", { name: "味方部隊" })
    .getByRole("listitem").filter({ hasText: "中軍" });
  await expect(unit).toContainText("命令の目的地：(8, 7)");
});

test("BATTLE-014: 同じ目的地でも命令した部隊を判別する", async ({ gamePage: page }) => {
  await issueMoveOrder(page, "中軍", "9,7 街道");
  await issueMoveOrder(page, "先鋒隊", "9,7 街道");

  const middleMarker = page.getByLabel("中軍の命令目的地 (9, 7)");
  const vanguardMarker = page.getByLabel("先鋒隊の命令目的地 (9, 7)");
  await expect(middleMarker).toBeVisible();
  await expect(vanguardMarker).toBeVisible();
  const [middleBox, vanguardBox] = await Promise.all([
    middleMarker.boundingBox(),
    vanguardMarker.boundingBox(),
  ]);
  if (!middleBox || !vanguardBox) throw new Error("Command destination markers were not visible");
  expect(Math.hypot(middleBox.x - vanguardBox.x, middleBox.y - vanguardBox.y))
    .toBeGreaterThan(10);
});

test("BATTLE-015: 待機命令の到着前は現在地を固定の目的地として表示しない", async ({ gamePage: page }) => {
  await issueWaitOrder(page, "中軍");

  await expect(page.locator(".command-destination-marker")).toHaveCount(0);
  await page.getByRole("button", { name: "部隊", exact: true }).click();
  const unit = page.getByRole("dialog", { name: "味方部隊" })
    .getByRole("listitem").filter({ hasText: "中軍" });
  await expect(unit).toContainText("命令の目的地：命令到着時の現在地");
  await expect(unit).toContainText("伝令の到着見込み：あと約4秒");
});

test("BATTLE-016: 味方部隊をクリックして状態を確認し命令を選ぶ", async ({ gamePage: page }) => {
  await page.locator('g[aria-label^="中軍・"]').click();

  const dialog = page.getByRole("dialog", { name: "命令を選択" });
  const status = dialog.getByRole("group", { name: "中軍の状態" });
  await expect(status).toContainText(/兵力 \d+ · 士気 \d+ · 疲労 \d+/);
  await expect(status).toContainText("現在の命令：なし");
  await expect(dialog.getByRole("button", { name: /^攻撃せよ/ })).toBeVisible();
});

test("BATTLE-017: 部隊選択後の命令を発令せずに取り消す", async ({ gamePage: page }) => {
  await page.locator('g[aria-label^="中軍・"]').click();
  const dialog = page.getByRole("dialog", { name: "命令を選択" });
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole("button", { name: "部隊", exact: true }).click();
  const unit = page.getByRole("dialog", { name: "味方部隊" })
    .getByRole("listitem").filter({ hasText: "中軍" });
  await expect(unit).toContainText("現在の命令：なし");
  await expect(unit).not.toContainText("命令の目的地：");
});

test("BATTLE-018: ハードモードの中断中は戦況を隠しヘルプ後も状態を保つ", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.goto("/");
  await page.clock.pauseAt(new Date("2026-01-02T00:00:00Z"));

  const briefing = page.getByRole("dialog", { name: "新しい軍議" });
  await briefing.getByRole("radio", { name: /ハード/ }).click();
  await briefing.getByRole("button", { name: /河畔の戦いの編成を決める/ }).click();
  await page.getByRole("button", { name: /おまかせ/ }).click();
  await expect(page.getByText("モード：ハード")).toBeVisible();
  await expect(page.getByText("開戦前", { exact: true })).toBeVisible();
  await issueWaitOrder(page, "中軍");
  await expect(page.getByText(/初期軍令を申し合わせました/)).toBeVisible();
  await expect(page.locator("header").getByText("06:00:00")).toBeVisible();

  await page.getByRole("button", { name: "⚔ 開戦" }).click();
  const pauseDialog = page.getByRole("dialog", { name: "中断中" });
  await page.getByRole("button", { name: "ヘルプ" }).click();
  const activeHelp = page.getByRole("dialog", { name: "ヘルプ" });
  await expect(activeHelp).toBeVisible();
  await expect(pauseDialog).toBeVisible();
  await expect(page.getByRole("img", { name: "情報制限付き戦場マップ" })).toHaveCount(0);
  await page.clock.runFor(5000);
  await expect(page.locator("header").getByText("06:00:00")).toHaveText("06:00:00");
  await activeHelp.getByRole("button", { name: "閉じる" }).click();
  await expect(pauseDialog).toHaveCount(0);

  await page.clock.runFor(3000);
  await page.getByRole("button", { name: "Ⅱ 停止" }).click();
  await expect(pauseDialog).toBeVisible();
  await expect(pauseDialog.getByRole("button")).toHaveCount(2);
  await expect(page.getByRole("img", { name: "情報制限付き戦場マップ" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "部隊", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /新規軍令/ })).toHaveCount(0);
  await expect(page.locator("header").getByText("06:00:03")).toBeHidden();

  await pauseDialog.getByRole("button", { name: "ヘルプ" }).click();
  const help = page.getByRole("dialog", { name: "ヘルプ" });
  await expect(help).toBeVisible();
  await page.clock.runFor(5000);
  await expect(page.locator("header").getByText("06:00:03")).toHaveText("06:00:03");
  await expect(page.getByRole("img", { name: "情報制限付き戦場マップ" })).toHaveCount(0);
  await help.getByRole("button", { name: "閉じる" }).click();
  await expect(pauseDialog).toBeVisible();

  await pauseDialog.getByRole("button", { name: "▶ 再開" }).click();
  await page.clock.runFor(2000);
  await expect(page.locator("header").getByText("06:00:05")).toBeVisible();
});

for (const [id, mode] of [["BATTLE-019", "イージー"], ["BATTLE-020", "ハード"]] as const) {
  test(`${id}: ${mode}で敵発見と異常なしの斥候報告から行動を確認する`, async ({ page }) => {
    await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
    await page.goto("/");
    await page.clock.pauseAt(new Date("2026-01-02T00:00:00Z"));
    const briefing = page.getByRole("dialog", { name: "新しい軍議" });
    await briefing.getByRole("radio", { name: new RegExp(`^${mode}`) }).check();
    await briefing.getByRole("button", { name: /河畔の戦いの編成を決める/ }).click();
    await page.getByRole("button", { name: /おまかせ/ }).click();
    await page.getByRole("button", { name: "⚔ 開戦" }).click();
    for (const target of ["16,5 平地", "4,7 街道"]) {
      await page.getByRole("button", { name: /新規軍令/ }).click();
      await page.getByRole("button", { name: /^斥候を派遣/ }).click();
      await page.getByRole("button", { name: target, exact: true }).press("Enter");
    }

    await page.clock.runFor(4000);
    await expect(page.getByRole("button", { name: "斥候報告 (0)" })).toBeVisible();
    await page.clock.runFor(5000);
    await page.getByRole("button", { name: "斥候報告 (1)" }).click();
    const reports = page.getByRole("dialog", { name: "斥候報告" });
    const clearReport = reports.locator(".report-list li").filter({ hasText: "帰還理由：目的地到達" });
    await expect(clearReport).toContainText("異常なし");
    await expect(clearReport).toContainText("目的地：地点 (4, 7)");
    await expect(clearReport).toContainText("到達地点：地点 (4, 7)");
    await expect(clearReport).toContainText("帰還理由：目的地到達（異常なし）で帰還");
    await expect(clearReport).toContainText("観測 06:00:04 · 到着 06:00:09");
    await expect(clearReport).not.toContainText("兵力推定");
    await reports.getByRole("button", { name: "閉じる" }).click();

    await page.clock.runFor(43_000);
    await page.getByRole("button", { name: "斥候報告 (2)" }).click();
    const enemyReport = reports.locator(".report-list li").filter({ hasText: "帰還理由：敵発見" });
    await expect(enemyReport).toContainText("目的地：地点 (16, 5)");
    await expect(enemyReport).toContainText("発見場所（斥候）：地点");
    await expect(enemyReport).toContainText("敵の位置：地点");
    await expect(enemyReport).toContainText("帰還理由：敵発見のため帰還");
    await expect(enemyReport).toContainText("観測 06:00:26 · 到着 06:00:52");
    await reports.getByRole("button", { name: "閉じる" }).click();

    await page.getByRole("button", { name: "戦況記録" }).click();
    const log = page.getByRole("dialog", { name: "戦況記録" });
    await expect(log).toContainText("目的地：地点 (4, 7)。到達地点：地点 (4, 7)。帰還理由：目的地到達（異常なし）で帰還。観測 06:00:04 · 到着 06:00:09");
    await expect(log).toContainText("目的地：地点 (16, 5)");
    await expect(log).toContainText("帰還理由：敵発見のため帰還。観測 06:00:26 · 到着 06:00:52");
  });
}

test("BATTLE-021: ハードで斥候の経路観測を帰還後に地図へ反映する", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.goto("/");
  await page.clock.pauseAt(new Date("2026-01-02T00:00:00Z"));
  const briefing = page.getByRole("dialog", { name: "新しい軍議" });
  await briefing.getByRole("radio", { name: /^ハード/ }).check();
  await briefing.getByRole("button", { name: /河畔の戦いの編成を決める/ }).click();
  await page.getByRole("button", { name: /おまかせ/ }).click();
  await page.getByRole("button", { name: "⚔ 開戦" }).click();
  await page.getByRole("button", { name: /新規軍令/ }).click();
  await page.getByRole("button", { name: /^斥候を派遣/ }).click();
  await page.getByRole("button", { name: "4,7 街道", exact: true }).press("Enter");

  await page.clock.runFor(4000);
  const middle = page.locator('g[aria-label^="中軍・"]');
  await expect(middle).toHaveAttribute("aria-label", /4秒前の報告/);
  await page.clock.runFor(5000);
  await expect(page.getByRole("button", { name: "斥候報告 (1)" })).toBeVisible();
  await expect(middle).not.toHaveAttribute("aria-label", /9秒前の報告/);
  await expect(middle).toHaveAttribute("aria-label", /[0-8]秒前の報告/);

  await page.getByRole("button", { name: "戦況記録" }).click();
  const log = page.getByRole("dialog", { name: "戦況記録" });
  const summary = log.locator("summary").filter({ hasText: /経路観測 \d+件/ });
  await expect(summary).toHaveCount(1);
  const group = summary.locator("..");
  await expect(group).not.toHaveAttribute("open", "");
  await summary.click();
  await expect(group).toHaveAttribute("open", "");
  await expect(group).toContainText(/経路報告：斥候第1隊。\d+地点を観測、うち\d+地点は異常なし（敵影なし）。観測 06:00:\d{2}〜06:00:\d{2} · 到着 06:00:09/);
  await summary.press("Tab");
  await expect(group.getByRole("region", { name: "経路観測の報告一覧" })).toBeFocused();
  await summary.focus();
  await summary.press("Enter");
  await expect(group).not.toHaveAttribute("open", "");
});

test("BATTLE-022: ハードで定期報告が到着後に部隊の行動と鮮度を更新する", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.goto("/");
  await page.clock.pauseAt(new Date("2026-01-02T00:00:00Z"));
  const briefing = page.getByRole("dialog", { name: "新しい軍議" });
  await briefing.getByRole("radio", { name: /^ハード/ }).check();
  await briefing.getByRole("button", { name: /田字路の戦いの編成を決める/ }).click();
  await page.getByRole("button", { name: /おまかせ/ }).click();
  await page.getByRole("button", { name: "⚔ 開戦" }).click();
  await page.clock.runFor(60_000);
  await page.getByRole("button", { name: "部隊", exact: true }).click();
  const units = page.getByRole("dialog", { name: "味方部隊" });
  const vanguard = units.getByRole("listitem").filter({ hasText: "先鋒隊" });
  const middle = units.getByRole("listitem").filter({ hasText: "中軍" });
  await expect(vanguard).toContainText("行動：待機中（1分0秒前の報告）");
  await page.clock.runFor(10_000);
  await expect(vanguard).toContainText("行動：待機中（10秒前の報告）");
  await expect(vanguard).toContainText("10秒前の報告 · 位置");
  await expect(middle).toContainText("行動：待機中（1分10秒前の報告）");
  await expect(page.locator('g[aria-label^="先鋒隊・"]')).toHaveAttribute("aria-label", /10秒前の報告/);
});
