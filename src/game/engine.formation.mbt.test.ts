import { describe, expect, it } from "vitest";
import { traceData } from "../../specs/mbt/traces.generated";
import { BATTLES } from "./battles";
import { createInitialState, dispatchScout, getPlayerView, startBattle, tick } from "./engine";
import { ENEMY_PATTERN_IDS, defaultFormation, enemyFormationFor } from "./formation";
import type { GameState } from "./model";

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

function checkInvariant9(state: GameState, everKnown: Set<string>): void {
  const view = getPlayerView(state);
  const deliveredReports = view.reports.length;
  const sight = sightIds(state);
  const discovered = new Set(view.events.flatMap((event) => event.firstDiscoveries ?? []));
  const known = everKnown;
  for (const unit of enemyCorps(state)) if (discovered.has(unit.name)) known.add(unit.id);
  for (const id of [
    ...view.knownEnemies.map((enemy) => enemy.unitId),
    ...view.visibleEnemies.map((enemy) => enemy.unitId),
    ...view.reports.flatMap((report) => (report.kind === "clear" ? [] : [report.unitId])),
    ...view.visibleEnemyOfficers.map((enemy) => enemy.unitId),
    ...view.reportedAttacks.flatMap((attack) => [attack.attackerUnitId, attack.targetUnitId]),
  ]) if (id.startsWith("e")) known.add(id);
  if (deliveredReports === 0) {
    for (const id of known) expect(sight.has(id), `報告前に未視認の敵 ${id} が現れた`).toBe(true);
  }
  expect(view.units.filter((unit) => unit.faction === "enemy")).toHaveLength(0);

  const text = JSON.stringify(view);
  for (const unit of enemyCorps(state)) {
    if (known.has(unit.id) || sight.has(unit.id)) continue;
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
  let everKnown = new Set<string>();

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
        everKnown = new Set<string>();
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
        break;
      }
      case "deliverReport": {
        if (!state) throw new Error("初期化前です");
        const reportsBefore = getPlayerView(state).reports.length;
        for (let second = 0; second < MAX_WAIT_SECONDS; second += 1) {
          if (state.status !== "playing") break;
          if (getPlayerView(state).reports.length > reportsBefore) break;
          state = tick(state);
          checkInvariant9(state, everKnown);
        }
        break;
      }
    }
    if (state) checkInvariant9(state, everKnown);
  }
}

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
