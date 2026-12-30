import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const VALUE_OPTIONS = new Set([
  "games",
  "seeds",
  "policies",
  "battle",
  "formations",
  "max-seconds",
  "settings",
  "output",
]);

export function parseArguments(args: string[]): Record<string, string> | { help: true } {
  const options: Record<string, string> = {};
  for (let index = 0; index < args.length; index += 1) {
    const key = args[index];
    if (key === "--help") return { help: true };
    if (!key.startsWith("--") || args[index + 1] === undefined) {
      throw new Error(`引数が不正です: ${key}`);
    }
    const name = key.slice(2);
    if (!VALUE_OPTIONS.has(name)) throw new Error(`不明なオプションです: ${key}`);
    options[name] = args[++index];
  }
  return options;
}

export function resolveOutputPaths(output: string): { jsonPath: string; summaryPath: string } {
  if (!/\.json$/i.test(output)) {
    throw new Error("結果ファイルは .json 拡張子で指定してください。");
  }
  const jsonPath = resolve(ROOT, output);
  return { jsonPath, summaryPath: jsonPath.replace(/\.json$/i, ".md") };
}
