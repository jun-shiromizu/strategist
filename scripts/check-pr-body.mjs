import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const headings = ["背景", "変更概要", "対応詳細", "追加・変更したテスト", "Issueの受入条件との対応", "検証結果", "補足"];

export function validatePrBody(body, files) {
  const sections = new Map();
  let section;
  let fence;
  for (const line of (body ?? "").split(/\r?\n/)) {
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length && /^ {0,3}(?:`+|~+)\s*$/.test(line)) fence = undefined;
      if (section) sections.set(section, `${sections.get(section)}\n${line}`);
      continue;
    }
    const match = !fence && /^ {0,3}##[ \t]+(.+?)\s*#*\s*$/.exec(line);
    if (match) {
      section = match[1];
      sections.set(section, "");
    } else if (section) {
      sections.set(section, `${sections.get(section)}\n${line}`);
    }
  }
  const errors = [];
  for (const heading of headings) {
    if (!sections.has(heading)) errors.push(`見出しがありません: ${heading}`);
    else if (!sections.get(heading).trim()) errors.push(`内容がありません: ${heading}`);
  }
  const details = sections.get("対応詳細") ?? "";
  for (const file of files) {
    if (!details.includes(`\`${file}\``)) errors.push(`対応詳細にファイルがありません: ${file}`);
  }
  const tests = sections.get("追加・変更したテスト") ?? "";
  const names = [...tests.matchAll(/`([^`\n]+)`/g)].map((match) => match[1]);
  if (!/\b[A-Z][A-Z0-9]*-\d+\b/.test(tests) &&
      !names.some((name) => !files.includes(name) && !existsSync(name) &&
        !/\.(?:[cm]?[jt]sx?|ya?ml)$/.test(name) &&
        !/^(?:npm|npx|node|pnpm|yarn|bun|vitest|playwright|git)\b/.test(name)) &&
      !/(?:^|\n)\s*(?:[-*]\s*)?(?:なし(?:[（(].*)?|テスト(?:の)?(?:追加・変更|追加|変更|を追加・変更|を追加|を変更)(?:は)?(?:なし|していない).*)\s*(?=\n|$)/.test(tests)) {
    errors.push("追加・変更したテストにテスト名またはシナリオIDを記載してください");
  }
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
    const pr = event.pull_request;
    const files = execFileSync("git", ["diff", "--name-only", "-z", `${pr.base.sha}...${pr.head.sha}`], { encoding: "utf8" }).split("\0").filter(Boolean);
    const errors = validatePrBody(pr.body, files);
    if (errors.length) throw new Error(errors.join("\n"));
    console.log(`PR本文確認: ${files.length}ファイル`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
