import { describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { parse } from "yaml";
import { validateE2E } from "./check-e2e-sync.mjs";
import { validatePrBody } from "./check-pr-body.mjs";

const catalog = { preconditions: [{ id: "fresh", description: "初期状態", status: "implemented" }] };
const scenario = {
  id: "GAME-001", title: "開戦", category: "normal", status: "implemented",
  preconditions: ["fresh"], steps: ["開く"], expected: ["表示される"],
};
const document = (s = scenario) => [["game.yaml", { feature: "戦場", scenarios: [s] }]];
const body = `## 背景
背景
## 変更概要
概要
## 対応詳細
- \`src/game.ts\`: 変更
## 追加・変更したテスト
- テスト名: \`開戦test\`: 確認
## Issueの受入条件との対応
対応
## 検証結果
成功
## 補足
なし`;

describe("E2E同期ガード", () => {
  it("正常な仕様とテストを受け入れる", () => {
    expect(validateE2E(catalog, document(), ["GAME-001: 開戦"])).toEqual([]);
  });

  it("ID重複、未知の前提条件、列挙値とreasonの違反を検出する", () => {
    const bad = { ...scenario, status: "blocked", category: "wrong", preconditions: ["missing"] };
    const errors = validateE2E(catalog, [...document(bad), ...document(bad)], []);
    expect(errors.join("\n")).toMatch(/重複/);
    expect(errors.join("\n")).toMatch(/未登録/);
    expect(errors.join("\n")).toMatch(/category/);
    expect(errors.join("\n")).toMatch(/reason/);
    expect(validateE2E(catalog, document({ ...scenario, status: "wrong" }), [])).toContain("GAME-001: status が不正です");
  });

  it("未実装・不明なテストとテストのないimplementedを検出する", () => {
    expect(validateE2E(catalog, document(), []).join()).toMatch(/テストがありません/);
    expect(validateE2E(catalog, document({ ...scenario, status: "planned" }), ["GAME-001"] ).join()).toMatch(/implemented ではありません/);
    expect(validateE2E(catalog, document(), ["GAME-001", "GAME-002"]).join()).toMatch(/シナリオがありません/);
    expect(validateE2E(catalog, document(), ["GAME-001", "IDなし"]).join()).toMatch(/シナリオIDのないテスト/);
    expect(validateE2E(catalog, document(), ["GAME-001"], ["GAME-001"]).join()).toMatch(/スキップされています/);
  });

  it("必須フィールドと配列の型を検証する", () => {
    const errors = validateE2E({}, [["bad.yaml", { feature: "", scenarios: [] }], ...document({ ...scenario, steps: [], expected: "bad", preconditions: null })], []);
    expect(errors.join("\n")).toMatch(/preconditions/);
    expect(errors.join("\n")).toMatch(/feature/);
    expect(errors.join("\n")).toMatch(/steps/);
    expect(errors.join("\n")).toMatch(/expected/);
  });

  it("CLIはPlaywrightの一覧とYAMLを照合し、違反時に失敗する", () => {
    const dir = mkdtempSync(join(tmpdir(), "guardrail-e2e-"));
    try {
      mkdirSync(join(dir, "specs/e2e"), { recursive: true });
      mkdirSync(join(dir, "tests"));
      symlinkSync(join(process.cwd(), "node_modules"), join(dir, "node_modules"), "junction");
      writeFileSync(join(dir, "specs/e2e/_preconditions.yaml"), "preconditions: []\n");
      writeFileSync(join(dir, "tests/game.spec.js"), "import { test } from '@playwright/test'; test('GAME-001: start', async () => {});\n");
      const file = join(dir, "specs/e2e/game.yaml");
      const good = "feature: game\nscenarios:\n  - id: GAME-001\n    title: start\n    category: normal\n    status: implemented\n    preconditions: []\n    steps: [start]\n    expected: [shown]\n";
      const check = () => spawnSync(process.execPath, [join(process.cwd(), "scripts/check-e2e-sync.mjs")], { cwd: dir, encoding: "utf8" });
      writeFileSync(file, good);
      expect(check().status).toBe(0);
      writeFileSync(file, good.replace("status: implemented", "status: blocked"));
      const invalid = check();
      expect(invalid.status).toBe(1);
      expect(invalid.stderr).toContain("reason が必要です");
      expect(invalid.stderr).toContain("implemented ではありません");
      writeFileSync(join(dir, "tests/game.spec.js"), "import { test } from '@playwright/test'; test.skip('GAME-001: start', async () => {});\n");
      writeFileSync(file, good);
      expect(check().stderr).toContain("スキップされています");
      writeFileSync(file, good.replace("status: implemented", "status: blocked\n    reason: waiting"));
      expect(check().stderr).toContain("implemented ではありません");
      writeFileSync(join(dir, "tests/game.spec.js"), "import { test } from '@playwright/test'; test('no ID', async () => {});\n");
      expect(check().stderr).toContain("シナリオIDのないテスト");
      writeFileSync(file, "feature: [\n");
      expect(check().status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20_000);
});

describe("PR本文ガード", () => {
  it("必須見出し・変更ファイル・テスト名があれば通過する", () => {
    expect(validatePrBody(body, ["src/game.ts"])).toEqual([]);
  });
  it("不足した見出し、ファイル、テスト名を検出する", () => {
    const errors = validatePrBody(body.replace("## 背景", "背景").replace("`開戦test`", "`scripts/guardrails.test.mjs`"), ["src/other.ts"]);
    expect(errors.join("\n")).toMatch(/見出しがありません: 背景/);
    expect(errors.join("\n")).toMatch(/src\/other.ts/);
    expect(errors.join("\n")).toMatch(/テスト名またはシナリオID/);
  });
  it("テスト未変更の理由やなしを受け入れる", () => {
    for (const text of ["なし（文書のみの変更のため）", "テスト追加なし", "テストを追加・変更していない"]) {
      expect(validatePrBody(body.replace("- テスト名: `開戦test`: 確認", text), ["src/game.ts"])).toEqual([]);
    }
  });
  it("フェンス内の見出し例とスラッシュを含むテスト名を受け入れる", () => {
    const example = `${body}\n\`\`\`markdown\n## 対応詳細\n\`\`\``;
    expect(validatePrBody(example.replace("開戦test", "移動/攻撃/防御の説明を表示する"), ["src/game.ts"])).toEqual([]);
    expect(validatePrBody(body.replaceAll("## ", "   ## "), ["src/game.ts"])).toEqual([]);
    expect(validatePrBody(body.replace("## 背景", "背景") + "\n~~~\n## 背景\n~~~", ["src/game.ts"]).join()).toMatch(/見出しがありません: 背景/);
  });
  it("テスト名のないコマンドだけの記載を拒否する", () => {
    expect(validatePrBody(body.replace("テスト名: `開戦test`", "`npm test`"), ["src/game.ts"]).join()).toMatch(/テスト名またはシナリオID/);
    expect(validatePrBody(body.replace("テスト名: `開戦test`", "`package.json`"), ["src/game.ts"]).join()).toMatch(/テスト名またはシナリオID/);
    expect(validatePrBody(body.replace("テスト名: `開戦test`", "`scenario-A-unreported-enemy`"), ["src/game.ts"])).toEqual([]);
  });
  it("CLIは正常な本文を受け入れ、見出し不足で失敗する", () => {
    const dir = mkdtempSync(join(tmpdir(), "guardrail-pr-"));
    try {
      const eventPath = join(dir, "event.json");
      const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
      git("init", "--quiet");
      const trailer = "Co-authored-by: copilot-swe-agent[bot] <198982749+Copilot@users.noreply.github.com>";
      git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "commit", "--quiet", "--allow-empty", "-m", "base", "-m", trailer);
      const base = git("rev-parse", "HEAD").trim();
      mkdirSync(join(dir, "src"));
      writeFileSync(join(dir, "src/game.ts"), "export {};\n");
      git("add", "src/game.ts");
      git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "head", "-m", trailer);
      const head = git("rev-parse", "HEAD").trim();
      const check = (text) => {
        writeFileSync(eventPath, JSON.stringify({ pull_request: { body: text, base: { sha: base }, head: { sha: head } } }));
        return spawnSync(process.execPath, [join(process.cwd(), "scripts/check-pr-body.mjs")], {
          cwd: dir, encoding: "utf8", env: { ...process.env, GITHUB_EVENT_PATH: eventPath },
        });
      };
      expect(check(body).status).toBe(0);
      const invalid = check(body.replace("## 背景", "背景"));
      expect(invalid.status).toBe(1);
      expect(invalid.stderr).toContain("見出しがありません: 背景");
      const missingFile = check(body.replace("`src/game.ts`", "ゲーム"));
      expect(missingFile.status).toBe(1);
      expect(missingFile.stderr).toContain("対応詳細にファイルがありません: src/game.ts");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("Development欄の警告", () => {
  const workflow = parse(readFileSync(".github/workflows/development-link-warning.yml", "utf8"));
  const script = workflow.jobs["check-link"].steps[0].with.script;
  const run = new Function("github", "context", "core", `return (async () => { ${script} })()`); // GitHub Script の実行環境を再現する

  it("未関連付けで警告を一度だけ作成し、関連付け後に削除する", async () => {
    const comments = [];
    const createComment = vi.fn(async ({ body }) => { comments.push({ id: 1, user: { login: "github-actions[bot]" }, body }); });
    const deleteComment = vi.fn(async () => { comments.pop(); });
    let totalCount = 0;
    let headSha = "sha";
    let headRepo = 2;
    const listPulls = vi.fn();
    const listComments = vi.fn();
    const github = {
      graphql: async () => ({ node: { closingIssuesReferences: { totalCount } } }),
      paginate: async (method) => method === listPulls
        ? [{ number: 1, node_id: "id", head: { sha: headSha, repo: { id: headRepo } } }]
        : comments,
      rest: { pulls: { list: listPulls }, issues: { listComments, createComment, deleteComment } },
    };
    const context = { repo: { owner: "owner", repo: "repo" }, payload: {
      workflow_run: { head_sha: "sha", head_branch: "branch", head_repository: { id: 2, owner: { login: "owner" } } },
    } };
    const core = { info: vi.fn() };
    await run(github, context, core);
    await run(github, context, core);
    expect(createComment).toHaveBeenCalledTimes(1);
    expect(comments[0].body).toContain("関連付けられていません");
    comments.push({ ...comments[0], id: 2 });
    totalCount = 1;
    await run(github, context, core);
    expect(deleteComment).toHaveBeenCalledTimes(2);
    await run(github, context, core);
    expect(createComment).toHaveBeenCalledTimes(1);
    headSha = "stale";
    await run(github, context, core);
    expect(core.info).toHaveBeenCalledTimes(1);
    expect(createComment).toHaveBeenCalledTimes(1);
    expect(deleteComment).toHaveBeenCalledTimes(2);
    headSha = "sha";
    headRepo = 3;
    await run(github, context, core);
    expect(core.info).toHaveBeenCalledTimes(2);
    expect(createComment).toHaveBeenCalledTimes(1);
    expect(workflow.jobs["check-link"].concurrency).toEqual({
      group: "development-link-${{ github.event.workflow_run.head_repository.id }}-${{ github.event.workflow_run.head_branch }}",
      "cancel-in-progress": false,
    });
    expect(workflow.on.workflow_run).toEqual({ workflows: ["Deterministic guardrails"], types: ["completed"] });
    expect(workflow.permissions).toEqual({ "pull-requests": "write" });
    expect(workflow.jobs["check-link"].if).toBe("github.event.workflow_run.event == 'pull_request'");
    expect(workflow.jobs["check-link"].steps.map((step) => step.uses)).toEqual(["actions/github-script@v7"]);
  });

  it("同じheadを使う複数のPRにそれぞれ警告する", async () => {
    const listPulls = vi.fn();
    const createComment = vi.fn();
    const github = {
      graphql: async () => ({ node: { closingIssuesReferences: { totalCount: 0 } } }),
      paginate: async (method) => method === listPulls
        ? [1, 2].map((number) => ({ number, node_id: `id${number}`, head: { sha: "sha", repo: { id: 2 } } }))
        : [],
      rest: { pulls: { list: listPulls }, issues: { listComments: vi.fn(), createComment } },
    };
    const context = { repo: { owner: "owner", repo: "repo" }, payload: {
      workflow_run: { head_sha: "sha", head_branch: "branch", head_repository: { id: 2, owner: { login: "owner" } } },
    } };
    await run(github, context, { info: vi.fn() });
    expect(createComment.mock.calls.map(([args]) => args.issue_number)).toEqual([1, 2]);
  });
});
