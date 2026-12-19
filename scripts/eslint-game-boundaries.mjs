import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const modelPath = resolve(root, "src/game/model");
const enginePath = resolve(root, "src/game/engine");
const modelImports = new Set([
  "BattleId",
  "EncounterPolicy",
  "GameMode",
  "MAP_HEIGHT",
  "MAP_WIDTH",
  "OrderKind",
  "PlayerView",
  "Position",
  "Terrain",
]);
const engineImports = new Set([
  "createInitialState",
  "dispatchScout",
  "getBattleReplay",
  "getPlayerView",
  "issueOrder",
  "isValidDestination",
  "startBattle",
  "tick",
]);
const forbiddenApiChains = new Map([
  ["globalThis.Math.random", "Math.random"],
  ["global.Math.random", "Math.random"],
  ["window.Math.random", "Math.random"],
  ["globalThis.Date.now", "Date.now"],
  ["global.Date.now", "Date.now"],
  ["window.Date.now", "Date.now"],
  ["globalThis.performance.now", "performance.now"],
  ["window.performance.now", "performance.now"],
  ["global.performance.now", "performance.now"],
]);
const forbiddenDestructures = new Map([
  ["Math", new Set(["random"])],
  ["globalThis.Math", new Set(["random"])],
  ["global.Math", new Set(["random"])],
  ["window.Math", new Set(["random"])],
  ["Date", new Set(["now"])],
  ["globalThis.Date", new Set(["now"])],
  ["global.Date", new Set(["now"])],
  ["window.Date", new Set(["now"])],
  ["performance", new Set(["now"])],
  ["globalThis.performance", new Set(["now"])],
  ["global.performance", new Set(["now"])],
  ["window.performance", new Set(["now"])],
]);

function isAppFile(filename) {
  return resolve(filename) === resolve(root, "src/App.tsx");
}

function isGameFile(filename) {
  return relative(root, resolve(filename)).split(sep).slice(0, 2).join("/") === "src/game";
}

function resolvedGameModule(source, filename) {
  if (typeof source !== "string") return null;
  const resolved = resolve(dirname(filename), source).replace(/\.[cm]?[jt]sx?$/, "");
  if (resolved === modelPath) return "model";
  if (resolved === enginePath) return "engine";
  return null;
}

function isReactOrDomModule(source) {
  return source === "react"
    || source.startsWith("react/")
    || source === "react-dom"
    || source.startsWith("react-dom/")
    || source === "jsdom"
    || source.startsWith("@testing-library/");
}

function literalValue(node) {
  return node?.type === "Literal" && typeof node.value === "string" ? node.value : null;
}

function importedTypeName(node) {
  if (!node) return null;
  if (node.type === "Identifier") return node.name;
  return node.type === "TSQualifiedName" ? importedTypeName(node.left) : null;
}

function memberChain(node) {
  if (
    node.type === "ChainExpression"
    || node.type === "TSAsExpression"
    || node.type === "TSSatisfiesExpression"
    || node.type === "TSInstantiationExpression"
    || node.type === "TSNonNullExpression"
    || node.type === "TSTypeAssertion"
  ) {
    return memberChain(node.expression);
  }
  if (node.type === "Identifier") return [node.name];
  if (node.type !== "MemberExpression") return null;

  const object = memberChain(node.object);
  const property = node.computed
    ? literalValue(node.property)
    : node.property.type === "Identifier" ? node.property.name : null;
  return object && property ? [...object, property] : null;
}

function patternPropertyName(property) {
  if (property.type !== "Property") return null;
  return property.computed
    ? literalValue(property.key)
    : property.key.type === "Identifier" ? property.key.name : literalValue(property.key);
}

const gameBoundaryRule = {
  meta: {
    type: "problem",
    docs: { description: "enforce deterministic game and player-view boundaries" },
    schema: [],
    messages: {
      dynamicGameImport: "動的 import でゲームエンジン内部へアクセスできません。",
      dynamicUiImport: "ゲーム層から React・DOM の動的 import はできません。",
      dynamicUnknownImport: "この境界では解決先を判定できない動的 import はできません。",
      restrictedTypeImport: "'{{name}}' 型の直接参照はゲーム層の許可リスト外です。",
      restrictedStaticImport: "'{{name}}' import from '{{source}}' is restricted by the game boundary.",
      nondeterministicApi: "{{api}} は src/game/ で使用できません。シードまたは tick を使用してください。",
    },
  },
  create(context) {
    const filename = context.filename;
    const app = isAppFile(filename);
    const game = isGameFile(filename);

    return {
      ImportDeclaration(node) {
        const source = literalValue(node.source);
        const target = resolvedGameModule(source, filename);
        if (!app || !source?.includes("//") || !target) return;

        const allowed = target === "model" ? modelImports : engineImports;
        if (node.specifiers.length === 0) {
          context.report({
            node,
            messageId: "restrictedStaticImport",
            data: { name: "*", source },
          });
          return;
        }

        for (const specifier of node.specifiers) {
          const name = specifier.type === "ImportSpecifier"
            ? specifier.imported.name ?? specifier.imported.value
            : specifier.type === "ImportNamespaceSpecifier" ? "*" : "default";
          if (!allowed.has(name)) {
            context.report({
              node: specifier,
              messageId: "restrictedStaticImport",
              data: { name, source },
            });
          }
        }
      },
      ImportExpression(node) {
        const source = literalValue(node.source);
        const target = resolvedGameModule(source, filename);
        if (app && (target || source === null)) {
          context.report({ node, messageId: source === null ? "dynamicUnknownImport" : "dynamicGameImport" });
        } else if (game && (source === null || isReactOrDomModule(source))) {
          context.report({ node, messageId: source === null ? "dynamicUnknownImport" : "dynamicUiImport" });
        }
      },
      TSImportType(node) {
        const source = literalValue(node.source);
        const target = resolvedGameModule(source, filename);
        if (app && target) {
          const name = importedTypeName(node.qualifier);
          const allowed = target === "model" ? modelImports : engineImports;
          if (!name || !allowed.has(name)) {
            context.report({
              node,
              messageId: "restrictedTypeImport",
              data: { name: name ?? "*" },
            });
          }
        } else if (game && source !== null && isReactOrDomModule(source)) {
          context.report({ node, messageId: "dynamicUiImport" });
        }
      },
      MemberExpression(node) {
        if (!game) return;
        const chain = memberChain(node)?.join(".");
        const api = chain ? forbiddenApiChains.get(chain) : null;
        if (api) context.report({ node, messageId: "nondeterministicApi", data: { api } });
      },
      VariableDeclarator(node) {
        if (!game || node.id.type !== "ObjectPattern" || !node.init) return;
        const source = memberChain(node.init)?.join(".");
        const forbidden = source ? forbiddenDestructures.get(source) : null;
        if (!forbidden) return;

        for (const property of node.id.properties) {
          const name = patternPropertyName(property);
          if (name && forbidden.has(name)) {
            context.report({
              node: property,
              messageId: "nondeterministicApi",
              data: { api: `${source}.${name}` },
            });
          }
        }
      },
      AssignmentExpression(node) {
        if (!game || node.left.type !== "ObjectPattern") return;
        const source = memberChain(node.right)?.join(".");
        const forbidden = source ? forbiddenDestructures.get(source) : null;
        if (!forbidden) return;

        for (const property of node.left.properties) {
          const name = patternPropertyName(property);
          if (name && forbidden.has(name)) {
            context.report({
              node: property,
              messageId: "nondeterministicApi",
              data: { api: `${source}.${name}` },
            });
          }
        }
      },
    };
  },
};

export default {
  rules: {
    "game-boundaries": gameBoundaryRule,
  },
};
