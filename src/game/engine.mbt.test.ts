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
type ScoutPhase = "unreported" | "report" | "returned";
type OrderPhase = "delivered" | "returned";
type PlayerView = ReturnType<typeof getPlayerView>;
type EnemyFact = Pick<PlayerView["knownEnemies"][number], "unitId" | "x" | "y" | "estimatedTroops" | "observedAt">;
type AllyFact = { x: number; y: number; troops: number; reportedAt: number };
const COMMANDER_SIGHT_RANGE = 2;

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

function enemyFactKey(fact: EnemyFact): string {
  return JSON.stringify([fact.x, fact.y, fact.estimatedTroops, fact.observedAt]);
}

function replayTrace(trace: Trace): void {
  let state = startTrace();
  const initialView = getPlayerView(state);
  const scoutIds = new Map<string, string>();
  const scoutReports = new Map<string, Extract<GameState["reports"][number], { kind?: "enemy" }>>();
  let scenarioCNewerKnowledge: EnemyFact | undefined;
  const orderMessengerIds = new Map<string, string>();
  const arrivalRecordBaselines = new Map<string, number>();
  const countArrivalRecords = () =>
    getPlayerView(state).events.filter((event) => event.text.includes("命令が到着")).length;
  const authorizedEnemyFacts = new Map<string, Map<string, number>>();
  const expectedKnownEnemyFacts = new Map<string, EnemyFact>();
  const authorizedEnemyTimes = new Map<string, number>();
  const authorizedCellTimes = new Map<string, number>();
  const authorizedAllyFacts = new Map<string, AllyFact>();
  const processedMessengerIds = new Set<string>();
  const processedScoutIds = new Set<string>();
  const processedReportIds = new Set<string>();
  const seenEnemyTimes = new Map<string, number>();
  const seenAllyTimes = new Map<string, number>();
  const scoutReturning = new Map<string, boolean>();
  const scoutCompleted = new Map<string, boolean>();

  const addEnemyFact = (fact: EnemyFact) => {
    const cellKey = `${fact.x},${fact.y}`;
    if (
      (authorizedEnemyTimes.get(fact.unitId) ?? -1) > fact.observedAt ||
      (authorizedCellTimes.get(cellKey) ?? -1) > fact.observedAt
    ) return;

    const facts = authorizedEnemyFacts.get(fact.unitId) ?? new Map<string, number>();
    facts.set(enemyFactKey(fact), fact.observedAt);
    authorizedEnemyFacts.set(fact.unitId, facts);
    authorizedEnemyTimes.set(fact.unitId, fact.observedAt);
    expectedKnownEnemyFacts.set(fact.unitId, {
      unitId: fact.unitId,
      x: fact.x,
      y: fact.y,
      estimatedTroops: fact.estimatedTroops,
      observedAt: fact.observedAt,
    });
  };
  const addAllyFact = (unitId: string, fact: AllyFact) => {
    const previous = authorizedAllyFacts.get(unitId);
    if (!previous || fact.reportedAt >= previous.reportedAt) {
      authorizedAllyFacts.set(unitId, structuredClone(fact));
    }
  };
  const acceptRouteFacts = (observations: GameState["messengers"][number]["routeObservations"]) => {
    const cells = Object.values(observations ?? {}).sort((a, b) => a.observedAt - b.observedAt);
    for (const cell of cells) {
      const cellKey = `${cell.x},${cell.y}`;
      if ((authorizedCellTimes.get(cellKey) ?? -1) > cell.observedAt) continue;
      authorizedCellTimes.set(cellKey, cell.observedAt);

      for (const [unitId, fact] of expectedKnownEnemyFacts) {
        if (
          fact.x === cell.x &&
          fact.y === cell.y &&
          fact.observedAt <= cell.observedAt &&
          !cell.enemies.some((enemy) => enemy.unitId === unitId)
        ) {
          expectedKnownEnemyFacts.delete(unitId);
          authorizedEnemyTimes.set(
            unitId,
            Math.max(authorizedEnemyTimes.get(unitId) ?? -1, cell.observedAt),
          );
        }
      }

      for (const enemy of cell.enemies) addEnemyFact(enemy);
      for (const ally of cell.allies) {
        addAllyFact(ally.unitId, {
          x: ally.x,
          y: ally.y,
          troops: ally.troops,
          reportedAt: ally.reportedAt,
        });
      }
    }
  };

  for (const unit of initialView.units) {
    if (unit.reportedAt !== null) {
      addAllyFact(unit.id, {
        x: unit.x,
        y: unit.y,
        troops: unit.troops,
        reportedAt: unit.reportedAt,
      });
    }
  }

  const recordAuthorizedInformation = (view: PlayerView) => {
    for (const scout of state.scouts) {
      if (scout.completed && !processedScoutIds.has(scout.id)) {
        processedScoutIds.add(scout.id);
        acceptRouteFacts(scout.routeObservations);
      }
    }

    for (const messenger of state.messengers) {
      if (
        messenger.faction !== "player" ||
        messenger.status !== "arrived" ||
        processedMessengerIds.has(messenger.id)
      ) continue;
      processedMessengerIds.add(messenger.id);
      if (messenger.purpose === "status") {
        for (const enemy of messenger.observations ?? []) addEnemyFact(enemy);
        const report = messenger.unitReport;
        if (report) {
          addAllyFact(report.unitId, {
            x: report.x,
            y: report.y,
            troops: report.troops,
            reportedAt: report.reportedAt,
          });
        }
        acceptRouteFacts(messenger.routeObservations);
      } else if (messenger.purpose === "report") {
        acceptRouteFacts(messenger.routeObservations);
        const report = view.reports.find((candidate) =>
          "unitId" in candidate &&
          candidate.arrivedAt === state.time &&
          !processedReportIds.has(candidate.id) &&
          candidate.unitId === messenger.report?.unitId &&
          candidate.observedAt === messenger.report?.observedAt &&
          candidate.estimatedTroops === messenger.report?.estimatedTroops &&
          candidate.scoutContext?.position.x === messenger.scoutContext?.position.x &&
          candidate.scoutContext?.position.y === messenger.scoutContext?.position.y,
        );
        if (!report || !("unitId" in report)) {
          throw new Error(`報告伝令 ${messenger.id} の到着報告を特定できません`);
        }
        processedReportIds.add(report.id);
        addEnemyFact(report);
      }
    }
  };

  const assertInvariants = () => {
    const view = getPlayerView(state);
    recordAuthorizedInformation(view);

    const commander = state.units.find((unit) =>
      unit.faction === "player" && unit.isCommander && unit.troops > 0,
    );
    for (const visible of view.visibleEnemies) {
      const enemy = state.units.find((unit) =>
        unit.id === visible.unitId && unit.faction === "enemy" && unit.troops > 0,
      );
      if (!commander || !enemy) {
        throw new Error(`直接視認した敵 ${visible.unitId} または総大将が実状態にありません`);
      }
      expect(visible).toMatchObject({ x: enemy.x, y: enemy.y });
      expect(Math.abs(enemy.x - commander.x)).toBeLessThanOrEqual(COMMANDER_SIGHT_RANGE);
      expect(Math.abs(enemy.y - commander.y)).toBeLessThanOrEqual(COMMANDER_SIGHT_RANGE);
    }

    const actualKnownEnemyFacts = view.knownEnemies
      .map(({ unitId, x, y, estimatedTroops, observedAt }) =>
        ({ unitId, x, y, estimatedTroops, observedAt }),
      )
      .sort((a, b) => a.unitId.localeCompare(b.unitId));
    const expectedKnownEnemyFactsSorted = [...expectedKnownEnemyFacts.values()]
      .sort((a, b) => a.unitId.localeCompare(b.unitId));
    expect(
      actualKnownEnemyFacts,
      "既知の敵情報は到着済み報告の追加・敵影なし観測による消去と一致する",
    ).toEqual(expectedKnownEnemyFactsSorted);

    for (const enemy of view.knownEnemies) {
      const previousTime = seenEnemyTimes.get(enemy.unitId);
      if (previousTime !== undefined) expect(enemy.observedAt).toBeGreaterThanOrEqual(previousTime);
      seenEnemyTimes.set(enemy.unitId, enemy.observedAt);
    }

    for (const unit of view.units) {
      const expected = authorizedAllyFacts.get(unit.id);
      if (!expected) throw new Error(`味方 ${unit.id} の表示に許可された情報源がありません`);
      expect(unit).toMatchObject(expected);
      if (unit.reportedAt !== null) {
        expect(unit.reportedAt).toBeLessThanOrEqual(view.time);
        const previousTime = seenAllyTimes.get(unit.id);
        if (previousTime !== undefined) expect(unit.reportedAt).toBeGreaterThanOrEqual(previousTime);
        seenAllyTimes.set(unit.id, unit.reportedAt);
      }
      if (unit.activityReportedAt !== null) expect(unit.activityReportedAt).toBeLessThanOrEqual(view.time);
    }

    for (const messenger of state.messengers) {
      if (messenger.faction === "player") {
        expect(messenger.status, `味方伝令 ${messenger.id} は捕捉されない`).not.toBe("captured");
      }
      if (
        messenger.faction === "player" &&
        messenger.purpose === "command" &&
        messenger.status === "traveling" &&
        messenger.order
      ) {
        expect(
          state.units.find((unit) => unit.id === messenger.targetUnitId)?.order?.id,
          `未着命令 ${messenger.order.id} は部隊に適用されていない`,
        ).not.toBe(messenger.order.id);
      }
    }

    // 不変条件7：ハードでは斥候・伝令の現在位置が帰還報告まで既知状態に現れない。
    expect(view.scouts, "斥候の位置・引き返しは表示されない").toEqual([]);
    expect(view.messengers, "伝令の位置は表示されない").toEqual([]);
    for (const messenger of state.messengers) {
      if (messenger.faction === "player" && messenger.purpose === "report" && messenger.status === "traveling") {
        expect(
          view.events.some((event) => event.text.includes("報告を作成し")),
          "報告未着の間は報告作成の通知が現れない",
        ).toBe(false);
      }
    }
    for (const scout of state.scouts) {
      if (scoutReturning.get(scout.id)) expect(scout.returning).toBe(true);
      if (scoutCompleted.get(scout.id)) expect(scout.completed).toBe(true);
      if (scout.completed) {
        expect(scout.returning).toBe(true);
        expect(scoutReturning.get(scout.id)).toBe(true);
        expect({ x: scout.x, y: scout.y }).toEqual(zonePosition("base"));
      }
      scoutReturning.set(scout.id, scout.returning);
      scoutCompleted.set(scout.id, scout.completed);
    }
    // 不変条件7：命令が部隊に到達した事実は、帰還報告の到着まで戦況記録にも命令一覧にも現れない。
    // 本陣に到着した帰還報告の履歴全体から、確認済みの命令IDを求める。
    const reportedOrderIds = new Set<string>();
    const ackedOrderIds = new Set<string>();
    for (const courier of state.messengers) {
      if (courier.faction !== "player" || courier.purpose !== "status" || courier.status !== "arrived") continue;
      if (courier.unitReport?.ackedOrderId) {
        reportedOrderIds.add(courier.unitReport.ackedOrderId);
        ackedOrderIds.add(courier.unitReport.ackedOrderId);
      }
      if (courier.unitReport?.failedOrderId) reportedOrderIds.add(courier.unitReport.failedOrderId);
    }
    for (const messenger of state.messengers) {
      if (messenger.faction !== "player" || messenger.purpose !== "command" || !messenger.order) continue;
      if (reportedOrderIds.has(messenger.order.id)) continue;
      expect(
        view.units.find((unit) => unit.id === messenger.targetUnitId)?.latestArrivedPlayerOrderId,
        `命令 ${messenger.order.id} の到達確認は帰還報告まで公開されない`,
      ).not.toBe(messenger.order.id);
      const unitName = state.units.find((unit) => unit.id === messenger.targetUnitId)?.name ?? "";
      const arrivalRecords = view.events.filter((event) => event.text.includes(`${unitName}に命令が到着`)).length;
      const ackedOrders = state.messengers.filter((candidate) =>
        candidate.faction === "player" && candidate.purpose === "command" &&
        candidate.targetUnitId === messenger.targetUnitId && candidate.order &&
        ackedOrderIds.has(candidate.order.id),
      ).length;
      expect(arrivalRecords, `命令 ${messenger.order.id} の到達記録は帰還報告まで出ない`).toBeLessThanOrEqual(ackedOrders);
      const pending = view.pendingOrders.find((order) => order.unitId === messenger.targetUnitId);
      expect(pending, `命令 ${messenger.order.id} は帰還報告まで命令一覧に残る`).toBeDefined();
      expect(pending).not.toHaveProperty("awaitingReport");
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

  const scoutFor = (modelId: string) => {
    const actualId = scoutIds.get(modelId);
    if (!actualId) throw new Error(`Trace ${trace.id} で未派遣の斥候 ${modelId} を参照しています`);
    const scout = state.scouts.find((item) => item.id === actualId);
    if (!scout) throw new Error(`Trace ${trace.id} の斥候 ${modelId} が実状態にありません`);
    return { actualId, scout };
  };

  const waitForScout = (modelId: string, phase: ScoutPhase) => {
    const { actualId, scout } = scoutFor(modelId);
    const destination = scout.target;
    if (phase === "unreported") {
      waitFor(
        () => state.messengers.some((messenger) =>
          messenger.scoutId === actualId &&
          messenger.purpose === "report" &&
          messenger.status === "traveling",
        ),
        `斥候 ${modelId} の報告伝令が本陣へ未着`,
      );
      const courier = state.messengers.find((messenger) =>
        messenger.scoutId === actualId && messenger.purpose === "report",
      );
      expect(courier?.status).toBe("traveling");
      expect(courier?.report).toBeDefined();
      expect(scoutFor(modelId).scout.reportedUnitIds).toContain(courier?.report?.unitId);
      expect(getPlayerView(state).reports.some((report) =>
        "unitId" in report && report.unitId === courier?.report?.unitId,
      )).toBe(false);
      expect(getPlayerView(state).visibleEnemies.some((enemy) =>
        enemy.unitId === courier?.report?.unitId,
      )).toBe(false);
      expect(getPlayerView(state).knownEnemies.some((enemy) =>
        enemy.unitId === courier?.report?.unitId,
      )).toBe(false);
      expect(getPlayerView(state).events.some((event) => event.text.includes("報告を作成し"))).toBe(false);
      return;
    }

    if (phase === "report") {
      waitFor(
        () => state.reports.some((report) =>
          report.scoutContext?.destination.x === destination.x &&
          report.scoutContext.destination.y === destination.y,
        ),
        `ゾーン(${destination.x}, ${destination.y})の斥候報告が本陣へ到着`,
      );
      const report = state.reports.find((item) =>
        "unitId" in item &&
        item.scoutContext?.destination.x === destination.x &&
        item.scoutContext.destination.y === destination.y,
      );
      if (report && "unitId" in report) {
        scoutReports.set(modelId, report);
        if (trace.id === "scenario-C-reversed-reports" && modelId === "two") {
          const known = getPlayerView(state).knownEnemies.find((enemy) => enemy.unitId === report.unitId);
          if (known) {
            scenarioCNewerKnowledge = {
              unitId: known.unitId,
              x: known.x,
              y: known.y,
              estimatedTroops: known.estimatedTroops,
              observedAt: known.observedAt,
            };
          }
        }
        if (trace.id === "scenario-C-reversed-reports" && modelId === "one") {
          const older = scoutReports.get("one");
          const newer = scoutReports.get("two");
          if (!older || !newer || !scenarioCNewerKnowledge) {
            throw new Error("具体例Cの新旧斥候報告または新しい既知情報がありません");
          }
          if (older.arrivedAt === null || newer.arrivedAt === null) {
            throw new Error("具体例Cの斥候報告が本陣へ到着していません");
          }
          expect(newer.unitId).toBe(older.unitId);
          expect(newer.observedAt).toBeGreaterThan(older.observedAt);
          expect(newer.arrivedAt).toBeLessThan(older.arrivedAt);
          expect(scenarioCNewerKnowledge.observedAt).toBeGreaterThan(older.observedAt);
          const known = getPlayerView(state).knownEnemies.find((enemy) => enemy.unitId === newer.unitId);
          if (!known) throw new Error(`敵 ${newer.unitId} の既知情報がありません`);
          expect(known).toMatchObject({
            x: scenarioCNewerKnowledge.x,
            y: scenarioCNewerKnowledge.y,
            observedAt: scenarioCNewerKnowledge.observedAt,
          });
          expect(known.estimatedTroops).not.toBe(older.estimatedTroops);
          expect(authorizedEnemyFacts.get(newer.unitId)?.get(enemyFactKey(known)))
            .toBe(known.observedAt);
        }
      }
    } else {
      waitFor(
        () => state.scouts.find((item) => item.id === actualId)?.completed === true,
        `斥候 ${modelId} の帰還`,
      );
    }
  };

  const waitForOrder = (phase: OrderPhase) => {
    const orderId = [...orderMessengerIds.keys()].at(-1);
    if (!orderId) throw new Error(`Trace ${trace.id} で未発令の命令伝令を待機しています`);
    const commandId = orderMessengerIds.get(orderId);
    const initialCommand = state.messengers.find((messenger) => messenger.id === commandId);
    if (!initialCommand) throw new Error(`Trace ${trace.id} の命令伝令 ${orderId} が実状態にありません`);
    const targetUnitId = initialCommand.targetUnitId;

    if (phase === "delivered") {
      waitFor(
        () => {
          const command = state.messengers.find((messenger) => messenger.id === commandId);
          return command?.status === "arrived" &&
            !command.deliveryFailed &&
            state.units.find((unit) => unit.id === targetUnitId)?.order?.id === orderId;
        },
        `命令 ${orderId} が実部隊に到着`,
      );
      const delivered = getPlayerView(state);
      expect(
        countArrivalRecords(),
        "帰還報告の前に今回の命令の到着が戦況記録へ出ない",
      ).toBe(arrivalRecordBaselines.get(orderId));
      expect(delivered.pendingOrders.some((order) => order.unitId === targetUnitId)).toBe(true);
      expect(delivered.units.find((unit) => unit.id === targetUnitId)?.latestArrivedPlayerOrderId)
        .not.toBe(orderId);
    } else {
      waitFor(
        () => {
          const command = state.messengers.find((messenger) => messenger.id === commandId);
          return command?.status === "arrived" &&
          !command.deliveryFailed &&
          state.messengers.some((messenger) =>
            messenger.faction === "player" &&
            messenger.purpose === "status" &&
            messenger.status === "arrived" &&
            messenger.targetUnitId === targetUnitId &&
            messenger.unitReport?.ackedOrderId === orderId,
          );
        },
        `命令 ${orderId} の帰還報告が本陣に到着`,
      );
      const reported = getPlayerView(state);
      expect(countArrivalRecords()).toBe((arrivalRecordBaselines.get(orderId) ?? 0) + 1);
      expect(reported.pendingOrders.some((order) => order.unitId === targetUnitId)).toBe(false);
    }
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
        const previousOrderId = state.units.find((unit) => unit.id === "p1")?.order?.id ?? null;
        state = issueOrder(state, "p1", "move", zonePosition(action.zone));
        const messenger = state.messengers.at(-1);
        if (messenger?.purpose !== "command" || !messenger.order) {
          throw new Error(`Trace ${trace.id} で命令伝令を特定できません`);
        }
        orderMessengerIds.set(messenger.order.id, messenger.id);
        arrivalRecordBaselines.set(messenger.order.id, countArrivalRecords());
        expect(state.units.find((unit) => unit.id === "p1")?.order?.id ?? null).toBe(previousOrderId);
        expect(getPlayerView(state).pendingOrders.find((order) => order.unitId === "p1")?.order.target)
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
  it.each(traceData.traces)("$id keeps player-known state within invariants 1–7", (trace) => {
    replayTrace(trace);
  });
});
