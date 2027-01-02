import { describe, expect, it } from "vitest";
import { createInitialState, getPlayerView, issueOrder, startBattle, tick, WITHDRAW_MORALE_COST } from "./engine";
import type { GameMode, GameState } from "./model";

const WITHDRAW_TEXT = /後退を開始|1マス後退|後退は行われ|後退できる場所/;
const HOLD = (id: string, x: number, y: number) => ({ id, kind: "wait" as const, target: { x, y }, issuedAt: 0 });

// p1 (5,4) を東(6,4)・南(5,5)・北の奥(5,2)の敵が囲む。西(4,4)が最も包囲が少ない。
function engagedBattle(mode: GameMode = "easy"): GameState {
  const state = startBattle(createInitialState(123456789, "river-three", mode, "preparation"));
  for (const unit of state.units) {
    if (!unit.isCommander && unit.id !== "p1") unit.troops = 0;
  }
  Object.assign(state.units.find((unit) => unit.id === "p1")!, { x: 5, y: 4 });
  const enemies = state.units.filter((unit) => unit.faction === "enemy" && !unit.isCommander);
  [[6, 4], [5, 5], [5, 2]].forEach(([x, y], index) => {
    Object.assign(enemies[index], { x, y, troops: 500, order: HOLD(`hold-${index}`, x, y) });
  });
  return state;
}

function unit(state: GameState, id = "p1") {
  return state.units.find((candidate) => candidate.id === id)!;
}

function deliverWithdraw(state: GameState): GameState {
  const ordered = issueOrder(state, "p1", "withdraw", unit(state));
  const messenger = ordered.messengers.at(-1)!;
  Object.assign(messenger, { x: unit(ordered).x, y: unit(ordered).y });
  return ordered;
}

function advance(state: GameState, seconds: number): GameState {
  let current = state;
  for (let index = 0; index < seconds; index += 1) current = tick(current);
  return current;
}

describe("戦闘中の1マス後退", () => {
  it.each(["easy", "hard"] as const)("#99-1 %s: 交戦中に後退を命じると包囲が最も少ないマスへ1マス下がる", (mode) => {
    let state = deliverWithdraw(engagedBattle(mode));
    state = tick(state);
    expect(unit(state).order).toMatchObject({ kind: "withdraw", target: { x: 4, y: 4 } });
    state = advance(state, 6);
    expect(unit(state)).toMatchObject({ x: 4, y: 4 });
    expect(unit(state).order?.kind).toBe("wait");
  });

  it("#99-1 後退を繰り返しても拒否されない（クールダウンなし）", () => {
    let state = deliverWithdraw(engagedBattle());
    state = advance(state, 8);
    Object.assign(unit(state, state.units.find((u) => u.faction === "enemy" && u.troops > 0)!.id), { x: 3, y: 4 });
    state = deliverWithdraw(state);
    state = tick(state);
    expect(unit(state).order?.kind).toBe("withdraw");
  });

  it("#99-2 後退で士気が下がり、移動中は攻撃できない", () => {
    const before = engagedBattle();
    const morale = unit(before).morale;
    before.time = 4;
    let state = tick(deliverWithdraw(before));
    // 到着と同じ秒に戦闘判定があっても、後退中の部隊は与ダメージがない。
    expect(unit(state).morale).toBeLessThanOrEqual(morale - WITHDRAW_MORALE_COST);
    expect(state.units.filter((u) => u.faction === "enemy" && !u.isCommander).map((u) => u.troops)).toEqual([500, 500, 500]);
    expect(unit(state).troops).toBeLessThan(unit(before).troops);

    const control = engagedBattle();
    control.time = 4;
    state = tick(control);
    expect(state.units.filter((u) => u.faction === "enemy" && !u.isCommander).some((u) => u.troops < 500)).toBe(true);
  });

  it("#99-3 伝令到着時に交戦していなければ不発で、その旨を報告する", () => {
    const base = engagedBattle();
    for (const enemy of base.units.filter((u) => u.faction === "enemy" && !u.isCommander)) enemy.x += 8;
    const before = unit(base);
    const state = tick(deliverWithdraw(base));
    expect(unit(state)).toMatchObject({ x: before.x, y: before.y, morale: before.morale, order: before.order });
    expect(getPlayerView(state).events.some((event) => event.text.includes("交戦しておらず、後退は行われませんでした"))).toBe(true);
  });

  it("#99-4 後退先がなければその場に留まり、その旨を報告する", () => {
    const base = engagedBattle();
    unit(base).order = HOLD("hold-p1", 5, 4);
    Object.assign(unit(base, "p2"), { x: 4, y: 4, troops: 300 });
    Object.assign(base.units.filter((u) => u.faction === "enemy" && !u.isCommander)[2], { x: 5, y: 3 });
    const state = tick(deliverWithdraw(base));
    expect(unit(state)).toMatchObject({ x: 5, y: 4, order: { kind: "wait" } });
    expect(getPlayerView(state).events.some((event) => event.text.includes("後退できる場所がなく、その場に留まります"))).toBe(true);
  });

  it("#99-5 ハードでは後退の事実と新位置が報告到着前に既知状態へ現れない", () => {
    let state = deliverWithdraw(engagedBattle("hard"));
    const knownBefore = getPlayerView(state).units.find((u) => u.id === "p1")!;
    let moved = false;
    for (let index = 0; index < 60; index += 1) {
      state = tick(state);
      // 開始と完了の報告は別の伝令が運ぶため、どちらかが届いた時点で検証を打ち切る。
      if (state.messengers.some((m) => m.purpose === "status" && m.targetUnitId === "p1" &&
        m.status === "arrived" && m.events?.some((event) => WITHDRAW_TEXT.test(event.text)))) break;
      const view = getPlayerView(state);
      if (unit(state).x === 4 && unit(state).y === 4) moved = true;
      expect(view.events.filter((event) => WITHDRAW_TEXT.test(event.text)).map((event) => event.text)).toEqual([]);
      expect(view.units.find((u) => u.id === "p1")).toMatchObject({ x: knownBefore.x, y: knownBefore.y });
      expect(view.pendingOrders.every((order) => order.order.target === null)).toBe(true);
    }
    expect(moved).toBe(true);
    state = advance(state, 30);
    const view = getPlayerView(state);
    expect(view.events.some((event) => event.text.includes("後退を開始しました"))).toBe(true);
    expect(view.events.some((event) => event.text.includes("1マス後退しました"))).toBe(true);
    expect(view.units.find((u) => u.id === "p1")).toMatchObject({ x: 4, y: 4 });
  });

  it("#99-6 敵AIは2方向以上に包囲され慎重な武将ほど後退する", () => {
    const build = (caution: number) => {
      const state = startBattle(createInitialState(7, "river-three", "easy", "preparation"));
      for (const u of state.units) if (!u.isCommander && u.id !== "e1" && u.id !== "p1" && u.id !== "p2") u.troops = 0;
      Object.assign(unit(state, "e1"), { x: 12, y: 4, troops: 500, order: HOLD("hold", 12, 4) });
      Object.assign(unit(state, "p1"), { x: 11, y: 4, order: HOLD("h1", 11, 4) });
      Object.assign(unit(state, "p2"), { x: 12, y: 5, order: HOLD("h2", 12, 5) });
      state.officers.find((officer) => officer.id === unit(state, "e1").officerId)!.caution = caution;
      state.officers.find((officer) => officer.id === unit(state, "e1").officerId)!.independence = 50;
      return tick(state);
    };
    const cautious = build(90);
    expect(unit(cautious, "e1").order).toMatchObject({ kind: "withdraw", issuer: "enemy" });
    expect(unit(cautious, "e1").morale).toBeLessThan(unit(build(10), "e1").morale);
    expect(unit(build(10), "e1").order?.kind).toBe("wait");
  });

  it("#99-5 プレイヤー部隊の後退時刻は公開される部隊情報に含めない", () => {
    const state = tick(deliverWithdraw(engagedBattle("hard")));
    expect(unit(state).order?.kind).toBe("withdraw");
    expect(JSON.stringify(getPlayerView(state).units)).not.toContain("lastWithdrawAt");
    expect(unit(state).lastWithdrawAt).toBeUndefined();
  });

  it("#99-2 後退中の部隊は攻撃表示に出ず、攻撃を受ける表示は残る", () => {
    const state = tick(deliverWithdraw(engagedBattle()));
    const pairs = getPlayerView(state).visibleAttacks;
    expect(pairs.some((pair) => pair.attackerUnitId === "p1")).toBe(false);
    expect(pairs.some((pair) => pair.targetUnitId === "p1")).toBe(true);
  });

  it("#99-6 enemyCommander:false では敵AIの後退判断を行わない", () => {
    const state = startBattle(createInitialState(7, "river-three", "easy", "preparation"));
    for (const u of state.units) if (!u.isCommander && u.id !== "e1" && u.id !== "p1" && u.id !== "p2") u.troops = 0;
    Object.assign(unit(state, "e1"), { x: 12, y: 4, troops: 500, order: HOLD("hold", 12, 4) });
    Object.assign(unit(state, "p1"), { x: 11, y: 4, order: HOLD("h1", 11, 4) });
    Object.assign(unit(state, "p2"), { x: 12, y: 5, order: HOLD("h2", 12, 5) });
    state.officers.find((officer) => officer.id === unit(state, "e1").officerId)!.caution = 90;
    expect(unit(tick(state, { enemyCommander: false }), "e1").order?.kind).toBe("wait");
  });

  it("#99-4 後退先がない場合は旧命令を破棄して待機する", () => {
    const base = engagedBattle();
    unit(base).order = { id: "old", kind: "retreat", target: { x: 1, y: 6 }, issuedAt: 0 };
    Object.assign(unit(base, "p2"), { x: 4, y: 4, troops: 300 });
    Object.assign(base.units.filter((u) => u.faction === "enemy" && !u.isCommander)[2], { x: 5, y: 3 });
    const state = tick(deliverWithdraw(base));
    expect(unit(state).order).toMatchObject({ kind: "wait", target: { x: 5, y: 4 } });
  });

  it("#99-2 低士気でも後退の代償で士気が下がる", () => {
    const base = engagedBattle();
    unit(base).morale = 6;
    expect(unit(tick(deliverWithdraw(base))).morale).toBe(0);
  });

  it("開戦前は後退を命じられない", () => {
    const state = createInitialState(7, "river-three", "easy", "preparation");
    expect(() => issueOrder(state, "p1", "withdraw", unit(state))).toThrow("開戦前");
  });
});
