import { describe, expect, it } from "vitest";
import { BATTLES, startPositions, terrainFor } from "./battles";
import { createInitialState, getPlayerView, startBattle, tick } from "./engine";
import {
  ENEMY_PATTERN_IDS,
  allocateByWeights,
  chooseEnemyPattern,
  computeFormationLimits,
  defaultFormation,
  enemyFormationFor,
  equalFormation,
  getFormationLimits,
  validateFormation,
} from "./formation";
import type { BattleId } from "./model";
import { getOfficerPool, officerAbility } from "./officerPool";

const BATTLE_IDS = Object.keys(BATTLES) as BattleId[];
const MAX_CORPS: Record<BattleId, number> = { "river-three": 6, "bridges-five": 10, "crossroads-seven": 14 };

describe("#95-1 軍団数・総兵力・配分の制約", () => {
  it.each(BATTLE_IDS)("#95-1 %s は2〜現行の2倍の軍団数を編成でき、総兵力が固定される", (id) => {
    const limits = getFormationLimits(id);
    expect(limits.minCorps).toBe(2);
    expect(limits.maxCorps).toBe(MAX_CORPS[id]);
    expect(limits.limitedByTroops).toBe(false);
    for (const corps of [limits.minCorps, limits.defaultCorps, limits.maxCorps]) {
      const troops = equalFormation(id, corps);
      expect(troops).toHaveLength(corps);
      expect(troops.reduce((a, b) => a + b, 0)).toBe(limits.totalTroops);
      expect(troops.every((t) => t % 100 === 0 && t >= 100)).toBe(true);
      expect(validateFormation(id, troops)).toBeNull();
    }
  });

  it("#95-1 100刻み違反・最小未満・合計不一致・軍団数範囲外を拒否する", () => {
    const id: BattleId = "river-three";
    expect(validateFormation(id, [750, 750, 0, 0, 0, 0])).not.toBeNull();
    expect(validateFormation(id, [1450, 50])).not.toBeNull();
    expect(validateFormation(id, [700, 700])).not.toBeNull();
    expect(validateFormation(id, [1500])).not.toBeNull();
    expect(validateFormation(id, [250, 250, 250, 250, 250, 250, 0])).not.toBeNull();
    expect(validateFormation(id, [1300, 200])).toBeNull();
    expect(() => createInitialState(1, id, "hard", "preparation", { player: [700, 700], enemy: [750, 750] })).toThrow();
  });

  it("#95-1 総兵力が足りず最大数まで編成できない場合は上限が下がり画面で判別できる", () => {
    expect(computeFormationLimits(800, 3).limitedByTroops).toBe(false);
    const tight = computeFormationLimits(500, 3);
    expect(tight.maxCorps).toBe(5);
    expect(tight.limitedByTroops).toBe(true);
  });

  it("#95-1 配分の端数は100兵単位で総兵力に一致する", () => {
    expect(allocateByWeights(1500, [7, 3])).toEqual([1000, 500]);
    expect(allocateByWeights(1500, [1, 1, 1, 1, 1, 1, 1].slice(0, 4)).reduce((a, b) => a + b, 0)).toBe(1500);
  });
});

describe("#95-2 武将プールは能力順で割り当てる", () => {
  it("#95-2 従来の武将は従来の能力値を保つ", () => {
    const stats = (faction: "player" | "enemy", i: number) => {
      const { martial, intelligence, leadership } = getOfficerPool(faction)[i].stats;
      return [martial, intelligence, leadership];
    };
    expect(stats("player", 1)).toEqual([57, 80, 88]);
    expect(stats("enemy", 0)).toEqual([74, 55, 69]);
    expect(stats("enemy", 1)).toEqual([62, 78, 82]);
    expect(stats("enemy", 2)).toEqual([69, 67, 73]);
    expect(stats("player", 6)).toEqual([73, 63, 76]);
  });

  it.each(["player", "enemy"] as const)("#95-2 %s のプールは能力値の降順で、軍団を増やすほど低い武将が加わる", (faction) => {
    const pool = getOfficerPool(faction);
    const abilities = pool.map((o) => officerAbility(o.stats));
    const legacy = abilities.slice(0, 7);
    const added = abilities.slice(7);
    expect([...added].sort((a, b) => b - a)).toEqual(added);
    expect(Math.max(...added)).toBeLessThan(Math.min(...legacy));
    expect(new Set(abilities).size).toBe(abilities.length);
    const small = createInitialState(1, "river-three", "easy", "preparation", { player: [1000, 500], enemy: [1000, 500] });
    const large = createInitialState(1, "river-three", "easy", "preparation", {
      player: equalFormation("river-three", 6),
      enemy: equalFormation("river-three", 6),
    });
    const names = (s: typeof small) => s.officers.filter((o) => o.id.startsWith(faction === "player" ? "p-officer-" : "e-officer-") && !o.id.endsWith("commander")).map((o) => o.name);
    expect(names(large).slice(0, 2).sort()).toEqual(names(small).sort());
    expect(names(large)).toHaveLength(6);
  });

  it("#95-2 武将ごとの兵力が編成どおりに部隊へ割り振られる", () => {
    const troops = [1100, 400];
    const state = createInitialState(1, "river-three", "easy", "preparation", { player: troops, enemy: [900, 600] });
    const player = state.units.filter((u) => u.faction === "player" && !u.isCommander);
    expect(player.map((u) => u.troops)).toEqual(troops);
  });
});

describe("#95-3 敵編成パターン", () => {
  it("#95-3 パターンは3〜4種で、各戦場で総兵力が一致し、様々な軍団数になる", () => {
    expect(ENEMY_PATTERN_IDS.length).toBeGreaterThanOrEqual(3);
    expect(ENEMY_PATTERN_IDS.length).toBeLessThanOrEqual(4);
    for (const id of BATTLE_IDS) {
      const counts = new Set<number>();
      for (const pattern of ENEMY_PATTERN_IDS) {
        const troops = enemyFormationFor(id, pattern);
        expect(troops.reduce((a, b) => a + b, 0)).toBe(BATTLES[id].totalTroops);
        expect(validateFormation(id, troops)).toBeNull();
        counts.add(troops.length);
      }
      expect(counts.size).toBeGreaterThan(1);
    }
  });

  it("#95-3 シードにより全パターンが選ばれ、同じシードでは同じ結果になる", () => {
    const chosen = new Set(Array.from({ length: 200 }, (_, seed) => chooseEnemyPattern(seed)));
    expect(chosen.size).toBe(ENEMY_PATTERN_IDS.length);
    expect(chooseEnemyPattern(42)).toBe(chooseEnemyPattern(42));
  });
});

describe("#95-4 ハードでの敵編成の情報分離", () => {
  const serialize = (pattern: (typeof ENEMY_PATTERN_IDS)[number], id: BattleId, seconds: number) => {
    let state = startBattle(createInitialState(20261130, id, "hard", "preparation", {
      player: defaultFormation(id),
      enemy: enemyFormationFor(id, pattern),
    }));
    for (let i = 0; i < seconds; i += 1) state = tick(state);
    return { state, view: getPlayerView(state) };
  };

  it.each(BATTLE_IDS)("#95-4 %s: 開戦直後は敵パターンが違ってもプレイヤーの見える情報は同一で、敵の総数・配分・武将が出ない", (id) => {
    const views = ENEMY_PATTERN_IDS.map((pattern) => JSON.stringify(serialize(pattern, id, 0).view));
    expect(new Set(views).size).toBe(1);
    const { view } = serialize("dispersed", id, 0);
    expect(view.knownEnemies).toHaveLength(0);
    expect(view.visibleEnemies).toHaveLength(0);
    expect(view.visibleEnemyOfficers).toHaveLength(0);
    const text = JSON.stringify(view);
    for (const faction of ["韓烈", "曹湛", "秦越"]) expect(text).not.toContain(faction);
    expect(view.units.filter((u) => u.faction === "enemy")).toHaveLength(0);
  });

  it("#95-4 未報告の敵軍団は一定時間経過後も既知状態・部隊一覧・戦況記録に現れない", () => {
    const { state, view } = serialize("dispersed", "crossroads-seven", 30);
    expect(view.units.every((u) => u.faction === "player")).toBe(true);
    const knownIds = new Set(view.knownEnemies.map((e) => e.unitId));
    for (const event of view.events) {
      for (const unit of state.units.filter((u) => u.faction === "enemy" && !knownIds.has(u.id))) {
        expect(event.text).not.toContain(unit.name);
      }
    }
    expect(view.knownEnemies.length).toBeLessThanOrEqual(state.units.filter((u) => u.faction === "enemy").length);
  });
});

describe("#95-5 初期配置の固定スロット", () => {
  it.each(BATTLE_IDS)("#95-5 %s のスロットは最大軍団数分あり、通行可能で重複せず、少数編成は中央寄りから使う", (id) => {
    for (const faction of ["player", "enemy"] as const) {
      const slots = BATTLES[id].slots[faction];
      expect(slots).toHaveLength(MAX_CORPS[id]);
      expect(new Set(slots.map((p) => `${p.x},${p.y}`)).size).toBe(slots.length);
      for (const p of slots) expect(terrainFor(p, id)).not.toBe("impassable");
      expect(startPositions(id, faction, 2)).toHaveLength(2);
    }
    const legacy = new Set(BATTLES[id].slots.player.slice(0, BATTLES[id].defaultCorps).map((p) => `${p.x},${p.y}`));
    for (const p of startPositions(id, "player", 2)) expect(legacy.has(`${p.x},${p.y}`)).toBe(true);
  });

  it("#95-5 同じ軍団数なら配置は常に同じで、軍団数を変えても既存スロットの座標は動かない", () => {
    const a = startPositions("bridges-five", "player", 4);
    const b = startPositions("bridges-five", "player", 4);
    expect(a).toEqual(b);
    const full = new Set(startPositions("bridges-five", "player", 10).map((p) => `${p.x},${p.y}`));
    for (const p of a) expect(full.has(`${p.x},${p.y}`)).toBe(true);
  });
});

describe("#95-6 おまかせ（均等配分）", () => {
  it.each(BATTLE_IDS)("#95-6 %s の既定編成は現行の軍団数・均等配分で、そのまま開戦できる", (id) => {
    const troops = defaultFormation(id);
    expect(troops).toHaveLength(BATTLES[id].defaultCorps);
    expect(new Set(troops).size).toBe(1);
    const state = createInitialState(1, id, "easy", "preparation");
    const legacy = createInitialState(1, id, "easy", "preparation", {
      player: troops,
      enemy: troops,
    });
    expect(legacy).toEqual(state);
    expect(startBattle(state).phase).toBe("battle");
  });
});
