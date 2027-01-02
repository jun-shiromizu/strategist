// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "./App";

const bannerScenario = vi.hoisted(() => ({
  forceDraw: false,
  cooldownSequence: false,
  agedPauseBanner: false,
  zeroTroops: false,
  combatArrows: false,
  reportedCombat: false,
  commanderOverlap: false,
  enemyCommanderOverlap: false,
  staleEnemyReportOverlap: false,
  reportedEnemy: false,
  visibleEnemyOfficer: false,
  enemyOfficerReport: false,
  enemyOfficerReportAfterArrival: false,
  clearScoutReport: false,
  autonomyOrderDuringDispatch: false,
  pendingDynamicOrder: false,
  staleActiveOrder: false,
  routeLog: false,
  routeLogExtra: false,
}));

vi.mock("./game/engine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./game/engine")>();
  return {
    ...actual,
    getPlayerView: (state: Parameters<typeof actual.getPlayerView>[0]) => {
      const view = actual.getPlayerView(state);
      if (bannerScenario.routeLog) {
        return {
          ...view,
          events: [
            { id: "important", time: 1, text: "先鋒隊が撃破されました。", audience: "player" as const },
            { id: "route-1", time: 2, text: "経路報告：斥候 scout-1。", audience: "player" as const, kind: "route" as const },
            { id: "route-2", time: 3, text: "経路報告：斥候 scout-1。", audience: "player" as const, kind: "route" as const },
            { id: "first", time: 4, text: "経路報告：初発見：敵先鋒。", audience: "player" as const, kind: "route" as const, firstDiscoveries: ["敵先鋒"] },
            ...(bannerScenario.routeLogExtra
              ? [{ id: "route-3", time: 5, text: "経路報告：斥候 scout-2。", audience: "player" as const, kind: "route" as const }]
              : []),
          ],
        };
      }
      if (bannerScenario.pendingDynamicOrder) {
        return {
          ...view,
          pendingOrders: [{
            unitId: "p2",
            order: { kind: "wait", target: null, issuedAt: view.time },
            arrivalEstimateSeconds: 4,
          }],
        };
      }
      if (bannerScenario.staleActiveOrder) {
        return {
          ...view,
          units: view.units.map((unit) => unit.id === "p2"
            ? {
              ...unit,
              order: {
                id: "older-order",
                kind: "move",
                target: { x: 8, y: 6 },
                issuer: "player",
                issuedAt: view.time,
              },
              latestArrivedPlayerOrderId: "newer-order",
            }
            : unit),
        };
      }
      if (bannerScenario.autonomyOrderDuringDispatch) {
        return {
          ...view,
          units: view.units.map((unit) => unit.id === "p2"
            ? {
              ...unit,
              order: {
                kind: "retreat",
                target: { x: 1, y: 6 },
                issuer: "autonomy",
                issuedAt: view.time + 1,
              },
            }
            : unit),
          pendingOrders: [{
            unitId: "p2",
            order: {
              kind: "move",
              target: { x: 8, y: 6 },
              issuedAt: view.time,
            },
            arrivalEstimateSeconds: 4,
          }],
        };
      }
      if (bannerScenario.commanderOverlap) {
        return {
          ...view,
          units: view.units.map((unit, index) => index === 0 ? { ...unit, x: 1, y: 6 } : unit),
        };
      }
      if (bannerScenario.enemyCommanderOverlap) {
        return {
          ...view,
          visibleEnemies: [{ unitId: "e1", x: 18, y: 6 }],
          visibleEnemyEstimates: [{ unitId: "e1", estimatedTroops: 500 }],
        };
      }
      if (bannerScenario.staleEnemyReportOverlap) {
        return {
          ...view,
          knownEnemies: [{
            unitId: "e1",
            name: "敵先鋒",
            x: 18,
            y: 6,
            estimatedTroops: 500,
            observedAt: 0,
            confidence: 1,
            estimatedRange: [400, 600],
          }],
          visibleEnemies: [{ unitId: "e1", x: 15, y: 5 }],
          visibleEnemyEstimates: [{ unitId: "e1", estimatedTroops: 500 }],
        };
      }
      if (bannerScenario.reportedEnemy) {
        return {
          ...view,
          knownEnemies: [{
            unitId: "e1",
            name: "敵先鋒",
            x: 15,
            y: 5,
            estimatedTroops: 500,
            observedAt: 0,
            confidence: 85,
            estimatedRange: [425, 575],
          }],
          visibleEnemies: [],
        };
      }
      if (bannerScenario.visibleEnemyOfficer) {
        return {
          ...view,
          visibleEnemyOfficers: [{ unitId: "e1", officerName: "韓烈", tendency: "勇猛らしい" }],
          visibleEnemies: [{ unitId: "e1", x: 15, y: 5 }],
          visibleEnemyEstimates: [{ unitId: "e1", estimatedTroops: 500 }],
        };
      }
      if (bannerScenario.clearScoutReport) {
        return {
          ...view,
          reports: [{
            kind: "clear", id: "clear-report", observedAt: 4, arrivedAt: 8,
            scoutContext: { destination: { x: 3, y: 6 }, position: { x: 3, y: 6 }, returnReason: "destination-reached" },
          }],
        };
      }
      if (bannerScenario.enemyOfficerReport) {
        return {
          ...view,
          reports: [{
            id: "officer-report",
            unitId: "e1",
            name: "敵先鋒",
            officerName: "韓烈",
            officerTendency: "勇猛らしい",
            x: 16,
            y: 4,
            estimatedTroops: 500,
            observedAt: 0,
            arrivedAt: 10,
            confidence: 80,
            estimatedRange: [400, 600],
            scoutContext: {
              destination: { x: 18, y: 6 },
              position: { x: 13, y: 4 },
              returnReason: bannerScenario.enemyOfficerReportAfterArrival ? "destination-reached" : "enemy-found",
            },
          }],
        };
      }
      if (bannerScenario.reportedCombat) {
        return {
          ...view, time: 15,
          reportedAttacks: [{
            attackerUnitId: "p1", targetUnitId: "e1",
            attackerPosition: { x: 7, y: 4 }, targetPosition: { x: 8, y: 4 },
            attackerFaction: "player" as const, attackerName: "先鋒隊", targetName: "敵先鋒", observedAt: 5,
          }],
        };
      }
      if (!bannerScenario.combatArrows || state.time === 0) return view;
      return {
        ...view,
        visibleEnemies: [{ unitId: "e1", x: 15, y: 5 }],
        visibleAttacks: [{ attackerUnitId: "p1", targetUnitId: "e1" }],
      };
    },
    tick: (state: Parameters<typeof actual.tick>[0]) => {
      if (bannerScenario.forceDraw) {
        for (const unit of state.units) if (!unit.isCommander) unit.troops = 0;
      }
      const next = actual.tick(state);
      if (bannerScenario.agedPauseBanner) {
        const bannerTextByTime: Record<number, string> = {
          1: "先鋒隊、交戦開始！",
          2: "敵先鋒、本陣に接近！",
        };
        const bannerText = bannerTextByTime[next.time];
        if (bannerText) {
          next.events.push({
            id: `aged-pause-banner-${next.time}`,
            time: next.time,
            text: bannerText,
            audience: "player",
            banner: bannerText,
          });
        }
        return next;
      }
      if (bannerScenario.cooldownSequence) {
        const bannerTextByTime: Record<number, string> = {
          1: "敵先鋒、本陣に接近！",
          8: "敵中軍、本陣に接近！",
          12: "敵後軍、本陣に接近！",
        };
        const bannerText = bannerTextByTime[next.time];
        if (bannerText) {
          next.events.push({
            id: `cooldown-banner-${next.time}`,
            time: next.time,
            text: bannerText,
            audience: "player",
            banner: bannerText,
          });
        }
        return next;
      }
      if (next.time !== 1) return next;
      const firstUnit = next.units.find((unit) => unit.id === "p1")!;
      firstUnit.troops = bannerScenario.zeroTroops ? 0 : firstUnit.troops - 30;
      if (bannerScenario.combatArrows) {
        firstUnit.x = 15;
      }
      next.events.push(
        { id: "banner-a", time: 1, text: "a", audience: "player", banner: "先鋒隊、交戦開始！" },
        { id: "banner-b", time: 1, text: "b", audience: "player", banner: "敵先鋒を撃破！" },
        { id: "banner-c", time: 1, text: "c", audience: "enemy", banner: "敵だけが知る出来事！" },
        { id: "banner-d", time: 1, text: "d", audience: "player", banner: "敵先鋒、本陣に接近！" },
        { id: "banner-e", time: 1, text: "e", audience: "player", banner: "敵中軍、本陣に接近！" },
      );
      return next;
    },
  };
});

afterEach(() => {
  cleanup();
  bannerScenario.forceDraw = false;
  bannerScenario.cooldownSequence = false;
  bannerScenario.agedPauseBanner = false;
  bannerScenario.zeroTroops = false;
  bannerScenario.combatArrows = false;
  bannerScenario.reportedCombat = false;
  bannerScenario.commanderOverlap = false;
  bannerScenario.enemyCommanderOverlap = false;
  bannerScenario.staleEnemyReportOverlap = false;
  bannerScenario.reportedEnemy = false;
  bannerScenario.visibleEnemyOfficer = false;
  bannerScenario.enemyOfficerReport = false;
  bannerScenario.enemyOfficerReportAfterArrival = false;
  bannerScenario.clearScoutReport = false;
  bannerScenario.autonomyOrderDuringDispatch = false;
  bannerScenario.pendingDynamicOrder = false;
  bannerScenario.staleActiveOrder = false;
  bannerScenario.routeLog = false;
  bannerScenario.routeLogExtra = false;
});

async function dismissBattleBriefing(user: ReturnType<typeof userEvent.setup>) {
  const dialog = screen.getByRole("dialog", { name: "新しい軍議" });
  await user.click(within(dialog).getByRole("button", { name: "閉じる" }));
}

function beginBattle() {
  fireEvent.click(screen.getByRole("button", { name: /開戦/ }));
}

describe("battlefield interface", () => {
  it("通常の経路報告を一行に集約し、重要イベントを残して展開できる", async () => {
    const user = userEvent.setup();
    bannerScenario.routeLog = true;
    render(<App />);
    await dismissBattleBriefing(user);
    beginBattle();
    await user.click(screen.getByRole("button", { name: "戦況記録" }));
    const dialog = screen.getByRole("dialog", { name: "戦況記録" });
    const summary = within(dialog).getByText("経路観測 2件");
    const details = summary.closest("details")!;
    expect(details.open).toBe(false);
    expect(within(details).queryByRole("region", { name: "経路観測の報告一覧" })).toBeNull();
    expect(within(dialog).getByText("先鋒隊が撃破されました。")).toBeTruthy();
    expect(within(dialog).getByText("経路報告：初発見：敵先鋒。")).toBeTruthy();
    await user.click(summary);
    expect(details.open).toBe(true);
    expect(within(details).getAllByText("経路報告：斥候 scout-1。")).toHaveLength(2);
    expect(within(details).getByRole("region", { name: "経路観測の報告一覧" }).tabIndex).toBe(0);
    bannerScenario.routeLogExtra = true;
    await waitFor(() => expect(within(dialog).getByText("経路観測 3件")).toBe(summary), { timeout: 3000 });
    expect(details.open).toBe(true);
    expect(document.activeElement).toBe(summary);
    await user.click(summary);
    expect(details.open).toBe(false);
  });
  it("shows both commanders and their troops on the base tiles", () => {
    render(<App />);

    expect(screen.getByLabelText("総大将 劉烈 兵力100")).toBeTruthy();
    expect(screen.getByLabelText("敵総大将 敵将・董厳 兵力100")).toBeTruthy();
  });

  it("keeps the commander and friendly unit markers distinct when they share the base tile", () => {
    bannerScenario.commanderOverlap = true;
    render(<App />);

    const commander = screen.getByLabelText("総大将 劉烈 兵力100");
    const unit = screen.getByLabelText(/先鋒隊・.*を選択/);
    expect(commander.getAttribute("transform")).not.toBe(unit.getAttribute("transform"));
    expect(within(commander).getByText("総")).toBeTruthy();
    expect(within(commander).getByText("100")).toBeTruthy();
  });

  it("shows a pending player destination instead of a newer autonomous retreat", async () => {
    const user = userEvent.setup();
    bannerScenario.autonomyOrderDuringDispatch = true;
    render(<App />);
    await dismissBattleBriefing(user);

    expect(screen.getByLabelText("中軍の命令目的地 (9, 7)")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "部隊" }));
    const unit = within(screen.getByRole("dialog", { name: "味方部隊" }))
      .getAllByRole("listitem").find((item) => item.textContent?.includes("中軍"));
    if (!unit) throw new Error("The middle unit entry was not rendered");
    expect(unit.textContent).toContain("命令の目的地：(9, 7)");
    expect(unit.textContent).toContain("伝令の到着見込み：あと約4秒");
  });

  it("shows the arrival-time position instead of a fixed destination for a pending wait order", async () => {
    const user = userEvent.setup();
    bannerScenario.pendingDynamicOrder = true;
    render(<App />);
    await dismissBattleBriefing(user);

    expect(document.querySelector(".command-destination-marker")).toBeNull();
    await user.click(screen.getByRole("button", { name: "部隊" }));
    const unit = within(screen.getByRole("dialog", { name: "味方部隊" }))
      .getAllByRole("listitem").find((item) => item.textContent?.includes("中軍"));
    if (!unit) throw new Error("The middle unit entry was not rendered");
    expect(unit.textContent).toContain("命令の目的地：命令到着時の現在地");
    expect(unit.textContent).toContain("伝令の到着見込み：あと約4秒");
  });

  it("does not show an older active order as the latest command destination", async () => {
    const user = userEvent.setup();
    bannerScenario.staleActiveOrder = true;
    render(<App />);
    await dismissBattleBriefing(user);

    expect(screen.queryByLabelText(/中軍の命令目的地/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "部隊" }));
    const unit = within(screen.getByRole("dialog", { name: "味方部隊" }))
      .getAllByRole("listitem").find((item) => item.textContent?.includes("中軍"));
    if (!unit) throw new Error("The middle unit entry was not rendered");
    expect(unit.textContent).toContain("現在の命令：移動せよ");
    expect(unit.textContent).not.toContain("命令の目的地：");
  });

  it("keeps the enemy commander and visible enemy markers distinct when they share the base tile", () => {
    bannerScenario.enemyCommanderOverlap = true;
    render(<App />);

    const commander = screen.getByLabelText("敵総大将 敵将・董厳 兵力100");
    const unit = screen.getByLabelText("視認中の敵 (19, 7)");
    expect(commander.getAttribute("transform")).not.toBe(unit.getAttribute("transform"));
    expect(within(commander).getByText("総")).toBeTruthy();
    expect(within(commander).getByText("100")).toBeTruthy();
  });

  it("does not offset the enemy commander for a stale report whose enemy is visible elsewhere", () => {
    bannerScenario.staleEnemyReportOverlap = true;
    render(<App />);

    const commander = screen.getByLabelText("敵総大将 敵将・董厳 兵力100");
    expect(commander.getAttribute("transform")).toBe("translate(703, 247)");
    expect(commander.querySelector("circle")?.getAttribute("r")).toBe("13");
    expect(screen.getByLabelText("視認中の敵 (16, 6)")).toBeTruthy();
  });

  it("shows only the information available to the player at the start", () => {
    render(<App />);

    expect(screen.getByText("開戦前")).toBeTruthy();
    expect(screen.getByRole("img", { name: "情報制限付き戦場マップ" })).toBeTruthy();
    expect(screen.queryByLabelText(/視認中の敵 \(/)).toBeNull();
    expect(screen.queryByText("敵先鋒")).toBeNull();
    expect(screen.getByText(/実線は味方部隊が視認中の敵/)).toBeTruthy();
    expect(screen.queryByText(/軍団が視認/)).toBeNull();
  });

  it("shows the initial briefing and starts the selected battlefield", async () => {
    const user = userEvent.setup();
    render(<App />);

    const dialog = screen.getByRole("dialog", { name: "新しい軍議" });
    expect(within(dialog).getByText("勝利条件")).toBeTruthy();
    expect(within(dialog).getByText(/敵総大将を倒して敵本陣を占拠すれば勝利/)).toBeTruthy();
    expect(within(dialog).getByText(/両軍の本陣には総大将（兵力100名）がいます/)).toBeTruthy();
    expect(within(dialog).getByText(/地図の「総」は総大将/)).toBeTruthy();
    expect(within(dialog).getByText(/敵の位置は、味方の視認や斥候の報告で分かります/)).toBeTruthy();
    expect(within(dialog).getByText(/命令は伝令が届けて初めて有効/)).toBeTruthy();
    expect(within(dialog).getByText(/命令が届くまでは、武将が状況に応じて独自に行動/)).toBeTruthy();

    await user.click(within(dialog).getByRole("button", { name: /田字路の戦いの編成を決める/ }));
    await user.click(screen.getByRole("button", { name: /おまかせ/ }));
    expect(screen.queryByRole("dialog", { name: "新しい軍議" })).toBeNull();
    expect(screen.getByRole("heading", { name: /田字路の戦い/ })).toBeTruthy();
  });

  it("reopens help without battle selection and keeps the current game", async () => {
    const user = userEvent.setup();
    render(<App />);

    const initialDialog = screen.getByRole("dialog", { name: "新しい軍議" });
    await user.click(within(initialDialog).getByRole("button", { name: /田字路の戦いの編成を決める/ }));
    await user.click(screen.getByRole("button", { name: /おまかせ/ }));
    await user.click(screen.getByRole("button", { name: "4x" }));
    await user.click(screen.getByRole("button", { name: "ヘルプ" }));

    const helpDialog = screen.getByRole("dialog", { name: "ヘルプ" });
    expect(within(helpDialog).getByText("勝利条件")).toBeTruthy();
    expect(within(helpDialog).getByText(/敵総大将を倒して敵本陣を占拠すれば勝利/)).toBeTruthy();
    expect(within(helpDialog).getByText(/両軍の本陣には総大将（兵力100名）がいます/)).toBeTruthy();
    expect(within(helpDialog).getByText(/地図の「総」は総大将/)).toBeTruthy();
    expect(within(helpDialog).queryByRole("button", { name: /を開始/ })).toBeNull();
    await user.click(within(helpDialog).getByRole("button", { name: "閉じる" }));

    expect(screen.getByRole("heading", { name: /田字路の戦い/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "4x" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("shows the friendly commander in the unit list without making them commandable", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: "部隊" }));
    const dialog = screen.getByRole("dialog", { name: "味方部隊" });
    expect(within(dialog).getByText("総大将 · 劉烈")).toBeTruthy();
    expect(within(dialog).getByText("100兵 · 本陣を守備")).toBeTruthy();
    expect(within(dialog).getByText("命令対象外")).toBeTruthy();
  });

  it("shows friendly officer traits and expandable ability values in the unit list", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: "部隊" }));
    const dialog = screen.getByRole("dialog", { name: "味方部隊" });
    const vanguard = within(dialog).getByText("先鋒隊 · 夏侯明").closest("li");
    if (!vanguard) throw new Error("The vanguard officer entry was not rendered");

    expect(within(vanguard).getByText("性格：勇猛")).toBeTruthy();
    const details = within(vanguard).getByText("能力値の詳細").closest("details");
    if (!details) throw new Error("The officer ability details were not rendered");
    expect(details.open).toBe(false);
    await user.click(within(vanguard).getByText("能力値の詳細"));
    expect(details.open).toBe(true);
    expect(within(vanguard).getByText("78")).toBeTruthy();
    expect(within(vanguard).getByText("61")).toBeTruthy();
    expect(screen.queryByText("韓烈")).toBeNull();
  });

  it("shows observed enemy officer information in the reports panel without relying on map tooltips", async () => {
    const user = userEvent.setup();
    bannerScenario.visibleEnemyOfficer = true;
    render(<App />);

    await user.click(screen.getByRole("button", { name: /斥候報告/ }));
    const dialog = screen.getByRole("dialog", { name: "斥候報告" });
    expect(within(dialog).getByRole("heading", { name: "把握している敵将" })).toBeTruthy();
    expect(within(dialog).getByText("韓烈（勇猛らしい）")).toBeTruthy();
    expect(within(dialog).queryByText("武力")).toBeNull();
  });

  it("includes officer ability details in the modal keyboard focus order", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: "部隊" }));
    const dialog = screen.getByRole("dialog", { name: "味方部隊" });
    const closeButton = within(dialog).getByRole("button", { name: "閉じる" });
    const summaries = within(dialog).getAllByText("能力値の詳細");
    const lastSummary = summaries[summaries.length - 1].closest("summary");
    if (!lastSummary) throw new Error("The officer ability summary was not rendered");

    closeButton.focus();
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(lastSummary);
    await user.tab();
    expect(document.activeElement).toBe(closeButton);
  });

  it("shows observed enemy officer names and tendencies without ability values", async () => {
    const user = userEvent.setup();
    bannerScenario.enemyOfficerReport = true;
    render(<App />);

    await user.click(screen.getByRole("button", { name: /斥候報告/ }));
    const dialog = screen.getByRole("dialog", { name: "斥候報告" });
    expect(within(dialog).getByText("敵将：韓烈（勇猛らしい）")).toBeTruthy();
    expect(within(dialog).getByText(/目的地：地点 \(19, 7\).*発見場所（斥候）：地点 \(14, 5\).*敵の位置：地点 \(17, 5\).*帰還理由：敵発見のため帰還.*観測 06:00:00 · 到着 06:00:10/)).toBeTruthy();
    expect(within(dialog).queryByText("武力")).toBeNull();
  });

  it("shows a clear scout report with the destination, return reason and observation and arrival times", async () => {
    const user = userEvent.setup();
    bannerScenario.clearScoutReport = true;
    render(<App />);
    await user.click(screen.getByRole("button", { name: /斥候報告/ }));
    const dialog = screen.getByRole("dialog", { name: "斥候報告" });
    expect(within(dialog).getByText("異常なし")).toBeTruthy();
    expect(within(dialog).getByText(/目的地：地点 \(4, 7\).*到達地点：地点 \(4, 7\).*帰還理由：目的地到達（異常なし）で帰還.*観測 06:00:04 · 到着 06:00:08/)).toBeTruthy();
    expect(within(dialog).queryByText(/兵力推定|信頼度/)).toBeNull();
  });

  it("shows destination arrival as the return reason when an enemy is found on the way back", async () => {
    const user = userEvent.setup();
    bannerScenario.enemyOfficerReport = true;
    bannerScenario.enemyOfficerReportAfterArrival = true;
    render(<App />);
    await user.click(screen.getByRole("button", { name: /斥候報告/ }));
    const dialog = screen.getByRole("dialog", { name: "斥候報告" });
    expect(within(dialog).getByText(/帰還理由：目的地到達後に帰還（帰還途中に敵発見）/)).toBeTruthy();
  });

  it("shows the draw result and its reason in the end panel without opening details", () => {
    vi.useFakeTimers();
    try {
      bannerScenario.forceDraw = true;
      render(<App />);
      fireEvent.click(within(screen.getByRole("dialog", { name: "新しい軍議" })).getByRole("button", { name: /田字路の戦いの編成を決める/ }));
      fireEvent.click(screen.getByRole("button", { name: /おまかせ/ }));
      fireEvent.click(screen.getByRole("button", { name: /再開|開戦/ }));
      act(() => { vi.advanceTimersByTime(1000); });

      expect(screen.getByRole("heading", { name: /引き分け — 戦場の種明かし/ })).toBeTruthy();
      expect(screen.getByText("野戦部隊が残っていないため、引き分けとなりました。")).toBeTruthy();
      expect(screen.queryByText("敗北")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops game time while help is open and resumes after closing", () => {
    vi.useFakeTimers();
    try {
      render(<App />);
      fireEvent.click(within(screen.getByRole("dialog", { name: "新しい軍議" })).getByRole("button", { name: /田字路の戦いの編成を決める/ }));
      fireEvent.click(screen.getByRole("button", { name: /おまかせ/ }));
      fireEvent.click(screen.getByRole("button", { name: /再開|開戦/ }));
      act(() => { vi.advanceTimersByTime(3000); });
      expect(screen.getByText("06:00:03")).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "ヘルプ" }));
      act(() => { vi.advanceTimersByTime(5000); });
      fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
      expect(screen.getByText("06:00:03")).toBeTruthy();

      act(() => { vi.advanceTimersByTime(2000); });
      expect(screen.getByText("06:00:05")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a manually paused game stopped after closing help", () => {
    vi.useFakeTimers();
    try {
      render(<App />);
      fireEvent.click(within(screen.getByRole("dialog", { name: "新しい軍議" })).getByRole("button", { name: /田字路の戦いの編成を決める/ }));
      fireEvent.click(screen.getByRole("button", { name: /おまかせ/ }));
      fireEvent.click(screen.getByRole("button", { name: /再開|開戦/ }));
      act(() => { vi.advanceTimersByTime(2000); });
      fireEvent.click(screen.getByRole("button", { name: "Ⅱ 停止" }));
      fireEvent.click(screen.getByRole("button", { name: /新規軍令/ }));
      expect(screen.getByRole("dialog", { name: "新規軍令" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "軍令を閉じる" }));
      fireEvent.click(screen.getByRole("button", { name: "ヘルプ" }));
      act(() => { vi.advanceTimersByTime(5000); });
      fireEvent.click(screen.getByRole("button", { name: "閉じる" }));

      expect(screen.getByText("停止中")).toBeTruthy();
      expect(screen.getByText("06:00:02")).toBeTruthy();
      act(() => { vi.advanceTimersByTime(2000); });
      expect(screen.getByText("06:00:02")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("hides hard-mode battle information while paused and resumes the same game", () => {
    vi.useFakeTimers();
    try {
      render(<App />);
      const briefing = screen.getByRole("dialog", { name: "新しい軍議" });
      fireEvent.click(within(briefing).getByRole("radio", { name: /ハード/ }));
      fireEvent.click(within(briefing).getByRole("button", { name: /田字路の戦いの編成を決める/ }));
      fireEvent.click(screen.getByRole("button", { name: /おまかせ/ }));
      beginBattle();
      act(() => { vi.advanceTimersByTime(2000); });
      fireEvent.click(screen.getByRole("button", { name: "Ⅱ 停止" }));

      expect(screen.getByRole("dialog", { name: "中断中" })).toBeTruthy();
      expect(screen.queryByRole("img", { name: "情報制限付き戦場マップ" })).toBeNull();
      expect(screen.queryByRole("button", { name: /^部隊$/ })).toBeNull();
      expect(screen.queryByRole("button", { name: /新規軍令/ })).toBeNull();
      expect(screen.getByText("06:00:02")).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "ヘルプ" }));
      expect(screen.getByRole("dialog", { name: "ヘルプ" })).toBeTruthy();
      act(() => { vi.advanceTimersByTime(5000); });
      fireEvent.click(screen.getByRole("button", { name: "閉じる" }));

      expect(screen.getByRole("dialog", { name: "中断中" })).toBeTruthy();
      expect(screen.queryByRole("img", { name: "情報制限付き戦場マップ" })).toBeNull();
      expect(screen.getByText("06:00:02")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "▶ 再開" }));
      act(() => { vi.advanceTimersByTime(2000); });
      expect(screen.getByText("06:00:04")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("restores keyboard focus to time controls after resuming a hard-mode interruption", async () => {
    const user = userEvent.setup();
    render(<App />);
    const briefing = screen.getByRole("dialog", { name: "新しい軍議" });
    await user.click(within(briefing).getByRole("radio", { name: /ハード/ }));
    await user.click(within(briefing).getByRole("button", { name: /田字路の戦いの編成を決める/ }));
    await user.click(screen.getByRole("button", { name: /おまかせ/ }));
    beginBattle();
    fireEvent.click(screen.getByRole("button", { name: "Ⅱ 停止" }));

    const resumeButton = screen.getByRole("button", { name: "▶ 再開" });
    expect(document.activeElement).toBe(resumeButton);
    await user.keyboard("{Enter}");

    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Ⅱ 停止" }));
  });

  it("labels hard-mode ally markers with the age of their last report", () => {
    vi.useFakeTimers();
    try {
      render(<App />);
      const briefing = screen.getByRole("dialog", { name: "新しい軍議" });
      fireEvent.click(within(briefing).getByRole("radio", { name: /ハード/ }));
      fireEvent.click(within(briefing).getByRole("button", { name: /田字路の戦いの編成を決める/ }));
      fireEvent.click(screen.getByRole("button", { name: /おまかせ/ }));
      beginBattle();
      act(() => { vi.advanceTimersByTime(3000); });

      expect(screen.getAllByRole("button", { name: /を選択（3秒前の報告）/ }).length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("hides scout and courier legend entries in hard mode only", () => {
    render(<App />);
    const briefing = screen.getByRole("dialog", { name: "新しい軍議" });
    fireEvent.click(within(briefing).getByRole("radio", { name: /ハード/ }));
    fireEvent.click(within(briefing).getByRole("button", { name: /田字路の戦いの編成を決める/ }));
    fireEvent.click(screen.getByRole("button", { name: /おまかせ/ }));
    expect(screen.queryByText("斥候", { selector: ".legend span" })).toBeNull();
    expect(screen.queryByText("伝令", { selector: ".legend span" })).toBeNull();
    expect(screen.getByText("味方", { selector: ".legend span" })).toBeTruthy();
  });

  it("shows reported enemy freshness on the map in hard mode", () => {
    vi.useFakeTimers();
    try {
      bannerScenario.reportedEnemy = true;
      render(<App />);
      const briefing = screen.getByRole("dialog", { name: "新しい軍議" });
      fireEvent.click(within(briefing).getByRole("radio", { name: /ハード/ }));
      fireEvent.click(within(briefing).getByRole("button", { name: /田字路の戦いの編成を決める/ }));
      fireEvent.click(screen.getByRole("button", { name: /おまかせ/ }));
      beginBattle();
      act(() => { vi.advanceTimersByTime(3000); });

      const marker = document.querySelector(".known-enemy:not(.visible-enemy)");
      expect(marker).not.toBeNull();
      expect(marker?.querySelector(".report-age")?.textContent).toBe("3秒前");
      expect(marker?.textContent).toContain("約500");
    } finally {
      vi.useRealTimers();
    }
  });

  it("hides the hard-mode battlefield while help pauses active play", () => {
    vi.useFakeTimers();
    try {
      render(<App />);
      const briefing = screen.getByRole("dialog", { name: "新しい軍議" });
      fireEvent.click(within(briefing).getByRole("radio", { name: /ハード/ }));
      fireEvent.click(within(briefing).getByRole("button", { name: /田字路の戦いの編成を決める/ }));
      fireEvent.click(screen.getByRole("button", { name: /おまかせ/ }));
      beginBattle();
      act(() => { vi.advanceTimersByTime(2000); });
      fireEvent.click(screen.getByRole("button", { name: "ヘルプ" }));

      expect(screen.getByRole("dialog", { name: "ヘルプ" })).toBeTruthy();
      expect(screen.getByRole("dialog", { name: "中断中" })).toBeTruthy();
      expect(screen.queryByRole("img", { name: "情報制限付き戦場マップ" })).toBeNull();
      expect(screen.queryByRole("button", { name: /新規軍令/ })).toBeNull();
      act(() => { vi.advanceTimersByTime(5000); });
      expect(screen.getByText("06:00:02")).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
      expect(screen.queryByRole("dialog", { name: "中断中" })).toBeNull();
      act(() => { vi.advanceTimersByTime(2000); });
      expect(screen.getByText("06:00:04")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps combat banners queued during a hard-mode interruption", () => {
    bannerScenario.agedPauseBanner = true;
    vi.useFakeTimers();
    try {
      render(<App />);
      const briefing = screen.getByRole("dialog", { name: "新しい軍議" });
      fireEvent.click(within(briefing).getByRole("radio", { name: /ハード/ }));
      fireEvent.click(within(briefing).getByRole("button", { name: /田字路の戦いの編成を決める/ }));
      fireEvent.click(screen.getByRole("button", { name: /おまかせ/ }));
      fireEvent.click(screen.getByRole("button", { name: "4x" }));
      beginBattle();
      act(() => { vi.advanceTimersByTime(250); });
      expect(screen.getByText("先鋒隊、交戦開始！", { selector: ".battle-banner" })).toBeTruthy();
      act(() => { vi.advanceTimersByTime(250); });
      act(() => { vi.advanceTimersByTime(750); });
      expect(screen.getByText("敵先鋒、本陣に接近！", { selector: ".battle-banner" })).toBeTruthy();
      act(() => { vi.advanceTimersByTime(750); });

      fireEvent.click(screen.getByRole("button", { name: "Ⅱ 停止" }));
      act(() => { vi.advanceTimersByTime(3000); });
      expect(screen.queryByText("敵先鋒、本陣に接近！", { selector: ".battle-banner" })).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: "▶ 再開" }));
      expect(screen.getByText("敵先鋒、本陣に接近！", { selector: ".battle-banner" })).toBeTruthy();
      act(() => { vi.advanceTimersByTime(249); });
      expect(screen.getByText("敵先鋒、本陣に接近！", { selector: ".battle-banner" })).toBeTruthy();
      act(() => { vi.advanceTimersByTime(1); });
      expect(screen.queryByText("敵先鋒、本陣に接近！", { selector: ".battle-banner" })).toBeNull();
    } finally {
      vi.useRealTimers();
      bannerScenario.agedPauseBanner = false;
    }
  });

  it("opens and cancels the command flow", async () => {
    const user = userEvent.setup();
    render(<App />);
    await dismissBattleBriefing(user);
    beginBattle();

    await user.click(screen.getByRole("button", { name: /新規軍令/ }));
    expect(screen.getByRole("dialog", { name: "新規軍令" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "斥候を派遣" }));
    expect(screen.getByRole("status").textContent).toContain("斥候の行き先を選択");
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it.each([
    [/新規軍令/, "新規軍令"],
    [/斥候報告/, "斥候報告"],
  ])("traps focus and closes %s with Escape", async (buttonName, title) => {
    const user = userEvent.setup();
    render(<App />);
    await dismissBattleBriefing(user);

    await user.click(screen.getByRole("button", { name: buttonName }));
    const dialog = screen.getByRole("dialog", { name: title });
    const buttons = within(dialog).getAllByRole("button");
    expect(document.activeElement).toBe(buttons[0]);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(buttons.at(-1));
    await user.tab();
    expect(document.activeElement).toBe(buttons[0]);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: title })).toBeNull();
  });

  it("rejects impassable terrain and accepts a valid scouting destination", async () => {
    const user = userEvent.setup();
    render(<App />);
    await dismissBattleBriefing(user);
    beginBattle();

    await user.click(screen.getByRole("button", { name: /新規軍令/ }));
    await user.click(screen.getByRole("button", { name: "斥候を派遣" }));
    await user.click(screen.getByLabelText("11,1 河川"));
    expect(screen.getByRole("alert").textContent).toContain("河川は通行できません");
    await user.click(screen.getByLabelText("6,7 街道"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText(/本陣から斥候を地点 \(6, 7\) へ派遣しました/)).toBeTruthy();
  });

  it("defaults to easy mode and shows the mode while playing", async () => {
    const user = userEvent.setup();
    render(<App />);
    const dialog = screen.getByRole("dialog", { name: "新しい軍議" });
    const easy = within(dialog).getByRole<HTMLInputElement>("radio", { name: /^イージー/ });
    expect(easy.checked).toBe(true);
    expect(within(dialog).getByText(/敵が強くなるわけではありません/)).toBeTruthy();

    await user.click(within(dialog).getByRole("radio", { name: /ハード/ }));
    await user.click(within(dialog).getByRole("button", { name: /河畔の戦いの編成を決める/ }));
    await user.click(screen.getByRole("button", { name: /おまかせ/ }));
    expect(screen.getByText("モード：ハード")).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("shows remaining scout slots and disables dispatch at the hard-mode limit", async () => {
    const user = userEvent.setup();
    render(<App />);
    const dialog = screen.getByRole("dialog", { name: "新しい軍議" });
    await user.click(within(dialog).getByRole("radio", { name: /ハード/ }));
    await user.click(within(dialog).getByRole("button", { name: /河畔の戦いの編成を決める/ }));
    await user.click(screen.getByRole("button", { name: /おまかせ/ }));
    beginBattle();

    await user.click(screen.getByRole("button", { name: /新規軍令/ }));
    expect(screen.getByText("あと2隊派遣できます（上限2隊）。")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /斥候を派遣/ }));
    await user.click(screen.getByLabelText("6,7 街道"));
    await user.click(screen.getByRole("button", { name: /新規軍令/ }));
    expect(screen.getByText("あと1隊派遣できます（上限2隊）。")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /斥候を派遣/ }));
    await user.click(screen.getByLabelText("6,7 街道"));
    expect(screen.getByRole("alert").textContent).toContain("すでに斥候が向かっています");
    await user.click(screen.getByLabelText("7,7 街道"));
    await user.click(screen.getByRole("button", { name: /新規軍令/ }));
    const scoutButton = screen.getByRole<HTMLButtonElement>("button", { name: /斥候を派遣/ });
    expect(scoutButton.disabled).toBe(true);
    expect(scoutButton.textContent).toContain("同時派遣上限（2隊）");
  });

  it("issues initial orders before the battle without scouts and starts the clock on 開戦", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(within(screen.getByRole("dialog", { name: "新しい軍議" })).getByRole("radio", { name: /ハード/ }));
    await dismissBattleBriefing(user);

    await user.click(screen.getByRole("button", { name: /新規軍令/ }));
    const scoutButton = screen.getByRole<HTMLButtonElement>("button", { name: /斥候を派遣/ });
    expect(scoutButton.disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "武将に命令" }));
    await user.click(screen.getAllByRole("button", { name: /を選択$/ })[0]);
    await user.click(screen.getByRole("button", { name: /待機せよ/ }));
    await user.click(screen.getByRole("button", { name: /敵を見たらこちらから仕掛けるな/ }));
    expect(screen.getByText(/初期軍令を申し合わせました/)).toBeTruthy();

    vi.useFakeTimers();
    try {
      act(() => { vi.advanceTimersByTime(3000); });
      expect(within(screen.getByRole("banner")).getByText("06:00:00")).toBeTruthy();
      beginBattle();
      act(() => { vi.advanceTimersByTime(2000); });
      expect(within(screen.getByRole("banner")).getByText("06:00:02")).toBeTruthy();
      expect(screen.getByText("進行中")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("#99-1 軍令に後退（1マス）があり、行き先と遭遇時行動を選ばず開戦後だけ発令できる", async () => {
    const user = userEvent.setup();
    render(<App />);
    await dismissBattleBriefing(user);
    await user.click(screen.getByRole("button", { name: /新規軍令/ }));
    await user.click(screen.getByRole("button", { name: "武将に命令" }));
    await user.click(screen.getAllByRole("button", { name: /を選択$/ })[0]);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /後退（1マス）/ }).disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "取消" }));

    beginBattle();
    await user.click(screen.getByRole("button", { name: /新規軍令/ }));
    await user.click(screen.getByRole("button", { name: "武将に命令" }));
    await user.click(screen.getAllByRole("button", { name: /を選択$/ })[0]);
    await user.click(screen.getByRole("button", { name: /後退（1マス）/ }));
    expect(screen.queryByRole("button", { name: /敵を見たらこちらから仕掛けるな/ })).toBeNull();
    expect(screen.getByText(/伝令を.*へ派遣/)).toBeTruthy();
  });

  it("starts a different battle with reset time and controls", async () => {
    const user = userEvent.setup();
    render(<App />);
    await dismissBattleBriefing(user);

    await user.click(screen.getByRole("button", { name: "4x" }));
    await user.click(screen.getByRole("button", { name: "新しい軍議" }));
    const dialog = screen.getByRole("dialog", { name: "新しい軍議" });
    await user.click(within(dialog).getByRole("button", { name: /田字路の戦いの編成を決める/ }));
    await user.click(screen.getByRole("button", { name: /おまかせ/ }));

    expect(screen.getByRole("heading", { name: /田字路の戦い/ })).toBeTruthy();
    expect(within(screen.getByRole("banner")).getByText("06:00:00")).toBeTruthy();
    expect(screen.getByRole("button", { name: "1x" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("開戦前")).toBeTruthy();
  });

  it("#102-7 到着後の動作を含めて移動・攻撃・防御を説明する", async () => {
    const user = userEvent.setup();
    render(<App />);
    await dismissBattleBriefing(user);

    await user.click(screen.getByRole("button", { name: /新規軍令/ }));
    await user.click(screen.getByRole("button", { name: "武将に命令" }));
    const friendlyUnits = screen.getAllByRole("button", { name: /を選択$/ });
    const firstUnit = friendlyUnits.at(0);
    if (!firstUnit) throw new Error("No friendly units were available to select");
    await user.click(firstUnit);

    const dialog = screen.getByRole("dialog", { name: "命令を選択" });
    expect(within(dialog).getByText(/指定地点へ進み、着いたらその場に留まります。敵を見た時の行動は次の画面で選び、到着後もその方針が続きます。/)).toBeTruthy();
    expect(within(dialog).getByText(/指定地点（または敵）へ進み、敵を撃破するまで追います。終わったらその場に留まります。/)).toBeTruthy();
    expect(within(dialog).getByText(/命令が届いた時点の場所を守ります/)).toBeTruthy();
    expect(within(dialog).getByText(/選んだ地点へ後退します/)).toBeTruthy();
  });

  it("opens a selected unit's order flow and status directly from its map marker", async () => {
    const user = userEvent.setup();
    render(<App />);
    await dismissBattleBriefing(user);

    await user.click(screen.getByRole("button", { name: /中軍・.*を選択/ }));
    const dialog = screen.getByRole("dialog", { name: "命令を選択" });
    const status = within(dialog).getByRole("group", { name: "中軍の状態" });
    expect(status.textContent).toMatch(/兵力 \d+ · 士気 \d+ · 疲労 \d+/);
    expect(status.textContent).toContain("現在の命令：なし");
    expect(within(dialog).getByRole("button", { name: /^攻撃せよ/ })).toBeTruthy();

    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("dialog", { name: "命令を選択" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "部隊" }));
    const unit = within(screen.getByRole("dialog", { name: "味方部隊" }))
      .getAllByRole("listitem").find((item) => item.textContent?.includes("中軍"));
    if (!unit) throw new Error("The middle unit entry was not rendered");
    expect(unit.textContent).toContain("現在の命令：なし");
    expect(unit.textContent).not.toContain("命令の目的地：");
  });

  it("opens the direct unit order flow with the keyboard and cancels with Escape", async () => {
    const user = userEvent.setup();
    render(<App />);
    await dismissBattleBriefing(user);

    const unitMarker = screen.getByRole("button", { name: /中軍・.*を選択/ });
    unitMarker.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("dialog", { name: "命令を選択" })).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "命令を選択" })).toBeNull();
  });

  it("shows combat banners one at a time for about a second and flags troop losses", async () => {
    const user = userEvent.setup();
    render(<App />);
    await dismissBattleBriefing(user);
    fireEvent.click(screen.getByRole("button", { name: "4x" }));
    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole("button", { name: /▶ 再開|⚔ 開戦/ }));
      act(() => { vi.advanceTimersByTime(250); });
      expect(screen.getByText("先鋒隊、交戦開始！")).toBeTruthy();
      expect(screen.queryByText("敵先鋒を撃破！")).toBeNull();
      expect(screen.queryByText("敵だけが知る出来事！")).toBeNull();
      expect(screen.getByText("−30")).toBeTruthy();
      const firstUnit = screen.getByRole("img", { name: "情報制限付き戦場マップ" })
        .querySelector<SVGGElement>('[aria-label="先鋒隊・夏侯明を選択"]');
      const troopCount = firstUnit?.querySelector(".unit-count");
      const lossAmount = firstUnit?.querySelector(".troop-loss-popup");
      expect(Number(troopCount?.getAttribute("y")) - Number(lossAmount?.getAttribute("y"))).toBeGreaterThanOrEqual(48);
      act(() => { vi.advanceTimersByTime(999); });
      expect(screen.getByText("先鋒隊、交戦開始！")).toBeTruthy();
      act(() => { vi.advanceTimersByTime(1); });
      expect(screen.queryByText("先鋒隊、交戦開始！")).toBeNull();
      expect(screen.getByText("敵先鋒を撃破！")).toBeTruthy();
      act(() => { vi.advanceTimersByTime(999); });
      expect(screen.getByText("敵先鋒を撃破！")).toBeTruthy();
      act(() => { vi.advanceTimersByTime(1); });
      expect(screen.queryByText("敵先鋒を撃破！")).toBeNull();
      expect(screen.queryByText("敵中軍、本陣に接近！")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("hides friendly unit markers after their troop count reaches zero", () => {
    bannerScenario.zeroTroops = true;
    vi.useFakeTimers();
    try {
      render(<App />);
      fireEvent.click(within(screen.getByRole("dialog", { name: "新しい軍議" })).getByRole("button", { name: /田字路の戦いの編成を決める/ }));
      fireEvent.click(screen.getByRole("button", { name: /おまかせ/ }));
      const battlefield = screen.getByRole("img", { name: "情報制限付き戦場マップ" });
      expect(battlefield.querySelector('[aria-label="先鋒隊・夏侯明を選択"]')).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: /再開|開戦/ }));
      act(() => { vi.advanceTimersByTime(1000); });

      expect(battlefield.querySelector('[aria-label="先鋒隊・夏侯明を選択"]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders combat arrows above unit markers", () => {
    bannerScenario.combatArrows = true;
    vi.useFakeTimers();
    try {
      render(<App />);
      fireEvent.click(within(screen.getByRole("dialog", { name: "新しい軍議" })).getByRole("button", { name: /田字路の戦いの編成を決める/ }));
      fireEvent.click(screen.getByRole("button", { name: /おまかせ/ }));
      fireEvent.click(screen.getByRole("button", { name: /再開|開戦/ }));
      act(() => { vi.advanceTimersByTime(1000); });

      const battlefield = screen.getByRole("img", { name: "情報制限付き戦場マップ" });
      const unitMarker = battlefield.querySelector(".friendly-unit");
      const arrowLayer = battlefield.querySelector(".combat-arrows");
      const friendlyArrow = battlefield.querySelector(".combat-arrow.friendly");
      const centerX = Number(unitMarker?.getAttribute("transform")?.match(/translate\(([^,]+)/u)?.[1]);
      expect(battlefield.querySelector("#friendly-attack-arrowhead")?.getAttribute("markerUnits"))
        .toBe("userSpaceOnUse");
      expect(friendlyArrow?.getAttribute("marker-end")).toBe("url(#friendly-attack-arrowhead)");
      expect(Math.abs(centerX - Number(friendlyArrow?.getAttribute("x1")))).toBeGreaterThanOrEqual(12);
      expect(unitMarker?.compareDocumentPosition(arrowLayer ?? document.body))
        .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    } finally {
      vi.useRealTimers();
    }
  });

  it("#44-1 #44-2 shows reported combat at its observed positions and in a collapsed, keyboard-accessible list", async () => {
    bannerScenario.reportedCombat = true;
    const user = userEvent.setup();
    render(<App />);
    const briefing = screen.getByRole("dialog", { name: "新しい軍議" });
    await user.click(within(briefing).getByRole("radio", { name: /^ハード/ }));
    await user.click(within(briefing).getByRole("button", { name: /河畔の戦いの編成を決める/ }));
    await user.click(screen.getByRole("button", { name: /おまかせ/ }));
    const map = screen.getByRole("img", { name: "情報制限付き戦場マップ" });
    const arrow = map.querySelector(".combat-arrow.reported");
    expect(arrow?.getAttribute("aria-label")).toBe("先鋒隊から敵先鋒への攻撃 · 10秒前の報告");
    expect(screen.getByText("点線は過去の戦闘報告")).toBeTruthy();
    const summary = screen.getByText("過去の戦闘報告（1件）");
    expect(summary.parentElement?.hasAttribute("open")).toBe(false);
    summary.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("region", { name: "過去の戦闘報告" }).textContent).toBe("先鋒隊 (8, 5) → 敵先鋒 (9, 5) · 10秒前");
    await user.keyboard("{Enter}");
    expect(summary.parentElement?.hasAttribute("open")).toBe(false);
  });

  it("#44-1 collapses combat reports when restarting the same hard battle", async () => {
    const user = userEvent.setup();
    render(<App />);
    const briefing = screen.getByRole("dialog", { name: "新しい軍議" });
    await user.click(within(briefing).getByRole("radio", { name: /^ハード/ }));
    await user.click(within(briefing).getByRole("button", { name: /河畔の戦いの編成を決める/ }));
    await user.click(screen.getByRole("button", { name: /おまかせ/ }));
    await user.click(screen.getByText("過去の戦闘報告（0件）"));
    expect(screen.getByText("過去の戦闘報告（0件）").parentElement?.hasAttribute("open")).toBe(true);

    await user.click(screen.getByRole("button", { name: "新しい軍議" }));
    await user.click(within(screen.getByRole("dialog", { name: "新しい軍議" })).getByRole("button", { name: /河畔の戦いの編成を決める/ }));
    await user.click(screen.getByRole("button", { name: /おまかせ/ }));
    expect(screen.getByText("過去の戦闘報告（0件）").parentElement?.hasAttribute("open")).toBe(false);
  });

  it("coalesces repeated base-approach banners", async () => {
    const user = userEvent.setup();
    render(<App />);
    await dismissBattleBriefing(user);
    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole("button", { name: /▶ 再開|⚔ 開戦/ }));
      act(() => { vi.advanceTimersByTime(1000); });
      expect(screen.getByText("先鋒隊、交戦開始！")).toBeTruthy();
      act(() => { vi.advanceTimersByTime(1000); });
      expect(screen.getByText("敵先鋒を撃破！")).toBeTruthy();
      act(() => { vi.advanceTimersByTime(1000); });
      expect(screen.getByText("敵先鋒、本陣に接近！")).toBeTruthy();
      expect(screen.queryByText("敵中軍、本陣に接近！")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not extend the cooldown when a repeated banner is suppressed", async () => {
    const user = userEvent.setup();
    bannerScenario.cooldownSequence = true;
    render(<App />);
    await dismissBattleBriefing(user);
    fireEvent.click(screen.getByRole("button", { name: "4x" }));
    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole("button", { name: /▶ 再開|⚔ 開戦/ }));
      act(() => { vi.advanceTimersByTime(250); });
      expect(screen.getByText("敵先鋒、本陣に接近！", { selector: ".battle-banner" })).toBeTruthy();

      act(() => { vi.advanceTimersByTime(1750); });
      expect(screen.queryByText("敵中軍、本陣に接近！", { selector: ".battle-banner" })).toBeNull();
      act(() => { vi.advanceTimersByTime(1000); });
      expect(screen.getByText("敵後軍、本陣に接近！", { selector: ".battle-banner" })).toBeTruthy();
    } finally {
      vi.useRealTimers();
      bannerScenario.cooldownSequence = false;
    }
  });

  it("resets the banner cooldown when starting a new battle", async () => {
    const user = userEvent.setup();
    bannerScenario.cooldownSequence = true;
    render(<App />);
    await dismissBattleBriefing(user);
    fireEvent.click(screen.getByRole("button", { name: "4x" }));
    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole("button", { name: /▶ 再開|⚔ 開戦/ }));
      act(() => { vi.advanceTimersByTime(250); });
      expect(screen.getByText("敵先鋒、本陣に接近！", { selector: ".battle-banner" })).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "新しい軍議" }));
      const dialog = screen.getByRole("dialog", { name: "新しい軍議" });
      fireEvent.click(within(dialog).getByRole("button", { name: /田字路の戦いの編成を決める/ }));
      fireEvent.click(screen.getByRole("button", { name: /おまかせ/ }));
      fireEvent.click(screen.getByRole("button", { name: "4x" }));
      fireEvent.click(screen.getByRole("button", { name: /▶ 再開|⚔ 開戦/ }));
      act(() => { vi.advanceTimersByTime(250); });
      expect(screen.getByText("敵先鋒、本陣に接近！", { selector: ".battle-banner" })).toBeTruthy();
    } finally {
      vi.useRealTimers();
      bannerScenario.cooldownSequence = false;
    }
  });

  it("keeps banners queued while a dialog covers the map", async () => {
    const user = userEvent.setup();
    render(<App />);
    await dismissBattleBriefing(user);
    await user.click(screen.getByRole("button", { name: "戦況記録" }));
    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole("button", { name: /▶ 再開|⚔ 開戦/ }));
      act(() => { vi.advanceTimersByTime(1000); });
      fireEvent.click(within(screen.getByRole("dialog", { name: "戦況記録" })).getByRole("button", { name: "閉じる" }));
      act(() => { vi.advanceTimersByTime(500); });
      expect(screen.getByText("先鋒隊、交戦開始！")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("matchMedia がない環境", () => {
  it("横長の戦場を表示し、購読を解除できる", () => {
    vi.stubGlobal("matchMedia", undefined);
    try {
      const { container, unmount } = render(<App />);
      expect(container.querySelector("svg.battlefield")?.getAttribute("data-orientation")).toBe("landscape");
      unmount();
    } finally {
      cleanup();
      vi.unstubAllGlobals();
    }
  });
});

describe("portrait map rotation", () => {
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  let portrait = false;

  function installOrientation(initialPortrait: boolean) {
    portrait = initialPortrait;
    listeners.clear();
    window.matchMedia = ((query: string) => ({
      get matches() { return query.includes("portrait") ? portrait : false; },
      media: query,
      addEventListener: (_: string, listener: (event: MediaQueryListEvent) => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: (event: MediaQueryListEvent) => void) => listeners.delete(listener),
    })) as unknown as typeof window.matchMedia;
  }

  function rotateTo(nextPortrait: boolean) {
    portrait = nextPortrait;
    act(() => { listeners.forEach((listener) => listener({ matches: nextPortrait } as MediaQueryListEvent)); });
  }

  function basePositions(container: HTMLElement) {
    const read = (selector: string) => {
      const rect = container.querySelector(selector)!;
      return { x: Number(rect.getAttribute("x")), y: Number(rect.getAttribute("y")) };
    };
    return { player: read(".friendly-base"), enemy: read(".enemy-base") };
  }

  afterEach(() => {
    delete (window as { matchMedia?: unknown }).matchMedia;
  });

  it("#23-1 縦長画面では自軍本陣が下、敵本陣が上に描かれる", () => {
    installOrientation(true);
    const { container } = render(<App />);

    const { player, enemy } = basePositions(container);
    expect(container.querySelector("svg.battlefield")?.getAttribute("viewBox")).toBe("0 0 456 788");
    expect(player.y).toBeGreaterThan(enemy.y);
  });

  it("#23-2 横長画面では従来通り左が自軍、右が敵軍で描かれる", () => {
    installOrientation(false);
    const { container } = render(<App />);

    const { player, enemy } = basePositions(container);
    expect(container.querySelector("svg.battlefield")?.getAttribute("viewBox")).toBe("0 0 760 456");
    expect(player.x).toBeLessThan(enemy.x);
    expect(player.y).toBe(enemy.y);
  });

  it("#23-3 対局中に縦横を切り替えても表示が追従し、対局状態は変わらない", async () => {
    installOrientation(false);
    const user = userEvent.setup();
    const { container } = render(<App />);
    await dismissBattleBriefing(user);
    beginBattle();
    const before = screen.getAllByRole("button", { name: /を選択$/ }).map((node) => node.getAttribute("aria-label"));
    const time = within(screen.getByRole("banner")).getByText(/^\d\d:\d\d:\d\d$/).textContent;

    rotateTo(true);
    expect(container.querySelector("svg.battlefield")?.getAttribute("data-orientation")).toBe("portrait");
    expect(basePositions(container).player.y).toBeGreaterThan(basePositions(container).enemy.y);
    expect(screen.getAllByRole("button", { name: /を選択$/ }).map((node) => node.getAttribute("aria-label"))).toEqual(before);
    expect(within(screen.getByRole("banner")).getByText(time!)).toBeTruthy();
    expect(screen.getByText("進行中")).toBeTruthy();

    rotateTo(false);
    expect(container.querySelector("svg.battlefield")?.getAttribute("data-orientation")).toBe("landscape");
    expect(basePositions(container).player.x).toBeLessThan(basePositions(container).enemy.x);
  });

  it("#23-4 縦長でも文字とアイコンは回転させず正立して描かれる", () => {
    installOrientation(true);
    const { container } = render(<App />);

    expect(container.querySelector("svg.battlefield [transform*='rotate']")).toBeNull();
    expect(container.querySelector("svg.battlefield[style*='rotate']")).toBeNull();
    const commander = screen.getByLabelText("総大将 劉烈 兵力100");
    expect(within(commander).getByText("総")).toBeTruthy();
    expect(commander.getAttribute("transform")).toMatch(/^translate\(/);
  });

  it("#23-5 縦長表示でのクリックが元の座標として解釈される（目的地指定・部隊選択）", async () => {
    installOrientation(true);
    const user = userEvent.setup();
    render(<App />);
    await dismissBattleBriefing(user);

    await user.click(screen.getByRole("button", { name: /中軍・.*を選択/ }));
    const dialog = screen.getByRole("dialog", { name: "命令を選択" });
    expect(within(dialog).getByRole("group", { name: "中軍の状態" })).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "取消" }));

    beginBattle();
    await user.click(screen.getByRole("button", { name: /新規軍令/ }));
    await user.click(screen.getByRole("button", { name: "斥候を派遣" }));
    await user.click(screen.getByLabelText("11,1 河川"));
    expect(screen.getByRole("alert").textContent).toContain("河川は通行できません");
    const tile = screen.getByLabelText("6,7 街道");
    const rect = tile.querySelector("rect")!;
    expect([rect.getAttribute("x"), rect.getAttribute("y")]).toEqual(["228", "532"]);
    await user.click(tile);
    expect(screen.getByText(/本陣から斥候を地点 \(6, 7\) へ派遣しました/)).toBeTruthy();
  });

  it("#73-1 縦長では行き先案内用の領域を常設し、マスへのフォーカスでページを動かさない", async () => {
    installOrientation(true);
    const user = userEvent.setup();
    const focus = vi.spyOn(SVGElement.prototype, "focus");
    const { container } = render(<App />);
    const statusArea = container.querySelector(".portrait-status-area");
    expect(statusArea).toBeTruthy();

    await dismissBattleBriefing(user);
    beginBattle();
    await user.click(screen.getByRole("button", { name: /新規軍令/ }));
    await user.click(screen.getByRole("button", { name: "斥候を派遣" }));

    expect(container.querySelector(".portrait-status-area")).toBe(statusArea);
    expect(statusArea?.querySelector(".map-prompt")).toBeTruthy();
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
  });

  it("#73-2 縦長の戦闘バナーはマップ上部に表示し、部隊表示に重ねない", () => {
    installOrientation(true);
    bannerScenario.cooldownSequence = true;
    vi.useFakeTimers();
    try {
      const { container } = render(<App />);
      fireEvent.click(within(screen.getByRole("dialog", { name: "新しい軍議" }))
        .getByRole("button", { name: /田字路の戦いの編成を決める/ }));
      fireEvent.click(screen.getByRole("button", { name: /おまかせ/ }));
      beginBattle();
      act(() => { vi.advanceTimersByTime(1000); });

      const banner = container.querySelector(".battle-banner");
      expect(banner?.parentElement).toBe(container.querySelector(".portrait-status-area"));
      expect(container.querySelector(".map-panel")?.contains(banner)).toBe(false);
    } finally {
      vi.useRealTimers();
      bannerScenario.cooldownSequence = false;
    }
  });

  it("#73-3 横長の行き先選択中も戦闘バナーを表示する", () => {
    installOrientation(false);
    bannerScenario.cooldownSequence = true;
    vi.useFakeTimers();
    try {
      const { container } = render(<App />);
      fireEvent.click(within(screen.getByRole("dialog", { name: "新しい軍議" }))
        .getByRole("button", { name: "閉じる" }));
      beginBattle();
      fireEvent.click(screen.getByRole("button", { name: /新規軍令/ }));
      fireEvent.click(screen.getByRole("button", { name: "斥候を派遣" }));
      act(() => { vi.advanceTimersByTime(1000); });

      expect(container.querySelector(".map-panel .battle-banner")).toBeTruthy();
      expect(container.querySelector(".status-area .map-prompt")).toBeTruthy();
    } finally {
      vi.useRealTimers();
      bannerScenario.cooldownSequence = false;
    }
  });

  it("#73-4 縦長の武将選択中はバナーを保留し、選択後に表示する", () => {
    installOrientation(true);
    bannerScenario.cooldownSequence = true;
    vi.useFakeTimers();
    try {
      const { container } = render(<App />);
      fireEvent.click(within(screen.getByRole("dialog", { name: "新しい軍議" }))
        .getByRole("button", { name: "閉じる" }));
      beginBattle();
      fireEvent.click(screen.getByRole("button", { name: /新規軍令/ }));
      fireEvent.click(screen.getByRole("button", { name: "武将に命令" }));
      act(() => { vi.advanceTimersByTime(1000); });

      const statusArea = container.querySelector(".portrait-status-area");
      expect(statusArea?.querySelector(".map-prompt")).toBeTruthy();
      expect(statusArea?.querySelector(".battle-banner")).toBeNull();

      fireEvent.click(within(statusArea as HTMLElement).getByRole("button", { name: "取消" }));
      expect(statusArea?.querySelector(".battle-banner")).toBeTruthy();
    } finally {
      vi.useRealTimers();
      bannerScenario.cooldownSequence = false;
    }
  });

  it("#73-5 対局終了後は選択状態が残っても戦闘バナーを表示する", () => {
    installOrientation(true);
    bannerScenario.forceDraw = true;
    vi.useFakeTimers();
    try {
      const { container } = render(<App />);
      fireEvent.click(within(screen.getByRole("dialog", { name: "新しい軍議" }))
        .getByRole("button", { name: /河畔の戦いの編成を決める/ }));
      fireEvent.click(screen.getByRole("button", { name: /おまかせ/ }));
      beginBattle();
      fireEvent.click(screen.getByRole("button", { name: /新規軍令/ }));
      fireEvent.click(screen.getByRole("button", { name: "斥候を派遣" }));
      act(() => { vi.advanceTimersByTime(1000); });

      const statusArea = container.querySelector(".portrait-status-area");
      expect(screen.getByText("引き分け")).toBeTruthy();
      expect(statusArea?.querySelector(".map-prompt")).toBeNull();
      expect(statusArea?.querySelector(".battle-banner")).toBeTruthy();
    } finally {
      vi.useRealTimers();
      bannerScenario.forceDraw = false;
    }
  });

  it("#69-1 縦長画面ではマップが見出し・凡例を介さず操作部の直下に置かれる", () => {
    installOrientation(true);
    const { container } = render(<App />);

    expect(container.querySelector(".game-shell")?.classList.contains("portrait-layout")).toBe(true);
    expect(container.querySelector(".map-panel > .panel-heading")).toBeNull();
    expect(container.querySelector(".map-panel > .map-scroll > svg.battlefield")).toBeTruthy();
    expect(container.querySelector(".map-panel .legend, .map-panel .map-footer")).toBeNull();
  });

  it("#69-2 縦長画面でも常時表示の操作部が使える", async () => {
    installOrientation(true);
    const user = userEvent.setup();
    render(<App />);
    await dismissBattleBriefing(user);

    const controls = screen.getByRole("region", { name: "時間操作" });
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
    expect(within(screen.getByRole("banner")).getByText(/モード：/)).toBeTruthy();
    expect(within(screen.getByRole("banner")).getByText("開戦前")).toBeTruthy();
    expect(within(controls).getByText("進行速度")).toBeTruthy();
    beginBattle();
    expect(screen.getByText("進行中")).toBeTruthy();
    await user.click(within(controls).getByRole("button", { name: "2x" }));
    expect(within(controls).getByRole("button", { name: "2x" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(within(controls).getByRole("button", { name: /停止/ }));
    expect(screen.getByText("停止中")).toBeTruthy();
    await user.click(within(controls).getByRole("button", { name: /新規軍令/ }));
    expect(screen.getByRole("dialog", { name: "新規軍令" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "軍令を閉じる" }));
    await user.click(within(controls).getByRole("button", { name: "新しい軍議" }));
    expect(screen.getByRole("dialog", { name: "新しい軍議" })).toBeTruthy();
  });

  it("#69-3 縦長画面で退避した部隊・斥候報告・戦況記録・ヘルプ・凡例・過去の戦闘報告にメニューから到達できる", async () => {
    installOrientation(true);
    const user = userEvent.setup();
    const { container } = render(<App />);
    await dismissBattleBriefing(user);

    const menu = container.querySelector("details.portrait-menu")!;
    expect(menu.hasAttribute("open")).toBe(false);
    await user.click(within(menu as HTMLElement).getByText("メニュー"));
    expect(menu.hasAttribute("open")).toBe(true);
    expect(within(menu as HTMLElement).getByText("味方")).toBeTruthy();
    expect(menu.querySelector(".map-footer")).toBeTruthy();
    expect(menu.querySelector(".latest-event")).toBeTruthy();
    for (const [name, dialogName] of [["部隊", "味方部隊"], [/斥候報告/, "斥候報告"], ["戦況記録", "戦況記録"], ["ヘルプ", "ヘルプ"]] as const) {
      await user.click(within(menu as HTMLElement).getByRole("button", { name }));
      const dialog = screen.getByRole("dialog");
      expect(within(dialog).getByRole("heading", { name: dialogName })).toBeTruthy();
      await user.click(within(dialog).getByRole("button", { name: "閉じる" }));
    }
  });

  it("#69-3 縦長画面でメニューを開いたままマップ選択へ進むとメニューが閉じる", async () => {
    installOrientation(true);
    const user = userEvent.setup();
    const { container } = render(<App />);
    await dismissBattleBriefing(user);
    beginBattle();

    const menu = container.querySelector("details.portrait-menu")!;
    await user.click(within(menu as HTMLElement).getByText("メニュー"));
    expect(menu.hasAttribute("open")).toBe(true);
    await user.click(screen.getByRole("button", { name: /新規軍令/ }));
    await user.click(screen.getByRole("button", { name: "斥候を派遣" }));
    expect(screen.getByText("斥候の行き先を選択")).toBeTruthy();
    expect(menu.hasAttribute("open")).toBe(false);
  });

  it("#69-3 縦長画面のハードでは過去の戦闘報告がメニュー内にある", () => {
    installOrientation(true);
    const { container } = render(<App />);
    const dialog = screen.getByRole("dialog", { name: "新しい軍議" });
    fireEvent.click(within(dialog).getByRole("radio", { name: /ハード/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: /田字路の戦いの編成を決める/ }));
    fireEvent.click(screen.getByRole("button", { name: /おまかせ/ }));

    const reports = container.querySelector("details.combat-reports");
    expect(reports).toBeTruthy();
    expect(reports?.closest("details.portrait-menu")).toBeTruthy();
  });

  it("#69-4 終局後は種明かしの時刻選択バーが操作部に出て、マップの大きさは変わらない", () => {
    installOrientation(true);
    bannerScenario.forceDraw = true;
    vi.useFakeTimers();
    try {
      const { container } = render(<App />);
      fireEvent.click(within(screen.getByRole("dialog", { name: "新しい軍議" })).getByRole("button", { name: /田字路の戦いの編成を決める/ }));
      fireEvent.click(screen.getByRole("button", { name: /おまかせ/ }));
      const mapBefore = container.querySelector("svg.battlefield")!;
      const before = [mapBefore.getAttribute("viewBox"), mapBefore.getAttribute("class"), mapBefore.parentElement?.className];
      expect(screen.queryByLabelText("時刻を選択")).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: /開戦/ }));
      act(() => { vi.advanceTimersByTime(1000); });

      const controls = screen.getByRole("region", { name: "時間操作" });
      expect(within(controls).getByLabelText("時刻を選択")).toBeTruthy();
      expect(within(controls).getByRole("button", { name: "前へ" })).toBeTruthy();
      expect(within(controls).getByRole("button", { name: "次へ" })).toBeTruthy();
      expect(within(controls).getByText(/振り返り時刻/)).toBeTruthy();
      expect(within(controls).queryByRole("button", { name: /新規軍令/ })).toBeNull();
      expect(within(controls).queryByText("進行速度")).toBeNull();
      expect(within(controls).getByRole("button", { name: "新しい軍議" })).toBeTruthy();
      const mapAfter = container.querySelector("svg.battlefield")!;
      expect([mapAfter.getAttribute("viewBox"), mapAfter.getAttribute("class"), mapAfter.parentElement?.className]).toEqual(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it("#69-5 横長画面では従来通り操作部・見出し・凡例が常時表示される", async () => {
    installOrientation(false);
    const user = userEvent.setup();
    const { container } = render(<App />);
    await dismissBattleBriefing(user);

    expect(container.querySelector(".portrait-menu")).toBeNull();
    expect(container.querySelector(".game-shell")?.classList.contains("portrait-layout")).toBe(false);
    const controls = screen.getByRole("region", { name: "時間操作" });
    for (const name of [/開戦/, /新規軍令/, /部隊/, /斥候報告/, "戦況記録", "新しい軍議", "ヘルプ"]) {
      expect(within(controls).getByRole("button", { name })).toBeTruthy();
    }
    expect(container.querySelector(".map-panel > .panel-heading .legend")).toBeTruthy();
    expect(container.querySelector(".map-panel > .map-footer")).toBeTruthy();
    expect(container.querySelector(".status-area .latest-event")).toBeTruthy();
  });
});
