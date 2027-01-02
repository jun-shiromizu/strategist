export const MAP_WIDTH = 20;
export const MAP_HEIGHT = 12;

export type BattleId = "river-three" | "bridges-five" | "crossroads-seven";
export type FactionId = "player" | "enemy";
export type Terrain = "plain" | "forest" | "hill" | "water" | "road" | "impassable";
export type OrderKind = "move" | "attack" | "defend" | "wait" | "retreat" | "withdraw";
export type EncounterPolicy = "stop" | "attack" | "avoid" | "retreat";
export type GameStatus = "playing" | "player-won" | "player-lost" | "draw";
export type GameMode = "easy" | "hard";
export type GamePhase = "preparation" | "battle";
export type UnitActivity = "moving" | "fighting" | "waiting" | "retreating" | "routed";

export interface Position {
  x: number;
  y: number;
}

export interface Order {
  id: string;
  kind: OrderKind;
  target: Position;
  issuer?: "player" | "autonomy" | "enemy";
  completed?: boolean;
  targetUnitId?: string;
  encounterPolicy?: EncounterPolicy;
  issuedAt: number;
}

export interface Officer {
  id: string;
  name: string;
  martial: number;
  intelligence: number;
  leadership: number;
  caution: number;
  aggression: number;
  loyalty: number;
  independence: number;
}

export interface Unit {
  id: string;
  faction: FactionId;
  officerId: string;
  name: string;
  x: number;
  y: number;
  troops: number;
  maxTroops: number;
  morale: number;
  fatigue: number;
  order: Order | null;
  engagement: { targetUnitId: string; lastKnownPosition: Position } | null;
  panicDirections: number;
  localKnownEnemies: EnemyObservation[];
  moveProgress: number;
  lastCombatAt: number;
  lastWithdrawAt?: number;
  isCommander?: boolean;
}

export interface CommanderView {
  id: string;
  name: string;
  officerName: string;
  faction: FactionId;
  x: number;
  y: number;
  troops: number;
  maxTroops: number;
}

export interface Scout {
  id: string;
  x: number;
  y: number;
  target: Position;
  moveProgress: number;
  returning: boolean;
  completed: boolean;
  reportedUnitIds: string[];
  returnReason?: ScoutReportContext["returnReason"];
  arrivalReport?: ClearScoutReport;
  routeObservations?: Record<string, RouteCellObservation>;
}

export interface EnemyObservation {
  unitId: string;
  name: string;
  officerName?: string;
  officerTendency?: string;
  x: number;
  y: number;
  estimatedTroops: number;
  observedAt: number;
  confidence: number;
  estimatedRange: [number, number];
}

export interface ScoutReportContext {
  destination: Position;
  position: Position;
  returnReason: "enemy-found" | "destination-reached";
}

export interface EnemyIntelligenceReport extends EnemyObservation {
  kind?: "enemy";
  id: string;
  arrivedAt: number | null;
  scoutContext?: ScoutReportContext;
}

export interface ClearScoutReport {
  kind: "clear";
  id: string;
  observedAt: number;
  arrivedAt: number | null;
  scoutContext: ScoutReportContext;
}

export type IntelligenceReport = EnemyIntelligenceReport | ClearScoutReport;

export interface Messenger {
  id: string;
  faction: FactionId;
  x: number;
  y: number;
  destination: Position;
  moveProgress: number;
  status: "traveling" | "arrived" | "captured";
  purpose: "command" | "report" | "status";
  targetUnitId?: string;
  order?: Order;
  deliveryFailed?: boolean;
  // ハードの命令一覧に出す見込みの基準。発令時点で報告済みの部隊位置までの距離で、実位置には依存しない。
  displayLegTiles?: number;
  report?: EnemyObservation;
  scoutId?: string;
  scoutContext?: ScoutReportContext;
  unitReport?: UnitReport;
  periodic?: boolean;
  observations?: EnemyObservation[];
  events?: PendingUnitEvent[];
  routeObservations?: Record<string, RouteCellObservation>;
}

export interface UnitReport {
  unitId: string;
  reportedAt: number;
  x: number;
  y: number;
  troops: number;
  morale: number;
  fatigue: number;
  moveProgress: number;
  lastCombatAt: number;
  activity: UnitActivity;
  order: Pick<Order, "id" | "kind" | "target" | "issuer" | "issuedAt" | "encounterPolicy"> | null;
  ackedOrderId: string | null;
  failedOrderId: string | null;
}

export interface PendingUnitEvent {
  text: string;
  banner?: string;
}

export interface GameEvent {
  id: string;
  time: number;
  text: string;
  audience: FactionId | "both" | "internal";
  banner?: string;
  kind?: "route";
  firstDiscoveries?: string[];
}

export interface BattleBanner {
  id: string;
  time: number;
  text: string;
}

export interface ReplayUnit extends Position {
  id: string;
  name: string;
  faction: FactionId;
  troops: number;
}

export interface AttackPair {
  attackerUnitId: string;
  targetUnitId: string;
}

export interface ObservedAttack extends AttackPair {
  attackerPosition: Position;
  targetPosition: Position;
  attackerFaction: FactionId;
  attackerName: string;
  targetName: string;
  observedAt: number;
}

export interface RouteCellObservation extends Position {
  observedAt: number;
  presentUnitIds: string[];
  enemies: EnemyObservation[];
  allies: Array<Pick<UnitReport, "unitId" | "reportedAt" | "x" | "y" | "troops" | "morale" | "fatigue" | "moveProgress" | "lastCombatAt">>;
  attacks: ObservedAttack[];
}

export interface ReplayFrame {
  time: number;
  units: ReplayUnit[];
  attacks: AttackPair[];
}

export interface BattleReplay {
  frames: ReplayFrame[];
  events: GameEvent[];
  outcome: string | null;
}

export interface GameState {
  battleId: BattleId;
  mode: GameMode;
  phase: GamePhase;
  time: number;
  rng: number;
  nextId: number;
  status: GameStatus;
  units: Unit[];
  officers: Officer[];
  scouts: Scout[];
  messengers: Messenger[];
  reports: IntelligenceReport[];
  knownEnemies: Record<FactionId, EnemyObservation[]>;
  allyReports: Record<string, UnitReport>;
  allyStatusReportedAt: Record<string, number>;
  nextPeriodicReportAt: Record<string, number>;
  observedCells: Record<string, number>;
  enemyObservedAt: Record<string, number>;
  discoveredEnemyIds: string[];
  reportedAttacks: Record<string, ObservedAttack>;
  reportedAttackObservedAt: Record<string, number>;
  unitOutbox: Record<string, {
    events: PendingUnitEvent[];
    observations: EnemyObservation[];
    routeObservations?: Record<string, RouteCellObservation>;
    periodic?: boolean;
  }>;
  sightingReportedAt: Record<string, number>;
  events: GameEvent[];
  approachingBaseIds: string[];
  engagedUnitIds: string[];
  replay: BattleReplay;
}

export interface ScoutDispatchView {
  limited: boolean;
  max: number | null;
  active: number;
  remaining: number | null;
  occupiedTargets: Position[];
}

export interface PlayerView {
  mode: GameMode;
  phase: GamePhase;
  time: number;
  status: GameStatus;
  units: Array<Omit<Unit, "order" | "localKnownEnemies" | "engagement" | "panicDirections"> & {
    order: Pick<Order, "id" | "kind" | "target" | "issuer" | "issuedAt" | "encounterPolicy" | "targetUnitId"> | null;
    latestArrivedPlayerOrderId: string | null;
    reportedAt: number | null;
    activity: UnitActivity | null;
    activityReportedAt: number | null;
  }>;
  pendingOrders: Array<{
    unitId: string;
    order: Pick<Order, "kind" | "issuedAt"> & { target: Position | null };
    arrivalEstimateSeconds: number | null;
  }>;
  officers: Officer[];
  playerCommanderOfficer: Officer;
  visibleEnemyOfficers: Array<{
    unitId: string;
    officerName: string;
    tendency: string;
  }>;
  commanders: CommanderView[];
  scouts: Array<Pick<Scout, "id" | "x" | "y" | "target" | "returning" | "completed">>;
  scoutDispatch: ScoutDispatchView;
  messengers: Array<Pick<Messenger, "id" | "x" | "y" | "purpose">>;
  reports: IntelligenceReport[];
  knownEnemies: EnemyObservation[];
  visibleEnemies: Array<Pick<EnemyObservation, "unitId" | "x" | "y">>;
  visibleEnemyEstimates: Array<Pick<EnemyObservation, "unitId" | "estimatedTroops">>;
  visibleAttacks: AttackPair[];
  reportedAttacks: ObservedAttack[];
  events: GameEvent[];
  banners: BattleBanner[];
}
