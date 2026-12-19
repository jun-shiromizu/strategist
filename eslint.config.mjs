import js from "@eslint/js";
import eslintReact from "@eslint-react/eslint-plugin";
import jsxA11y from "eslint-plugin-jsx-a11y-x";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";
import gameBoundaryPlugin from "./scripts/eslint-game-boundaries.mjs";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "coverage/**",
      "playwright-report/**",
      "test-results/**",
      "vite.config.js",
      "vite.config.d.ts",
    ],
  },
  {
    files: ["**/*.{js,mjs,ts,tsx}"],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
  },
  {
    files: ["src/App.tsx", "src/game/**/*.{ts,tsx}"],
    plugins: { repo: gameBoundaryPlugin },
    rules: {
      "repo/game-boundaries": "error",
    },
  },
  {
    files: ["src/App.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(?:^|/)game/(?:[^/]+/)*(?:\\.\\./)*(?:model)(?:\\.[cm]?[jt]sx?)?$",
              allowImportNames: [
                "BattleId",
                "EncounterPolicy",
                "GameMode",
                "MAP_HEIGHT",
                "MAP_WIDTH",
                "OrderKind",
                "PlayerView",
                "Position",
                "Terrain",
              ],
              message: "画面は許可された入力型・定数または Player View のデータを使用してください。",
            },
            {
              regex: "(?:^|/)game/(?:[^/]+/)*(?:\\.\\./)*(?:engine)(?:\\.[cm]?[jt]sx?)?$",
              allowImportNames: [
                "createInitialState",
                "dispatchScout",
                "getBattleReplay",
                "getPlayerView",
                "issueOrder",
                "isValidDestination",
                "startBattle",
                "tick",
              ],
              message: "画面からゲームエンジンへは許可された公開APIのみを使用してください。",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/game/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "setTimeout", message: "ゲーム時間は tick で進めてください。" },
      ],
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["react", "react/**", "react-dom", "react-dom/**", "jsdom", "@testing-library/**"],
              message: "ゲームロジックから React・DOM を import しないでください。",
            },
          ],
        },
      ],
      "no-restricted-properties": [
        "error",
        { object: "Math", property: "random", message: "シード付き乱数を使用してください。" },
        { object: "Date", property: "now", message: "ゲーム時刻は tick で管理してください。" },
        { object: "performance", property: "now", message: "ゲーム時刻は tick で管理してください。" },
        { object: "globalThis", property: "setTimeout", message: "ゲーム時間は tick で進めてください。" },
        { object: "window", property: "setTimeout", message: "ゲーム時間は tick で進めてください。" },
        { object: "global", property: "setTimeout", message: "ゲーム時間は tick で進めてください。" },
      ],
    },
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parserOptions: {
        project: ["./tsconfig.json", "./tsconfig.node.json", "./tsconfig.test-tooling.json"],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "no-irregular-whitespace": ["error", { skipJSXText: true }],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    files: ["**/*.tsx"],
    ...eslintReact.configs["recommended-typescript"],
  },
  {
    files: ["**/*.tsx"],
    ...jsxA11y.configs.recommended,
  },
  {
    files: ["**/*.tsx"],
    plugins: { "react-hooks": reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    files: ["**/*.{js,mjs}"],
    ...tseslint.configs.disableTypeChecked,
  },
);
