import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const configPath = new URL("./transform-config.json", import.meta.url);
const config = JSON.parse(readFileSync(configPath, "utf8"));
const tempDir = mkdtempSync(join(tmpdir(), "fuubun-mbt-"));

function runQuint(args) {
  const result = spawnSync("npx", ["--yes", `@informalsystems/quint@${config.quintVersion}`, ...args], {
    cwd: root,
    encoding: "utf8",
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Quint command failed (${result.status}): ${args.join(" ")}`);
}

function unwrap(value) {
  if (value && typeof value === "object" && "#bigint" in value) return Number(value["#bigint"]);
  if (value && typeof value === "object" && "#map" in value) {
    return Object.fromEntries(value["#map"].map(([key, item]) => [key, unwrap(item)]));
  }
  if (value && typeof value === "object" && "#set" in value) return value["#set"].map(unwrap);
  return value;
}

function readStates(path) {
  return JSON.parse(readFileSync(path, "utf8")).states;
}

function scenarioActions(testName, states) {
  const adapter = config.scenarioAdapters?.[testName] ?? {};
  const actions = [...(adapter.prefix ?? [])];
  for (let index = 1; index < states.length; index += 1) {
    const before = states[index - 1];
    const after = states[index];
    if (!after.scouts || !after.orderPhase) break;

    const elapsed = (unwrap(after.now) - unwrap(before.now)) * (adapter.ticksPerModelTick ?? 1);
    for (let second = 0; second < elapsed; second += 1) actions.push({ kind: "tick" });

    const oldScouts = unwrap(before.scouts);
    const newScouts = unwrap(after.scouts);
    for (const id of Object.keys(newScouts)) {
      const previous = oldScouts[id];
      const current = newScouts[id];
      const previousBody = unwrap(before.scoutActual)?.[id];
      const currentBody = unwrap(after.scoutActual)?.[id];
      if (!previousBody?.turnedBack && currentBody?.turnedBack) {
        actions.push({ kind: "waitScout", id, phase: "unreported" });
      }
      if (previous.phase === current.phase) continue;
      if (current.phase === "outbound") {
        actions.push({ kind: "dispatchScout", id, zone: current.target });
      } else if (current.phase === "arrived" || current.phase === "returning" || current.phase === "returned") {
        actions.push({ kind: "waitScout", id, phase: current.phase === "arrived" ? "report" : "returned" });
      }
    }

    const previousOrder = before.orderPhase;
    const currentOrder = after.orderPhase;
    if (previousOrder !== currentOrder) {
      if (currentOrder === "outbound") actions.push({ kind: "issueOrder", zone: after.requestedOrder });
      else if (currentOrder === "arrived" || currentOrder === "returning" || currentOrder === "returned") {
        actions.push({ kind: "waitOrder", phase: currentOrder === "arrived" ? "delivered" : "returned" });
      }
    }

    if (
      before.enemyPresent !== after.enemyPresent ||
      before.enemyZone !== after.enemyZone ||
      before.enemyStrength?.["#bigint"] !== after.enemyStrength?.["#bigint"] ||
      JSON.stringify(before.allyActualZones) !== JSON.stringify(after.allyActualZones) ||
      before.generalEverSawEnemy !== after.generalEverSawEnemy
    ) {
      actions.push({ kind: "environment" });
    }
  }

  if (testName === "scenarioDLimitTest") {
    actions.push({ kind: "dispatchScout", id: "three", zone: "base", rejected: "scout-limit" });
  }
  actions.push(...(adapter.suffix ?? []));
  if (actions.length === 0) throw new Error(`No actions were recovered from ${testName}`);
  return actions;
}

function randomActions(states) {
  return states.slice(1).map((state) => {
    const action = state["mbt::actionTaken"];
    const picks = state["mbt::nondetPicks"];
    const pick = (name) => {
      const item = picks[name];
      return item?.tag === "Some" ? unwrap(item.value) : undefined;
    };

    switch (action) {
      case "advanceTime":
        return { kind: "tick" };
      case "dispatchScout":
        return { kind: "dispatchScout", id: pick("id"), zone: pick("target") };
      case "issueOrder":
        return { kind: "issueOrder", zone: pick("target") };
      case "deliverScout":
        return { kind: "waitScout", id: pick("id"), phase: "report" };
      case "returnScout":
      case "finishScout":
        return { kind: "waitScout", id: pick("id"), phase: "returned" };
      case "deliverOrder":
        return { kind: "waitOrder", phase: "delivered" };
      case "returnOrder":
      case "finishOrder":
        return { kind: "waitOrder", phase: "returned" };
      case "moveScout":
      case "scoutTurnBack":
      case "moveEnemy":
      case "moveAlly":
      case "selfObserveEnemy":
        return { kind: "environment" };
      default:
        throw new Error(`Unsupported Quint action in random trace: ${action}`);
    }
  });
}

function discoveryReport(report) {
  return {
    reportId: unwrap(report.reportId),
    enemyId: report.enemyId,
    observedAt: unwrap(report.observedAt),
    arrivedAt: unwrap(report.arrivedAt),
  };
}

function discoveryActions(states) {
  return states.slice(1).flatMap((state, index) => {
    const previous = states[index];
    const previousPending = unwrap(previous.pendingReports).map(discoveryReport);
    const pending = unwrap(state.pendingReports).map(discoveryReport);
    const previousArrived = unwrap(previous.arrivedReports).map(discoveryReport);
    const arrived = unwrap(state.arrivedReports).map(discoveryReport);
    const added = pending.filter((report) => !previousPending.some((old) => old.reportId === report.reportId));
    const delivered = arrived.filter((report) => !previousArrived.some((old) => old.reportId === report.reportId));
    const actions = added.map((report) => ({ kind: "queueDiscovery", report }));
    if (delivered.length > 0) {
      actions.push({
        kind: "arriveDiscoveries",
        time: unwrap(state.now),
        expected: unwrap(state.importantEvents).map((event) => ({
          enemyId: event.enemyId,
          observedAt: unwrap(event.observedAt),
        })),
      });
    }
    return actions;
  });
}

try {
  const scenarioNames = Object.keys(config.scenarioTests);
  runQuint([
    "test",
    "specs/quint/info-separation-test.qnt",
    "--out-itf",
    join(tempDir, "scenario-{test}_{seq}.itf.json"),
    "--match",
    scenarioNames.join("|"),
    "--seed",
    "51",
    "--verbosity",
    "0",
  ]);

  const traces = scenarioNames.map((testName) => {
    const path = readdirSync(tempDir)
      .map((name) => join(tempDir, name))
      .find((name) => name.includes(`scenario-${testName}_`));
    if (!path) throw new Error(`Quint did not write an ITF trace for ${testName}`);
    return {
      id: config.scenarioTests[testName],
      source: `specs/quint/info-separation-test.qnt:${testName}`,
      actions: scenarioActions(testName, readStates(path)),
    };
  });

  for (const seed of config.randomSeeds) {
    const pattern = join(tempDir, `random-${seed}-{seq}.itf.json`);
    runQuint([
      "run",
      "specs/quint/info-separation.qnt",
      "--out-itf",
      pattern,
      "--mbt",
      "--seed",
      String(seed),
      "--max-steps",
      String(config.randomMaxSteps),
      "--verbosity",
      "0",
    ]);
    const path = readdirSync(tempDir)
      .find((name) => name.startsWith(`random-${seed}-`));
    if (!path) throw new Error(`Quint did not write a random ITF trace for seed ${seed}`);
    traces.push({
      id: `random-seed-${seed}`,
      source: `specs/quint/info-separation.qnt:step (seed ${seed})`,
      actions: randomActions(readStates(join(tempDir, path))),
    });
  }

  const discoveryNames = Object.keys(config.discoveryScenarioTests);
  runQuint([
    "test",
    "specs/quint/first-discovery-test.qnt",
    "--out-itf",
    join(tempDir, "discovery-{test}_{seq}.itf.json"),
    "--match",
    discoveryNames.join("|"),
    "--seed",
    "51",
    "--verbosity",
    "0",
  ]);
  const discoveryTraces = discoveryNames.map((testName) => {
    const path = readdirSync(tempDir)
      .map((name) => join(tempDir, name))
      .find((name) => name.includes(`discovery-${testName}_`));
    if (!path) throw new Error(`Quint did not write an ITF trace for ${testName}`);
    return {
      id: config.discoveryScenarioTests[testName],
      source: `specs/quint/first-discovery-test.qnt:${testName}`,
      actions: discoveryActions(readStates(path)),
    };
  });

  const generated = {
    config: {
      initialSeed: config.initialSeed,
      battleId: config.battleId,
      mode: config.mode,
      zones: config.zones,
    },
    traces,
    discoveryTraces,
  };
  const output = `export const traceData = ${JSON.stringify(generated, null, 2)} as const;\n`;
  writeFileSync(new URL("./traces.generated.ts", import.meta.url), output);
  console.log("Generated specs/mbt/traces.generated.ts");
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
