// ci-runner.mts - where the jobs of the managed workflows run: the `runs-on` value the managed templates render from `ci.runner` of
// .starcistacks/application-stacks.yaml (contexts/project/cicd.md "The runner"). Absent, the render is the GitHub-hosted image, as before.

// reason: the stack declaration is YAML parsed from disk; each field is read where the runner needs it
type Declaration = any;

/** Who runs the jobs: GitHub's hosted image, the app's own runner always, or the one the repository variable names at each run. */
export type RunnerUse = 'github' | 'self-hosted' | 'variable';

/** The declared runner: `use`, and the labels the app's own runner carries beside the ones every such runner must have. */
export interface CiRunner { use: RunnerUse; labels: readonly string[]; containerizedFrontend?: boolean; containerizedCoverage?: boolean }

/** The GitHub-hosted image every managed job runs on unless the app declares its own runner. */
export const HOSTED_RUNNER = 'ubuntu-latest';

/** The repository variable `use: variable` reads at each run: `self-hosted` moves the run to the app's own runner, anything else keeps the hosted image. */
export const RUNNER_VARIABLE = 'STARCI_CI_RUNNER';

/** The label an app's own runner carries when the declaration names none, so a job never lands on a runner registered for something else. */
export const DEFAULT_RUNNER_LABELS: readonly string[] = ['starci'];

/** The labels every own runner must have: the managed workflows are bash, Docker and linux/amd64 binaries, so a runner of another system never takes a job. */
const REQUIRED_LABELS: readonly string[] = ['self-hosted', 'linux', 'x64'];

/** A custom label: what GitHub accepts and what stands unquoted inside a JSON string of an Actions expression. */
const LABEL = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/u;

/** The hosted runner: the default, and what an unreadable declaration falls back to. */
export const GITHUB_RUNNER: CiRunner = { use: 'github', labels: DEFAULT_RUNNER_LABELS };

/**
 * The runner a declaration names (`ci.runner: {use, labels}`). Anything but `self-hosted` or `variable` is the hosted image, and so is every
 * declaration of a repository declared public (`ci.github.visibility: public`): its workflows run on GitHub-hosted runners only.
 */
export function declaredRunner(declaration: Declaration): CiRunner {
  const runner = declaration?.ci?.runner;
  const use: unknown = runner?.use;
  if ((use !== 'self-hosted' && use !== 'variable') || declaration?.ci?.github?.visibility === 'public') return GITHUB_RUNNER;
  const labels = Array.isArray(runner.labels) ? runner.labels.filter((label: unknown): label is string => typeof label === 'string' && LABEL.test(label) && !REQUIRED_LABELS.includes(label.toLowerCase())) : [];
  return { use, labels: labels.length ? [...new Set<string>(labels)] : DEFAULT_RUNNER_LABELS,
    ...(runner.containerizedFrontend === true ? { containerizedFrontend: true } : {}),
    ...(runner.containerizedCoverage === true ? { containerizedCoverage: true } : {}) };
}

/** Every label a job asks of the app's own runner: the required ones, then the declared ones. */
export const runnerLabels = (runner: CiRunner): string[] => [...REQUIRED_LABELS, ...runner.labels];

/**
 * The `runs-on` value of a managed job.
 *   github        `ubuntu-latest`, the text the templates always held
 *   self-hosted   `[self-hosted, linux, x64, <labels>]`
 *   variable      an expression: the same labels when the repository variable STARCI_CI_RUNNER is `self-hosted` at that run, else `ubuntu-latest`
 * `pullRequests` marks a workflow a pull request can start (ci.yml and the images.yml it calls): there the app's own runner takes the job only when
 * the event is not `pull_request`, so the code of a pull request (a fork's, the dependency bot's) never runs on a machine the owner keeps.
 */
export function runsOn(runner: CiRunner, { pullRequests = false }: { pullRequests?: boolean } = {}): string {
  if (runner.use === 'github') return HOSTED_RUNNER;
  const labels = runnerLabels(runner);
  const conditions = [...(runner.use === 'variable' ? [`vars.${RUNNER_VARIABLE} == 'self-hosted'`] : []), ...(pullRequests ? ["github.event_name != 'pull_request'"] : [])];
  if (!conditions.length) return `[${labels.join(', ')}]`;
  return `\${{ ${conditions.join(' && ')} && fromJSON('${JSON.stringify(labels)}') || '${HOSTED_RUNNER}' }}`;
}

/** Select the npm archive on the actual runner. A pull request can run on GitHub even in a self-hosted repository. */
export const NPM_CACHE = "${{ runner.environment == 'github-hosted' && 'npm' || '' }}";

/** The template variables of the managed workflows: `ciRunsOn` for a workflow a pull request can start, `ciRunsOnTrusted` for one it cannot. */
export const runnerVariables = (runner: CiRunner): Record<string, string> => ({ ciNpmCache: NPM_CACHE, ciRunsOn: runsOn(runner, { pullRequests: true }), ciRunsOnTrusted: runsOn(runner) });
