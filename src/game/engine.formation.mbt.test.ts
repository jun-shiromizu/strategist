import { describe, expect, it } from "vitest";
import { traceData } from "../../specs/mbt/traces.generated";
import { BATTLES } from "./battles";
import { createInitialState, dispatchScout, getPlayerView, startBattle, tick } from "./engine";
import { ENEMY_PATTERN_IDS, defaultFormation, enemyFormationFor } from "./formation";
import type { GameState, PlayerView, Position } from "./model";

type Trace = typeof traceData.formationTraces[number];
const SIGHT_RANGE = 2;
const MAX_WAIT_SECONDS = 300;

function enemyCorps(state: GameState) {
  return state.units.filter((unit) => unit.faction === "enemy" && !unit.isCommander);
}

// 総大将の視界内の敵軍団だけは即時に現れてよい（不変条件9の例外）。
function sightIds(state: GameState): Set<string> {
  const commander = state.units.find((unit) => unit.id === "p-commander");
  if (!commander) throw new Error("味方総大将がいません");
  return new Set(
    enemyCorps(state)
      .filter((unit) => Math.abs(unit.x - commander.x) <= SIGHT_RANGE && Math.abs(unit.y - commander.y) <= SIGHT_RANGE)
      .map((unit) => unit.id),
  );
}

// 許可集合は検査対象のPlayerViewではなく、実状態の到着済み報告と総大将の視認履歴から独立して作る。
function allowedEnemyIds(state: GameState, sightHistory: Set<string>): Set<string> {
  const allowed = new Set(sightHistory);
  for (const report of state.reports) {
    if (report.arrivedAt !== null && report.kind !== "clear") allowed.add(report.unitId);
  }
  const attacks = Object.values(state.reportedAttacks).flat();
  for (const attack of attacks) {
    if (attack.attackerUnitId.startsWith("e")) allowed.add(attack.attackerUnitId);
    if (attack.targetUnitId.startsWith("e")) allowed.add(attack.targetUnitId);
  }
  return allowed;
}

function enemyIdsOnSurfaces(view: PlayerView): string[] {
  return [
    ...view.knownEnemies.map((enemy) => enemy.unitId),
    ...view.visibleEnemies.map((enemy) => enemy.unitId),
    ...view.reports.flatMap((report) => (report.kind === "clear" ? [] : [report.unitId])),
    ...view.visibleEnemyOfficers.map((enemy) => enemy.unitId),
    ...view.reportedAttacks.flatMap((attack) => [attack.attackerUnitId, attack.targetUnitId]),
  ].filter((id) => id.startsWith("e"));
}

function contactIds(state: GameState): Set<string> {
  const friends = state.units.filter((unit) => unit.faction === "player" && unit.troops > 0);
  return new Set(
    enemyCorps(state)
      .filter((enemy) => friends.some((friend) => Math.abs(friend.x - enemy.x) <= SIGHT_RANGE && Math.abs(friend.y - enemy.y) <= SIGHT_RANGE))
      .map((enemy) => enemy.id),
  );
}

function checkInvariant9(state: GameState, sightHistory: Set<string>, viewUnderTest: PlayerView = getPlayerView(state)): void {
  const view = viewUnderTest;
  for (const id of sightIds(state)) sightHistory.add(id);
  // 報告が1件でも届いた後は、味方部隊が接敵した敵も報告経由で既知になりうる（接敵した軍団だけ）。
  if (state.reports.some((report) => report.arrivedAt !== null)) {
    for (const id of contactIds(state)) sightHistory.add(id);
  }
  const allowed = allowedEnemyIds(state, sightHistory);
  for (const id of enemyIdsOnSurfaces(view)) expect(allowed.has(id), `未報告・視界外の敵 ${id} が表示された`).toBe(true);
  expect(view.units.filter((unit) => unit.faction === "enemy")).toHaveLength(0);

  const text = JSON.stringify(view);
  for (const unit of enemyCorps(state)) {
    if (allowed.has(unit.id)) continue;
    const officer = state.officers.find((item) => item.id === unit.officerId);
    expect(text, `${unit.id} のID`).not.toContain(`"${unit.id}"`);
    expect(text, `${unit.id} の部隊名`).not.toContain(unit.name);
    if (officer) expect(text, `${unit.id} の武将名`).not.toContain(officer.name);
  }
  expect(text).not.toContain("敵は");
  for (const battle of Object.values(BATTLES)) expect(battle.description).not.toMatch(/敵.*軍団|\d+対\d+/);
}

function replayTrace(trace: Trace): void {
  let state: GameState | null = null;
  let phase = "formation";
  let sightHistory = new Set<string>();
  // モデルの軍団番号 → 実際に斥候を派遣した目的地。制約で省略した派遣は含めない。
  let dispatched = new Map<number, Position>();

  for (const action of trace.actions) {
    switch (action.kind) {
      case "init": {
        const pattern = ENEMY_PATTERN_IDS[action.pattern];
        const battleId = traceData.config.battleId;
        state = createInitialState(traceData.config.initialSeed, battleId, traceData.config.mode, "preparation", {
          player: defaultFormation(battleId),
          enemy: enemyFormationFor(battleId, pattern),
        });
        phase = "formation";
        sightHistory = new Set<string>();
        dispatched = new Map<number, Position>();
        break;
      }
      case "advancePhase": {
        if (!state) throw new Error("初期化前です");
        if (phase === "formation") phase = "orders";
        else {
          phase = "battle";
          state = startBattle(state);
        }
        break;
      }
      case "dispatchReport": {
        if (!state) throw new Error("初期化前です");
        const target = enemyCorps(state)[action.corps];
        if (!target) throw new Error(`軍団${action.corps}が実編成に存在しません`);
        // 実装の斥候上限・目的地重複はモデルにない制約なので、拒否された派遣は行わなかったものとする。
        const { remaining, occupiedTargets } = getPlayerView(state).scoutDispatch;
        if (remaining === 0 || occupiedTargets.some((cell) => cell.x === target.x && cell.y === target.y)) break;
        state = dispatchScout(state, { x: target.x, y: target.y });
        dispatched.set(action.corps, { x: target.x, y: target.y });
        break;
      }
      case "deliverReport": {
        if (!state) throw new Error("初期化前です");
        const destination = dispatched.get(action.corps);
        if (destination === undefined) break;
        // 経路上で別の軍団を先に発見して引き返すこともあるため、その斥候（目的地で対応付け）の報告の到着を待つ。
        const arrived = (current: GameState) =>
          current.reports.some((report) => report.arrivedAt !== null && report.scoutContext?.destination.x === destination.x
            && report.scoutContext.destination.y === destination.y);
        for (let second = 0; second < MAX_WAIT_SECONDS && !arrived(state); second += 1) {
          if (state.status !== "playing") break;
          state = tick(state);
          checkInvariant9(state, sightHistory);
        }
        expect(arrived(state), `軍団${action.corps}への斥候の報告が到着しなかった`).toBe(true);
        break;
      }
    }
    if (state) checkInvariant9(state, sightHistory);
  }
}

describe("#95-9 MBT negative: 検査が誤実装を検出する", () => {
  it("#95-9 一部の報告だけ届いた状態で未報告の軍団が表示面に混入すると失敗する", () => {
    const battleId = traceData.config.battleId;
    let state = createInitialState(traceData.config.initialSeed, battleId, traceData.config.mode, "preparation", {
      player: defaultFormation(battleId),
      enemy: enemyFormationFor(battleId, "even"),
    });
    state = startBattle(state);
    const first = enemyCorps(state)[0];
    state = dispatchScout(state, { x: first.x, y: first.y });
    const history = new Set<string>();
    for (let i = 0; i < MAX_WAIT_SECONDS && !state.reports.some((report) => report.arrivedAt !== null); i += 1) {
      state = tick(state);
    }
    checkInvariant9(state, history);
    const second = enemyCorps(state).find((unit) => !allowedEnemyIds(state, history).has(unit.id));
    if (!second) throw new Error("未報告の敵軍団が残っていません");
    const view = getPlayerView(state);
    const leaked: PlayerView = {
      ...view,
      knownEnemies: [...view.knownEnemies, { ...view.knownEnemies[0], unitId: second.id, name: second.name }],
    };
    expect(() => checkInvariant9(state, history, leaked)).toThrow();
  });
});

describe("#95-9 MBT: 不変条件9（敵編成の情報分離）", () => {
  it("#95-9 Quintトレースを含み、開戦前・報告待ち・報告後の各場面を網羅する", () => {
    const kinds = new Set(traceData.formationTraces.flatMap((trace) => trace.actions.map((action) => action.kind)));
    expect([...kinds].sort()).toEqual(["advancePhase", "deliverReport", "dispatchReport", "init"]);
    expect(traceData.formationTraces.length).toBeGreaterThanOrEqual(8);
  });

  it.each(traceData.formationTraces.map((trace) => [trace.id, trace] as const))(
    "#95-9 %s を実エンジンで再生し、未報告の敵編成が表示に現れない",
    (_id, trace) => replayTrace(trace),
    30_000,
  );
});
