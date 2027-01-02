# Quint モデルベーステスト

`traces.generated.ts` は Quint モデル／シナリオから変換した、Vitest が再生するトレースである。具体例A〜I・編成の具体例（不変条件9）と固定シード51・52・53（編成は61・62・63）のランダムトレースを含む。`src/game/engine.mbt.test.ts` は公開関数でゲーム状態を進め、`src/game/engine.discovery.mbt.test.ts` は初発見モデルの報告を到着待ちの伝令に対応させて再生する。

命令の伝令到着と情報分離はQuintトレースで検証する。命令の到着後の移動・遭遇時行動・完了後待機はこのモデルの対象外で、`src/game/engine.test.ts` のIssue条件別テストで実エンジンの挙動を検証する。Issue #102の変更は、モデル化済みの「伝令到着前は新命令が効かない」という不変条件を変えない。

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
| `moveEnemy` / `moveAlly` / `selfObserveEnemy` | Quint側だけの環境選択。実装状態は直接書き換えず、実ゲームのシミュレーションを進める。既知の敵情報は到着済み報告・敵影なし観測だけから作った独立オラクルと照合し、総大将の直接視認は実際の視界範囲と別に検証する。敵は位置・推定兵力・観測時刻まで一致させる。 |
| `issueOrder(zone)` | `issueOrder` 公開関数で `p1` に `move` 命令を送り、伝令中は実部隊の命令が変化しないこと、命令伝令の到着後に実際に適用されること、対応する報告伝令が本陣に届くことを確認する。命令伝令が部隊に着いただけの経路観測は、到着情報源に含めない。 |
| `dispatchScout(id, zone)` | `dispatchScout` 公開関数を呼び、斥候上限・目的地重複拒否を含むPlayerViewを検査する。帰還済みの斥候は実際に本陣へ到着していることも確認する。 |
| I8 `queueReport` / `arriveReports` | `first-discovery-test.qnt` のITF状態差分から報告ID・敵ID・観測時刻・到着時刻と期待イベントを抽出する。テストでは未到着の伝令に観測スナップショットを設定し、モデルの到着時刻に本陣へ到着させて `tick` と `getPlayerView` を検証する。Gの最初の報告は斥候報告、それ以外は経路報告とする。 |

具体例Gは斥候報告で既知になった敵の経路報告が昇格せず別の敵が昇格すること、Hは未到着の報告が先着報告の初発見に影響しないこと、Iは同時到着報告の最早観測だけが昇格することを検証する。観測情報を固定した伝令の入力を使うため、斥候や伝令の経路探索そのものはこれらのトレースでは検証しない。

`transform-config.json` の `scenarioAdapters` は、モデルを拡張せずに実装上必要な前提操作と追加チェックを指定する。具体例Aでは斥候派遣の後に報告伝令が生成され、本陣未着であることを確認するチェックを追加する。具体例Bでは命令の部隊到着と帰還報告の本陣到着を待つ。具体例Cでは `p1` に敵地への命令を出して敵部隊を前進させ、Quintの1単位の時間遷移を24回の実 `tick` に変換する。同じ敵について一隊目の観測 (26秒、到着52秒) より新しい二隊目の観測 (36秒、到着48秒) が先着し、その後に旧報告が届いても、既知情報の位置・兵力が巻き戻らないことを確認する。

モデルと実装は時間刻み、経路、敵の自律移動を同一化しない。ゾーンや伝令の抽象状態を実ゲーム状態に直接代入せず、モデルが選んだ操作列を再生して不変条件1〜7を各状態で照合する。情報源オラクルは、初期味方スナップショットと本陣に到着した報告だけを蓄積し、より新しい敵影なし観測による既知情報の消去も追跡する。同じtickに複数の観測が届く場合は、斥候帰還後、各伝令の処理順に経路観測・報告を反映する。総大将の直接視認は既知情報の期待値と混ぜず、実部隊の位置・視界範囲を使って検証する。移動中・部隊到着済みの命令伝令は情報源として扱わず、味方伝令が捕捉されないことも各状態で検査する。

## 不変条件7（具体例E・F）の対応

| Quintの抽象 | 実ゲームへの対応 |
| --- | --- |
| `knownScouts` の位置・引き返し、`knownOrderPositionShown` | ハードの `getPlayerView().scouts` と `messengers` が常に空であること。各状態で検査する。 |
| 具体例E（`scoutTurnBack`、報告未着） | 斥候を敵地へ派遣し、報告伝令が本陣へ向かっている間（`waitScout unreported`）も斥候・伝令の位置が表示されず、「報告を作成し、伝令を送りました」の通知も戦況記録・ティッカーに現れないこと。 |
| 具体例F・`knownOrderDelivered` | 命令が実部隊へ到着した時点（`waitOrder delivered`）では戦況記録に「命令が到着」が出ず、命令一覧に残ること。帰還報告の到着時点（`waitOrder returned`）で記録され、一覧から消えること。 |
| `moveScout` / `scoutTurnBack`（ランダムトレース） | 実装の斥候は自律的に動くため、環境選択（`environment`）として扱う。 |

## 不変条件9（敵編成の情報分離）の対応

`formation-test.qnt` の具体例と `formation.qnt` のランダム実行（シード61・62・63）のITF状態差分から、`init`（敵編成パターン）・`advancePhase`・`dispatchReport`・`deliverReport` の列を復元して `formationTraces` に出力する。`src/game/engine.formation.mbt.test.ts` が実エンジン（河畔・ハード）で再生する。

| Quintの抽象 | 実ゲームへの対応 |
| --- | --- |
| 敵パターン0〜3 | `ENEMY_PATTERN_IDS` の集中型・均等型・分散型・混合型。`createInitialState` の敵編成として渡す。 |
| `advancePhase`（編成→命令→戦闘） | 2回目で `startBattle`。 |
| `dispatchReport(c)` / `deliverReport(c)` | 軍団 `c` の初期位置へ `dispatchScout` し、`getPlayerView().reports` が増えるまで `tick`。実装の斥候上限・目的地重複で拒否される派遣は行わなかったものとする。 |
| `knownState` / `unitListEnemyRows` / `battleLog` が報告済み軍団だけ | 各tickで、報告・既知状態・視界・初発見で現れていない敵軍団のID・部隊名・武将名がPlayerView全体（部隊一覧・戦況記録を含む）に出ないこと、敵部隊が部隊一覧に出ないこと、報告前は総大将の視界内以外の敵が現れないこと。 |

総大将の視界内の敵軍団は例外として即時に現れてよいため、Quintに無い視界を実部隊の位置（総大将から縦横2マス以内）で検証する。
