import { describe, expect, it } from "vitest";
import { BATTLES, terrainFor } from "./battles";
import {
  createInitialState,
  dispatchScout,
  getBattleReplay,
  getPlayerView,
  isFieldForceExhausted,
  issueOrder,
  issueOrderForFaction,
  isValidDestination,
  startBattle,
  tick,
} from "./engine";
import type { BattleId, GameState, ObservedAttack, RouteCellObservation } from "./model";

function advance(state: GameState, seconds: number): GameState {
  let current = state;
  for (let index = 0; index < seconds; index += 1) {
    current = tick(current);
  }
  return current;
}

function defeatCommander(state: GameState, faction: "player" | "enemy"): void {
  state.units.find((unit) => unit.id === `${faction === "player" ? "p" : "e"}-commander`)!.troops = 0;
}

describe("hard mode scout limit", () => {
  const started = (mode: "easy" | "hard") => startBattle(createInitialState(1, "river-three", mode, "preparation"));

  it("rejects a third simultaneous scout and duplicate targets in hard mode", () => {
    let state = dispatchScout(started("hard"), { x: 8, y: 4 });
    expect(() => dispatchScout(state, { x: 8, y: 4 })).toThrow("すでに斥候が向かっています");
    state = dispatchScout(state, { x: 9, y: 5 });
    expect(() => dispatchScout(state, { x: 7, y: 3 })).toThrow("同時に2隊まで");
    expect(getPlayerView(state).scoutDispatch).toMatchObject({ limited: true, max: 2, active: 2, remaining: 0 });
  });

  it("returns scouts to base after reaching an area without finding enemies", () => {
    let state = dispatchScout(started("hard"), { x: 2, y: 6 });
    for (let i = 0; i < 20 && !state.scouts[0].completed; i += 1) {
      state = advance(state, 1);
    }
    expect(state.scouts[0]).toMatchObject({ returning: true, completed: true });
    expect(state.messengers.some((messenger) => messenger.scoutId === state.scouts[0].id)).toBe(false);
    expect(getPlayerView(state).scoutDispatch).toMatchObject({ active: 0, remaining: 2 });
  });

  it.each(["hard", "easy"] as const)("斥候の報告作成通知は%sモードでどう出るか（例E）", (mode) => {
    let state = started(mode);
    const enemy = state.units.find((unit) => unit.faction === "enemy" && !unit.isCommander)!;
    enemy.x = 5;
    enemy.y = 6;
    state = dispatchScout(state, { x: 2, y: 6 });
    for (let i = 0; i < 20 && !state.messengers.some((messenger) => messenger.scoutId); i += 1) {
      state = advance(state, 1);
    }
    const notice = (view: ReturnType<typeof getPlayerView>) =>
      view.events.some((event) => event.text.includes("報告を作成し"));
    const pending = state.messengers.find((messenger) => messenger.scoutId)!;
    expect(pending.status).toBe("traveling");
    expect(notice(getPlayerView(state))).toBe(mode === "easy");
    for (let i = 0; i < 60 && pending.status === "traveling"; i += 1) {
      state = advance(state, 1);
      const current = state.messengers.find((messenger) => messenger.id === pending.id)!;
      if (current.status !== "traveling") break;
      expect(notice(getPlayerView(state))).toBe(mode === "easy");
    }
    expect(getPlayerView(state).events.some((event) => event.text.includes("斥候報告が本陣に到着"))).toBe(true);
  });

  it("does not complete a scout at the destination when it discovers an enemy there", () => {
    let state = started("hard");
    const enemy = state.units.find((unit) => unit.faction === "enemy" && !unit.isCommander)!;
    enemy.x = 5;
    enemy.y = 6;
    state = dispatchScout(state, { x: 2, y: 6 });
    for (let i = 0; i < 20 && !state.messengers.some((messenger) => messenger.scoutId); i += 1) {
      state = advance(state, 1);
    }
    expect(state.scouts[0]).toMatchObject({ x: 2, y: 6, returning: true, completed: false });
    expect(state.messengers.some((messenger) => messenger.scoutId === state.scouts[0].id)).toBe(true);
    expect(getPlayerView(state).scoutDispatch).toMatchObject({ active: 1, remaining: 1 });
    state.scouts[0].completed = true;
    expect(getPlayerView(state).scoutDispatch).toMatchObject({ active: 1, remaining: 1 });
    state.messengers.find((messenger) => messenger.scoutId === state.scouts[0].id)!.status = "arrived";
    expect(getPlayerView(state).scoutDispatch).toMatchObject({ active: 0, remaining: 2 });
  });

  it("keeps easy mode unlimited", () => {
    let state = started("easy");
    for (let i = 0; i < 4; i += 1) state = dispatchScout(state, { x: 8, y: 4 });
    expect(state.scouts).toHaveLength(4);
    expect(getPlayerView(state).scoutDispatch).toMatchObject({ limited: false, max: null, remaining: null });
  });
});

describe("scout report context", () => {
  it.each(["easy", "hard"] as const)("%s: 敵発見時の目的地と観測地点を到着後に報告する", (mode) => {
    let state = createInitialState(1, "river-three", mode);
    for (const unit of state.units) {
      if (!unit.isCommander && unit.id !== "e1") unit.troops = 0;
    }
    Object.assign(state.units.find((unit) => unit.id === "e1")!, { x: 5, y: 6 });
    state = dispatchScout(state, { x: 15, y: 4 });
    for (let i = 0; i < 20 && !state.messengers.some((messenger) => messenger.scoutId); i += 1) {
      state = tick(state);
    }
    const messenger = state.messengers.find((item) => item.scoutId)!;
    const observation = messenger.report!;
    const context = messenger.scoutContext!;
    expect(context.destination).toEqual({ x: 15, y: 4 });
    expect(context.position).toEqual({ x: state.scouts[0].x, y: state.scouts[0].y });
    expect(context.position).not.toEqual(context.destination);
    expect(context.returnReason).toBe("enemy-found");
    expect(state.scouts[0].returning).toBe(true);
    expect(getPlayerView(state).reports).toHaveLength(0);
    expect(getPlayerView(state).events.some((event) => event.text.includes("帰還理由"))).toBe(false);

    state = advance(state, 20);
    const report = getPlayerView(state).reports[0];
    expect(report).toMatchObject({ ...observation, scoutContext: context });
    expect(report.arrivedAt).toBeGreaterThan(report.observedAt);
    const text = getPlayerView(state).events.find((event) => event.text.includes("帰還理由"))!.text;
    expect(text).toContain("目的地：地点 (16, 5)");
    expect(text).toContain(`発見場所（斥候）：地点 (${context.position.x + 1}, ${context.position.y + 1})`);
    expect(text).toContain(`敵の位置：地点 (${observation.x + 1}, ${observation.y + 1})`);
    expect(text).toContain("帰還理由：敵発見のため帰還");
    expect(text).toMatch(/観測 06:00:\d{2} · 到着 06:00:\d{2}/);
  });

  it.each(["easy", "hard"] as const)("%s: 敵がいなければ目的地到達後、本陣へ異常なしの報告を届ける", (mode) => {
    let state = createInitialState(1, "river-three", mode);
    for (const unit of state.units) if (unit.faction === "enemy" && !unit.isCommander) unit.troops = 0;
    state = dispatchScout(state, { x: 3, y: 6 });
    state = advance(state, 4);
    expect(state.scouts[0]).toMatchObject({ x: 3, y: 6, returning: true, completed: false });
    expect(getPlayerView(state).reports).toHaveLength(0);
    expect(getPlayerView(state).events.some((event) => event.text.includes("異常なし"))).toBe(false);
    state = advance(state, 5);
    expect(state.scouts[0]).toMatchObject({ ...BATTLES[state.battleId].bases.player, completed: true });
    expect(getPlayerView(state).reports).toHaveLength(1);
    expect(getPlayerView(state).reports[0]).toMatchObject({
      kind: "clear", observedAt: 4, arrivedAt: 9,
      scoutContext: { destination: { x: 3, y: 6 }, position: { x: 3, y: 6 }, returnReason: "destination-reached" },
    });
    expect(state.knownEnemies.player).toHaveLength(0);
    expect(getPlayerView(state).events.at(-1)?.text).toBe("斥候報告が本陣に到着しました。目的地：地点 (4, 7)。到達地点：地点 (4, 7)。帰還理由：目的地到達（異常なし）で帰還。観測 06:00:04 · 到着 06:00:09。");
    expect(advance(state, 10).reports).toHaveLength(1);
    expect(getPlayerView(state).scoutDispatch.active).toBe(0);
  });

  it.each(["easy", "hard"] as const)("%s: 目的地到達後に敵を発見しても帰還理由を保持する", (mode) => {
    let state = createInitialState(1, "river-three", mode);
    for (const unit of state.units) if (unit.faction === "enemy" && !unit.isCommander) unit.troops = 0;
    state = dispatchScout(state, { x: 3, y: 6 });
    state = advance(state, 4);
    expect(state.scouts[0].arrivalReport?.kind).toBe("clear");
    Object.assign(state.units.find((unit) => unit.id === "e1")!, { x: 5, y: 6, troops: 500 });
    state = tick(state);
    expect(state.scouts[0].arrivalReport).toBeUndefined();
    Object.assign(state.units.find((unit) => unit.id === "e2")!, {
      x: state.scouts[0].x, y: state.scouts[0].y, troops: 500,
    });
    state = advance(state, 20);
    const reports = getPlayerView(state).reports;
    expect(reports).toHaveLength(2);
    expect(reports.every((report) => report.kind !== "clear" && report.scoutContext?.returnReason === "destination-reached")).toBe(true);
    const reportEvents = getPlayerView(state).events.filter((event) => event.text.includes("帰還理由"));
    expect(reportEvents).toHaveLength(2);
    expect(reportEvents.every((event) => event.text.includes("帰還理由：目的地到達後に帰還"))).toBe(true);
    expect(state.scouts[0].completed).toBe(true);
  });
});

describe("preparation phase and mode", () => {
  it("defaults to easy mode in battle phase and keeps the chosen mode", () => {
    const state = createInitialState();
    expect([state.mode, state.phase]).toEqual(["easy", "battle"]);
    expect(createInitialState(1, "river-three", "hard", "preparation")).toMatchObject({
      mode: "hard",
      phase: "preparation",
    });
  });

  it("keeps the clock stopped and rejects scouts until the battle starts", () => {
    const state = createInitialState(1, "river-three", "easy", "preparation");
    expect(advance(state, 5).time).toBe(0);
    expect(() => dispatchScout(state, { x: 8, y: 4 })).toThrow("開戦前は斥候を派遣できません");
    const started = startBattle(state);
    expect(getPlayerView(started).phase).toBe("battle");
    expect(advance(started, 3).time).toBe(3);
    expect(dispatchScout(started, { x: 8, y: 4 }).scouts).toHaveLength(1);
  });

  it("applies initial orders immediately without a messenger", () => {
    let state = createInitialState(1, "river-three", "easy", "preparation");
    state = issueOrder(state, "p1", "move", { x: 8, y: 4 });
    state = issueOrder(state, "p2", "defend", { x: 8, y: 6 });
    expect(state.units.find((unit) => unit.id === "p1")?.order).toMatchObject({ kind: "move", target: { x: 8, y: 4 } });
    expect(state.units.find((unit) => unit.id === "p2")?.order?.target).toEqual({ x: 3, y: 6 });
    const view = getPlayerView(state);
    expect(view.pendingOrders).toHaveLength(0);
    expect(view.messengers).toHaveLength(0);
    expect(view.units[0].latestArrivedPlayerOrderId).toBe(view.units[0].order?.id);
    const moved = advance(startBattle(state), 10).units.find((unit) => unit.id === "p1");
    expect(moved?.x).toBeGreaterThan(3);
  });
});

describe("simulation", () => {
  function autonomyOrder(
    faction: "player" | "enemy",
    traits: { aggression: number; caution: number; independence: number },
    ownTroops = 500,
    enemyTroops = 400,
    morale = 80,
  ) {
    const state = createInitialState(102);
    const actorId = faction === "player" ? "p1" : "e1";
    const opponentId = faction === "player" ? "e1" : "p1";
    for (const unit of state.units) {
      if (unit.id !== actorId && unit.id !== opponentId) unit.troops = 0;
    }
    const actor = state.units.find((unit) => unit.id === actorId)!;
    const opponent = state.units.find((unit) => unit.id === opponentId)!;
    Object.assign(actor, { x: 5, y: 4, troops: ownTroops, morale, order: null });
    Object.assign(opponent, {
      x: 7, y: 4, troops: enemyTroops,
      order: { id: "hold", kind: "wait", target: { x: 7, y: 4 }, issuedAt: 0 },
    });
    Object.assign(state.officers.find((officer) => officer.id === actor.officerId)!, traits);
    return tick(state).units.find((unit) => unit.id === actorId)!.order;
  }

  it("#102-1 移動後は仕掛けず待機し、隣接した敵には攻撃する", () => {
    let state = createInitialState(102);
    for (const unit of state.units) if (unit.id !== "p1" && unit.id !== "e1") unit.troops = 0;
    const friendly = state.units.find((unit) => unit.id === "p1")!;
    let enemy = state.units.find((unit) => unit.id === "e1")!;
    Object.assign(friendly, {
      x: 3, y: 4,
      order: { id: "move", kind: "move", target: { x: 5, y: 4 }, encounterPolicy: "stop", issuedAt: 0 },
    });
    Object.assign(enemy, {
      x: 10, y: 4,
      order: { id: "hold", kind: "wait", target: { x: 10, y: 4 }, issuedAt: 0 },
    });
    state = advance(state, 30);
    enemy = state.units.find((unit) => unit.id === "e1")!;
    expect(state.units.find((unit) => unit.id === "p1")).toMatchObject({
      x: 5, y: 4, order: { kind: "wait", target: { x: 5, y: 4 }, encounterPolicy: "stop" },
    });

    Object.assign(enemy, { x: 7, y: 4 });
    state = tick(state);
    expect(state.units.find((unit) => unit.id === "p1")).toMatchObject({
      x: 5, y: 4, order: { kind: "wait", encounterPolicy: "stop" }, engagement: null,
    });

    enemy = state.units.find((unit) => unit.id === "e1")!;
    Object.assign(enemy, { x: 6, y: 4 });
    state = advance(state, 5);
    expect(state.units.find((unit) => unit.id === "p1")?.x).toBe(5);
    expect(state.units.find((unit) => unit.id === "e1")!.troops).toBeLessThan(500);
  });

  it("#102-2 移動到着後も撃破方針を引き継ぎ、見えている敵を攻撃する", () => {
    let state = createInitialState(102);
    for (const unit of state.units) if (unit.id !== "p1" && unit.id !== "e1") unit.troops = 0;
    const friendly = state.units.find((unit) => unit.id === "p1")!;
    let enemy = state.units.find((unit) => unit.id === "e1")!;
    Object.assign(friendly, {
      x: 3, y: 4,
      order: { id: "move", kind: "move", target: { x: 5, y: 4 }, encounterPolicy: "attack", issuedAt: 0 },
    });
    Object.assign(enemy, {
      x: 10, y: 4,
      order: { id: "hold", kind: "wait", target: { x: 10, y: 4 }, issuedAt: 0 },
    });
    state = advance(state, 30);
    enemy = state.units.find((unit) => unit.id === "e1")!;
    expect(state.units.find((unit) => unit.id === "p1")).toMatchObject({
      x: 5, y: 4, order: { kind: "wait", encounterPolicy: "attack" },
    });

    Object.assign(enemy, { x: 7, y: 4 });
    state = tick(state);
    expect(state.units.find((unit) => unit.id === "p1")).toMatchObject({
      x: 5, y: 4, order: { kind: "wait", encounterPolicy: "attack" },
      engagement: { targetUnitId: "e1" },
    });
    state = advance(state, 5);
    expect(state.units.find((unit) => unit.id === "p1")).toMatchObject({
      x: 6, y: 4, order: { kind: "wait", encounterPolicy: "attack" },
      engagement: { targetUnitId: "e1" },
    });
  });

  it("#102-3 独自出撃には攻撃性70以上と独立性40以上が必要", () => {
    expect(autonomyOrder("player", { aggression: 70, caution: 20, independence: 40 }))
      .toMatchObject({ kind: "attack", issuer: "autonomy" });
    expect(autonomyOrder("player", { aggression: 69, caution: 20, independence: 100 })).toBeNull();
    expect(autonomyOrder("player", { aggression: 100, caution: 20, independence: 39 })).toBeNull();
  });

  it("#102-3 敵の優勢による独自撤退には慎重さ60以上と独立性50以上が必要", () => {
    expect(autonomyOrder("player", { aggression: 40, caution: 60, independence: 50 }, 500, 1000))
      .toMatchObject({ kind: "retreat", issuer: "autonomy" });
    expect(autonomyOrder("player", { aggression: 40, caution: 59, independence: 100 }, 500, 1000)).toBeNull();
    expect(autonomyOrder("player", { aggression: 40, caution: 100, independence: 49 }, 500, 1000)).toBeNull();
  });

  it("#102-4 低士気による撤退は個性の閾値を問わず両軍で起きる", () => {
    for (const faction of ["player", "enemy"] as const) {
      expect(autonomyOrder(faction, { aggression: 0, caution: 0, independence: 0 }, 500, 400, 19))
        .toMatchObject({ kind: "retreat", issuer: "autonomy" });
      expect(autonomyOrder(faction, { aggression: 0, caution: 0, independence: 0 }, 500, 400, 20))
        .toBeNull();
    }
  });

  it("#102-5 攻撃目標の撃破または敵なし到着で待機し、敵本陣攻撃は継続する", () => {
    let state = createInitialState(102);
    for (const unit of state.units) if (unit.id !== "p1" && unit.id !== "e1") unit.troops = 0;
    const friendly = state.units.find((unit) => unit.id === "p1")!;
    const enemy = state.units.find((unit) => unit.id === "e1")!;
    Object.assign(friendly, {
      x: 5, y: 4,
      order: { id: "attack", kind: "attack", target: { x: 7, y: 4 }, targetUnitId: "e1", encounterPolicy: "attack", issuedAt: 0 },
    });
    enemy.troops = 0;
    state = tick(state);
    expect(state.units.find((unit) => unit.id === "p1")?.order?.kind).toBe("attack");
    state = advance(state, 30);
    expect(state.units.find((unit) => unit.id === "p1")).toMatchObject({
      x: 7, y: 4, order: { kind: "wait", encounterPolicy: "attack", completed: true },
    });

    const emptyTarget = createInitialState(102);
    for (const unit of emptyTarget.units) if (unit.id !== "p1") unit.troops = 0;
    Object.assign(emptyTarget.units.find((unit) => unit.id === "p1")!, {
      order: { id: "attack", kind: "attack", target: { x: 3, y: 4 }, encounterPolicy: "attack", issuedAt: 0 },
    });
    expect(tick(emptyTarget).units.find((unit) => unit.id === "p1")?.order)
      .toMatchObject({ kind: "wait", encounterPolicy: "attack", completed: true });

    const baseAttack = createInitialState(102);
    for (const unit of baseAttack.units) {
      if (unit.id !== "p1" && unit.id !== "e-commander") unit.troops = 0;
    }
    Object.assign(baseAttack.units.find((unit) => unit.id === "p1")!, {
      x: 17, y: 6,
      order: {
        id: "attack-base", kind: "attack", target: { ...BATTLES[baseAttack.battleId].bases.enemy },
        encounterPolicy: "attack", issuedAt: 0,
      },
    });
    expect(tick(baseAttack).units.find((unit) => unit.id === "p1")?.order?.kind).toBe("attack");

    const targetDefeated = createInitialState(102);
    for (const unit of targetDefeated.units) {
      if (!["p1", "e1", "e2"].includes(unit.id)) unit.troops = 0;
    }
    targetDefeated.time = 4;
    Object.assign(targetDefeated.units.find((unit) => unit.id === "p1")!, {
      x: 4, y: 4, troops: 1000,
      order: {
        id: "attack-moving-target", kind: "attack", target: { x: 6, y: 4 },
        targetUnitId: "e1", encounterPolicy: "attack", issuedAt: 0,
      },
    });
    Object.assign(targetDefeated.units.find((unit) => unit.id === "e1")!, {
      x: 5, y: 4, troops: 1,
      order: { id: "hold-e1", kind: "wait", target: { x: 5, y: 4 }, issuedAt: 0 },
    });
    Object.assign(targetDefeated.units.find((unit) => unit.id === "e2")!, {
      x: 5, y: 5, troops: 500,
      order: { id: "hold-e2", kind: "wait", target: { x: 5, y: 5 }, issuedAt: 0 },
    });
    const confirmed = tick(targetDefeated);
    expect(confirmed.units.find((unit) => unit.id === "e1")?.troops).toBe(0);
    expect(confirmed.units.find((unit) => unit.id === "e2")?.troops).toBeGreaterThan(0);
    expect(confirmed.units.find((unit) => unit.id === "p1")).toMatchObject({
      x: 4, y: 4,
      order: {
        kind: "wait", target: { x: 4, y: 4 }, targetUnitId: "e1",
        encounterPolicy: "attack", completed: true,
      },
    });

    const locationAttack = createInitialState(102);
    for (const unit of locationAttack.units) {
      if (unit.id !== "p1" && unit.id !== "e1") unit.troops = 0;
    }
    locationAttack.time = 4;
    Object.assign(locationAttack.units.find((unit) => unit.id === "p1")!, {
      x: 4, y: 4, troops: 1000,
      order: {
        id: "attack-location", kind: "attack", target: { x: 6, y: 4 },
        encounterPolicy: "attack", issuedAt: 0,
      },
    });
    Object.assign(locationAttack.units.find((unit) => unit.id === "e1")!, {
      x: 5, y: 4, troops: 1,
      order: { id: "hold-e1", kind: "wait", target: { x: 5, y: 4 }, issuedAt: 0 },
    });
    const locationTargetDefeated = tick(locationAttack);
    expect(locationTargetDefeated.units.find((unit) => unit.id === "e1")?.troops).toBe(0);
    expect(locationTargetDefeated.units.find((unit) => unit.id === "p1")).toMatchObject({
      x: 4, y: 4,
      order: {
        kind: "wait", target: { x: 4, y: 4 },
        encounterPolicy: "attack", completed: true,
      },
    });

    const retreat = createInitialState(102);
    Object.assign(retreat.units.find((unit) => unit.id === "p1")!, {
      x: 5, y: 4, order: { id: "retreat", kind: "retreat", target: { x: 5, y: 4 }, issuedAt: 0 },
    });
    expect(tick(retreat).units.find((unit) => unit.id === "p1")?.order).toBeNull();
  });

  it("#102-6 敵AIにも独自出撃・撤退の個性条件を適用する", () => {
    expect(autonomyOrder("enemy", { aggression: 70, caution: 20, independence: 40 }))
      .toMatchObject({ kind: "attack", issuer: "autonomy" });
    expect(autonomyOrder("enemy", { aggression: 69, caution: 20, independence: 100 })).toBeNull();
    expect(autonomyOrder("enemy", { aggression: 40, caution: 60, independence: 50 }, 500, 1000))
      .toMatchObject({ kind: "retreat", issuer: "autonomy" });
    expect(autonomyOrder("enemy", { aggression: 40, caution: 60, independence: 49 }, 500, 1000)).toBeNull();

    const siegeOrder = (independence: number) => {
      const state = createInitialState(102);
      for (const unit of state.units) {
        if (!["p1", "p2", "e1"].includes(unit.id)) unit.troops = 0;
      }
      Object.assign(state.units.find((unit) => unit.id === "p1")!, {
        x: 4, y: 4, order: { id: "hold-p1", kind: "wait", target: { x: 4, y: 4 }, issuedAt: 0 },
      });
      Object.assign(state.units.find((unit) => unit.id === "p2")!, {
        x: 6, y: 4, order: { id: "hold-p2", kind: "wait", target: { x: 6, y: 4 }, issuedAt: 0 },
      });
      const enemy = state.units.find((unit) => unit.id === "e1")!;
      Object.assign(enemy, { x: 5, y: 4, order: null });
      Object.assign(state.officers.find((officer) => officer.id === enemy.officerId)!, {
        aggression: 0, caution: 70, independence,
      });
      return tick(state).units.find((unit) => unit.id === "e1")?.order?.kind;
    };
    expect(siegeOrder(50)).toBe("withdraw");
    expect(siegeOrder(49)).toBeUndefined();

    const commanderOrder = (completed: boolean) => {
      const state = createInitialState(102);
      const enemy = state.units.find((unit) => unit.id === "e1")!;
      enemy.order = {
        id: "finished", kind: "wait", target: { x: enemy.x, y: enemy.y },
        issuer: "enemy", completed, issuedAt: 0,
      };
      state.time = 19;
      return tick(state).messengers.some((messenger) =>
        messenger.purpose === "command" && messenger.targetUnitId === "e1",
      );
    };
    expect(commanderOrder(true)).toBe(true);
    expect(commanderOrder(false)).toBe(false);
  });

  it("#75-2 敵陣営の古い命令は新しい伝令到着後に上書きしない", () => {
    let state = issueOrderForFaction(createInitialState(42), "enemy", "e1", "move", { x: 15, y: 4 });
    const oldMessengerId = state.messengers.at(-1)!.id;
    state = issueOrderForFaction(state, "enemy", "e1", "move", { x: 15, y: 5 });
    const latestMessenger = state.messengers.at(-1)!;
    Object.assign(latestMessenger, { x: latestMessenger.destination.x, y: latestMessenger.destination.y });

    state = tick(state, { enemyCommander: false });
    expect(state.messengers.find((messenger) => messenger.id === latestMessenger.id)?.status).toBe("arrived");
    expect(state.units.find((unit) => unit.id === "e1")?.order?.id).toBe(latestMessenger.order?.id);

    const oldMessenger = state.messengers.find((messenger) => messenger.id === oldMessengerId)!;
    Object.assign(oldMessenger, { x: oldMessenger.destination.x, y: oldMessenger.destination.y });
    state = tick(state, { enemyCommander: false });
    expect(state.messengers.find((messenger) => messenger.id === oldMessenger.id)?.status).toBe("arrived");
    expect(state.units.find((unit) => unit.id === "e1")?.order?.id).toBe(latestMessenger.order?.id);
  });

  it.each([
    ["river-three", 3],
    ["bridges-five", 5],
    ["crossroads-seven", 7],
  ] as const)("initializes %s with %i units per side on passable distinct tiles", (battleId, count) => {
    const state = createInitialState(42, battleId);
    for (const faction of ["player", "enemy"] as const) {
      const units = state.units.filter((unit) => unit.faction === faction && !unit.isCommander);
      expect(units).toHaveLength(count);
      expect(isValidDestination(BATTLES[battleId].bases[faction], battleId)).toBe(true);
      expect(units.every((unit) =>
        isValidDestination(unit, battleId) && state.officers.some((officer) => officer.id === unit.officerId),
      )).toBe(true);
    }
    expect(new Set(state.units.filter((unit) => !unit.isCommander).map((unit) => `${unit.x},${unit.y}`)).size).toBe(count * 2);
    expect(getPlayerView(state).units).toHaveLength(count);
    expect(getPlayerView(state).knownEnemies).toHaveLength(0);
    expect(advance(state, 40)).toEqual(advance(createInitialState(42, battleId), 40));
  });

  it("uses each battlefield's own terrain, bases and command destinations", () => {
    expect(terrainFor({ x: 10, y: 3 }, "bridges-five")).toBe("road");
    expect(terrainFor({ x: 10, y: 6 }, "bridges-five")).toBe("water");
    expect(terrainFor({ x: 9, y: 5 }, "crossroads-seven")).toBe("road");
    expect(terrainFor({ x: 4, y: 4 }, "crossroads-seven")).toBe("impassable");

    const state = createInitialState(42, "crossroads-seven");
    expect(() => dispatchScout(state, { x: 4, y: 4 })).toThrow();
    expect(() => issueOrder(state, "p1", "move", { x: 4, y: 4 })).toThrow();
    const scout = dispatchScout(state, { x: 9, y: 5 });
    expect(scout.scouts[0]).toMatchObject({ x: 1, y: 10, target: { x: 9, y: 5 } });
    const ordered = issueOrder(state, "p1", "wait", { x: 5, y: 10 });
    expect(ordered.messengers[0]).toMatchObject({ x: 1, y: 10 });
    expect(advance(ordered, 12).units.find((unit) => unit.id === "p1")?.order?.kind).toBe("wait");
    const enemyCommand = advance(state, 20).messengers.find((messenger) => messenger.faction === "enemy");
    expect(enemyCommand).toMatchObject({ x: 18, y: 1, order: { target: { x: 1, y: 10 } } });
  });

  it("exposes only the player's pending and active order destinations", () => {
    const initial = createInitialState(42);
    const ordered = issueOrder(initial, "p2", "move", { x: 8, y: 6 });
    const pendingView = getPlayerView(ordered);

    expect(pendingView.pendingOrders).toMatchObject([{
      unitId: "p2",
      order: { kind: "move", target: { x: 8, y: 6 } },
      arrivalEstimateSeconds: 4,
    }]);
    expect(pendingView.units.find((unit) => unit.id === "p2")?.order).toBeNull();

    const delivered = advance(ordered, 5);
    const deliveredView = getPlayerView(delivered);
    expect(deliveredView.pendingOrders).toHaveLength(0);
    expect(deliveredView.units.find((unit) => unit.id === "p2")?.order)
      .toMatchObject({ kind: "move", target: { x: 8, y: 6 } });
  });

  it("does not resurface an older pending order after a newer order completes", () => {
    const state = issueOrder(
      issueOrder(createInitialState(42), "p2", "move", { x: 8, y: 6 }),
      "p2",
      "move",
      { x: 8, y: 7 },
    );
    const oldMessenger = state.messengers.find((messenger) =>
      messenger.order?.target.y === 6,
    )!;
    const latestMessenger = state.messengers.find((messenger) =>
      messenger.order?.target.y === 7,
    )!;
    expect(getPlayerView(state).pendingOrders).toMatchObject([{
      order: { target: { x: 8, y: 7 } },
    }]);
    latestMessenger.status = "arrived";
    state.units.find((unit) => unit.id === "p2")!.order = latestMessenger.order!;

    expect(getPlayerView(state).pendingOrders).toHaveLength(0);
    expect(getPlayerView(state).units.find((unit) => unit.id === "p2")?.latestArrivedPlayerOrderId)
      .toBe(latestMessenger.order!.id);

    state.units.find((unit) => unit.id === "p2")!.order = null;
    expect(getPlayerView(state).pendingOrders).toHaveLength(0);
    expect(oldMessenger.status).toBe("traveling");

    const oldOrderId = oldMessenger.order!.id;
    oldMessenger.x = oldMessenger.destination.x;
    oldMessenger.y = oldMessenger.destination.y;
    const afterOldArrival = tick(state);
    expect(afterOldArrival.messengers.find((messenger) => messenger.id === oldMessenger.id)?.status)
      .toBe("arrived");
    expect(afterOldArrival.units.find((unit) => unit.id === "p2")?.order?.id).not.toBe(oldOrderId);
    expect(getPlayerView(afterOldArrival).pendingOrders).toHaveLength(0);
    expect(getPlayerView(afterOldArrival).units.find((unit) => unit.id === "p2")?.latestArrivedPlayerOrderId)
      .toBe(latestMessenger.order!.id);
  });

  it("does not expose a fixed destination for a pending wait or defend order", () => {
    const initial = createInitialState(42);
    const waiting = getPlayerView(issueOrder(initial, "p2", "wait", { x: 3, y: 6 }));
    const defending = getPlayerView(issueOrder(initial, "p2", "defend", { x: 3, y: 6 }));

    expect(waiting.pendingOrders[0].order).toMatchObject({ kind: "wait", target: null });
    expect(defending.pendingOrders[0].order).toMatchObject({ kind: "defend", target: null });
  });

  it("keeps an issued destination visible when low morale creates an autonomous order", () => {
    const ordered = issueOrder(createInitialState(42), "p2", "move", { x: 8, y: 6 });
    const lowMorale = structuredClone(ordered);
    lowMorale.units.find((unit) => unit.id === "p2")!.morale = 0;
    const next = tick(lowMorale);
    const playerView = getPlayerView(next);

    expect(next.units.find((unit) => unit.id === "p2")?.order)
      .toMatchObject({ kind: "retreat", issuer: "autonomy" });
    expect(playerView.pendingOrders).toMatchObject([{
      unitId: "p2",
      order: { kind: "move", target: { x: 8, y: 6 } },
    }]);
  });

  it("makes every outer and central crossroads corridor two tiles wide", () => {
    const rows = [
      "....................",
      "....................",
      "..#######..#######..",
      "..#######..#######..",
      "..#######..#######..",
      "....................",
      "....................",
      "..#######..#######..",
      "..#######..#######..",
      "..#######..#######..",
      "....................",
      "....................",
    ];
    for (let y = 0; y < rows.length; y += 1) {
      for (let x = 0; x < rows[y].length; x += 1) {
        expect(terrainFor({ x, y }, "crossroads-seven"))
          .toBe(rows[y][x] === "." ? "road" : "impassable");
      }
    }
  });

  it("uses the second lane to pass a stationary friendly unit", () => {
    const state = createInitialState(42, "crossroads-seven");
    for (const unit of state.units) if (!["p1", "p2"].includes(unit.id)) unit.troops = 0;
    const blocker = state.units.find((unit) => unit.id === "p1")!;
    const moving = state.units.find((unit) => unit.id === "p2")!;
    Object.assign(blocker, { x: 4, y: 10, order: { id: "hold", kind: "wait", target: { x: 4, y: 10 }, issuedAt: 0 } });
    Object.assign(moving, { x: 3, y: 10, order: { id: "move", kind: "move", target: { x: 5, y: 10 }, issuedAt: 0 } });
    const result = advance(state, 15);
    expect(result.units.find((unit) => unit.id === "p2")).toMatchObject({ x: 5, y: 10 });
    expect(result.replay.frames.some((frame) =>
      frame.units.find((unit) => unit.id === "p2")?.y === 11,
    )).toBe(true);
  });

  it("returns scouting reports to the selected battlefield's base", () => {
    let state = createInitialState(42, "crossroads-seven");
    for (const unit of state.units) if (unit.faction === "enemy" && unit.id !== "e1") unit.troops = 0;
    const enemy = state.units.find((unit) => unit.id === "e1")!;
    Object.assign(enemy, { x: 9, y: 5, order: {
      id: "hold", kind: "wait", target: { x: 9, y: 5 }, issuedAt: 0,
    } });
    state = dispatchScout(state, { x: 9, y: 1 });
    const result = advance(state, 80);
    expect(result.reports.some((report) => report.kind !== "clear" && report.unitId === "e1")).toBe(true);
    expect(result.scouts[0]).toMatchObject({ x: 1, y: 10, completed: true });
  });

  it("does not report routed enemies as active forces", () => {
    let state = createInitialState(42, "crossroads-seven");
    for (const unit of state.units) if (unit.faction === "enemy") unit.troops = 0;
    state = dispatchScout(state, { x: 14, y: 1 });
    const result = advance(state, 60);
    expect(result.reports).toHaveLength(0);
    expect(result.messengers.filter((messenger) => messenger.purpose === "report")).toHaveLength(0);
    expect(result.scouts[0].reportedUnitIds).toHaveLength(0);
  });

  it("does not deliver an order to a unit that has routed", () => {
    const state = issueOrder(createInitialState(42, "crossroads-seven"), "p1", "wait", { x: 5, y: 10 });
    state.units.find((unit) => unit.id === "p1")!.troops = 0;
    const result = advance(state, 12);
    expect(result.units.find((unit) => unit.id === "p1")?.order).toBeNull();
    expect(result.messengers[0].status).toBe("captured");
    expect(getPlayerView(result).events.some((event) => event.text.includes("目的地に到着できませんでした"))).toBe(true);
  });

  it("uses the central crossroads on a clear route between opposite bases", () => {
    const state = createInitialState(42, "crossroads-seven");
    for (const unit of state.units) if (unit.id !== "p1") unit.troops = 0;
    state.units.find((unit) => unit.id === "p1")!.order = {
      id: "advance", kind: "move", target: { ...BATTLES["crossroads-seven"].bases.enemy },
      encounterPolicy: "attack", issuedAt: 0,
    };
    const result = advance(state, 70);
    const path = result.replay.frames.map((frame) => frame.units.find((unit) => unit.id === "p1")!);
    expect(path.some((unit) => unit.x === 9 && unit.y === 5)).toBe(true);
    expect(path.every((unit) => isValidDestination(unit, state.battleId))).toBe(true);
    expect(result.status).toBe("player-won");
  });

  it("advances behind allies when every complete route is temporarily blocked", () => {
    const state = createInitialState(42, "crossroads-seven");
    for (const unit of state.units) if (!["p1", "p2", "p3", "p4", "p5"].includes(unit.id)) unit.troops = 0;
    const leader = state.units.find((unit) => unit.id === "p1")!;
    const follower = state.units.find((unit) => unit.id === "p2")!;
    const blocker = state.units.find((unit) => unit.id === "p3")!;
    const lowerBlocker = state.units.find((unit) => unit.id === "p4")!;
    const outerBlocker = state.units.find((unit) => unit.id === "p5")!;
    Object.assign(leader, { x: 5, y: 10, order: { id: "hold", kind: "wait", target: { x: 5, y: 10 }, issuedAt: 0 } });
    Object.assign(blocker, { x: 1, y: 9, order: { id: "hold", kind: "wait", target: { x: 1, y: 9 }, issuedAt: 0 } });
    Object.assign(lowerBlocker, { x: 5, y: 11, order: { id: "hold", kind: "wait", target: { x: 5, y: 11 }, issuedAt: 0 } });
    Object.assign(outerBlocker, { x: 0, y: 9, order: { id: "hold", kind: "wait", target: { x: 0, y: 9 }, issuedAt: 0 } });
    Object.assign(follower, { x: 3, y: 10, order: { id: "move", kind: "move", target: { x: 9, y: 10 }, issuedAt: 0 } });
    const result = advance(state, 12);
    expect(result.units.find((unit) => unit.id === "p2")).toMatchObject({ x: 4, y: 10 });
    expect(result.replay.frames.every((frame) => {
      const alive = frame.units.filter((unit) => unit.troops > 0);
      return new Set(alive.map((unit) => `${unit.x},${unit.y}`)).size === alive.length;
    })).toBe(true);
  });

  it("routs units whose morale reaches zero, even when both sides have very low morale", () => {
    const state = createInitialState(42, "crossroads-seven");
    for (const unit of state.units) if (!["p1", "e1"].includes(unit.id)) unit.troops = 0;
    const friendly = state.units.find((unit) => unit.id === "p1")!;
    const enemy = state.units.find((unit) => unit.id === "e1")!;
    Object.assign(friendly, { x: 8, y: 5, morale: 1, order: {
      id: "hold", kind: "wait", target: { x: 8, y: 5 }, issuedAt: 0,
    } });
    Object.assign(enemy, { x: 9, y: 5, morale: 1, order: {
      id: "hold", kind: "wait", target: { x: 9, y: 5 }, issuedAt: 0,
    } });
    const result = advance(state, 5);
    expect(result.units.find((unit) => unit.id === "p1")).toMatchObject({ troops: 0, morale: 0, order: null });
    expect(result.units.find((unit) => unit.id === "e1")).toMatchObject({ troops: 0, morale: 0, order: null });
    expect(result.replay.events.filter((event) => event.text.includes("士気を失い、潰走"))).toHaveLength(2);
  });

  it("plays the seven-unit crossroads battle through to a result", () => {
    let state = createInitialState(42, "crossroads-seven");
    for (let index = 1; index <= 7; index += 1) {
      state = issueOrder(state, `p${index}`, "attack", BATTLES["crossroads-seven"].bases.enemy, undefined, "attack");
    }
    const result = advance(state, 750);
    expect(result.status).not.toBe("playing");
    expect(result.replay.frames.some((frame) =>
      frame.units.some((unit) => unit.faction === "player" && unit.x === 9 && unit.y === 5),
    )).toBe(true);
    expect(result.replay.events.some((event) => event.text.includes("交戦"))).toBe(true);
    expect(result.replay.frames.every((frame) =>
      frame.units.every((unit) => unit.troops === 0 || isValidDestination(unit, state.battleId)),
    )).toBe(true);
  });

  it.each(["bridges-five", "crossroads-seven"] as BattleId[])(
    "uses %s bases for victory and replay",
    (battleId) => {
      let state = createInitialState(42, battleId);
      defeatCommander(state, "player");
      const base = BATTLES[battleId].bases.player;
      Object.assign(state.units.find((unit) => unit.id === "e1")!, base);
      state = tick(state);
      expect(state.status).toBe("player-lost");
      expect(getBattleReplay(state)?.frames.at(-1)?.units.find((unit) => unit.id === "e1"))
        .toMatchObject(base);
    },
  );

  it("replays the same seeded simulation identically", () => {
    const initial = createInitialState(42);
    const first = advance(initial, 120);
    const second = advance(initial, 120);
    expect(first).toEqual(second);
  });

  it("reveals actual unit positions and events only after the battle ends", () => {
    let state = advance(createInitialState(42), 21);
    for (const unit of state.units) if (!["p1", "e1"].includes(unit.id)) unit.troops = 0;
    const friendly = state.units.find((unit) => unit.id === "p1")!;
    const enemy = state.units.find((unit) => unit.id === "e1")!;
    Object.assign(friendly, { x: 2, y: 6 });
    Object.assign(enemy, { x: 1, y: 6 });
    expect(getBattleReplay(state)).toBeNull();
    expect(JSON.stringify(getPlayerView(state))).not.toContain("敵軍が");

    state = tick(state);
    expect(state.status).toBe("player-lost");
    const replay = getBattleReplay(state)!;
    expect(replay.frames[0].units.find((unit) => unit.id === "e1")?.x).toBe(16);
    expect(replay.frames.at(-1)?.units.find((unit) => unit.id === "e1")?.x).toBe(1);
    expect(replay.frames.at(-1)?.attacks).toEqual([
      { attackerUnitId: "p1", targetUnitId: "e1" },
      { attackerUnitId: "e1", targetUnitId: "p1" },
    ]);
    expect(replay.outcome).toBe("敵先鋒が自陣を占領しました。");
    expect(replay.events.some((event) => event.text.includes("敵軍が"))).toBe(true);
    expect(replay.events.some((event) => event.text.includes("敵先鋒が自陣を占領"))).toBe(true);
    expect(getPlayerView(state).events.some((event) => event.audience === "internal"))
      .toBe(false);
    replay.frames[0].units[0].x = 99;
    expect(getBattleReplay(state)!.frames[0].units[0].x).not.toBe(99);
  });

  it("does not expose unseen enemy units to the player view", () => {
    const state = createInitialState(7);
    const view = getPlayerView(state);
    expect(view.units.every((unit) => unit.faction === "player")).toBe(true);
    expect(view.knownEnemies).toHaveLength(0);
    expect(view.visibleEnemyOfficers).toEqual([]);
    expect(view.officers.some((officer) => officer.name === "韓烈")).toBe(false);
    expect(JSON.stringify(view)).not.toContain('"e1"');
  });

  it("reveals an enemy officer's name and qualitative tendency only while observed", () => {
    const state = createInitialState(7);
    Object.assign(state.units.find((unit) => unit.id === "e1")!, { x: 5, y: 4 });

    const view = getPlayerView(tick(state));

    expect(view.visibleEnemyOfficers).toEqual([{
      unitId: "e1",
      officerName: "韓烈",
      tendency: "勇猛らしい",
    }]);
    expect(view.officers.some((officer) => officer.name === "韓烈")).toBe(false);
    expect(JSON.stringify(view.visibleEnemyOfficers)).not.toContain("martial");
  });

  it("reveals the enemy commander's tendency only after direct observation", () => {
    const state = createInitialState(7);
    Object.assign(state.units.find((unit) => unit.id === "p1")!, { x: 17, y: 6 });

    const view = getPlayerView(tick(state));

    expect(view.visibleEnemyOfficers.find((officer) => officer.unitId === "e-commander"))
      .toMatchObject({ officerName: "敵将・董厳", tendency: "慎重らしい・忠実らしい" });
  });

  it("does not expose command payloads or undelivered report details", () => {
    let state = createInitialState(1);
    state = dispatchScout(state, { x: 15, y: 4 });
    state.scouts[0].x = 13;
    state.scouts[0].y = 4;
    state = tick(state);
    const view = getPlayerView(state);
    expect(view.messengers.every((messenger) => !("report" in messenger)))
      .toBe(true);
    expect(view.messengers.every((messenger) => !("order" in messenger)))
      .toBe(true);
    expect(view.scouts.every((scout) => !("reportedUnitIds" in scout)))
      .toBe(true);
    expect(
      view.units.every(
        (unit) =>
          !unit.order ||
          (!("target" in unit.order) && !("targetUnitId" in unit.order)),
      ),
    ).toBe(true);
    expect(view.reports).toHaveLength(0);
    expect(JSON.stringify(view)).not.toContain("敵先鋒");
    expect(JSON.stringify(view)).not.toContain("韓烈");
    expect(JSON.stringify(view)).not.toContain('"e1"');
  });

  it("delivers an order only after its messenger reaches the unit", () => {
    const initial = createInitialState(13);
    const ordered = issueOrder(initial, "p2", "move", { x: 5, y: 6 });
    expect(ordered.units.find((unit) => unit.id === "p2")?.order).toBeNull();
    expect(ordered.messengers[0].status).toBe("traveling");

    const afterDelivery = advance(ordered, 4);
    expect(afterDelivery.units.find((unit) => unit.id === "p2")?.order?.kind)
      .toBe("move");
    const afterMovement = advance(afterDelivery, 8);
    expect(afterMovement.units.find((unit) => unit.id === "p2"))
      .toMatchObject({ x: 5, y: 6 });
  });

  it("can lose a messenger without delivering its command", () => {
    const initial = createInitialState(1);
    initial.units.find((unit) => unit.id === "e1")!.x = 2;
    initial.units.find((unit) => unit.id === "e1")!.y = 6;
    initial.units.find((unit) => unit.id === "p2")!.order = {
      id: "previous-order",
      kind: "wait",
      target: { x: 3, y: 6 },
      issuedAt: 0,
    };
    const ordered = issueOrder(initial, "p2", "move", { x: 5, y: 6 });
    const afterInterception = tick(ordered);
    expect(afterInterception.messengers[0].status).toBe("captured");
    expect(afterInterception.units.find((unit) => unit.id === "p2")?.order?.id)
      .toBe("previous-order");
    expect(
      getPlayerView(afterInterception).events.some((event) =>
        event.text.includes("連絡が途絶え"),
      ),
    ).toBe(true);
    expect(getBattleReplay(afterInterception)).toBeNull();
    expect(JSON.stringify(getPlayerView(afterInterception))).not.toContain("捕獲");
    defeatCommander(afterInterception, "player");
    afterInterception.units.find((unit) => unit.id === "e1")!.x = 1;
    const ended = tick(afterInterception);
    expect(getBattleReplay(ended)?.events.some((event) => event.text.includes("捕獲")))
      .toBe(true);
  });

  it("returns scout findings as delayed reports with an estimate range", () => {
    let state = createInitialState(23);
    state = dispatchScout(state, { x: 15, y: 4 });
    const result = advance(state, 180);
    expect(result.reports.length).toBeGreaterThan(0);
    const report = result.reports[0];
    if (report.kind === "clear") throw new Error("Expected an enemy report");
    expect(report.arrivedAt).not.toBeNull();
    expect(report.estimatedRange[0]).toBeLessThanOrEqual(report.estimatedTroops);
    expect(report.estimatedRange[1]).toBeGreaterThanOrEqual(report.estimatedTroops);
    expect(["韓烈", "曹湛", "秦越"]).toContain(report.officerName);
    expect(report.officerTendency).toContain("らしい");
    expect(getPlayerView(result).knownEnemies.length).toBeGreaterThan(0);
    expect(getPlayerView(result).knownEnemies).toContainEqual(
      expect.objectContaining({
        unitId: report.unitId,
        officerName: report.officerName,
        officerTendency: report.officerTendency,
      }),
    );
  });

  it("announces the scout destination without issuing an order to a unit", () => {
    const state = dispatchScout(createInitialState(23), { x: 15, y: 4 });
    expect(state.events.at(-1)?.text).toBe("本陣から斥候を地点 (16, 5) へ派遣しました。");
    expect(state.units.filter((unit) => unit.faction === "player").every((unit) => unit.order === null)).toBe(true);
    expect(state.messengers).toHaveLength(0);
  });

  it("wins when a friendly unit reaches the enemy base", () => {
    const initial = createInitialState(31);
    for (const unit of initial.units) {
      if (unit.faction === "enemy") unit.troops = 0;
    }
    initial.units.find((unit) => unit.id === "p1")!.x = 17;
    initial.units.find((unit) => unit.id === "p1")!.y = 6;

    const ordered = issueOrder(initial, "p1", "move", { x: 18, y: 6 });
    expect(advance(ordered, 50).status).toBe("player-won");
  });

  it("loses when an enemy unit reaches the friendly base", () => {
    const initial = createInitialState(37);
    defeatCommander(initial, "player");
    initial.units.find((unit) => unit.id === "e1")!.x = 1;
    initial.units.find((unit) => unit.id === "e1")!.y = 6;
    expect(tick(initial).status).toBe("player-lost");
  });

  describe("総大将", () => {
    it.each(["river-three", "bridges-five", "crossroads-seven"] as const)("%s で両軍の本陣に100名の総大将を配置する", (battleId) => {
      const state = createInitialState(42, battleId);
      for (const faction of ["player", "enemy"] as const) {
        const commander = state.units.find((unit) => unit.isCommander && unit.faction === faction)!;
        expect(commander).toMatchObject({ ...BATTLES[battleId].bases[faction], troops: 100, maxTroops: 100 });
        expect(state.officers.some((officer) => officer.id === commander.officerId)).toBe(true);
      }
      const view = getPlayerView(state);
      expect(view.commanders).toHaveLength(2);
      expect(view.commanders.find((commander) => commander.faction === "enemy")).toMatchObject({ troops: 100, ...BATTLES[battleId].bases.enemy });
      expect(view.units.some((unit) => unit.id.endsWith("-commander"))).toBe(false);
      expect(view.officers.some((officer) => officer.id.endsWith("-commander"))).toBe(false);
    });

    it("命令の対象にできず、移動もしない", () => {
      const state = createInitialState(42);
      expect(() => issueOrder(state, "p-commander", "move", { x: 5, y: 6 })).toThrow("対象の味方部隊");
      const result = advance(state, 200);
      for (const id of ["p-commander", "e-commander"]) {
        expect(result.units.find((unit) => unit.id === id)).toMatchObject({
          x: BATTLES["river-three"].bases[id === "p-commander" ? "player" : "enemy"].x, order: null,
        });
      }
    });

    it("総大将がいる間は敵部隊が本陣を占領できず、倒すと占領される", () => {
      const state = createInitialState(39);
      for (const unit of state.units) if (unit.faction === "player" && !unit.isCommander) unit.troops = 0;
      state.units.find((unit) => unit.id === "e1")!.x = 2;
      state.units.find((unit) => unit.id === "e1")!.y = 6;
      state.units.find((unit) => unit.id === "e1")!.order = {
        id: "capture", kind: "attack", target: { x: 1, y: 6 }, issuedAt: 0,
      };
      const guarded = advance(state, 5);
      expect(guarded.status).toBe("playing");
      expect(guarded.units.find((unit) => unit.id === "e1")).toMatchObject({ x: 2, y: 6 });
      expect(guarded.units.find((unit) => unit.id === "p-commander")!.troops).toBeLessThan(100);
      expect(getPlayerView(guarded).banners.map((banner) => banner.text)).toContain("総大将、交戦開始！");
      defeatCommander(guarded, "player");
      expect(advance(guarded, 10).status).toBe("player-lost");
    });

    it("敵総大将を倒すと敵本陣を占領して勝利でき、撃破がバナーになる", () => {
      const state = createInitialState(41);
      const p1 = state.units.find((unit) => unit.id === "p1")!;
      p1.x = 17;
      p1.y = 6;
      p1.order = { id: "assault", kind: "attack", target: { x: 18, y: 6 }, issuedAt: 0 };
      for (const unit of state.units) if (unit.faction === "enemy" && !unit.isCommander) unit.troops = 0;
      state.units.find((unit) => unit.id === "e-commander")!.troops = 1;
      const result = advance(state, 60);
      expect(result.status).toBe("player-won");
      const view = getPlayerView(result);
      expect(view.banners.map((banner) => banner.text)).toContain("敵総大将と交戦開始！");
      expect(view.banners.map((banner) => banner.text)).toContain("敵総大将を撃破！");
      expect(view.commanders.some((commander) => commander.faction === "enemy")).toBe(false);
    });

    it("総大将が討ち取られたことをバナーで知らせる", () => {
      const state = createInitialState(42);
      for (const unit of state.units) {
        if (unit.faction === "player" && !unit.isCommander) unit.troops = 0;
        if (unit.faction === "enemy" && unit.id !== "e1") unit.troops = 0;
      }
      const enemy = state.units.find((unit) => unit.id === "e1")!;
      Object.assign(enemy, {
        x: 2,
        y: 6,
        order: { id: "capture", kind: "attack", target: { x: 1, y: 6 }, issuedAt: 0 },
      });
      state.units.find((unit) => unit.id === "p-commander")!.troops = 1;

      const view = getPlayerView(advance(state, 30));
      expect(view.banners.map((banner) => banner.text)).toContain("総大将、討ち取られる！");
    });

    it("斥候は敵総大将を報告対象にしない", () => {
      let state = createInitialState(42);
      for (const unit of state.units) if (unit.faction === "enemy" && !unit.isCommander) unit.troops = 0;
      state = dispatchScout(state, { x: 17, y: 6 });
      const result = advance(state, 120);
      expect(result.reports).toHaveLength(1);
      expect(result.reports[0]).toMatchObject({ kind: "clear" });
    });
  });

  it("does not capture a base occupied by its defender", () => {
    const initial = createInitialState(39);
    initial.units.find((unit) => unit.id === "e1")!.x = 2;
    initial.units.find((unit) => unit.id === "e1")!.y = 6;
    initial.units.find((unit) => unit.id === "p1")!.x = 1;
    initial.units.find((unit) => unit.id === "p1")!.y = 6;
    initial.units.find((unit) => unit.id === "e1")!.order = {
      id: "capture",
      kind: "attack",
      target: { x: 1, y: 6 },
      issuedAt: 0,
    };
    const result = advance(initial, 10);
    expect(result.status).toBe("playing");
    expect(result.units.find((unit) => unit.id === "e1")?.x).toBe(2);
  });

  it("uses officer personality in autonomous decisions only without an order", () => {
    const aggressive = createInitialState(41);
    aggressive.units.find((unit) => unit.id === "p1")!.troops = 100;
    aggressive.units.find((unit) => unit.id === "e1")!.x = 4;
    aggressive.units.find((unit) => unit.id === "e1")!.y = 4;
    const aggressiveOfficer = aggressive.officers.find(
      (officer) => officer.id === "p-officer-1",
    )!;
    aggressiveOfficer.aggression = 90;
    aggressiveOfficer.caution = 20;
    const aggressiveResult = tick(aggressive);
    expect(aggressiveResult.units.find((unit) => unit.id === "p1")?.order?.kind)
      .toBe("attack");
    expect(
      aggressiveResult.units.find((unit) => unit.id === "p1")
        ?.localKnownEnemies.length,
    ).toBeGreaterThan(0);
    expect(
      "localKnownEnemies" in getPlayerView(aggressiveResult).units[0],
    ).toBe(false);

    const cautious = createInitialState(41);
    cautious.units.find((unit) => unit.id === "p1")!.troops = 100;
    cautious.units.find((unit) => unit.id === "e1")!.x = 4;
    cautious.units.find((unit) => unit.id === "e1")!.y = 4;
    const cautiousOfficer = cautious.officers.find(
      (officer) => officer.id === "p-officer-1",
    )!;
    cautiousOfficer.aggression = 10;
    cautiousOfficer.caution = 90;
    cautiousOfficer.independence = 50;
    expect(tick(cautious).units.find((unit) => unit.id === "p1")?.order?.kind)
      .toBe("retreat");

    const commanded = createInitialState(43);
    commanded.units.find((unit) => unit.id === "e1")!.x = 4;
    commanded.units.find((unit) => unit.id === "e1")!.y = 4;
    commanded.units.find((unit) => unit.id === "p1")!.order = {
      id: "active-order",
      kind: "wait",
      target: { x: 3, y: 4 },
      issuedAt: 0,
    };
    expect(tick(commanded).units.find((unit) => unit.id === "p1")?.order?.kind)
      .toBe("wait");
  });

  it("lets both factions see the full two-tile square and shows only a friendly sighting", () => {
    const initial = createInitialState(123);
    for (const unit of initial.units) {
      if (unit.id !== "p1" && unit.id !== "e1") unit.troops = 0;
    }
    const friendly = initial.units.find((unit) => unit.id === "p1")!;
    const enemy = initial.units.find((unit) => unit.id === "e1")!;
    Object.assign(friendly, { x: 4, y: 4 });
    Object.assign(enemy, { x: 6, y: 6 });
    const seen = tick(initial);
    expect(seen.units.find((unit) => unit.id === "p1")?.localKnownEnemies[0]?.unitId).toBe("e1");
    expect(seen.units.find((unit) => unit.id === "e1")?.localKnownEnemies[0]?.unitId).toBe("p1");
    expect(getPlayerView(seen).knownEnemies).toHaveLength(0);
    expect(getPlayerView(seen).visibleEnemies).toEqual([{ unitId: "e1", x: 6, y: 6 }]);
    expect(JSON.stringify(getPlayerView(seen))).not.toContain("敵先鋒");

    enemy.x = 7;
    const unseen = tick(initial);
    expect(unseen.units.find((unit) => unit.id === "p1")?.localKnownEnemies).toHaveLength(0);
    expect(unseen.units.find((unit) => unit.id === "e1")?.localKnownEnemies).toHaveLength(0);
    expect(getPlayerView(unseen).visibleEnemies).toHaveLength(0);
  });

  it("shows attack directions only for currently visible adjacent enemies", () => {
    const state = createInitialState(126);
    for (const unit of state.units) if (!["p1", "e1"].includes(unit.id)) unit.troops = 0;
    const friendly = state.units.find((unit) => unit.id === "p1")!;
    const enemy = state.units.find((unit) => unit.id === "e1")!;
    Object.assign(friendly, { x: 3, y: 4 });
    Object.assign(enemy, { x: 4, y: 4 });
    for (const unit of [friendly, enemy]) {
      unit.order = { id: unit.id, kind: "wait", target: { x: unit.x, y: unit.y }, issuedAt: 0 };
    }

    const engaged = tick(state);
    expect(getPlayerView(engaged).visibleAttacks).toEqual([
      { attackerUnitId: "p1", targetUnitId: "e1" },
      { attackerUnitId: "e1", targetUnitId: "p1" },
    ]);

    enemy.x = 7;
    expect(getPlayerView(tick(state)).visibleAttacks).toEqual([]);
  });

  it("shows a sighting once until the last friendly observer loses sight", () => {
    const state = createInitialState(124);
    for (const unit of state.units) if (!["p1", "p2", "e1"].includes(unit.id)) unit.troops = 0;
    const first = state.units.find((unit) => unit.id === "p1")!;
    const second = state.units.find((unit) => unit.id === "p2")!;
    const enemy = state.units.find((unit) => unit.id === "e1")!;
    Object.assign(first, { x: 3, y: 4 });
    Object.assign(second, { x: 3, y: 5 });
    Object.assign(enemy, { x: 5, y: 4 });
    for (const unit of [first, second, enemy]) {
      unit.order = { id: unit.id, kind: "wait", target: { x: unit.x, y: unit.y }, issuedAt: 0 };
    }
    let result = tick(state);
    expect(getPlayerView(result).visibleEnemies).toEqual([{ unitId: "e1", x: 5, y: 4 }]);
    result.units.find((unit) => unit.id === "e1")!.y = 5;
    result = tick(result);
    expect(getPlayerView(result).visibleEnemies).toEqual([{ unitId: "e1", x: 5, y: 5 }]);
    result.units.find((unit) => unit.id === "p1")!.x = 0;
    result = tick(result);
    expect(getPlayerView(result).visibleEnemies).toHaveLength(1);
    result.units.find((unit) => unit.id === "p2")!.x = 0;
    result = tick(result);
    expect(getPlayerView(result).visibleEnemies).toHaveLength(0);
    expect(getPlayerView(result).knownEnemies).toHaveLength(0);
  });

  it("removes a defeated enemy from current sightings in the combat tick", () => {
    const state = createInitialState(125);
    state.time = 4;
    for (const unit of state.units) if (!["p1", "e1"].includes(unit.id)) unit.troops = 0;
    const friendly = state.units.find((unit) => unit.id === "p1")!;
    const enemy = state.units.find((unit) => unit.id === "e1")!;
    Object.assign(friendly, { x: 3, y: 4 });
    Object.assign(enemy, { x: 4, y: 4, troops: 1 });
    for (const unit of [friendly, enemy]) {
      unit.order = { id: unit.id, kind: "wait", target: { x: unit.x, y: unit.y }, issuedAt: 0 };
    }
    const result = tick(state);
    expect(result.units.find((unit) => unit.id === "e1")?.troops).toBe(0);
    expect(getPlayerView(result).visibleEnemies).toHaveLength(0);
  });

  it("keeps historical scout information separate from current sightings", () => {
    const state = createInitialState(126);
    for (const unit of state.units) if (!["p1", "e1"].includes(unit.id)) unit.troops = 0;
    const friendly = state.units.find((unit) => unit.id === "p1")!;
    const enemy = state.units.find((unit) => unit.id === "e1")!;
    Object.assign(friendly, { x: 3, y: 4 });
    Object.assign(enemy, { x: 5, y: 4 });
    for (const unit of [friendly, enemy]) {
      unit.order = { id: unit.id, kind: "wait", target: { x: unit.x, y: unit.y }, issuedAt: 0 };
    }
    const report = {
      unitId: "e1", name: "敵先鋒", x: 8, y: 4, observedAt: 0,
      estimatedTroops: 500, confidence: 80, estimatedRange: [400, 600] as [number, number],
    };
    state.knownEnemies.player.push(report);
    state.reports.push({ ...report, id: "report", arrivedAt: 0 });

    let result = tick(state);
    expect(getPlayerView(result).visibleEnemies).toEqual([{ unitId: "e1", x: 5, y: 4 }]);
    expect(getPlayerView(result).knownEnemies).toEqual([report]);
    result.units.find((unit) => unit.id === "p1")!.troops = 0;
    result = tick(result);
    expect(getPlayerView(result).visibleEnemies).toHaveLength(0);
    expect(getPlayerView(result).knownEnemies).toEqual([report]);
    expect(getPlayerView(result).reports[0]).toMatchObject({ x: 8 });
  });

  it("blocks occupied tiles, deterministically resolving simultaneous moves", () => {
    const initial = createInitialState(55);
    for (const unit of initial.units) {
      if (unit.id !== "p1" && unit.id !== "p2") unit.troops = 0;
    }
    const first = initial.units.find((unit) => unit.id === "p1")!;
    const second = initial.units.find((unit) => unit.id === "p2")!;
    Object.assign(first, { x: 3, y: 5 });
    Object.assign(second, { x: 5, y: 5 });
    for (const unit of [first, second]) {
      unit.order = { id: unit.id, kind: "move", target: { x: 4, y: 5 }, issuedAt: 0 };
    }
    const result = advance(initial, 10);
    expect(result.units.find((unit) => unit.id === "p1")?.x).toBe(4);
    expect(result.units.find((unit) => unit.id === "p2")?.x).toBe(5);
    expect(result.units.find((unit) => unit.id === "p2")?.order?.kind).toBe("move");
    expect(result.replay.frames.every((frame) => {
      const alive = frame.units.filter((unit) => unit.troops > 0);
      return new Set(alive.map((unit) => `${unit.x},${unit.y}`)).size === alive.length;
    })).toBe(true);
    result.units.find((unit) => unit.id === "p1")!.troops = 0;
    expect(advance(result, 5).units.find((unit) => unit.id === "p2"))
      .toMatchObject({ x: 4, y: 5 });
  });

  it("routes around a friendly unit and ignores defeated units as obstacles", () => {
    const initial = createInitialState(56);
    for (const unit of initial.units) {
      if (unit.id !== "p1" && unit.id !== "p2") unit.troops = 0;
    }
    const moving = initial.units.find((unit) => unit.id === "p1")!;
    const blocker = initial.units.find((unit) => unit.id === "p2")!;
    Object.assign(moving, { x: 3, y: 5 });
    Object.assign(blocker, { x: 4, y: 5 });
    blocker.order = { id: "hold", kind: "wait", target: { x: 4, y: 5 }, issuedAt: 0 };
    moving.order = { id: "move", kind: "move", target: { x: 5, y: 5 }, issuedAt: 0 };
    const result = advance(initial, 25);
    expect(result.units.find((unit) => unit.id === "p1")).toMatchObject({ x: 5, y: 5 });

    const defeated = createInitialState(57);
    for (const unit of defeated.units) if (unit.id !== "p1") unit.troops = 0;
    const unit = defeated.units.find((item) => item.id === "p1")!;
    Object.assign(unit, { x: 3, y: 5 });
    Object.assign(defeated.units.find((item) => item.id === "p2")!, { x: 4, y: 5 });
    unit.order = { id: "move", kind: "move", target: { x: 4, y: 5 }, issuedAt: 0 };
    expect(advance(defeated, 4).units.find((item) => item.id === "p1")).toMatchObject({ x: 4, y: 5 });
  });

  it("stops a moving unit on sight and keeps it stopped when the enemy disappears", () => {
    const initial = createInitialState(58);
    for (const unit of initial.units) if (unit.id !== "p1" && unit.id !== "e1") unit.troops = 0;
    const friendly = initial.units.find((unit) => unit.id === "p1")!;
    const enemy = initial.units.find((unit) => unit.id === "e1")!;
    Object.assign(friendly, { x: 3, y: 4 });
    Object.assign(enemy, { x: 5, y: 4 });
    friendly.order = {
      id: "move", kind: "move", target: { x: 8, y: 4 },
      encounterPolicy: "stop", issuedAt: 0,
    };
    const stopped = tick(initial);
    expect(stopped.units.find((unit) => unit.id === "p1")).toMatchObject({
      x: 3, y: 4, order: { kind: "wait" },
    });
    stopped.units.find((unit) => unit.id === "e1")!.troops = 0;
    expect(advance(stopped, 10).units.find((unit) => unit.id === "p1"))
      .toMatchObject({ x: 3, y: 4, order: { kind: "wait" } });
  });

  it("attacks a spotted enemy, then resumes the original move", () => {
    const initial = createInitialState(59);
    for (const unit of initial.units) if (unit.id !== "p1" && unit.id !== "e1") unit.troops = 0;
    const friendly = initial.units.find((unit) => unit.id === "p1")!;
    const enemy = initial.units.find((unit) => unit.id === "e1")!;
    Object.assign(friendly, { x: 3, y: 4 });
    Object.assign(enemy, { x: 5, y: 4, troops: 1 });
    enemy.order = { id: "hold", kind: "wait", target: { x: 5, y: 4 }, issuedAt: 0 };
    friendly.order = {
      id: "move", kind: "move", target: { x: 8, y: 4 },
      encounterPolicy: "attack", issuedAt: 0,
    };
    const engaged = tick(initial);
    expect(engaged.units.find((unit) => unit.id === "p1")?.engagement?.targetUnitId).toBe("e1");
    expect(getPlayerView(engaged).knownEnemies).toHaveLength(0);
    expect(getPlayerView(engaged).visibleEnemies).toEqual([{ unitId: "e1", x: 5, y: 4 }]);
    const result = advance(engaged, 35);
    expect(result.units.find((unit) => unit.id === "e1")?.troops).toBe(0);
    expect(result.units.find((unit) => unit.id === "p1")).toMatchObject({ x: 8, y: 4 });
  });

  it("transmits the selected encounter policy with the move order", () => {
    const initial = createInitialState(60);
    const ordered = issueOrder(initial, "p2", "move", { x: 5, y: 6 }, undefined, "attack");
    expect(ordered.units.find((unit) => unit.id === "p2")?.order).toBeNull();
    expect(advance(ordered, 4).units.find((unit) => unit.id === "p2")?.order)
      .toMatchObject({ kind: "move", encounterPolicy: "attack" });
  });

  it("transmits encounter policies for stationary orders and stops an attack on sight", () => {
    const initial = createInitialState(60);
    const ordered = issueOrder(initial, "p2", "defend", { x: 3, y: 6 }, undefined, "retreat");
    expect(advance(ordered, 4).units.find((unit) => unit.id === "p2")?.order)
      .toMatchObject({ kind: "defend", encounterPolicy: "retreat" });

    for (const unit of initial.units) if (unit.id !== "p1" && unit.id !== "e1") unit.troops = 0;
    const friendly = initial.units.find((unit) => unit.id === "p1")!;
    const enemy = initial.units.find((unit) => unit.id === "e1")!;
    Object.assign(friendly, { x: 3, y: 4, order: {
      id: "attack", kind: "attack", target: { x: 8, y: 4 }, encounterPolicy: "stop", issuedAt: 0,
    } });
    Object.assign(enemy, { x: 5, y: 4, order: {
      id: "hold", kind: "wait", target: { x: 5, y: 4 }, issuedAt: 0,
    } });
    expect(tick(initial).units.find((unit) => unit.id === "p1"))
      .toMatchObject({ x: 3, y: 4, engagement: null, order: { kind: "wait" } });
  });

  it("redirects to its own base when the retreat policy sees an enemy", () => {
    const initial = createInitialState(62);
    for (const unit of initial.units) if (unit.id !== "p1" && unit.id !== "e1") unit.troops = 0;
    const friendly = initial.units.find((unit) => unit.id === "p1")!;
    const enemy = initial.units.find((unit) => unit.id === "e1")!;
    Object.assign(friendly, { x: 4, y: 4, order: {
      id: "hold", kind: "defend", target: { x: 4, y: 4 }, encounterPolicy: "retreat", issuedAt: 0,
    } });
    Object.assign(enemy, { x: 6, y: 4, order: {
      id: "hold", kind: "wait", target: { x: 6, y: 4 }, issuedAt: 0,
    } });
    const result = advance(initial, 4).units.find((unit) => unit.id === "p1")!;
    expect(result.order).toMatchObject({ kind: "retreat", target: { x: 1, y: 6 } });
    expect(result.x).toBeLessThan(4);
    expect(result.engagement).toBeNull();
  });

  it("returns to the position where a defensive order arrived after attacking", () => {
    const initial = createInitialState(64);
    for (const unit of initial.units) if (unit.id !== "p1" && unit.id !== "e1") unit.troops = 0;
    const friendly = initial.units.find((unit) => unit.id === "p1")!;
    const enemy = initial.units.find((unit) => unit.id === "e1")!;
    Object.assign(friendly, { x: 3, y: 4, order: {
      id: "defend", kind: "defend", target: { x: 3, y: 4 }, encounterPolicy: "attack", issuedAt: 0,
    } });
    Object.assign(enemy, { x: 5, y: 4, troops: 1, order: {
      id: "hold", kind: "wait", target: { x: 5, y: 4 }, issuedAt: 0,
    } });
    const result = advance(initial, 25);
    expect(result.units.find((unit) => unit.id === "e1")?.troops).toBe(0);
    expect(result.units.find((unit) => unit.id === "p1"))
      .toMatchObject({ x: 3, y: 4, order: { kind: "defend" } });
  });

  it("holds the unit's location at delivery rather than its position when ordered", () => {
    const ordered = issueOrder(createInitialState(65), "p2", "defend", { x: 3, y: 6 }, undefined, "attack");
    const unit = ordered.units.find((item) => item.id === "p2")!;
    unit.x = 5;
    const result = advance(ordered, 12).units.find((item) => item.id === "p2")!;
    expect(result).toMatchObject({ x: 5, y: 6, order: { kind: "defend", target: { x: 5, y: 6 } } });
  });

  it("routes toward the enemy base without entering a visible enemy's adjacent tiles", () => {
    const initial = createInitialState(63);
    for (const unit of initial.units) if (unit.id !== "p1" && unit.id !== "e1") unit.troops = 0;
    const friendly = initial.units.find((unit) => unit.id === "p1")!;
    const enemy = initial.units.find((unit) => unit.id === "e1")!;
    Object.assign(friendly, { x: 4, y: 5, order: {
      id: "move", kind: "move", target: { x: 8, y: 5 }, encounterPolicy: "avoid", issuedAt: 0,
    } });
    Object.assign(enemy, { x: 6, y: 5, order: {
      id: "hold", kind: "wait", target: { x: 6, y: 5 }, issuedAt: 0,
    } });
    const result = advance(initial, 20);
    expect(result.units.find((unit) => unit.id === "p1")?.order)
      .toMatchObject({ kind: "move", target: { x: 18, y: 6 }, encounterPolicy: "avoid" });
    expect(result.replay.frames.slice(1).every((frame) => {
      const unit = frame.units.find((item) => item.id === "p1")!;
      return Math.abs(unit.x - 6) + Math.abs(unit.y - 5) > 1;
    })).toBe(true);
    expect(result.units.find((unit) => unit.id === "p1")?.engagement).toBeNull();
  });

  it("does not let an attack order pass a visible opposing unit", () => {
    const state = createInitialState(61);
    for (const unit of state.units) if (unit.id !== "p1" && unit.id !== "e1") unit.troops = 0;
    const friendly = state.units.find((unit) => unit.id === "p1")!;
    const enemy = state.units.find((unit) => unit.id === "e1")!;
    Object.assign(friendly, { x: 3, y: 5 });
    Object.assign(enemy, { x: 6, y: 5 });
    friendly.order = { id: "hold", kind: "wait", target: { x: 3, y: 5 }, issuedAt: 0 };
    enemy.order = { id: "attack", kind: "attack", target: { x: 1, y: 5 }, issuedAt: 0 };
    const result = advance(state, 30);
    expect(result.units.find((unit) => unit.id === "e1")?.x).toBe(4);
    expect(result.units.find((unit) => unit.id === "p1")!.troops).toBeLessThan(500);
    expect(result.replay.frames.every((frame) => {
      const alive = frame.units.filter((unit) => unit.troops > 0);
      return new Set(alive.map((unit) => `${unit.x},${unit.y}`)).size === alive.length;
    })).toBe(true);
  });

  it("reduces outgoing damage for enemies in two, three, or four cardinal directions", () => {
    function attackDamage(directions: number): number {
      const state = createInitialState(999);
      state.time = 4;
      state.units.find((unit) => unit.id === "p2")!.troops = 0;
      state.units.find((unit) => unit.id === "p3")!.troops = 0;
      const friendly = state.units.find((unit) => unit.id === "p1")!;
      Object.assign(friendly, { x: 4, y: 4 });
      friendly.order = { id: "hold", kind: "wait", target: { x: 4, y: 4 }, issuedAt: 0 };
      const enemies = state.units.filter((unit) => unit.faction === "enemy");
      enemies.push({ ...structuredClone(enemies[0]), id: "e4" });
      if (directions === 4) state.units.push(enemies[3]);
      const positions = [{ x: 5, y: 4 }, { x: 4, y: 3 }, { x: 3, y: 4 }, { x: 4, y: 5 }];
      enemies.forEach((unit, index) => {
        Object.assign(unit, positions[index], { troops: index < directions ? 500 : 0 });
        unit.order = { id: "hold", kind: "wait", target: positions[index], issuedAt: 0 };
      });
      const result = tick(state);
      expect(result.units.find((unit) => unit.id === "p1")?.panicDirections).toBe(directions);
      return 500 - result.units.find((unit) => unit.id === "e1")!.troops;
    }
    const normal = attackDamage(1);
    expect(attackDamage(2)).toBe(Math.floor(normal * 0.5));
    expect(attackDamage(3)).toBe(Math.floor(normal * 0.25));
    expect(attackDamage(4)).toBe(Math.max(1, Math.floor(normal * 0.1)));
  });
});

describe("battle banners and combat log", () => {
  function duel(seed: number, enemyTroops = 500) {
    const state = createInitialState(seed);
    for (const unit of state.units) if (unit.id !== "p1" && unit.id !== "e1") unit.troops = 0;
    Object.assign(state.units.find((unit) => unit.id === "p1")!, { x: 5, y: 4 });
    Object.assign(state.units.find((unit) => unit.id === "e1")!, { x: 6, y: 4, troops: enemyTroops });
    return state;
  }

  it("announces combat start once and records its end in the log", () => {
    const fought = advance(duel(7), 5);
    const view = getPlayerView(fought);
    expect(view.banners.filter((banner) => banner.text.includes("交戦開始"))).toHaveLength(1);
    expect(view.events.some((event) => event.text.includes("交戦を開始"))).toBe(true);
    expect(getPlayerView(advance(fought, 4)).banners).toEqual(view.banners);

    const apart = structuredClone(fought);
    apart.units.find((unit) => unit.id === "e1")!.x = 12;
    const ended = getPlayerView(advance(apart, 5));
    expect(ended.events.some((event) => event.text === "先鋒隊の交戦が終了しました。")).toBe(true);
  });

  it("announces a defeated visible enemy but hides defeats the player cannot see", () => {
    const killed = advance(duel(7, 1), 5);
    expect(getPlayerView(killed).banners.map((banner) => banner.text)).toContain("敵先鋒を撃破！");

    const hidden = createInitialState(7);
    for (const unit of hidden.units) if (unit.id !== "e1") unit.troops = 0;
    Object.assign(hidden.units.find((unit) => unit.id === "e1")!, { x: 12, y: 3, troops: 100, morale: 0 });
    const routed = advance(hidden, 5);
    expect(routed.units.find((unit) => unit.id === "e1")!.troops).toBe(0);
    expect(routed.replay.events.some((event) => event.text.includes("潰走"))).toBe(true);
    const result = getPlayerView(routed);
    expect(result.banners).toEqual([]);
    expect(result.events.some((event) => event.text.includes("敵先鋒"))).toBe(false);
  });

  it("tracks combat for units that attack without being targeted", () => {
    const state = createInitialState(7);
    for (const unit of state.units) if (!["p1", "p2", "e1"].includes(unit.id)) unit.troops = 0;
    Object.assign(state.units.find((unit) => unit.id === "p1")!, { x: 5, y: 4 });
    Object.assign(state.units.find((unit) => unit.id === "p2")!, { x: 6, y: 5 });
    Object.assign(state.units.find((unit) => unit.id === "e1")!, { x: 6, y: 4 });
    const started = getPlayerView(advance(state, 5));
    expect(started.banners.filter((banner) => banner.text.includes("交戦開始"))).toHaveLength(2);
    const next = advance(state, 10);
    expect(getPlayerView(next).events.some((event) => event.text.includes("交戦の終了") || event.text.includes("交戦が終了"))).toBe(false);
  });

  it("announces a routed friendly unit and an enemy approaching the base once", () => {
    const state = duel(7);
    state.units.find((unit) => unit.id === "p1")!.troops = 1;
    expect(getPlayerView(advance(state, 5)).banners.map((banner) => banner.text)).toContain("先鋒隊、敗走！");

    const approach = createInitialState(7);
    for (const unit of approach.units) if (unit.id !== "p1" && unit.id !== "e1") unit.troops = 0;
    Object.assign(approach.units.find((unit) => unit.id === "p1")!, { x: 2, y: 6 });
    Object.assign(approach.units.find((unit) => unit.id === "e1")!, { x: 4, y: 6 });
    const texts = getPlayerView(advance(approach, 3)).banners.map((banner) => banner.text);
    expect(texts.filter((text) => text === "敵先鋒、本陣に接近！")).toHaveLength(1);
  });

  it("announces an officer acting on their own judgment", () => {
    const state = createInitialState(7);
    for (const unit of state.units) if (unit.id !== "p1" && unit.id !== "e1") unit.troops = 0;
    Object.assign(state.units.find((unit) => unit.id === "p1")!, { x: 5, y: 4 });
    Object.assign(state.units.find((unit) => unit.id === "e1")!, { x: 7, y: 4 });
    state.officers.find((officer) => officer.id === state.units.find((unit) => unit.id === "p1")!.officerId)!
      .aggression = 100;
    const texts = getPlayerView(advance(state, 2)).banners.map((banner) => banner.text);
    expect(texts.some((text) => text.startsWith("夏侯明、好機と見て独自判断"))).toBe(true);
  });

  it("explains that low morale caused an autonomous retreat in the event and banner", () => {
    const state = createInitialState(8);
    for (const unit of state.units) if (unit.id !== "p1") unit.troops = 0;
    const friendly = state.units.find((unit) => unit.id === "p1")!;
    friendly.morale = 20;

    const view = getPlayerView(tick(state));

    expect(view.events.some((event) => event.text.includes("士気の低下を受けて独自判断で後退"))).toBe(true);
    expect(view.banners.map((banner) => banner.text))
      .toContain("夏侯明、士気の低下を受けて独自判断で後退！");
  });

  it("explains that enemy strength caused an autonomous retreat", () => {
    const state = createInitialState(8);
    for (const unit of state.units) if (!["p2", "e1"].includes(unit.id)) unit.troops = 0;
    const friendly = state.units.find((unit) => unit.id === "p2")!;
    const enemy = state.units.find((unit) => unit.id === "e1")!;
    Object.assign(enemy, { x: 5, y: 6, troops: 1000 });
    state.officers.find((officer) => officer.id === friendly.officerId)!.independence = 50;

    const view = getPlayerView(tick(state));

    expect(view.events.some((event) => event.text.includes("周文（中軍）は敵の優勢を見て独自判断で後退"))).toBe(true);
    expect(view.banners.map((banner) => banner.text))
      .toContain("周文、敵の優勢を見て独自判断で後退！");
    expect(view.units.find((unit) => unit.id === friendly.id)?.order?.kind).toBe("retreat");
  });

  it("does not repeatedly retreat autonomously while already at its own base", () => {
    const state = createInitialState(8);
    for (const unit of state.units) if (unit.id !== "p1" && unit.id !== "e1") unit.troops = 0;
    const friendly = state.units.find((unit) => unit.id === "p1")!;
    const enemy = state.units.find((unit) => unit.id === "e1")!;
    Object.assign(friendly, { ...BATTLES[state.battleId].bases.player, troops: 20, morale: 80 });
    Object.assign(enemy, {
      x: 3,
      y: 6,
      order: { id: "hold", kind: "wait", target: { x: 3, y: 6 }, issuedAt: 0 },
    });
    const officer = state.officers.find((candidate) => candidate.id === friendly.officerId)!;
    officer.caution = 100;
    officer.aggression = 0;

    const result = advance(state, 1);

    expect(result.units.find((unit) => unit.id === "p1")?.order).toBeNull();
    expect(getPlayerView(result).banners.some((banner) => banner.text === "先鋒隊、独自判断で後退！")).toBe(false);
  });

  it("shows an approximate, stable troop estimate only for visible enemies", () => {
    const state = tick(duel(7));
    const view = getPlayerView(state);
    const estimate = view.visibleEnemyEstimates.find((item) => item.unitId === "e1")!.estimatedTroops;
    expect(estimate).toBeGreaterThanOrEqual(420);
    expect(estimate).toBeLessThanOrEqual(580);
    expect(estimate % 10).toBe(0);
    expect(getPlayerView(createInitialState(7)).visibleEnemyEstimates).toEqual([]);
  });
});

describe("hard mode route observations", () => {
  function quietBattle(mode: "easy" | "hard" = "hard"): GameState {
    const state = createInitialState(7, "river-three", mode);
    for (const unit of state.units) if (unit.faction === "enemy" && !unit.isCommander) unit.troops = 0;
    return state;
  }

  function deliver(state: GameState, cells: RouteCellObservation[]): GameState {
    const home = BATTLES[state.battleId].bases.player;
    state.messengers.push({
      id: `test-route-${state.time}`, faction: "player", ...home, destination: home,
      moveProgress: 0, status: "traveling", purpose: "status",
      routeObservations: Object.fromEntries(cells.map((cell) => [`${cell.x},${cell.y}`, cell])),
    });
    return tick(state);
  }

  function cell(x: number, y: number, observedAt: number): RouteCellObservation {
    return { x, y, observedAt, presentUnitIds: [], enemies: [], allies: [], attacks: [] };
  }

  it("同時到着では観測時刻が最も早い経路報告だけを初発見に昇格する", () => {
    const state = quietBattle();
    const home = BATTLES[state.battleId].bases.player;
    const enemy = {
      unitId: "e1", name: "敵先鋒", x: 8, y: 1, estimatedTroops: 500,
      observedAt: 0, confidence: 85, estimatedRange: [425, 575] as [number, number],
    };
    for (const [id, observedAt] of [["later", 4], ["earlier", 2], ["duplicate", 2]] as const) {
      const observed = { ...cell(8, 1, observedAt), enemies: [{ ...enemy, observedAt }] };
      state.messengers.push({
        id, faction: "player", ...home, destination: home, moveProgress: 0,
        status: "traveling", purpose: "status", targetUnitId: "p1",
        routeObservations: { "8,1": observed },
      });
    }
    state.time = 5;
    const view = getPlayerView(tick(state));
    const routes = view.events.filter((event) => event.kind === "route");
    const promoted = routes.filter((event) => event.firstDiscoveries?.includes("敵先鋒"));
    expect(routes).toHaveLength(3);
    expect(promoted).toHaveLength(1);
    expect(promoted[0].text).toContain("夏侯明（先鋒隊）");
    expect(promoted[0].text).toContain("観測 06:00:02〜06:00:06 · 到着 06:00:06");
    expect(view.banners.some((banner) => routes.some((event) => event.id === banner.id))).toBe(false);
  });

  it("同時到着した斥候報告の観測が早い場合は経路報告を昇格しない", () => {
    const state = quietBattle();
    const home = BATTLES[state.battleId].bases.player;
    const enemy = {
      unitId: "e1", name: "敵先鋒", x: 8, y: 1, estimatedTroops: 500,
      observedAt: 1, confidence: 85, estimatedRange: [425, 575] as [number, number],
    };
    const route = { ...cell(8, 1, 2), enemies: [{ ...enemy, observedAt: 2 }] };
    state.messengers.push(
      { id: "route", faction: "player", ...home, destination: home, moveProgress: 0,
        status: "traveling", purpose: "status", targetUnitId: "p1", routeObservations: { "8,1": route } },
      { id: "scout-report", faction: "player", ...home, destination: home, moveProgress: 0,
        status: "traveling", purpose: "report", scoutId: "scout-1", report: enemy },
    );
    state.time = 3;
    const view = getPlayerView(tick(state));
    expect(view.reports.some((report) => "unitId" in report && report.unitId === "e1")).toBe(true);
    expect(view.events.filter((event) => event.firstDiscoveries?.includes("敵先鋒"))).toHaveLength(1);
    expect(view.events.find((event) => event.kind !== "route" && event.firstDiscoveries?.includes("敵先鋒"))?.text)
      .toContain("初発見：敵先鋒");
    const routeEvent = view.events.find((event) => event.kind === "route");
    expect(routeEvent).toBeDefined();
    expect(routeEvent?.firstDiscoveries).toBeUndefined();
  });

  it("イージーでは斥候報告にハード専用の初発見表示を追加しない", () => {
    const state = quietBattle();
    state.mode = "easy";
    const home = BATTLES[state.battleId].bases.player;
    state.messengers.push({
      id: "scout-report", faction: "player", ...home, destination: home, moveProgress: 0,
      status: "traveling", purpose: "report", scoutId: "scout-1",
      report: {
        unitId: "e1", name: "敵先鋒", x: 8, y: 1, estimatedTroops: 500,
        observedAt: 0, confidence: 85, estimatedRange: [425, 575],
      },
    });
    const view = getPlayerView(tick(state));
    expect(view.reports.some((report) => "unitId" in report && report.unitId === "e1")).toBe(true);
    expect(view.events.some((event) => event.text.includes("初発見"))).toBe(false);
  });

  it("現況報告が先に観測した敵は一度だけ初発見を記録し、同着の経路報告を畳む", () => {
    const state = quietBattle();
    const home = BATTLES[state.battleId].bases.player;
    const enemy = {
      unitId: "e1", name: "敵先鋒", x: 8, y: 1, estimatedTroops: 500,
      observedAt: 1, confidence: 85, estimatedRange: [425, 575] as [number, number],
    };
    const route = { ...cell(8, 1, 2), enemies: [{ ...enemy, observedAt: 2 }] };
    state.messengers.push(
      { id: "route", faction: "player", ...home, destination: home, moveProgress: 0,
        status: "traveling", purpose: "status", targetUnitId: "p1", routeObservations: { "8,1": route } },
      { id: "sighting", faction: "player", ...home, destination: home, moveProgress: 0,
        status: "traveling", purpose: "status", targetUnitId: "p1", observations: [enemy, enemy] },
    );
    state.time = 3;
    const view = getPlayerView(tick(state));
    const events = view.events.filter((event) => event.text.includes("初発見：敵先鋒"));
    expect(events).toHaveLength(1);
    expect(events[0].text).toContain("夏侯明（先鋒隊）の伝令");
    expect(events[0].text).toContain("観測 06:00:01 · 到着 06:00:04");
    expect(events[0].banner).toBeUndefined();
    const routeEvent = view.events.find((event) => event.kind === "route");
    expect(routeEvent).toBeDefined();
    expect(routeEvent?.firstDiscoveries).toBeUndefined();
  });

  it("直接視認した敵が視界から消えた後も初発見として再昇格しない", () => {
    let state = quietBattle();
    const home = BATTLES[state.battleId].bases.player;
    const enemyUnit = state.units.find((unit) => unit.id === "e1")!;
    Object.assign(enemyUnit, { x: home.x + 2, y: home.y, troops: 500 });
    state = tick(state);
    expect(state.discoveredEnemyIds).toContain("e1");
    state.units.find((unit) => unit.id === "e1")!.troops = 0;
    const observed = {
      ...cell(8, 1, state.time),
      enemies: [{
        unitId: "e1", name: "敵先鋒", x: 8, y: 1, estimatedTroops: 500,
        observedAt: state.time, confidence: 85, estimatedRange: [425, 575] as [number, number],
      }],
    };
    state = deliver(state, [observed]);
    const route = getPlayerView(state).events.find((event) => event.kind === "route");
    expect(route?.firstDiscoveries).toBeUndefined();
  });

  it("100件を超えても経路報告と重要イベントを失わない", () => {
    const state = quietBattle();
    for (let index = 0; index < 105; index += 1) {
      state.events.push({ id: `existing-${index}`, time: 0, audience: "player", text: `記録 ${index}` });
    }
    const view = getPlayerView(deliver(state, [cell(8, 1, 0)]));
    expect(view.events.some((event) => event.id === "existing-0")).toBe(true);
    expect(view.events.some((event) => event.kind === "route")).toBe(true);
  });

  it("非公開イベントの採番に左右されず斥候の発信元を表示する", () => {
    const labels = [0, 100].map((offset) => {
      let state = quietBattle();
      state.nextId += offset;
      state = dispatchScout(state, { x: 3, y: 6 });
      state = advance(state, 9);
      return getPlayerView(state).events.map((event) => event.text)
        .filter((text) => text.includes("斥候第1隊"));
    });
    expect(labels[0]).toEqual(labels[1]);
    expect(labels[0].some((text) => text.includes("経路報告"))).toBe(true);
  });

  it("帰還した斥候の経路と斜め隣を到着時に反映し、古い敵影を消す", () => {
    let state = quietBattle();
    Object.assign(state.units.find((unit) => unit.id === "p1")!, { x: 4, y: 7 });
    state.knownEnemies.player = [{
      unitId: "e1", name: "敵先鋒", x: 4, y: 7, estimatedTroops: 500,
      observedAt: 0, confidence: 85, estimatedRange: [425, 575],
    }];
    state = dispatchScout(state, { x: 3, y: 6 });
    state = advance(state, 4);
    expect(getPlayerView(state).knownEnemies).toHaveLength(1);
    expect(getPlayerView(state).units.find((unit) => unit.id === "p1")).toMatchObject({ x: 3, y: 4, reportedAt: 0 });
    state = advance(state, 5);
    const view = getPlayerView(state);
    expect(view.knownEnemies).toHaveLength(0);
    expect(view.units.find((unit) => unit.id === "p1")).toMatchObject({ x: 4, y: 7 });
    expect(view.units.find((unit) => unit.id === "p1")!.reportedAt).toBeGreaterThan(0);
    expect(view.events.some((event) => event.text.includes("経路報告") && event.text.includes("敵影なし"))).toBe(true);
    expect(view.events.some((event) =>
      event.kind === "route" && event.text.includes("斥候第1隊") && event.text.includes(" · 到着 "))).toBe(true);
  });

  it("現況伝令が見た敵と戦闘を本陣到着まで隠し、観測位置と時刻で表示する", () => {
    let state = quietBattle();
    Object.assign(state.units.find((unit) => unit.id === "p1")!, { x: 6, y: 4 });
    Object.assign(state.units.find((unit) => unit.id === "e1")!, { x: 6, y: 5, troops: 500 });
    const home = BATTLES[state.battleId].bases.player;
    state.messengers.push({
      id: "route-courier", faction: "player", x: 5, y: 5, destination: home,
      moveProgress: 0, status: "traveling", purpose: "status",
    });
    state = tick(state);
    expect(getPlayerView(state).knownEnemies).toHaveLength(0);
    expect(getPlayerView(state).reportedAttacks).toHaveLength(0);
    for (let i = 0; i < 30 && state.messengers.find((item) => item.id === "route-courier")!.status === "traveling"; i += 1) {
      state = tick(state);
    }
    expect(state.messengers.find((item) => item.id === "route-courier")!.status).toBe("arrived");
    const view = getPlayerView(state);
    expect(view.knownEnemies.find((enemy) => enemy.unitId === "e1")).toMatchObject({ x: 6, y: 5 });
    expect(view.reportedAttacks).toContainEqual(expect.objectContaining({
      attackerUnitId: "p1", targetUnitId: "e1",
      attackerPosition: { x: 6, y: 4 }, targetPosition: { x: 6, y: 5 },
      attackerName: "先鋒隊", targetName: "敵先鋒",
    }));
    expect(view.reportedAttacks[0].observedAt).toBeLessThan(view.time);
    state.time += 60;
    expect(getPlayerView(state).reportedAttacks).toHaveLength(0);
  });

  it("命令伝令の往路の観測は、帰還報告が本陣へ届くまで共有しない", () => {
    let state = quietBattle();
    Object.assign(state.units.find((unit) => unit.id === "p1")!, { x: 7, y: 6 });
    state = issueOrder(state, "p1", "wait", { x: 7, y: 6 });
    for (let i = 0; i < 50 && !state.messengers.some((messenger) =>
      messenger.purpose === "command" && messenger.status === "arrived"); i += 1) {
      state = tick(state);
    }
    const command = state.messengers.find((messenger) => messenger.purpose === "command")!;
    const returning = state.messengers.find((messenger) =>
      messenger.purpose === "status" && messenger.unitReport?.ackedOrderId === command.order?.id)!;
    expect(returning.routeObservations?.["7,6"]?.allies.some((ally) => ally.unitId === "p1")).toBe(true);
    expect(getPlayerView(state).units.find((unit) => unit.id === "p1")!.x).toBe(3);
    for (let i = 0; i < 50 && state.messengers.find((messenger) => messenger.id === returning.id)!.status === "traveling"; i += 1) {
      state = tick(state);
    }
    expect(state.messengers.find((messenger) => messenger.id === returning.id)!.status).toBe("arrived");
    expect(getPlayerView(state).units.find((unit) => unit.id === "p1")).toMatchObject({ x: 7, order: { kind: "wait" } });
    expect(getPlayerView(state).pendingOrders).toHaveLength(0);
  });

  it("斥候報告伝令も帰路で見た敵を本陣到着時に報告する", () => {
    let state = quietBattle();
    Object.assign(state.units.find((unit) => unit.id === "e1")!, { x: 6, y: 5, troops: 500 });
    const home = BATTLES[state.battleId].bases.player;
    state.messengers.push({
      id: "scout-courier", faction: "player", x: 5, y: 5, destination: home,
      moveProgress: 0, status: "traveling", purpose: "report",
      report: {
        unitId: "e2", name: "敵中軍", x: 12, y: 2, estimatedTroops: 400,
        observedAt: 0, confidence: 80, estimatedRange: [320, 480],
      },
    });
    state = tick(state);
    expect(getPlayerView(state).knownEnemies).toHaveLength(0);
    for (let i = 0; i < 30 && state.messengers.find((item) => item.id === "scout-courier")!.status === "traveling"; i += 1) {
      state = tick(state);
    }
    expect(state.messengers.find((item) => item.id === "scout-courier")!.status).toBe("arrived");
    const view = getPlayerView(state);
    expect(view.knownEnemies.find((enemy) => enemy.unitId === "e1")).toMatchObject({ x: 6, y: 5 });
    expect(view.knownEnemies.find((enemy) => enemy.unitId === "e2")).toMatchObject({ x: 12, y: 2 });
  });

  it("古い経路・敵発見報告を後から受け取っても新しい消去や味方情報を巻き戻さない", () => {
    let state = quietBattle();
    state.time = 20;
    const enemy = {
      unitId: "e1", name: "敵先鋒", x: 8, y: 4, estimatedTroops: 500,
      observedAt: 9, confidence: 85, estimatedRange: [425, 575] as [number, number],
    };
    state.knownEnemies.player = [enemy];
    const newer = cell(8, 4, 12);
    newer.allies.push({
      unitId: "p1", reportedAt: 12, x: 8, y: 4, troops: 400, morale: 70,
      fatigue: 2, moveProgress: 0, lastCombatAt: 0,
    });
    state = deliver(state, [newer]);
    expect(getPlayerView(state).knownEnemies).toHaveLength(0);
    expect(getPlayerView(state).units.find((unit) => unit.id === "p1")).toMatchObject({ x: 8, troops: 400, reportedAt: 12 });
    const older = cell(8, 4, 9);
    older.enemies.push(enemy);
    older.allies.push({ ...newer.allies[0], reportedAt: 9, x: 7, troops: 500 });
    state = deliver(state, [older]);
    expect(getPlayerView(state).knownEnemies).toHaveLength(0);
    expect(getPlayerView(state).units.find((unit) => unit.id === "p1")).toMatchObject({ x: 8, troops: 400, reportedAt: 12 });
    const home = BATTLES[state.battleId].bases.player;
    state.messengers.push({
      id: "older-unit-status", faction: "player", ...home, destination: home,
      moveProgress: 0, status: "traveling", purpose: "status", targetUnitId: "p1",
      unitReport: { ...state.allyReports.p1, reportedAt: 10, x: 7, troops: 500, activity: "moving", ackedOrderId: "order-1" },
    });
    state = tick(state);
    expect(getPlayerView(state).units.find((unit) => unit.id === "p1")).toMatchObject({
      x: 8, troops: 400, reportedAt: 12, activity: "moving", activityReportedAt: 10,
      latestArrivedPlayerOrderId: "order-1",
    });
    state.messengers.push({
      id: "late-scout-report", faction: "player", ...home, destination: home,
      moveProgress: 0, status: "traveling", purpose: "report", report: enemy,
    });
    state = tick(state);
    expect(getPlayerView(state).knownEnemies).toHaveLength(0);
  });

  it("新しい異常なし観測が戦闘を消し、古い観測では再表示しない", () => {
    let state = quietBattle();
    state.time = 20;
    const attack: ObservedAttack = {
      attackerUnitId: "p1", targetUnitId: "e1",
      attackerPosition: { x: 8, y: 4 }, targetPosition: { x: 9, y: 4 },
      attackerFaction: "player", attackerName: "先鋒隊", targetName: "敵先鋒", observedAt: 10,
    };
    const first = cell(8, 4, 10);
    const second = cell(9, 4, 10);
    first.attacks.push(attack);
    second.attacks.push(attack);
    state = deliver(state, [first, second]);
    expect(getPlayerView(state).reportedAttacks).toHaveLength(1);
    state = deliver(state, [cell(8, 4, 12), cell(9, 4, 12)]);
    expect(getPlayerView(state).reportedAttacks).toHaveLength(0);
    state = deliver(state, [first, second]);
    expect(getPlayerView(state).reportedAttacks).toHaveLength(0);
  });

  it("片端の部隊が不在なら戦闘を消し、別地点の古い戦闘報告も復活させない", () => {
    let state = quietBattle();
    state.time = 30;
    const attack: ObservedAttack = {
      attackerUnitId: "p1", targetUnitId: "e1",
      attackerPosition: { x: 8, y: 4 }, targetPosition: { x: 9, y: 4 },
      attackerFaction: "player", attackerName: "先鋒隊", targetName: "敵先鋒", observedAt: 20,
    };
    const seen = cell(8, 4, 20);
    seen.presentUnitIds.push("p1");
    seen.attacks.push(attack);
    state = deliver(state, [seen]);
    expect(getPlayerView(state).reportedAttacks).toHaveLength(1);

    const partial = cell(8, 4, 21);
    partial.presentUnitIds.push("p1");
    const otherLater = cell(9, 4, 22);
    otherLater.presentUnitIds.push("e1");
    state = deliver(state, [partial, otherLater]);
    expect(getPlayerView(state).reportedAttacks).toHaveLength(1);

    state = deliver(state, [cell(8, 4, 23)]);
    expect(getPlayerView(state).reportedAttacks).toHaveLength(0);
    const older = cell(3, 3, 10);
    older.attacks.push({ ...attack, attackerPosition: { x: 3, y: 3 }, targetPosition: { x: 4, y: 3 }, observedAt: 10 });
    state = deliver(state, [older]);
    expect(getPlayerView(state).reportedAttacks).toHaveLength(0);
    const newer = cell(3, 3, 24);
    newer.attacks.push({ ...older.attacks[0], observedAt: 24 });
    state = deliver(state, [newer]);
    expect(getPlayerView(state).reportedAttacks).toHaveLength(1);
  });

  it("古い異常なし報告は新しく確認した敵を消さない", () => {
    let state = quietBattle();
    state.time = 20;
    const seen = cell(8, 4, 15);
    seen.enemies.push({
      unitId: "e1", name: "敵先鋒", x: 8, y: 4, estimatedTroops: 400,
      observedAt: 15, confidence: 85, estimatedRange: [340, 460],
    });
    state = deliver(state, [seen]);
    state = deliver(state, [cell(8, 4, 12)]);
    expect(getPlayerView(state).knownEnemies).toMatchObject([{ unitId: "e1", observedAt: 15, x: 8, y: 4 }]);
  });

  it("イージーでは経路観測を追加せず従来の表示を維持する", () => {
    let state = quietBattle("easy");
    state = dispatchScout(state, { x: 3, y: 6 });
    state = advance(state, 9);
    expect(state.observedCells).toEqual({});
    expect(getPlayerView(state).reportedAttacks).toEqual([]);
    expect(getPlayerView(state).events.some((event) => event.text.includes("経路報告"))).toBe(false);
  });
});

describe("hard mode messenger reports", () => {
  function hardDuel(mode: "easy" | "hard", seed = 7) {
    const state = startBattle(createInitialState(seed, "river-three", mode, "preparation"));
    for (const unit of state.units) if (unit.id !== "p1" && unit.id !== "e1" && !unit.isCommander) unit.troops = 0;
    Object.assign(state.units.find((unit) => unit.id === "p1")!, { x: 5, y: 4 });
    Object.assign(state.units.find((unit) => unit.id === "e1")!, {
      x: 6, y: 4, troops: 500, order: { id: "hold", kind: "wait", target: { x: 6, y: 4 }, issuedAt: 0 },
    });
    return state;
  }

  it("delivers a quiet periodic snapshot only after the courier returns", () => {
    let state = hardDuel("hard");
    const unit = state.units.find((candidate) => candidate.id === "p1")!;
    const enemy = state.units.find((candidate) => candidate.id === "e1")!;
    Object.assign(enemy, { x: 16, y: 4, order: { id: "hold", kind: "wait", target: { x: 16, y: 4 }, issuedAt: 0 } });
    Object.assign(unit, {
      x: 6, y: 4, troops: 640, morale: 71, fatigue: 18,
      order: { id: "move", kind: "move", target: { x: 12, y: 4 }, issuedAt: 0 },
    });
    state.time = 59;
    state = tick(state);
    const courier = state.messengers.find((messenger) => messenger.periodic && messenger.targetUnitId === "p1")!;
    expect(courier).toMatchObject({
      status: "traveling", observations: [], events: [],
      unitReport: { reportedAt: 60, troops: 640, activity: "moving" },
    });
    expect(getPlayerView(state).units[0]).toMatchObject({ reportedAt: 0, activity: "waiting" });
    const snapshot = courier.unitReport!;
    Object.assign(state.units.find((candidate) => candidate.id === "p1")!, {
      troops: 300, morale: 40, fatigue: 35, order: null,
    });
    const eventsBefore = structuredClone(getPlayerView(state).events);
    for (let i = 0; i < 40 && courier.status === "traveling"; i += 1) {
      state = tick(state);
      if (state.messengers.find((messenger) => messenger.id === courier.id)?.status === "arrived") break;
    }
    const arrived = state.messengers.find((messenger) => messenger.id === courier.id)!;
    expect(arrived.status).toBe("arrived");
    expect(arrived.routeObservations).toBeUndefined();
    expect(getPlayerView(state).units[0]).toMatchObject({
      x: snapshot.x, y: snapshot.y, troops: snapshot.troops, morale: snapshot.morale,
      fatigue: snapshot.fatigue, activity: "moving", activityReportedAt: 60,
    });
    expect(getPlayerView(state).events).toEqual(eventsBefore);
    expect(getPlayerView(state).banners).toEqual([]);
    expect(getPlayerView(state).knownEnemies).toEqual([]);
  });

  it("staggers the first reports and skips destroyed units and the commander", () => {
    let state = startBattle(createInitialState(7, "river-three", "hard", "preparation"));
    for (const unit of state.units) {
      if (unit.faction === "enemy" && !unit.isCommander) {
        Object.assign(unit, { order: { id: `hold-${unit.id}`, kind: "wait", target: { x: unit.x, y: unit.y }, issuedAt: 0 } });
      }
    }
    state.units.find((unit) => unit.id === "p3")!.troops = 0;
    state.time = 59;
    state = tick(state);
    expect(state.messengers.filter((messenger) => messenger.periodic).map((messenger) => messenger.targetUnitId)).toEqual(["p1"]);
    state.time = 79;
    state = tick(state);
    expect(state.messengers.filter((messenger) => messenger.periodic).map((messenger) => messenger.targetUnitId)).toEqual(["p1", "p2"]);
    state.time = 99;
    state = tick(state);
    expect(state.messengers.filter((messenger) => messenger.periodic).map((messenger) => messenger.targetUnitId)).toEqual(["p1", "p2"]);
  });

  it("resets the periodic interval when an event report is sent", () => {
    let state = hardDuel("hard");
    const unit = state.units.find((candidate) => candidate.id === "p1")!;
    Object.assign(state.units.find((candidate) => candidate.id === "e1")!, {
      x: 16, y: 4, order: { id: "hold", kind: "wait", target: { x: 16, y: 4 }, issuedAt: 0 },
    });
    state.time = 58;
    state.messengers.push({
      id: "command", faction: "player", x: unit.x, y: unit.y, destination: { x: unit.x, y: unit.y },
      moveProgress: 0, status: "traveling", purpose: "command", targetUnitId: unit.id,
      order: { id: "wait", kind: "wait", target: { x: unit.x, y: unit.y }, issuedAt: 58 },
    });
    state = tick(state);
    expect(state.messengers.some((messenger) => messenger.purpose === "status" && !messenger.periodic)).toBe(true);
    state = tick(state);
    expect(state.messengers.some((messenger) => messenger.periodic && messenger.targetUnitId === "p1")).toBe(false);
    state.time = 118;
    state = tick(state);
    expect(state.messengers.find((messenger) => messenger.periodic && messenger.targetUnitId === "p1")?.unitReport?.reportedAt).toBe(119);
    state.time = 178;
    state = tick(state);
    expect(state.messengers.filter((messenger) => messenger.periodic && messenger.targetUnitId === "p1")
      .map((messenger) => messenger.unitReport?.reportedAt)).toEqual([119, 179]);
  });

  it("does not send periodic reports in easy mode", () => {
    let state = hardDuel("easy");
    state.time = 59;
    state = tick(state);
    expect(state.messengers.some((messenger) => messenger.periodic)).toBe(false);
    expect(getPlayerView(state).units[0].activity).toBeNull();
  });

  it("reports waiting at an empty attack target and moving back to a defended position", () => {
    for (const [kind, target, activity] of [
      ["attack", { x: 5, y: 4 }, "waiting"],
      ["defend", { x: 8, y: 4 }, "moving"],
    ] as const) {
      let state = hardDuel("hard");
      Object.assign(state.units.find((unit) => unit.id === "e1")!, {
        x: 16, y: 4, order: { id: "hold", kind: "wait", target: { x: 16, y: 4 }, issuedAt: 0 },
      });
      state.units.find((unit) => unit.id === "p1")!.order = {
        id: "order", kind, target, issuedAt: 0,
      };
      state.time = 59;
      state = tick(state);
      expect(state.messengers.find((messenger) =>
        messenger.purpose === "status" && messenger.targetUnitId === "p1",
      )?.unitReport?.activity).toBe(activity);
    }
  });

  it("reports an empty attack destination immediately in hard mode", () => {
    let state = hardDuel("hard");
    Object.assign(state.units.find((unit) => unit.id === "e1")!, {
      x: 16, y: 4, order: { id: "hold", kind: "wait", target: { x: 16, y: 4 }, issuedAt: 0 },
    });
    Object.assign(state.units.find((unit) => unit.id === "p1")!, {
      order: { id: "attack", kind: "attack", target: { x: 5, y: 4 }, issuer: "player", issuedAt: 0 },
    });

    state = tick(state);

    expect(state.units.find((unit) => unit.id === "p1")?.order)
      .toMatchObject({ kind: "wait", completed: true });
    expect(state.messengers.find((messenger) =>
      messenger.purpose === "status" && messenger.targetUnitId === "p1",
    )?.events).toContainEqual(expect.objectContaining({
      text: "先鋒隊が指定地点に到着し、待機します。",
    }));
  });

  it("shows ally units as of their last report in hard mode but live in easy mode", () => {
    const moved = (mode: "easy" | "hard") => {
      const state = hardDuel(mode);
      state.units.find((unit) => unit.id === "p1")!.x = 9;
      return getPlayerView(advance(state, 2)).units.find((unit) => unit.id === "p1")!;
    };
    expect(moved("hard")).toMatchObject({ x: 3, reportedAt: 0 });
    expect(moved("easy")).toMatchObject({ x: 9, reportedAt: null });
  });

  it("hides scout positions and report couriers in hard while keeping the dispatch fact, and shows them in easy", () => {
    const hard = advance(dispatchScout(hardDuel("hard"), { x: 8, y: 4 }), 5);
    const hardView = getPlayerView(hard);
    expect(hardView.scouts).toEqual([]);
    expect(hardView.messengers).toEqual([]);
    expect(hardView.scoutDispatch).toMatchObject({ active: 1, occupiedTargets: [{ x: 8, y: 4 }] });

    const easyView = getPlayerView(advance(dispatchScout(hardDuel("easy"), { x: 8, y: 4 }), 5));
    expect(easyView.scouts).toHaveLength(1);
  });

  it("hides hard-mode command couriers without exposing their coordinates while retaining the arrival estimate", () => {
    const hard = issueOrder(hardDuel("hard"), "p1", "move", { x: 7, y: 4 });
    const easy = issueOrder(hardDuel("easy"), "p1", "move", { x: 7, y: 4 });
    const command = hard.messengers.find((messenger) => messenger.purpose === "command")!;
    hard.messengers.push({
      id: "scout-report", faction: "player", x: 7, y: 4,
      destination: BATTLES[hard.battleId].bases.player, moveProgress: 0,
      status: "traveling", purpose: "report",
      report: {
        unitId: "e1", name: "敵先鋒", x: 8, y: 4, estimatedTroops: 500,
        observedAt: 0, confidence: 85, estimatedRange: [425, 575],
      },
    });
    const view = getPlayerView(hard);

    expect(view.units.find((unit) => unit.id === "p1")?.x).toBe(3);
    expect(command.destination.x).toBe(5);
    expect(view.messengers.some((messenger) => messenger.id === command.id)).toBe(false);
    expect(view.messengers).toEqual([]);
    expect(getPlayerView(easy).messengers.some((messenger) => messenger.id === "scout-report")).toBe(false);
    expect(view.pendingOrders[0]).toMatchObject({
      unitId: "p1", order: { kind: "move", target: { x: 7, y: 4 } },
      arrivalEstimateSeconds: command.displayLegTiles! * 4,
    });
    expect(view.pendingOrders[0]).not.toHaveProperty("courier");
    expect(getPlayerView(easy).messengers.some((messenger) => messenger.purpose === "command")).toBe(true);
    expect(getPlayerView(easy).pendingOrders[0].arrivalEstimateSeconds).toBe(12);
  });

  it("hides sighted enemies and combat banners until a report messenger reaches the base", () => {
    const hard = advance(hardDuel("hard"), 5);
    const early = getPlayerView(hard);
    expect(early.visibleEnemies).toEqual([]);
    expect(early.knownEnemies).toEqual([]);
    expect(early.banners).toEqual([]);
    expect(hard.messengers.some((messenger) => messenger.purpose === "status" && messenger.status === "traveling")).toBe(true);
    expect(early.messengers.some((messenger) => messenger.purpose === "status")).toBe(false);
    expect(getPlayerView(advance(hardDuel("easy"), 5)).banners.some((banner) => banner.text.includes("交戦開始"))).toBe(true);

    const later = getPlayerView(advance(hard, 30));
    expect(later.banners.some((banner) => banner.text === "先鋒隊、交戦開始！")).toBe(true);
    expect(later.knownEnemies.find((enemy) => enemy.unitId === "e1")!.observedAt).toBeGreaterThan(1);
    expect(later.units.find((unit) => unit.id === "p1")!.reportedAt).toBeGreaterThan(0);
  });

  it("returns the command messenger with the unit status after delivering an order", () => {
    let state = hardDuel("hard");
    state.units.find((unit) => unit.id === "e1")!.troops = 0;
    state = issueOrder(state, "p1", "wait", { x: 5, y: 4 });
    let delivered = false;
    for (let i = 0; i < 60 && !delivered; i += 1) {
      state = tick(state);
      delivered = state.units.find((unit) => unit.id === "p1")!.order !== null;
    }
    expect(delivered).toBe(true);
    let view = getPlayerView(state);
    expect(view.events.some((event) => event.text.includes("命令が到着"))).toBe(false);
    expect(view.pendingOrders[0]).toMatchObject({ unitId: "p1" });
    expect(view.pendingOrders[0]).not.toHaveProperty("awaitingReport");
    expect(view.units[0].latestArrivedPlayerOrderId).toBeNull();

    state = advance(state, 30);
    view = getPlayerView(state);
    expect(view.events.some((event) => event.text.includes("命令が到着"))).toBe(true);
    expect(view.pendingOrders).toEqual([]);
    expect(view.units[0]).toMatchObject({ order: { kind: "wait" } });
    expect(view.units[0].latestArrivedPlayerOrderId).toBe(view.units[0].order?.id);
  });

  it("does not let the hard report estimate depend on the unreported actual position of the unit", () => {
    const a = hardDuel("hard");
    const b = hardDuel("hard");
    Object.assign(b.units.find((unit) => unit.id === "p1")!, { x: 12, y: 8 });
    const estimate = (state: typeof a) =>
      getPlayerView(issueOrder(state, "p1", "move", { x: 7, y: 4 })).pendingOrders[0].arrivalEstimateSeconds;
    expect(estimate(b)).toBe(estimate(a));
  });

  it("keeps the hard report estimate non-increasing when re-ordering a moving unit until the report arrives", () => {
    let state = hardDuel("hard");
    state.units.find((unit) => unit.id === "e1")!.troops = 0;
    state = issueOrder(state, "p1", "move", { x: 9, y: 4 });
    state = advance(state, 3);
    state = issueOrder(state, "p1", "move", { x: 5, y: 8 });
    let previous = Infinity;
    for (let i = 0; i < 80; i += 1) {
      state = tick(state);
      const pending = getPlayerView(state).pendingOrders[0];
      if (!pending) break;
      expect(pending.arrivalEstimateSeconds!).toBeLessThanOrEqual(previous);
      previous = pending.arrivalEstimateSeconds!;
    }
    expect(getPlayerView(state).pendingOrders).toEqual([]);
  });

  it("derives the hard report estimate from the issued order alone, ignoring return couriers", () => {
    let state = issueOrder(hardDuel("hard"), "p1", "wait", { x: 5, y: 4 });
    for (let i = 0; i < 60 && !state.messengers.some((messenger) =>
      messenger.purpose === "command" && messenger.status === "arrived"); i += 1) {
      state = tick(state);
    }
    const command = state.messengers.find((messenger) => messenger.purpose === "command" && messenger.status === "arrived")!;
    const matching = state.messengers.find((messenger) =>
      messenger.purpose === "status" && messenger.unitReport?.ackedOrderId === command.order?.id)!;
    expect(matching).toBeDefined();
    const earlier = {
      ...structuredClone(matching),
      id: "earlier-sighting",
      x: 2,
      y: 6,
      unitReport: { ...matching.unitReport!, ackedOrderId: null },
    };
    state.messengers.splice(state.messengers.indexOf(matching), 0, earlier);

    expect(getPlayerView(state).pendingOrders[0].arrivalEstimateSeconds).toBe(
      Math.max(1, command.displayLegTiles! * 4 - (state.time - command.order!.issuedAt)),
    );
    expect(getPlayerView(state).messengers.map((messenger) => messenger.id)).not.toContain(earlier.id);
  });

  it("keeps the newest enemy observation on the map when an older scout report arrives", () => {
    let state = hardDuel("hard");
    const newer = {
      unitId: "e1", name: "敵先鋒", x: 8, y: 4, estimatedTroops: 300,
      observedAt: 10, confidence: 85, estimatedRange: [250, 350] as [number, number],
    };
    const older = { ...newer, x: 6, estimatedTroops: 500, observedAt: 2 };
    state.time = 10;
    state.knownEnemies.player = [newer];
    state.messengers.push({
      id: "old-scout-report", faction: "player", ...BATTLES[state.battleId].bases.player,
      destination: BATTLES[state.battleId].bases.player, moveProgress: 0,
      status: "traveling", purpose: "report", report: older,
    });

    state = tick(state);
    expect(getPlayerView(state).knownEnemies.find((enemy) => enemy.unitId === "e1")).toEqual(newer);
    expect(getPlayerView(state).reports).toMatchObject([{ ...older, arrivedAt: 11 }]);
  });

  it("returns a failed command report after its target has routed", () => {
    let state = hardDuel("hard");
    Object.assign(state.units.find((unit) => unit.id === "e1")!, {
      x: 16, y: 4, order: { id: "hold", kind: "wait", target: { x: 16, y: 4 }, issuedAt: 0 },
    });
    state = issueOrder(state, "p1", "wait", { x: 5, y: 4 });
    state.units.find((unit) => unit.id === "p1")!.troops = 0;
    for (let i = 0; i < 60 && !state.messengers.some((messenger) =>
      messenger.purpose === "command" && messenger.deliveryFailed); i += 1) {
      state = tick(state);
    }

    const command = state.messengers.find((messenger) => messenger.deliveryFailed)!;
    expect(command.status).toBe("arrived");
    const before = getPlayerView(state);
    expect(before.units[0].troops).toBeGreaterThan(0);
    expect(before.units[0].latestArrivedPlayerOrderId).toBeNull();
    expect(before.events.some((event) => event.text.includes("命令を届けられません"))).toBe(false);
    expect(before.pendingOrders[0]).toMatchObject({ unitId: "p1" });

    state = advance(state, 30);
    const after = getPlayerView(state);
    expect(after.units[0].troops).toBe(0);
    expect(after.units[0].latestArrivedPlayerOrderId).toBeNull();
    expect(after.events.some((event) => event.text.includes("命令を届けられません"))).toBe(true);
    expect(after.pendingOrders).toEqual([]);
    expect(state.messengers.some((messenger) => messenger.faction === "player" && messenger.status === "captured")).toBe(false);
  });

  it("never captures player messengers in hard mode", () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      let state = hardDuel("hard", seed);
      state = issueOrder(state, "p1", "wait", { x: 5, y: 4 });
      state = advance(state, 40);
      expect(state.messengers.some((messenger) => messenger.faction === "player" && messenger.status === "captured")).toBe(false);
    }
  });

  it("shows enemies near the base and commander combat immediately in hard mode", () => {
    const state = hardDuel("hard");
    Object.assign(state.units.find((unit) => unit.id === "e1")!, { x: 2, y: 6 });
    const view = getPlayerView(advance(state, 1));
    expect(view.visibleEnemies).toMatchObject([{ unitId: "e1" }]);
    expect(view.banners.some((banner) => banner.text === "敵先鋒、本陣に接近！")).toBe(true);

    Object.assign(state.units.find((unit) => unit.id === "e1")!, {
      x: 1, y: 7, order: { id: "hold", kind: "wait", target: { x: 1, y: 7 }, issuedAt: 0 },
    });
    const fight = getPlayerView(advance(state, 5));
    expect(fight.banners.some((banner) => banner.text === "総大将、交戦開始！")).toBe(true);
  });
});

describe("field force exhaustion draw", () => {
  const started = (mode: "easy" | "hard" = "easy") => startBattle(createInitialState(1, "river-three", mode, "preparation"));
  const wipeField = (state: GameState, faction: "player" | "enemy") => {
    for (const unit of state.units) if (unit.faction === faction && !unit.isCommander) unit.troops = 0;
  };

  it("ends in a draw immediately when both field forces are gone, regardless of commander troops", () => {
    const state = started();
    wipeField(state, "player");
    wipeField(state, "enemy");
    state.units.find((unit) => unit.id === "p-commander")!.troops = 100;
    state.units.find((unit) => unit.id === "e-commander")!.troops = 1;
    const result = tick(state);
    expect(result.status).toBe("draw");
    expect(getBattleReplay(result)?.outcome).toContain("野戦部隊が残っていないため");
  });

  it("does not end when only one side has no field units", () => {
    for (const faction of ["player", "enemy"] as const) {
      const state = started();
      wipeField(state, faction);
      expect(advance(state, 5).status).toBe("playing");
    }
  });

  it("lets the remaining side still win by occupying the base", () => {
    const state = started();
    wipeField(state, "enemy");
    defeatCommander(state, "enemy");
    const enemyBase = BATTLES["river-three"].bases.enemy;
    const unit = state.units.find((candidate) => candidate.id === "p1")!;
    unit.x = enemyBase.x;
    unit.y = enemyBase.y;
    expect(tick(state).status).toBe("player-won");
  });

  it("does not reveal individual enemy unit status in the hard mode outcome", () => {
    const state = started("hard");
    wipeField(state, "player");
    wipeField(state, "enemy");
    const result = tick(state);
    const outcome = getBattleReplay(result)!.outcome!;
    expect(outcome).toContain("野戦部隊が残っていないため");
    for (const unit of result.units.filter((candidate) => candidate.faction === "enemy")) {
      expect(outcome).not.toContain(unit.name);
    }
    expect(getPlayerView(result).events.map((event) => event.text).join("\n")).not.toMatch(/先鋒|中軍|後軍/);
  });

  it("matches the invariant for generated field-force combinations", () => {
    let seed = 42;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    const unitsOf = (faction: "player" | "enemy", alive: number, commanderTroops: number) => [
      { faction, troops: commanderTroops, isCommander: true },
      ...Array.from({ length: 3 }, (_, i) => ({ faction, troops: i < alive ? 1 + Math.floor(rnd() * 100) : 0 })),
    ];
    for (let i = 0; i < 500; i += 1) {
      const p = Math.floor(rnd() * 4);
      const e = Math.floor(rnd() * 4);
      const units = [
        ...unitsOf("player", p, Math.floor(rnd() * 101)),
        ...unitsOf("enemy", e, Math.floor(rnd() * 101)),
      ];
      expect(isFieldForceExhausted(units)).toBe(p === 0 && e === 0);
    }
  });
});
