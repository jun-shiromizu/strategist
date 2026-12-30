import { MAP_HEIGHT, MAP_WIDTH, type BattleId, type FactionId, type Position, type Terrain } from "./model";

interface Battle {
  id: BattleId;
  name: string;
  description: string;
  // 現行の軍団数。総兵力は軍団数×500で戦場ごとに固定する。
  defaultCorps: number;
  totalTroops: number;
  bases: Record<FactionId, Position>;
  // 軍団数の最大（現行の2倍）分の固定配置スロット。先頭defaultCorps個が従来の初期配置。
  slots: Record<FactionId, Position[]>;
  // 軍団数が少ないときに使うスロットの優先順（中央寄りから）。先頭defaultCorps個は従来の配置スロットだけ。
  slotPriority: number[];
}

const mirrorX = (position: Position): Position => ({ x: MAP_WIDTH - 1 - position.x, y: position.y });
const mirrorBoth = (position: Position): Position => ({ x: MAP_WIDTH - 1 - position.x, y: MAP_HEIGHT - 1 - position.y });

const RIVER_SLOTS: Position[] = [
  { x: 3, y: 4 }, { x: 3, y: 6 }, { x: 3, y: 8 }, { x: 3, y: 2 }, { x: 3, y: 10 }, { x: 4, y: 6 },
];
const BRIDGES_SLOTS: Position[] = [
  ...[2, 4, 6, 8, 10].map((y) => ({ x: 3, y })),
  ...[3, 5, 7, 9, 11].map((y) => ({ x: 4, y })),
];
const CROSSROADS_SLOTS: Position[] = [
  { x: 5, y: 10 }, { x: 4, y: 10 }, { x: 3, y: 10 }, { x: 2, y: 10 },
  { x: 1, y: 7 }, { x: 1, y: 8 }, { x: 1, y: 9 },
  { x: 6, y: 10 }, { x: 7, y: 10 }, { x: 1, y: 6 }, { x: 1, y: 5 },
  { x: 3, y: 11 }, { x: 4, y: 11 }, { x: 5, y: 11 },
];

export const BATTLES: Record<BattleId, Battle> = {
  "river-three": {
    id: "river-three",
    name: "河畔の戦い",
    description: "橋が一つの従来の戦場。味方は2〜6軍団を編成できます（総兵力1500）",
    defaultCorps: 3,
    totalTroops: 1500,
    bases: { player: { x: 1, y: 6 }, enemy: { x: 18, y: 6 } },
    slots: { player: RIVER_SLOTS, enemy: RIVER_SLOTS.map(mirrorX) },
    slotPriority: [1, 0, 2, 5, 3, 4],
  },
  "bridges-five": {
    id: "bridges-five",
    name: "双橋の戦い",
    description: "二つの橋を巡る戦場。味方は2〜10軍団を編成できます（総兵力2500）",
    defaultCorps: 5,
    totalTroops: 2500,
    bases: { player: { x: 1, y: 6 }, enemy: { x: 18, y: 6 } },
    slots: { player: BRIDGES_SLOTS, enemy: BRIDGES_SLOTS.map(mirrorX) },
    slotPriority: [2, 1, 3, 0, 4, 6, 7, 5, 8, 9],
  },
  "crossroads-seven": {
    id: "crossroads-seven",
    name: "田字路の戦い",
    description: "通路が交差する「田」型の戦場。味方は2〜14軍団を編成できます（総兵力3500）",
    defaultCorps: 7,
    totalTroops: 3500,
    bases: { player: { x: 1, y: 10 }, enemy: { x: 18, y: 1 } },
    slots: { player: CROSSROADS_SLOTS, enemy: CROSSROADS_SLOTS.map(mirrorBoth) },
    slotPriority: CROSSROADS_SLOTS.map((_, index) => index),
  },
};

// 軍団数に応じた初期配置。優先順の先頭から使うスロットを選び、固定の並び順で部隊へ割り当てる。
export function startPositions(battleId: BattleId, faction: FactionId, corps: number): Position[] {
  const battle = BATTLES[battleId];
  if (!Number.isInteger(corps) || corps < 1 || corps > battle.slots[faction].length) {
    throw new Error(`配置できない軍団数です: ${corps}`);
  }
  return battle.slotPriority
    .slice(0, corps)
    .sort((a, b) => a - b)
    .map((index) => ({ ...battle.slots[faction][index] }));
}

export function terrainFor(position: Position, battleId: BattleId = "river-three"): Terrain {
  const { x, y } = position;
  if (battleId === "crossroads-seven") {
    const horizontal = (y === 0 || y === 1 || y === 5 || y === 6 || y === 10 || y === 11) && x >= 0 && x < MAP_WIDTH;
    const vertical = (x === 0 || x === 1 || x === 9 || x === 10 || x === 18 || x === 19) && y >= 0 && y < MAP_HEIGHT;
    return horizontal || vertical ? "road" : "impassable";
  }
  if (battleId === "bridges-five") {
    if (x === 10 && y !== 3 && y !== 8) return "water";
    if ((y === 3 || y === 8) && x >= 2 && x <= 17) return "road";
    if ((y === 1 || y === 10) && x >= 5 && x <= 14) return "forest";
    if (x === 8 && y >= 4 && y <= 7) return "hill";
    return "plain";
  }
  if ((y === 2 || y === 9) && x >= 5 && x <= 14) return "forest";
  if (x === 9 && y >= 4 && y <= 7) return "hill";
  if (y === 6 && x >= 2 && x <= 17) return "road";
  if (x === 10 && y !== 6) return "water";
  return "plain";
}
