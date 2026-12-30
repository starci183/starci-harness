// `coverage-below`: an explicitly supplied lcov report proves the coverage bar of the canon (contexts/code/be/test/coverage.yaml): every measured logic file reaches
// the per-file floor on lines, functions and branches, and each coverage tier (the modules hfs.json sides.be.coverageTiers puts in it, the default
// tier the rest) reaches its own lines and branches bar as a whole. The numbers are knowledge/sonar-gate.yaml's (coverageBar), never restated here.
// The denominator is the existing slot-derived coverage scope, never the source records present in the report.
// lcov carries lines, functions and branches; the unit runner also enforces the per-file floor on statements.
import fs from 'node:fs';
import path from 'node:path';
import type ts from 'typescript';
import { fileURLToPath } from 'node:url';
import { loadTypescript } from '../../lib/package-at.mjs';
import { coverageScope, declaredPackageScopes, measuredBy, PACKAGE_TYPE_MODULE, packageMeasuredBy, packagesCoverage, rootPackageFoldersOf } from '../coverage-scope.mjs';
import { effectiveSlot } from '../slot-presence.mjs';
import { coverageBar, type CoverageBar } from '../../gates/sonar-gate.mjs';
import { BUSINESS_TIER, barOf, coverageObligationsOff, moduleKeyOf, tierOf, type TierDeclaration } from '../coverage-tiers.mjs';
import { byCodeUnit } from '../../lib/list.mjs';
import { found, readText } from './read.mjs';
import type { Parsed, Repo } from './rule-types.mjs';

export const HFS_COVERAGE_BELOW = 'HFS_COVERAGE_BELOW';
const METRICS = ['lines', 'functions', 'branches'];
const SUMMARY: Record<string, string[]> = { LF: ['lines', 'found'], LH: ['lines', 'hit'], FNF: ['functions', 'found'], FNH: ['functions', 'hit'], BRF: ['branches', 'found'], BRH: ['branches', 'hit'] };
const SPEC = /(?:\.(?:spec|test)|-spec)\.ts$/;
const countOf = (value: Parsed) => /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
const slash = (value: Parsed) => path.posix.normalize(String(value).replaceAll('\\', '/'));

const emptyRecord = (source: Parsed) => ({ source, lines: new Map(), functions: new Map(), branches: new Map(), summary: {}, problems: [] });
const addHits = (map: Parsed, key: string, hits: Parsed) => map.set(key, Math.min(Number.MAX_SAFE_INTEGER, (map.get(key) ?? 0) + hits));
const parseProblem = (record: Parsed, line: Parsed, tag: string) => record.problems.push(`invalid ${tag} at lcov line ${line}`);

function lineData(record: Parsed, value: Parsed, line: number) {
  const [number, count] = value.split(',');
  const hits = countOf(count ?? '');
  if (countOf(number) === null || Number(number) < 1 || hits === null) parseProblem(record, line, 'DA');
  else addHits(record.lines, String(Number(number)), hits);
}

function functionData(record: Parsed, tag: string, value: Parsed, line: number) {
  const at = value.indexOf(',');
  const count = countOf(value.slice(0, at));
  let name = value.slice(at + 1);
  // FN permits an optional end line before the function name; FNDA's names may themselves contain commas.
  if (tag === 'FN' && /^\d+,/.test(name)) name = name.slice(name.indexOf(',') + 1);
  if (at < 0 || count === null || !name || (tag === 'FN' && count < 1)) parseProblem(record, line, tag);
  else if (tag === 'FN') { if (!record.functions.has(name)) record.functions.set(name, 0); }
  else addHits(record.functions, name, count);
}

function branchData(record: Parsed, value: Parsed, line: number) {
  const parts = value.split(',');
  const hits = parts[3] === '-' ? 0 : countOf(parts[3] ?? '');
  if (parts.length !== 4 || parts.slice(0, 3).some((part: Parsed) => countOf(part) === null) || Number(parts[0]) < 1 || hits === null) parseProblem(record, line, 'BRDA');
  else addHits(record.branches, parts.slice(0, 3).map(Number).join(','), hits);
}

function summaryData(record: Parsed, tag: string, value: Parsed, line: number) {
  const count = countOf(value);
  if (count === null || Object.hasOwn(record.summary, tag)) parseProblem(record, line, tag);
  else record.summary[tag] = count;
}

function recordData(record: Parsed, tag: string, value: Parsed, line: number, problems: Parsed) {
  if (!['DA', 'FN', 'FNDA', 'BRDA', ...Object.keys(SUMMARY)].includes(tag)) return;
  if (!record) { problems.push(`${tag} outside a source record at lcov line ${line}`); return; }
  if (tag === 'DA') lineData(record, value, line);
  else if (tag === 'FN' || tag === 'FNDA') functionData(record, tag, value, line);
  else if (tag === 'BRDA') branchData(record, value, line);
  else summaryData(record, tag, value, line);
}

/** Parse conventional lcov records without executing or reading any referenced source path. */
export function parseLcov(text: string) {
  const records: Parsed[] = [];
  const problems = [];
  let current: Parsed = null;
  const flush = () => {
    if (current) records.push(current);
    current = null;
  };
  for (const [index, raw] of String(text).replace(/^\uFEFF/, '').split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line) continue;
    if (line === 'end_of_record') { flush(); continue; }
    const colon = line.indexOf(':');
    const tag = line.slice(0, colon);
    const value = line.slice(colon + 1);
    if (tag === 'SF') {
      flush();
      if (!value || value.includes('\0')) problems.push(`invalid SF at lcov line ${index + 1}`);
      else current = emptyRecord(value);
      continue;
    }
    recordData(current, tag, value, index + 1, problems);
  }
  flush();
  if (!records.length) problems.push('lcov has no source records');
  return { records, problems };
}

/** Apply the same side view as the slot resolver before deriving the coverage scope. */
function beManifest(manifest: Parsed) {
  return { ...manifest, slots: manifest.slots.map((slot: Parsed) => effectiveSlot(slot, 'be')) };
}

function inventory({ files, all, repo, manifest, repoRoot }: { files: string[]; all: string[]; repo: Repo; manifest: Parsed; repoRoot?: string | undefined }) {
  const prefix = repo.profile === 'app' || repo.sides ? 'be/' : '';
  const effective = beManifest(manifest);
  const scope = coverageScope(effective, repo.providers ?? repo.sides?.be?.providers ?? []);
  const measures = measuredBy(scope);
  const tracked = [...new Set((all ?? files ?? []).map(slash))];
  // At the app root the root packages are measured too, by the same unit run as the back end (packagesCoverage, contexts/code/be/test/coverage.yaml).
  const packages = packagesCoverage(prefix ? rootPackageFoldersOf(tracked) : [], declaredPackageScopes((file) => (repoRoot !== undefined && tracked.includes(file) ? readText(repoRoot, file) : null)));
  const measuresPackage = packageMeasuredBy(packages);
  const inPackage = (file: string): boolean => packages.folders.some((folder) => file.startsWith(`${folder}/src/`));
  const candidates = tracked.filter((file) => (file.startsWith(prefix) || inPackage(file)) && file.endsWith('.ts') && !SPEC.test(file)).sort(byCodeUnit);
  const measured: Parsed[] = [];
  const unmeasured: Parsed[] = [];
  for (const file of candidates) ((inPackage(file) ? measuresPackage(file) : measures(file.slice(prefix.length))) ? measured : unmeasured).push(file);
  return { measured, unmeasured, unmeasuredScopes: [...scope.none.map((entry: Parsed) => `${prefix}${entry}`), ...packages.excludes], scope, prefix };
}

function sourcePath(source: Parsed) {
  if (source.startsWith('file:')) {
    try {
      const uri = new URL(source);
      source = decodeURIComponent(uri.pathname).replace(/^\/([a-z]:\/)/i, '$1');
    } catch { return null; }
  }
  return slash(source);
}

function matchesSource(source: Parsed, file: string, prefix: string) {
  const relative = prefix && file.startsWith(prefix) ? file.slice(prefix.length) : file;
  const choices = [file, relative, ...(prefix ? [] : [`be/${file}`])];
  const windows = /^[a-z]:\//i.test(source) || source.startsWith('//');
  const absolute = source.startsWith('/') || windows;
  // A relative source is relative to the jest root, the back end: a root package's file is `../packages/<name>/...` there.
  if (!absolute && prefix && slash(`${prefix}${source}`) === file) return true;
  const key = windows ? source.toLowerCase() : source;
  return choices.some((choice) => {
    const candidate = windows ? choice.toLowerCase() : choice;
    return key === candidate || (absolute && key.endsWith(`/${candidate}`));
  });
}

function recordsByFile(records: Parsed, measured: Parsed, prefix: string) {
  const mapped = new Map<string, Parsed[]>(measured.map((file: string): [string, Parsed[]] => [file, []]));
  const problems = [];
  for (const record of records) {
    const source = sourcePath(record.source);
    const matches = source === null ? [] : measured.filter((file: string) => matchesSource(source, file, prefix));
    if (matches.length > 1) problems.push(`lcov source ${record.source} matches more than one measured file`);
    else if (matches.length === 1) mapped.get(matches[0]!)!.push(record);
  }
  return { mapped, problems };
}

function metricOf(record: Parsed, metric: Parsed) {
  const tags = Object.keys(SUMMARY).filter((tag) => SUMMARY[tag]![0] === metric);
  const [foundTag = '', hitTag = ''] = tags;
  const details = record[metric];
  const found = (details.size > 0 || record.summary[foundTag] === 0) ? details.size : record.summary[foundTag];
  const hit = details.size ? [...details.values()].filter((count) => count > 0).length : record.summary[hitTag];
  const problems = [];
  if (found === undefined || hit === undefined) problems.push(`${metric} coverage is unavailable`);
  else if (hit > found) problems.push(`${metric} hits exceed the denominator`);
  if (details.size) {
    if (record.summary[foundTag] !== undefined && record.summary[foundTag] !== found) problems.push(`${foundTag} disagrees with its records`);
    if (record.summary[hitTag] !== undefined && record.summary[hitTag] !== hit) problems.push(`${hitTag} disagrees with its records`);
  }
  return { found, hit, problems, detailed: details.size > 0 };
}

function measuredMetric(records: Parsed, metric: Parsed, floor: number) {
  const values = records.map((record: Parsed) => metricOf(record, metric));
  const problems = values.flatMap((value: Parsed) => value.problems);
  const details = new Map();
  for (const record of records) for (const [key, hits] of record[metric]) addHits(details, key, hits);
  // Detailed test-name records merge by line/function/branch identity. Without identities, the worst summary is the file's measure.
  const hasOnlyDetails = values.every((value: Parsed) => value.detailed || value.found === 0);
  const valid = values.every((value: Parsed) => !value.problems.length);
  const worst = values.reduce((lowest: Parsed, value: Parsed) => {
    const rate = (entry: Parsed) => entry.found === 0 ? 1 : (entry.hit ?? 0) / (entry.found ?? 1);
    return rate(value) < rate(lowest) || (rate(value) === rate(lowest) && value.found > lowest.found) ? value : lowest;
  });
  const found = hasOnlyDetails ? details.size : (worst.found ?? 0);
  const hit = hasOnlyDetails ? [...details.values()].filter((count) => count > 0).length : (worst.hit ?? 0);
  let percent = null;
  if (valid) percent = found === 0 ? 100 : 100 * hit / found;
  if (valid && percent !== null && percent < floor) problems.push(`${metric} ${hit}/${found} (${percent.toFixed(2)}%) is below the per-file floor of ${floor}%`);
  return { metric: { found, hit, percent }, problems };
}

function measuredResult(file: string, records: Parsed, floor: number) {
  const problems = records.flatMap((record: Parsed) => record.problems);
  const metrics: Record<string, Parsed> = {};
  if (!records.length) return { path: file, metrics, problems: ['no lcov source record for this measured logic file'], ok: false };
  for (const metric of METRICS) {
    const result = measuredMetric(records, metric, floor);
    metrics[metric] = result.metric;
    problems.push(...result.problems);
  }
  return { path: file, metrics, problems: [...new Set(problems)], ok: problems.length === 0 };
}

/** The tier totals of the measured files: each tier's lines and branches summed over its files, judged against the tier's bar. */
function tierResults(results: Parsed[], declaration: TierDeclaration | undefined, bar: CoverageBar, business: ReadonlySet<string>) {
  const totals = new Map<string, { files: string[]; lines: { found: number; hit: number }; branches: { found: number; hit: number } }>();
  for (const result of results) {
    if (result.metrics.lines === undefined) continue;
    const key = moduleKeyOf(result.path);
    const tier = key !== null && business.has(key) ? BUSINESS_TIER : tierOf(key, declaration, bar);
    const total = totals.get(tier) ?? { files: [], lines: { found: 0, hit: 0 }, branches: { found: 0, hit: 0 } };
    total.files.push(result.path);
    for (const metric of ['lines', 'branches'] as const) {
      total[metric].found += result.metrics[metric].found ?? 0;
      total[metric].hit += result.metrics[metric].hit ?? 0;
    }
    totals.set(tier, total);
  }
  return [...totals.entries()].sort(([left], [right]) => byCodeUnit(left, right)).map(([tier, total]) => {
    const want = barOf(tier, bar);
    const problems: string[] = [];
    const percentOf = (metric: 'lines' | 'branches') => total[metric].found === 0 ? 100 : 100 * total[metric].hit / total[metric].found;
    for (const metric of ['lines', 'branches'] as const) {
      const min = want[metric];
      if (min !== undefined && percentOf(metric) < min) problems.push(`${metric} ${total[metric].hit}/${total[metric].found} (${percentOf(metric).toFixed(2)}%) is below the tier ${tier} bar of ${min}%`);
    }
    return { tier, files: total.files, lines: { ...total.lines, percent: percentOf('lines') }, branches: { ...total.branches, percent: percentOf('branches') }, problems, ok: problems.length === 0 };
  });
}

/** A statement that emits nothing: a type, an interface, a type-only import or export, an ambient declaration. */
function typeOnlyStatement(api: typeof ts, statement: ts.Statement): boolean {
  if (api.isInterfaceDeclaration(statement) || api.isTypeAliasDeclaration(statement) || api.isEmptyStatement(statement)) return true;
  if (api.isImportDeclaration(statement)) return statement.importClause?.isTypeOnly === true;
  if (api.isExportDeclaration(statement)) return statement.isTypeOnly;
  return api.canHaveModifiers(statement) && (api.getModifiers(statement) ?? []).some((modifier) => modifier.kind === api.SyntaxKind.DeclareKeyword);
}

/** The first statement of a type module (PACKAGE_TYPE_MODULE) that emits code, as written, or null when the module declares types only. */
export function typeModuleRuntime(text: string, api: typeof ts): string | null {
  const source = api.createSourceFile('module.ts', text, api.ScriptTarget.Latest, false, api.ScriptKind.TS);
  const statement = source.statements.find((entry) => !typeOnlyStatement(api, entry));
  return statement ? (statement.getText(source).split(/\r?\n/u)[0] ?? '').slice(0, 120) : null;
}

/** `coverage-below` over the type modules of the root packages the unit run leaves out: each that holds runtime code is a finding, since nothing measures it. */
function typeModuleFindings(repoRoot: string | undefined, unmeasured: string[]): Parsed[] {
  const typeModules = unmeasured.filter((file) => file.startsWith('packages/') && PACKAGE_TYPE_MODULE.test(file));
  if (!repoRoot || typeModules.length === 0) return [];
  const api = loadTypescript(repoRoot, path.dirname(fileURLToPath(import.meta.url)));
  if (api === null) return [found(HFS_COVERAGE_BELOW, typeModules[0]!, 'the type modules of the root packages cannot be judged: no TypeScript resolves from the app; install the app dependencies')];
  return typeModules.flatMap((file) => {
    let text: string;
    try { text = fs.readFileSync(path.join(repoRoot, file), 'utf8'); } catch { return []; }
    const runtime = typeModuleRuntime(text, api);
    return runtime === null ? [] : [found(HFS_COVERAGE_BELOW, file, `${file} is a type module, which the unit run does not measure, but it holds runtime code (\`${runtime}\`); move that code to a measured file of the package or give the file a name of its role`)];
  });
}

/**
 * Read-only `coverage-below` report for an app or be side. `lcov` injects report text; `coverageFrom` selects a path relative to repoRoot.
 * Only an explicit report enables the check; ordinary app check does not infer a stale report from coverage/lcov.info.
 */
export function coverageBelowReport({ repoRoot, files, all, repo, manifest, coverageFrom, lcov, bar = coverageBar() }: { repoRoot?: string; files?: string[]; all?: string[]; repo?: Repo; manifest?: Parsed; coverageFrom?: string; lcov?: string; bar?: CoverageBar } = {}) {
  const enabled = coverageFrom !== undefined || lcov !== undefined;
  const reportPath = typeof coverageFrom === 'string' && coverageFrom ? slash(coverageFrom) : '<lcov>';
  const empty: Record<string, Parsed> = { ok: true, enabled, reportPath, metrics: METRICS, floor: bar.file, measured: [], unmeasured: [], unmeasuredScopes: [], results: [], tiers: [], findings: [] };
  if (!enabled || !repo || !['app', 'be'].some((value) => value === repo.profile)) return empty;
  // The per-file floor, the tiers and the business bar are test and coverage obligations: an app that declares either gate off (contexts/lane/lint/gate-off.yaml) is not judged,
  // and the report says so (`off`), never a pass. A be-side run reads the declaration of its app root.
  const off = coverageObligationsOff(repoRoot === undefined ? undefined : repo.profile === 'be' ? path.dirname(path.resolve(repoRoot)) : repoRoot);
  if (off !== null) return { ...empty, off };
  const boundary = inventory({ files: files!, all: all!, repo, manifest, repoRoot });
  const report: Record<string, Parsed> = { ...empty, ...boundary };
  const reportFailure = (message: string) => { report.findings.push(found(HFS_COVERAGE_BELOW, reportPath, message)); };
  if (lcov === undefined) {
    if (typeof coverageFrom !== 'string' || !coverageFrom) reportFailure('--coverage-from needs an lcov file path');
    else {
      try { lcov = fs.readFileSync(path.resolve(repoRoot!, coverageFrom), 'utf8'); }
      catch (error) { reportFailure(`lcov report cannot be read (${(error as NodeJS.ErrnoException).code ?? 'read failure'}); provide a fresh unit coverage report`); }
    }
  }
  if (lcov !== undefined) {
    const parsed = parseLcov(lcov);
    const { mapped, problems } = recordsByFile(parsed.records, boundary.measured, boundary.prefix);
    for (const problem of [...parsed.problems, ...problems]) reportFailure(problem);
    report.results = boundary.measured.map((file) => measuredResult(file, mapped.get(file), bar.file));
    for (const result of report.results.filter((entry: Parsed) => !entry.ok)) report.findings.push(found(HFS_COVERAGE_BELOW, result.path, `${result.path}: ${result.problems.join('; ')}; every measured logic file reaches ${bar.file}% lines, functions and branches`, { coverage: result.metrics }));
    // The tiers: which module is in which tier is the app's declaration (hfs.json sides.be.coverageTiers), the default tier the rest.
    // A business package (hfs.json sides.nivoos) is held to the business bar.
    const business = new Set<string>(((repo.nivoosPackages ?? []) as readonly { name: string }[]).map((entry) => `packages/${entry.name}`));
    report.tiers = tierResults(report.results, (repo.coverageTiers ?? repo.sides?.be?.coverageTiers) as TierDeclaration | undefined, bar, business);
    for (const tier of report.tiers.filter((entry: Parsed) => !entry.ok)) report.findings.push(found(HFS_COVERAGE_BELOW, reportPath, `coverage tier ${tier.tier} (${tier.files.length} measured files): ${tier.problems.join('; ')}; declare a module's tier in hfs.json sides.be.coverageTiers, or cover it`, { tier: tier.tier }));
  }
  report.findings.push(...typeModuleFindings(repoRoot, boundary.unmeasured));
  report.ok = report.findings.length === 0;
  return report;
}

/** Synchronous finder for the alpha.15 registry; explicit coverage reports may also be passed through extraFindings. */
export const coverageBelowFindings = (context: Parsed) => coverageBelowReport(context).findings;
