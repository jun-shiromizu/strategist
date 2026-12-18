import { describe, expect, it } from "vitest";
import { traceData } from "../../specs/mbt/traces.generated";
import {
  createInitialState,
  dispatchScout,
  getPlayerView,
  issueOrder,
  startBattle,
  tick,
} from "./engine";
import type { GameState, Position } from "./model";

type Trace = typeof traceData.traces[number];
type Zone = keyof typeof traceData.config.zones;
type ScoutPhase = "report" | "returned";
type OrderPhase = "delivered" | "returned";

function zonePosition(zone: Zone): Position {
  return traceData.config.zones[zone];
}

function startTrace(): GameState {
  return startBattle(createInitialState(
    traceData.config.initialSeed,
    traceData.config.battleId,
    traceData.config.mode,
    "preparation",
  ));
}

function replayTrace(trace: Trace): void {
  let state = startTrace();
  const scoutIds = new Map<string, string>();
  const seenEnemyTimes = new Map<string, number>();
  const directlySeenEnemyIds = new Set<string>();
  const seenAllyTimes = new Map<string, number>();
  const scoutReturning = new Map<string, boolean>();
  const scoutCompleted = new Map<string, boolean>();

  const assertInvariants = () => {
    const view = getPlayerView(state);
    const reportedEnemies = new Set(
      view.reports.flatMap((report) => report.kind === "enemy" ? [report.unitId] : []),
    );
    for (const messenger of state.messengers) {
      if (messenger.faction !== "player" || messenger.status !== "arrived") continue;
      for (const enemy of messenger.observations ?? []) reportedEnemies.add(enemy.unitId);
      for (const observation of Object.values(messenger.routeObservations ?? {})) {
        for (const enemy of observation.enemies) reportedEnemies.add(enemy.unitId);
      }
    }
    for (const enemy of view.visibleEnemies) directlySeenEnemyIds.add(enemy.unitId);

    for (const enemy of view.knownEnemies) {
      expect(
        reportedEnemies.has(enemy.unitId) || directlySeenEnemyIds.has(enemy.unitId),
        `敵 ${enemy.unitId} の既知情報は到着済み報告または総大将の直接視認に由来する`,
      ).toBe(true);
      const previousTime = seenEnemyTimes.get(enemy.unitId);
      if (previousTime !== undefined) expect(enemy.observedAt).toBeGreaterThanOrEqual(previousTime);
      seenEnemyTimes.set(enemy.unitId, enemy.observedAt);
    }

    for (const unit of view.units) {
      const report = state.allyReports[unit.id];
      if (report) {
        expect(unit).toMatchObject({
          x: report.x,
          y: report.y,
          troops: report.troops,
          reportedAt: report.reportedAt,
        });
      }
      if (unit.reportedAt !== null) {
        expect(unit.reportedAt).toBeLessThanOrEqual(view.time);
        const previousTime = seenAllyTimes.get(unit.id);
        if (previousTime !== undefined) expect(unit.reportedAt).toBeGreaterThanOrEqual(previousTime);
        seenAllyTimes.set(unit.id, unit.reportedAt);
      }
      if (unit.activityReportedAt !== null) expect(unit.activityReportedAt).toBeLessThanOrEqual(view.time);
    }

    for (const scout of view.scouts) {
      if (scoutReturning.get(scout.id)) expect(scout.returning).toBe(true);
      if (scoutCompleted.get(scout.id)) expect(scout.completed).toBe(true);
      if (scout.completed) {
        expect(scout.returning).toBe(true);
        expect(scoutReturning.get(scout.id)).toBe(true);
      }
      scoutReturning.set(scout.id, scout.returning);
      scoutCompleted.set(scout.id, scout.completed);
    }
    expect(view.scoutDispatch.active).toBeLessThanOrEqual(2);
    const occupiedTargets = view.scoutDispatch.occupiedTargets.map(({ x, y }) => `${x},${y}`);
    expect(new Set(occupiedTargets).size).toBe(occupiedTargets.length);
  };

  const tickAndCheck = () => {
    const previousTime = state.time;
    state = tick(state);
    if (state.time === previousTime) {
      throw new Error(`Trace ${trace.id} でシミュレーションが停止し、必要な伝令状態に到達しませんでした`);
    }
    assertInvariants();
  };

  const waitFor = (predicate: () => boolean, description: string) => {
    for (let elapsed = 0; elapsed < 240 && !predicate(); elapsed += 1) tickAndCheck();
    expect(predicate(), `Trace ${trace.id}: ${description} が240秒以内に完了する`).toBe(true);
  };

  const waitForScout = (modelId: string, phase: ScoutPhase) => {
    const actualId = scoutIds.get(modelId);
    if (!actualId) throw new Error(`Trace ${trace.id} で未派遣の斥候 ${modelId} を参照しています`);
    const scout = state.scouts.find((item) => item.id === actualId);
    if (!scout) throw new Error(`Trace ${trace.id} の斥候 ${modelId} が実状態にありません`);
    const destination = scout.target;
    if (phase === "report") {
      waitFor(
        () => getPlayerView(state).reports.some((report) =>
          report.scoutContext?.destination.x === destination.x &&
          report.scoutContext.destination.y === destination.y,
        ),
        `ゾーン(${destination.x}, ${destination.y})の斥候報告`,
      );
    } else {
      waitFor(
        () => getPlayerView(state).scouts.find((item) => item.id === actualId)?.completed === true,
        `斥候 ${modelId} の帰還`,
      );
    }
  };

  const waitForOrder = (phase: OrderPhase) => {
    waitFor(() => {
      const pending = getPlayerView(state).pendingOrders.find((order) => order.unitId === "p1");
      return phase === "delivered" ? !pending || pending.awaitingReport : !pending;
    }, `p1への命令伝令 ${phase === "delivered" ? "到着" : "報告完了"}`);
  };

  assertInvariants();
  for (const action of trace.actions) {
    switch (action.kind) {
      case "dispatchScout": {
        if ("rejected" in action && action.rejected === "scout-limit") {
          expect(() => dispatchScout(state, zonePosition(action.zone))).toThrow(/同時に2隊まで/);
        } else {
          state = dispatchScout(state, zonePosition(action.zone));
          const actualId = state.scouts.at(-1)?.id;
          if (!actualId) throw new Error(`Trace ${trace.id} で派遣した斥候を特定できません`);
          scoutIds.set(action.id, actualId);
        }
        break;
      }
      case "issueOrder": {
        const previousOrderId = getPlayerView(state).units.find((unit) => unit.id === "p1")?.order?.id ?? null;
        state = issueOrder(state, "p1", "move", zonePosition(action.zone));
        const view = getPlayerView(state);
        expect(view.units.find((unit) => unit.id === "p1")?.order?.id ?? null).toBe(previousOrderId);
        expect(view.pendingOrders.find((order) => order.unitId === "p1")?.order.target)
          .toEqual(zonePosition(action.zone));
        break;
      }
      case "tick":
        tickAndCheck();
        continue;
      case "waitScout":
        waitForScout(action.id, action.phase);
        continue;
      case "waitOrder":
        waitForOrder(action.phase);
        continue;
      case "environment":
        break;
    }
    assertInvariants();
  }
};

describe("Quint-generated model-based traces", () => {
  it.each(traceData.traces)("$id keeps player-known state within invariants 1–6", (trace) => {
    replayTrace(trace);
  });
});
