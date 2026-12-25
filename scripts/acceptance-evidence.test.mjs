import { describe, expect, it, vi } from "vitest";
import {
  ACCEPTANCE_EVIDENCE_MARKER,
  buildEvidenceComment,
  upsertEvidenceComment,
} from "./acceptance-evidence.mjs";

function report(assertions) {
  return {
    testResults: [{ assertionResults: assertions }],
  };
}

function assertion(title, status, fullName = title) {
  return { fullName, title, status };
}

describe("acceptance test evidence", () => {
  it("#45-1 条件IDごとの合否を表にする", () => {
    const body = buildEvidenceComment({
      results: report([assertion("#45-1 条件別表を作る", "passed")]),
      headSha: "abc123",
      runId: 12,
      runUrl: "https://github.com/example/repo/actions/runs/12",
    });

    expect(body).toContain("| #45-1 | 合格 | #45-1 条件別表を作る |");
  });

  it("#45-2 head SHAと実行IDを含む証拠をPRコメントに投稿する", async () => {
    const createComment = vi.fn();
    const github = {
      paginate: vi.fn().mockResolvedValue([]),
      rest: {
        pulls: {
          get: vi.fn().mockResolvedValue({ data: { head: { sha: "abc123" } } }),
        },
        issues: {
          listComments: vi.fn(),
          updateComment: vi.fn(),
          createComment,
        },
      },
    };
    const context = { repo: { owner: "example", repo: "repo" }, issue: { number: 9 } };
    const body = buildEvidenceComment({
      results: report([]),
      headSha: "abc123",
      runId: 12,
      runUrl: "https://github.com/example/repo/actions/runs/12",
    });

    expect(body).toContain("Head SHA: `abc123`");
    expect(body).toContain("[12](https://github.com/example/repo/actions/runs/12)");
    await upsertEvidenceComment({ github, context, body, headSha: "abc123" });
    expect(createComment).toHaveBeenCalledWith({
      owner: "example",
      repo: "repo",
      issue_number: 9,
      body,
    });
  });

  it("#45-3 新しいhead SHAで既存の証拠コメントを更新する", async () => {
    const updateComment = vi.fn();
    const createComment = vi.fn();
    const github = {
      paginate: vi.fn().mockResolvedValue([
        {
          id: 34,
          body: `${ACCEPTANCE_EVIDENCE_MARKER}\nHead SHA: old-sha`,
          user: { login: "github-actions[bot]" },
        },
      ]),
      rest: {
        pulls: {
          get: vi.fn().mockResolvedValue({ data: { head: { sha: "new-sha" } } }),
        },
        issues: {
          listComments: vi.fn(),
          updateComment,
          createComment,
        },
      },
    };
    const context = { repo: { owner: "example", repo: "repo" }, issue: { number: 9 } };
    const body = buildEvidenceComment({
      results: report([]),
      headSha: "new-sha",
      runId: 13,
      runUrl: "https://github.com/example/repo/actions/runs/13",
    });

    await upsertEvidenceComment({ github, context, body, headSha: "new-sha" });

    expect(updateComment).toHaveBeenCalledWith({
      owner: "example",
      repo: "repo",
      comment_id: 34,
      body: expect.stringContaining("Head SHA: `new-sha`"),
    });
    expect(createComment).not.toHaveBeenCalled();
  });

  it("#45-3 古い実行は最新headの証拠コメントを更新しない", async () => {
    const github = {
      paginate: vi.fn(),
      rest: {
        pulls: {
          get: vi.fn().mockResolvedValue({ data: { head: { sha: "new-sha" } } }),
        },
        issues: {
          listComments: vi.fn(),
          updateComment: vi.fn(),
          createComment: vi.fn(),
        },
      },
    };
    const context = { repo: { owner: "example", repo: "repo" }, issue: { number: 9 } };

    await upsertEvidenceComment({
      github,
      context,
      body: "stale evidence",
      headSha: "old-sha",
    });

    expect(github.paginate).not.toHaveBeenCalled();
    expect(github.rest.issues.updateComment).not.toHaveBeenCalled();
    expect(github.rest.issues.createComment).not.toHaveBeenCalled();
  });

  it("#45-3 人間の同一マーカーコメントは更新せずCI用コメントを作成する", async () => {
    const createComment = vi.fn();
    const updateComment = vi.fn();
    const github = {
      paginate: vi.fn().mockResolvedValue([
        {
          id: 34,
          body: ACCEPTANCE_EVIDENCE_MARKER,
          user: { login: "jun-shiromizu" },
        },
      ]),
      rest: {
        pulls: {
          get: vi.fn().mockResolvedValue({ data: { head: { sha: "current-sha" } } }),
        },
        issues: {
          listComments: vi.fn(),
          updateComment,
          createComment,
        },
      },
    };
    const context = { repo: { owner: "example", repo: "repo" }, issue: { number: 9 } };

    await upsertEvidenceComment({
      github,
      context,
      body: "new evidence",
      headSha: "current-sha",
    });

    expect(updateComment).not.toHaveBeenCalled();
    expect(createComment).toHaveBeenCalledWith({
      owner: "example",
      repo: "repo",
      issue_number: 9,
      body: "new evidence",
    });
  });

  it("#45-4 条件ID付きテストがない場合は明示する", () => {
    const body = buildEvidenceComment({
      results: report([assertion("通常のテスト", "passed", "#45-4 describe 通常のテスト")]),
      headSha: "abc123",
      runId: 12,
      runUrl: "https://github.com/example/repo/actions/runs/12",
    });

    expect(body).toContain("このPRには条件ID付きテストがありません。");
  });

  it("#45-4 テスト名の先頭以外やdescribe名のIDを条件として扱わない", () => {
    const body = buildEvidenceComment({
      results: report([
        assertion("結果を扱う #45-1 ケース", "passed"),
        assertion("#45-1 #45-2 条件を混同しない", "passed"),
      ]),
      headSha: "abc123",
      runId: 12,
      runUrl: "https://github.com/example/repo/actions/runs/12",
    });

    expect(body).toContain("| #45-1 | 合格 |");
    expect(body).not.toContain("| #45-2 |");
  });

  it("#45-5 条件ID付きの失敗テストを不合格として表示する", () => {
    const body = buildEvidenceComment({
      results: report([
        assertion("#45-5 通過したケース", "passed"),
        assertion("#45-5 意図的に失敗したケース", "failed"),
      ]),
      headSha: "abc123",
      runId: 12,
      runUrl: "https://github.com/example/repo/actions/runs/12",
    });

    expect(body).toContain("| #45-5 | 不合格 | #45-5 通過したケース<br>#45-5 意図的に失敗したケース |");
  });
});
