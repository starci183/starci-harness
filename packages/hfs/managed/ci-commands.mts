import fs from 'node:fs';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { refusal } from '../stack/errors.mjs';
import { byCodeUnit } from '../lint/order.mjs';
import { ENTITY_LIST } from '../db/entity-list.mjs';
import { idleJobs, isBranchPattern, landsUnchecked, readBranchProfiles, readGateDeclarations, type BranchProfiles, type ProfileGate } from '../runtime/scripts/lib/stack-declaration.mjs';
import { sideDeclared } from '../runtime/scripts/hfs/project-sides.mjs';
import { qualityServices } from '../runtime/scripts/hfs/ci-declaration.mjs';
import { GITHUB_RUNNER, NPM_CACHE, runnerVariables, type CiRunner } from './ci-runner.mjs';
import { levelOf } from '../runtime/scripts/lib/stack-units.mjs';

// reason: the stack declaration and its quality services are YAML parsed from disk; each field is read where the CI text needs it
type Declaration = any;

/** The app source facts the CI text reads (managed/index.mts appSource). */
interface CiSource { runtimeExample?: boolean; files?: string[]; read?: (file: string) => string; stack?: { imageEnvironments?: Record<string, unknown> } }

// One command vocabulary for managed CI rendering and the runtime coverage gate.
const exampleCommand = (source: CiSource | undefined, command: string): string => source?.runtimeExample
  ? 'node node_modules/@starci/hfs/runtime/scripts/hfs/example-secrets.mjs --run . -- ' + command
  : command;

const UPLOAD_ARTIFACT = 'actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02 # v4.6.2';
const DOWNLOAD_ARTIFACT = 'actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093 # v4.3.0';
// Sonar and the Codecov upload run on every full run (a release tag or a candidate), so a release is analysed before it ships, and on a push to a branch
// whose profile reports that gate (the plan's `sonar` and `codecov` outputs); the plan job decides. Only a full run judges: the Sonar quality gate step runs
// on a full run alone, so a report run analyses and uploads but its findings never fail it.
const FULL_RUN = "needs.plan.outputs.full == 'true'";
const reportRun = (gate: 'sonar' | 'codecov'): string => `needs.plan.outputs.${gate} == 'report'`;
/** A push of dev or main: the Sonar server is asked there on every run (cache/outside-gates.mts), and its gate judges where the branch profile does not only report it. */
const OUTSIDE_RUN = "needs.plan.outputs.outside == 'true'";
const sonarRuns = `${FULL_RUN} || ${reportRun('sonar')} || ${OUTSIDE_RUN}`;
const runsOn = (gate: 'sonar' | 'codecov'): string => `\${{ !cancelled() && (${gate === 'sonar' ? sonarRuns : `${FULL_RUN} || ${reportRun(gate)}`}) }}`;
const JUDGES = `\${{ !cancelled() && (${FULL_RUN} || (${OUTSIDE_RUN} && needs.plan.outputs.sonar != 'report')) }}`;

/**
 * A run step of a gate the app declares off (`gates`, contexts/work/lane.md): one echo that says `off (declared: <reason>)`, as the double-quoted YAML scalar of its line, so the job
 * passes with a clear line and never counts the gate as run. The reason is single-quoted for the shell and JSON-quoted for YAML, so no character of it ends either.
 */
export const offStep = (gate: string, reason: string): string => JSON.stringify(`echo '${gate}: off (declared: ${reason.replaceAll("'", "'\\''")})'`);

/** A declaration key as a bash case pattern: a name quoted whole, a pattern with each literal part quoted and `*` left bare. */
const casePattern = (branch: string): string => branch.split('*').map((part) => (part === '' ? '' : JSON.stringify(part))).join('*');

/** The modes the plan of a push to each profile branch sets: the branch profiles of the declaration whose sound entries lower sonar or codecov, or name a branch at all. */
function planBranchProfiles(profiles: BranchProfiles): string {
  // A branch's own entry comes before the patterns, as profileFor picks it; a pattern is a bash case glob with its literal parts quoted (`"ui/"*`).
  const branches = Object.entries(profiles.profiles).sort(([a], [b]) => Number(isBranchPattern(a)) - Number(isBranchPattern(b)));
  if (branches.length === 0) return '';
  const cases = branches.map(([branch, gates]) => {
    const lowered = (['sonar', 'codecov'] as const).map((gate) => `${gate}=${gates[gate] ?? 'blocking'}`).join(' ');
    const named = Object.entries(gates).filter(([, mode]) => mode !== 'blocking').map(([gate, mode]) => `${gate} ${String(mode)}`).join(', ') || 'every gate blocking';
    return `              ${casePattern(branch)}) ${lowered} note="branch profile ${branch}: checks only; ${named} (.starcistacks/application-stacks.yaml branches)" ;;`;
  });
  return ['', '          if [[ "$EVENT" == push && "$REF_TYPE" == branch ]]; then', '            case "$GITHUB_REF_NAME" in', ...cases, '            esac', '          fi'].join('\n');
}

/**
 * The push filter lines after main and the release candidates (block-sequence entries under on.push.branches): `dev` unless the repository lands
 * before its full check (`land.unchecked`), then the profile branches; nothing when neither holds. `dev` comes from the switch alone, never from a profile of it.
 */
const pushWorkBranches = (profiles: BranchProfiles, unchecked: boolean): string =>
  [...(unchecked ? [] : ['dev']), ...Object.keys(profiles.profiles).filter((branch) => branch !== 'dev')].map((branch) => `      - ${JSON.stringify(branch)}`).join('\n');

/** Codecov uploads on every full run and on a push to a branch whose profile reports codecov, with its required authentication; a missing report, an unavailable endpoint or a rejected upload fails the job. */
function codecovSteps(lcovReport: string, codecov: Declaration): string {
  if (codecov.enabled === false || codecov.wiring === 'not-used') return [
    '      - name: coverage upload',
    '        run: echo "codecov disabled in .starcistacks/application-stacks.yaml"',
  ].join('\n');
  return [
    '      - name: coverage upload',
    '        uses: codecov/codecov-action@0fb7174895f61a3b6b78fc075e0cd60383518dac # v5.5.5',
    `        if: ${runsOn('codecov')}`,
    '        with:',
    codecov.auth === 'token' ? `          token: \${{ secrets.${codecov.token} }}` : '          use_oidc: true',
    `          files: ${lcovReport}`,
    '          disable_search: true',
    '          fail_ci_if_error: true',
  ].join('\n');
}

/**
 * Sonar is required: on every full run, and on a push to a branch whose profile reports it, it consumes the test coverage and lint artifacts, and a missing
 * token fails the job with a clear refusal (custody, not a finding). The quality gate step judges on a full run only.
 */
function sonarJob(sonar: Declaration, lcovReport: string, lcovArtifact: string, nodeMajor: string, timeout: string, scopes: readonly string[], rootPackages: boolean, ciRunsOn: string): string {
  if (!sonar) return '';
  const condition = runsOn('sonar');
  const host = sonar.hostSecret ? `\${{ secrets.${sonar.hostSecret} }}` : sonar.provider === 'sonarcloud' ? 'https://sonarcloud.io' : `\${{ vars.${sonar.hostVar} }}`;
  const header = [
    '  sonar:',
    '    needs: [plan, lint, coverage]',
    `    if: \${{ ${sonarRuns} }}`,
    `    timeout-minutes: ${timeout}`,
    `    runs-on: ${ciRunsOn}`,
    '    env:',
    `      SONAR_TOKEN: \${{ secrets.${sonar.token} }}`,
    `      SONAR_HOST_URL: ${host}`,
    '    steps:',
  ].join('\n');
  const steps = [
    '      - name: Sonar token',
    `        if: ${condition}`,
    '        run: |',
    `          if [ -z "$SONAR_TOKEN" ]; then echo "::error::SONAR_TOKEN is not set: Sonar is required, so a missing token fails this job (secret ${sonar.token})"; exit 1; fi`,
    '          if [ -z "$SONAR_HOST_URL" ]; then echo "::error::SONAR_HOST_URL is not set: the declared analysis endpoint is required"; exit 1; fi',
    `      - uses: ${DOWNLOAD_ARTIFACT}`,
    `        if: ${condition}`,
    '        with:',
    `          name: ${lcovArtifact}`,
    `          path: ${lcovReport.split('/').slice(0, -1).join('/') || '.'}`,
    `      - uses: ${DOWNLOAD_ARTIFACT}`,
    `        if: ${condition}`,
    '        with:',
    '          pattern: sonar-lint-*',
    '          path: reports',
    '          merge-multiple: true',
    ...sonarMergeSteps(condition, scopes),
    // The scan's TypeScript program resolves a root package through its manifest's exports, into its dist, as the lint does.
    ...(rootPackages ? [packagesBuildStep(true, condition)] : []),
    '      - uses: SonarSource/sonarqube-scan-action@c7ee0f9df90b7aa20e8dcf9695dcfe2e7da5b4f2 # v7.2.1',
    `        if: ${condition}`,
    '      - uses: SonarSource/sonarqube-quality-gate-action@7a5fffe8e523c40e0c740b6bc2712ab503e52efa # v1.2.1',
    `        if: ${JUDGES}`,
    '        timeout-minutes: 10',
  ].join('\n');
  // Variable strings are inserted after render() expands partials, so resolve Sonar's shared install partial before insertion.
  const read = (name: string): string => fs.readFileSync(new URL('../templates/app/ci-workflows/' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  return read('sonar-steps.yml')
    .replace('{{> app/ci-workflows/install-steps.yml}}', () => read('install-steps.yml').trimEnd())
    .replaceAll('{{nodeMajor}}', nodeMajor)
    .replaceAll('{{ciNpmCache}}', () => NPM_CACHE)
    .replace('{{sonarJobHeader}}', () => header)
    .replace('{{sonarJobSteps}}', () => steps)
    .trimEnd() + '\n';
}

/** The app source reader is be-relative; the authored manifest lives one directory above that side. */
function buildDeclaration(source: CiSource | undefined): Declaration {
  if (!source?.read) return {};
  try {
    return parseYaml(source.read('../.starcistacks/application-stacks.yaml')) ?? {};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
}

/** Static CI values are strings with valid environment names; expressions cannot turn public config into runtime secret reads. */
function mergeBuildValues(values: Map<string, string>, entries: Record<string, unknown> | null | undefined): void {
  for (const [key, value] of Object.entries(entries ?? {})) {
    if (!/^[A-Z][A-Z0-9_]*$/u.test(key) || typeof value !== 'string' || value.includes('${{')) {
      throw refusal('STACK_BUILD_ARG_INVALID', 'CI build values must map environment names to literal strings');
    }
    if (values.has(key) && values.get(key) !== value) {
      throw refusal('STACK_BUILD_ARG_INVALID', 'CI build values disagree for ' + key);
    }
    values.set(key, value);
  }
}

const NODE_IMAGE = 'node:22-bookworm@sha256:a9d1a8d55c021ed343f07bf360b214da01a663c00e1ea1ab925e64b296611a31';

// actions/cache keys include the compression method. Match the host's zstd before setup-node restores any cache.
const COVERAGE_CACHE_TOOL = [
  '',
  '      - name: Prepare coverage cache reader',
  '        shell: bash',
  '        run: |',
  '          set -euo pipefail',
  '          tar --version | grep -F "GNU tar"',
  '          tools=$(mktemp -d "$RUNNER_TEMP/coverage-tools.XXXXXXXX")',
  '          cd "$tools"',
  '          curl -fsS --retry 3 --max-time 60 https://deb.debian.org/debian-security/pool/updates/main/libz/libzstd/zstd_1.5.4+dfsg2-5+deb12u1_amd64.deb -o zstd.deb',
  '          echo "59fd093988b4b7f17cb10329ce6dd080ace367cd3b7928d6145012cb7fc3a334  zstd.deb" | sha256sum --check -',
  '          dpkg-deb -x zstd.deb .',
  '          "$tools/usr/bin/zstd" --version',
  '          echo "$tools/usr/bin" >> "$GITHUB_PATH"',
].join('\n');

/** Within the build job, only the compiler runs in the container. */
function frontendCommand(command: string, env: string, isolated: boolean): string {
  if (!isolated) return '        run: ' + command;
  const flags = [...env.matchAll(/^ +([A-Z][A-Z0-9_]*): /gmu)].map(match => '--env ' + match[1]).join(' ');
  return [
    '        shell: bash',
    '        run: |',
    '          if [[ "${{ runner.environment }}" == "self-hosted" ]]; then',
    '            docker run --rm --init --mount "type=bind,src=$GITHUB_WORKSPACE,dst=/workspace" -w /workspace --env CI=true ' +
      flags + ' ' + NODE_IMAGE + " sh -ec '" + command.replaceAll("'", "'\\''") + "'",
    '          else',
    '            ' + command,
    '          fi',
  ].join('\n');
}

/** Image values own their keys; the build-fe gate supplies only missing keys, and sealed members stay unopened. */
function imageBuildEnv(image: Declaration, gates: Declaration[]): string {
  const values = new Map<string, string>();
  mergeBuildValues(values, image?.buildArgs?.values);
  const fallback = new Map<string, string>();
  for (const gate of gates.filter((entry: Declaration) => entry.name === 'build-fe')) mergeBuildValues(fallback, gate.env);
  for (const [key, value] of fallback) if (!values.has(key)) values.set(key, value);
  if (!values.size) return '';
  return ['        env:', ...[...values.keys()].sort(byCodeUnit).map(key => '          ' + key + ': ' + JSON.stringify(values.get(key)))].join('\n');
}

/** Multiple deployed front ends build separately through the installed turbo (a run step has no node_modules/.bin on PATH), so each fe/apps/<app> and its dependencies see its own public values; the root packages are built first, as `npm run build:fe` does. */
function frontendBuild(source: CiSource | undefined, app: { sides: { fe: { apps: readonly { name: string }[] } } } | undefined, modulesFirst: string, isolated: boolean): { env: string; steps: string } {
  const declaration = buildDeclaration(source);
  const environments = Object.keys(source?.stack?.imageEnvironments ?? {});
  const frontendOf = (unit: string | undefined): Declaration[] => (Object.values(declaration.environments?.[unit ?? '']?.deploy?.images ?? {}) as Declaration[])
    .filter(image => app?.sides.fe.apps.some(entry => entry.name === image.app));
  // The release unit: the sole image unit; among several, the prod units first (prod/app before prod/control), the first that builds a front end.
  // Rendering never refuses here: an app with two prod stacks (prod/app and prod/control) still renders, the stack that ships the front end wins.
  const ordered = [...environments.filter(unit => levelOf(unit) === 'prod'), ...environments.filter(unit => levelOf(unit) !== 'prod')];
  const frontend = frontendOf(ordered.find(unit => frontendOf(unit).length > 0) ?? ordered[0]);
  const gates = declaration.release?.gates ?? [];
  const singleEnv = imageBuildEnv(frontend[0], gates);
  // A project without fe (contexts/app/stack.md) builds no front end.
  if (app !== undefined && !sideDeclared(app, 'fe')) return { env: '', steps: '' };
  if (frontend.length <= 1) return { env: singleEnv, steps: ['      - name: build fe', frontendCommand('npm run build:fe', singleEnv, isolated), singleEnv].filter(Boolean).join('\n') };
  const steps = frontend.map(image => [
    '      - name: build fe ' + image.app,
    frontendCommand(modulesFirst + 'npm run codegen --silent && npx --no-install turbo run build --filter=./fe/apps/' + image.app, imageBuildEnv(image, gates), isolated),
    imageBuildEnv(image, gates),
  ].filter(Boolean).join('\n')).join('\n');
  return { env: singleEnv, steps };
}

/** The per-scope lint reports (one artifact per lint matrix scope) join into the one reports/lint.sonar.json the Sonar import reads, even when one scope wrote none. The local release gate writes the same file with mergeSonarReports (release/lint-report.mts): keep both identical. */
function sonarMergeSteps(condition: string, scopes: readonly string[]): string[] {
  return [
    '      - name: merge Sonar lint reports',
    `        if: ${condition}`,
    '        run: |',
    "          node --input-type=module <<'NODE'",
    "          import fs from 'node:fs';",
    `          const files = [${scopes.map((scope) => `'reports/lint.${scope}.sonar.json'`).join(', ')}];`,
    "          const reports = files.filter(file => fs.existsSync(file)).map(file => JSON.parse(fs.readFileSync(file, 'utf8')));",
    '          const rules = [...new Map(reports.flatMap(report => report.rules).map(rule => [rule.id, rule])).values()];',
    '          const issues = reports.flatMap(report => report.issues);',
    "          fs.mkdirSync('reports', { recursive: true });",
    "          fs.writeFileSync('reports/lint.sonar.json', JSON.stringify({ rules, issues }, null, 2) + '\\n');",
    '          NODE',
  ];
}

const STANDARD = new URL('../runtime/knowledge/hfs/ci-standard.yaml', import.meta.url);

/**
 * The command that builds the app's library workspaces (the fe packages and the root packages, LIBRARY_WORKSPACES): the managed
 * `build:modules` script, which sync renders exactly when the app has either (managed/index.mts appScripts) and which the managed typecheck, lint,
 * test and build scripts already run first. A CI step that runs a check directly (the boot proof, the app check's lint, the Sonar analysis) reads the
 * packages' declared types from their dist, so it runs this first; an app with no root package renders no such step and no prefix.
 */
export const BUILD_MODULES = 'npm run build:modules --silent';

/** The CI step that builds the root packages, at the indent of a job's steps, under `condition` when given; empty for an app without root packages. */
export function packagesBuildStep(rootPackages: boolean, condition?: string): string {
  if (!rootPackages) return '';
  return ['      - name: build the workspace packages', ...(condition ? [`        if: ${condition}`] : []), `        run: ${BUILD_MODULES}`].join('\n');
}
/** jest --shard=i/N gives each shard ceil(specs / N) spec files in order, so shard N is empty unless (N - 1) * ceil(specs / N) < specs. */
export function filledShards(specs: number, wanted: number): number {
  for (let shards = wanted; shards > 1; shards -= 1) if ((shards - 1) * Math.ceil(specs / shards) < specs) return shards;
  return 1;
}

/** The unit specs of the be source: every *.spec.ts outside the test kind folders (src/tests/<kind>), the files the unit project runs. */
const unitSpecCount = (source: CiSource | undefined): number => (source?.files ?? []).filter((file) => file.endsWith('.spec.ts') && !file.includes('/tests/')).length;

/** The files ESLint judges in a scope (`be`, `fe` or the root `packages`): its tracked script sources. */
const LINTED = /\.(?:[cm]?[jt]s|[jt]sx)$/u;
const lintedFiles = (source: CiSource | undefined, scope: string): number => (source?.files ?? []).filter((file) => file.startsWith(`${scope}/`) && LINTED.test(file)).length;

/**
 * The liveness budget, in minutes, of an ESLint child that judges `files` files: the CLI's rule (heavyTimeoutMinutes of the eslint kind,
 * max(base, rate x files / 1000)), from the environment the CLI sets for this package; null when it is not set (a run outside the CLI).
 */
export function eslintBudgetMinutes(files: number, env: NodeJS.ProcessEnv = process.env): number | null {
  const base = Number(env.STARCI_ESLINT_TIMEOUT_MINUTES);
  const rate = Number(env.STARCI_ESLINT_MINUTES_PER_1000_FILES);
  if (!Number.isFinite(base) || base <= 0) return null;
  return Number.isFinite(rate) && rate > 0 ? Math.max(base, (rate * files) / 1000) : base;
}

/**
 * The timeout of the lint matrix: the manifest's ci.jobs.lint.timeoutMinutes when it declares one, else the larger of the standard's default
 * and the ESLint budget of the largest scope plus lintOverheadMinutes, so a cold or large-diff lint ends by the child's budget, never the job's.
 */
export function lintJobTimeout({ declared, fallback, overhead, scopeFiles, env = process.env }: { declared: unknown; fallback: number; overhead: number; scopeFiles: readonly number[]; env?: NodeJS.ProcessEnv }): number {
  if (declared !== undefined) return Number(declared);
  const budget = eslintBudgetMinutes(Math.max(0, ...scopeFiles), env);
  return budget === null ? fallback : Math.max(fallback, Math.ceil(budget) + overhead);
}

/** The per-job settings of the managed CI: ci.jobs.<job>.timeoutMinutes and ci.jobs.test.shards of the manifest over the defaults of the CI standard, the shards capped at the count the unit specs fill (an empty shard would fail, never pass empty). */
function ciJobSettings(declaration: Declaration, source: CiSource | undefined, scopes: readonly string[]): Record<string, string> {
  const { defaults, heap, lintOverheadMinutes, suitesPerShard } = parseYaml(fs.readFileSync(STANDARD, 'utf8'));
  const jobs = declaration?.ci?.jobs ?? {};
  const timeout = (job: string): string => String(jobs[job]?.timeoutMinutes ?? defaults.timeoutMinutes[job]);
  const specs = unitSpecCount(source);
  const wanted = Number(jobs.test?.shards ?? Math.max(Number(defaults.shards), Math.ceil(specs / Number(suitesPerShard))));
  const shards = source?.files?.length ? filledShards(specs, wanted) : wanted;
  return {
    nodeOptions: `--max-old-space-size=${heap.minMiB}`,
    timeoutFast: timeout('fast'),
    timeoutLint: String(lintJobTimeout({ declared: jobs.lint?.timeoutMinutes, fallback: Number(defaults.timeoutMinutes.lint), overhead: Number(lintOverheadMinutes), scopeFiles: scopes.map((scope) => lintedFiles(source, scope)) })), timeoutTest: timeout('test'), timeoutCoverage: timeout('coverage'),
    timeoutBuild: timeout('build'), timeoutSonar: timeout('sonar'), timeoutDbTypes: timeout('db-types'),
    testShards: `[${Array.from({ length: shards }, (_, index) => index + 1).join(', ')}]`, testShardTotal: String(shards),
    // The sharded cache verify (cache-verify.yml) runs each family as a job of its own; a job may take as long as the longest family job of ci.yml.
    timeoutVerify: String(Math.max(Number(timeout('lint')), Number(timeout('test')), Number(timeout('build')))),
  };
}

/**
 * The shards of the cache verify (cache-verify.yml), as the block list of the `args` of its matrix (the lines Prettier keeps for a list this long): one `starci app check --fresh` job per family the committed cache holds records of
 * (the families `app check` caches; tsc, oxlint, the audit and the Sonar scan keep no record), the lint family once per side of the lint matrix of ci.yml. Each job recomputes its
 * family from scratch and fails when the committed records are not the ones it produced.
 */
export function verifyShards(scopes: readonly string[], off: Partial<Record<ProfileGate, string>> = {}): string {
  // A gate the app declares off writes no records, so the nightly verify has no shard for it.
  const gates = ['hfs', 'secrets', 'format', 'test'].filter((gate) => off[gate as ProfileGate] === undefined);
  return [...gates.map((gate) => `--gate ${gate}`), ...(off.lint === undefined ? scopes.map((side) => `--gate lint --side ${side}`) : [])].map((args) => `          - ${JSON.stringify(args)}`).join(String.fromCharCode(10));
}

/** An omitted quality declaration is the shared defaults (qualityServices of an empty declaration): required OIDC Codecov and the high production dependency audit (`starci app audit`). */
export function ciWorkflowCommands(source: CiSource | undefined, lcovReport = 'be/coverage/lcov.info', quality: Declaration = qualityServices({}), { nodeMajor = '22', app, packages = false, rootPackages = false, runner = GITHUB_RUNNER }: { nodeMajor?: string; packages?: boolean; rootPackages?: boolean; /** ci.runner of the declaration (ci-runner.mts): where every job runs. */ runner?: CiRunner | undefined; app?: { sides: { fe: { apps: readonly { name: string }[] } } } } = {}): Record<string, string> {
  // The gates the app declares off (`gates` of the declaration, read once by readGateDeclarations: a refused block switches nothing off).
  const declaration = buildDeclaration(source);
  const off = readGateDeclarations(declaration).off;
  // The jobs the declaration idles (IDLE_JOBS, the one table the bypass check reads too).
  const idle = idleJobs(off);
  const run = (gate: ProfileGate, command: string): string => (off[gate] === undefined ? command : offStep(gate, off[gate] as string));
  const configuredSonar = quality.sonar;
  const sonar = configuredSonar?.wiring === 'not-used' || configuredSonar?.mode === 'disabled' || off.sonar !== undefined ? null : configuredSonar;
  const codecov = off.codecov !== undefined ? { enabled: false } : quality.codecov;
  const audit = quality.audit;
  const lcovArtifact = 'coverage-lcov';
  // The root packages are built before every step that reads their types or compiles app code (BUILD_MODULES): an app without one renders as before.
  // The libraries are the root packages and, when the fe side opens packages, the fe packages: `build:modules` builds both (managed/index.mts libraryWorkspaces).
  const libraries = rootPackages || packages;
  const modulesFirst = libraries ? `${BUILD_MODULES} && ` : '';
  const build = frontendBuild(source, app, modulesFirst, runner.use !== 'github' && runner.containerizedFrontend === true);
  const side = '${{ matrix.side }}';
  // The lint matrix: one job per side, and one for the root packages of an app that has them (their scope runs whatever became of the sides').
  const scopes = [...(['be', 'fe'] as const).filter(each => sideDeclared(app, each)), ...(rootPackages ? ['packages'] : [])];
  const settings = ciJobSettings(declaration, source, scopes);
  // The lint reads generated fe wire types and built fe packages; a project without fe generates none (its root packages, when any, are built first).
  const lintInputs = exampleCommand(source, sideDeclared(app, 'fe')
    ? modulesFirst + 'npm run codegen --silent'
    : (libraries ? BUILD_MODULES : 'true'));
  // A refused branches block renders no profile (readBranchProfiles keeps only the sound entries; the app check names the problems).
  const profiles = readBranchProfiles(declaration);
  const unchecked = landsUnchecked(declaration);
  const runsOnVariables = runnerVariables(runner);
  const isolateCoverage = runner.use !== 'github' && runner.containerizedCoverage === true;
  return {
    ...settings,
    ...runsOnVariables,
    // Inside a rootless job container the archive's numeric owners are subordinate host IDs. Restore as the runner instead.
    coverageContainer: isolateCoverage ? '    container: ' + NODE_IMAGE + '\n    env:\n      TAR_OPTIONS: --no-same-owner\n' : '',
    coverageTools: isolateCoverage ? COVERAGE_CACHE_TOOL : '',
    pushWorkBranches: pushWorkBranches(profiles, unchecked),
    // The switch also takes dev out of the night verify (cache-verify.yml) and of the pre-push hook: dev is not checked, main is.
    devVerified: unchecked ? '' : 'yes',
    nightDevNote: unchecked ? '' : ' and, once that run has ended, on `dev`',
    devPush: unchecked ? 'unjudged' : 'judged',
    ciDevSummary: unchecked
      ? 'a push starts nothing (land.unchecked: the full gate runs once, when main is prepared); a manual run checks the app without building images'
      : 'pushes and manual runs check the app without building images; the audit and the Sonar server are asked there as on main (the two gates a person\'s computer runs only when --gate names them)',
    planBranchProfiles: planBranchProfiles(profiles),
    lintSides: `[${scopes.join(', ')}]`,
    lcovShardsDir: lcovReport.split('/').slice(0, -1).concat('shards').join('/'),
    // The istanbul JSON a shard writes beside the lcov (STARCI_COVERAGE_SHARD=1): what the coverage job merges.
    shardCoverageReport: lcovReport.split('/').slice(0, -1).concat('coverage-final.json').join('/'),
    // The fast job's boot proof compiles every app root, which imports the root packages: the step that builds them precedes it.
    ciPackagesBuild: packagesBuildStep(libraries),
    ciBuildEnv: build.env,
    // An app without fe builds no front end, so its off build renders no fe step either.
    ciBuildSteps: off.build === undefined || build.steps === '' ? build.steps : ['      - name: build fe', `        run: ${offStep('build', off.build)}`].join('\n'),
    // The coverage judgement alone over the merged report: the fast and lint jobs already ran every other rule of the app check.
    ciCoverageProof: run('coverage', exampleCommand(source, 'npx starci app coverage verify ' + lcovReport)),
    // An app with an entity list also checks its entities against the schema its migrations build, in the build job (a runner with Docker).
    ciDatabaseDrift: (source?.files ?? []).includes(ENTITY_LIST.slice('be/'.length)) ? [
      '      - name: database migration checks',
      '        run: ' + exampleCommand(source, (off.build === undefined ? '' : modulesFirst) + 'npx starci app db drift'),
      '        env:',
      '          NODE_OPTIONS: ' + settings.nodeOptions,
    ].join('\n') : '',
    // The production audit is `starci app audit` (audit/cli.mts): it runs `npm audit --omit=dev --json` and judges the report against the time-boxed exceptions of .starcistacks/security/audit-exceptions.yaml (contexts/work/lane.md); CI and the pre-push parity run this one command.
    auditCommand: run('audit', `npx --no-install starci app audit${audit.omitDev ? ' --omit-dev' : ''} --level=${audit.level}`),
    sonarTokenSecret: sonar?.token ?? 'SONAR_TOKEN',
    sonarHostVar: sonar?.hostVar ?? 'SONAR_HOST_URL',
    // One lint job per side (the lint matrix): with Sonar each side writes its own report, uploaded as sonar-lint-<side> and merged by the sonar job.
    // The typed lint reads the generated code and the types the root packages and the fe packages declare (their dist), so all are built first, the way the root
    // lint script does, on every side of the matrix: a side that imports a package it finds unbuilt reads it as any.
    ciLintInputs: lintInputs,
    ciVerifyShards: verifyShards(scopes, off),
    // Every verify shard but lint (whose inputs step generates them) runs the app's codegen first, as ci.yml's jobs do before they read the fe: the generated
    // wire types are gitignored, so a fresh checkout has none, and the hfs family refuses their absence (FE_WIRE_GENERATED) and locked the release gate every night.
    ciVerifyCodegen: sideDeclared(app, 'fe') ? ['      - name: generate the wire types', "        if: ${{ !startsWith(matrix.args, '--gate lint') }}", '        run: ' + exampleCommand(source, 'npm run codegen --silent')].join('\n') : '',
    ciFormatRun: run('format', 'npx --no-install starci app check --gate format --env prod'),
    ciBootRun: 'npx --no-install starci app ci boot',
    ciTypecheckRun: run('types', 'npm run typecheck'),
    ciOxlintRun: run('oxlint', 'npx --no-install starci app check --gate oxlint --env prod'),
    ciTestRun: run('test', 'npm test -- --ci --forceExit --cacheDirectory .jest-cache --shard=${{ matrix.shard }}/' + String(settings.testShardTotal)),
    ciBuildBeRun: run('build', 'npm run build:be'),
    // A job whose whole gate is off is left out by its `if`: skipped, which the verdict expects, and the plan summary names it.
    offLint: idle.has('lint') ? ' && false' : '',
    offTest: idle.has('test') ? ' && false' : '',
    coverageIf: idle.has('coverage') ? '    if: ${{ false }}\n' : '',
    verdictJobs: ['fast', 'lint', 'test', 'coverage', 'build'].filter((job) => !idle.has(job)).join(' '),
    verdictIdle: ['lint', 'test', 'coverage'].filter((job) => idle.has(job)).map((job) => `\n          expect ${job} idle`).join(''),
    planGatesOff: Object.entries(off).map(([gate, reason]) => `\n          echo "gate ${gate}: off (declared: ${String(reason).replaceAll('"', "'").replaceAll('`', "'").replaceAll('$', '')})" >> "$GITHUB_STEP_SUMMARY"`).join(''),
    ciLintSteps: off.lint !== undefined ? ['      - name: lint', `        run: ${offStep('lint', off.lint)}`].join('\n') : ['      - name: build the lint inputs', `        run: ${lintInputs}`, ...(sonar ? [
      '      - name: lint with Sonar import',
      `        run: ${exampleCommand(source, 'npx --no-install starci app check --gate lint --side ' + side + ' --out reports/lint.' + side + '.sonar.json')}`,
      '        env:',
      `          NODE_OPTIONS: ${settings.nodeOptions}`,
      `      - uses: ${UPLOAD_ARTIFACT}`,
      // Inside an if: expression the matrix value is an argument of format(), never a nested ${{ }} (actionlint: a nested expression makes the condition always true).
      "        if: always() && hashFiles(format('reports/lint.{0}.sonar.json', matrix.side)) != ''",
      '        with:',
      `          name: sonar-lint-${side}`,
      `          path: reports/lint.${side}.sonar.json`,
    ] : [
      '      - name: lint',
      `        run: ${exampleCommand(source, 'npx --no-install starci app check --gate lint --side ' + side)}`,
      '        env:',
      `          NODE_OPTIONS: ${settings.nodeOptions}`,
    ])].join('\n'),
    codecovSteps: codecovSteps(lcovReport, codecov),
    verdictSonarNeed: sonar ? ', sonar' : '',
    verdictSonarCheck: sonar ? `\n          if [[ "$CHECKS" == true && ( "$FULL" == true || "$SONAR" == report || "$OUTSIDE" == true ) ]]; then expect sonar success; else expect sonar idle; fi` : '',
    sonarJob: sonarJob(sonar, lcovReport, lcovArtifact, nodeMajor, settings.timeoutSonar as string, scopes, libraries, runsOnVariables.ciRunsOn as string),
    lcovArtifact,
  };
}
