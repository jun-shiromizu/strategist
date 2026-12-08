import type { BattleBanner } from "./game/model";

export const BANNER_MAX_AGE_SECONDS = 5;
export const BANNER_COOLDOWN_SECONDS = 10;

const BANNER_QUEUE_LIMIT = 3;

function getBannerKind(text: string): string {
  const kind = /(?:本陣に接近|交戦開始|敗走|撃破|討ち取られる|独自判断で後退|独自判断で出撃)！$/u.exec(text);
  return kind?.[0] ?? text.slice(text.lastIndexOf("、") + 1);
}

function isWithinSeconds(banner: BattleBanner, currentTime: number, seconds: number): boolean {
  const age = currentTime - banner.time;
  return age >= 0 && age <= seconds;
}

export function enqueueBattleBanners(
  queue: readonly BattleBanner[],
  incoming: readonly BattleBanner[],
  acceptedHistory: readonly BattleBanner[],
  currentTime: number,
  preserveCurrent: boolean,
): BattleBanner[] {
  const activeQueue = queue.filter((banner, index) =>
    (preserveCurrent && index === 0) ||
    isWithinSeconds(banner, currentTime, BANNER_MAX_AGE_SECONDS));
  const lastTimeByKind = new Map<string, number>();
  const recent = [...acceptedHistory, ...activeQueue]
    .filter((banner) => isWithinSeconds(banner, currentTime, BANNER_COOLDOWN_SECONDS))
    .sort((left, right) => left.time - right.time);
  for (const banner of recent) lastTimeByKind.set(getBannerKind(banner.text), banner.time);

  const accepted: BattleBanner[] = [];
  for (const banner of incoming) {
    if (!isWithinSeconds(banner, currentTime, BANNER_MAX_AGE_SECONDS)) continue;
    const kind = getBannerKind(banner.text);
    const previousTime = lastTimeByKind.get(kind);
    if (previousTime !== undefined && banner.time - previousTime <= BANNER_COOLDOWN_SECONDS) continue;
    lastTimeByKind.set(kind, banner.time);
    accepted.push(banner);
  }

  const combined = [...activeQueue, ...accepted];
  if (combined.length <= BANNER_QUEUE_LIMIT) return combined;
  const currentBanner = preserveCurrent ? activeQueue[0] : undefined;
  if (currentBanner) {
    return [currentBanner, ...combined.slice(-(BANNER_QUEUE_LIMIT - 1))];
  }
  return combined.slice(-BANNER_QUEUE_LIMIT);
}
