import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent } from "react";
import { BATTLES, terrainFor } from "./game/battles";
import {
  createInitialState,
  dispatchScout,
  getBattleReplay,
  getPlayerView,
  issueOrder,
  isValidDestination,
  startBattle,
  tick,
} from "./game/engine";
import {
  MAP_HEIGHT,
  MAP_WIDTH,
  type BattleBanner,
  type BattleId,
  type EncounterPolicy,
  type GameMode,
  type GameState,
  type Officer,
  type OrderKind,
  type Position,
  type Terrain,
} from "./game/model";
import {
  MIN_CORPS_TROOPS,
  TROOP_STEP,
  chooseEnemyPattern,
  defaultFormation,
  enemyFormationFor,
  equalFormation,
  getFormationLimits,
  validateFormation,
} from "./game/formation";
import { getOfficerPool, officerAbility } from "./game/officerPool";
import { getOfficerTraits } from "./game/officerTraits";
import { formatScoutReport, formatTime } from "./game/reportText";
import {
  BANNER_COOLDOWN_SECONDS,
  BANNER_MAX_AGE_SECONDS,
  enqueueBattleBanners,
} from "./bannerQueue";

const CELL = 38;
// 縦長では最下段の部隊ラベル（兵数・報告経過時間）が収まるよう下に余白を取る
const PORTRAIT_LABEL_MARGIN = 28;

const PORTRAIT_QUERY = "(orientation: portrait)";

function subscribePortrait(onChange: () => void) {
  if (typeof window.matchMedia !== "function") return () => undefined;
  const media = window.matchMedia(PORTRAIT_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function getPortrait() {
  return typeof window.matchMedia === "function" && window.matchMedia(PORTRAIT_QUERY).matches;
}

function useIsPortrait(): boolean {
  return useSyncExternalStore(subscribePortrait, getPortrait, () => false);
}
const BANNER_DURATION_MS = 1000;
const LOSS_FLASH_MS = 1500;

const terrainLabels: Record<Terrain, string> = {
  plain: "平地",
  forest: "森林",
  hill: "丘陵",
  water: "河川",
  road: "街道",
  impassable: "通行不可",
};

const terrainColors: Record<Terrain, string> = {
  plain: "#c6b985",
  forest: "#557552",
  hill: "#8c8060",
  water: "#668e9a",
  road: "#b69e68",
  impassable: "#374239",
};

const orderLabels: Record<OrderKind, string> = {
  move: "移動せよ",
  attack: "攻撃せよ",
  defend: "防御せよ",
  retreat: "撤退せよ",
  wait: "待機せよ",
  withdraw: "後退（1マス）",
};

const orderDescriptions: Record<OrderKind, string> = {
  move: "指定地点へ進み、着いたらその場に留まります。敵を見た時の行動は次の画面で選び、到着後もその方針が続きます。",
  attack: "指定地点（または敵）へ進み、敵を撃破するまで追います。終わったらその場に留まります。",
  defend: "命令が届いた時点の場所を守ります。",
  retreat: "選んだ地点へ後退します。敵を発見した時の行動は、次の画面で選びます。",
  wait: "命令が届いた時点の場所で待機します。",
  withdraw: "交戦中のとき、包囲を避けて1マス下がります。方角は武将が判断し、士気が下がります。行き先と敵を見た時の行動は選びません。",
};

const encounterLabels: Record<EncounterPolicy, string> = {
  attack: "敵を見たら撃破した上で作戦遂行せよ",
  stop: "敵を見たらこちらから仕掛けるな",
  avoid: "敵を見たら迂回して敵本陣を狙え",
  retreat: "敵を見たら自陣に撤退せよ",
};

const modeLabels: Record<GameMode, string> = { easy: "イージー", hard: "ハード" };

const modeDescriptions: Record<GameMode, string> = {
  easy: "現行のルールで遊べます。味方部隊の状況は常に画面で確認できます。",
  hard: "敵が強くなるわけではありません。味方部隊の位置・兵力・士気や、味方が見つけた敵は、伝令が本陣へ報告を届けて初めて分かり、鮮度付きで表示されます（伝令は捕捉されません）。味方は定期的にも現況を報告します。斥候や定期報告以外の伝令が通った地点と周囲の観測も報告時に反映され、戦闘の報告は観測から60秒間表示されます。停止中は戦況を隠し、発令や斥候派遣ができません。斥候は同時に2隊までしか派遣できません。",
};

const activityLabels = {
  moving: "移動中",
  fighting: "交戦中",
  waiting: "待機中",
  retreating: "撤退中",
  routed: "敗走",
} as const;

const officerStatLabels = [
  ["武力", "martial"],
  ["知力", "intelligence"],
  ["統率", "leadership"],
  ["慎重さ", "caution"],
  ["攻撃性", "aggression"],
  ["忠誠心", "loyalty"],
  ["独立性", "independence"],
] as const;

type WizardStep = "type" | "unit" | "order" | "policy" | "scout-target" | "order-target";
type InfoPanel = "units" | "reports" | "log" | "replay" | "battle" | "help";

function OfficerSummary({ officer }: { officer: Officer }) {
  return (
    <>
      <p>性格：{getOfficerTraits(officer).join("・")}</p>
      <details className="officer-details">
        <summary>能力値の詳細</summary>
        <dl>
          {officerStatLabels.map(([label, key]) => (
            <div key={key}><dt>{label}</dt><dd>{officer[key]}</dd></div>
          ))}
        </dl>
      </details>
    </>
  );
}

function formatElapsedTime(seconds: number): string {
  const elapsedSeconds = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(elapsedSeconds / 3600);
  const minutes = Math.floor((elapsedSeconds % 3600) / 60);
  const remainingSeconds = elapsedSeconds % 60;
  if (hours > 0) return `${hours}時間${minutes}分${remainingSeconds}秒前`;
  if (minutes > 0) return `${minutes}分${remainingSeconds}秒前`;
  return `${remainingSeconds}秒前`;
}

function RouteGroup({ events }: { events: ReturnType<typeof getPlayerView>["events"] }) {
  const [open, setOpen] = useState(false);
  return <li className="route-group">
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>経路観測 {events.length}件</summary>
      {open && <>
        {/* スクロール領域をキーボードから操作可能にする。 */}
        {/* eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex */}
        <div className="route-list" role="region" aria-label="経路観測の報告一覧" tabIndex={0}>
          <ul className="event-list">{[...events].reverse().map((route) =>
            <li key={route.id}><time>{formatTime(route.time)}</time><span>{route.text}</span></li>)}</ul>
        </div>
      </>}
    </details>
  </li>;
}

interface FormationDialogProps {
  battleId: BattleId;
  troops: number[];
  onChange: (troops: number[]) => void;
  onConfirm: () => void;
  onQuick: () => void;
  onBack: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}

// 開戦前の編成画面。敵の編成は表示せず、味方の軍団数と武将ごとの兵力だけを決める。
function FormationDialog({ battleId, troops, onChange, onConfirm, onQuick, onBack, onKeyDown }: FormationDialogProps) {
  const battle = BATTLES[battleId];
  const limits = getFormationLimits(battleId);
  const pool = getOfficerPool("player");
  const error = validateFormation(battleId, troops);
  const allocated = troops.reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0);
  const remaining = limits.totalTroops - allocated;
  const setTroops = (index: number, value: number) =>
    onChange(troops.map((current, position) => (position === index ? value : current)));
  const changeCorps = (corps: number) => onChange(equalFormation(battleId, corps));
  return (
    /* eslint-disable-next-line jsx-a11y-x/no-noninteractive-element-interactions -- The dialog handles bubbled keyboard events for focus management. */
    <section className="modal info-modal battle-modal formation-modal" role="dialog" aria-modal="true"
      aria-labelledby="formation-title" onKeyDown={onKeyDown}>
      <div className="modal-heading">
        <h2 id="formation-title">編成：{battle.name}</h2>
      </div>
      <p>総兵力は{limits.totalTroops}兵で固定です。軍団数を{limits.minCorps}〜{limits.maxCorps}から選び、武将ごとに{TROOP_STEP}兵単位で兵力を割り振ります（1軍団あたり最小{MIN_CORPS_TROOPS}兵）。軍団が増えるほど能力値の低い武将が加わります。敵の編成は開戦前には分かりません。斥候や報告で探ってください。</p>
      {limits.limitedByTroops && (
        <p className="instruction" role="status">
          総兵力{limits.totalTroops}兵では、1軍団あたり最小{MIN_CORPS_TROOPS}兵を守ると最大{limits.maxCorps}軍団までです（現行の2倍の{limits.idealMaxCorps}軍団には編成できません）。
        </p>
      )}
      <div className="formation-corps-count">
        <span id="formation-corps-label">軍団数</span>
        <button onClick={() => changeCorps(troops.length - 1)} disabled={troops.length <= limits.minCorps}>軍団を減らす</button>
        <strong aria-labelledby="formation-corps-label" role="status">{troops.length}軍団</strong>
        <button onClick={() => changeCorps(troops.length + 1)} disabled={troops.length >= limits.maxCorps}>軍団を増やす</button>
      </div>
      <p className="instruction">軍団数を変えると均等配分に戻ります。</p>
      <ul className="formation-list">
        {troops.map((amount, index) => {
          const template = pool[index];
          return (
            <li key={template.name}>
              <div className="formation-officer">
                <strong>{template.unitName} · {template.name}</strong>
                <small>能力値 {officerAbility(template.stats)}（武力 {template.stats.martial} / 知力 {template.stats.intelligence} / 統率 {template.stats.leadership}）</small>
              </div>
              <div className="formation-troops">
                <button aria-label={`${template.name}の兵力を${TROOP_STEP}減らす`}
                  onClick={() => setTroops(index, amount - TROOP_STEP)} disabled={amount <= MIN_CORPS_TROOPS}>−</button>
                <input type="number" inputMode="numeric" step={TROOP_STEP} min={MIN_CORPS_TROOPS}
                  aria-label={`${template.name}の兵力`} value={Number.isFinite(amount) ? amount : ""}
                  onChange={(event) => setTroops(index, event.target.value === "" ? Number.NaN : Number(event.target.value))} />
                <button aria-label={`${template.name}の兵力を${TROOP_STEP}増やす`}
                  onClick={() => setTroops(index, amount + TROOP_STEP)}>＋</button>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="formation-total" role="status">
        割り振り済み {allocated} / 総兵力 {limits.totalTroops}（残り {remaining}）
      </p>
      {error && <p className="error-message" role="alert">{error}</p>}
      <div className="wizard-options">
        <button className="primary-button" onClick={onConfirm} disabled={error !== null}>この編成で開戦前軍令へ</button>
        <button onClick={onQuick}>
          <strong>おまかせ（均等配分）</strong>
          <span className="option-description">現行の{limits.defaultCorps}軍団・均等配分で、すぐ開戦前軍令へ進みます。</span>
        </button>
        <button onClick={() => onChange(equalFormation(battleId, troops.length))}>均等配分に戻す</button>
        <button className="modal-back" onClick={onBack}>戦場選択に戻る</button>
      </div>
    </section>
  );
}

function App({ formationSeed = 0 }: { formationSeed?: number } = {}) {
  const [game, setGame] = useState<GameState>(() => createInitialState(undefined, "river-three", "easy", "preparation"));
  const portrait = useIsPortrait();
  const mapCols = portrait ? MAP_HEIGHT : MAP_WIDTH;
  const mapRows = portrait ? MAP_WIDTH : MAP_HEIGHT;
  // 縦長では描画だけ反時計回りに90度回転する（自軍本陣が下、敵本陣が上）。ゲーム座標は変えない。
  const px = (x: number, y: number) => (portrait ? y : x) * CELL;
  const py = (x: number, y: number) => (portrait ? MAP_WIDTH - 1 - x : y) * CELL;
  const [battleSession, setBattleSession] = useState(0);
  const [selectedMode, setSelectedMode] = useState<GameMode>("easy");
  const [paused, setPaused] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [orderKind, setOrderKind] = useState<OrderKind>("move");
  const [encounterPolicy, setEncounterPolicy] = useState<EncounterPolicy>("stop");
  const [wizard, setWizard] = useState<WizardStep | null>(null);
  const [infoPanel, setInfoPanel] = useState<InfoPanel | null>("battle");
  const [formationDraft, setFormationDraft] = useState<{ battleId: BattleId; troops: number[] } | null>(null);
  const [error, setError] = useState("");
  const [replayIndex, setReplayIndex] = useState<number | null>(null);
  const [bannerQueue, setBannerQueue] = useState<BattleBanner[]>([]);
  const [displayedBannerId, setDisplayedBannerId] = useState<string | null>(null);
  const [acceptedBannerHistory, setAcceptedBannerHistory] = useState<BattleBanner[]>([]);
  const [lossFlashes, setLossFlashes] = useState<Record<string, { amount: number; seq: number }>>({});
  const [seenBannerIds, setSeenBannerIds] = useState<ReadonlySet<string>>(() => new Set());
  const [previousTroops, setPreviousTroops] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [lossSeq, setLossSeq] = useState(0);
  const wasHardInterruptedRef = useRef(false);

  const view = useMemo(() => getPlayerView(game), [game]);
  const latestEvent = [...view.events].reverse().find((event) => event.kind !== "route" || event.firstDiscoveries?.length);
  const routeEvents = view.events.filter((event) => event.kind === "route" && !event.firstDiscoveries?.length);
  const latestRouteId = routeEvents.at(-1)?.id;
  const preparing = view.phase === "preparation";
  const hardInterrupted = view.mode === "hard" && !preparing && view.status === "playing" &&
    (paused || infoPanel === "help");
  const timeStopped = paused || preparing || infoPanel === "help";
  const portraitMapSelection = portrait && view.status === "playing" &&
    (wizard === "unit" || wizard === "scout-target" || wizard === "order-target");
  const mapCovered = infoPanel !== null || formationDraft !== null || wizard === "type" || wizard === "order" ||
    wizard === "policy" || portraitMapSelection || hardInterrupted;
  const currentBannerId = bannerQueue[0]?.id;
  const currentBannerWasDisplayed = currentBannerId !== undefined && displayedBannerId === currentBannerId;
  if (!mapCovered && currentBannerId && !currentBannerWasDisplayed) {
    setDisplayedBannerId(currentBannerId);
  }
  const bannerTimerRef = useRef<{
    id: string;
    remainingMs: number;
    startedAt: number | null;
  } | null>(null);

  // 描画中の状態調整: 新しいバナーを待ち行列へ、兵数の減少を強調表示へ反映する。
  const freshBanners = view.banners.filter((banner) => !seenBannerIds.has(banner.id));
  const staleBanners = bannerQueue.some((banner, index) =>
    (index > 0 || (mapCovered && !currentBannerWasDisplayed)) &&
    view.time - banner.time > BANNER_MAX_AGE_SECONDS);
  if (freshBanners.length > 0 || staleBanners) {
    if (freshBanners.length > 0) {
      setSeenBannerIds(new Set([...seenBannerIds, ...freshBanners.map((banner) => banner.id)]));
    }
    const activeHistory = acceptedBannerHistory.filter((banner) =>
      view.time >= banner.time && view.time - banner.time <= BANNER_COOLDOWN_SECONDS);
    const nextQueue = enqueueBattleBanners(
      bannerQueue,
      freshBanners,
      activeHistory,
      view.time,
      !mapCovered || currentBannerWasDisplayed,
    );
    const queuedIds = new Set(nextQueue.map((banner) => banner.id));
    setBannerQueue(nextQueue);
    setAcceptedBannerHistory([
      ...activeHistory,
      ...freshBanners.filter((banner) => queuedIds.has(banner.id)),
    ]);
  }
  const troopsChanged = view.units.some((unit) => previousTroops.get(unit.id) !== unit.troops);
  if (troopsChanged) {
    const losses: Record<string, { amount: number; seq: number }> = {};
    let seq = lossSeq;
    for (const unit of view.units) {
      const before = previousTroops.get(unit.id);
      if (before !== undefined && unit.troops < before) {
        seq += 1;
        losses[unit.id] = { amount: before - unit.troops, seq };
      }
    }
    setPreviousTroops(new Map(view.units.map((unit) => [unit.id, unit.troops])));
    if (seq !== lossSeq) {
      setLossSeq(seq);
      setLossFlashes((current) => ({ ...current, ...losses }));
    }
  }
  const replay = useMemo(() => getBattleReplay(game), [game]);
  const frameIndex = replay ? replayIndex ?? replay.frames.length - 1 : 0;
  const frame = replay?.frames[frameIndex];
  const battle = BATTLES[game.battleId];
  const bases = battle.bases;
  const selectedUnit = view.units.find((unit) => unit.id === selectedUnitId);
  const scoutBlocked = view.scoutDispatch.limited && view.scoutDispatch.remaining === 0;
  const mapSelection = wizard === "unit" || wizard === "scout-target" || wizard === "order-target";
  const [portraitMenuOpen, setPortraitMenuOpen] = useState(false);
  const combatUnits = frame
    ? frame.units.map(({ id, x, y, faction }) => ({ unitId: id, x, y, faction }))
    : [
      ...view.units.map(({ id, x, y }) => ({ unitId: id, x, y, faction: "player" as const })),
      ...view.visibleEnemies.map(({ unitId, x, y }) => ({ unitId, x, y, faction: "enemy" as const })),
      ...view.commanders.map(({ id, x, y, faction }) => ({ unitId: id, x, y, faction })),
    ];
  const combatUnitsById = new Map(combatUnits.map((unit) => [unit.unitId, unit]));
  const combatAttacks = frame?.attacks ?? view.visibleAttacks;
  const attackPositions = [
    ...combatAttacks.flatMap((attack) => {
      const attacker = combatUnitsById.get(attack.attackerUnitId);
      const target = combatUnitsById.get(attack.targetUnitId);
      if (!attacker || !target) return [];
      return [{ ...attack, attacker, target, description: null, observedAt: null }];
    }),
    ...(!frame ? view.reportedAttacks.map((attack) => ({
      attackerUnitId: attack.attackerUnitId,
      targetUnitId: attack.targetUnitId,
      attacker: { unitId: attack.attackerUnitId, ...attack.attackerPosition, faction: attack.attackerFaction },
      target: { unitId: attack.targetUnitId, ...attack.targetPosition, faction: attack.attackerFaction === "player" ? "enemy" as const : "player" as const },
      description: `${attack.attackerName}から${attack.targetName}への攻撃 · ${formatElapsedTime(view.time - attack.observedAt)}の報告`,
      observedAt: attack.observedAt,
    })) : []),
  ];
  const combatArrows = attackPositions.map(({ attacker, target, ...attack }) => {
    const startX = px(attacker.x, attacker.y) + CELL / 2;
    const startY = py(attacker.x, attacker.y) + CELL / 2;
    const endX = px(target.x, target.y) + CELL / 2;
    const endY = py(target.x, target.y) + CELL / 2;
    const distance = Math.hypot(endX - startX, endY - startY) || 1;
    const offsetX = -(endY - startY) / distance * 12;
    const offsetY = (endX - startX) / distance * 12;
    const attackDirectionX = (endX - startX) / distance;
    const attackDirectionY = (endY - startY) / distance;
    return {
      ...attack,
      x1: startX + attackDirectionX * 13 + offsetX,
      y1: startY + attackDirectionY * 13 + offsetY,
      x2: endX - attackDirectionX * 14 + offsetX,
      y2: endY - attackDirectionY * 14 + offsetY,
      faction: attacker.faction === "player" ? "friendly" : "hostile",
    };
  });
  const commandMarkers = view.units.flatMap((unit, index) => {
    const pending = view.pendingOrders.filter((order) => order.unitId === unit.id).at(-1);
    const activePlayerOrder = unit.order?.issuer === "player" &&
      unit.order.id === unit.latestArrivedPlayerOrderId
      ? unit.order
      : null;
    const usePending = pending !== undefined &&
      (!activePlayerOrder || pending.order.issuedAt >= activePlayerOrder.issuedAt);
    const order = usePending ? pending.order : activePlayerOrder;
    if (!order || unit.troops <= 0) return [];
    return [{
      unitId: unit.id,
      unitName: unit.name,
      kind: order.kind,
      target: order.target,
      colorIndex: index % 7,
      pending: usePending ? pending : undefined,
    }];
  });
  const commandMarkersByUnit = new Map(commandMarkers.map((marker) => [marker.unitId, marker]));
  const commandMarkersByDestination = new Map<string, typeof commandMarkers>();
  for (const marker of commandMarkers) {
    if (!marker.target || marker.kind === "wait" || marker.kind === "defend") continue;
    const key = `${marker.target.x},${marker.target.y}`;
    const group = commandMarkersByDestination.get(key);
    if (group) group.push(marker);
    else commandMarkersByDestination.set(key, [marker]);
  }

  useEffect(() => {
    if (!currentBannerId) {
      bannerTimerRef.current = null;
      return undefined;
    }
    let timerState = bannerTimerRef.current;
    if (timerState?.id !== currentBannerId) {
      timerState = { id: currentBannerId, remainingMs: BANNER_DURATION_MS, startedAt: null };
      bannerTimerRef.current = timerState;
    }
    if (mapCovered) return undefined;

    timerState.startedAt = Date.now();
    const timer = window.setTimeout(() => {
      if (bannerTimerRef.current?.id === currentBannerId) bannerTimerRef.current = null;
      setDisplayedBannerId(null);
      setBannerQueue((queue) => queue[0]?.id === currentBannerId ? queue.slice(1) : queue);
    }, timerState.remainingMs);
    return () => {
      window.clearTimeout(timer);
      if (bannerTimerRef.current?.id === currentBannerId && bannerTimerRef.current.startedAt !== null) {
        bannerTimerRef.current.remainingMs = Math.max(
          0,
          bannerTimerRef.current.remainingMs - (Date.now() - bannerTimerRef.current.startedAt),
        );
        bannerTimerRef.current.startedAt = null;
      }
    };
  }, [currentBannerId, mapCovered]);

  useEffect(() => {
    if (Object.keys(lossFlashes).length === 0) return undefined;
    const timer = window.setTimeout(() => setLossFlashes({}), LOSS_FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [lossFlashes]);

  useEffect(() => {
    if (timeStopped || game.status !== "playing") return undefined;
    const timer = window.setInterval(() => {
      setGame((current) => tick(current));
    }, 1000 / speed);
    return () => window.clearInterval(timer);
  }, [timeStopped, speed, game.status]);

  useEffect(() => {
    if (hardInterrupted) {
      document.querySelector<HTMLElement>(
        infoPanel === "help" ? ".info-modal button" : ".hard-pause-overlay button",
      )?.focus();
    } else if (wasHardInterruptedRef.current && view.status === "playing" && !preparing) {
      document.querySelector<HTMLButtonElement>(".controls .primary-button")?.focus();
    } else if (wizard === "type" || wizard === "order" || wizard === "policy" || infoPanel) {
      document.querySelector<HTMLButtonElement>(".modal button")?.focus();
    } else if (wizard === "unit") {
      document.querySelector<SVGElement>('.friendly-unit[role="button"]')?.focus();
    } else if (wizard === "scout-target" || wizard === "order-target") {
      const tiles = Array.from(document.querySelectorAll<SVGElement>('.map-tile[role="button"]'));
      const visibleTile = tiles.find((tile) => {
        const rect = tile.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && rect.top >= 0 && rect.left >= 0 &&
          rect.bottom <= window.innerHeight && rect.right <= window.innerWidth;
      });
      (visibleTile ?? tiles[0])?.focus({ preventScroll: true });
    }
    wasHardInterruptedRef.current = hardInterrupted;
  }, [wizard, infoPanel, hardInterrupted, preparing, view.status]);

  const formationOpen = formationDraft !== null;
  useEffect(() => {
    if (formationOpen) document.querySelector<HTMLElement>(".formation-modal button:not(:disabled)")?.focus();
  }, [formationOpen]);

  function handleModalKeyDown(event: KeyboardEvent<HTMLElement>, close: () => void) {
    if (event.key === "Escape") {
      close();
      return;
    }
    if (event.key !== "Tab") return;
    const focusableElements = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), summary, details[open] > .route-list"),
    );
    const first = focusableElements[0];
    const last = focusableElements[focusableElements.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  function handleTileClick(position: Position) {
    setError("");
    if (view.status !== "playing" || (wizard !== "scout-target" && wizard !== "order-target")) return;
    if (!isValidDestination(position, game.battleId)) {
      setError(terrainFor(position, game.battleId) === "water"
        ? "河川は通行できません。橋を経由してください。"
        : "この地点は通行できません。通路を選択してください。");
      return;
    }

    try {
      if (wizard === "scout-target") {
        setGame(dispatchScout(game, position));
      } else {
        if (!selectedUnitId || !selectedUnit || selectedUnit.troops <= 0) {
          setError("対象部隊が存在しないか、潰走しました。軍令をやり直してください。");
          return;
        }
        const target = [...view.visibleEnemies, ...view.knownEnemies].find(
          (enemy) => enemy.x === position.x && enemy.y === position.y,
        );
        setGame(issueOrder(game, selectedUnitId, orderKind, position,
          orderKind === "attack" ? target?.unitId : undefined, encounterPolicy));
      }
      setWizard(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "命令に失敗しました。");
    }
  }

  function choosePolicy(policy: EncounterPolicy) {
    setEncounterPolicy(policy);
    setError("");
    if (orderKind !== "wait" && orderKind !== "defend") {
      setWizard("order-target");
      return;
    }
    if (!selectedUnit || selectedUnit.troops <= 0) {
      setError("対象部隊が存在しないか、潰走しました。軍令をやり直してください。");
      return;
    }
    try {
      setGame(issueOrder(game, selectedUnit.id, orderKind, selectedUnit, undefined, policy));
      setWizard(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "命令に失敗しました。");
    }
  }

  function orderWithdraw() {
    if (!selectedUnit || selectedUnit.troops <= 0) {
      setError("対象部隊が存在しないか、潰走しました。軍令をやり直してください。");
      return;
    }
    try {
      setGame(issueOrder(game, selectedUnit.id, "withdraw", selectedUnit));
      setWizard(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "命令に失敗しました。");
    }
  }

  function selectUnit(unitId: string) {
    const unit = view.units.find((item) => item.id === unitId);
    const selectingFromWizard = wizard === "unit";
    const selectingFromMap = wizard === null && infoPanel === null && view.status === "playing";
    if ((!selectingFromWizard && !selectingFromMap) || !unit || unit.troops <= 0) return;
    setSelectedUnitId(unitId);
    setError("");
    setWizard("order");
  }

  function beginBattle() {
    setGame((current) => startBattle(current));
    setPaused(false);
  }

  function openFormation(battleId: BattleId) {
    setFormationDraft({ battleId, troops: defaultFormation(battleId) });
    setInfoPanel(null);
  }

  function resetGame(battleId: BattleId, playerTroops: readonly number[]) {
    // 敵編成のパターンは開戦前に表示せず、対局ごとに変える。ゲームの乱数列は消費しない。
    const pattern = chooseEnemyPattern(formationSeed + battleSession + 1);
    setFormationDraft(null);
    setGame(createInitialState(undefined, battleId, selectedMode, "preparation", {
      player: playerTroops,
      enemy: enemyFormationFor(battleId, pattern),
    }));
    setBattleSession((current) => current + 1);
    setPaused(true);
    setSpeed(1);
    setSelectedUnitId(null);
    setOrderKind("move");
    setEncounterPolicy("stop");
    setWizard(null);
    setInfoPanel(null);
    setError("");
    setReplayIndex(null);
    setBannerQueue([]);
    setDisplayedBannerId(null);
    setAcceptedBannerHistory([]);
    setLossFlashes({});
    setSeenBannerIds(new Set());
    setPreviousTroops(new Map());
  }

  const timeControls = (
    <>
      {preparing ? (
        <button className="primary-button" onClick={beginBattle}>⚔ 開戦</button>
      ) : (
        <button
          className="primary-button"
          onClick={() => setPaused((value) => !value)}
          disabled={view.status !== "playing"}
        >
          {paused ? "▶ 再開" : "Ⅱ 停止"}
        </button>
      )}
      <span className="control-label">進行速度</span>
      {[1, 2, 4].map((value) => (
        <button
          key={value}
          className={`speed-button ${speed === value ? "active" : ""}`}
          onClick={() => setSpeed(value)}
          aria-pressed={speed === value}
        >
          {value}x
        </button>
      ))}
    </>
  );

  const commandButton = (
    <button className="primary-button command-button" disabled={view.status !== "playing"}
      onClick={() => { setError(""); setSelectedUnitId(null); setWizard("type"); }}>
      ＋ 新規軍令
    </button>
  );

  const infoButtons = (
    <>
      <button className="reset-button" onClick={() => setInfoPanel("units")}>部隊</button>
      <button className="reset-button" onClick={() => setInfoPanel("reports")}>斥候報告 ({view.reports.length})</button>
      <button className="reset-button" onClick={() => setInfoPanel("log")}>戦況記録</button>
      <button className="reset-button" onClick={() => setInfoPanel("battle")}>新しい軍議</button>
      <button className="reset-button" onClick={() => setInfoPanel("help")}>ヘルプ</button>
    </>
  );

  const replayControls = replay && frame ? (
    <div className={`replay-controls${portrait ? " portrait-replay-bar" : ""}`}>
      <button
        onClick={() => setReplayIndex(Math.max(0, frameIndex - 1))}
        disabled={frameIndex === 0}
      >前へ</button>
      {portrait && <strong className="portrait-replay-time">振り返り時刻 {formatTime(frame.time)}</strong>}
      <label htmlFor="replay-time">時刻を選択</label>
      <input
        id="replay-time"
        type="range"
        min={0}
        max={replay.frames.length - 1}
        value={frameIndex}
        onChange={(event) => setReplayIndex(Number(event.target.value))}
        aria-valuetext={formatTime(frame.time)}
      />
      <button
        onClick={() => setReplayIndex(Math.min(replay.frames.length - 1, frameIndex + 1))}
        disabled={frameIndex === replay.frames.length - 1}
      >次へ</button>
    </div>
  ) : null;

  const replayHeading = replay && frame ? (
    <>
      <div className="replay-heading">
        <h2 id="replay-heading">{view.status === "player-won" ? "勝利" : view.status === "draw" ? "引き分け" : "敗北"} — 戦場の種明かし</h2>
        {!portrait && <strong>振り返り時刻 {formatTime(frame.time)}</strong>}
        <button onClick={() => setInfoPanel("replay")}>種明かしの詳細</button>
      </div>
      {view.status === "draw" && <p className="replay-outcome">野戦部隊が残っていないため、引き分けとなりました。</p>}
    </>
  ) : null;

  const statusNotes = (
    <>
      {preparing && !mapSelection && (
        <p className="preparation-notice" role="status">
          開戦前：時計は止まっています。初期軍令は開戦時点で部隊に到達済みとなります。斥候は開戦後に派遣できます。
        </p>
      )}
      <div className="latest-event" aria-live="polite">
        {latestEvent && <><time>{formatTime(latestEvent.time)}</time> {latestEvent.text}</>}
      </div>
    </>
  );

  const mapPrompt = (
    <>
      {mapSelection && (
        <div className="map-prompt scout-prompt" role="status">
          <strong>{wizard === "unit" ? "命令する武将の部隊を選択" : wizard === "scout-target" ? "斥候の行き先を選択" : `${selectedUnit?.name}の行き先を選択`}</strong>
          <span>{wizard === "unit" ? "味方の青い部隊を選んでください。" : "マップの地点を選ぶと発令します。"}</span>
          <button onClick={() => { setWizard(wizard === "unit" || wizard === "scout-target" ? "type" : "policy"); setError(""); }}>戻る</button>
          <button onClick={() => { setWizard(null); setError(""); }}>取消</button>
        </div>
      )}
      {error && mapSelection && <p className="error-message" role="alert">{error}</p>}
    </>
  );

  const battleBanner = !mapCovered && bannerQueue[0] ? (
    <div
      key={bannerQueue[0].id}
      className="battle-banner"
      style={{ "--banner-character-count": Array.from(bannerQueue[0].text).length } as CSSProperties}
      aria-live="polite"
    >
      {bannerQueue[0].text}
    </div>
  ) : null;

  const mapLegend = (
    <div className="legend">
      <span><i className="legend-dot friendly" />味方</span>
      <span><i className="legend-dot hostile" />{frame ? "敵" : "視認中の敵"}</span>
      {!frame && <span><i className="legend-dot command-destination" />命令の目的地</span>}
      <span className={combatArrows.length === 0 ? "legend-placeholder" : undefined} aria-hidden={combatArrows.length === 0}><i className="combat-legend-arrow friendly" />味方の攻撃方向</span>
      <span className={combatArrows.length === 0 ? "legend-placeholder" : undefined} aria-hidden={combatArrows.length === 0}><i className="combat-legend-arrow hostile" />敵の攻撃方向</span>
      <span className={!combatArrows.some((arrow) => arrow.observedAt !== null) ? "legend-placeholder" : undefined} aria-hidden={!combatArrows.some((arrow) => arrow.observedAt !== null)}>点線は過去の戦闘報告</span>
      {!frame && <span><i className="legend-dot reported" />報告された敵（過去）</span>}
      {!frame && view.mode !== "hard" && <span><i className="legend-dot scout" />斥候</span>}
      {!frame && view.mode !== "hard" && <span><i className="legend-dot courier" />伝令</span>}
      {!frame && <span><i className="legend-dot commander" aria-hidden="true">総</i><span>総大将</span></span>}
    </div>
  );

  const combatReports = !frame && view.mode === "hard" ? (
    <details key={battleSession} className="combat-reports">
      <summary>過去の戦闘報告（{view.reportedAttacks.length}件）</summary>
      {/* eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex */}
      <div className="combat-report-list" role="region" aria-label="過去の戦闘報告" tabIndex={0}>
        {view.reportedAttacks.map((attack) => (
          <span key={`${attack.attackerUnitId}-${attack.targetUnitId}`}>
            {attack.attackerName} ({attack.attackerPosition.x + 1}, {attack.attackerPosition.y + 1}) → {attack.targetName} ({attack.targetPosition.x + 1}, {attack.targetPosition.y + 1}) · {formatElapsedTime(view.time - attack.observedAt)}
          </span>
        ))}
      </div>
    </details>
  ) : null;

  const mapFootnote = (
    <div className="map-footer">
      <span>{battle.id === "crossroads-seven" ? "暗い地形は通行できません。　" : ""}{frame ? "両軍の実際の位置と兵力を表示しています。" : view.mode === "hard" ? "実線は本陣が視認中の敵（兵力は推定）、破線は過去の斥候・伝令報告です。" : "実線は味方部隊が視認中の敵（兵力は推定）、破線は過去の斥候報告です。"}</span>
      <span>本＝味方本陣　敵＝敵本陣</span>
    </div>
  );

  return (
    <>
    <main className={`game-shell${portrait ? " portrait-layout" : ""}`} aria-hidden={hardInterrupted}>
      <header className="topbar">
        <div>
          <p className="eyebrow">見えざる戦場の軍師</p>
          <h1>風聞 <span>FUUBUN</span></h1>
        </div>
        <div className="clock-block">
          <span className="clock-label">戦場時刻</span>
          <strong>{formatTime(view.time)}</strong>
          <span className="mode-pill">モード：{modeLabels[view.mode]}</span>
          <span className={`status-pill status-${view.status}`}>
            {view.status === "playing"
              ? preparing
                ? "開戦前"
                : timeStopped
                ? "停止中"
                : "進行中"
              : view.status === "player-won"
                ? "勝利"
                : view.status === "draw"
                ? "引き分け"
                : "敗北"}
          </span>
        </div>
      </header>

      <section className={`controls${portrait ? " portrait-controls" : ""}`} aria-label="時間操作">
        {portrait ? (
          <>
            <div className="portrait-row">{replay && frame ? replayControls : timeControls}</div>
            <div className="portrait-row">
            {!(replay && frame) && commandButton}
            <button className="reset-button" onClick={() => setInfoPanel("battle")}>新しい軍議</button>
            <details className="portrait-menu" open={portraitMenuOpen && !mapSelection} onToggle={(event) => setPortraitMenuOpen(event.currentTarget.open)}>
              <summary>メニュー</summary>
              <div className="portrait-menu-body">
                <div className="portrait-menu-buttons">
                  <button className="reset-button" onClick={() => setInfoPanel("units")}>部隊</button>
                  <button className="reset-button" onClick={() => setInfoPanel("reports")}>斥候報告 ({view.reports.length})</button>
                  <button className="reset-button" onClick={() => setInfoPanel("log")}>戦況記録</button>
                  <button className="reset-button" onClick={() => setInfoPanel("help")}>ヘルプ</button>
                </div>
                <p className="portrait-menu-title">{battle.name} · {frame ? "実際の戦場図" : "戦場図"}</p>
                {replay && frame ? replayHeading : statusNotes}
                {mapLegend}
                {mapFootnote}
                {combatReports}
              </div>
            </details>
            </div>
          </>
        ) : (
          <>
            {timeControls}
            {commandButton}
            {infoButtons}
          </>
        )}
      </section>

      {portrait ? (
        <div className="status-area portrait-status-area">
          {mapSelection && view.status === "playing" && mapPrompt}
          {battleBanner}
        </div>
      ) : (
        <div className="status-area">
          {replay && frame ? (
            <section className="replay-panel" aria-labelledby="replay-heading">
              {replayHeading}
              {replayControls}
            </section>
          ) : (
            <>
              {statusNotes}
              {mapPrompt}
            </>
          )}
        </div>
      )}

      <div className="main-layout">
        <section className="map-panel">
          {!portrait && <div className="panel-heading">
            <div>
              <p className="eyebrow">BATTLEFIELD</p>
              <h2>{battle.name} · {frame ? "実際の戦場図" : "戦場図"}{battle.id === "crossroads-seven" && <small className="terrain-hint">（暗色は通行不可）</small>}</h2>
            </div>
            {mapLegend}
          </div>}

          <div className="map-scroll">
            <svg
              className={`battlefield${portrait ? " portrait" : ""}`}
              data-orientation={portrait ? "portrait" : "landscape"}
              viewBox={`0 0 ${mapCols * CELL} ${mapRows * CELL + (portrait ? PORTRAIT_LABEL_MARGIN : 0)}`}
              role="img"
              aria-label={frame ? `実際の戦場マップ ${formatTime(frame.time)}` : "情報制限付き戦場マップ"}
            >
              <defs>
                <marker id="friendly-attack-arrowhead" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto">
                  <path d="M 0 0 L 10 5 L 0 10 z" className="friendly-attack-arrowhead" />
                </marker>
                <marker id="hostile-attack-arrowhead" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto">
                  <path d="M 0 0 L 10 5 L 0 10 z" className="hostile-attack-arrowhead" />
                </marker>
              </defs>
              {Array.from({ length: MAP_HEIGHT }, (_, y) =>
                Array.from({ length: MAP_WIDTH }, (_, x) => {
                  const position = { x, y };
                  const terrain = terrainFor(position, game.battleId);
                  return (
                    <g
                      key={`${x}-${y}`}
                      onClick={() => handleTileClick(position)}
                      className="map-tile"
                      role={wizard === "scout-target" || wizard === "order-target" ? "button" : undefined}
                      tabIndex={wizard === "scout-target" || wizard === "order-target" ? 0 : undefined}
                      onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); handleTileClick(position); } }}
                      aria-label={`${x + 1},${y + 1} ${terrainLabels[terrain]}`}
                    >
                      <rect
                        x={px(x, y)}
                        y={py(x, y)}
                        width={CELL}
                        height={CELL}
                        fill={terrainColors[terrain]}
                        stroke="#17251e"
                        strokeOpacity="0.28"
                      />
                      {terrain === "forest" && (
                        <text
                          x={px(x, y) + CELL / 2}
                          y={py(x, y) + CELL / 2 + 5}
                          textAnchor="middle"
                          className="terrain-mark"
                        >
                          ♠
                        </text>
                      )}
                      {terrain === "water" && (
                        <text
                          x={px(x, y) + CELL / 2}
                          y={py(x, y) + CELL / 2 + 4}
                          textAnchor="middle"
                          className="terrain-mark water-mark"
                        >
                          ≋
                        </text>
                      )}
                    </g>
                  );
                }),
              )}
              <g className="base-marker">
                <rect
                  x={px(bases.player.x, bases.player.y) + 4}
                  y={py(bases.player.x, bases.player.y) + 4}
                  width={CELL - 8}
                  height={CELL - 8}
                  rx="5"
                  className="friendly-base"
                />
                <text
                  x={px(bases.player.x, bases.player.y) + CELL / 2}
                  y={py(bases.player.x, bases.player.y) + CELL / 2 + 5}
                  textAnchor="middle"
                >
                  本
                </text>
                <rect
                  x={px(bases.enemy.x, bases.enemy.y) + 4}
                  y={py(bases.enemy.x, bases.enemy.y) + 4}
                  width={CELL - 8}
                  height={CELL - 8}
                  rx="5"
                  className="enemy-base"
                />
                <text
                  x={px(bases.enemy.x, bases.enemy.y) + CELL / 2}
                  y={py(bases.enemy.x, bases.enemy.y) + CELL / 2 + 5}
                  textAnchor="middle"
                >
                  敵
                </text>
                {!frame && view.commanders.map((commander) => {
                  const sharesTileWithUnit = commander.faction === "player"
                    ? view.units.some((unit) =>
                      unit.troops > 0 && unit.x === commander.x && unit.y === commander.y,
                    )
                    : view.visibleEnemies.some((unit) => unit.x === commander.x && unit.y === commander.y) ||
                      view.knownEnemies.some((unit) =>
                        !view.visibleEnemies.some((visible) => visible.unitId === unit.unitId) &&
                        unit.x === commander.x && unit.y === commander.y,
                      );
                  const observedEnemyOfficer = commander.faction === "enemy"
                    ? view.visibleEnemyOfficers.find((officer) => officer.unitId === commander.id)
                    : undefined;
                  const offset = sharesTileWithUnit ? -9 : 0;
                  return (
                    <g
                      key={commander.id}
                      className={`commander-marker ${commander.faction === "player" ? "friendly-commander" : "enemy-commander"}`}
                      aria-label={`${commander.name} ${commander.officerName} 兵力${commander.troops}`}
                      transform={`translate(${px(commander.x, commander.y) + CELL / 2 + offset}, ${py(commander.x, commander.y) + CELL / 2 + offset})`}
                    >
                      <title>{commander.name}・{commander.officerName} · {commander.troops}兵{observedEnemyOfficer && ` · ${observedEnemyOfficer.tendency}`}</title>
                      <circle r={sharesTileWithUnit ? 10 : 13} />
                      <text y="4" textAnchor="middle" className="commander-label">総</text>
                      <text y={sharesTileWithUnit ? 16 : 25} textAnchor="middle" className="unit-count">{commander.troops}</text>
                    </g>
                  );
                })}
              </g>

              {!frame && view.knownEnemies
                .filter((enemy) => !view.visibleEnemies.some((visible) => visible.unitId === enemy.unitId))
                .map((enemy) => {
                const age = view.time - enemy.observedAt;
                const sharesTileWithCommander = view.commanders.some(
                  (commander) => commander.faction === "enemy" && commander.x === enemy.x && commander.y === enemy.y,
                );
                const offset = sharesTileWithCommander ? 9 : 0;
                return (
                  <g
                    key={`known-${enemy.unitId}`}
                    className="unit-marker known-enemy"
                    opacity={Math.max(0.35, 1 - age / 500)}
                    transform={`translate(${px(enemy.x, enemy.y) + CELL / 2 + offset}, ${py(enemy.x, enemy.y) + CELL / 2 + offset})`}
                    pointerEvents="none"
                  >
                    <circle r={sharesTileWithCommander ? 10 : 13} />
                    <title>{enemy.name}{enemy.officerName && ` · ${enemy.officerName}（${enemy.officerTendency}）`} · {formatElapsedTime(age)}の情報</title>
                    <text y="4" textAnchor="middle">敵</text>
                    <text y={sharesTileWithCommander ? 16 : 25} textAnchor="middle" className="unit-count">
                      約{enemy.estimatedTroops}
                    </text>
                    {view.mode === "hard" && (
                      <text y={sharesTileWithCommander ? 27 : 36} textAnchor="middle" className="report-age">
                        {formatElapsedTime(age)}
                      </text>
                    )}
                  </g>
                );
              })}

              {!frame && view.visibleEnemies.map((enemy) => {
                const officer = view.visibleEnemyOfficers.find((candidate) => candidate.unitId === enemy.unitId);
                const sharesTileWithCommander = view.commanders.some(
                  (commander) => commander.faction === "enemy" && commander.x === enemy.x && commander.y === enemy.y,
                );
                const offset = sharesTileWithCommander ? 9 : 0;
                return (
                  <g
                    key={`visible-${enemy.unitId}`}
                    className="unit-marker known-enemy visible-enemy"
                    transform={`translate(${px(enemy.x, enemy.y) + CELL / 2 + offset}, ${py(enemy.x, enemy.y) + CELL / 2 + offset})`}
                    pointerEvents="none"
                    aria-label={`視認中の敵 (${enemy.x + 1}, ${enemy.y + 1})`}
                  >
                    {officer && <title>{officer.officerName}（{officer.tendency}）</title>}
                    <circle r={sharesTileWithCommander ? 10 : 13} />
                    <text y="4" textAnchor="middle">敵</text>
                    <text y={sharesTileWithCommander ? 16 : 25} textAnchor="middle" className="unit-count">
                      約{view.visibleEnemyEstimates.find((estimate) => estimate.unitId === enemy.unitId)?.estimatedTroops}
                    </text>
                  </g>
                );
              })}

              {frame && frame.units.filter((unit) => unit.troops > 0).map((unit) => (
                <g
                  key={unit.id}
                  className={`unit-marker ${unit.faction === "player" ? "friendly-unit" : "known-enemy actual-enemy"}`}
                  transform={`translate(${px(unit.x, unit.y) + CELL / 2}, ${py(unit.x, unit.y) + CELL / 2})`}
                  pointerEvents="none"
                >
                  <title>{unit.name} · {unit.troops}兵</title>
                  <circle r="13" />
                  <text y="4" textAnchor="middle">{unit.faction === "player" ? unit.name.slice(0, 1) : "敵"}</text>
                  <text y="25" textAnchor="middle" className="unit-count">{unit.troops}</text>
                </g>
              ))}

              {!frame && view.units.filter((unit) => unit.troops > 0).map((unit) => {
                const sharesTileWithCommander = view.commanders.some(
                  (commander) => commander.faction === "player" && commander.x === unit.x && commander.y === unit.y,
                );
                const offset = sharesTileWithCommander ? 9 : 0;
                return (
                  <g
                    key={unit.id}
                    className={`unit-marker friendly-unit ${unit.reportedAt !== null ? "reported" : ""} ${selectedUnitId === unit.id ? "selected" : ""}`}
                    transform={`translate(${px(unit.x, unit.y) + CELL / 2 + offset}, ${py(unit.x, unit.y) + CELL / 2 + offset})`}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (wizard === "unit" || (wizard === null && infoPanel === null)) selectUnit(unit.id);
                      else handleTileClick({ x: unit.x, y: unit.y });
                    }}
                    role={wizard === "unit" || (wizard === null && infoPanel === null && view.status === "playing") ? "button" : undefined}
                    tabIndex={wizard === "unit" || (wizard === null && infoPanel === null && view.status === "playing") ? 0 : undefined}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter" && event.key !== " ") return;
                      event.preventDefault();
                      if (wizard === "unit" || (wizard === null && infoPanel === null)) selectUnit(unit.id);
                      else handleTileClick({ x: unit.x, y: unit.y });
                    }}
                    aria-label={`${unit.name}・${view.officers.find((officer) => officer.id === unit.officerId)?.name ?? ""}を選択${unit.reportedAt !== null ? `（${formatElapsedTime(view.time - unit.reportedAt)}の報告）` : ""}`}
                  >
                    {unit.reportedAt !== null && (
                      <title>{unit.name} · {formatElapsedTime(view.time - unit.reportedAt)}の報告時点の位置</title>
                    )}
                    <circle r={sharesTileWithCommander ? 10 : 13} />
                    <text y="4" textAnchor="middle">{unit.name.slice(0, 1)}</text>
                    <text y={sharesTileWithCommander ? 16 : 25} textAnchor="middle" className={`unit-count ${lossFlashes[unit.id] ? "troop-loss" : ""}`}>
                      {unit.troops}
                    </text>
                    {unit.reportedAt !== null && (
                      <text y={sharesTileWithCommander ? 27 : 36} textAnchor="middle" className="report-age">
                        {formatElapsedTime(view.time - unit.reportedAt)}
                      </text>
                    )}
                    {lossFlashes[unit.id] && (
                      <text key={lossFlashes[unit.id].seq} y="-24" textAnchor="middle" className="troop-loss-popup">
                        −{lossFlashes[unit.id].amount}
                      </text>
                    )}
                  </g>
                );
              })}

              {!frame && [...commandMarkersByDestination.values()].flatMap((markers) =>
                markers.flatMap((marker, index) => {
                  if (!marker.target) return [];
                  const spread = markers.length > 1;
                  const angle = -Math.PI / 2 + 2 * Math.PI * index / markers.length;
                  const offsetX = spread ? Math.cos(angle) * 12 : CELL / 2 - 9;
                  const offsetY = spread ? Math.sin(angle) * 12 : -CELL / 2 + 9;
                  return (
                    <g
                      key={marker.unitId}
                      className={`command-destination-marker command-color-${marker.colorIndex}${spread ? " small" : ""}`}
                      transform={`translate(${px(marker.target.x, marker.target.y) + CELL / 2 + offsetX}, ${py(marker.target.x, marker.target.y) + CELL / 2 + offsetY})`}
                      pointerEvents="none"
                      aria-label={`${marker.unitName}の命令目的地 (${marker.target.x + 1}, ${marker.target.y + 1})`}
                    >
                      <title>{marker.unitName}の命令目的地</title>
                      <circle r={spread ? 4.5 : 9} />
                      <text y={spread ? 2 : 3} textAnchor="middle">{marker.unitName.slice(0, 1)}</text>
                    </g>
                  );
                }),
              )}

              <g className="combat-arrows">
                {combatArrows.map((arrow) => (
                  <line
                    key={`halo-${arrow.attackerUnitId}-${arrow.targetUnitId}`}
                    className="combat-arrow-halo"
                    x1={arrow.x1}
                    y1={arrow.y1}
                    x2={arrow.x2}
                    y2={arrow.y2}
                    pointerEvents="none"
                  />
                ))}
                {combatArrows.map((arrow) => (
                  <line
                    key={`${arrow.attackerUnitId}-${arrow.targetUnitId}`}
                    className={`combat-arrow ${arrow.faction}${arrow.description ? " reported" : ""}`}
                    x1={arrow.x1}
                    y1={arrow.y1}
                    x2={arrow.x2}
                    y2={arrow.y2}
                    markerEnd={`url(#${arrow.faction}-attack-arrowhead)`}
                    pointerEvents="none"
                    aria-label={arrow.description ?? undefined}
                  >
                    {arrow.description && <title>{arrow.description}</title>}
                  </line>
                ))}
              </g>

              {!frame && view.scouts
                .filter((scout) => !scout.completed)
                .map((scout) => (
                  <g
                    key={scout.id}
                    className="scout-marker"
                    transform={`translate(${px(scout.x, scout.y) + CELL / 2}, ${py(scout.x, scout.y) + CELL / 2})`}
                    pointerEvents="none"
                  >
                    <circle r="9" />
                    <text y="4" textAnchor="middle">斥</text>
                  </g>
                ))}

              {!frame && view.messengers.map((messenger) => (
                  <g
                    key={messenger.id}
                    className="messenger-marker"
                    transform={`translate(${px(messenger.x, messenger.y) + CELL / 2}, ${py(messenger.x, messenger.y) + CELL / 2})`}
                    pointerEvents="none"
                  >
                    <circle r="7" />
                    <text y="4" textAnchor="middle">伝</text>
                  </g>
                ))}
            </svg>
          </div>
          {!portrait && battleBanner}
          {!portrait && combatReports}
          {!portrait && mapFootnote}
        </section>

      </div>
      {(wizard === "type" || wizard === "order" || wizard === "policy") && view.status === "playing" && (
        <div className="modal-backdrop">
          {/* eslint-disable-next-line jsx-a11y-x/no-noninteractive-element-interactions -- The dialog handles bubbled keyboard events for focus management. */}
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="wizard-title"
            onKeyDown={(event) => handleModalKeyDown(event, () => setWizard(null))}>
            <div className="modal-heading">
              <h2 id="wizard-title">{wizard === "type" ? "新規軍令" : wizard === "order" ? "命令を選択" : "敵を発見したら"}</h2>
              <button onClick={() => setWizard(null)} aria-label="軍令を閉じる">×</button>
            </div>
            {wizard !== "type" && selectedUnit && <>
              <p>{selectedUnit.name} · {view.officers.find((officer) => officer.id === selectedUnit.officerId)?.name}</p>
              <section className="selected-unit-status" role="group" aria-label={`${selectedUnit.name}の状態`}>
                <p>兵力 {selectedUnit.troops} · 士気 {selectedUnit.morale} · 疲労 {selectedUnit.fatigue}</p>
                {selectedUnit.reportedAt !== null && (
                  <p>{formatElapsedTime(view.time - selectedUnit.reportedAt)}の報告（現在の状況ではありません）</p>
                )}
                {selectedUnit.activity && selectedUnit.activityReportedAt !== null && (
                  <p>行動：{activityLabels[selectedUnit.activity]}（{formatElapsedTime(view.time - selectedUnit.activityReportedAt)}の報告）</p>
                )}
                <p>現在の命令：{selectedUnit.order
                  ? `${orderLabels[selectedUnit.order.kind]}${selectedUnit.order.encounterPolicy ? `（${encounterLabels[selectedUnit.order.encounterPolicy]}）` : ""}`
                  : "なし"}</p>
              </section>
            </>}
            <div className="wizard-options">
              {wizard === "type" && <>
                <button onClick={() => setWizard("scout-target")} disabled={preparing || scoutBlocked}>
                  斥候を派遣{preparing && <span className="option-description">開戦前は派遣できません。</span>}
                  {!preparing && view.scoutDispatch.limited && (
                    <span className="option-description" role="status">
                      {scoutBlocked
                        ? `派遣できません：同時派遣上限（${view.scoutDispatch.max}隊）。報告が届くまで枠は空きません。`
                        : `あと${view.scoutDispatch.remaining}隊派遣できます（上限${view.scoutDispatch.max}隊）。`}
                    </span>
                  )}
                </button>
                <button onClick={() => setWizard("unit")}>武将に命令</button>
              </>}
              {wizard === "order" && (Object.entries(orderLabels) as [OrderKind, string][]).map(([kind, label]) => (
                <button key={kind} disabled={kind === "withdraw" && preparing}
                  onClick={() => {
                    if (kind === "withdraw") { orderWithdraw(); return; }
                    setOrderKind(kind); setWizard("policy");
                  }}>
                  <strong>{label}</strong>
                  <span className="option-description">{orderDescriptions[kind]}</span>
                </button>
              ))}
              {wizard === "policy" && (Object.entries(encounterLabels) as [EncounterPolicy, string][]).map(([policy, label]) => (
                <button key={policy} onClick={() => choosePolicy(policy)}>{label}</button>
              ))}
            </div>
            {wizard === "policy" && <p className="instruction">「仕掛けるな」は敵を追いかけず、その場で待機します。隣接した敵には攻撃します。迂回できない場合は待機します。</p>}
            {error && <p className="error-message" role="alert">{error}</p>}
            {wizard !== "type" && <button className="modal-back" onClick={() => { setError(""); setWizard(wizard === "policy" ? "order" : "unit"); }}>戻る</button>}
            {wizard !== "type" && <button className="modal-back" onClick={() => { setWizard(null); setSelectedUnitId(null); setError(""); }}>取消</button>}
          </section>
        </div>
      )}
    </main>
    {infoPanel && (
        <div className={`modal-backdrop ${hardInterrupted && infoPanel === "help" ? "hard-pause-help-backdrop" : ""}`}>
          {/* eslint-disable-next-line jsx-a11y-x/no-noninteractive-element-interactions -- The dialog handles bubbled keyboard events for focus management. */}
          <section className={`modal info-modal ${infoPanel === "battle" ? "battle-modal" : ""}`}
            role="dialog" aria-modal="true" aria-labelledby="info-title"
            onKeyDown={(event) => handleModalKeyDown(event, () => setInfoPanel(null))}>
            <div className="modal-heading">
              <h2 id="info-title">{{ units: "味方部隊", reports: "斥候報告", log: "戦況記録", replay: "種明かしの詳細", battle: "新しい軍議", help: "ヘルプ" }[infoPanel]}</h2>
              <button onClick={() => setInfoPanel(null)} aria-label="閉じる">×</button>
            </div>
            {(infoPanel === "battle" || infoPanel === "help") && <>
              <section className="briefing-section" aria-labelledby="victory-conditions">
                <h3 id="victory-conditions">勝利条件</h3>
                <p>敵総大将を倒して敵本陣を占拠すれば勝利、自総大将が倒されて自本陣を占拠されれば敗北です。</p>
              </section>
              <section className="briefing-section" aria-labelledby="basic-rules">
                <h3 id="basic-rules">基本ルール</h3>
                <ul>
                  <li>両軍の本陣には総大将（兵力100名）がいます。地図の「総」は総大将で、兵力は常に表示されます。</li>
                  <li>総大将は本陣から動かず命令できません。倒されて本陣を占拠すると勝敗が決まります。</li>
                  <li>敵の位置は、味方の視認や斥候の報告で分かります。</li>
                  <li>命令は伝令が届けて初めて有効になります。</li>
                  <li>命令が届くまでは、武将が状況に応じて独自に行動します。</li>
                </ul>
              </section>
              {infoPanel === "help" && <p>ヘルプを表示している間は対局の時間が止まります。閉じても、手動で停止していた場合は停止状態を維持します。</p>}
              {infoPanel === "battle" && <>
              <fieldset className="mode-choice">
                <legend>難易度モード</legend>
                {(Object.keys(modeLabels) as GameMode[]).map((mode) => (
                  <label key={mode}>
                    <input type="radio" name="game-mode" value={mode} checked={selectedMode === mode}
                      onChange={() => setSelectedMode(mode)} />
                    <span><strong>{modeLabels[mode]}</strong><br />{modeDescriptions[mode]}</span>
                  </label>
                ))}
                <p className="instruction">選んだモードは次に開始する対局に適用されます。対局中のモードは変更できません。</p>
              </fieldset>
              <h3 className="battle-choice-heading">戦場を選択</h3>
              <p>戦場を選ぶと編成画面に進み、決めた編成で新しい対局を始めます。対局中に選び直すと現在の戦いは終了します。</p>
              <div className="wizard-options">
                {Object.values(BATTLES).map((option) => (
                  <button key={option.id} onClick={() => openFormation(option.id)}>
                    <strong>{option.name}の編成を決める</strong><br />{option.description}
                  </button>
                ))}
              </div>
              </>}
            </>}
            {infoPanel === "units" && <ul className="report-list">
              {view.commanders.filter((commander) => commander.faction === "player").map((commander) => (
                <li key={commander.id}>
                  <div className="report-title"><strong>{commander.name} · {commander.officerName}</strong></div>
                  <p>{commander.troops}兵 · 本陣を守備</p>
                  <p>命令対象外</p>
                  <OfficerSummary officer={view.playerCommanderOfficer} />
                </li>
              ))}
              {view.units.map((unit) => {
                const officer = view.officers.find((candidate) => candidate.id === unit.officerId);
                const commandMarker = commandMarkersByUnit.get(unit.id);
                return <li key={unit.id}>
                  <div className="report-title"><strong>{unit.name} · {officer?.name}</strong></div>
                  <p>{unit.troops}兵 · 士気 {unit.morale} · 疲労 {unit.fatigue}</p>
                  {unit.reportedAt !== null && (
                    <p>{formatElapsedTime(view.time - unit.reportedAt)}の報告 · 位置 ({unit.x + 1}, {unit.y + 1})</p>
                  )}
                  {unit.activity && unit.activityReportedAt !== null && (
                    <p>行動：{activityLabels[unit.activity]}（{formatElapsedTime(view.time - unit.activityReportedAt)}の報告）</p>
                  )}
                  <p>現在の命令：{unit.order ? `${orderLabels[unit.order.kind]}${unit.order.encounterPolicy ? `（${encounterLabels[unit.order.encounterPolicy]}）` : ""}` : "なし"}</p>
                  {commandMarker && <>
                    <p>命令の目的地：{commandMarker.target
                      ? `(${commandMarker.target.x + 1}, ${commandMarker.target.y + 1})`
                      : "命令到着時の現在地"}</p>
                    <p>{commandMarker.pending
                      ? commandMarker.pending.arrivalEstimateSeconds !== null
                        ? view.mode === "hard"
                          ? `帰還報告の到着見込み：あと約${commandMarker.pending.arrivalEstimateSeconds}秒`
                          : `伝令の到着見込み：あと約${commandMarker.pending.arrivalEstimateSeconds}秒`
                        : "帰還報告の到着見込みは不明"
                      : "命令の到着見込み：到着済み"}</p>
                  </>}
                  {officer && <OfficerSummary officer={officer} />}
                </li>;
              })}
            </ul>}
            {infoPanel === "reports" && (view.reports.length === 0 ? <p>報告はまだありません。斥候を派遣してください。</p> :
              <ul className="report-list">{[...view.reports].reverse().map((report) => <li key={report.id}>
                {report.kind === "clear" ? <div className="report-title"><strong>異常なし</strong></div> : <>
                  <div className="report-title"><strong>{report.name}</strong><span>信頼度 {report.confidence}%</span></div>
                  {report.officerName && <p>敵将：{report.officerName}（{report.officerTendency}）</p>}
                  <p>兵力推定 {report.estimatedTroops}（幅 {report.estimatedRange[0]}〜{report.estimatedRange[1]}）</p>
                </>}
                <p>{formatScoutReport(report)}</p>
                <small>{formatElapsedTime(view.time - report.observedAt)}の情報</small>
              </li>)}</ul>)}
            {infoPanel === "reports" && (
              view.visibleEnemyOfficers.length > 0 ||
              view.knownEnemies.some((enemy) => enemy.officerName)
            ) && (
              <section className="briefing-section" aria-labelledby="known-enemy-officers-heading">
                <h3 id="known-enemy-officers-heading">把握している敵将</h3>
                <ul className="report-list">
                  {view.visibleEnemyOfficers.map((officer) => (
                    <li key={officer.unitId}>{officer.officerName}（{officer.tendency}）</li>
                  ))}
                  {view.knownEnemies
                    .filter((enemy) =>
                      enemy.officerName &&
                      !view.visibleEnemyOfficers.some((officer) => officer.unitId === enemy.unitId),
                    )
                    .map((enemy) => (
                      <li key={enemy.unitId}>{enemy.name} · {enemy.officerName}（{enemy.officerTendency}）</li>
                    ))}
                </ul>
              </section>
            )}
            {infoPanel === "log" && <ul className="event-list">{[...view.events].reverse().map((event) => {
              if (event.kind === "route" && !event.firstDiscoveries?.length) {
                return event.id === latestRouteId ? <RouteGroup key="route-group" events={routeEvents} /> : null;
              }
              return <li key={event.id}><time>{formatTime(event.time)}</time><span>{event.text}</span></li>;
            })}</ul>}
            {infoPanel === "replay" && replay && frame && <>
              <p>{replay.outcome}</p>
              <h3>この時刻の部隊</h3>
              <ul className="replay-units">{frame.units.map((unit) => <li key={unit.id}>
                <span>{unit.faction === "player" ? "味方" : "敵"} · {unit.name}</span>
                <span>{unit.troops > 0 ? `${unit.troops}兵 · (${unit.x + 1}, ${unit.y + 1})` : "潰走"}</span>
              </li>)}</ul>
              <h3>実際の出来事（選択するとその時刻へ移動）</h3>
              <ol className="replay-events">{replay.events.map((event) => <li key={event.id}>
                <button onClick={() => {
                  const index = replay.frames.findIndex((item) => item.time >= event.time);
                  setReplayIndex(index === -1 ? replay.frames.length - 1 : index);
                  setInfoPanel(null);
                }}><time>{formatTime(event.time)}</time><span>{event.text}</span></button>
              </li>)}</ol>
            </>}
          </section>
        </div>
      )}
    {formationDraft && (
      <div className="modal-backdrop">
        <FormationDialog
          battleId={formationDraft.battleId}
          troops={formationDraft.troops}
          onChange={(troops) => setFormationDraft({ battleId: formationDraft.battleId, troops })}
          onConfirm={() => resetGame(formationDraft.battleId, formationDraft.troops)}
          onQuick={() => resetGame(formationDraft.battleId, defaultFormation(formationDraft.battleId))}
          onBack={() => { setFormationDraft(null); setInfoPanel("battle"); }}
          onKeyDown={(event) => handleModalKeyDown(event, () => { setFormationDraft(null); setInfoPanel("battle"); })}
        />
      </div>
    )}
    {hardInterrupted && (
      /* eslint-disable-next-line jsx-a11y-x/no-noninteractive-element-interactions -- The dialog handles bubbled keyboard events for focus management. */
      <section
        className="hard-pause-overlay"
        role="dialog"
        aria-modal={infoPanel !== "help"}
        aria-labelledby="hard-pause-title"
        onKeyDown={(event) => handleModalKeyDown(event, () => {})}
      >
        <div className="hard-pause-content">
          <h2 id="hard-pause-title">中断中</h2>
          <p>再開すると戦場の時間が進みます。</p>
          <div className="hard-pause-actions">
            <button className="primary-button" onClick={() => setPaused(false)}>▶ 再開</button>
            <button className="reset-button" onClick={() => setInfoPanel("help")}>ヘルプ</button>
          </div>
        </div>
      </section>
    )}
    </>
  );
}

export default App;
