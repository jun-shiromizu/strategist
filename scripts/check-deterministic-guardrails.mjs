import { readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { ESLint } from "eslint";

const baseline = JSON.parse(
  readFileSync(new URL("./deterministic-guardrails-baseline.json", import.meta.url), "utf8"),
);

function fingerprint(filePath, message, root) {
  const file = relative(root, filePath).split(sep).join("/");
  const restrictedImport = message.message.match(/^'([^']+)' import from '([^']+)'/);
  const detail = restrictedImport
    ? `${restrictedImport[1]}@${restrictedImport[2]}`
    : message.messageId ?? message.message;
  return `${file}|${message.ruleId}|${detail}`;
}

export function partitionBaselineViolations(results, allowedBaseline = baseline, root = process.cwd()) {
  const remaining = new Map(Object.entries(allowedBaseline));
  let accepted = 0;
  const unbaselinedResults = results.map((result) => {
    const messages = result.messages.filter((message) => {
      const key = fingerprint(result.filePath, message, root);
      const count = remaining.get(key) ?? 0;
      if (count === 0) return true;
      remaining.set(key, count - 1);
      accepted += 1;
      return false;
    });
    const errorCount = messages.filter((message) => message.severity === 2).length;
    const warningCount = messages.filter((message) => message.severity === 1).length;
    return {
      ...result,
      messages,
      errorCount,
      warningCount,
      fatalErrorCount: messages.filter((message) => message.fatal).length,
      fixableErrorCount: messages.filter((message) => message.severity === 2 && message.fix).length,
      fixableWarningCount: messages.filter((message) => message.severity === 1 && message.fix).length,
    };
  }).filter((result) => result.messages.length > 0);

  return { accepted, unbaselinedResults };
}

async function main() {
  const eslint = new ESLint();
  const results = await eslint.lintFiles(["."]);
  const { accepted, unbaselinedResults } = partitionBaselineViolations(results, baseline);
  if (accepted > 0) console.log(`既存違反をベースラインで許容: ${accepted}件`);

  if (unbaselinedResults.length > 0) {
    const formatter = await eslint.loadFormatter("stylish");
    console.error(formatter.format(unbaselinedResults));
    process.exitCode = 1;
    return;
  }

  console.log("ESLint の新規違反はありません。");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
