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
| `outbound` / `arrived` / `returning` / `returned` の伝令状態 | 実際の `tick` で進む斥候・命令伝令を、公開PlayerViewの報告、命令保留、帰還状態で観測する。Quintの段階遷移アクションは対応する到着・完了まで `tick` を繰り返す命令に変換する。 |
| `moveEnemy` / `moveAlly` / `selfObserveEnemy` | Quint側だけの環境選択。実装側では状態を直接書き換えず、実ゲームのシミュレーションと公開PlayerViewの不変条件を検査する。 |
| `issueOrder(zone)` | `issueOrder` 公開関数で `p1` に `move` 命令を送り、伝令到着前後の保留状態を検査する。 |
| `dispatchScout(id, zone)` | `dispatchScout` 公開関数を呼び、斥候上限・目的地重複拒否を含むPlayerViewを検査する。 |

モデルと実装は時間刻み、経路、敵の自律移動を同一化しない。このMBTはゾーンや伝令の抽象状態を実ゲーム状態に直接代入するのではなく、モデルが選んだ操作列を実装の公開APIで再生し、不変条件1〜6を各状態で照合する。
