# Quint モデルベーステスト

`traces.generated.ts` は第1段階の Quint モデル／シナリオから変換した、Vitest が再生するトレースである。具体例A〜Dと固定シード51・52・53のランダムトレースを含み、`src/game/engine.mbt.test.ts` は `src/game/engine.ts` の公開関数だけでゲーム状態を進める。

## 再生成

Node.js/npm が利用できる環境で、リポジトリルートから次を実行する。依存関係やpackage manifestは変更せず、Quint CLI 0.35.0を一時実行する。

```sh
node specs/mbt/generate-traces.mjs
git diff --exit-code -- specs/mbt/traces.generated.ts
```

変換設定は [`transform-config.json`](./transform-config.json)、生成処理は [`generate-traces.mjs`](./generate-traces.mjs) にある。前者はQuint CLI版、初期ゲーム設定、ゾーン対応、採用シナリオ、乱数シードを固定する。後者はQuintのITF出力を読み、シナリオ状態差分またはMBTアクションメタデータを安定したTypeScriptトレースへ変換する。ITFの実行日時や順序に影響しない内部状態は生成物に含めない。

## 抽象化の対応

| Quintの抽象 | 実ゲームへの対応 |
| --- | --- |
| `base` / `middle` / `enemy` ゾーン | `transform-config.json` の固定座標（本陣(1, 6)、中間(10, 6)、敵地(16, 6)）。座標は0始まりで、全て `river-three` 上の有効地点。 |
| Quintの斥候ID (`one` / `two` / `three`) | `dispatchScout` が返す状態の斥候をIDで対応付ける。 |
| `outbound` / `arrived` / `returning` / `returned` の伝令状態 | Quintの斥候・命令伝令の段階を、実際の報告伝令・命令伝令の状態と対応させる。対応する報告・命令状態まで `tick` を繰り返す。 |
| `moveEnemy` / `moveAlly` / `selfObserveEnemy` | Quint側だけの環境選択。実装状態は直接書き換えず、実ゲームのシミュレーションを進める。プレイヤー表示は届いた報告・帰還斥候・総大将の直接視認だけから作った独立オラクルと照合し、敵は位置・推定兵力・観測時刻まで一致させる。 |
| `issueOrder(zone)` | `issueOrder` 公開関数で `p1` に `move` 命令を送り、伝令中は実部隊の命令が変化しないこと、命令伝令の到着後に実際に適用されること、対応する報告伝令が本陣に届くことを確認する。命令伝令が部隊に着いただけの経路観測は、到着情報源に含めない。 |
| `dispatchScout(id, zone)` | `dispatchScout` 公開関数を呼び、斥候上限・目的地重複拒否を含むPlayerViewを検査する。 |

`transform-config.json` の `scenarioAdapters` は、モデルを拡張せずに実装上必要な前提操作と追加チェックを指定する。具体例Aでは斥候派遣の後に報告伝令が生成され、本陣未着であることを確認するチェックを追加する。具体例Bでは命令の部隊到着と帰還報告の本陣到着を待つ。具体例Cでは `p1` に敵地への命令を出して敵部隊を前進させ、Quintの1単位の時間遷移を24回の実 `tick` に変換する。同じ敵について一隊目の観測 (26秒、到着52秒) より新しい二隊目の観測 (36秒、到着48秒) が先着し、その後に旧報告が届いても、既知情報の位置・兵力が巻き戻らないことを確認する。

モデルと実装は時間刻み、経路、敵の自律移動を同一化しない。ゾーンや伝令の抽象状態を実ゲーム状態に直接代入せず、モデルが選んだ操作列を再生して不変条件1〜6を各状態で照合する。情報源オラクルは、初期味方スナップショットと本陣に到着した報告だけを蓄積し、移動中・部隊到着済みの命令伝令は情報源として扱わない。
