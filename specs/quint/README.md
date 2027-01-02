# Quint：情報分離と伝令

## 範囲と抽象化

要求から書いた日本語不変条件は [`invariants.md`](./invariants.md) を正本とする。ここに置くQuintモデルは、ハードモードの情報秘匿・味方伝令と、両モードに共通する命令伝達・報告鮮度だけを扱う。味方部隊2隊、敵1隊、斥候3隊の候補、3ゾーン（本陣・中間・敵地）に縮約し、戦闘、マップ上の経路、移動時間、兵種などは扱わない。`ALLY_SEES_ENEMY` を真に固定し、味方が敵を視認しても本陣には伝令到着前に漏れないことを検査する。自総大将の直接視認は即時に既知化する。

命令モデルは伝令到着前に新命令が有効にならない不変条件4を検査する。到着後の移動・遭遇時行動・完了後待機はゲームエンジンのルールであり、このモデルの抽象化対象外である。Issue #102では不変条件4の意味を変えず、その到着後挙動を実装テストで検証する。

斥候報告は派遣時のスナップショットを保持し、到着時にだけプレイヤー状態を更新する。同時刻またはより新しい情報を反映し、古い報告は遅れて到着しても上書きしない。味方部隊の報告時刻も同じ規則で扱う。命令は伝令の到着時だけ有効化する。伝令状態の遷移は移動中→到着→帰還中→帰還済みで、捕捉状態への遷移をモデルに含めない。

## 不変条件との1対1対応

| `invariants.md` | Quintプロパティ | 対応シナリオ |
|---|---|---|
| 1. 未報告の敵情報は本陣に漏れない | `I1_unreportedEnemyHidden` | `scenarioATest`, `generalSightExceptionTest` |
| 2. 味方表示は届いた報告まで | `I2_friendlyDisplayNotAheadOfReport` | `scenarioCTest` |
| 3. 古い報告は新情報を巻き戻さない | `I3_staleReportsDoNotRollback` | `scenarioCTest` |
| 4. 命令は伝令到着前に効力を持たない | `I4_orderWaitsForCourier` | `scenarioBTest` |
| 5. 各派遣の味方伝令は段階を飛ばさず到着・帰還する | `I5_couriersEventuallyReturn` | `scoutReturnTest`, `skipThenRedispatchTest` |
| 6. 斥候は最大2隊、派遣先重複なし | `I6_scoutLimitAndUniqueTargets` | `scenarioDLimitTest`, `duplicateScoutTargetTest` |
| 7. 斥候・伝令の位置と命令到達は帰還報告まで既知状態に現れない | `I7_scoutAndOrderFactsWaitForReport` | `scenarioETest`, `scenarioFTest`, `redispatchClearsScoutViewTest` |
| 8. 敵の初発見イベントは到着済み情報だけで判定する | `I8_firstDiscoveryUsesArrivedInformation`（`first-discovery.qnt`） | `scenarioGTest`, `scenarioHTest`, `scenarioDirectSightTest`, `scenarioITest`, `scenarioNoSkippingPendingReportsTest`（`first-discovery-test.qnt`） |
| 9. 敵の編成は報告到着まで現れない（ハード） | `I9a_knownStateOnlyReported`, `I9b_unitListOnlyReported`, `I9c_startScreenHidesFormation`, `I9d_battleLogOnlyReported`（`formation.qnt`、合成は`I9_enemyFormationWaitsForReport`） | `noFormationVisibleBeforeBattleTest`, `noFormationVisibleForDispersedTest`, `pendingReportRevealsNothingTest`, `deliveredReportRevealsOnlyThatCorpsTest`, `sameRowsForDifferentCorpsCountTest`（`formation-test.qnt`） |

不変条件1の例外は、自総大将の直接視認だけである。イージー固有の味方視認共有、敵伝令、斥候の捕獲、実際の経路移動はこの段階の対象外。具体例Cの09:55／10:00は順序関係を検査するための離散時刻0／1に対応する。

## 実行

Node.js/npm が利用できる環境で、Quint CLI 0.35.0を一時実行する。依存関係やプロジェクトのpackage manifestは変更しない。TLCとApalacheにはJava 21以上が必要。

CIと同じ検証は次のコマンドで一括実行できる（`check.mjs`が以下の個別コマンドと同じ検査を行う）。`static`は型チェックとシナリオ、`bounded`は有界探索・TLC・下記の誤実装検出である。CIは`static`を全PRで、`bounded`を`specs/**`または`src/game/**`を変更したPRでのみ実行し、夜間実行はしない（`.github/workflows/quint-verification.yml`）。更新手順は`.github/skills/formal-spec-maintenance/SKILL.md`を参照。

```sh
node specs/quint/check.mjs static
node specs/quint/check.mjs bounded
```

不変条件8は、敵ごとの既知状態、未到着／到着済み報告、初発見イベントを分けた `first-discovery.qnt` で検査する。既知集合は到着済み報告と直接視認履歴から導出し、I8は既知状態の出自に加え、報告到着履歴から独立に初回到着バッチの最早観測イベントを検証する。報告は観測時刻が到着時刻を超えないこと、未処理のより早い到着時刻を飛ばせないことをモデルで制約する。同時到着の同一敵報告は最も早い観測時刻の一つの初発見イベントへ集約する。実状態の敵集合は意図的にモデルに置くが、I8の判定式では参照しない。`first-discovery-test.qnt` のGは既知敵の再通知抑止と別敵の初発見、Hは未到着報告を除外した初発見、`scenarioDirectSightTest` は総大将の直接視認による既知状態、Iは同時到着中の最早観測選択を検査する。`check.mjs bounded` には、実状態を既知集合に混ぜる誤実装と同時到着バッチの最遅観測を選ぶ誤実装の反例検出も含む。

```sh
npx --yes @informalsystems/quint@0.35.0 typecheck specs/quint/info-separation-test.qnt
npx --yes @informalsystems/quint@0.35.0 test specs/quint/info-separation-test.qnt
npx --yes @informalsystems/quint@0.35.0 typecheck specs/quint/first-discovery-test.qnt
npx --yes @informalsystems/quint@0.35.0 test specs/quint/first-discovery-test.qnt
npx --yes @informalsystems/quint@0.35.0 verify specs/quint/info-separation.qnt \
  --invariants I1_unreportedEnemyHidden,I2_friendlyDisplayNotAheadOfReport,I3_staleReportsDoNotRollback,I4_orderWaitsForCourier,I6_scoutLimitAndUniqueTargets,I7_scoutAndOrderFactsWaitForReport \
  --max-steps=5
npx --yes @informalsystems/quint@0.35.0 verify specs/quint/first-discovery.qnt \
  --invariants I8_firstDiscoveryUsesArrivedInformation --max-steps=5
```

不変条件7は、斥候の実位置・引き返し（`scoutActual`）と、プレイヤーに見せている表示状態（`knownScouts`、`knownOrderDelivered`、`knownOrderPositionShown`）を分けて検査する。斥候の位置・引き返しの表示は斥候報告の到着（`deliverScout`）後に限り、命令到達と命令伝令の位置の表示は命令伝令の帰還完了（`finishOrder`）後に限る（ハードでは帰還後も命令伝令の位置は出さない）。再派遣・再発令時に表示状態を初期化する。派遣した事実と到着見込みは情報漏れの対象外のためモデル化しない。

`I5_couriersEventuallyReturn` はTLCで検査し、各伝令が定義済みの状態だけを通り、到着・帰還することを一つの性質として確認する。各斥候の `previousPhase` と命令伝令の `orderPreviousPhase` に直前の段階を保持し、現段階との組が「同一（状態維持）」「idle／returned→outbound」「outbound→arrived」「arrived→returning」「returning→returned」のいずれかであることを `always` で検査する。これにより、途中段階を飛ばした遷移自体が安全性違反となり、後続の再派遣・再発令が正常完了しても反例は消えない。専用の `courierLivenessInit` は移動中の味方斥候と命令伝令を初期状態にし、`step` 内で実際の到着・帰還アクションだけを有効にする検査モードを選ぶため、状態空間を絞りつつ本体と同じ遷移を検査する。時間的性質は各斥候・命令伝令の到着、帰還開始、帰還完了アクションに個別の弱公平性を仮定する。任意の環境アクションの公平性は主張しない。受入確認では具体例 `scoutReturnTest` で正常な全遷移を、`skipThenRedispatchTest` で段階飛ばし後に再派遣・再発令と正常な往復ができることを確認する。

```sh
npx --yes @informalsystems/quint@0.35.0 verify specs/quint/info-separation.qnt \
  --backend tlc --init courierLivenessInit --step step \
  --temporal I5_couriersEventuallyReturn
```

不変条件9は、敵編成（`enemyAlloc`：軍団番号→兵力、4パターンから開始時に選択）と、プレイヤーの面（既知状態`knownState`、部隊一覧の敵の行数`unitListEnemyRows`、開始画面`startScreen`、戦況記録`battleLog`）を分けた `formation.qnt` で検査する。面は到着済み報告（`arrivedReports`）だけから描画し、各面が描画関数（`renderKnown`・`renderStartScreen`・`renderLog`）の結果と厳密に一致することを検査する（包含判定では、未報告の編成によって表示の有無が変わる漏れを見逃すため）。部隊一覧の件数は到着済み報告の軍団数と一致しなければならない。報告対象の軍団の存在・兵力・武将だけが報告の根拠になる。兵力は100を1単位とし、総兵力6、軍団数2〜6のパターンに縮約する。具体例J〜Nに対応する。直接視認、斥候の経路・上限、イージーは対象外。

```sh
npx --yes @informalsystems/quint@0.35.0 typecheck specs/quint/formation-test.qnt
npx --yes @informalsystems/quint@0.35.0 test specs/quint/formation-test.qnt
npx --yes @informalsystems/quint@0.35.0 verify specs/quint/formation.qnt \
  --invariants I9a_knownStateOnlyReported,I9b_unitListOnlyReported,I9c_startScreenHidesFormation,I9d_battleLogOnlyReported,formationIsValid \
  --max-steps=8
```

## 空虚でないことの確認

`info-separation-test.qnt` の `leakStep` は、報告未着・総大将未視認のまま敵の位置と兵力を本陣状態へ直接コピーする意図的な誤実装である。`leakAfterReportStep` は一度報告が届いた後に敵が移動し、その未報告の位置を漏らす誤実装を、`buggyAllyDisplayStep` は未報告の味方移動を表示する誤実装を、`buggyRollbackStep` は時刻0・時刻1の両方の報告が受信済みの状態で既知情報を古い報告に戻す誤実装を探索する。`buggyOrderStep` は命令発令時に伝令到着前の `activeOrder` を変更し、`buggyArrivalSkipStep` は斥候・命令伝令の到着段階を飛ばす誤実装である。`leakScoutPositionStep` は派遣中の斥候の実位置を、`leakScoutTurnBackStep` は未報告の引き返しを、`leakOrderArrivalStep` は命令の部隊到着時点（到着バナー相当）で到達を、`leakOrderPositionStep` は帰還報告前に命令伝令の位置を既知状態へ出す誤実装で、いずれも不変条件7の反例を返す。再派遣・再発令で後続の往復が成功しても、先の飛ばし段階を検出できることは `skipThenRedispatchTest` で確認する。次の各検査は終了コードが非0となり、それぞれ該当する不変条件の反例を返さなければならない。正常モデルの検査が成功するだけでなく、これらの変種で失敗することを仕様感度の確認とする。

```sh
npx --yes @informalsystems/quint@0.35.0 verify specs/quint/info-separation-test.qnt \
  --main info_separation_test --step leakStep \
  --invariants I1_unreportedEnemyHidden --max-steps=1
npx --yes @informalsystems/quint@0.35.0 verify specs/quint/info-separation-test.qnt \
  --main info_separation_test --step leakAfterReportStep \
  --invariants I1_unreportedEnemyHidden --max-steps=4
npx --yes @informalsystems/quint@0.35.0 verify specs/quint/info-separation-test.qnt \
  --main info_separation_test --step buggyAllyDisplayStep \
  --invariants I2_friendlyDisplayNotAheadOfReport --max-steps=4
npx --yes @informalsystems/quint@0.35.0 verify specs/quint/info-separation-test.qnt \
  --main info_separation_test --step buggyRollbackStep \
  --invariants I3_staleReportsDoNotRollback --max-steps=7
npx --yes @informalsystems/quint@0.35.0 verify specs/quint/info-separation-test.qnt \
  --main info_separation_test --step buggyOrderStep \
  --invariants I4_orderWaitsForCourier --max-steps=1
npx --yes @informalsystems/quint@0.35.0 verify specs/quint/info-separation-test.qnt \
  --main info_separation_test --step leakScoutPositionStep \
  --invariants I7_scoutAndOrderFactsWaitForReport --max-steps=2
npx --yes @informalsystems/quint@0.35.0 verify specs/quint/info-separation-test.qnt \
  --main info_separation_test --step leakScoutTurnBackStep \
  --invariants I7_scoutAndOrderFactsWaitForReport --max-steps=4
npx --yes @informalsystems/quint@0.35.0 verify specs/quint/info-separation-test.qnt \
  --main info_separation_test --step leakOrderArrivalStep \
  --invariants I7_scoutAndOrderFactsWaitForReport --max-steps=2
npx --yes @informalsystems/quint@0.35.0 verify specs/quint/info-separation-test.qnt \
  --main info_separation_test --step leakOrderPositionStep \
  --invariants I7_scoutAndOrderFactsWaitForReport --max-steps=2
npx --yes @informalsystems/quint@0.35.0 verify specs/quint/first-discovery.qnt \
  --step stepWithActualStateLeak \
  --invariants I8_firstDiscoveryUsesArrivedInformation --max-steps=3
npx --yes @informalsystems/quint@0.35.0 verify specs/quint/info-separation-test.qnt \
  --backend tlc --main info_separation_test --init courierLivenessInit \
  --step buggyArrivalSkipStep --temporal I5_couriersEventuallyReturn
```

不変条件9の誤実装（`formation-test.qnt`）：`leakStartScreenCountStep`（開始画面に軍団数）はI9c、`leakUnitListRowsStep`（部隊一覧に未発見分の枠）はI9b、`leakBattleLogCountStep`（戦況記録に総軍団数）はI9d、`leakKnownFormationStep`（既知状態へ実編成をコピー）・`leakAllocationOnReportStep`（一部報告で全軍団の兵力配分が出る）・`leakGeneralOnDispatchStep`（報告移動中に武将が出る）・`leakVisibilityByCorpsCountStep`（同じ報告でも軍団数によって表示の有無が変わる）はI9aの反例を返さなければならない。

```sh
npx --yes @informalsystems/quint@0.35.0 verify specs/quint/formation-test.qnt \
  --main formation_test --step leakStartScreenCountStep \
  --invariants I9c_startScreenHidesFormation --max-steps=1
```
（他の変種も同じ形式で、`check.mjs bounded`が全件を実行する。）
