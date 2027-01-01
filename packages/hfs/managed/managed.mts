// The managed-file findings of `starci app check`: the files rendered from their templates (index.mts), compared
// with the repository, and the tool configuration nothing may add to it. Each finding of a file carries `difference`, what an agent applies by hand: the
// diff from the file to its template, or the whole expected text of a file or block that is missing (difference.mts).
//   HFS_MANAGED_FILE_DRIFT (`managed-file-drift`)  a managed file that is missing, that differs from its template or that the app's declaration no longer needs:
//                                 tsconfig*.json (but see `ts-strict`), jest.config.js (back end), .prettierrc, .prettierignore, husky hooks, the workflows,
//                                 sonar files, and the `scripts` block of package.json (compared as parsed JSON, so key order is
//                                 not drift). The `.gitignore` block is `gitignore-block-drift`'s.
//   HFS_GITIGNORE_BLOCK_DRIFT (`gitignore-block-drift`)
//                                 the managed block of `.gitignore` differs from the rendered block, or is not there; the
//                                 repository's own lines around the block are not judged.
//   HFS_RULE_OFF_WITHOUT_REPLACEMENT (`rule-off-without-replacement`)
//                                 eslint.config.mjs (either profile) or stylelint.config.mjs (front end) differs from its render.
//                                 The render is the one-liner that calls the canon factory, and the factory takes no override, so a rule can be off, warned or redefined
//                                 in a repository only through a difference from the render: `rule-off-without-replacement`'s proof is the comparison.
//                                 The file is judged here and not under `managed-file-drift`, so one edit is one finding.
//   HFS_TOOL_CONFIG_LOCAL (`tool-config-local`)   what the render does not cover and could still weaken the canon: a tracked file that defines
//                                 an ESLint rule (`meta.type` plus `create(context)`) or a stylelint plugin (`createPlugin`), a script or
//                                 nested package.json that runs eslint, stylelint or prettier with a flag that swaps or switches off the
//                                 configuration, and a package.json that carries a tool configuration key (`eslintConfig`, `stylelint`,
//                                 `prettier`, `lint-staged`, `jest`). Forbidden tool-config files (.eslintrc*, .eslintignore, a second
//                                 eslint.config.*) are refused by hfs-check through the slot manifest under the same code.
//   HFS_COVERAGE_SCOPE_DRIFT (`coverage-scope-drift`)
//                                 a file that states the coverage scope no longer states what the slot manifest derives (the `coverage` field of
//                                 packages/hfs/catalog/slot through scripts/hfs/ci/coverage-scope.mts): be/jest.config.js, codecov.yml, or the
//                                 `sonar.coverage.exclusions` line of sonar-project.properties. The scope is never edited by hand.
//   HFS_SONAR_CONFIG (`sonar-config`)        sonar-project.properties differs from its render (the render names no host URL, the source folders as
//                                 `sonar.tests` too, the jest preset's test patterns as `sonar.test.inclusions` moved out of the sources by
//                                 `sonar.exclusions` beside the build and dependency folders (managed/index.mts sonarScope), the be lcov with the logic of be/src/modules as the coverage scope, the ESLint report and the
//                                 HFS import files Sonar reads), or the stack declaration names a quality gate other than the one
//                                 gate of knowledge/sonar-gate.yaml (bundled in the runtime copy). One edit is one finding.
//   HFS_TS_STRICT (`ts-strict`)           the root tsconfig.json drift (either profile), named by flag (ts-strict.mts) instead of by hash.
import fs from 'node:fs';
import path from 'node:path';
import { managedIndex, type ManagedIndex } from './hygiene.mjs';
import { ManagedError, checkTargets, lf, loadHfs, renderRepo, retiredFiles, retiredReason, signUpRetiredFiles, validateHfs } from './index.mjs';
import { signUpOf } from '../runtime/scripts/hfs/app/sign-up.mjs';
import type { Presets, RenderedTarget, SlotManifest, TargetCheck } from './index.mjs';
import { parseYaml as bundledParseYaml } from '../runtime/engine/yaml.mjs';
import { readDeclaredSonarGate, sonarGateName } from './sonar-key.mjs';
import { TS_STRICT_FILE, tsStrictFindings } from './ts-strict.mjs';
import { nestedLockDrift, nestedLockFix } from './nested-lock.mjs';
import { readDeclaredStack } from './stack-images.mjs';
import { declaredLintFiles } from '../runtime/scripts/lib/project-ext.mjs';
import { heldText } from '../runtime/scripts/lib/tree-texts.mjs';
import type { CanonPins } from '../runtime/scripts/hfs/check/canon-pins.mjs';

// reason: the stack declaration is YAML parsed from disk
type ParseYaml = (text: string) => any;
/** One finding of the managed-file check: a code, a level, the path it is about and its message, with the extras some codes carry. */
export interface ManagedFinding { code: string; level: string; path: string; message: string; [extra: string]: unknown }

// The managed one-liners whose difference from the render is the proof that no rule is off, warned or redefined (`rule-off-without-replacement`).
const ONE_LINER_FILES = new Set(['eslint.config.mjs', 'stylelint.config.mjs']);
const SONAR_PROPERTIES_FILE = 'sonar-project.properties';
// The files whose whole content is a statement of the coverage scope, and the one line of the Sonar file that is (`coverage-scope-drift`).
const COVERAGE_SCOPE_FILES = new Set(['be/jest.config.js', 'codecov.yml']);
const SONAR_COVERAGE_LINE = 'sonar.coverage.exclusions=';
/** Whether every changed line of a diff is the coverage line of the Sonar file. */
const onlyCoverageLine = (difference: string): boolean => difference.split('\n').slice(2).filter((line) => /^[-+]/.test(line)).every((line) => line.slice(1).startsWith(SONAR_COVERAGE_LINE));
const statesCoverageScope = (result: TargetCheck): boolean => COVERAGE_SCOPE_FILES.has(result.path) || (result.path === SONAR_PROPERTIES_FILE && result.status === 'drift' && onlyCoverageLine(result.difference ?? ''));
const SONAR_GATE_FILE = new URL('../runtime/knowledge/sonar-gate.yaml', import.meta.url);
const MAX_SCANNED_BYTES = 1024 * 1024;
const RULE_FILE = /\.[cm]?[jt]s$/;
// The places a command line can still live: the repository's scripts (repo.scripts) and its nested package.json files. The
// root package.json, the hooks and the workflows are managed files, and no other hook, workflow or shell script has a slot.
const SCRIPT_FILE = /^scripts\/[^/]+\.mts$/;
// An ESLint rule module: `meta` with an ESLint rule type, and a `create` that takes the rule context.
const RULE_META = /\bmeta\s*:\s*\{[^}]*\btype\s*:\s*["'`](?:problem|suggestion|layout)["'`]/s;
const RULE_CREATE = /\bcreate\s*(?:\(|:\s*(?:async\s+)?(?:function\s*)?\()\s*\w+/;
// A stylelint plugin: `stylelint.createPlugin(ruleName, rule)` in a file that imports stylelint, the only way a repository adds a CSS rule.
const STYLELINT_CREATE_PLUGIN = /\bcreatePlugin\s*\(/;
const STYLELINT_IMPORT = /["']stylelint["']/;
// Keys of package.json that are a second home for a tool's configuration.
const TOOL_CONFIG_KEYS = ['eslintConfig', 'stylelint', 'prettier', 'lint-staged', 'jest'];
// Flags that swap the configuration or switch a rule or a directive off. Only a line that runs the tool is judged.
const TOOL_FLAGS = [
  { tool: /\beslint\b/, flag: /(?<![\w-])(--rule|--no-inline-config|--no-eslintrc|--no-config-lookup|--config|-c|--ignore-pattern|--ignore-path|--no-ignore|--rulesdir|--plugin|--parser|--parser-options|--env|--global)(?![\w-])/ },
  { tool: /\bstylelint\b/, flag: /(?<![\w-])(--config|--config-basedir|--ignore-path|--ignore-pattern|--custom-syntax|--disable-default-ignores)(?![\w-])/ },
  { tool: /\bprettier\b/, flag: /(?<![\w-])(--config|--no-config|--ignore-path|--no-editorconfig|--plugin)(?![\w-])/ },
];

const readText = (root: string, file: string): string | null => {
  try {
    const target = path.join(root, file);
    return heldText(target) ?? (fs.statSync(target).size > MAX_SCANNED_BYTES ? null : fs.readFileSync(target, 'utf8'));
  } catch {
    return null;
  }
};

const local = (file: string, message: string): ManagedFinding => ({ code: 'HFS_TOOL_CONFIG_LOCAL', level: 'error', path: file, message });

/** What is wrong with one target, in words. */
function driftMessage(target: RenderedTarget, status: TargetCheck['status'], absent: boolean, code: string): string {
  if (absent) return `${target.path} is missing; create it with the text below`;
  if (target.mode === 'block') return status === 'missing' ? `${target.path} lacks its managed block; add the text below, in the place of an older marked block if it has one` : `the managed block of ${target.path} differs from its template; apply the diff`;
  if (target.mode === 'scripts') return 'the scripts of package.json differ from their template; apply the diff (the order of the keys is free)';
  const why = code === 'HFS_RULE_OFF_WITHOUT_REPLACEMENT' ? ', so a rule can be off or redefined in it' : code === 'HFS_COVERAGE_SCOPE_DRIFT' ? ', so it no longer states the coverage scope derived from the slot manifest' : '';
  return `${target.path} differs from its template${why}; apply the diff (harness contexts/work/package.md)`;
}

/** Every managed target that is missing or differs from its render, as one finding each. */
function driftFindings(repoRoot: string, targets: readonly RenderedTarget[], index?: ManagedIndex): ManagedFinding[] {
  const findings: ManagedFinding[] = [];
  for (const result of checkTargets(repoRoot, targets, index)) {
    const target = targets.find(candidate => candidate.path === result.path) as RenderedTarget;
    if (result.status === 'ok') continue;
    const absent = index ? !index.has(result.path) : !fs.existsSync(path.join(repoRoot, result.path));
    // A side's tsconfig.json (be/tsconfig.json, fe/tsconfig.json: the side's own root) is judged by flag (`ts-strict`).
    if (!absent && target.scope !== 'app' && result.path === `${target.scope}/${TS_STRICT_FILE}`) {
      const flags = tsStrictFindings(index?.get(result.path) ?? fs.readFileSync(path.join(repoRoot, result.path), 'utf8'), target.content, result.path);
      if (flags.length) {
        findings.push(...flags.map((flag, index) => (index === 0 ? { ...flag, difference: result.difference } : flag)));
        continue;
      }
    }
    const code = target.mode === 'block' ? 'HFS_GITIGNORE_BLOCK_DRIFT' : ONE_LINER_FILES.has(path.posix.basename(result.path)) ? 'HFS_RULE_OFF_WITHOUT_REPLACEMENT' : statesCoverageScope(result) ? 'HFS_COVERAGE_SCOPE_DRIFT' : result.path === SONAR_PROPERTIES_FILE ? 'HFS_SONAR_CONFIG' : 'HFS_MANAGED_FILE_DRIFT';
    findings.push({ code, level: 'error', path: result.path, mode: target.mode, message: driftMessage(target, result.status, absent, code), difference: result.difference });
  }
  return findings;
}

/** A managed file that serves nothing any more (a deploy workflow no environment uses): it is deleted. */
function retiredFindings(repoRoot: string, parseYaml: ParseYaml | undefined, index?: ManagedIndex): ManagedFinding[] {
  const stack = readDeclaredStack(repoRoot, { parseYaml });
  return retiredFiles(repoRoot, { swarm: stack.swarm !== false, k3sCi: stack.k3sCi === true, index })
    .map(file => ({ code: 'HFS_MANAGED_FILE_DRIFT', level: 'error', path: file, message: `${file} is no longer used: ${retiredReason(file)}; delete it` }));
}

/** A managed file of the way to sign up the app does not declare (hfs.json sides.be.signUp): it is deleted. */
function signUpFindings(repoRoot: string, index?: ManagedIndex): ManagedFinding[] {
  const app = validateHfs(loadHfs(repoRoot));
  const mode = signUpOf(app.sides.be);
  return signUpRetiredFiles(app).filter(file => (index ? index.has(file) : fs.existsSync(path.join(repoRoot, file))))
    .map(file => ({ code: 'HFS_MANAGED_FILE_DRIFT', level: 'error', path: file, message: `${file} is no longer used: sides.be.signUp of hfs.json is ${mode}, and this file serves the other way to sign up; delete it` }));
}

/** A managed sub-package whose package-lock.json no longer matches its package.json: `npm ci` there fails. */
function nestedLockFindings(repoRoot: string, targets: readonly RenderedTarget[], index?: ManagedIndex): ManagedFinding[] {
  return nestedLockDrift(repoRoot, targets.map(target => target.path), index).map(item => ({ code: 'HFS_MANAGED_FILE_DRIFT', level: 'error', path: item.lock, message: `${item.lock} does not match ${item.dir}/package.json (${item.names.join(', ')}), so npm ci in ${item.dir}/ fails; run "${nestedLockFix(item.dir)}"` }));
}

/** `sonar-config`: the quality gate the be side's stack declaration names is the one gate of the bundled knowledge/sonar-gate.yaml. */
function sonarGateFindings(repoRoot: string, parseYaml: ParseYaml | undefined): ManagedFinding[] {
  const declared = readDeclaredSonarGate(repoRoot, { parseYaml });
  if (declared === null) return [];
  const gate = sonarGateName((parseYaml ?? bundledParseYaml)(fs.readFileSync(SONAR_GATE_FILE, 'utf8')));
  if (declared.qualityGate === gate) return [];
  return [{ code: 'HFS_SONAR_CONFIG', level: 'error', path: declared.file, message: `${declared.file} services.sonar.qualityGate is ${declared.qualityGate ?? 'absent'}; every product names the one gate ${gate} of knowledge/sonar-gate.yaml and states no threshold of its own` }];
}

/**
 * `tool-config-local`: a file that defines an ESLint rule or a stylelint plugin by its content. The one lawful home of a project's own lint rule is its extension
 * folder: a file of ext/rules/eslint/ that ext/manifest.json declares is loaded by the canon factories (contexts/work/lane.md, `ext-invalid`) and is not judged here; the
 * same file undeclared, or a rule anywhere else, is a local rule.
 */
function ruleFileFindings(repoRoot: string, tracked: readonly string[]): ManagedFinding[] {
  const findings: ManagedFinding[] = [];
  const declared = declaredLintFiles(repoRoot);
  for (const file of tracked.filter(candidate => RULE_FILE.test(candidate) && !declared.has(candidate))) {
    const text = readText(repoRoot, file);
    if (text === null) continue;
    if (RULE_META.test(text) && RULE_CREATE.test(text)) findings.push(local(file, `${file} defines an ESLint rule; a repository defines no rule outside its extension folder: the canon plugin is the generic source, and a project's own rule is a file of ext/rules/eslint/ that ext/manifest.json declares (contexts/work/lane.md)`));
    else if (STYLELINT_CREATE_PLUGIN.test(text) && STYLELINT_IMPORT.test(text)) findings.push(local(file, `${file} defines a stylelint plugin; a repository defines no rule, @starci/stylelint-canon is the only source`));
  }
  return findings;
}

/** A package.json that keeps a tool's configuration under a key: a second source beside the managed file. */
function toolKeyFindings(repoRoot: string, tracked: readonly string[]): ManagedFinding[] {
  const findings: ManagedFinding[] = [];
  for (const file of tracked.filter(candidate => candidate === 'package.json' || candidate.endsWith('/package.json'))) {
    const text = readText(repoRoot, file);
    if (text === null) continue;
    let manifest: unknown;
    try { manifest = JSON.parse(text); } catch { continue; }
    for (const key of TOOL_CONFIG_KEYS) {
      if (manifest && typeof manifest === 'object' && Object.hasOwn(manifest, key)) findings.push(local(file, `${file} carries a "${key}" configuration; the tool's configuration is the managed file and nothing else`));
    }
  }
  return findings;
}

function flagFindings(repoRoot: string, tracked: readonly string[], managed: ReadonlySet<string>): ManagedFinding[] {
  const findings: ManagedFinding[] = [];
  const commandLines = (file: string, text: string): [string, string][] => {
    if (file.endsWith('package.json')) {
      try {
        return Object.entries(JSON.parse(text).scripts ?? {}).map(([name, command]) => [`script ${name}`, String(command)]);
      } catch {
        return [];
      }
    }
    return text.split('\n').map((line, index) => [`line ${index + 1}`, line]);
  };
  for (const file of tracked.filter(candidate => !managed.has(candidate) && (SCRIPT_FILE.test(candidate) || candidate.endsWith('/package.json')))) {
    const text = readText(repoRoot, file);
    if (text === null) continue;
    for (const [where, line] of commandLines(file, text)) {
      for (const { tool, flag } of TOOL_FLAGS) {
        const hit = tool.test(line) && flag.exec(line);
        if (hit) findings.push(local(file, `${file} (${where}) runs ${tool.source.replace(/\\b/g, '')} with ${hit[1]}, which swaps or switches off the canon configuration; run the tool with no such flag`));
      }
    }
  }
  return findings;
}

/** The files alone: missing, different from the template, retired, or a lockfile behind its package.json. */
const fileFindings = (repoRoot: string, targets: readonly RenderedTarget[], parseYaml: ParseYaml | undefined, index?: ManagedIndex): ManagedFinding[] =>
  [...driftFindings(repoRoot, targets, index), ...retiredFindings(repoRoot, parseYaml, index), ...signUpFindings(repoRoot, index), ...nestedLockFindings(repoRoot, targets, index)];

/** The declaration readers also consult repository identity and installed tools. Use them only for matching declarations. */
function declarationDrift(root: string, index: ManagedIndex): ManagedFinding[] {
  const part = (file: string, text: string | undefined): string | undefined | null => {
    if (text === undefined) return undefined;
    if (file !== 'package.json') return lf(text);
    // readDeclaredBadges takes only the repository fallback. Scripts have their own managed target.
    try {
      const pkg = JSON.parse(text) as { repository?: unknown };
      return JSON.stringify(pkg.repository);
    } catch { return null; }
  };
  const findings: ManagedFinding[] = [];
  for (const file of ['hfs.json', '.starcistacks/application-stacks.yaml', 'package.json']) {
    const full = path.join(root, file);
    const disk = fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : undefined;
    const staged = part(file, index.get(file));
    if (staged === null || staged !== part(file, disk)) {
      findings.push({ code: 'HFS_MANAGED_FILE_DRIFT', level: 'error', path: file, message: `${file} in the Git index differs from the declaration used to render managed files; stage the declaration and its matching files together` });
    }
  }
  return findings;
}

/** The original disk guard stays in force. Only --staged also renders and checks the tree the commit will record. */
export async function managedFileFindings(repoRoot: string, { presets, parseYaml, pins, staged = false }: { staged?: boolean; presets?: Presets | undefined; parseYaml?: ParseYaml | undefined; pins?: CanonPins | undefined } = {}): Promise<ManagedFinding[]> {
  const { targets } = await renderRepo(repoRoot, { presets, parseYaml, pins });
  const disk = fileFindings(repoRoot, targets, parseYaml);
  if (!staged || disk.length > 0) return disk;
  const index = managedIndex(repoRoot);
  const mismatches = declarationDrift(repoRoot, index);
  if (mismatches.length) return mismatches;
  const rendered = await renderRepo(repoRoot, { presets, parseYaml, pins, index });
  const findings = fileFindings(repoRoot, rendered.targets, parseYaml, index);
  const changed = declarationDrift(repoRoot, index);
  if (!index.current()) throw new ManagedError('HFS_MANAGED_FILE_DRIFT', 'the Git index changed while checking managed files; repeat the staged check');
  return [...changed, ...findings.map(finding => ({ ...finding, message: `${finding.message} (Git index)` }))];
}

/**
 * The managed-file findings of the repository at `repoRoot` whose tracked paths are `tracked`. A repository whose hfs.json
 * is unreadable has none: the slot check reports the declaration. A missing preset or an unreadable stack declaration is
 * a ManagedError the caller reports as a refusal.
 */
export async function managedFindings({ repoRoot, tracked, presets, parseYaml, manifest, pins }: {
  repoRoot: string; tracked: readonly string[]; presets?: Presets | undefined; parseYaml?: ParseYaml | undefined; manifest?: SlotManifest | undefined; pins?: CanonPins | undefined;
}): Promise<ManagedFinding[]> {
  let rendered: Awaited<ReturnType<typeof renderRepo>>;
  try {
    rendered = await renderRepo(repoRoot, { presets, parseYaml, pins, ...(manifest ? { manifest } : {}) });
  } catch (error) {
    if (error instanceof ManagedError && error.code === 'HFS_MANAGED_HFS_INVALID') return [];
    throw error;
  }
  const { targets } = rendered;
  const findings = fileFindings(repoRoot, targets, parseYaml);
  findings.push(...sonarGateFindings(repoRoot, parseYaml));
  findings.push(...ruleFileFindings(repoRoot, tracked));
  findings.push(...toolKeyFindings(repoRoot, tracked));
  findings.push(...flagFindings(repoRoot, tracked, new Set(targets.map(target => target.path))));
  return findings;
}
