import { BATTLES } from "./battles";
import { createInitialState, dispatchScout, getPlayerView, issueOrderForFaction, tick } from "./engine";
import {
  ENEMY_PATTERN_IDS,
  ENEMY_PATTERN_LABELS,
  enemyFormationFor,
  equalFormation,
  getFormationLimits,
  type EnemyPatternId,
} from "./formation";
import type {
  BattleId,
  EncounterPolicy,
  EnemyObservation,
  FactionId,
  GameMode,
  GameState,
  OrderKind,
  Position,
} from "./model";

export const BALANCE_POLICIES = ["charge", "headquarters"] as const;
export type BalancePolicyId = (typeof BALANCE_POLICIES)[number];

export const DEFAULT_BALANCE_GAMES = 400;
const COMMAND_INTERVAL_SECONDS = 20;
const MAX_INTELLIGENCE_AGE_SECONDS = 60;

export interface PlayerKnownUnit {
  id: string;
  x: number;
  y: number;
  troops: number;
  morale: number;
  order: {
    kind: OrderKind;
    target: Position;
    targetUnitId?: string;
  } | null;
}

export interface PlayerKnownEnemy {
  unitId: string;
  x: number;
  y: number;
  observedAt: number;
  arrivedAt: number;
  source: "sighting" | "scout-report";
}

export interface PlayerKnownState {
  time: number;
  units: PlayerKnownUnit[];
  pendingOrders: Array<{ unitId: string; kind: OrderKind; target: Position; targetUnitId?: string }>;
  knownEnemies: PlayerKnownEnemy[];
  canScout: boolean;
  scoutsDispatched: number;
  ownBase: Position;
  enemyBase: Position;
}

// 編成の選択肢。味方（player陣営）は軍団数を指定した均等配分、敵は敵編成パターンで指定する。
export interface BalanceFormation {
  playerCorps: number;
  enemyPattern: EnemyPatternId;
}

export interface BalanceSettings {
  battleId: BattleId;
  mode: GameMode;
  maxDurationSeconds: number;
  seeds: number[];
  policies: BalancePolicyId[];
  // 省略時は従来の編成（現行の軍団数の均等配分どうし）だけを測る。
  formations?: BalanceFormation[];
}

export function formationKey(formation: BalanceFormation): string {
  return `${formation.playerCorps}:${formation.enemyPattern}`;
}

export function formationLabel(formation: BalanceFormation): string {
  return `味方${formation.playerCorps}軍団（均等）対 敵${ENEMY_PATTERN_LABELS[formation.enemyPattern]}`;
}

export function defaultBalanceFormation(battleId: BattleId): BalanceFormation {
  return { playerCorps: getFormationLimits(battleId).defaultCorps, enemyPattern: "even" };
}

export function parseBalanceFormation(text: string): BalanceFormation {
  const [corps, pattern, ...rest] = text.split(":");
  const playerCorps = Number(corps);
  if (rest.length > 0 || !Number.isInteger(playerCorps) || !ENEMY_PATTERN_IDS.includes(pattern as EnemyPatternId)) {
    throw new Error(`編成は「軍団数:敵パターン」（敵パターンは ${ENEMY_PATTERN_IDS.join("、")}）で指定してください: ${text}`);
  }
  return { playerCorps, enemyPattern: pattern as EnemyPatternId };
}

export interface BalanceGameResult {
  seed: number;
  mirror: boolean;
  playerPolicy: BalancePolicyId;
  enemyPolicy: BalancePolicyId;
  result: "player-won" | "player-lost" | "draw" | "timeout";
  durationSeconds: number;
  firstContactSeconds: number | null;
  scoutReportsReceived: number;
  formation: string;
}

export interface BalanceCounts {
  games: number;
  wins: number;
  losses: number;
  draws: number;
  timeouts: number;
  winRate: number;
  drawRate: number;
}

export interface BalanceMetrics {
  byFaction: Record<FactionId, BalanceCounts>;
  // 編成ごとの成績。編成は陣営（player＝味方の軍団数、enemy＝敵パターン）に付くため、player陣営の勝敗で集計する。
  byFormation: Record<string, BalanceCounts>;
  byPolicy: Record<BalancePolicyId, BalanceCounts & {
    byFaction: Record<FactionId, BalanceCounts>;
  }>;
  duration: {
    decidedGames: number;
    medianSeconds: number | null;
    p25Seconds: number | null;
    p75Seconds: number | null;
    minimumSeconds: number | null;
    maximumSeconds: number | null;
    longGames: number;
    longGameRate: number;
  };
  elapsedDuration: {
    medianSeconds: number | null;
    p25Seconds: number | null;
    p75Seconds: number | null;
    minimumSeconds: number | null;
    maximumSeconds: number | null;
  };
  firstContact: {
    medianSeconds: number | null;
    p25Seconds: number | null;
    p75Seconds: number | null;
    noContactGames: number;
  };
}

export interface BalanceResult {
  settings: BalanceSettings;
  games: BalanceGameResult[];
  metrics: BalanceMetrics;
  executionMilliseconds: number;
}

interface PlannedOrder {
  unitId: string;
  kind: OrderKind;
  target: Position;
  targetUnitId?: string;
  encounterPolicy: EncounterPolicy;
}

function clonePosition(position: Position): Position {
  return { x: position.x, y: position.y };
}

function mergeKnownEnemies(
  observations: PlayerKnownEnemy[],
): PlayerKnownEnemy[] {
  const latest = new Map<string, PlayerKnownEnemy>();
  for (const observation of observations) {
    const current = latest.get(observation.unitId);
    if (!current || current.observedAt <= observation.observedAt) {
      latest.set(observation.unitId, observation);
    }
  }
  return [...latest.values()];
}

function toKnownEnemy(
  observation: EnemyObservation,
  arrivedAt: number,
  source: PlayerKnownEnemy["source"],
): PlayerKnownEnemy {
  return {
    unitId: observation.unitId,
    x: observation.x,
    y: observation.y,
    observedAt: observation.observedAt,
    arrivedAt,
    source,
  };
}

export function getPlayerKnownState(state: GameState, faction: FactionId): PlayerKnownState {
  if (faction === "enemy" && state.mode !== "easy") {
    throw new Error("敵陣営のハードモード既知状態は未実装のため、計測できません。");
  }
  const bases = BATTLES[state.battleId].bases;
  if (faction === "player") {
    const view = getPlayerView(state);
    const playerCommandsById = new Map(
      state.messengers
        .filter((messenger) => messenger.faction === "player" && messenger.purpose === "command" && messenger.order)
        .map((messenger) => [messenger.order!.id, messenger.order!.targetUnitId]),
    );
    const latestPlayerCommands = new Map<string, (typeof state.messengers)[number]>();
    for (const messenger of state.messengers) {
      if (messenger.faction !== "player" || messenger.purpose !== "command" ||
          !messenger.targetUnitId || !messenger.order) continue;
      const current = latestPlayerCommands.get(messenger.targetUnitId);
      if (!current?.order || current.order.issuedAt <= messenger.order.issuedAt) {
        latestPlayerCommands.set(messenger.targetUnitId, messenger);
      }
    }
    const reports = new Map<string, number>();
    for (const report of view.reports) {
      if (report.kind !== "clear" && report.arrivedAt !== null) {
        reports.set(`${report.unitId}:${report.observedAt}`, report.arrivedAt);
      }
    }
    const knownEnemies = [
      ...view.knownEnemies.map((observation) =>
        toKnownEnemy(
          observation,
          reports.get(`${observation.unitId}:${observation.observedAt}`) ?? observation.observedAt,
          "scout-report",
        ),
      ),
      ...view.visibleEnemies.map((visible) => {
        const troops = view.visibleEnemyEstimates.find((estimate) => estimate.unitId === visible.unitId);
        return {
          unitId: visible.unitId,
          x: visible.x,
          y: visible.y,
          observedAt: view.time,
          arrivedAt: view.time,
          source: "sighting" as const,
          ...(troops ? { estimatedTroops: troops.estimatedTroops } : {}),
        };
      }),
    ];
    const playerUnits = view.units.map((unit) => {
      const targetUnitId = unit.order
        ? playerCommandsById.get(unit.order.id) ?? unit.order.targetUnitId
        : undefined;
      return {
        id: unit.id,
        x: unit.x,
        y: unit.y,
        troops: unit.troops,
        morale: unit.morale,
        order: unit.order
          ? {
            kind: unit.order.kind,
            target: clonePosition(unit.order.target),
            ...(targetUnitId ? { targetUnitId } : {}),
          }
          : null,
      };
    });
    return {
      time: view.time,
      units: playerUnits,
      pendingOrders: view.pendingOrders.flatMap((pending) =>
        pending.order.target
          ? (() => {
            const latest = latestPlayerCommands.get(pending.unitId);
            if (!latest?.order || latest.status !== "traveling" ||
                latest.order.issuedAt !== pending.order.issuedAt) return [];
            return [{
              unitId: pending.unitId,
              kind: pending.order.kind,
              target: clonePosition(pending.order.target),
              ...(latest.order.targetUnitId ? { targetUnitId: latest.order.targetUnitId } : {}),
            }];
          })()
          : [],
      ),
      knownEnemies: mergeKnownEnemies(knownEnemies),
      canScout: true,
      scoutsDispatched: view.scouts.length,
      ownBase: clonePosition(bases.player),
      enemyBase: clonePosition(bases.enemy),
    };
  }

  const ownUnits = state.units.filter((unit) => unit.faction === faction && unit.troops > 0);
  const ownFieldUnits = ownUnits.filter((unit) => !unit.isCommander);
  const commanderIds = new Set(state.units.filter((unit) => unit.isCommander).map((unit) => unit.id));
  const latestCommands = new Map<string, (typeof state.messengers)[number]>();
  for (const messenger of state.messengers) {
    if (messenger.faction !== faction || messenger.purpose !== "command" ||
        !messenger.targetUnitId || !messenger.order) continue;
    const current = latestCommands.get(messenger.targetUnitId);
    if (!current?.order || current.order.issuedAt <= messenger.order.issuedAt) {
      latestCommands.set(messenger.targetUnitId, messenger);
    }
  }
  const pendingOrders = [...latestCommands].flatMap(([unitId, messenger]) =>
    messenger.status === "traveling" && messenger.order
      ? [{
        unitId,
        kind: messenger.order.kind,
        target: clonePosition(messenger.order.target),
        ...(messenger.order.targetUnitId ? { targetUnitId: messenger.order.targetUnitId } : {}),
      }]
      : [],
  );
  const knownEnemies = [
    ...ownUnits.flatMap((unit) =>
      unit.localKnownEnemies
        .filter((observation) =>
          observation.observedAt === state.time && !commanderIds.has(observation.unitId),
        )
        .map((observation) =>
        toKnownEnemy(observation, observation.observedAt, "sighting"),
      ),
    ),
  ];
  return {
    time: state.time,
    units: ownFieldUnits.map((unit) => ({
      id: unit.id,
      x: unit.x,
      y: unit.y,
      troops: unit.troops,
      morale: unit.morale,
      order: unit.order
        ? {
          kind: unit.order.kind,
          target: clonePosition(unit.order.target),
          ...(unit.order.targetUnitId ? { targetUnitId: unit.order.targetUnitId } : {}),
        }
        : null,
    })),
    pendingOrders,
    knownEnemies: mergeKnownEnemies(knownEnemies),
    canScout: false,
    scoutsDispatched: 0,
    ownBase: clonePosition(bases.enemy),
    enemyBase: clonePosition(bases.player),
  };
}

export function planScoutTarget(known: PlayerKnownState): Position | null {
  if (!known.canScout || known.time !== 0 || known.scoutsDispatched > 0) return null;
  return {
    x: Math.floor((known.ownBase.x + known.enemyBase.x) / 2),
    y: Math.floor((known.ownBase.y + known.enemyBase.y) / 2),
  };
}

export function planOrders(
  policy: BalancePolicyId,
  known: PlayerKnownState,
): PlannedOrder[] {
  return known.units.flatMap((unit) => {
    if (unit.troops <= 0) return [];
    const pending = known.pendingOrders.find((order) => order.unitId === unit.id);
    const activeOrder = pending ?? unit.order;
    const freshEnemy = known.knownEnemies
      .filter((enemy) => known.time - enemy.observedAt <= MAX_INTELLIGENCE_AGE_SECONDS)
      .sort((a, b) =>
        Math.abs(a.x - unit.x) + Math.abs(a.y - unit.y) -
        (Math.abs(b.x - unit.x) + Math.abs(b.y - unit.y)),
      )[0];
    const useSighting = policy === "charge" && freshEnemy !== undefined;
    const target = useSighting ? { x: freshEnemy.x, y: freshEnemy.y } : known.enemyBase;
    const kind: OrderKind = useSighting ? "attack" : "move";
    const targetUnitId = useSighting ? freshEnemy.unitId : undefined;
    if (activeOrder &&
        activeOrder.kind === kind &&
        activeOrder.target.x === target.x &&
        activeOrder.target.y === target.y &&
        (activeOrder.targetUnitId ?? undefined) === targetUnitId) {
      return [];
    }
    return [{
      unitId: unit.id,
      kind,
      target,
      ...(targetUnitId ? { targetUnitId } : {}),
      encounterPolicy: "attack",
    }];
  });
}

function clearPresentationHistory(state: GameState): void {
  state.events = [];
  state.replay.frames = [];
  state.replay.events = [];
}

function hasContact(state: GameState): boolean {
  const living = state.units.filter((unit) => unit.troops > 0);
  return living.some((unit) => living.some((opponent) =>
    unit.faction !== opponent.faction &&
    Math.abs(unit.x - opponent.x) + Math.abs(unit.y - opponent.y) <= 1,
  ));
}

function executeOrders(
  state: GameState,
  faction: FactionId,
  policy: BalancePolicyId,
): GameState {
  const known = getPlayerKnownState(state, faction);
  const scoutTarget = planScoutTarget(known);
  if (scoutTarget) state = dispatchScout(state, scoutTarget);
  return planOrders(policy, known).reduce((current, order) =>
    issueOrderForFaction(
      current,
      faction,
      order.unitId,
      order.kind,
      order.target,
      order.targetUnitId,
      order.encounterPolicy,
    ), state);
}

export function runBalanceGame(
  seed: number,
  playerPolicy: BalancePolicyId,
  enemyPolicy: BalancePolicyId,
  settings: Pick<BalanceSettings, "battleId" | "mode" | "maxDurationSeconds">,
  mirror = false,
  formation: BalanceFormation = defaultBalanceFormation(settings.battleId),
): BalanceGameResult {
  let state = createInitialState(seed, settings.battleId, settings.mode, "battle", {
    player: equalFormation(settings.battleId, formation.playerCorps),
    enemy: enemyFormationFor(settings.battleId, formation.enemyPattern),
  });
  let firstContactSeconds: number | null = null;
  clearPresentationHistory(state);
  while (state.status === "playing" && state.time < settings.maxDurationSeconds) {
    if (state.time % COMMAND_INTERVAL_SECONDS === 0) {
      state = executeOrders(state, "player", playerPolicy);
      state = executeOrders(state, "enemy", enemyPolicy);
      clearPresentationHistory(state);
    }
    state = tick(state, { enemyCommander: false });
    if (firstContactSeconds === null && hasContact(state)) firstContactSeconds = state.time;
    clearPresentationHistory(state);
  }
  return {
    seed,
    mirror,
    playerPolicy,
    enemyPolicy,
    result: state.status === "playing" ? "timeout" : state.status,
    durationSeconds: state.time,
    firstContactSeconds,
    scoutReportsReceived: state.reports.filter((report) => report.kind !== "clear").length,
    formation: formationKey(formation),
  };
}

function emptyCounts(): BalanceCounts {
  return { games: 0, wins: 0, losses: 0, draws: 0, timeouts: 0, winRate: 0, drawRate: 0 };
}

function addCount(
  counts: BalanceCounts,
  result: BalanceGameResult["result"],
  faction: FactionId,
): void {
  counts.games += 1;
  if (result === "draw" || result === "timeout") {
    counts.draws += result === "draw" ? 1 : 0;
    counts.timeouts += result === "timeout" ? 1 : 0;
  } else if ((result === "player-won") === (faction === "player")) {
    counts.wins += 1;
  } else {
    counts.losses += 1;
  }
  counts.winRate = counts.games ? counts.wins / counts.games : 0;
  counts.drawRate = counts.games ? counts.draws / counts.games : 0;
}

function quantile(values: number[], fraction: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = (sorted.length - 1) * fraction;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower);
}

function summarize(
  games: BalanceGameResult[],
  policies: BalancePolicyId[],
  maxDurationSeconds: number,
): BalanceMetrics {
  const byFaction: Record<FactionId, BalanceCounts> = {
    player: emptyCounts(),
    enemy: emptyCounts(),
  };
  const byPolicy: BalanceMetrics["byPolicy"] = {
    charge: { ...emptyCounts(), byFaction: { player: emptyCounts(), enemy: emptyCounts() } },
    headquarters: { ...emptyCounts(), byFaction: { player: emptyCounts(), enemy: emptyCounts() } },
  };
  const byFormation: BalanceMetrics["byFormation"] = {};
  const durations = games
    .filter((game) => game.result !== "timeout")
    .map((game) => game.durationSeconds);
  const elapsedDurations = games.map((game) => game.durationSeconds);
  const durationRange = (values: number[]) => ({
    minimumSeconds: values.length ? Math.min(...values) : null,
    maximumSeconds: values.length ? Math.max(...values) : null,
  });
  const decidedRange = durationRange(durations);
  const elapsedRange = durationRange(elapsedDurations);
  const contacts = games.flatMap((game) =>
    game.firstContactSeconds === null ? [] : [game.firstContactSeconds],
  );
  for (const game of games) {
    addCount(byFormation[game.formation] ??= emptyCounts(), game.result, "player");
    const winnerFaction: FactionId | null = game.result === "player-won"
      ? "player"
      : game.result === "player-lost"
        ? "enemy"
        : null;
    for (const faction of ["player", "enemy"] as const) {
      const policy = faction === "player" ? game.playerPolicy : game.enemyPolicy;
      const counts = byPolicy[policy];
      addCount(byFaction[faction], game.result, faction);
      addCount(counts, winnerFaction === null
        ? game.result
        : winnerFaction === faction
          ? "player-won"
          : "player-lost", "player");
      addCount(counts.byFaction[faction], game.result, faction);
    }
  }
  return {
    byFaction,
    byFormation,
    byPolicy,
    duration: {
      decidedGames: durations.length,
      medianSeconds: quantile(durations, 0.5),
      p25Seconds: quantile(durations, 0.25),
      p75Seconds: quantile(durations, 0.75),
      ...decidedRange,
      longGames: games.filter((game) => game.durationSeconds >= maxDurationSeconds * 0.8).length,
      longGameRate: games.length
        ? games.filter((game) => game.durationSeconds >= maxDurationSeconds * 0.8).length / games.length
        : 0,
    },
    elapsedDuration: {
      medianSeconds: quantile(elapsedDurations, 0.5),
      p25Seconds: quantile(elapsedDurations, 0.25),
      p75Seconds: quantile(elapsedDurations, 0.75),
      ...elapsedRange,
    },
    firstContact: {
      medianSeconds: quantile(contacts, 0.5),
      p25Seconds: quantile(contacts, 0.25),
      p75Seconds: quantile(contacts, 0.75),
      noContactGames: games.length - contacts.length,
    },
  };
}

function policyMatchups(policies: BalancePolicyId[]): Array<[BalancePolicyId, BalancePolicyId]> {
  const matchups: Array<[BalancePolicyId, BalancePolicyId]> = [];
  for (let left = 0; left < policies.length; left += 1) {
    for (let right = left + 1; right < policies.length; right += 1) {
      matchups.push([policies[left], policies[right]]);
    }
  }
  return matchups;
}

export function runBalanceTournament(
  settings: BalanceSettings,
): BalanceResult {
  if (settings.mode !== "easy") {
    throw new Error("ヘッドレス計測は、両陣営で既知状態を対称に扱えるイージーモードのみ対応します。");
  }
  if (settings.maxDurationSeconds <= 0 || !Number.isSafeInteger(settings.maxDurationSeconds)) {
    throw new Error("対局時間の上限は正の整数で指定してください。");
  }
  if (settings.policies.length < 2 || new Set(settings.policies).size !== settings.policies.length) {
    throw new Error("方針は重複なしで2種類以上指定してください。");
  }
  if (settings.policies.some((policy) => !BALANCE_POLICIES.includes(policy))) {
    throw new Error(`方針は ${BALANCE_POLICIES.join("、")} から指定してください。`);
  }
  if (settings.seeds.length === 0 ||
      settings.seeds.some((seed) =>
        !Number.isSafeInteger(seed) || seed <= 0 || seed > 0xffff_ffff,
      ) ||
      new Set(settings.seeds).size !== settings.seeds.length) {
    throw new Error("シード集合は1〜4294967295の重複しない整数にしてください。");
  }
  const formations = settings.formations ?? [defaultBalanceFormation(settings.battleId)];
  if (formations.length === 0 || new Set(formations.map(formationKey)).size !== formations.length) {
    throw new Error("編成は重複なしで1種類以上指定してください。");
  }
  const limits = getFormationLimits(settings.battleId);
  for (const formation of formations) {
    if (!Number.isInteger(formation.playerCorps) ||
        formation.playerCorps < limits.minCorps || formation.playerCorps > limits.maxCorps) {
      throw new Error(`味方の軍団数は${limits.minCorps}〜${limits.maxCorps}で指定してください。`);
    }
    if (!ENEMY_PATTERN_IDS.includes(formation.enemyPattern)) {
      throw new Error(`敵パターンは ${ENEMY_PATTERN_IDS.join("、")} から指定してください。`);
    }
  }
  const games: BalanceGameResult[] = [];
  for (const formation of formations) {
    for (const seed of settings.seeds) {
      for (const [firstPolicy, secondPolicy] of policyMatchups(settings.policies)) {
        games.push(runBalanceGame(
          seed, firstPolicy, secondPolicy, settings, false, formation,
        ));
        games.push(runBalanceGame(
          seed, secondPolicy, firstPolicy, settings, true, formation,
        ));
      }
    }
  }
  return {
    settings: structuredClone(settings),
    games,
    metrics: summarize(games, settings.policies, settings.maxDurationSeconds),
    executionMilliseconds: 0,
  };
}

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function formatSpread(median: number | null, p25: number | null, p75: number | null): string {
  if (median === null || p25 === null || p75 === null) return "データなし";
  return `${median}秒（四分位範囲 ${p25}–${p75}秒）`;
}

function formatRange(minimum: number | null, maximum: number | null): string {
  if (minimum === null || maximum === null) return "データなし";
  return `${minimum}–${maximum}秒`;
}

export function renderBalanceSummary(result: BalanceResult): string {
  const { metrics, settings } = result;
  const scoutReportsReceived = result.games.reduce((total, game) => total + game.scoutReportsReceived, 0);
  const gamesWithScoutReports = result.games.filter((game) => game.scoutReportsReceived > 0).length;
  const policyNames: Record<BalancePolicyId, string> = {
    charge: "突撃型",
    headquarters: "本陣狙い型",
  };
  const policyRows = settings.policies.map((policy) => {
    const stats = metrics.byPolicy[policy];
    return `| ${policyNames[policy]} | ${stats.wins} | ${stats.losses} | ${stats.draws} | ${stats.timeouts} | ${percent(stats.winRate)} | ${percent(stats.drawRate)} | ${stats.byFaction.player.wins}/${stats.byFaction.player.games} | ${stats.byFaction.enemy.wins}/${stats.byFaction.enemy.games} |`;
  });
  const factionRows = (["player", "enemy"] as const).map((faction) => {
    const stats = metrics.byFaction[faction];
    return `| ${faction === "player" ? "先手（player）" : "後手（enemy）"} | ${stats.wins} | ${stats.losses} | ${stats.draws} | ${stats.timeouts} | ${percent(stats.winRate)} | ${percent(stats.drawRate)} |`;
  });
  const formationRows = Object.entries(metrics.byFormation).map(([key, stats]) => {
    const [corps, pattern] = key.split(":");
    const label = formationLabel({ playerCorps: Number(corps), enemyPattern: pattern as EnemyPatternId });
    return `| ${label} | ${stats.wins} | ${stats.losses} | ${stats.draws} | ${stats.timeouts} | ${percent(stats.winRate)} | ${percent(stats.drawRate)} |`;
  });
  return [
    "# ヘッドレス対局の基準線",
    "",
    `- 実行条件：${settings.battleId} / ${settings.mode} / ${settings.maxDurationSeconds}秒上限 / ${settings.seeds.length}シード / ${settings.policies.map((policy) => policyNames[policy]).join("・")}`,
    `- 対局数：${result.games.length}（各シード・各組合せで先後を入れ替え）`,
    `- 実行時間：${(result.executionMilliseconds / 1000).toFixed(2)}秒`,
    `- 長時間対局：${metrics.duration.longGames}/${result.games.length}（${percent(metrics.duration.longGameRate)}、上限の80%以上）`,
    `- 到着した斥候報告：${scoutReportsReceived}件（${gamesWithScoutReports}/${result.games.length}局で1件以上）`,
    "",
    "## 方針別成績",
    "",
    "| 方針 | 勝 | 敗 | 引分 | 時間切れ | 勝率 | 引分率 | player陣営の勝/局 | enemy陣営の勝/局 |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...policyRows,
    "",
    "時間切れは引分に含めず、別集計とする。勝率は勝ち数を全対局数で割った値。",
    "",
    "## 陣営別成績",
    "",
    "| 陣営 | 勝 | 敗 | 引分 | 時間切れ | 勝率 | 引分率 |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...factionRows,
    "",
    "## 編成別成績（player陣営）",
    "",
    "| 編成 | 勝 | 敗 | 引分 | 時間切れ | 勝率 | 引分率 |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...formationRows,
    "",
    "味方は軍団数を指定した均等配分、敵は敵編成パターンで指定する。両陣営は同じ方針で鏡像対局するため、編成の差は player 陣営の勝率に現れる。",
    "",
    "## 対局時間・初接触",
    "",
    `- 決着時間：${formatSpread(metrics.duration.medianSeconds, metrics.duration.p25Seconds, metrics.duration.p75Seconds)}（決着 ${metrics.duration.decidedGames}/${result.games.length}局、範囲 ${formatRange(metrics.duration.minimumSeconds, metrics.duration.maximumSeconds)}）`,
    `- 全局所要時間（時間切れを含む）：${formatSpread(metrics.elapsedDuration.medianSeconds, metrics.elapsedDuration.p25Seconds, metrics.elapsedDuration.p75Seconds)}（範囲 ${formatRange(metrics.elapsedDuration.minimumSeconds, metrics.elapsedDuration.maximumSeconds)}）`,
    `- 初接触：${formatSpread(metrics.firstContact.medianSeconds, metrics.firstContact.p25Seconds, metrics.firstContact.p75Seconds)}。接触なし ${metrics.firstContact.noContactGames}局`,
    "- 初接触は両陣営の存命ユニットが初めて隣接したゲーム内時刻とする。",
    "- 逆転頻度は、現行の戦況イベントに安定した定義がないため測定対象外。",
    "",
    "## 解釈",
    "",
    "これは固定した単純方針間の比較であり、ゲームの面白さや採用可否を自動判定するものではない。数値は同一シード集合の将来比較に使う基準線。",
    "",
  ].join("\n");
}
