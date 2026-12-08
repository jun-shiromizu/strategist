import { describe, expect, it } from "vitest";
import { enqueueBattleBanners } from "./bannerQueue";
import type { BattleBanner } from "./game/model";

function banner(id: string, time: number, text: string): BattleBanner {
  return { id, time, text };
}

describe("battle banner queue", () => {
  it("suppresses the same event kind during the cooldown, including after it was displayed", () => {
    const previous = banner("approach-a", 1, "敵先鋒、本陣に接近！");
    const repeated = banner("approach-b", 8, "敵中軍、本陣に接近！");

    expect(enqueueBattleBanners([], [repeated], [previous], 8)).toEqual([]);
    expect(enqueueBattleBanners([], [banner("approach-c", 12, "敵中軍、本陣に接近！")], [previous], 12))
      .toEqual([banner("approach-c", 12, "敵中軍、本陣に接近！")]);
  });

  it("preserves the current banner, caps the queue, and discards stale banners", () => {
    const current = banner("current", 19, "現在表示中");
    const olderPending = banner("older", 18, "古い待機中");
    const newest = [
      banner("new-a", 20, "新しい通知A"),
      banner("new-b", 20, "新しい通知B"),
    ];

    expect(enqueueBattleBanners([current, olderPending], newest, [], 20))
      .toEqual([current, ...newest]);
    expect(enqueueBattleBanners([banner("stale", 10, "古い通知"), current], [], [], 20))
      .toEqual([current]);
  });
});
