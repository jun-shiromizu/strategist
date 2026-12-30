import type { FactionId, Officer } from "./model";

export interface OfficerTemplate {
  name: string;
  unitName: string;
  stats: Omit<Officer, "id" | "name">;
}

// 武将プールは能力値（武力＋知力＋統率）の高い順に並べる。軍団数nなら上位n人が加わる。
export function officerAbility(officer: Pick<Officer, "martial" | "intelligence" | "leadership">): number {
  return officer.martial + officer.intelligence + officer.leadership;
}

type Personality = Pick<Officer, "caution" | "aggression" | "loyalty" | "independence">;

const PLAYER_CORE: Array<[string, string, Omit<Officer, "id" | "name">]> = [
  ["夏侯明", "先鋒隊", { martial: 78, intelligence: 61, leadership: 72, caution: 24, aggression: 82, loyalty: 85, independence: 45 }],
  ["周文", "中軍", { martial: 55, intelligence: 70, leadership: 80, caution: 66, aggression: 43, loyalty: 92, independence: 25 }],
  ["陳季", "後軍", { martial: 65, intelligence: 72, leadership: 67, caution: 78, aggression: 35, loyalty: 78, independence: 58 }],
];
const ENEMY_CORE: Array<[string, string, Omit<Officer, "id" | "name">]> = [
  ["韓烈", "先鋒", { martial: 76, intelligence: 56, leadership: 70, caution: 30, aggression: 76, loyalty: 70, independence: 42 }],
  ["曹湛", "中軍", { martial: 60, intelligence: 70, leadership: 70, caution: 60, aggression: 50, loyalty: 82, independence: 28 }],
  ["秦越", "後軍", { martial: 62, intelligence: 64, leadership: 72, caution: 72, aggression: 38, loyalty: 76, independence: 60 }],
];
const PLAYER_EXTRA_NAMES = ["李仁", "王景", "趙安", "張季", "呂進", "蔡徳", "孫礼", "許靖", "杜恕", "馬忠", "賈逵"];
const ENEMY_EXTRA_NAMES = ["魏寧", "高武", "沈策", "鄧良", "袁達", "薛峻", "楊弘", "牛金", "閻忠", "管亥", "公孫範"];
const EXTRA_UNIT_NAMES = ["左翼隊", "右翼隊", "遊撃隊", "親衛隊", "別働隊", "後詰隊", "前衛隊", "旗本隊", "予備隊", "巡察隊", "護衛隊"];

// 追加の武将は総合値が1人ごとに3ずつ下がる。性格は軍団ごとに少しずつ変える。
function extraStats(index: number, baseTotal: number): Omit<Officer, "id" | "name"> {
  const spread = (index % 3 - 1) * 3;
  const martial = 66 - index + spread;
  const intelligence = 66 - index - spread;
  const leadership = baseTotal - 132 - index;
  const personality: Personality = {
    caution: 45 + (index * 8) % 40,
    aggression: 65 - (index * 6) % 36,
    loyalty: 85,
    independence: 35 + (index * 5) % 30,
  };
  return { martial, intelligence, leadership, ...personality };
}

function buildPool(
  core: Array<[string, string, Omit<Officer, "id" | "name">]>,
  extraNames: string[],
  baseTotal: number,
  unitPrefix: string,
): OfficerTemplate[] {
  return [
    ...core.map(([name, unitName, stats]) => ({ name, unitName: `${unitPrefix}${unitName}`, stats })),
    ...extraNames.map((name, index) => ({
      name,
      unitName: `${unitPrefix}${EXTRA_UNIT_NAMES[index]}`,
      stats: extraStats(index, baseTotal),
    })),
  ];
}

// 追加武将の先頭の総合値（200・195）は、中核武将の最後（204・198）より低い。
const POOLS: Record<FactionId, OfficerTemplate[]> = {
  player: buildPool(PLAYER_CORE, PLAYER_EXTRA_NAMES, 200, ""),
  enemy: buildPool(ENEMY_CORE, ENEMY_EXTRA_NAMES, 195, "敵"),
};

export function getOfficerPool(faction: FactionId): readonly OfficerTemplate[] {
  return POOLS[faction];
}
