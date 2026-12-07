---
name: e2e-runner
description: 'Playwright Test の E2E テストを実行し、対象、結果、失敗と証跡を報告する。E2E の全件・特定シナリオ実行や失敗調査を依頼されたときに使用する。'
---

# E2E テストの実行

## 手順

1. 対象シナリオ・環境を確認し、`package.json`、Playwright 設定、テストの存在を確認する。実行先は既存設定と依頼に従い、公開環境に対する操作や状態変更は無断で行わない。
2. Playwright Test、ブラウザー、必要な前提条件が利用可能であることを確認する。`issue-to-pr` に基づく Issue 対応では、Playwright用Chromiumが未導入なら `npx playwright install chromium` で導入する。Linuxでシステム依存が不足している場合は、実行環境の権限と許可を確認したうえで `npx playwright install --with-deps chromium` を使用する。それ以外の依頼では無断でブラウザーを導入せず、不足と次の手順を報告する。依存パッケージや CI 設定を無断で追加しない。導入が拒否・失敗した場合は回避せず、原因と未実施を報告する。
3. 全件は `npm run test:e2e` で実行する。Windows では対象ファイルを `node node_modules\@playwright\test\cli.js test <テストファイル>`、シナリオ ID を `node node_modules\@playwright\test\cli.js test -g <ID>` で絞れる。対象が実際に選択されたことを確認する。
4. Playwright の設定はローカル開発サーバーを起動・終了する。ポート 4173 が使用中の場合は既存のプロセスを終了せず、競合を報告する。
5. 終了コード、実行対象、合格・失敗・スキップ・未実行、リトライ、環境、出力された証跡を記録する。ゼロ件、準備失敗、タイムアウト、中断は成功ではない。
6. 失敗は出力と利用可能な trace・スクリーンショットを確認して分類し、根拠のない原因を断定しない。実行のみの依頼では無断でコードや仕様を修正しない。

結果を報告し、レポート作成を依頼された場合は `e2e-reporter` に実行結果と証跡を引き継ぐ。
