import type { FactionId, Officer } from "./model";

export interface OfficerTemplate {
  name: string;
  unitName: string;
  stats: Omit<Officer, "id" | "name">;
}

// 軍団数nなら先頭n人が加わる。従来の武将（中核3人＋追加4人）は従来の能力値と順序を保ち、それ以降は能力値（武力＋知力＋統率）の高い順に並べる。
export function officerAbility(officer: Pick<Officer, "martial" | "intelligence" | "leadership">): number {
  return officer.martial + officer.intelligence + officer.leadership;
}

type Personality = Pick<Officer, "caution" | "aggression" | "loyalty" | "independence">;

const PLAYER_CORE: Array<[string, string, Omit<Officer, "id" | "name">]> = [
  ["夏侯明", "先鋒隊", { martial: 78, intelligence: 61, leadership: 72, caution: 24, aggression: 82, loyalty: 85, independence: 45 }],
  ["周文", "中軍", { martial: 57, intelligence: 80, leadership: 88, caution: 66, aggression: 43, loyalty: 92, independence: 25 }],
  ["陳季", "後軍", { martial: 65, intelligence: 72, leadership: 67, caution: 78, aggression: 35, loyalty: 78, independence: 58 }],
];
const ENEMY_CORE: Array<[string, string, Omit<Officer, "id" | "name">]> = [
  ["韓烈", "先鋒", { martial: 74, intelligence: 55, leadership: 69, caution: 30, aggression: 76, loyalty: 70, independence: 42 }],
  ["曹湛", "中軍", { martial: 62, intelligence: 78, leadership: 82, caution: 60, aggression: 50, loyalty: 82, independence: 28 }],
  ["秦越", "後軍", { martial: 69, intelligence: 67, leadership: 73, caution: 72, aggression: 38, loyalty: 76, independence: 60 }],
];
const PLAYER_EXTRA_NAMES = ["李仁", "王景", "趙安", "張季", "呂進", "蔡徳", "孫礼", "許靖", "杜恕", "馬忠", "賈逵"];
const ENEMY_EXTRA_NAMES = ["魏寧", "高武", "沈策", "鄧良", "袁達", "薛峻", "楊弘", "牛金", "閻忠", "管亥", "公孫範"];
const EXTRA_UNIT_NAMES = ["左翼隊", "右翼隊", "遊撃隊", "親衛隊", "別働隊", "後詰隊", "前衛隊", "旗本隊", "予備隊", "巡察隊", "護衛隊"];

const LEGACY_EXTRA_COUNT = 4;

// 従来の追加武将4人は従来の能力値を保つ。それ以降は総合値が195から1人ごとに3ずつ下がり、従来の全武将より低い。
function extraStats(index: number): Omit<Officer, "id" | "name"> {
  const spread = (index % 3 - 1) * 3;
  const added = index - LEGACY_EXTRA_COUNT;
  const martial = index < LEGACY_EXTRA_COUNT ? 64 + index * 3 : 64 - added + spread;
  const intelligence = index < LEGACY_EXTRA_COUNT ? 72 - index * 3 : 64 - added - spread;
  const leadership = index < LEGACY_EXTRA_COUNT ? 70 + index * 2 : 67 - added;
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
  unitPrefix: string,
): OfficerTemplate[] {
  return [
    ...core.map(([name, unitName, stats]) => ({ name, unitName: `${unitPrefix}${unitName}`, stats })),
    ...extraNames.map((name, index) => ({
      name,
      unitName: `${unitPrefix}${EXTRA_UNIT_NAMES[index]}`,
      stats: extraStats(index),
    })),
  ];
}

const POOLS: Record<FactionId, OfficerTemplate[]> = {
  player: buildPool(PLAYER_CORE, PLAYER_EXTRA_NAMES, ""),
  enemy: buildPool(ENEMY_CORE, ENEMY_EXTRA_NAMES, "敵"),
};

export function getOfficerPool(faction: FactionId): readonly OfficerTemplate[] {
  return POOLS[faction];
}
