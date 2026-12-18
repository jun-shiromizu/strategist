# 風聞

## ローカルで遊ぶ

```sh
npm ci
npm run dev
```

## Agent Skills

GitHub Copilot 向けの工程別スキルを `.github/skills/` に配置しています。

| 工程 | スキル |
| --- | --- |
| React の実装 | [react-dev](.github/skills/react-dev/SKILL.md) |
| 単体テストの作成・実行 | [unit-test-codegen](.github/skills/unit-test-codegen/SKILL.md)、[unit-test-runner](.github/skills/unit-test-runner/SKILL.md) |
| E2E 仕様書・コード・前提条件の作成 | [e2e-spec-writer](.github/skills/e2e-spec-writer/SKILL.md)、[e2e-codegen](.github/skills/e2e-codegen/SKILL.md)、[e2e-fixture-dev](.github/skills/e2e-fixture-dev/SKILL.md) |
| E2E テストの実行・レポート | [e2e-runner](.github/skills/e2e-runner/SKILL.md)、[e2e-reporter](.github/skills/e2e-reporter/SKILL.md) |
| React / TypeScript のレビュー | [react-typescript-review](.github/skills/react-typescript-review/SKILL.md) |
| コミット・PR 作成 | [commit-and-pr](.github/skills/commit-and-pr/SKILL.md) |

## テスト

Node.js 22.13 以降の 22 系、または 24 以降を使用してください。

```sh
npm ci
npm run lint
npm test
npm run test:types
npx playwright install chromium
npm run test:e2e
```

静的解析には ESLint、typescript-eslint、ESLint React、React Hooks、JSX Accessibility を使用します。`npm run lint` は型情報を使った検査、Hooks の依存関係、アクセシビリティなどを確認し、警告も失敗として扱います。TypeScript の型チェックは `npm run build`（アプリ）と `npm run test:types`（テスト・設定）で行います。

単体テストは Vitest、React Testing Library、jsdom を使用します。E2E は Playwright Test と Chromium を使用し、ローカルサーバーをポート 4173 で起動します。E2E 仕様書と前提条件は `specs/e2e/`、テストは `tests/e2e/` にあります。HTML レポートは `playwright-report/`、失敗時の証跡は `test-results/` に出力されます。PR では静的解析、単体テスト、型チェック、ビルド、E2E を実行し、失敗時は証跡を Actions artifact に保存します。

Quint のモデルから生成するVitestトレースと抽象化の対応、再生成手順は [`specs/mbt/README.md`](specs/mbt/README.md) を参照してください。

## GitHub Pages

1. リポジトリの **Settings → Pages → Build and deployment → Source** で **GitHub Actions** を選択します。
2. この設定を `main` に反映すると、テスト・ビルド成功後に GitHub Pages へデプロイされます。**Actions → Deploy to GitHub Pages → Run workflow** から手動でも実行できます。
3. 公開先は通常 `https://jun-shiromizu.github.io/strategist/` です。実際のURLと実行結果は Actions のデプロイ結果で確認できます。

GitHub Pages は公開サイトです。公開前に、リポジトリとビルド成果物に公開したくない情報が含まれていないか確認してください。
