import type { IntelligenceReport } from "./model";

export function formatTime(seconds: number): string {
  const hours = 6 + Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
}

export function formatScoutReport(report: IntelligenceReport): string {
  const context = report.scoutContext;
  const timing = `観測 ${formatTime(report.observedAt)} · 到着 ${report.arrivedAt === null ? "未到着" : formatTime(report.arrivedAt)}。`;
  if (!context) return `${report.kind === "clear" ? "異常なし" : report.name}の斥候報告が本陣に到着しました。${timing}`;

  const destination = `目的地：地点 (${context.destination.x + 1}, ${context.destination.y + 1})。`;
  const position = `地点 (${context.position.x + 1}, ${context.position.y + 1})`;
  if (report.kind === "clear") {
    return `斥候報告が本陣に到着しました。${destination}到達地点：${position}。帰還理由：目的地到達（異常なし）で帰還。${timing}`;
  }
  const reason = context.returnReason === "destination-reached"
    ? "目的地到達後に帰還（帰還途中に敵発見）"
    : "敵発見のため帰還";
  return `${report.name}の斥候報告が本陣に到着しました。${destination}発見場所（斥候）：${position}。敵の位置：地点 (${report.x + 1}, ${report.y + 1})。帰還理由：${reason}。${timing}`;
}
