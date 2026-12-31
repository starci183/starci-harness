// proof-lane.mts - `be-pattern-spec-missing`: declared patterns prove their scenarios in integration specs. One app gets one kind of finding for one missing
// proof: BE_PATTERN_SPEC_MISSING per unproven scenario, or, when no declared pattern names a scenario and no integration spec exists at all,
// BE_PROOF_LANE_MISSING (the code of the former R284, kept for the apps that name it).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSlotManifest, ruleParams } from '../../slot/slots.mjs';
import { loadTypescript } from '../../../lib/package-at.mjs';
import { literalText } from '../../../lib/ts-ast.mjs';
import { found, readText } from '../read.mjs';
import type { Parsed, Repo, Ts } from '../rule-types.mjs';

const PROOF_LANE_MISSING = 'BE_PROOF_LANE_MISSING';
const PATTERN_SPEC_MISSING = 'BE_PATTERN_SPEC_MISSING';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const INTEGRATION_SPEC = /^be\/src\/tests\/integration\/.+\.integration-spec\.ts$/;
const PATTERNS = new Set(['logging', 'event-bus', 'queue', 'webhooks', 'realtime', 'fenced-job', 'projection', 'saga', 'idempotency']);
// Fallback saga scenarios until the shared manifest provides its scenario table.
const SAGA_SCENARIOS = ['compensation-on-failure', 'step-order', 'state-version-fences', 'consumer-dedupes'];

/** A disabled test/suite must not contribute its own title or any nested test titles. */
function disabledCall(ts: Ts, node: Parsed) {
  let callee = node.expression;
  let disabled = false;
  while (ts.isPropertyAccessExpression(callee) || ts.isCallExpression(callee)) {
    if (ts.isPropertyAccessExpression(callee) && ['skip', 'todo'].includes(callee.name.text)) disabled = true;
    callee = callee.expression;
  }
  return ts.isIdentifier(callee) && (callee.text === 'xdescribe'
    || (disabled && ['it', 'test', 'describe'].includes(callee.text)));
}

/** A test callback is an inline function or a reference to one, rather than a missing/placeholder value. */
function hasCallback(ts: Ts, node: Parsed) {
  const callback = node.arguments[1];
  return callback && (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)
    || (ts.isIdentifier(callback) && callback.text !== 'undefined') || ts.isPropertyAccessExpression(callback));
}

/** Add scenario ids from literal it/test titles with callbacks; disabled suites and source text provide no proof. */
function addScenarios(ts: Ts, source: Parsed, proven: Parsed) {
  const visit = (node: Parsed) => {
    if (ts.isCallExpression(node) && disabledCall(ts, node)) return;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)
      && ['it', 'test'].includes(node.expression.text) && hasCallback(ts, node)) {
      const title = literalText(ts, node.arguments[0]);
      const colon = title?.indexOf(':') ?? -1;
      if (title && colon > 0) proven.add(title.slice(0, colon));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

/** Only tracked, readable integration specs belong to the proof lane. */
function integrationProof(ts: Ts | null,repoRoot: string, files: string[]) {
  const proven = new Set();
  const specs = [];
  for (const file of files) {
    if (!INTEGRATION_SPEC.test(file)) continue;
    const text = readText(repoRoot, file);
    if (text === null) continue;
    specs.push(file);
    if (ts) addScenarios(ts, ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true), proven);
  }
  return { specs, proven };
}

/** Findings of `be-pattern-spec-missing` at the app root; side passes must not duplicate them. */
export function proofLaneFindings({ repoRoot, files, all = files, repo, manifest }: { repoRoot: string; files: string[]; all?: string[]; repo: Repo; manifest?: Parsed }) {
  if (!repo.sides?.be) return [];
  const patterns = [...new Set<string>(repo.sides.be.patterns ?? [])].filter((pattern) => PATTERNS.has(pattern));
  if (patterns.length === 0) return [];
  const scenarios = ruleParams(manifest ?? loadSlotManifest(), 'be').patternScenarios ?? {};
  const ts = loadTypescript(repoRoot, HERE);
  const { specs, proven } = integrationProof(ts, repoRoot, all);
  const findings = [];
  for (const pattern of patterns) {
    const required = scenarios[pattern] ?? (pattern === 'saga' ? SAGA_SCENARIOS : []);
    for (const scenario of required) {
      const id = `${pattern}/${scenario}`;
      if (!proven.has(id)) findings.push(found(PATTERN_SPEC_MISSING, 'hfs.json',
        `The pattern \`${pattern}\` is declared but no integration spec in be/src/tests/integration holds a test titled \`${id}: ...\`; prove this scenario in the integration lane.`, { pattern, scenario: id }));
    }
  }
  if (specs.length === 0 && findings.length === 0) {
    const declared = patterns.map((pattern) => `\`${pattern}\``).join(', ');
    findings.push(found(PROOF_LANE_MISSING, 'hfs.json',
      `An app declares ${declared} but has no tracked integration spec in be/src/tests/integration; add *.integration-spec.ts with the declared patterns' scenario titles.`, { patterns }));
  }
  return findings;
}
