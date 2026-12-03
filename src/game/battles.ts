import { MAP_HEIGHT, MAP_WIDTH, type BattleId, type FactionId, type Position, type Terrain } from "./model";

interface Battle {
  id: BattleId;
  name: string;
  description: string;
  bases: Record<FactionId, Position>;
  starts: Record<FactionId, Position[]>;
}

export const BATTLES: Record<BattleId, Battle> = {
  "river-three": {
    id: "river-three",
    name: "河畔の戦い",
    description: "３人対３人・橋が一つの従来の戦場",
    bases: { player: { x: 1, y: 6 }, enemy: { x: 18, y: 6 } },
    starts: {
      player: [{ x: 3, y: 4 }, { x: 3, y: 6 }, { x: 3, y: 8 }],
      enemy: [{ x: 16, y: 4 }, { x: 16, y: 6 }, { x: 16, y: 8 }],
    },
  },
  "bridges-five": {
    id: "bridges-five",
    name: "双橋の戦い",
    description: "５人対５人・二つの橋を巡る戦場",
    bases: { player: { x: 1, y: 6 }, enemy: { x: 18, y: 6 } },
    starts: {
      player: [2, 4, 6, 8, 10].map((y) => ({ x: 3, y })),
      enemy: [2, 4, 6, 8, 10].map((y) => ({ x: 16, y })),
    },
  },
  "crossroads-seven": {
    id: "crossroads-seven",
    name: "田字路の戦い",
    description: "７人対７人・通路が交差する「田」型の戦場",
    bases: { player: { x: 1, y: 10 }, enemy: { x: 18, y: 1 } },
    starts: {
      player: [
        { x: 5, y: 10 }, { x: 4, y: 10 }, { x: 3, y: 10 }, { x: 2, y: 10 },
        { x: 1, y: 7 }, { x: 1, y: 8 }, { x: 1, y: 9 },
      ],
      enemy: [
        { x: 14, y: 1 }, { x: 15, y: 1 }, { x: 16, y: 1 }, { x: 17, y: 1 },
        { x: 18, y: 4 }, { x: 18, y: 3 }, { x: 18, y: 2 },
      ],
    },
  },
};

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
