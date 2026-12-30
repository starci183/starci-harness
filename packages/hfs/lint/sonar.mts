// Sonar documents of the lint gate of `starci app check` (`--out`): the building blocks that turn the
// findings of the StarCi canon into a Sonar Generic Issue Import document (SonarQube 10.3+ format: `{ rules, issues }`).
//   sonarReport(findings)        the repository findings of `starci app check`, engineId `starci-hfs`, rule id = the finding code
//   linterReport(kind, results)  a linter's own json output (`eslint -f json`, `stylelint --formatter json`), engineId `eslint` / `stylelint`,
//                                rule id = the linter's rule. Sonar's own ESLint import (sonar.eslint.reportPaths) is not used: it drops an
//                                issue on a file outside sonar.sources, and a stylelint result has no native import at all.
//   mergeReports(reports)        the documents of one `starci app check` run as ONE file
// One placement rule for every engine: Sonar imports an issue only on a file it indexes (a tracked source or stylesheet under
// sonar.sources). A finding on any other path (hfs.json, a workflow, a package under an unindexed root, e2e/, a directory) is filed
// on the first source file of sonar.sources and its message names the real path, so no finding is dropped.
// The output is deterministic: rules sorted by id, issues by file, line, rule and message, so two runs over one tree are
// byte-identical. Only an error is exported, since the gate fails on any imported issue: a finding of level `info` or `warning` (report-only) is not, and
// neither is a linter warning (an ESLint message of severity 1, a stylelint warning of severity `warning`: a style rule of the canon, contexts/lane/lint/rule-level.yaml),
// which stays in the app check's own report. The gate's zero for errors is unchanged.
import fs from 'node:fs';
import path from 'node:path';

/** A Sonar rule of the import document. */
export interface SonarRule { id: string; name: string; description: string; engineId: string; cleanCodeAttribute: string; impacts: { softwareQuality: string; severity: string }[] }
/** Where an issue is: the file, the message and, when known, its lines. */
export interface PrimaryLocation { message: string; filePath: string; textRange?: { startLine: number; endLine: number } }
/** One issue of the import document. */
export interface SonarIssue { ruleId: string; effortMinutes: number; primaryLocation: PrimaryLocation }
/** The Generic Issue Import document: { rules, issues }. */
export interface SonarDocument { rules: SonarRule[]; issues: SonarIssue[] }
/** The placement inputs: the sonar.sources roots and the tracked files. */
interface Placing { sourceRoots?: readonly string[]; tracked?: readonly string[] }
/** One finding of `starci app check` as the report reads it. */
interface CheckFinding { level: string; code: string; title?: string; titleVi?: string; whyVi?: string; nextStepVi?: string; path?: string; message: string; line?: number }
// reason: the json output of eslint and stylelint is parsed from a child process; the report reads only the fields it names
type LinterResult = any;

const HFS_ENGINE = 'starci-hfs';
const ESLINT_ENGINE = 'eslint';
const STYLELINT_ENGINE = 'stylelint';
/** Every imported issue is a maintainability defect of the highest impact: the gate holds the count at zero. */
const IMPACT = Object.freeze([Object.freeze({ softwareQuality: 'MAINTAINABILITY', severity: 'HIGH' })]);
const CLEAN_CODE_ATTRIBUTE = 'CONVENTIONAL';
const SOURCE_FILE = /\.(?:[cm]?[jt]sx?)$/;
/** The files Sonar indexes under sonar.sources: the source files above and the stylesheets its CSS analyzer reads. */
const INDEXED_FILE = /\.(?:[cm]?[jt]sx?|css)$/;

const posix = (file: string): string => file.split(path.sep).join('/').replace(/^\.\//, '');
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const ruleOf = (id: string, engineId: string, name: string, description: string): SonarRule => ({ id, name, description, engineId, cleanCodeAttribute: CLEAN_CODE_ATTRIBUTE, impacts: IMPACT.map((impact) => ({ ...impact })) });

const rangeOf = (line: unknown, endLine?: unknown): { textRange?: { startLine: number; endLine: number } } => (Number.isInteger(line) && (line as number) >= 1 ? { textRange: { startLine: line as number, endLine: Number.isInteger(endLine) && (endLine as number) >= (line as number) ? endLine as number : line as number } } : {});

function document(rules: ReadonlyMap<string, SonarRule>, issues: readonly SonarIssue[]): SonarDocument {
  const sorted = [...issues].sort((a, b) => cmp(a.primaryLocation.filePath, b.primaryLocation.filePath)
    || (a.primaryLocation.textRange?.startLine ?? 0) - (b.primaryLocation.textRange?.startLine ?? 0)
    || cmp(a.ruleId, b.ruleId)
    || cmp(a.primaryLocation.message, b.primaryLocation.message));
  const used = new Set(sorted.map((issue) => issue.ruleId));
  return { rules: [...rules.values()].filter((rule) => used.has(rule.id)).sort((a, b) => cmp(a.id, b.id)), issues: sorted };
}

/** One document of several (the starci-hfs, eslint and stylelint documents of one app check): rules by id, issues in the one sort order. */
export function mergeReports(reports: readonly SonarDocument[]): SonarDocument {
  const rules = new Map(reports.flatMap((report) => report.rules).map((rule): [string, SonarRule] => [rule.id, rule]));
  return document(rules, reports.flatMap((report) => report.issues));
}

/**
 * The first source file of the repository (sorted) under one of `sourceRoots`: Sonar imports an issue only on a file it
 * indexes, and a finding about hfs.json, a workflow, a config file or a directory is not on one, so it is filed on this
 * file and its message names the real path. Null when the tracked tree has no source file.
 */
function anchorOf(tracked: readonly string[], sourceRoots: readonly string[]): string | null {
  const roots = sourceRoots.map((root) => `${posix(root).replace(/\/$/, '')}/`);
  return [...tracked].map(posix).filter((file) => SOURCE_FILE.test(file) && roots.some((root) => file.startsWith(root))).sort(cmp)[0] ?? null;
}

/**
 * The one placement rule of every engine. `sourceRoots` and `tracked` say which files Sonar indexes; without them every
 * finding keeps its own path. Returns `place(own, message, line, endLine)`: the `primaryLocation` of the finding (its own file,
 * or the anchor with the real path named in the message), or null when there is nowhere to file it.
 */
function placement({ sourceRoots = [], tracked = [] }: Placing): (own: string | null, message: string, line?: unknown, endLine?: unknown) => PrimaryLocation | null {
  const anchor = sourceRoots.length ? anchorOf(tracked, sourceRoots) : null;
  const roots = sourceRoots.map((root) => `${posix(root).replace(/\/$/, '')}/`);
  const trackedSet = new Set(tracked.map(posix));
  // Sonar imports an issue only on a file it indexes: a tracked source file or stylesheet under sonar.sources (a directory, a config file or a JSON file is not one).
  const indexed = (file: string): boolean => roots.some((root) => file.startsWith(root)) && INDEXED_FILE.test(file) && (trackedSet.size === 0 || trackedSet.has(file));
  return (own, message, line, endLine) => {
    const moved = anchor !== null && (own === null || !indexed(own));
    const filePath = moved ? anchor : own ?? anchor;
    if (filePath === null) return null;
    return { message: moved ? `${own ?? 'repository'}: ${message}` : message, filePath, ...(moved ? {} : rangeOf(line, endLine)) };
  };
}

/**
 * The Generic Issue Import document of a check's findings (the `findings` of checkRepository, each with the catalog's
 * `title`, `titleVi`, `whyVi` and `nextStepVi`). `sourceRoots` and `tracked` place a finding that lies outside the indexed
 * sources (see placement); without them every finding keeps its own path.
 */
export function sonarReport(findings: readonly CheckFinding[], { sourceRoots = [], tracked = [] }: Placing = {}): SonarDocument {
  const place = placement({ sourceRoots, tracked });
  const rules = new Map<string, SonarRule>();
  const issues: SonarIssue[] = [];
  for (const finding of findings) {
    if (finding.level !== 'error') continue;
    if (!rules.has(finding.code)) {
      rules.set(finding.code, ruleOf(finding.code, HFS_ENGINE, finding.title ?? finding.code, `${finding.title ?? finding.code}. ${finding.titleVi}: ${finding.whyVi} C\u00e1ch s\u1eeda: ${finding.nextStepVi}`));
    }
    const primaryLocation = place(finding.path ? posix(finding.path) : null, finding.message, finding.line);
    if (primaryLocation === null) continue;
    issues.push({ ruleId: finding.code, effortMinutes: 5, primaryLocation });
  }
  return document(rules, issues);
}

/** Text of a stylelint warning without the trailing " (rule-name)" its formatter appends. */
const stylelintText = (warning: LinterResult): string => String(warning.text ?? '').replace(new RegExp(`\\s*\\(${String(warning.rule ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)$`), '');

// What differs between the two linters' json output: where the file, the findings, the rule and the text are.
const LINTERS: Readonly<Record<string, {
  engine: string; errorRule: string; file: (result: LinterResult) => unknown; findings: (result: LinterResult) => LinterResult[] | undefined;
  /** Whether a finding is a warning (report-only, never imported). */
  warning: (finding: LinterResult) => boolean;
  rule: (finding: LinterResult) => string | undefined; text: (finding: LinterResult) => string; describe: (id: string) => string; describeError: string;
}>> = Object.freeze({
  eslint: {
    engine: ESLINT_ENGINE,
    errorRule: 'eslint-error',
    file: (result) => result.filePath,
    findings: (result) => result.messages,
    warning: (message) => message.severity === 1,
    rule: (message) => message.ruleId,
    text: (message) => message.message,
    describe: (id) => `ESLint rule ${id} of the StarCi canon (@starci/eslint-canon-be and @starci/eslint-canon-fe) or of a plugin it composes.`,
    describeError: 'ESLint could not lint a file: a parse error or an invalid configuration.',
  },
  stylelint: {
    engine: STYLELINT_ENGINE,
    errorRule: 'stylelint-error',
    file: (result) => result.source,
    findings: (result) => result.warnings,
    warning: (warning) => warning.severity === 'warning',
    rule: (warning) => warning.rule,
    text: stylelintText,
    describe: (id) => `Stylelint rule ${id} of the StarCi CSS canon (@starci/stylelint-canon, HFS \`fe-style-token-only\`).`,
    describeError: 'Stylelint could not read a stylesheet: a parse error or an invalid option.',
  },
});

const LINTER_KINDS = Object.freeze(Object.keys(LINTERS));

/**
 * A linter's json results (`eslint -f json`: [{ filePath, messages: [{ ruleId, line, endLine, message }] }]; `stylelint
 * --formatter json`: [{ source, warnings: [{ line, endLine, rule, text }] }]) as a Generic Issue Import document. `root` is
 * the directory paths are made relative to (the repository root, where the scan runs); a file outside it is skipped.
 * `sourceRoots` and `tracked` place a finding on a file Sonar does not index (see placement). A parse error or an invalid
 * option is a finding the linter reports without a rule name; it is imported under the rule `eslint-error` / `stylelint-error`.
 */
export function linterReport(kind: string, results: readonly LinterResult[], { root, sourceRoots = [], tracked = [] }: Placing & { root: string }): SonarDocument {
  const linter = LINTERS[kind];
  if (linter === undefined) throw new Error(`unknown linter ${kind}; expected ${LINTER_KINDS.join(' or ')}`);
  const place = placement({ sourceRoots, tracked });
  const rules = new Map<string, SonarRule>();
  const issues: SonarIssue[] = [];
  for (const result of results) {
    const source = String(linter.file(result) ?? '');
    if (!source) continue;
    const relative = posix(path.isAbsolute(source) ? path.relative(root, source) : source);
    if (relative.startsWith('..')) continue;
    for (const finding of linter.findings(result) ?? []) {
      if (linter.warning(finding)) continue;
      const id = linter.rule(finding) || linter.errorRule;
      if (!rules.has(id)) rules.set(id, ruleOf(id, linter.engine, id, id === linter.errorRule ? linter.describeError : linter.describe(id)));
      const primaryLocation = place(relative, linter.text(finding) || id, finding.line, finding.endLine);
      if (primaryLocation !== null) issues.push({ ruleId: id, effortMinutes: 5, primaryLocation });
    }
  }
  return document(rules, issues);
}

/** The `sonar.sources` roots of a sonar-project.properties text (empty when the file does not name them). */
export function sourceRootsOf(propertiesText: unknown): string[] {
  const line = String(propertiesText).split(/\r?\n/).map((raw) => raw.trim()).find((raw) => raw.startsWith('sonar.sources='));
  return line ? line.slice('sonar.sources='.length).split(',').map((root) => root.trim()).filter(Boolean) : [];
}

/** Write a report as JSON (2-space, LF, trailing newline), creating the directory. */
export function writeReport(file: string, report: SonarDocument): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
}
