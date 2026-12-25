export const ACCEPTANCE_EVIDENCE_MARKER = "<!-- acceptance-test-evidence -->";
const CONDITION_ID_PATTERN = /#\d+-\d+\b/g;

export function collectConditionResults(results) {
  const conditions = new Map();

  for (const testFile of results.testResults ?? []) {
    for (const assertion of testFile.assertionResults ?? []) {
      const name = assertion.fullName || assertion.title || assertion.name || "";
      const conditionIds = new Set(name.match(CONDITION_ID_PATTERN) ?? []);

      for (const conditionId of conditionIds) {
        const condition = conditions.get(conditionId) ?? { names: [], statuses: [] };
        condition.names.push(name);
        condition.statuses.push(assertion.status);
        conditions.set(conditionId, condition);
      }
    }
  }

  return [...conditions.entries()]
    .map(([conditionId, condition]) => ({
      conditionId,
      names: condition.names,
      status: condition.statuses.includes("failed")
        ? "不合格"
        : condition.statuses.every((status) => status === "passed")
          ? "合格"
          : "未実行（skipを含む）",
    }))
    .sort((left, right) => left.conditionId.localeCompare(right.conditionId, undefined, { numeric: true }));
}

function escapeTableCell(value) {
  return String(value).replaceAll("|", "\\|").replaceAll(/\r?\n/g, " ");
}

export function buildEvidenceComment({ results, headSha, runId, runUrl }) {
  const lines = [
    ACCEPTANCE_EVIDENCE_MARKER,
    "## 受け入れ条件テストの証拠",
    "",
    `- Head SHA: \`${headSha}\``,
    `- ワークフロー実行 ID: [${runId}](${runUrl})`,
    "",
  ];

  if (!results) {
    lines.push("テスト結果JSONが生成されず、条件ごとの合否を確認できませんでした。");
    return lines.join("\n");
  }

  const conditions = collectConditionResults(results);
  if (conditions.length === 0) {
    lines.push("このPRには条件ID付きテストがありません。");
    return lines.join("\n");
  }

  lines.push("| 条件ID | 合否 | テスト名 |", "| --- | --- | --- |");
  for (const condition of conditions) {
    const names = condition.names.map(escapeTableCell).join("<br>");
    lines.push(`| ${condition.conditionId} | ${condition.status} | ${names} |`);
  }

  return lines.join("\n");
}

export async function upsertEvidenceComment({ github, context, body, headSha }) {
  const { owner, repo } = context.repo;
  const issue_number = context.issue.number;
  const pullRequest = await github.rest.pulls.get({ owner, repo, pull_number: issue_number });
  if (pullRequest.data.head.sha !== headSha) return false;

  const comments = await github.paginate(github.rest.issues.listComments, {
    owner,
    repo,
    issue_number,
    per_page: 100,
  });
  const existing = comments.find((comment) =>
    comment.user?.login === "github-actions[bot]" && comment.body?.includes(ACCEPTANCE_EVIDENCE_MARKER));

  if (existing) {
    await github.rest.issues.updateComment({
      owner,
      repo,
      comment_id: existing.id,
      body,
    });
  } else {
    await github.rest.issues.createComment({ owner, repo, issue_number, body });
  }
  return true;
}
