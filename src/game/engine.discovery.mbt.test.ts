import { describe, expect, it } from "vitest";
import { traceData } from "../../specs/mbt/traces.generated";
import { BATTLES } from "./battles";
import { createInitialState, getPlayerView, tick } from "./engine";
import { formatTime } from "./reportText";
import type { EnemyObservation, Messenger } from "./model";

type DiscoveryTrace = typeof traceData.discoveryTraces[number];
type Report = Extract<DiscoveryTrace["actions"][number], { kind: "queueDiscovery" }>["report"];

function enemyName(enemyId: string): string {
  return enemyId === "enemy-a" ? "敵先鋒" : "敵中軍";
}

function observation(report: Report): EnemyObservation {
  const first = report.enemyId === "enemy-a";
  return {
    unitId: first ? "e1" : "e2",
    name: enemyName(report.enemyId),
    x: 8,
    y: 1,
    estimatedTroops: 500,
    observedAt: report.observedAt,
    confidence: 85,
    estimatedRange: [425, 575],
  };
}

function replayDiscoveryTrace(trace: DiscoveryTrace): void {
  let state = createInitialState(51051, "river-three", "hard");
  const reports = new Map<number, Report>();
  const scoutReportIds = new Set<number>();
  const home = BATTLES[state.battleId].bases.player;
  for (const action of trace.actions) {
    if (action.kind === "queueDiscovery") {
      const previousEvents = getPlayerView(state).events.map((event) => event.text);
      const report = action.report;
      reports.set(report.reportId, report);
      const enemy = observation(report);
      const scoutReport = trace.id === "scenario-G-known-scout-report" && report.reportId === 1;
      if (scoutReport) scoutReportIds.add(report.reportId);
      const messenger: Messenger = {
        id: `model-report-${report.reportId}`,
        faction: "player",
        x: 10,
        y: 1,
        destination: home,
        moveProgress: 0,
        status: "traveling",
        purpose: scoutReport ? "report" : "status",
        ...(scoutReport
          ? { report: enemy, scoutId: "model-scout" }
          : {
            targetUnitId: "p1",
            routeObservations: {
              "8,1": {
                x: 8,
                y: 1,
                observedAt: report.observedAt,
                presentUnitIds: [enemy.unitId],
                enemies: [enemy],
                allies: [],
                attacks: [],
              },
            },
          }),
      };
      state.messengers.push(messenger);
      expect(getPlayerView(state).events.map((event) => event.text)).toEqual(previousEvents);
    } else {
      while (state.time < action.time) {
        for (const [id, report] of reports) {
          if (report.arrivedAt !== state.time + 1) continue;
          const messenger = state.messengers.find((item) => item.id === `model-report-${id}`);
          if (!messenger) throw new Error(`報告 ${id} がありません`);
          Object.assign(messenger, home);
        }
        state = tick(state);
      }
      const view = getPlayerView(state);
      const promoted = view.events.filter((event) => event.kind === "route" && event.firstDiscoveries?.length);
      const allDiscoveries = view.events.flatMap((event) => event.firstDiscoveries ?? []).sort();
      const expectedRoutes = action.expected.filter((event) => ![...scoutReportIds].some((id) => {
        const report = reports.get(id);
        return report?.enemyId === event.enemyId && report.observedAt === event.observedAt;
      }));
      expect(promoted).toHaveLength(expectedRoutes.length);
      for (const expected of expectedRoutes) {
        const candidates = [...reports.values()].filter((report) =>
          report.enemyId === expected.enemyId && report.observedAt === expected.observedAt &&
          !scoutReportIds.has(report.reportId));
        expect(promoted.some((event) => candidates.some((report) =>
          event.text.includes(`観測 ${formatTime(report.observedAt)}〜`) &&
          event.firstDiscoveries?.includes(observation(report).name)))).toBe(true);
      }
      expect(promoted.flatMap((event) => event.firstDiscoveries ?? []).sort()).toEqual(
        expectedRoutes.map((event) => enemyName(event.enemyId)).sort(),
      );
      expect(allDiscoveries).toEqual(action.expected.map((event) => enemyName(event.enemyId)).sort());
      expect(view.banners.some((banner) => banner.text.includes("経路報告"))).toBe(false);
    }
  }
}

describe("不変条件8のQuint MBTトレース", () => {
  for (const trace of traceData.discoveryTraces) {
    it(`${trace.id}: ${trace.source}`, () => replayDiscoveryTrace(trace));
  }
});
