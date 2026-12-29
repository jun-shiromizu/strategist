import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.[cm]?js$|\.ts$/.test(specifier)) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});

const { BALANCE_POLICIES, DEFAULT_BALANCE_GAMES, renderBalanceSummary, runBalanceTournament } =
  await import("../../src/game/balance.ts");
const BATTLE_IDS = ["river-three", "bridges-five", "crossroads-seven"];
const VALUE_OPTIONS = new Set([
  "games",
  "seeds",
  "policies",
  "battle",
  "max-seconds",
  "settings",
  "output",
]);

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const HELP = `使い方: node --experimental-strip-types specs/balance/run.mjs [options]

Options:
  --games N                 対局数（既定 ${DEFAULT_BALANCE_GAMES}。鏡像対局単位で指定）
  --seeds N,N,...           固定シード集合を上書き
  --policies charge,headquarters
                            総当たりする方針（既定 ${BALANCE_POLICIES.join(",")})
  --battle ID               戦場（既定 river-three）
  --max-seconds N            1局の上限（既定 1800）
  --settings FILE            JSON設定ファイル
  --output FILE              結果JSONの保存先（既定 specs/balance/baseline.json）
  --help                     このヘルプを表示
`;

function parseArguments(args) {
  const options = {};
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

function parsePositiveInteger(value, label) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${label}は正の整数で指定してください。`);
  }
  return parsed;
}

function parseList(value, parser, label) {
  const items = value.split(",").map((item) => item.trim());
  if (items.some((item) => item === "")) throw new Error(`${label}に空の項目があります。`);
  return items.map((item) => parser(item, label));
}

function readSettings(options) {
  const fileSettings = options.settings
    ? JSON.parse(readFileSync(resolve(ROOT, options.settings), "utf8"))
    : {};
  const policies = options.policies
    ? parseList(options.policies, (value) => value, "方針")
    : fileSettings.policies ?? [...BALANCE_POLICIES];
  if (policies.some((policy) => !BALANCE_POLICIES.includes(policy))) {
    throw new Error(`方針は ${BALANCE_POLICIES.join("、")} から指定してください。`);
  }
  const matchupCount = policies.length * (policies.length - 1);
  if (matchupCount === 0) throw new Error("方針は2種類以上指定してください。");
  const explicitSeeds = options.seeds
    ? parseList(options.seeds, (value, label) => parsePositiveInteger(value, label), "シード")
    : fileSettings.seeds;
  const requestedGames = options.games
    ? parsePositiveInteger(options.games, "対局数")
    : fileSettings.games ?? (explicitSeeds ? explicitSeeds.length * matchupCount : DEFAULT_BALANCE_GAMES);
  if (requestedGames % matchupCount !== 0) {
    throw new Error(`対局数は鏡像を含む方針組合せ数 ${matchupCount} の倍数にしてください。`);
  }
  const seedCount = requestedGames / matchupCount;
  const seeds = explicitSeeds ?? Array.from({ length: seedCount }, (_, index) => index + 1);
  if (seeds.length !== seedCount) {
    throw new Error(`指定対局数にはシードが${seedCount}個必要です（指定: ${seeds.length}個）。`);
  }
  const battleId = options.battle ?? fileSettings.battleId ?? "river-three";
  if (!BATTLE_IDS.includes(battleId)) throw new Error(`戦場IDが不正です: ${battleId}`);
  if ((options.mode ?? fileSettings.mode ?? "easy") !== "easy") {
    throw new Error("ヘッドレス計測はイージーモードのみ対応します。");
  }
  return {
    battleId,
    mode: "easy",
    maxDurationSeconds: parsePositiveInteger(
      options["max-seconds"] ?? fileSettings.maxDurationSeconds ?? "1800",
      "最大時間",
    ),
    seeds,
    policies,
  };
}

export function resolveOutputPaths(output) {
  if (!/\.json$/i.test(output)) {
    throw new Error("結果ファイルは .json 拡張子で指定してください。");
  }
  const jsonPath = resolve(ROOT, output);
  return { jsonPath, summaryPath: jsonPath.replace(/\.json$/i, ".md") };
}

function main() {
  const options = parseArguments(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(HELP);
    return;
  }
  const settings = readSettings(options);
  const { jsonPath, summaryPath } = resolveOutputPaths(options.output ?? "specs/balance/baseline.json");
  const startedAt = process.hrtime.bigint();
  const result = runBalanceTournament(settings);
  result.executionMilliseconds = Number(process.hrtime.bigint() - startedAt) / 1e6;
  mkdirSync(dirname(jsonPath), { recursive: true });
  writeFileSync(jsonPath, `${JSON.stringify(result, null, 2)}\n`);
  writeFileSync(summaryPath, renderBalanceSummary(result));
  process.stdout.write(`対局: ${result.games.length}局、実行時間: ${(result.executionMilliseconds / 1000).toFixed(2)}秒\n`);
  process.stdout.write(`JSON: ${jsonPath}\n要約: ${summaryPath}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
