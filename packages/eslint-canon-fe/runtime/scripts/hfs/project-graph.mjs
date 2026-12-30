// project-graph.mjs - the ONE project graph the lint canon shares: the architecture machine's module graph and slot manifest,
// built for a repository (or per app workspace when scoped) and kept while the work tree stands, so every file a lint rule visits looks itself up in it.
//
// When ESLint lints files inside one frontend app (`apps/<app>/...`), building all workspace TypeScript programs (and the root
// base `tsconfig.json` that re-compiles every app and package) simultaneously in the same process as `@typescript-eslint/parser`'s
// `projectService` exceeds 6 GB RAM and triggers V8 GC thrashing / OOM. Scoping the graph build to the app workspace's own
// `tsconfig.json` (plus a syntax-only cross-app token pass for `FE_CROSS_APP_DUPLICATE`) preserves every rule at error level
// while cutting peak memory from >6 GB to ~1.2 GB and graph build time from >80s (or OOM) to ~15-40s.
//
// A graph that cannot be built (no tsconfig, unresolvable import, invalid declaration) is an error: a check that cannot run is
// never a pass, so `projectGraph` throws the machine's own message and the lint run stops.
import fs from 'node:fs';
import path from 'node:path';
import { checkArchitecture, FRONTEND_MOLDS } from '@starci/hfs/runtime/scripts/hfs/architecture/index.mjs';
import { loadArchitectureConfig } from '@starci/hfs/runtime/scripts/hfs/architecture/config.mjs';
import { buildTypeScriptContext } from '@starci/hfs/runtime/scripts/hfs/architecture/typescript.mjs';
import { withTypeScriptProgramRun } from '@starci/hfs/runtime/scripts/hfs/typescript-programs.mjs';
import { checkHfs } from '@starci/hfs/runtime/scripts/hfs/architecture/hfs.mjs';
import { checkConfigUnread } from '@starci/hfs/runtime/scripts/hfs/architecture/config-unread.mjs';
import { checkOwners } from '@starci/hfs/runtime/scripts/hfs/architecture/owners.mjs';
import { checkFrontend } from '@starci/hfs/runtime/scripts/hfs/architecture/frontend.mjs';
import { checkFrontendDataLifecycle } from '@starci/hfs/runtime/scripts/hfs/architecture/next-data.mjs';
import { buildHfsGraph } from '@starci/hfs/runtime/scripts/hfs/architecture/hfs-graph.mjs';
import { checkTiers } from '@starci/hfs/runtime/scripts/hfs/architecture/tiers.mjs';
import { checkReachability } from '@starci/hfs/runtime/scripts/hfs/architecture/reachability.mjs';
import { checkDeadExports } from '@starci/hfs/runtime/scripts/hfs/architecture/dead-exports.mjs';
import { checkRequiredFiles, withTreeCache } from '@starci/hfs/runtime/scripts/hfs/architecture/required-files.mjs';
import { checkClones } from '@starci/hfs/runtime/scripts/hfs/architecture/clones.mjs';
import { checkSymbols } from '@starci/hfs/runtime/scripts/hfs/architecture/symbols.mjs';
import { checkDocLanguage } from '@starci/hfs/runtime/scripts/hfs/architecture/doc-language.mjs';
import { checkTransportOwner } from '@starci/hfs/runtime/scripts/hfs/architecture/transport-owner.mjs';
import { checkRouteFilesThin } from '@starci/hfs/runtime/scripts/hfs/architecture/route-files-thin.mjs';
import { checkHooksAreHooks } from '@starci/hfs/runtime/scripts/hfs/architecture/hooks-are-hooks.mjs';
import { checkPackageShape } from '@starci/hfs/runtime/scripts/hfs/architecture/package-shape.mjs';
import { checkClientReachesServer } from '@starci/hfs/runtime/scripts/hfs/architecture/client-reaches-server.mjs';
import { checkServerSafeEntry } from '@starci/hfs/runtime/scripts/hfs/architecture/server-safe-entry.mjs';
import { checkSurfaceNesting } from '@starci/hfs/runtime/scripts/hfs/architecture/surface-nesting.mjs';
import { checkRenderPropAcrossServer } from '@starci/hfs/runtime/scripts/hfs/architecture/render-prop-across-server.mjs';
import { checkCrossAppDuplicate } from '@starci/hfs/runtime/scripts/hfs/architecture/cross-app-duplicate.mjs';
import { checkFeSlotAllows } from '@starci/hfs/runtime/scripts/hfs/architecture/fe-slot-allows.mjs';
import { checkI18nKeys } from '@starci/hfs/runtime/scripts/hfs/architecture/i18n-keys.mjs';
import { checkGrammarTiers } from '@starci/hfs/runtime/scripts/hfs/architecture/component-tiers.mjs';
import { locateDeclaration, openHfs } from '@starci/hfs/runtime/scripts/hfs/slots.mjs';
import { pathFindings } from '@starci/hfs/runtime/scripts/hfs/path-findings.mjs';
import { lsFiles } from '@starci/hfs/runtime/scripts/api/git/ls-files.mjs';
import { fileCache } from '@starci/hfs/runtime/scripts/lib/file-cache.mjs';
import { posixPath, sameOrUnder } from '@starci/hfs/runtime/scripts/lib/path-key.mjs';
import { LINT_CODES, onLintSurface } from '@starci/hfs/runtime/scripts/hfs/architecture/surface.mjs';

const graphs = fileCache();

/** Every file a graph of `key` is read from: what Git holds or would hold in the whole work tree, and the app's declaration. */
function graphInputs(key) {
  const listed = lsFiles(['-z', '--cached', '--others', '--exclude-standard', '--', ':/'], { dir: key, maxBuffer: 256 * 1024 * 1024 });
  if (listed.error || listed.status !== 0) throw new Error(`the project graph of ${key} needs a Git work tree (git ls-files failed)`);
  return [...listed.stdout.split('\0').filter(Boolean).map((file) => path.resolve(key, file)), locateDeclaration(key).file];
}

const APP_SCOPE = /^(apps\/[^/]+)\//u;
const APP_SOURCE_EXT = /\.[cm]?tsx?$/u;
const DECL_OR_TEST = /(?:\.d\.[cm]?tsx?|(?:^|[.-])(?:spec|test)\.[cm]?[jt]sx?)$/iu;

/**
 * The app workspace prefix (`apps/<name>`) for a side-relative path, or `undefined` when the file is not inside an app.
 *
 * @param {string} rel - Side-relative POSIX path.
 * @returns {string | undefined}
 */
export function appScopeOf(rel) {
  const match = APP_SCOPE.exec(posixPath(rel));
  return match ? match[1] : undefined;
}

/**
 * Lightweight syntax-only cross-app duplicate check across all tracked `apps/*` files.
 * Parses only AST tokens (`ts.createSourceFile`, zero TypeScript programs) so `FE_CROSS_APP_DUPLICATE`
 * remains exact even when the type-checked architecture graph is scoped to a single app.
 */
function crossAppDuplicateFindings(repoRoot, tracked, graph, context) {
  const ts = context.ts;
  const syntaxFiles = new Map();
  for (const rel of tracked) {
    if (!rel.startsWith('apps/') || !APP_SOURCE_EXT.test(rel) || DECL_OR_TEST.test(rel)) continue;
    if (rel.includes('/.next/') || rel.includes('/__generated__/') || rel.includes('/node_modules/')) continue;
    const existing = graph.files.get(rel);
    if (existing) {
      syntaxFiles.set(rel, existing);
      continue;
    }
    const abs = path.join(repoRoot, ...rel.split('/'));
    if (!fs.existsSync(abs)) continue;
    try {
      const text = fs.readFileSync(abs, 'utf8');
      const kind = rel.endsWith('.tsx') || rel.endsWith('.jsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
      const sourceFile = ts.createSourceFile(abs, text, ts.ScriptTarget.Latest, true, kind);
      syntaxFiles.set(rel, { rel, sourceFile });
    } catch {
      // Unreadable file is ignored here; full lint catches it when that app is linted.
    }
  }
  return checkCrossAppDuplicate({ graph: { resolver: graph.resolver, files: syntaxFiles }, context }).violations;
}

/**
 * Run the frontend architecture checks scoped to one app workspace (`apps/<app>`), compiling only that app's
 * own tsconfig (and its imported workspace packages) instead of all 10+ monorepo tsconfigs and the root base tsconfig.
 */
function checkScopedFrontendApp({ key, opened, injectedTypeScript, scope, tracked }) {
  return withTypeScriptProgramRun(() => withTreeCache(() => {
    const fullConfig = loadArchitectureConfig(key, { hfs: opened });
    if (!fullConfig.kinds.includes('frontend')) return null;
    const hasOwnTsconfig = fullConfig.projects.some((project) => project.startsWith(`${scope}/`));
    if (!hasOwnTsconfig) return null;
    // Drop the root base tsconfig.json when the app workspace has its own tsconfig: every file under `scope`
    // is owned by the deeper workspace tsconfig (higher ownershipRank), so compiling root tsconfig.json only
    // duplicates work and doubles peak memory.
    const config = {
      ...fullConfig,
      projects: fullConfig.projects.filter((project) => project !== 'tsconfig.json'),
    };
    const hfs = checkHfs(config);
    const context = buildTypeScriptContext(config, injectedTypeScript, [scope]);
    const inScope = (item) => Boolean(item.path && sameOrUnder(item.path, scope));
    const isLintObligation = (item) => LINT_CODES.has(item.ruleId);
    const fatalErrors = context.errors.filter((item) => !isLintObligation(item) && (item.ruleId.startsWith('ARCH_TSCONFIG_') || !item.path || inScope(item)));
    if (fatalErrors.length) {
      const errors = fatalErrors.map((error) => `${error.ruleId}: ${error.message}`).join('; ');
      throw new Error(`the project graph of ${key} cannot be built: ${errors}`);
    }
    const violations = [...hfs.violations, ...context.errors.filter(isLintObligation).filter(inScope)];
    violations.push(...checkConfigUnread({ context }).violations);
    if (context.program) {
      violations.push(...checkOwners(config, context));
      violations.push(...checkFrontend(config, context));
      violations.push(...checkFrontendDataLifecycle(config, context).violations);
      const graph = buildHfsGraph(config, context);
      const input = { config, context, graph, base: undefined };
      const checks = [
        () => checkTiers(graph, context.ts),
        () => checkReachability(input),
        () => checkDeadExports(input),
        () => checkRequiredFiles(input),
        () => checkClones(input),
        () => checkSymbols(input),
        () => checkDocLanguage(input),
        () => checkRouteFilesThin(input),
        () => checkPackageShape(input),
        () => checkClientReachesServer(input),
        () => checkServerSafeEntry(input),
        () => checkSurfaceNesting(input),
        () => checkRenderPropAcrossServer(input),
        () => checkFeSlotAllows(input),
        () => checkI18nKeys(input),
        () => checkGrammarTiers(input),
      ];
      for (const run of checks) violations.push(...run().violations);
      // A rule that shares its code with another is told apart by the check that found it.
      const named = [['transportOwner', checkTransportOwner], ['hooksAreHooks', checkHooksAreHooks], ...Object.entries(FRONTEND_MOLDS).map(([name, [check]]) => [name, check])];
      for (const [name, check] of named) violations.push(...check(input).violations.map((violation) => ({ ...violation, check: name })));
      violations.push(...crossAppDuplicateFindings(key, tracked, graph, context));
    }
    const scopedViolations = violations.filter((item) => inScope(item) && onLintSurface(key, item));
    return { violations: scopedViolations, files: context.files.length };
  }));
}

/**
 * The graph findings of the repository at `repoRoot`, built on the first call and built again when a file of the work tree moved.
 *
 * @param {{ repoRoot: string, runtimeRoot: string, injectedTypeScript?: object, scope?: string }} input - `runtimeRoot` holds the slot manifest copy; `injectedTypeScript` is for hermetic fixtures only; `scope` optionally narrows to one app workspace (`apps/<app>`).
 * @returns {{ byFile: Map<string, object[]>, files: number }} Findings of the lint surface keyed by repository-relative path.
 */
export function projectGraph({ repoRoot, runtimeRoot, injectedTypeScript, scope }) {
  const key = fs.realpathSync(repoRoot);
  const cacheKey = scope ? `${key}\0${scope}` : key;
  return graphs.read(cacheKey, () => graphInputs(key), () => {
    const opened = openHfs({ root: runtimeRoot, repoRoot: key });
    const listed = lsFiles(['-z', '--cached', '--exclude-standard'], { dir: key, maxBuffer: 256 * 1024 * 1024 });
    if (listed.error || listed.status !== 0) throw new Error(`the project graph of ${key} needs a Git work tree (git ls-files failed)`);
    const tracked = listed.stdout.split('\0').filter(Boolean).map(posixPath);
    const scopedReport = scope ? checkScopedFrontendApp({ key, opened, injectedTypeScript, scope, tracked }) : null;
    let violations;
    let files;
    if (scopedReport !== null) {
      violations = scopedReport.violations;
      files = scopedReport.files;
    } else {
      const report = checkArchitecture({ repositoryRoot: key, hfs: opened, injectedTypeScript, surface: 'lint' });
      if (report.errors.length) {
        const errors = report.errors.map((error) => `${error.ruleId}: ${error.message}`).join('; ');
        throw new Error(`the project graph of ${key} cannot be built: ${errors}`);
      }
      violations = report.violations;
      files = report.files;
    }
    const repoFindings = pathFindings({ files: tracked, resolver: opened, profile: opened.repo.profile })
      .filter((finding) => onLintSurface(key, finding) && (!scope || (finding.path && sameOrUnder(finding.path, scope))));
    const byFile = new Map();
    for (const violation of [...violations, ...repoFindings]) {
      const file = posixPath(violation.path ?? '');
      byFile.set(file, [...(byFile.get(file) ?? []), violation]);
    }
    return { byFile, files };
  });
}

/** Forget every built graph (fixtures that rewrite a repository between cases). */
export const resetProjectGraphs = () => graphs.clear();
