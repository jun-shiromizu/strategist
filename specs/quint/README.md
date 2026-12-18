# Quint：情報分離と伝令

## 範囲と抽象化

要求から書いた日本語不変条件は [`invariants.md`](./invariants.md) を正本とする。ここに置くQuintモデルは、ハードモードの情報秘匿・味方伝令と、両モードに共通する命令伝達・報告鮮度だけを扱う。味方部隊2隊、敵1隊、斥候3隊の候補、3ゾーン（本陣・中間・敵地）に縮約し、戦闘、マップ上の経路、移動時間、兵種などは扱わない。`ALLY_SEES_ENEMY` を真に固定し、味方が敵を視認しても本陣には伝令到着前に漏れないことを検査する。自総大将の直接視認は即時に既知化する。

斥候報告は派遣時のスナップショットを保持し、到着時にだけプレイヤー状態を更新する。同時刻またはより新しい情報を反映し、古い報告は遅れて到着しても上書きしない。味方部隊の報告時刻も同じ規則で扱う。命令は伝令の到着時だけ有効化する。伝令状態の遷移は移動中→到着→帰還中→帰還済みで、捕捉状態への遷移をモデルに含めない。

## 不変条件との1対1対応

| `invariants.md` | Quintプロパティ | 対応シナリオ |
|---|---|---|
| 1. 未報告の敵情報は本陣に漏れない | `I1_unreportedEnemyHidden` | `scenarioATest`, `generalSightExceptionTest` |
| 2. 味方表示は届いた報告まで | `I2_friendlyDisplayNotAheadOfReport` | `scenarioCTest` |
| 3. 古い報告は新情報を巻き戻さない | `I3_staleReportsDoNotRollback` | `scenarioCTest` |
| 4. 命令は伝令到着前に効力を持たない | `I4_orderWaitsForCourier` | `scenarioBTest` |
| 5. 味方伝令は捕捉されず到着・帰還する | `I5_noCaptureAndLifecyclePhases`, `I5_couriersEventuallyReturn` | `scoutReturnTest` |
| 6. 斥候は最大2隊、派遣先重複なし | `I6_scoutLimitAndUniqueTargets` | `scenarioDLimitTest`, `duplicateScoutTargetTest` |

不変条件1の例外は、自総大将の直接視認だけである。イージー固有の味方視認共有、敵伝令、斥候の捕獲、実際の経路移動はこの段階の対象外。具体例Cの09:55／10:00は順序関係を検査するための離散時刻0／1に対応する。

## 実行

Node.js/npm が利用できる環境で、Quint CLI 0.35.0を一時実行する。依存関係やプロジェクトのpackage manifestは変更しない。

```sh
npx --yes @informalsystems/quint@0.35.0 typecheck specs/quint/info-separation-test.qnt
npx --yes @informalsystems/quint@0.35.0 test specs/quint/info-separation-test.qnt
npx --yes @informalsystems/quint@0.35.0 verify specs/quint/info-separation.qnt \
  --invariants I1_unreportedEnemyHidden,I2_friendlyDisplayNotAheadOfReport,I3_staleReportsDoNotRollback,I4_orderWaitsForCourier,I5_noCaptureAndLifecyclePhases,I6_scoutLimitAndUniqueTargets \
  --max-steps=4
```

`I5_couriersEventuallyReturn` はTLCで別に検査する。専用の `courierLivenessInit` は移動中の味方斥候と命令伝令を初期状態にし、`courierStep` は各段階を決定的に進める。時間的性質は `courierStep` の弱公平性を仮定し、経路遷移（移動中→到着→帰還中→帰還済み）を検査する。任意の環境アクションの公平性は主張しない。受入確認では具体例 `scoutReturnTest` でも全遷移を通って帰還済みになることを検査する。

```sh
npx --yes @informalsystems/quint@0.35.0 verify specs/quint/info-separation.qnt \
  --backend tlc --init courierLivenessInit --step courierStep \
  --temporal I5_couriersEventuallyReturn
```

## 空虚でないことの確認

`info-separation-test.qnt` の `leakStep` は、報告未着・総大将未視認のまま敵の位置と兵力を本陣状態へ直接コピーする意図的な誤実装である。次の検査は終了コードが非0となり、`I1_unreportedEnemyHidden` の反例を返さなければならない。正常モデルの検査が成功するだけでなく、この変種で失敗することを仕様感度の確認とする。

```sh
npx --yes @informalsystems/quint@0.35.0 verify specs/quint/info-separation-test.qnt \
  --main info_separation_test --step leakStep \
  --invariants I1_unreportedEnemyHidden --max-steps=1
```
