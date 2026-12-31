// sonar-gate.mts - the numbers of the Sonar quality gate (knowledge/sonar-gate.yaml) and the coverage scope Sonar measures them on.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseYaml } from '../../engine/yaml.mjs';
import { braceVariants, globExpression } from '../lib/glob.mjs';
import { trimTrailingSlashes } from '../lib/path-key.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GATE_FILE = 'knowledge/sonar-gate.yaml';
export const GATE_SCHEMA = 'starci/sonar-gate';

/** A coverage policy descriptor: the Sonar metric and the minimum percent (overall: the per-file floor). */
export interface GateCoverage { metric: string; minPercent: number }
/** The bar of one coverage tier: the minimum percent of lines, and of branches when the tier names one, over the tier's files as a whole. */
export interface TierBar { lines: number; branches?: number }
/** The overall coverage of the gate: the per-file floor plus the tiers (contexts/code/test.md). */
export interface GateOverallCoverage extends GateCoverage { perFile: true; tiers: Record<string, TierBar>; defaultTier: string; business: TierBar; project: 'ratchet' }
/** Every coverage number of the canon, read from the gate: the patch bar, the per-file floor, the tiers, the default tier and the business bar. */
export interface CoverageBar { patch: number; file: number; tiers: Readonly<Record<string, TierBar>>; defaultTier: string; business: TierBar; project: 'ratchet' }
interface GateMetric { metric: string }
/** The new-code half of the gate. */
export interface GateNewCode {
  coverage?: GateCoverage;
  ignoreBelowChangedLines: number;
  duplication: GateMetric & { maxPercent: number };
  hotspots: GateMetric & { minReviewedPercent: number; unreviewedMax: number };
  issues: { blockingSeverities: string[]; metrics: Record<string, string>; max: number };
}
/** The overall-code half of the gate. */
export interface GateOverall {
  coverage?: GateOverallCoverage;
  issues: GateMetric & { max: number; types: Record<string, unknown> };
  hotspots: GateMetric & { minReviewedPercent: number };
  duplication: GateMetric & { maxPercent: number };
}
/** knowledge/sonar-gate.yaml: the one Sonar quality gate. */
export interface SonarGate {
  schema: string; gate: { name: string }; newCode: GateNewCode; overall: GateOverall;
  [key: string]: unknown;
}
/** The coverage scope of a sonar-project.properties map. */
export interface CoverageScope { exclusions: string[]; sources: string[]; excluded: string[]; tests: string[] }

let cache: { base: string; gate: SonarGate } | null = null;
/** Read the canonical gate; cache the document. */
export function loadSonarGate({ base = root, file = null }: { base?: string; file?: string | null } = {}): SonarGate {
  const gate: SonarGate = !file && cache?.base === base ? cache.gate : parseYaml(fs.readFileSync(file ?? path.join(base, GATE_FILE), 'utf8'));
  if (gate?.schema !== GATE_SCHEMA) throw new Error(`${file ?? GATE_FILE}: schema must be ${GATE_SCHEMA}`);
  for (const key of ['gate', 'newCode', 'overall'])
    if (gate[key] == null) throw new Error(`${file ?? GATE_FILE}: ${key} is required`);
  // Coverage is a required policy descriptor.
  for (const area of ['newCode', 'overall'] as const) {
    const coverage = gate[area].coverage;
    if (!coverage || typeof coverage.metric !== 'string' || !coverage.metric.trim() || !Number.isFinite(coverage.minPercent) || coverage.minPercent < 0 || coverage.minPercent > 100)
      throw new Error(`${file ?? GATE_FILE}: ${area}.coverage requires a metric and minPercent from 0 to 100`);
  }
  const tierFaults = tierProblems(gate.overall.coverage);
  if (tierFaults.length > 0) throw new Error(`${file ?? GATE_FILE}: ${tierFaults.join('; ')}`);
  if (!file) cache = { base, gate };
  return gate;
}

const percentOk = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100;
const tierBarOk = (bar: unknown): bar is TierBar => typeof bar === 'object' && bar !== null && percentOk((bar as TierBar).lines) && ((bar as TierBar).branches === undefined || percentOk((bar as TierBar).branches))
  && Object.keys(bar).every((key) => key === 'lines' || key === 'branches');

/** What is wrong with the overall coverage of a gate: it is per file, names its tiers (each a bar), a default tier among them, the business bar and the ratchet. */
function tierProblems(coverage: GateOverallCoverage | undefined): string[] {
  if (coverage === undefined) return [];
  const tiers = coverage.tiers;
  const problems: string[] = [];
  if (coverage.perFile !== true) problems.push('overall.coverage.perFile must be true: minPercent is the per-file floor');
  if (typeof tiers !== 'object' || tiers === null || Object.keys(tiers).length === 0 || !Object.entries(tiers).every(([name, bar]) => /^[A-Z]$/.test(name) && tierBarOk(bar))) problems.push('overall.coverage.tiers must map each tier (one capital letter) to {lines, branches?}, percents from 0 to 100');
  else if (!Object.hasOwn(tiers, coverage.defaultTier)) problems.push(`overall.coverage.defaultTier must name one of the tiers (${Object.keys(tiers).join(', ')})`);
  if (!tierBarOk(coverage.business)) problems.push('overall.coverage.business must be {lines, branches?}');
  if (coverage.project !== 'ratchet') problems.push('overall.coverage.project must be ratchet: the project floor only goes up');
  return problems;
}

/** The coverage numbers of the canon gate: the one reader every renderer and `coverage-below` call, so no number is restated. */
export function coverageBar(gate: SonarGate = loadSonarGate()): CoverageBar {
  const overall = gate.overall.coverage as GateOverallCoverage;
  return Object.freeze({
    patch: (gate.newCode.coverage as GateCoverage).minPercent,
    file: overall.minPercent,
    tiers: Object.freeze({ ...overall.tiers }),
    defaultTier: overall.defaultTier,
    business: overall.business,
    project: overall.project,
  });
}

const listOf = (props: Record<string, unknown>, key: string): string[] => String(props[key] ?? '').split(',').map((glob) => glob.trim()).filter(Boolean);

/**
 * The coverage scope of a sonar-project.properties map (readProperties), as Sonar computes it: SonarQube has no coverage
 * inclusions, so the files it measures coverage on are the source files of `sonar.sources` that neither `sonar.exclusions`,
 * `sonar.coverage.exclusions` nor the test patterns (`sonar.test.inclusions`) take. The managed properties render
 * sonar.coverage.exclusions as the complement of the services (coverageExclusions), so what is left is the services.
 * Returns {exclusions, sources, excluded, tests}; `exclusions` empty means the repository declares no coverage scope.
 */
export function coverageScopeOf(props: Record<string, unknown> = {}): CoverageScope {
  return { exclusions: listOf(props, 'sonar.coverage.exclusions'), sources: listOf(props, 'sonar.sources'), excluded: listOf(props, 'sonar.exclusions'), tests: listOf(props, 'sonar.test.inclusions') };
}

const SOURCE_FILE = /\.(?:[cm]?[jt]sx?)$/;

/** True for a repository-relative path Sonar measures coverage on under `scope` (coverageScopeOf; Sonar's glob subset, scripts/lib/glob.mts). */
export function coverageTargetOf(scope: Partial<CoverageScope>): (file: unknown) => boolean {
  const patterns = (globs: string[] | undefined): RegExp[] => (globs ?? []).flatMap<string>(braceVariants).map<RegExp>(globExpression);
  const excluded = patterns([...(scope.exclusions ?? []), ...(scope.excluded ?? [])]);
  const tests = patterns(scope.tests);
  const roots = (scope.sources ?? []).map((dir) => `${trimTrailingSlashes(String(dir))}/`);
  return (file: unknown): boolean => {
    const rel = String(file).replaceAll('\\', '/');
    return SOURCE_FILE.test(rel) && (!roots.length || roots.some((dir) => rel.startsWith(dir)))
      && !excluded.some((pattern) => pattern.test(rel)) && !tests.some((pattern) => pattern.test(rel));
  };
}
