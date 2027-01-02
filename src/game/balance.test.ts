import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  getPlayerKnownState,
  planOrders,
  renderBalanceSummary,
  runBalanceTournament,
} from "./balance";
import { createInitialState, issueOrderForFaction, startBattle, tick } from "./engine";
import type { BalanceSettings, PlayerKnownState } from "./balance";
import type { EnemyIntelligenceReport, EnemyObservation } from "./model";
import { parseArguments, resolveOutputPaths } from "../../specs/balance/cli-args";

const settings = (seeds: number[]): BalanceSettings => ({
  battleId: "river-three",
  mode: "easy",
  maxDurationSeconds: 120,
  seeds,
  policies: ["charge", "headquarters"],
});

describe("headless balance matches", () => {
  it("#75-1 同じシードと方針で対局結果を再現する", () => {
    const first = runBalanceTournament(settings([17]));
    const second = runBalanceTournament(settings([17]));
    expect(first.games).toEqual(second.games);
    expect(first.metrics).toEqual(second.metrics);
    expect(first.settings.seeds).toEqual([17]);
    expect(first.games).toHaveLength(2);
  });

  it("#75-1 PRNG状態が重複する範囲外シードを拒否する", () => {
    expect(() => runBalanceTournament(settings([1, 0x1_0000_0001])))
      .toThrow(/1〜4294967295/);
  });

  it("#75-2 方針はPlayer Known Stateだけを読み、古い斥候報告を使わない", () => {
    const state = createInitialState(21);
    const report: EnemyIntelligenceReport = {
      kind: "enemy",
      id: "report-1",
      unitId: "e1",
      name: "敵先鋒",
      x: 5,
      y: 4,
      estimatedTroops: 500,
      observedAt: 0,
      arrivedAt: 20,
      confidence: 85,
      estimatedRange: [425, 575],
    };
    state.time = 100;
    state.knownEnemies.player = [report];
    state.reports = [report];
    const known: PlayerKnownState = getPlayerKnownState(state, "player");
    const before = planOrders("charge", known);
    expect(known.knownEnemies).toMatchObject([{
      unitId: "e1",
      observedAt: 0,
      arrivedAt: 20,
      source: "scout-report",
    }]);
    expect(before.every((order) => order.target.x === known.enemyBase.x &&
      order.target.y === known.enemyBase.y)).toBe(true);

    state.units.find((unit) => unit.id === "e1")!.x = 5;
    state.units.find((unit) => unit.id === "e1")!.y = 4;
    const knownAfterActualChange = getPlayerKnownState(state, "player");
    expect(knownAfterActualChange).toEqual(known);
    expect(planOrders("charge", knownAfterActualChange)).toEqual(before);
    expect(() => getPlayerKnownState({ ...state, mode: "hard" }, "enemy")).toThrow(/ハードモード既知状態は未実装/);
    const enemyKnown = getPlayerKnownState(state, "enemy");
    const enemyPlan = planOrders("charge", enemyKnown);
    expect(enemyKnown.units.every((unit) => unit.id.startsWith("e"))).toBe(true);
    state.units.find((unit) => unit.id === "p1")!.x = 16;
    const enemyKnownAfterActualChange = getPlayerKnownState(state, "enemy");
    expect(enemyKnownAfterActualChange).toEqual(enemyKnown);
    expect(planOrders("charge", enemyKnownAfterActualChange)).toEqual(enemyPlan);

    const sighting = (unitId: string, observedAt: number): EnemyObservation => ({
      unitId,
      name: unitId,
      x: 5,
      y: 4,
      estimatedTroops: 500,
      observedAt,
      confidence: 100,
      estimatedRange: [500, 500],
    });
    let visible = createInitialState(23, "river-three", "easy", "preparation");
    visible = issueOrderForFaction(
      visible, "player", "p1", "attack", { x: 16, y: 4 }, "e1", "attack",
    );
    visible = startBattle(visible);
    visible.units.find((unit) => unit.id === "p1")!.localKnownEnemies = [sighting("e2", visible.time)];
    const visibleKnown = getPlayerKnownState(visible, "player");
    expect(visibleKnown.units.find((unit) => unit.id === "p1")?.order?.targetUnitId).toBe("e1");
    expect(planOrders("charge", visibleKnown).find((order) => order.unitId === "p1"))
      .toMatchObject({ targetUnitId: "e2", target: { x: 5, y: 4 } });

    const autonomousOrderState = structuredClone(visible);
    autonomousOrderState.units.find((unit) => unit.id === "p1")!.order = {
      id: "autonomy-1",
      kind: "attack",
      target: { x: 5, y: 4 },
      issuer: "autonomy",
      targetUnitId: "e2",
      issuedAt: autonomousOrderState.time,
    };
    const autonomousKnown = getPlayerKnownState(autonomousOrderState, "player");
    expect(autonomousKnown.units.find((unit) => unit.id === "p1")?.order?.targetUnitId).toBe("e2");
    expect(planOrders("charge", autonomousKnown).some((order) => order.unitId === "p1")).toBe(false);

    const differentEnemyState = structuredClone(visible);
    differentEnemyState.units.find((unit) => unit.id === "p1")!.order = {
      id: "autonomy-2",
      kind: "attack",
      target: { x: 5, y: 4 },
      issuer: "autonomy",
      targetUnitId: "e1",
      issuedAt: differentEnemyState.time,
    };
    const differentEnemyKnown = getPlayerKnownState(differentEnemyState, "player");
    expect(differentEnemyKnown.units.find((unit) => unit.id === "p1")?.order?.targetUnitId).toBeUndefined();
    expect(planOrders("charge", differentEnemyKnown).find((order) => order.unitId === "p1"))
      .toMatchObject({ targetUnitId: "e2", target: { x: 5, y: 4 } });

    const spotted = createInitialState(24);
    spotted.time = 10;
    spotted.units.find((unit) => unit.id === "e1")!.troops = 0;
    spotted.units.find((unit) => unit.id === "e1")!.localKnownEnemies = [
      sighting("p1", 9),
      sighting("p-commander", 10),
    ];
    spotted.units.find((unit) => unit.id === "e2")!.localKnownEnemies = [sighting("p2", 10)];
    const spottedKnown = getPlayerKnownState(spotted, "enemy");
    expect(spottedKnown.knownEnemies.map((enemy) => enemy.unitId)).toEqual(["p2"]);
    const spottedPlan = planOrders("charge", spottedKnown);
    spotted.units.find((unit) => unit.id === "p2")!.x = 17;
    const spottedKnownAfterActualChange = getPlayerKnownState(spotted, "enemy");
    expect(spottedKnownAfterActualChange).toEqual(spottedKnown);
    expect(planOrders("charge", spottedKnownAfterActualChange)).toEqual(spottedPlan);

    let queued = issueOrderForFaction(createInitialState(25), "player", "p1", "attack", { x: 16, y: 4 }, "e1");
    queued = issueOrderForFaction(queued, "player", "p1", "attack", { x: 16, y: 6 }, "e2");
    expect(getPlayerKnownState(queued, "player").pendingOrders).toEqual([{
      unitId: "p1",
      kind: "attack",
      target: { x: 16, y: 6 },
      targetUnitId: "e2",
    }]);

    let enemyOrder = issueOrderForFaction(createInitialState(22), "enemy", "e1", "move", { x: 15, y: 4 });
    const commandId = enemyOrder.messengers[0].id;
    expect(enemyOrder.units.find((unit) => unit.id === "e1")?.order).toBeNull();
    expect(enemyOrder.messengers).toMatchObject([{ faction: "enemy", purpose: "command", status: "traveling" }]);
    for (let index = 0; index < 60 &&
        enemyOrder.messengers.find((messenger) => messenger.id === commandId)?.status === "traveling"; index += 1) {
      enemyOrder = tick(enemyOrder, { enemyCommander: false });
    }
    expect(enemyOrder.messengers.find((messenger) => messenger.id === commandId)?.status).toBe("arrived");
    expect(enemyOrder.units.find((unit) => unit.id === "e1")?.order).toMatchObject({
      issuer: "enemy",
      kind: "move",
      target: { x: 15, y: 4 },
    });
  });

  it("#75-3 方針総当たりを先後入れ替えで測り、勝率・時間・初接触を集計する", () => {
    const result = runBalanceTournament({ ...settings([31]), maxDurationSeconds: 1800 });
    expect(result.games.map(({ playerPolicy, enemyPolicy, mirror }) => ({
      playerPolicy, enemyPolicy, mirror,
    }))).toEqual([
      { playerPolicy: "charge", enemyPolicy: "headquarters", mirror: false },
      { playerPolicy: "headquarters", enemyPolicy: "charge", mirror: true },
    ]);
    expect(result.metrics.byFaction.player.games).toBe(2);
    expect(result.metrics.byFaction.enemy.games).toBe(2);
    expect(result.metrics.byFaction.player.drawRate).toBe(
      result.metrics.byFaction.player.draws / result.metrics.byFaction.player.games,
    );
    expect(result.metrics.byPolicy.charge.byFaction.player.games).toBe(1);
    expect(result.metrics.duration).toHaveProperty("medianSeconds");
    expect(result.metrics.firstContact).toHaveProperty("p75Seconds");
    expect(result.metrics.firstContact.medianSeconds).not.toBeNull();
    expect(result.games.reduce((count, game) => count + game.scoutReportsReceived, 0)).toBeGreaterThan(0);
  });

  it("#95-7 編成の選択肢ごとに勝率を測り、既定は従来の編成で測る", () => {
    const base = { ...settings([33]), maxDurationSeconds: 600 };
    const result = runBalanceTournament({
      ...base,
      formations: [{ playerCorps: 3, enemyPattern: "even" }, { playerCorps: 6, enemyPattern: "dispersed" }],
    });
    expect(result.games).toHaveLength(4);
    expect(result.games.map((game) => game.formation)).toEqual(["3:even", "3:even", "6:dispersed", "6:dispersed"]);
    expect(Object.keys(result.metrics.byFormation).sort()).toEqual(["3:even", "6:dispersed"]);
    expect(result.metrics.byFormation["6:dispersed"].games).toBe(2);
    expect(renderBalanceSummary(result)).toContain("編成別成績");
    const legacy = runBalanceTournament(base);
    expect(legacy.games.every((game) => game.formation === "3:even")).toBe(true);
    expect(() => runBalanceTournament({ ...base, formations: [{ playerCorps: 99, enemyPattern: "even" }] })).toThrow();
  }, 20_000);

  it("#75-3 時間切れ局を決着時間から除外し、全局所要時間を別に集計する", () => {
    const result = runBalanceTournament({ ...settings([32]), maxDurationSeconds: 1 });
    expect(result.games.every((game) => game.result === "timeout")).toBe(true);
    expect(result.metrics.duration).toMatchObject({
      decidedGames: 0,
      medianSeconds: null,
      p25Seconds: null,
      p75Seconds: null,
      minimumSeconds: null,
      maximumSeconds: null,
    });
    expect(result.metrics.elapsedDuration.medianSeconds).toBe(1);
    const summary = renderBalanceSummary(result);
    expect(summary).toContain("決着時間：データなし（決着 0/2局、範囲 データなし）");
    expect(summary).toContain("全局所要時間（時間切れを含む）：1秒");
  });

  it("#75-5 CIは何百局ものヘッドレス対局を起動しない", () => {
    const workflows = new URL("../../.github/workflows/", import.meta.url);
    const references = readdirSync(workflows)
      .filter((file) => file.endsWith(".yml") || file.endsWith(".yaml"))
      .filter((file) => readFileSync(new URL(file, workflows), "utf8").includes("specs/balance/run.mjs"));
    expect(references).toEqual([]);
    expect(() => resolveOutputPaths("/tmp/issue-75-invalid.txt")).toThrow(/\.json/);
    expect(() => parseArguments([
      "--games",
      "2",
      "--seeds",
      "17",
      "--outpt",
      "/tmp/issue-75-unknown-option.json",
    ])).toThrow(/不明なオプション/);
  });
});
