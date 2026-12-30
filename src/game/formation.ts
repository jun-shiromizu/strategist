import { BATTLES } from "./battles";
import type { BattleId } from "./model";

export const TROOP_STEP = 100;
export const MIN_CORPS_TROOPS = 100;
export const MIN_CORPS = 2;

export interface FormationLimits {
  totalTroops: number;
  minCorps: number;
  defaultCorps: number;
  // 現行の2倍。総兵力と最小兵力の関係で届かない場合は maxCorps が下回る。
  idealMaxCorps: number;
  maxCorps: number;
  limitedByTroops: boolean;
}

export function computeFormationLimits(totalTroops: number, defaultCorps: number): FormationLimits {
  const idealMaxCorps = defaultCorps * 2;
  const affordable = Math.floor(totalTroops / MIN_CORPS_TROOPS);
  const maxCorps = Math.min(idealMaxCorps, affordable);
  return {
    totalTroops,
    minCorps: MIN_CORPS,
    defaultCorps,
    idealMaxCorps,
    maxCorps,
    limitedByTroops: maxCorps < idealMaxCorps,
  };
}

export function getFormationLimits(battleId: BattleId): FormationLimits {
  const battle = BATTLES[battleId];
  return computeFormationLimits(battle.totalTroops, battle.defaultCorps);
}

// 100兵を1単位として、各軍団に最低1単位を置いたうえで重みに比例して残りを配る。端数は重みの大きい順、同じなら前の軍団へ。
export function allocateByWeights(totalTroops: number, weights: number[]): number[] {
  const units = totalTroops / TROOP_STEP;
  const count = weights.length;
  if (!Number.isInteger(units) || count < 1 || units < count) {
    throw new Error("兵力を配分できません。");
  }
  const spare = units - count;
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  const shares = weights.map((weight) => (spare * weight) / weightSum);
  const result = shares.map((share) => Math.floor(share));
  let rest = spare - result.reduce((sum, value) => sum + value, 0);
  const order = shares
    .map((share, index) => ({ index, fraction: share - Math.floor(share) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (const { index } of order) {
    if (rest <= 0) break;
    result[index] += 1;
    rest -= 1;
  }
  return result.map((value) => (value + 1) * TROOP_STEP);
}

export function equalFormation(battleId: BattleId, corps: number): number[] {
  const limits = getFormationLimits(battleId);
  if (!Number.isInteger(corps) || corps < limits.minCorps || corps > limits.maxCorps) {
    throw new Error(`軍団数は${limits.minCorps}〜${limits.maxCorps}で指定してください。`);
  }
  return allocateByWeights(limits.totalTroops, Array.from({ length: corps }, () => 1));
}

export function defaultFormation(battleId: BattleId): number[] {
  return equalFormation(battleId, getFormationLimits(battleId).defaultCorps);
}

// 兵力の配列は軍団ごと。添字は武将プールの能力順（0が最上位）に対応する。
export function validateFormation(battleId: BattleId, troops: readonly number[]): string | null {
  const limits = getFormationLimits(battleId);
  if (troops.length < limits.minCorps || troops.length > limits.maxCorps) {
    return `軍団数は${limits.minCorps}〜${limits.maxCorps}にしてください。`;
  }
  if (troops.some((value) => !Number.isInteger(value) || value % TROOP_STEP !== 0)) {
    return `兵力は${TROOP_STEP}単位で指定してください。`;
  }
  if (troops.some((value) => value < MIN_CORPS_TROOPS)) {
    return `1軍団あたり最小${MIN_CORPS_TROOPS}兵が必要です。`;
  }
  const total = troops.reduce((sum, value) => sum + value, 0);
  if (total !== limits.totalTroops) {
    return `兵力の合計を${limits.totalTroops}にしてください（現在${total}）。`;
  }
  return null;
}

export const ENEMY_PATTERN_IDS = ["concentrated", "even", "dispersed", "mixed"] as const;
export type EnemyPatternId = (typeof ENEMY_PATTERN_IDS)[number];

export const ENEMY_PATTERN_LABELS: Record<EnemyPatternId, string> = {
  concentrated: "集中型",
  even: "均等型",
  dispersed: "分散型",
  mixed: "混合型",
};

export function enemyFormationFor(battleId: BattleId, pattern: EnemyPatternId): number[] {
  const limits = getFormationLimits(battleId);
  const equal = (count: number) => Array.from({ length: count }, () => 1);
  switch (pattern) {
    case "concentrated":
      return allocateByWeights(limits.totalTroops, [7, 3]);
    case "even":
      return allocateByWeights(limits.totalTroops, equal(limits.defaultCorps));
    case "dispersed":
      return allocateByWeights(limits.totalTroops, equal(limits.maxCorps));
    case "mixed": {
      const count = Math.min(limits.maxCorps, Math.round(limits.defaultCorps * 1.5));
      return allocateByWeights(limits.totalTroops, [2, ...equal(count - 1)]);
    }
  }
}

// 敵編成パターンの選択。シードだけから決まり、ゲームの乱数列は消費しない。
export function chooseEnemyPattern(seed: number): EnemyPatternId {
  let hash = (seed ^ 0x9e3779b9) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b) >>> 0;
  hash = (hash ^ (hash >>> 16)) >>> 0;
  return ENEMY_PATTERN_IDS[hash % ENEMY_PATTERN_IDS.length];
}
