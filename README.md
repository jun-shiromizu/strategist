# 風聞

## ローカルで遊ぶ

```sh
npm ci
npm run dev
```

## GitHub Pages

1. リポジトリの **Settings → Pages → Build and deployment → Source** で **GitHub Actions** を選択します。
2. この設定を `main` に反映すると、テスト・ビルド成功後に GitHub Pages へデプロイされます。**Actions → Deploy to GitHub Pages → Run workflow** から手動でも実行できます。
3. 公開先は通常 `https://jun-shiromizu.github.io/strategist/` です。実際のURLと実行結果は Actions のデプロイ結果で確認できます。

GitHub Pages は公開サイトです。公開前に、リポジトリとビルド成果物に公開したくない情報が含まれていないか確認してください。
