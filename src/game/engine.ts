import { BATTLES, startPositions, terrainFor } from "./battles";
import { defaultFormation, validateFormation } from "./formation";
import { getOfficerPool } from "./officerPool";
import { getOfficerTendency } from "./officerTraits";
import { formatScoutReport, formatTime } from "./reportText";
import {
  MAP_HEIGHT,
  MAP_WIDTH,
  type BattleReplay,
  type BattleId,
  type CommanderView,
  type AttackPair,
  type EncounterPolicy,
  type EnemyObservation,
  type FactionId,
  type GameEvent,
  type GameState,
  type GameMode,
  type GamePhase,
  type EnemyIntelligenceReport,
  type Messenger,
  type Officer,
  type ObservedAttack,
  type Order,
  type OrderKind,
  type PlayerView,
  type Position,
  type ReplayFrame,
  type RouteCellObservation,
  type Scout,
  type Terrain,
  type Unit,
  type UnitReport,
} from "./model";

const TERRAIN_COST: Record<Terrain, number> = {
  plain: 3,
  forest: 5,
  hill: 6,
  water: Number.POSITIVE_INFINITY,
  road: 2,
  impassable: Number.POSITIVE_INFINITY,
};

function makeUnit(
  id: string,
  faction: FactionId,
  officerId: string,
  name: string,
  x: number,
  y: number,
  troops = 500,
  isCommander = false,
): Unit {
  return {
    id,
    faction,
    officerId,
    name,
    x,
    y,
    troops,
    maxTroops: troops,
    morale: 80,
    fatigue: 0,
    order: null,
    engagement: null,
    panicDirections: 0,
    localKnownEnemies: [],
    moveProgress: 0,
    lastCombatAt: -100,
    ...(isCommander ? { isCommander } : {}),
  };
}

const COMMANDER_TROOPS = 100;

function makeOfficer(
  id: string,
  name: string,
  stats: Omit<Officer, "id" | "name">,
): Officer {
  return { id, name, ...stats };
}

export interface FormationSetup {
  player: readonly number[];
  enemy: readonly number[];
}

function buildForce(
  faction: FactionId,
  battleId: BattleId,
  troops: readonly number[],
): { units: Unit[]; officers: Officer[] } {
  const error = validateFormation(battleId, troops);
  if (error) throw new Error(`${faction === "player" ? "味方" : "敵"}の編成が不正です。${error}`);
  const prefix = faction === "player" ? "p" : "e";
  const pool = getOfficerPool(faction);
  const positions = startPositions(battleId, faction, troops.length);
  const units: Unit[] = [];
  const officers: Officer[] = [];
  troops.forEach((amount, index) => {
    const template = pool[index];
    const officerId = `${prefix}-officer-${index + 1}`;
    units.push(makeUnit(`${prefix}${index + 1}`, faction, officerId, template.unitName, positions[index].x, positions[index].y, amount));
    officers.push(makeOfficer(officerId, template.name, template.stats));
  });
  return { units, officers };
}

export function createInitialState(
  seed = 20261130,
  battleId: BattleId = "river-three",
  mode: GameMode = "easy",
  phase: GamePhase = "battle",
  formation?: FormationSetup,
): GameState {
  const battle = BATTLES[battleId];
  const even = defaultFormation(battleId);
  const player = buildForce("player", battleId, formation?.player ?? even);
  const enemy = buildForce("enemy", battleId, formation?.enemy ?? even);
  const state: GameState = {
    battleId,
    mode,
    phase,
    time: 0,
    rng: seed >>> 0 || 1,
    nextId: 1,
    status: "playing",
    // 従来の並び（双方の先頭3軍団、続いて残りの軍団）を保ち、処理順を変えない。
    units: [
      ...player.units.slice(0, 3),
      ...enemy.units.slice(0, 3),
      ...player.units.slice(3),
      ...enemy.units.slice(3),
    ],
    officers: [
      ...player.officers.slice(0, 3),
      ...enemy.officers.slice(0, 3),
      ...player.officers.slice(3),
      ...enemy.officers.slice(3),
    ],
    scouts: [],
    messengers: [],
    reports: [],
    knownEnemies: { player: [], enemy: [] },
    allyReports: {},
    allyStatusReportedAt: {},
    nextPeriodicReportAt: {},
    observedCells: {},
    enemyObservedAt: {},
    discoveredEnemyIds: [],
    reportedAttacks: {},
    reportedAttackObservedAt: {},
    unitOutbox: {},
    sightingReportedAt: {},
    events: [
      {
        id: "welcome",
        time: 0,
        text: "軍議を開始しました。斥候を派遣し、命令を届けましょう。",
        audience: "player",
      },
    ],
    approachingBaseIds: [],
    engagedUnitIds: [],
    replay: { frames: [], events: [], outcome: null },
  };
  const commanders = {
    player: { name: "総大将", officer: "劉烈", stats: { martial: 70, intelligence: 68, leadership: 90, caution: 70, aggression: 40, loyalty: 100, independence: 10 } },
    enemy: { name: "敵総大将", officer: "敵将・董厳", stats: { martial: 68, intelligence: 66, leadership: 88, caution: 68, aggression: 42, loyalty: 100, independence: 10 } },
  };
  for (const faction of ["player", "enemy"] as const) {
    const prefix = faction === "player" ? "p" : "e";
    const { name, officer, stats } = commanders[faction];
    const base = battle.bases[faction];
    state.units.push(makeUnit(`${prefix}-commander`, faction, `${prefix}-officer-commander`, name, base.x, base.y, COMMANDER_TROOPS, true));
    state.officers.push(makeOfficer(`${prefix}-officer-commander`, officer, stats));
  }
  const reportingUnits = state.units.filter((unit) => unit.faction === "player" && !unit.isCommander);
  reportingUnits.forEach((unit, index) => {
    state.nextPeriodicReportAt[unit.id] = 60 + Math.floor(index * 60 / reportingUnits.length);
  });
  refreshAllyReports(state);
  state.replay.frames.push(replayFrame(state));
  state.replay.events.push(...state.events);
  return state;
}

function replayFrame(state: GameState): ReplayFrame {
  return {
    time: state.time,
    units: state.units.map(({ id, name, faction, x, y, troops }) => ({
      id, name, faction, x, y, troops,
    })),
    attacks: findAttackPairs(state.units),
  };
}

function findAttackPairs(
  units: Array<Pick<Unit, "id" | "faction" | "x" | "y" | "troops"> & { order?: Pick<Order, "kind"> | null }>,
): AttackPair[] {
  const activeUnits = units.filter((unit) => unit.troops > 0);
  return activeUnits.flatMap((unit) => {
    // 後退中の部隊は攻撃しない。攻撃を受ける側としては残る。
    if (unit.order?.kind === "withdraw") return [];
    const target = activeUnits.find(
      (other) =>
        other.faction !== unit.faction &&
        Math.abs(other.x - unit.x) + Math.abs(other.y - unit.y) <= 1,
    );
    return target ? [{ attackerUnitId: unit.id, targetUnitId: target.id }] : [];
  });
}

function cloneState(original: GameState): GameState {
  const { replay, ...state } = original;
  return {
    ...structuredClone(state),
    replay: { ...replay, frames: [...replay.frames], events: [...replay.events] },
  };
}

export function getBattleReplay(state: GameState): BattleReplay | null {
  if (state.status === "playing") return null;
  return structuredClone(state.replay);
}

function nextId(state: GameState, prefix: string): string {
  const id = `${prefix}-${state.nextId}`;
  state.nextId += 1;
  return id;
}

function getOfficer(state: GameState, officerId: string): Officer {
  const officer = state.officers.find((candidate) => candidate.id === officerId);
  if (!officer) throw new Error(`指揮官 ${officerId} が見つかりません。`);
  return officer;
}

function random(state: GameState): number {
  let value = state.rng;
  value ^= value << 13;
  value ^= value >>> 17;
  value ^= value << 5;
  state.rng = value >>> 0 || 1;
  return state.rng / 0x1_0000_0000;
}

function addEvent(
  state: GameState,
  text: string,
  audience: GameEvent["audience"] = "player",
  banner?: string,
  source?: Unit,
): GameEvent {
  const event: GameEvent = {
    id: nextId(state, "event"),
    time: state.time,
    text,
    audience,
    ...(banner ? { banner } : {}),
  };
  state.replay.events.push(event);
  if (audience === "player" && source && isReportedUnit(state, source)) {
    outboxFor(state, source.id).events.push({ text, ...(banner ? { banner } : {}) });
    return event;
  }
  if (audience !== "internal") publishEvent(state, event);
  return event;
}

function publishEvent(state: GameState, event: GameEvent): void {
  state.events.push(event);
}

// ハードモードの開戦後は、味方部隊の出来事を伝令が本陣へ届けるまで知らせない。
function isReportedUnit(state: GameState, unit: Unit): boolean {
  return state.mode === "hard" && state.phase === "battle" &&
    unit.faction === "player" && !unit.isCommander;
}

function outboxFor(state: GameState, unitId: string): GameState["unitOutbox"][string] {
  state.unitOutbox[unitId] ??= { events: [], observations: [] };
  return state.unitOutbox[unitId];
}

function snapshotUnit(state: GameState, unit: Unit): UnitReport {
  const acked = state.messengers.filter((messenger) =>
    messenger.faction === "player" && messenger.purpose === "command" &&
    messenger.targetUnitId === unit.id && messenger.order && messenger.status === "arrived" &&
    !messenger.deliveryFailed,
  ).at(-1);
  const failed = state.messengers.filter((messenger) =>
    messenger.faction === "player" && messenger.purpose === "command" &&
    messenger.targetUnitId === unit.id && messenger.order && messenger.deliveryFailed,
  ).at(-1);
  return {
    unitId: unit.id,
    reportedAt: state.time,
    x: unit.x,
    y: unit.y,
    troops: unit.troops,
    morale: unit.morale,
    fatigue: unit.fatigue,
    moveProgress: unit.moveProgress,
    lastCombatAt: unit.lastCombatAt,
    activity: unit.troops <= 0 ? "routed"
      : state.units.some((other) => other.faction !== unit.faction && other.troops > 0 &&
        Math.abs(other.x - unit.x) + Math.abs(other.y - unit.y) <= 1) ? "fighting"
      : unit.order && (unit.engagement || !samePosition(unit, unit.order.target))
        ? unit.order.kind === "retreat" ? "retreating" : "moving"
        : "waiting",
    order: unit.order
      ? {
        id: unit.order.id,
        kind: unit.order.kind,
        target: { ...unit.order.target },
        issuer: unit.order.issuer,
        issuedAt: unit.order.issuedAt,
        encounterPolicy: unit.order.encounterPolicy,
      }
      : null,
    ackedOrderId: acked?.order?.id ?? null,
    failedOrderId: failed?.order?.id ?? null,
  };
}

function refreshAllyReports(state: GameState): void {
  for (const unit of state.units) {
    if (unit.faction === "player" && !unit.isCommander) {
      state.allyReports[unit.id] = snapshotUnit(state, unit);
      state.allyStatusReportedAt[unit.id] = state.time;
    }
  }
}

const SIGHTING_REPORT_INTERVAL = 30;
const PERIODIC_REPORT_INTERVAL = 60;

function queueSightingReports(state: GameState): void {
  if (state.mode !== "hard") return;
  for (const unit of state.units) {
    if (unit.troops <= 0 || !isReportedUnit(state, unit)) continue;
    for (const observation of unit.localKnownEnemies) {
      if (observation.observedAt !== state.time) continue;
      if (state.units.find((candidate) => candidate.id === observation.unitId)?.isCommander) continue;
      const key = `${unit.id}:${observation.unitId}`;
      const last = state.sightingReportedAt[key];
      if (last !== undefined && state.time - last < SIGHTING_REPORT_INTERVAL) continue;
      state.sightingReportedAt[key] = state.time;
      const estimate = estimateTroops(observation.unitId, observation.estimatedTroops, state.time);
      outboxFor(state, unit.id).observations.push({
        ...observation,
        estimatedTroops: estimate,
        confidence: 85,
        estimatedRange: [Math.round(estimate * 0.85), Math.round(estimate * 1.15)],
      });
    }
  }
}

function flushUnitOutbox(state: GameState): void {
  const home = BATTLES[state.battleId].bases.player;
  for (const [unitId, box] of Object.entries(state.unitOutbox)) {
    const unit = state.units.find((candidate) => candidate.id === unitId);
    if (!unit) continue;
    state.messengers.push({
      id: nextId(state, "messenger"),
      faction: "player",
      x: unit.x,
      y: unit.y,
      destination: { ...home },
      moveProgress: 0,
      status: "traveling",
      purpose: "status",
      targetUnitId: unitId,
      unitReport: snapshotUnit(state, unit),
      observations: box.observations,
      events: box.events,
      routeObservations: box.routeObservations,
      periodic: box.periodic,
    });
    state.nextPeriodicReportAt[unitId] = state.time + PERIODIC_REPORT_INTERVAL;
  }
  state.unitOutbox = {};
}

function queuePeriodicReports(state: GameState): void {
  for (const unit of state.units) {
    if (!isReportedUnit(state, unit) || unit.troops <= 0 || state.unitOutbox[unit.id] ||
        state.time < state.nextPeriodicReportAt[unit.id]) continue;
    outboxFor(state, unit.id).periodic = true;
  }
}

function receiveStatusReport(state: GameState, messenger: Messenger): void {
  const current = messenger.targetUnitId ? state.allyReports[messenger.targetUnitId] : undefined;
  const report = messenger.unitReport;
  if (report && (state.allyStatusReportedAt[report.unitId] ?? -1) <= report.reportedAt) {
    state.allyStatusReportedAt[report.unitId] = report.reportedAt;
    state.allyReports[report.unitId] = structuredClone(current && current.reportedAt > report.reportedAt
      ? {
        ...report,
        reportedAt: current.reportedAt,
        x: current.x, y: current.y, troops: current.troops, morale: current.morale,
        fatigue: current.fatigue, moveProgress: current.moveProgress, lastCombatAt: current.lastCombatAt,
      }
      : report);
  }
  for (const observation of messenger.observations ?? []) {
    receiveEnemyObservation(state, observation);
  }
  for (const pending of messenger.events ?? []) {
    publishEvent(state, {
      id: nextId(state, "event"),
      time: state.time,
      text: pending.text,
      audience: "player",
      ...(pending.banner ? { banner: pending.banner } : {}),
    });
  }
}

function inBounds({ x, y }: Position): boolean {
  return x >= 0 && x < MAP_WIDTH && y >= 0 && y < MAP_HEIGHT;
}

function positionKey({ x, y }: Position): string {
  return `${x},${y}`;
}

function samePosition(a: Position, b: Position): boolean {
  return a.x === b.x && a.y === b.y;
}

const REPORTED_ATTACK_MAX_AGE = 60;

function attackKey(attack: AttackPair): string {
  return `${attack.attackerUnitId}:${attack.targetUnitId}`;
}

function observeRoute(state: GameState, carrier: Scout | Messenger): void {
  if (state.mode !== "hard") return;
  const cells = carrier.routeObservations ??= {};
  const visible = (position: Position) =>
    Math.abs(position.x - carrier.x) <= 1 && Math.abs(position.y - carrier.y) <= 1;
  const units = state.units.filter((unit) => unit.troops > 0 && visible(unit));
  const attacks = findAttackPairs(state.units).flatMap((pair): ObservedAttack[] => {
    const attacker = units.find((unit) => unit.id === pair.attackerUnitId);
    const target = units.find((unit) => unit.id === pair.targetUnitId);
    if (!attacker || !target) return [];
    return [{
      ...pair,
      attackerPosition: { x: attacker.x, y: attacker.y },
      targetPosition: { x: target.x, y: target.y },
      attackerFaction: attacker.faction,
      attackerName: attacker.name,
      targetName: target.name,
      observedAt: state.time,
    }];
  });
  for (let x = carrier.x - 1; x <= carrier.x + 1; x += 1) {
    for (let y = carrier.y - 1; y <= carrier.y + 1; y += 1) {
      const position = { x, y };
      if (!inBounds(position)) continue;
      const present = units.filter((unit) => samePosition(unit, position));
      cells[positionKey(position)] = {
        ...position,
        observedAt: state.time,
        presentUnitIds: present.map((unit) => unit.id),
        enemies: present.filter((unit) => unit.faction === "enemy" && !unit.isCommander).map((unit) => {
          const estimatedTroops = estimateTroops(unit.id, unit.troops, state.time);
          const officer = getOfficer(state, unit.officerId);
          return {
            unitId: unit.id, name: unit.name, officerName: officer.name,
            officerTendency: getOfficerTendency(officer), x, y, estimatedTroops,
            observedAt: state.time, confidence: 85,
            estimatedRange: [Math.round(estimatedTroops * 0.85), Math.round(estimatedTroops * 1.15)],
          };
        }),
        allies: present.filter((unit) => unit.faction === "player" && !unit.isCommander).map((unit) => ({
          unitId: unit.id, reportedAt: state.time, x, y, troops: unit.troops,
          morale: unit.morale, fatigue: unit.fatigue, moveProgress: unit.moveProgress,
          lastCombatAt: unit.lastCombatAt,
        })),
        attacks: attacks.filter((attack) =>
          samePosition(attack.attackerPosition, position) || samePosition(attack.targetPosition, position)),
      };
    }
  }
}

function receiveEnemyObservation(state: GameState, observation: EnemyObservation): void {
  const known = state.knownEnemies.player.find((item) => item.unitId === observation.unitId);
  if (state.mode === "hard" && (
    (known?.observedAt ?? -1) > observation.observedAt ||
    (state.enemyObservedAt[observation.unitId] ?? -1) > observation.observedAt ||
    (state.observedCells[positionKey(observation)] ?? -1) > observation.observedAt
  )) return;
  state.enemyObservedAt[observation.unitId] = observation.observedAt;
  const { unitId, name, officerName, officerTendency, x, y, estimatedTroops, observedAt, confidence, estimatedRange } = observation;
  state.knownEnemies.player = [
    ...state.knownEnemies.player.filter((item) => item.unitId !== observation.unitId),
    structuredClone({ unitId, name, officerName, officerTendency, x, y, estimatedTroops, observedAt, confidence, estimatedRange }),
  ];
}

type ArrivedDiscovery = { observation: EnemyObservation; routeEvent?: GameEvent; scoutEvent?: GameEvent; statusSource?: string };

function receiveRoute(
  state: GameState,
  cells: Record<string, RouteCellObservation> | undefined,
  source: string,
  discoveries: ArrivedDiscovery[],
): void {
  if (state.mode !== "hard" || !cells) return;
  const observations = Object.values(cells).sort((a, b) => a.observedAt - b.observedAt);
  for (const cell of observations) {
    const key = positionKey(cell);
    if ((state.observedCells[key] ?? -1) > cell.observedAt) continue;
    state.observedCells[key] = cell.observedAt;
    for (const known of [...state.knownEnemies.player]) {
      if (samePosition(known, cell) && known.observedAt <= cell.observedAt &&
          !cell.enemies.some((enemy) => enemy.unitId === known.unitId)) {
        state.knownEnemies.player = state.knownEnemies.player.filter((enemy) => enemy.unitId !== known.unitId);
        state.enemyObservedAt[known.unitId] = Math.max(state.enemyObservedAt[known.unitId] ?? -1, cell.observedAt);
      }
    }
    for (const enemy of cell.enemies) receiveEnemyObservation(state, enemy);
    for (const ally of cell.allies) {
      const current = state.allyReports[ally.unitId];
      if (current && current.reportedAt <= ally.reportedAt) {
        state.allyReports[ally.unitId] = { ...current, ...ally };
      }
    }
    for (const [id, attack] of Object.entries(state.reportedAttacks)) {
      const missingParticipant =
        (samePosition(attack.attackerPosition, cell) && !cell.presentUnitIds.includes(attack.attackerUnitId)) ||
        (samePosition(attack.targetPosition, cell) && !cell.presentUnitIds.includes(attack.targetUnitId));
      const bothPositionsObserved =
        cells[positionKey(attack.attackerPosition)]?.observedAt === cell.observedAt &&
        cells[positionKey(attack.targetPosition)]?.observedAt === cell.observedAt;
      if (attack.observedAt <= cell.observedAt &&
          (samePosition(attack.attackerPosition, cell) || samePosition(attack.targetPosition, cell)) &&
          (missingParticipant || bothPositionsObserved) &&
          !cell.attacks.some((observed) => attackKey(observed) === id)) {
        delete state.reportedAttacks[id];
        state.reportedAttackObservedAt[id] = Math.max(state.reportedAttackObservedAt[id] ?? -1, cell.observedAt);
      }
    }
    for (const attack of cell.attacks) {
      const id = attackKey(attack);
      if ((state.reportedAttacks[id]?.observedAt ?? -1) > attack.observedAt ||
          (!state.reportedAttacks[id] && (state.reportedAttackObservedAt[id] ?? -1) >= attack.observedAt) ||
          (state.observedCells[positionKey(attack.attackerPosition)] ?? -1) > attack.observedAt ||
          (state.observedCells[positionKey(attack.targetPosition)] ?? -1) > attack.observedAt) continue;
      state.reportedAttacks[id] = structuredClone(attack);
      state.reportedAttackObservedAt[id] = attack.observedAt;
    }
  }
  if (observations.length > 0) {
    const clearCount = observations.filter((cell) => cell.enemies.length === 0).length;
    const first = formatTime(observations[0].observedAt);
    const last = formatTime(observations[observations.length - 1].observedAt);
    const event: GameEvent = {
      id: nextId(state, "event"),
      time: state.time,
      audience: "player",
      kind: "route",
      text: `経路報告：${source}。${observations.length}地点を観測、うち${clearCount}地点は異常なし（敵影なし）。観測 ${first}〜${last} · 到着 ${formatTime(state.time)}。`,
    };
    state.replay.events.push(event);
    publishEvent(state, event);
    for (const cell of observations) {
      for (const observation of cell.enemies) discoveries.push({ observation, routeEvent: event });
    }
  }
}

function recordArrivedDiscoveries(state: GameState, discoveries: ArrivedDiscovery[]): void {
  if (state.mode !== "hard") return;
  const known = new Set(state.discoveredEnemyIds);
  discoveries.sort((a, b) => a.observation.observedAt - b.observation.observedAt);
  for (const { observation, routeEvent, scoutEvent, statusSource } of discoveries) {
    if (known.has(observation.unitId)) continue;
    known.add(observation.unitId);
    const reportEvent = routeEvent ?? scoutEvent;
    if (reportEvent) {
      (reportEvent.firstDiscoveries ??= []).push(observation.name);
      reportEvent.text += `初発見：${observation.name}。`;
    } else if (statusSource) {
      addEvent(state, `初発見：${observation.name}。発信元：${statusSource}。観測 ${formatTime(observation.observedAt)} · 到着 ${formatTime(state.time)}。`);
    }
  }
  state.discoveredEnemyIds = [...known];
}

function mergeRoute(
  target: Record<string, RouteCellObservation>,
  source: Record<string, RouteCellObservation> | undefined,
): void {
  for (const [key, cell] of Object.entries(source ?? {})) {
    if (!target[key] || target[key].observedAt <= cell.observedAt) target[key] = structuredClone(cell);
  }
}

function pathStep(
  battleId: BattleId,
  from: Position,
  to: Position,
  blocked: (position: Position) => boolean = () => false,
  adjacent = false,
): Position | null {
  const isGoal = (position: Position) => adjacent
    ? Math.abs(position.x - to.x) + Math.abs(position.y - to.y) === 1
    : samePosition(position, to);
  if (isGoal(from)) return null;
  const queue: Position[] = [from];
  const previous = new Map<string, Position | null>([[positionKey(from), null]]);
  const directions = [
    { x: 1, y: 0 },
    { x: -1, y: 0 },
    { x: 0, y: 1 },
    { x: 0, y: -1 },
  ];
  const center = { x: 9, y: 5 };
  const preferCenter = battleId === "crossroads-seven" &&
    (from.x - center.x) * (to.x - center.x) <= 0 &&
    (from.y - center.y) * (to.y - center.y) <= 0;

  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index];
    if (isGoal(current)) {
      let cursor = current;
      while (true) {
        const parent = previous.get(positionKey(cursor));
        if (!parent || samePosition(parent, from)) return cursor;
        cursor = parent;
      }
    }
    const steps = preferCenter
      ? [...directions].sort((a, b) =>
        Math.abs(current.x + a.x - center.x) + Math.abs(current.y + a.y - center.y) -
        Math.abs(current.x + b.x - center.x) - Math.abs(current.y + b.y - center.y))
      : directions;
    for (const direction of steps) {
      const next = { x: current.x + direction.x, y: current.y + direction.y };
      const key = positionKey(next);
      if (!isValidDestination(next, battleId) || blocked(next) || previous.has(key)) {
        continue;
      }
      previous.set(key, current);
      queue.push(next);
    }
  }

  return null;
}

function moveOneTile(
  battleId: BattleId,
  mover: { x: number; y: number; moveProgress: number },
  destination: Position,
  blocked?: (position: Position) => boolean,
  adjacent = false,
  occupied?: (position: Position) => boolean,
  fallbackBlocked?: (position: Position) => boolean,
): boolean {
  const step = pathStep(battleId, mover, destination, blocked, adjacent) ??
    (fallbackBlocked ? pathStep(battleId, mover, destination, fallbackBlocked, adjacent) : null);
  if (!step) {
    return adjacent
      ? Math.abs(mover.x - destination.x) + Math.abs(mover.y - destination.y) === 1
      : samePosition(mover, destination);
  }
  if (occupied?.(step)) return false;
  mover.moveProgress += 1;
  const cost = TERRAIN_COST[terrainFor(step, battleId)];
  if (mover.moveProgress < cost) return false;
  mover.x = step.x;
  mover.y = step.y;
  mover.moveProgress = 0;
  return adjacent
    ? Math.abs(mover.x - destination.x) + Math.abs(mover.y - destination.y) === 1
    : samePosition(mover, destination);
}

function reportUncertainty(
  state: GameState,
  unit: Unit,
  observedAt: number,
): EnemyObservation {
  const confidence = Math.max(35, Math.min(95, 92 - Math.floor(random(state) * 35)));
  const uncertainty = Math.ceil(unit.troops * (100 - confidence) / 100);
  const error = Math.floor(random(state) * (uncertainty + 1));
  const estimate = Math.max(0, unit.troops + (random(state) < 0.5 ? -error : error));
  const officer = getOfficer(state, unit.officerId);
  return {
    unitId: unit.id,
    name: unit.name,
    officerName: officer.name,
    officerTendency: getOfficerTendency(officer),
    x: unit.x,
    y: unit.y,
    estimatedTroops: estimate,
    observedAt,
    confidence,
    estimatedRange: [
      Math.max(0, estimate - uncertainty),
      estimate + uncertainty,
    ],
  };
}

function dispatchReport(
  state: GameState,
  scout: Scout,
  enemy: Unit,
): void {
  const observation = reportUncertainty(state, enemy, state.time);
  scout.returnReason ??= "enemy-found";
  state.messengers.push({
    id: nextId(state, "messenger"),
    faction: "player",
    x: scout.x,
    y: scout.y,
    destination: BATTLES[state.battleId].bases.player,
    moveProgress: 0,
    status: "traveling",
    purpose: "report",
    report: observation,
    scoutId: scout.id,
    scoutContext: {
      destination: { ...scout.target },
      position: { x: scout.x, y: scout.y },
      returnReason: scout.returnReason,
    },
    routeObservations: scout.routeObservations ? structuredClone(scout.routeObservations) : undefined,
  });
  scout.reportedUnitIds.push(enemy.id);
  scout.arrivalReport = undefined;
  // ハードでは報告到着まで斥候の動きが推測できるため、到着時の報告に統合する。
  addEvent(state, "斥候が報告を作成し、本陣へ伝令を送りました。", state.mode === "hard" ? "internal" : "player");
}

export function issueOrder(
  original: GameState,
  unitId: string,
  kind: OrderKind,
  target: Position,
  targetUnitId?: string,
  encounterPolicy: EncounterPolicy = "stop",
): GameState {
  return issueOrderForFaction(original, "player", unitId, kind, target, targetUnitId, encounterPolicy);
}

export function issueOrderForFaction(
  original: GameState,
  faction: FactionId,
  unitId: string,
  kind: OrderKind,
  target: Position,
  targetUnitId?: string,
  encounterPolicy: EncounterPolicy = "stop",
): GameState {
  if (!isValidDestination(target, original.battleId)) {
    throw new Error("その地点には命令を出せません。");
  }
  if (kind === "withdraw" && original.phase === "preparation") {
    throw new Error("開戦前は後退を命じられません。");
  }
  const state = cloneState(original);
  const unit = state.units.find(
    (candidate) => candidate.id === unitId && candidate.faction === faction && !candidate.isCommander,
  );
  if (!unit) {
    throw new Error(faction === "player" ? "対象の味方部隊が見つかりません。" : "対象の部隊が見つかりません。");
  }
  if (state.status !== "playing") return state;

  const order: Order = {
    id: nextId(state, "order"),
    kind,
    target: { ...target },
    issuer: faction,
    targetUnitId,
    // 後退は行き先も遭遇時行動も持たず、方角は伝令到着時に武将が決める。
    encounterPolicy: kind === "withdraw" ? undefined : encounterPolicy,
    issuedAt: state.time,
  };
  if (state.phase === "preparation") {
    // 開戦前の初期軍令は申し合わせ済みとして、伝令を介さず到達済みにする。
    const arrivedOrder: Order = kind === "wait" || kind === "defend"
      ? { ...order, target: { x: unit.x, y: unit.y } }
      : order;
    unit.order = arrivedOrder;
    unit.engagement = null;
    unit.moveProgress = 0;
    state.messengers.push({
      id: nextId(state, "messenger"),
      faction,
      x: unit.x,
      y: unit.y,
      destination: { x: unit.x, y: unit.y },
      moveProgress: 0,
      status: "arrived",
      purpose: "command",
      targetUnitId: unit.id,
      order: arrivedOrder,
    });
    addEvent(state, `${unit.name}へ初期軍令を申し合わせました。`, faction);
    return state;
  }
  const knownPosition = state.mode === "hard" && faction === "player"
    ? state.allyReports[unit.id] ?? unit
    : unit;
  const factionBase = BATTLES[state.battleId].bases[faction];
  state.messengers.push({
    id: nextId(state, "messenger"),
    faction,
    displayLegTiles: Math.abs(factionBase.x - knownPosition.x) + Math.abs(factionBase.y - knownPosition.y),
    x: factionBase.x,
    y: factionBase.y,
    destination: { x: unit.x, y: unit.y },
    moveProgress: 0,
    status: "traveling",
    purpose: "command",
    targetUnitId: unit.id,
    order,
  });
  addEvent(state, `伝令を${unit.name}へ派遣。命令は到着後に伝わります。`, faction);
  return state;
}

export const HARD_SCOUT_LIMIT = 2;

// 帰還前、または報告の伝令が本陣へ届く（捕獲で決着する）前の斥候が枠を占有する。
function activeScouts(state: GameState): Scout[] {
  return state.scouts.filter(
    (scout) =>
      !scout.completed ||
      state.messengers.some(
        (messenger) =>
          messenger.scoutId === scout.id && messenger.status === "traveling",
      ),
  );
}

export function dispatchScout(
  original: GameState,
  target: Position,
): GameState {
  if (!isValidDestination(target, original.battleId)) {
    throw new Error("斥候はその地点へ向かえません。");
  }
  if (original.phase === "preparation") {
    throw new Error("開戦前は斥候を派遣できません。開戦後に敵情を探ってください。");
  }
  const state = cloneState(original);
  if (state.status !== "playing") return state;
  if (state.mode === "hard") {
    const active = activeScouts(state);
    if (active.some((scout) => scout.target.x === target.x && scout.target.y === target.y)) {
      throw new Error("その地点へはすでに斥候が向かっています。別の地点を選んでください。");
    }
    if (active.length >= HARD_SCOUT_LIMIT) {
      throw new Error(`斥候は同時に${HARD_SCOUT_LIMIT}隊までです。報告が届くまで派遣できません。`);
    }
  }
  const scout: Scout = {
    id: nextId(state, "scout"),
    x: BATTLES[state.battleId].bases.player.x,
    y: BATTLES[state.battleId].bases.player.y,
    target: { ...target },
    moveProgress: 0,
    returning: false,
    completed: false,
    reportedUnitIds: [],
  };
  state.scouts.push(scout);
  const scoutLabel = state.mode === "hard" ? `（斥候第${state.scouts.length}隊）` : "";
  addEvent(state, `本陣から斥候を地点 (${target.x + 1}, ${target.y + 1}) へ派遣しました。${scoutLabel}`);
  return state;
}

function scoutSource(state: GameState, scoutId: string | undefined): string {
  const index = state.scouts.findIndex((scout) => scout.id === scoutId);
  return index < 0 ? "斥候（発信元不明）" : `斥候第${index + 1}隊`;
}

function moveScouts(state: GameState, discoveries: ArrivedDiscovery[]): void {
  for (const scout of state.scouts) {
    if (scout.completed) continue;
    const wasReturning = scout.returning;
    const home = BATTLES[state.battleId].bases.player;
    const destination = wasReturning ? home : scout.target;
    const arrived = moveOneTile(state.battleId, scout, destination);
    observeRoute(state, scout);
    for (const enemy of state.units) {
      if (
        enemy.faction === "enemy" &&
        enemy.troops > 0 &&
        !enemy.isCommander &&
        !scout.reportedUnitIds.includes(enemy.id) &&
        Math.abs(enemy.x - scout.x) + Math.abs(enemy.y - scout.y) <= 3
      ) {
        dispatchReport(state, scout, enemy);
        scout.returning = true;
      }
    }
    if (arrived && !wasReturning && !scout.returning) {
      scout.returnReason = "destination-reached";
      scout.arrivalReport = {
        kind: "clear",
        id: nextId(state, "report"),
        observedAt: state.time,
        arrivedAt: null,
        scoutContext: {
          destination: { ...scout.target },
          position: { x: scout.x, y: scout.y },
          returnReason: "destination-reached",
        },
      };
    }
    if (arrived && !wasReturning && (state.mode === "hard" || scout.arrivalReport)) {
      scout.returning = true;
    }
    if (arrived && scout.returning && ((state.mode !== "hard" && !scout.arrivalReport) || wasReturning)) {
      scout.completed = true;
      receiveRoute(state, scout.routeObservations, scoutSource(state, scout.id), discoveries);
      addEvent(state, "斥候が本陣へ帰還しました。");
      if (scout.arrivalReport) {
        const report = { ...scout.arrivalReport, arrivedAt: state.time };
        state.reports.push(report);
        addEvent(state, formatScoutReport(report));
      }
    }
  }
}

export const WITHDRAW_MORALE_COST = 10;
// 敵AIは慎重さがこの値以上で包囲2方向から後退を検討し、包囲が1方向増えるごとに基準が20下がる。
const ENEMY_WITHDRAW_CAUTION = 70;
// 敵AIが後退と再突入を繰り返して士気を失い続けないための間隔。プレイヤーの命令には適用しない。
const ENEMY_WITHDRAW_INTERVAL = 30;

const CARDINALS: readonly Position[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

function adjacentEnemies(state: GameState, faction: FactionId, position: Position): Unit[] {
  return state.units.filter((other) =>
    other.faction !== faction && other.troops > 0 &&
    Math.abs(other.x - position.x) + Math.abs(other.y - position.y) === 1);
}

function siegeDirections(enemies: readonly Unit[], position: Position): number {
  return new Set(enemies.map((enemy) => `${enemy.x - position.x},${enemy.y - position.y}`)).size;
}

// 包囲方向数の減少、隣接敵の少なさ、敵からの距離、本陣への近さの順に選び、同点だけ武将の個性で決める。
function chooseWithdrawalCell(state: GameState, unit: Unit): { cell: Position; directions: number } | null {
  const base = BATTLES[state.battleId].bases[unit.faction];
  const enemyBase = BATTLES[state.battleId].bases[unit.faction === "player" ? "enemy" : "player"];
  const officer = getOfficer(state, unit.officerId);
  const enemies = state.units.filter((other) => other.faction !== unit.faction && other.troops > 0);
  const distance = (a: Position, b: Position) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const candidates = CARDINALS
    .map((direction) => ({ x: unit.x + direction.x, y: unit.y + direction.y }))
    .filter((cell) => isValidDestination(cell, state.battleId) &&
      !state.units.some((other) => other.troops > 0 && samePosition(other, cell)))
    .map((cell) => {
      const adjacent = adjacentEnemies(state, unit.faction, cell);
      return {
        cell,
        directions: siegeDirections(adjacent, cell),
        adjacent: adjacent.length,
        enemyDistance: Math.min(...enemies.map((enemy) => distance(enemy, cell)), Number.POSITIVE_INFINITY),
        baseDistance: distance(base, cell),
      };
    });
  const cautious = officer.caution >= officer.aggression;
  candidates.sort((a, b) =>
    a.directions - b.directions ||
    a.adjacent - b.adjacent ||
    b.enemyDistance - a.enemyDistance ||
    a.baseDistance - b.baseDistance ||
    (cautious ? 0 : distance(a.cell, enemyBase) - distance(b.cell, enemyBase)));
  return candidates[0] ?? null;
}

// 交戦中の部隊を1マス後退させる。伝令到着時（プレイヤー命令）と敵AIの判断の両方から呼ぶ。
function beginWithdrawal(state: GameState, unit: Unit, order: Order, requireImprovement = false): boolean {
  const adjacent = adjacentEnemies(state, unit.faction, unit);
  const audience = unit.faction === "player" ? "player" : "internal";
  if (adjacent.length === 0) {
    addEvent(state, `${unit.name}は交戦しておらず、後退は行われませんでした。`, audience, undefined, unit);
    return false;
  }
  const choice = chooseWithdrawalCell(state, unit);
  if (!choice || (requireImprovement && choice.directions >= siegeDirections(adjacent, unit))) {
    if (!requireImprovement) {
      addEvent(state, `${unit.name}は後退できる場所がなく、その場に留まります。`, audience, undefined, unit);
      unit.order = { ...order, kind: "wait", target: { x: unit.x, y: unit.y }, encounterPolicy: undefined };
      unit.engagement = null;
      unit.moveProgress = 0;
    }
    return false;
  }
  unit.order = { ...order, kind: "withdraw", target: choice.cell, encounterPolicy: undefined };
  unit.engagement = null;
  unit.moveProgress = 0;
  unit.morale = Math.max(0, unit.morale - WITHDRAW_MORALE_COST);
  // プレイヤー部隊の値は getPlayerView 経由で後退を悟らせるため、敵AIの間隔管理用に敵だけへ記録する。
  if (unit.faction === "enemy") unit.lastWithdrawAt = state.time;
  addEvent(state, `${unit.name}は後退を開始しました。`, audience, undefined, unit);
  return true;
}

function finishWithdrawal(state: GameState, unit: Unit, text: string): void {
  addEvent(state, text, unit.faction === "player" ? "player" : "internal", undefined, unit);
  // 後退後に自律行動で再び突出しないよう、プレイヤーの部隊はその場で待機する。
  unit.order = unit.order?.issuer === "player"
    ? { ...unit.order, kind: "wait", target: { x: unit.x, y: unit.y }, encounterPolicy: undefined }
    : null;
  unit.moveProgress = 0;
}

function updateEnemyWithdrawals(state: GameState): void {
  for (const unit of state.units) {
    if (unit.faction !== "enemy" || unit.isCommander || unit.troops <= 0 || unit.order?.kind === "withdraw") continue;
    if (unit.lastWithdrawAt !== undefined && state.time - unit.lastWithdrawAt < ENEMY_WITHDRAW_INTERVAL) continue;
    const directions = siegeDirections(adjacentEnemies(state, unit.faction, unit), unit);
    if (directions < 2) continue;
    const officer = getOfficer(state, unit.officerId);
    if (
      officer.caution < Math.max(60, ENEMY_WITHDRAW_CAUTION - (directions - 2) * 20) ||
      officer.independence < 50
    ) continue;
    beginWithdrawal(state, unit, {
      id: nextId(state, "enemy-order"),
      kind: "withdraw",
      target: { x: unit.x, y: unit.y },
      issuer: "enemy",
      issuedAt: state.time,
    }, true);
  }
}

function moveMessengers(state: GameState, discoveries: ArrivedDiscovery[]): void {
  for (const [messengerIndex, messenger] of state.messengers.entries()) {
    if (messenger.status !== "traveling") continue;
    const intercepted = state.units.some(
      (unit) =>
        unit.faction !== messenger.faction &&
        unit.troops > 0 &&
        Math.abs(unit.x - messenger.x) + Math.abs(unit.y - messenger.y) <= 1,
    );
    const guaranteed = state.mode === "hard" && messenger.faction === "player";
    if (intercepted && !guaranteed && random(state) < 0.03) {
      messenger.status = "captured";
      addEvent(
        state,
        `${messenger.faction === "player" ? "味方" : "敵"}の${messenger.purpose === "report" ? "報告" : "命令"}伝令が地点 (${messenger.x + 1}, ${messenger.y + 1}) で捕獲されました。`,
        "internal",
      );
      if (messenger.faction === "player") {
        addEvent(state, "伝令との連絡が途絶えました。");
      }
      continue;
    }

    const arrived = moveOneTile(state.battleId, messenger, messenger.destination);
    if (messenger.faction === "player" && !messenger.periodic) observeRoute(state, messenger);
    if (!arrived) continue;

    if (messenger.purpose === "status") {
      messenger.status = "arrived";
      receiveStatusReport(state, messenger);
      const sourceUnit = state.units.find((unit) => unit.id === messenger.targetUnitId);
      const source = sourceUnit
        ? `${getOfficer(state, sourceUnit.officerId).name}（${sourceUnit.name}）の伝令`
        : "現況伝令（発信元不明）";
      for (const observation of messenger.observations ?? []) discoveries.push({ observation, statusSource: source });
      receiveRoute(state, messenger.routeObservations, source, discoveries);
      continue;
    }

    if (messenger.purpose === "report" && messenger.report) {
      receiveRoute(state, messenger.routeObservations, `${scoutSource(state, messenger.scoutId)}の伝令`, discoveries);
      const report: EnemyIntelligenceReport = {
        ...messenger.report,
        scoutContext: messenger.scoutContext,
        arrivedAt: state.time,
        id: nextId(state, "report"),
      };
      state.reports.push(report);
      receiveEnemyObservation(state, report);
      messenger.status = "arrived";
      const scoutEvent = addEvent(state, formatScoutReport(report));
      discoveries.push({ observation: report, scoutEvent });
      continue;
    }

    const unit = state.units.find(
      (candidate) => candidate.id === messenger.targetUnitId,
    );
    if (unit && unit.troops > 0 && messenger.order) {
      const superseded = state.messengers.slice(messengerIndex + 1).some((candidate) =>
        candidate.faction === messenger.faction &&
        candidate.purpose === "command" &&
        candidate.targetUnitId === unit.id &&
        candidate.order &&
        candidate.status === "arrived",
      );
      messenger.status = "arrived";
      if (isReportedUnit(state, unit) && messenger.routeObservations) {
        const box = outboxFor(state, unit.id);
        mergeRoute(box.routeObservations ??= {}, messenger.routeObservations);
      }
      if (superseded) continue;
      if (messenger.order.kind === "withdraw") {
        beginWithdrawal(state, unit, messenger.order);
        continue;
      }
      unit.order = messenger.order.kind === "wait" || messenger.order.kind === "defend"
        ? { ...messenger.order, target: { x: unit.x, y: unit.y } }
        : messenger.order;
      unit.engagement = null;
      unit.moveProgress = 0;
      addEvent(state, `${unit.name}に命令が到着しました。`, unit.faction, undefined, unit);
    } else if (unit && unit.troops <= 0 && messenger.order && isReportedUnit(state, unit)) {
      messenger.status = "arrived";
      messenger.deliveryFailed = true;
      if (messenger.routeObservations) {
        const box = outboxFor(state, unit.id);
        mergeRoute(box.routeObservations ??= {}, messenger.routeObservations);
      }
      addEvent(state, `${unit.name}は敗走しており、命令を届けられませんでした。`, "player", undefined, unit);
    } else {
      messenger.status = "captured";
      addEvent(state, "伝令が目的地に到着できませんでした。", messenger.faction);
    }
  }
}

function moveUnits(state: GameState): void {
  for (const unit of state.units) {
    if (unit.troops <= 0 || !unit.order) continue;
    const enemyBase = BATTLES[state.battleId].bases[unit.faction === "player" ? "enemy" : "player"];
    if ((unit.order.kind === "wait" || unit.order.kind === "defend") &&
        !unit.engagement && samePosition(unit, unit.order.target)) continue;
    if (unit.order.kind === "withdraw") {
      const destination = unit.order.target;
      if (state.units.some((other) => other.id !== unit.id && other.troops > 0 && samePosition(other, destination))) {
        finishWithdrawal(state, unit, `${unit.name}は後退先が塞がれ、その場に留まります。`);
        continue;
      }
    }
    const target = unit.engagement?.lastKnownPosition ?? unit.order.target;
    const occupied = (position: Position) =>
      state.units.some((other) =>
        other.id !== unit.id && other.troops > 0 && samePosition(other, position) &&
        !(other.isCommander && other.faction === unit.faction),
      );
    const enemyBlocked = (position: Position) =>
      (unit.order?.encounterPolicy === "avoid" && unit.localKnownEnemies.some((enemy) =>
        enemy.observedAt === state.time &&
        Math.abs(enemy.x - position.x) + Math.abs(enemy.y - position.y) <= 1,
      )) || unit.localKnownEnemies.some((enemy) =>
        enemy.observedAt === state.time && samePosition(enemy, position));
    const blocked = (position: Position) =>
      enemyBlocked(position) || state.units.some((other) =>
        other.id !== unit.id &&
        other.troops > 0 &&
        samePosition(other, position) &&
        other.faction === unit.faction &&
        !other.isCommander,
      );
    const arrived = moveOneTile(state.battleId, unit, target, blocked, unit.engagement !== null, occupied, enemyBlocked);
    updateLocalObservations(state);
    updateEncounters(state);
    if (arrived) {
      if (unit.order.kind === "withdraw") {
        finishWithdrawal(state, unit, `${unit.name}が1マス後退しました。`);
      } else if (!unit.engagement && unit.order.kind === "retreat") {
        addEvent(state, `${unit.name}が指定地点に到着しました。`, unit.faction, undefined, unit);
        unit.order = null;
      } else if (!unit.engagement && unit.order.kind === "move") {
        addEvent(state, `${unit.name}が指定地点に到着しました。`, unit.faction, undefined, unit);
        unit.order = { ...unit.order, kind: "wait", target: { x: unit.x, y: unit.y }, completed: true };
      } else if (
        !unit.engagement &&
        unit.order.kind === "attack" &&
        !samePosition(unit.order.target, enemyBase) &&
        !unit.localKnownEnemies.some((enemy) => enemy.observedAt === state.time)
      ) {
        addEvent(state, `${unit.name}が指定地点に到着し、待機します。`, unit.faction, undefined, unit);
        unit.order = { ...unit.order, kind: "wait", target: { x: unit.x, y: unit.y }, completed: true };
      }
    }
  }
}

function updateLocalObservations(state: GameState): void {
  for (const unit of state.units) {
    if (unit.troops <= 0) continue;
    unit.localKnownEnemies = unit.localKnownEnemies.filter(
      (observation) =>
        state.time - observation.observedAt <= 60 &&
        observation.observedAt !== state.time,
    );
    for (const enemy of state.units) {
      if (
        enemy.faction === unit.faction ||
        enemy.troops <= 0 ||
        Math.abs(enemy.x - unit.x) > 2 ||
        Math.abs(enemy.y - unit.y) > 2
      ) {
        continue;
      }
      const officer = getOfficer(state, enemy.officerId);
      const observation: EnemyObservation = {
        unitId: enemy.id,
        name: enemy.name,
        officerName: officer.name,
        officerTendency: getOfficerTendency(officer),
        x: enemy.x,
        y: enemy.y,
        estimatedTroops: enemy.troops,
        observedAt: state.time,
        confidence: 100,
        estimatedRange: [enemy.troops, enemy.troops],
      };
      unit.localKnownEnemies = [
        ...unit.localKnownEnemies.filter((item) => item.unitId !== enemy.id),
        observation,
      ];
      if (state.mode === "hard" && unit.faction === "player" && unit.isCommander &&
          !state.discoveredEnemyIds.includes(observation.unitId)) {
        state.discoveredEnemyIds.push(observation.unitId);
      }
    }
  }
}

function updateEncounters(state: GameState): void {
  const bases = BATTLES[state.battleId].bases;
  for (const unit of state.units) {
    if (unit.troops <= 0 || !unit.order) {
      unit.engagement = null;
      continue;
    }
    const visible = unit.localKnownEnemies
      .filter((enemy) => enemy.observedAt === state.time)
      .sort((a, b) =>
        Math.abs(a.x - unit.x) + Math.abs(a.y - unit.y) -
        Math.abs(b.x - unit.x) - Math.abs(b.y - unit.y) ||
        (a.unitId < b.unitId ? -1 : a.unitId > b.unitId ? 1 : 0),
      );
    const currentTarget = visible.find((enemy) => enemy.unitId === unit.engagement?.targetUnitId);
    if (unit.engagement && !currentTarget) unit.engagement = null;

    const policy = unit.order.encounterPolicy ?? (unit.order.kind === "move" ? "stop" : undefined);
    if (policy === "retreat" && visible.length > 0) {
      if (unit.order.kind !== "retreat" || !samePosition(unit.order.target, bases[unit.faction])) {
        unit.order = { ...unit.order, kind: "retreat", target: { ...bases[unit.faction] } };
        unit.moveProgress = 0;
        addEvent(state, `${unit.name}は敵を発見し、自陣へ撤退します。`, "internal");
      }
      unit.engagement = null;
      continue;
    }
    if (policy === "avoid" && visible.length > 0) {
      const enemyBase = bases[unit.faction === "player" ? "enemy" : "player"];
      if (unit.order.kind !== "move" || !samePosition(unit.order.target, enemyBase)) {
        unit.order = { ...unit.order, kind: "move", target: { ...enemyBase } };
        unit.moveProgress = 0;
        addEvent(state, `${unit.name}は敵を避け、敵本陣へ向かいます。`, "internal");
      }
      unit.engagement = null;
      continue;
    }
    if (policy === "stop") {
      if (visible.length > 0) {
        if (unit.order.kind !== "wait" && unit.order.kind !== "defend") {
          unit.order = { ...unit.order, kind: "wait", target: { x: unit.x, y: unit.y } };
          unit.moveProgress = 0;
          addEvent(state, `${unit.name}は敵を発見し、進軍を停止しました。`, "internal");
        }
      }
      unit.engagement = null;
      continue;
    }
    if (policy === "avoid" || policy === "retreat") {
      unit.engagement = null;
      continue;
    }
    if (policy !== "attack" && unit.order.kind !== "move" && unit.order.kind !== "attack") {
      unit.engagement = null;
      continue;
    }
    const target = currentTarget ?? visible.find((enemy) => enemy.unitId === unit.order?.targetUnitId) ?? visible[0];
    if (!target) continue;
    if (!unit.engagement) {
      unit.moveProgress = 0;
      addEvent(state, `${unit.name}が${target.name}を発見し、攻撃に向かいます。`, "internal");
    }
    unit.engagement = {
      targetUnitId: target.unitId,
      lastKnownPosition: { x: target.x, y: target.y },
    };
  }
}

function updateOfficerAutonomy(state: GameState): void {
  const bases = BATTLES[state.battleId].bases;
  for (const unit of state.units) {
    if (unit.troops <= 0 || unit.order || unit.isCommander) continue;
    const officer = getOfficer(state, unit.officerId);
    const retreatThreshold = 20 + Math.round(officer.caution / 10);
    if (
      unit.morale < retreatThreshold &&
      !samePosition(unit, bases[unit.faction])
    ) {
      unit.order = {
        id: nextId(state, "autonomy"),
        kind: "retreat",
        target: { ...bases[unit.faction] },
        issuer: "autonomy",
        issuedAt: state.time,
      };
      const reason = "士気の低下を受けて";
      addEvent(state, `${officer.name}（${unit.name}）は${reason}独自判断で後退を始めました。`, unit.faction,
        `${officer.name}、${reason}独自判断で後退！`, unit);
      continue;
    }
    const enemy = unit.localKnownEnemies
      .filter((observation) => state.time - observation.observedAt <= 10)
      .sort(
        (a, b) =>
          Math.abs(a.x - unit.x) +
          Math.abs(a.y - unit.y) -
          (Math.abs(b.x - unit.x) + Math.abs(b.y - unit.y)),
      )[0];
    if (!enemy) continue;
    const relativeStrength = unit.troops / enemy.estimatedTroops;
    const attackThreshold = 0.8 + officer.caution / 250 - officer.aggression / 500;
    if (
      relativeStrength < attackThreshold &&
      officer.caution >= 60 &&
      officer.independence >= 50 &&
      !samePosition(unit, bases[unit.faction])
    ) {
      unit.order = {
        id: nextId(state, "autonomy"),
        kind: "retreat",
        target: { ...bases[unit.faction] },
        issuer: "autonomy",
        issuedAt: state.time,
      };
      const reason = "敵の優勢を見て";
      addEvent(state, `${officer.name}（${unit.name}）は${reason}独自判断で後退を始めました。`, unit.faction,
        `${officer.name}、${reason}独自判断で後退！`, unit);
      continue;
    }
    if (officer.aggression < 70 || officer.independence < 40) continue;
    unit.order = {
      id: nextId(state, "autonomy"),
      kind: "attack",
      target: { x: enemy.x, y: enemy.y },
      issuer: "autonomy",
      targetUnitId: enemy.unitId,
      issuedAt: state.time,
    };
    addEvent(
      state,
      `${officer.name}（${unit.name}）は好機と見て独自に出撃しました。`,
      unit.faction,
      `${officer.name}、好機と見て独自判断で出撃！`,
      unit,
    );
  }
}

function updateEnemyCommander(state: GameState): void {
  if (state.time % 20 !== 0) return;
  const bases = BATTLES[state.battleId].bases;
  for (const unit of state.units) {
    if (unit.faction !== "enemy" || unit.troops <= 0 || unit.isCommander ||
        (unit.order && !unit.order.completed)) continue;
    const order: Order = {
      id: nextId(state, "enemy-order"),
      kind: "attack",
      target: { ...bases.player },
      issuer: "enemy",
      issuedAt: state.time,
    };
    state.messengers.push({
      id: nextId(state, "messenger"),
      faction: "enemy",
      x: bases.enemy.x,
      y: bases.enemy.y,
      destination: { x: unit.x, y: unit.y },
      moveProgress: 0,
      status: "traveling",
      purpose: "command",
      targetUnitId: unit.id,
      order,
    });
    addEvent(state, `敵軍が${unit.name}に自陣への攻撃命令を送りました。`, "internal");
  }
}

function resolveCombat(state: GameState): void {
  if (state.time % 5 !== 0) return;
  const attackers = state.units.filter((unit) => unit.troops > 0);
  const damageByUnit = new Map<string, number>();
  const engaged = new Set<string>();

  for (const unit of attackers) {
    const directions = new Set(attackers.filter((other) =>
      other.faction !== unit.faction &&
      Math.abs(other.x - unit.x) + Math.abs(other.y - unit.y) === 1,
    ).map((other) => `${other.x - unit.x},${other.y - unit.y}`)).size;
    if (directions !== unit.panicDirections && (directions >= 2 || unit.panicDirections >= 2)) {
      const factor = directions >= 4 ? 10 : directions === 3 ? 25 : directions === 2 ? 50 : 100;
      const text = directions >= 2
        ? `${unit.name}は${directions}方向の敵に囲まれ、攻撃力が${factor}%になりました。`
        : `${unit.name}の包囲が解け、攻撃力が回復しました。`;
      addEvent(state, text, "internal");
    }
    unit.panicDirections = directions;
  }

  for (const unit of attackers.filter((candidate) => candidate.faction === "player")) {
    for (const opponent of attackers.filter((candidate) => candidate.faction === "enemy")) {
      if (
        Math.abs(opponent.x - unit.x) + Math.abs(opponent.y - unit.y) <= 1 &&
        (state.time - unit.lastCombatAt > 5 || state.time - opponent.lastCombatAt > 5)
      ) {
        addEvent(state, `${unit.name}と${opponent.name}が地点 (${unit.x + 1}, ${unit.y + 1}) 付近で交戦。`, "internal");
      }
    }
  }

  for (const unit of attackers) {
    const opponent = attackers.find(
      (other) =>
        other.faction !== unit.faction &&
        Math.abs(other.x - unit.x) + Math.abs(other.y - unit.y) <= 1,
    );
    if (!opponent) continue;
    engaged.add(unit.id);
    engaged.add(opponent.id);
    if (unit.order?.kind === "withdraw") continue;
    const baseDamage = 8 + Math.floor(random(state) * 13);
    const attackerOfficer = getOfficer(state, unit.officerId);
    const defenderOfficer = getOfficer(state, opponent.officerId);
    const attackFactor =
      0.75 + attackerOfficer.martial / 200 + attackerOfficer.leadership / 400;
    const defenseFactor = 1 - defenderOfficer.leadership / 500;
    const panicFactor = unit.panicDirections >= 4 ? 0.1
      : unit.panicDirections === 3 ? 0.25
        : unit.panicDirections === 2 ? 0.5 : 1;
    damageByUnit.set(
      opponent.id,
      (damageByUnit.get(opponent.id) ?? 0) +
        Math.max(1, Math.floor(
          baseDamage * (unit.morale / 100) * attackFactor * defenseFactor * panicFactor,
        )),
    );
  }

  for (const unit of attackers) {
    const damage = damageByUnit.get(unit.id) ?? 0;
    if (unit.faction === "player") {
      const wasEngaged = state.engagedUnitIds.includes(unit.id);
      if (engaged.has(unit.id) && !wasEngaged) {
        addEvent(state, `${unit.name}が交戦を開始しました。`, "player", `${unit.name}、交戦開始！`, unit);
      } else if (!engaged.has(unit.id) && wasEngaged) {
        addEvent(state, `${unit.name}の交戦が終了しました。`, "player", undefined, unit);
      }
    } else if (unit.isCommander && engaged.has(unit.id) && !state.engagedUnitIds.includes(unit.id)) {
      addEvent(state, `${unit.name}との交戦が始まりました。`, "player", `${unit.name}と交戦開始！`);
    }
    const observers = unit.faction === "player" ? [] : attackers.filter((ally) => ally.faction === "player" &&
      ally.localKnownEnemies.some((o) => o.unitId === unit.id && o.observedAt === state.time));
    const seenByPlayer = unit.faction === "player" ? null : unit.isCommander || observers.length > 0;
    const reporter = unit.isCommander || observers.some((ally) => ally.isCommander)
      ? undefined
      : observers[0];
    if (damage > 0) {
      unit.troops = Math.max(0, unit.troops - damage);
      unit.morale = Math.max(0, unit.morale - Math.ceil(damage / 12));
      unit.fatigue = Math.min(100, unit.fatigue + 1);
      unit.lastCombatAt = state.time;
    } else if (unit.morale > 0 && !engaged.has(unit.id) && state.time - unit.lastCombatAt >= 15) {
      unit.morale = Math.min(100, unit.morale + 1);
      unit.fatigue = Math.max(0, unit.fatigue - 1);
    }
    if (unit.troops === 0 || unit.morale === 0) {
      const lostMorale = unit.troops > 0;
      unit.troops = 0;
      for (const observer of attackers) {
        const order = observer.order;
        if (
          observer.faction === unit.faction ||
          order?.kind !== "attack" ||
          (order.targetUnitId ?? observer.engagement?.targetUnitId) !== unit.id ||
          samePosition(order.target, BATTLES[state.battleId].bases[unit.faction]) ||
          !observer.localKnownEnemies.some((enemy) =>
            enemy.unitId === unit.id && enemy.observedAt === state.time)
        ) continue;
        observer.order = {
          ...order,
          kind: "wait",
          target: { x: observer.x, y: observer.y },
          completed: true,
        };
        observer.engagement = null;
        observer.moveProgress = 0;
        addEvent(state, `${unit.name}が戦場を離れ、${observer.name}はその場で待機します。`,
          observer.faction, undefined, observer);
      }
      const text = unit.isCommander
        ? `${unit.name}が討ち取られました。`
        : lostMorale ? `${unit.name}は士気を失い、潰走しました。` : `${unit.name}は潰走しました。`;
      if (unit.faction === "player") {
        addEvent(state, text, unit.faction, unit.isCommander ? `${unit.name}、討ち取られる！` : `${unit.name}、敗走！`, unit);
      } else {
        addEvent(state, text, unit.faction);
        if (seenByPlayer) {
          addEvent(state, unit.isCommander ? text : lostMorale ? `${unit.name}が敗走しました。` : `${unit.name}を撃破しました。`, "player",
            unit.isCommander ? `${unit.name}を撃破！` : lostMorale ? `${unit.name}、敗走！` : `${unit.name}を撃破！`, reporter);
        }
      }
      unit.order = null;
    }
  }
  state.engagedUnitIds = [...engaged].filter((id) => state.units.some((unit) => unit.id === id && unit.troops > 0));
}

function updateVictory(state: GameState): void {
  const { player: playerBase, enemy: enemyBase } = BATTLES[state.battleId].bases;
  const enemyAtPlayerBase = state.units.some(
    (unit) =>
      unit.faction === "enemy" &&
      unit.troops > 0 &&
      unit.x === playerBase.x &&
      unit.y === playerBase.y,
  );
  const playerAtPlayerBase = state.units.some(
    (unit) =>
      unit.faction === "player" &&
      unit.troops > 0 &&
      unit.x === playerBase.x &&
      unit.y === playerBase.y,
  );
  const enemyAtEnemyBase = state.units.some(
    (unit) =>
      unit.faction === "enemy" &&
      unit.troops > 0 &&
      unit.x === enemyBase.x &&
      unit.y === enemyBase.y,
  );
  const playerAtEnemyBase = state.units.some(
    (unit) =>
      unit.faction === "player" &&
      unit.troops > 0 &&
      unit.x === enemyBase.x &&
      unit.y === enemyBase.y,
  );
  if (enemyAtPlayerBase && !playerAtPlayerBase) {
    state.status = "player-lost";
    const occupiers = state.units
      .filter((unit) => unit.faction === "enemy" && unit.troops > 0 && samePosition(unit, playerBase))
      .map((unit) => unit.name)
      .join("・");
    state.replay.outcome = `${occupiers}が自陣を占領しました。`;
    addEvent(state, state.replay.outcome, "internal");
    addEvent(state, "自陣が占領されました。敗北です。");
    return;
  }
  if (playerAtEnemyBase && !enemyAtEnemyBase) {
    state.status = "player-won";
    const occupiers = state.units
      .filter((unit) => unit.faction === "player" && unit.troops > 0 && samePosition(unit, enemyBase))
      .map((unit) => unit.name)
      .join("・");
    state.replay.outcome = `${occupiers}が敵陣を占領しました。`;
    addEvent(state, state.replay.outcome, "internal");
    addEvent(state, "敵陣を占領しました。勝利です。");
    return;
  }
  if (isFieldForceExhausted(state.units)) {
    state.status = "draw";
    state.replay.outcome = "両軍とも野戦部隊が残っていないため、引き分けとなりました。";
    addEvent(state, state.replay.outcome, "internal");
    addEvent(state, "野戦部隊が残っていないため、引き分けです。");
  }
}

// 総大将を除く野戦部隊が両軍とも残っていない場合のみ true。総大将の兵力は見ない。
export function isFieldForceExhausted(units: readonly Pick<Unit, "faction" | "troops" | "isCommander">[]): boolean {
  const hasFieldUnit = (faction: Unit["faction"]) =>
    units.some((unit) => unit.faction === faction && !unit.isCommander && unit.troops > 0);
  return !hasFieldUnit("player") && !hasFieldUnit("enemy");
}

const BASE_APPROACH_RADIUS = 3;
const BASE_APPROACH_RELEASE_RADIUS = 5;

function updateBaseApproach(state: GameState): void {
  const base = BATTLES[state.battleId].bases.player;
  for (const enemy of state.units) {
    if (enemy.faction !== "enemy") continue;
    const distance = Math.abs(enemy.x - base.x) + Math.abs(enemy.y - base.y);
    const announced = state.approachingBaseIds.includes(enemy.id);
    if (enemy.troops <= 0 || distance > BASE_APPROACH_RELEASE_RADIUS) {
      if (announced) state.approachingBaseIds = state.approachingBaseIds.filter((id) => id !== enemy.id);
      continue;
    }
    if (announced || distance > BASE_APPROACH_RADIUS) continue;
    const seen = state.units.some((unit) => unit.faction === "player" && unit.troops > 0 &&
      (state.mode !== "hard" || unit.isCommander) &&
      unit.localKnownEnemies.some((o) => o.unitId === enemy.id && o.observedAt === state.time));
    if (!seen) continue;
    state.approachingBaseIds.push(enemy.id);
    addEvent(state, `${enemy.name}が本陣に接近しています。`, "player", `${enemy.name}、本陣に接近！`);
  }
}

export function startBattle(original: GameState): GameState {
  if (original.phase !== "preparation") return original;
  const state = cloneState(original);
  state.phase = "battle";
  refreshAllyReports(state);
  addEvent(state, "開戦しました。");
  return state;
}

export function tick(
  original: GameState,
  options: { enemyCommander?: boolean } = {},
): GameState {
  if (original.phase === "preparation") return original;
  const state = cloneState(original);
  if (state.status !== "playing") return state;
  state.time += 1;
  for (const [id, attack] of Object.entries(state.reportedAttacks)) {
    if (state.time - attack.observedAt >= REPORTED_ATTACK_MAX_AGE) delete state.reportedAttacks[id];
  }
  const discoveries: ArrivedDiscovery[] = [];
  moveScouts(state, discoveries);
  moveMessengers(state, discoveries);
  recordArrivedDiscoveries(state, discoveries);
  updateLocalObservations(state);
  updateEncounters(state);
  if (options.enemyCommander !== false) updateEnemyWithdrawals(state);
  moveUnits(state);
  updateLocalObservations(state);
  updateOfficerAutonomy(state);
  if (options.enemyCommander !== false) updateEnemyCommander(state);
  resolveCombat(state);
  updateLocalObservations(state);
  updateBaseApproach(state);
  queueSightingReports(state);
  queuePeriodicReports(state);
  flushUnitOutbox(state);
  updateVictory(state);
  state.replay.frames.push(replayFrame(state));
  return state;
}

function estimateTroops(unitId: string, troops: number, time: number): number {
  let hash = 2166136261;
  for (const char of `${unitId}:${Math.floor(time / 10)}`) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  }
  const error = (hash % 31 - 15) / 100;
  return Math.max(10, Math.round(troops * (1 + error) / 10) * 10);
}

export function getPlayerView(state: GameState): PlayerView {
  const visibleEnemies = new Map<string, Pick<EnemyObservation, "unitId" | "x" | "y">>();
  const visibleEnemyEstimates = new Map<string, Pick<EnemyObservation, "unitId" | "estimatedTroops">>();
  const hardBattle = state.mode === "hard" && state.phase === "battle";
  for (const unit of state.units) {
    if (unit.faction !== "player" || unit.troops <= 0) continue;
    if (hardBattle && !unit.isCommander) continue;
    for (const observation of unit.localKnownEnemies) {
      if (observation.observedAt !== state.time) continue;
      const { unitId, x, y } = observation;
      visibleEnemies.set(unitId, { unitId, x, y });
      visibleEnemyEstimates.set(unitId, {
        unitId,
        estimatedTroops: estimateTroops(unitId, observation.estimatedTroops, state.time),
      });
    }
  }
  const visibleEnemyIds = new Set(visibleEnemies.keys());
  const commanderIds = new Set(state.units.filter((unit) => unit.isCommander).map((unit) => unit.id));
  for (const id of commanderIds) visibleEnemyIds.add(id);
  const unitsById = new Map(state.units.map((unit) => [unit.id, unit]));
  const visibleAttacks = findAttackPairs(state.units).filter(({ attackerUnitId, targetUnitId }) => {
    const attacker = unitsById.get(attackerUnitId)!;
    const target = unitsById.get(targetUnitId)!;
    if (hardBattle && [attacker, target].some((unit) => unit.faction === "player" && !unit.isCommander)) {
      return false;
    }
    return (attacker.faction !== "enemy" || visibleEnemyIds.has(attackerUnitId)) &&
      (target.faction !== "enemy" || visibleEnemyIds.has(targetUnitId));
  });
  const latestPlayerCommandByUnit = new Map<string, string>();
  const latestArrivedPlayerCommandByUnit = new Map<string, string>();
  for (const messenger of state.messengers) {
    if (
      messenger.faction === "player" &&
      messenger.purpose === "command" &&
      messenger.targetUnitId &&
      messenger.order
    ) {
      latestPlayerCommandByUnit.set(messenger.targetUnitId, messenger.id);
      if (messenger.status === "arrived") {
        latestArrivedPlayerCommandByUnit.set(messenger.targetUnitId, messenger.order.id);
      }
    }
  }
  return {
    mode: state.mode,
    phase: state.phase,
    time: state.time,
    status: state.status,
    units: state.units
      .filter((unit) => unit.faction === "player" && !unit.isCommander)
      .map(({ localKnownEnemies: _localKnownEnemies, engagement: _engagement, panicDirections: _panicDirections, ...live }) => {
        const report = hardBattle ? state.allyReports[live.id] : undefined;
        const { order, ...unit } = report
          ? {
            ...live,
            x: report.x,
            y: report.y,
            troops: report.troops,
            morale: report.morale,
            fatigue: report.fatigue,
            moveProgress: report.moveProgress,
            lastCombatAt: report.lastCombatAt,
            order: report.order,
          }
          : live;
        const visibleAutonomyTargetId = order &&
          order.issuer === "autonomy" &&
          "targetUnitId" in order &&
          typeof order.targetUnitId === "string" &&
          visibleEnemies.has(order.targetUnitId)
          ? order.targetUnitId
          : undefined;
        return {
          ...structuredClone(unit),
          latestArrivedPlayerOrderId: report
            ? report.ackedOrderId
            : latestArrivedPlayerCommandByUnit.get(unit.id) ?? null,
          reportedAt: report?.reportedAt ?? null,
          activity: report?.activity ?? null,
          activityReportedAt: report ? state.allyStatusReportedAt[live.id] : null,
          order: order
            ? {
              id: order.id,
              kind: order.kind,
              target: structuredClone(order.target),
              issuer: order.issuer,
              issuedAt: order.issuedAt,
              encounterPolicy: order.encounterPolicy,
              ...(visibleAutonomyTargetId ? { targetUnitId: visibleAutonomyTargetId } : {}),
            }
            : null,
        };
      }),
    pendingOrders: state.messengers.flatMap((messenger) => {
      // ハードでは到達済みでも帰還報告が届くまで保留し、到達の事実を表示から読み取れないようにする。
      const delivered = hardBattle && messenger.status === "arrived" &&
        messenger.targetUnitId !== undefined && messenger.order !== undefined &&
        state.allyReports[messenger.targetUnitId]?.ackedOrderId !== messenger.order.id &&
        state.allyReports[messenger.targetUnitId]?.failedOrderId !== messenger.order.id;
      // ハードの見込みは発令時点で報告済みの位置までの往復距離と経過時間だけから求める。
      // 部隊の実位置や到達の有無に依存させず、到達前後で値が跳ばないようにする。
      const estimateSeconds = messenger.order && hardBattle && messenger.displayLegTiles !== undefined
        ? Math.max(1, messenger.displayLegTiles * 4 - (state.time - messenger.order.issuedAt))
        : Math.max(1, (Math.abs(messenger.x - messenger.destination.x) +
          Math.abs(messenger.y - messenger.destination.y)) * 2);
      return messenger.faction === "player" &&
      (messenger.status === "traveling" || delivered) &&
      messenger.purpose === "command" &&
      messenger.targetUnitId &&
      messenger.order &&
      latestPlayerCommandByUnit.get(messenger.targetUnitId) === messenger.id
        ? [{
          unitId: messenger.targetUnitId,
          order: {
            kind: messenger.order.kind,
            target: messenger.order.kind === "wait" || messenger.order.kind === "defend" || messenger.order.kind === "withdraw"
              ? null
              : structuredClone(messenger.order.target),
            issuedAt: messenger.order.issuedAt,
          },
          arrivalEstimateSeconds: estimateSeconds,
        }]
        : [];
    }),
    officers: state.officers
      .filter((officer) =>
        state.units.some(
          (unit) => unit.faction === "player" && !unit.isCommander && unit.officerId === officer.id,
        ),
      )
      .map((officer) => structuredClone(officer)),
    playerCommanderOfficer: structuredClone(getOfficer(
      state,
      state.units.find((unit) => unit.faction === "player" && unit.isCommander)?.officerId ?? "",
    )),
    visibleEnemyOfficers: [...visibleEnemies.keys()]
      .flatMap((unitId) => {
        const unit = unitsById.get(unitId);
        if (!unit) return [];
        const officer = getOfficer(state, unit.officerId);
        return [{
          unitId,
          officerName: officer.name,
          tendency: getOfficerTendency(officer),
        }];
      }),
    commanders: state.units
      .filter((unit) => unit.isCommander && unit.troops > 0)
      .map((unit): CommanderView => ({
        id: unit.id,
        name: unit.name,
        officerName: getOfficer(state, unit.officerId).name,
        faction: unit.faction,
        x: unit.x,
        y: unit.y,
        troops: unit.troops,
        maxTroops: unit.maxTroops,
      })),
    // ハードでは斥候の現在位置や引き返しが帰還報告の前に推測できてしまうため表示しない。
    scouts: hardBattle ? [] : state.scouts.map(
      ({ id, x, y, target, returning, completed }) => ({
        id,
        x,
        y,
        target: structuredClone(target),
        returning,
        completed,
      }),
    ),
    scoutDispatch: (() => {
      const active = activeScouts(state);
      const limited = state.mode === "hard";
      return {
        limited,
        max: limited ? HARD_SCOUT_LIMIT : null,
        active: active.length,
        remaining: limited ? Math.max(0, HARD_SCOUT_LIMIT - active.length) : null,
        occupiedTargets: limited ? active.map((scout) => ({ ...scout.target })) : [],
      };
    })(),
    messengers: state.messengers
      .filter((messenger) => !hardBattle && messenger.faction === "player" && messenger.status === "traveling")
      .map(({ id, x, y, purpose }) => ({ id, x, y, purpose })),
    reports: state.reports.map((report) => structuredClone(report)),
    knownEnemies: state.knownEnemies.player.map((enemy) =>
      structuredClone(enemy),
    ),
    visibleEnemies: [...visibleEnemies.values()].filter(({ unitId }) => !commanderIds.has(unitId)),
    visibleEnemyEstimates: [...visibleEnemyEstimates.values()].filter(({ unitId }) => !commanderIds.has(unitId)),
    visibleAttacks,
    reportedAttacks: hardBattle
      ? Object.values(state.reportedAttacks)
        .filter((attack) => state.time - attack.observedAt < REPORTED_ATTACK_MAX_AGE &&
          !visibleAttacks.some((visible) => attackKey(visible) === attackKey(attack)))
        .map((attack) => structuredClone(attack))
      : [],
    events: state.events
      .filter((event) => event.audience === "player" || event.audience === "both")
      .map(({ banner: _banner, ...event }) => structuredClone(event)),
    banners: state.events
      .filter((event) => event.banner && (event.audience === "player" || event.audience === "both"))
      .map((event) => ({ id: event.id, time: event.time, text: event.banner! })),
  };
}

export function isValidDestination(position: Position, battleId: BattleId = "river-three"): boolean {
  return inBounds(position) && Number.isFinite(TERRAIN_COST[terrainFor(position, battleId)]);
}
