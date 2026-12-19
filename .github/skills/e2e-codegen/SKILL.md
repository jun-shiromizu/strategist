---
name: e2e-codegen
description: 'YAML の E2E テスト仕様から Playwright Test の TypeScript テストを作成・更新する。E2E シナリオの自動化、テストコード生成、既存テストの仕様追従に使用する。'
---

# E2E テストコードの作成

## 準備

対象の `specs/e2e/` の YAML、`specs/e2e/_preconditions.yaml`、既存テスト・fixture、`package.json` と Playwright 設定を確認する。Playwright Test は導入済みだが、実行には Chromium のインストールが必要。テストと仕様の対応例は `tests/e2e/battlefield/actions.spec.ts` と `specs/e2e/battlefield/actions.yaml` を参照する。

## 実装手順

1. 対象 YAML の各シナリオの ID、前提条件、操作、期待結果を確認する。期待動作が不明な場合や前提条件が未実装の場合は勝手に補わず、未対応として報告する。
2. 原則 `specs/e2e/<機能>/<名前>.yaml` に対応する `tests/e2e/<機能>/<名前>.spec.ts` を作成する。IDとの対応は `npm run check:e2e-sync` で検証する。
3. 実装済み前提条件を使用し、シナリオの全操作と検証可能な全期待結果を対応させる。テスト同士を独立させ、シード・初期状態・後片付けを考慮する。アサーションできない期待結果は成功扱いにしない。
4. `getByRole`、ラベルなど利用者視点のロケーターを優先し、適切な自動待機や状態に対するアサーションを使う。固定時間の待機や不安定な DOM 構造への依存は避ける。ゲームの時間進行が必要な場合も、状態を確認できる条件を使う。
5. 対象テストを実行し、失敗時は仕様・アプリ・テスト・環境を切り分ける。Windows では `node node_modules\@playwright\test\cli.js test <テストファイル>` で対象を絞れる。失敗を隠すためのアサーション削除や無根拠なスキップはしない。
6. 実装し実行可能と確認したシナリオだけ YAML の `status` を `implemented` にする。未実施・失敗・環境不足はそのまま報告し、実行結果を仕様の状態と混同しない。

シナリオごとの対応関係、実行コマンドと結果、未対応の期待結果や前提条件を報告する。
