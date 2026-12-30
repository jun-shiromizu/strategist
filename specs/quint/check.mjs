// Quint検証の実行スクリプト。CIとローカルで同じコマンドを使う。
// 使い方: node specs/quint/check.mjs <static|bounded>
//   static : 型チェックとシナリオ（全PRで実行）
//   bounded: 有界探索・TLC・意図的な誤実装の検出（specs/** または src/game/** の変更PRで実行）
import { spawnSync } from "node:child_process";

const QUINT = ["--yes", "@informalsystems/quint@0.35.0"];
const MODEL = "specs/quint/info-separation.qnt";
const TEST = "specs/quint/info-separation-test.qnt";
const DISCOVERY_MODEL = "specs/quint/first-discovery.qnt";
const DISCOVERY_TEST = "specs/quint/first-discovery-test.qnt";
const SAFETY =
  "I1_unreportedEnemyHidden,I2_friendlyDisplayNotAheadOfReport,I3_staleReportsDoNotRollback,I4_orderWaitsForCourier,I6_scoutLimitAndUniqueTargets,I7_scoutAndOrderFactsWaitForReport";
const FORMATION_MODEL = "specs/quint/formation.qnt";
const FORMATION_TEST = "specs/quint/formation-test.qnt";
const FORMATION_SAFETY =
  "I9a_knownStateOnlyReported,I9b_unitListOnlyReported,I9c_startScreenHidesFormation,I9d_battleLogOnlyReported,formationIsValid";
const LIVENESS = ["--backend", "tlc", "--init", "courierLivenessInit", "--step", "step"];

const quint = (...args) => ["npx", ...QUINT, ...args];
const mutant = (step, invariant, maxSteps) =>
  quint("verify", TEST, "--main", "info_separation_test", "--step", step, "--invariants", invariant, `--max-steps=${maxSteps}`);

const formationMutant = (step, invariant, maxSteps) =>
  quint("verify", FORMATION_TEST, "--main", "formation_test", "--step", step, "--invariants", invariant, `--max-steps=${maxSteps}`);

const checks = {
  static: [
    { name: "型チェック（モデル）", cmd: quint("typecheck", MODEL) },
    { name: "型チェック（シナリオ）", cmd: quint("typecheck", TEST) },
    { name: "シナリオ", cmd: quint("test", "--backend", "typescript", TEST) },
    { name: "型チェック（初発見モデル）", cmd: quint("typecheck", DISCOVERY_MODEL) },
    { name: "型チェック（初発見シナリオ）", cmd: quint("typecheck", DISCOVERY_TEST) },
    { name: "初発見シナリオ", cmd: quint("test", "--backend", "typescript", DISCOVERY_TEST) },
    { name: "型チェック（編成モデル）", cmd: quint("typecheck", FORMATION_MODEL) },
    { name: "型チェック（編成シナリオ）", cmd: quint("typecheck", FORMATION_TEST) },
    { name: "編成シナリオ", cmd: quint("test", "--backend", "typescript", FORMATION_TEST) },
  ],
  bounded: [
    { name: "有界探索 I1〜I4・I6・I7", cmd: quint("verify", MODEL, "--invariants", SAFETY, "--max-steps=5") },
    {
      name: "有界探索 I8（初発見判定）",
      cmd: quint("verify", DISCOVERY_MODEL, "--invariants", "I8_firstDiscoveryUsesArrivedInformation", "--max-steps=5"),
    },
    { name: "有界探索 I9（敵編成の情報分離）", cmd: quint("verify", FORMATION_MODEL, "--invariants", FORMATION_SAFETY, "--max-steps=8") },
    { name: "TLC I5", cmd: quint("verify", MODEL, ...LIVENESS, "--temporal", "I5_couriersEventuallyReturn") },
    // 誤実装は反例が見つかって失敗しなければならない（検査が空虚でないことの確認）。
    { name: "誤実装 leakStep → I1", cmd: mutant("leakStep", "I1_unreportedEnemyHidden", 1), mustFail: true },
    { name: "誤実装 leakAfterReportStep → I1", cmd: mutant("leakAfterReportStep", "I1_unreportedEnemyHidden", 4), mustFail: true },
    { name: "誤実装 buggyAllyDisplayStep → I2", cmd: mutant("buggyAllyDisplayStep", "I2_friendlyDisplayNotAheadOfReport", 4), mustFail: true },
    { name: "誤実装 buggyRollbackStep → I3", cmd: mutant("buggyRollbackStep", "I3_staleReportsDoNotRollback", 7), mustFail: true },
    { name: "誤実装 buggyOrderStep → I4", cmd: mutant("buggyOrderStep", "I4_orderWaitsForCourier", 1), mustFail: true },
    { name: "誤実装 leakScoutPositionStep → I7", cmd: mutant("leakScoutPositionStep", "I7_scoutAndOrderFactsWaitForReport", 2), mustFail: true },
    { name: "誤実装 leakScoutTurnBackStep → I7", cmd: mutant("leakScoutTurnBackStep", "I7_scoutAndOrderFactsWaitForReport", 4), mustFail: true },
    { name: "誤実装 leakOrderArrivalStep → I7", cmd: mutant("leakOrderArrivalStep", "I7_scoutAndOrderFactsWaitForReport", 2), mustFail: true },
    { name: "誤実装 leakOrderPositionStep → I7", cmd: mutant("leakOrderPositionStep", "I7_scoutAndOrderFactsWaitForReport", 2), mustFail: true },
    {
      name: "誤実装 stepWithActualStateLeak → I8",
      cmd: quint("verify", DISCOVERY_MODEL, "--step", "stepWithActualStateLeak", "--invariants", "I8_firstDiscoveryUsesArrivedInformation", "--max-steps=3"),
      mustFail: true,
    },
    {
      name: "誤実装 stepWithLatestObservationBug → I8",
      cmd: quint("verify", DISCOVERY_MODEL, "--step", "stepWithLatestObservationBug", "--invariants", "I8_firstDiscoveryUsesArrivedInformation", "--max-steps=5"),
      mustFail: true,
    },
    { name: "誤実装 leakStartScreenCountStep → I9c", cmd: formationMutant("leakStartScreenCountStep", "I9c_startScreenHidesFormation", 1), mustFail: true },
    { name: "誤実装 leakUnitListRowsStep → I9b", cmd: formationMutant("leakUnitListRowsStep", "I9b_unitListOnlyReported", 1), mustFail: true },
    { name: "誤実装 leakBattleLogCountStep → I9d", cmd: formationMutant("leakBattleLogCountStep", "I9d_battleLogOnlyReported", 1), mustFail: true },
    { name: "誤実装 leakKnownFormationStep → I9a", cmd: formationMutant("leakKnownFormationStep", "I9a_knownStateOnlyReported", 1), mustFail: true },
    { name: "誤実装 leakAllocationOnReportStep → I9a", cmd: formationMutant("leakAllocationOnReportStep", "I9a_knownStateOnlyReported", 5), mustFail: true },
    { name: "誤実装 leakGeneralOnDispatchStep → I9a", cmd: formationMutant("leakGeneralOnDispatchStep", "I9a_knownStateOnlyReported", 5), mustFail: true },
    { name: "誤実装 leakVisibilityByCorpsCountStep → I9a", cmd: formationMutant("leakVisibilityByCorpsCountStep", "I9a_knownStateOnlyReported", 5), mustFail: true },
    {
      name: "誤実装 buggyArrivalSkipStep → I5",
      cmd: quint("verify", TEST, "--backend", "tlc", "--main", "info_separation_test", "--init", "courierLivenessInit", "--step", "buggyArrivalSkipStep", "--temporal", "I5_couriersEventuallyReturn"),
      mustFail: true,
    },
  ],
};

const mode = process.argv[2];
if (!checks[mode]) {
  console.error("使い方: node specs/quint/check.mjs <static|bounded>");
  process.exit(2);
}

const failures = [];
for (const { name, cmd, mustFail = false } of checks[mode]) {
  console.log(`\n=== ${name}${mustFail ? "（失敗が期待される）" : ""} ===`);
  const [bin, ...args] = cmd;
  const { status, error, stdout, stderr } = spawnSync(bin, args, {
    stdio: mustFail ? "pipe" : "inherit",
    encoding: "utf8",
  });
  if (error) {
    failures.push(`${name}: 実行できません (${error.message})`);
  } else if (mustFail && !(status !== 0 && /found a counterexample/i.test(`${stdout}${stderr}`))) {
    // 型エラーなど反例以外の理由で失敗した場合も、検出できたとは扱わない。
    failures.push(`${name}: 反例が検出されませんでした (終了コード ${status})`);
    console.error(`${stdout}${stderr}`);
  } else if (!mustFail && status !== 0) {
    failures.push(`${name}: 失敗しました (終了コード ${status})`);
  } else {
    console.log("OK");
  }
}

if (failures.length > 0) {
  console.error(`\nQuint検証に失敗しました:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log(`\nQuint検証(${mode})がすべて成功しました。`);
