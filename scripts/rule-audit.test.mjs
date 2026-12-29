import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const skill = readFileSync(".github/skills/rule-audit/SKILL.md", "utf8");
const instructions = readFileSync(".github/copilot-instructions.md", "utf8");
const audit = readFileSync("specs/audit/2026-12-29-information-messenger.md", "utf8");

describe("ルール監査の運用", () => {
  it("#74-1 スキルが監査記録の保存先と再実行に必要な形式を定める", () => {
    expect(skill).toMatch(/^---\nname: rule-audit\ndescription: '.+'\n---/);
    expect(skill).toContain("specs/audit/YYYY-MM-DD-<対象>.md");
    for (const requirement of ["基準コミット", "番号付きルール", "状態×ステップ", "出典", "回答状況"]) {
      expect(skill).toContain(requirement);
    }
    expect(skill).toContain("実装・テスト・モデルを見ない");
    expect(skill).toContain("上書きせず");
  });

  it("#74-2 初回監査が番号付き要求と根拠付きの状態×ステップを記録する", () => {
    expect(audit).toContain("情報分離と伝令");
    expect(audit).toContain("6ffac811b72b2f8a7c511e49f032fefb641a01ac");
    const rules = audit.split("## 番号付きルール")[1].split("## 状態×ステップ")[0];
    expect([...rules.matchAll(/^\d+\. .+（spec /gm)].length).toBeGreaterThanOrEqual(8);
    const matrix = audit.split("## 状態×ステップ")[1].split("## 空白・質問")[0];
    for (const section of ["### ハードの敵報告", "### ハードの命令伝令"]) {
      const table = matrix.split(section)[1].split("###")[0];
      const entries = table.split("\n").filter((line) => /^\| (?:報告が|部隊へ|部隊に|帰還報告が)/.test(line));
      expect(entries.length).toBeGreaterThanOrEqual(2);
      for (const entry of entries) {
        const cells = entry.split("|").slice(1, -1).map((cell) => cell.trim());
        expect(cells).toHaveLength(3);
        for (const result of cells.slice(1)) {
          expect(result).toMatch(/^(許可|拒否|文書が言っていない)（\d/);
        }
      }
    }
    const rows = matrix.split("\n").filter((line) => /^\| (?:イージー|ハード|開戦前)：/.test(line));
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const cells = row.split("|").slice(1, -1).map((cell) => cell.trim());
      expect(cells).toHaveLength(5);
      for (const result of [cells[2], cells[4]]) {
        expect(result).toMatch(/^(許可|拒否|文書が言っていない)（\d/);
      }
    }
    expect(matrix).toContain("文書が言っていない");
    const unresolved = rows.flatMap((row) => row.split("|").slice(1, -1))
      .filter((cell) => cell.trim().startsWith("文書が言っていない"));
    expect(unresolved).toHaveLength(5);
    expect(audit).toContain("未決定セルは5セル");
    expect(audit).toContain("新規候補は **3件**");
    expect(audit).toContain("人間判定待ち");
  });

  it("#74-3 常時指示に即時・バッチ・記録のみの線引きがある", () => {
    expect(instructions).toMatch(/情報分離・勝敗・取り消せない変更.*即時質問/);
    expect(instructions).toMatch(/その他はバッチ質問/);
    expect(instructions).toMatch(/安全側の既定.*記録のみ/);
    expect(instructions).toContain(".github/skills/rule-audit/SKILL.md");
  });

  it("#74-4 質問・回答を記録し設計文書から不変条件、コードの順に反映する", () => {
    expect(skill).toMatch(/質問は識別子.*回答・未回答を記録/);
    expect(skill).toMatch(/設計文書に決定を記録し、必要な不変条件を人間の承認を経て更新し、その後にコード・テストへ反映/);
    expect(skill).toContain("formal-spec-maintenance");
  });
});
