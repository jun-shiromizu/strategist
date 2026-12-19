import { readdir, readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { parse } from "yaml";

const nonempty = (value) => typeof value === "string" && value.trim().length > 0;
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const idPattern = /\b[A-Z][A-Z0-9]*-\d+\b/g;

export function validateE2E(catalog, documents, titles, skippedTitles = []) {
  const errors = [];
  const preconditions = new Set();
  if (!object(catalog) || !Array.isArray(catalog.preconditions)) {
    errors.push("_preconditions.yaml: preconditions は配列である必要があります");
  } else {
    for (const entry of catalog.preconditions) {
      if (!object(entry) || !nonempty(entry.id) || !nonempty(entry.description) ||
          !["planned", "implemented", "blocked"].includes(entry.status)) {
        errors.push("_preconditions.yaml: 前提条件の id、description、status が不正です");
      } else if (preconditions.has(entry.id)) {
        errors.push(`前提条件IDが重複しています: ${entry.id}`);
      } else {
        preconditions.add(entry.id);
      }
    }
  }
  const scenarios = new Map();
  for (const [file, doc] of documents) {
    if (!object(doc) || !nonempty(doc.feature) || !Array.isArray(doc.scenarios) || !doc.scenarios.length) {
      errors.push(`${file}: feature と scenarios が必要です`);
      continue;
    }
    for (const scenario of doc.scenarios) {
      if (!object(scenario) || !nonempty(scenario.id) || !/^[A-Z][A-Z0-9]*-\d+$/.test(scenario.id)) {
        errors.push(`${file}: シナリオIDが不正です`);
        continue;
      }
      const { id } = scenario;
      if (scenarios.has(id)) errors.push(`シナリオIDが重複しています: ${id}`);
      scenarios.set(id, scenario.status);
      if (!nonempty(scenario.title)) errors.push(`${id}: title が必要です`);
      if (!["normal", "error", "boundary", "regression"].includes(scenario.category)) errors.push(`${id}: category が不正です`);
      if (!["planned", "implemented", "blocked", "skipped"].includes(scenario.status)) errors.push(`${id}: status が不正です`);
      if (["blocked", "skipped"].includes(scenario.status) && !nonempty(scenario.reason)) errors.push(`${id}: reason が必要です`);
      if (!Array.isArray(scenario.preconditions) || scenario.preconditions.some((p) => !nonempty(p))) {
        errors.push(`${id}: preconditions は文字列の配列である必要があります`);
      } else {
        for (const p of scenario.preconditions) if (!preconditions.has(p)) errors.push(`${id}: 未登録の前提条件 ${p}`);
      }
      for (const field of ["steps", "expected"]) {
        if (!Array.isArray(scenario[field]) || !scenario[field].length || scenario[field].some((item) => !nonempty(item))) {
          errors.push(`${id}: ${field} は空でない文字列の配列である必要があります`);
        }
      }
    }
  }
  const testIds = new Set(titles.flatMap((title) => title.match(idPattern) ?? []));
  for (const title of titles) {
    if (!title.match(idPattern)) errors.push(`シナリオIDのないテスト: ${title}`);
  }
  const skippedIds = new Set(skippedTitles.flatMap((title) => title.match(idPattern) ?? []));
  for (const [id, status] of scenarios) {
    if (status === "implemented" && !testIds.has(id)) errors.push(`${id}: 対応するテストがありません`);
    if (status === "implemented" && skippedIds.has(id)) errors.push(`${id}: テストがスキップされています`);
    if (status !== "implemented" && testIds.has(id)) errors.push(`${id}: テストが存在しますが implemented ではありません`);
  }
  for (const id of testIds) if (!scenarios.has(id)) errors.push(`${id}: 対応するシナリオがありません`);
  return errors;
}

async function yamlFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(entries.map((entry) => {
    const path = `${dir}/${entry.name}`;
    return entry.isDirectory() ? yamlFiles(path) : entry.isFile() && /\.ya?ml$/.test(path) ? [path] : [];
  }));
  return files.flat();
}

function collectTitles(suite) {
  return [
    ...(suite.specs ?? []).map((spec) => ({
      title: spec.title,
      skipped: spec.tests.some((test) => test.expectedStatus === "skipped"),
    })),
    ...(suite.suites ?? []).flatMap(collectTitles),
  ];
}

async function main() {
  const files = await yamlFiles("specs/e2e");
  const catalogFile = "specs/e2e/_preconditions.yaml";
  const catalog = parse(await readFile(catalogFile, "utf8"), { uniqueKeys: true });
  const documents = await Promise.all(files.filter((file) => file !== catalogFile).map(async (file) =>
    [file, parse(await readFile(file, "utf8"), { uniqueKeys: true })]));
  const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
  const result = spawnSync(process.execPath, [cli, "test", "--list", "--reporter=json"], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`Playwright 一覧取得に失敗しました: ${result.stderr || result.stdout}`);
  const tests = JSON.parse(result.stdout).suites.flatMap(collectTitles);
  const errors = validateE2E(catalog, documents, tests.map((test) => test.title), tests.filter((test) => test.skipped).map((test) => test.title));
  if (errors.length) throw new Error(errors.join("\n"));
  console.log(`E2E同期確認: ${documents.length}仕様ファイル、${tests.length}テスト`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error); process.exitCode = 1; });
}
