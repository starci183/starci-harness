// distribution-checks.mts - the distribution step of `starci app check` (`dist-check-failed`, contexts/release/target/distribution.yaml):
// an app may carry a self-hosted distribution at its root, `charts/<chart>/` (Helm 3), `deploy/k3s/*.sh` (the install script) and `terraform/` (a root module is any folder
// that tracks .tf files). It runs inside the `checks` step, beside the project checks (cache/project-checks.mts), wherever the hfs gate runs, and only when the app tracks one of them:
//   chart       `helm lint <chart>` and `helm template <chart> | kubeconform -strict` (the render goes to a temp file, since the governed port has no stdin), once per
//               values file directly in `charts/<chart>/ci/` (chart-testing's convention) and once per k3s unit of the declaration that installs the chart, with the
//               value files of its `deploy.k3s.values` in their order, as the deploy installs it; with neither, once with its defaults. A chart whose Chart.yaml
//               declares dependencies is judged in a temporary copy of the tracked charts/ tree (so a `file://../<x>` sibling resolves and the working tree is
//               never written): `helm dependency build` fills its charts/ from the tracked Chart.lock (the pinned versions; the fetched charts/*.tgz are
//               untracked by convention), then lint and template run on the copy. A failed fetch is HFS_DIST_DEPS_FAILED, told apart as offline (the
//               network or the registry did not answer: a warning on a dev machine, an error in CI, like a missing tool) or a broken lock (out of sync with
//               Chart.yaml, a version or chart the repository does not serve: always an error), and the chart is not linted then;
//   terraform   per root module, `terraform fmt -check`, then `terraform init -backend=false` and `terraform validate`;
//   shell       `shellcheck` over every tracked `deploy/k3s/*.sh`;
//   drift       the images and the env var names the rendered chart uses are a subset of what `.starcistacks/application-stacks.yaml` and the key rosters of its
//               units (`.starcistacks/<env>/<stack>/runtime/env/KEYS.md` of every declared unit: dev, k3s and Swarm alike) declare (the contract: "map them,
//               never invent new names"); an image is declared by a component's `image:`, a `deploy.images` entry (its published name) or `images.jobs`.
// A tool missing from the machine is HFS_DIST_TOOL_MISSING naming the install command: a warning on a dev machine (CI judges it), an error in CI (CI or GITHUB_ACTIONS set),
// where an unrun check would be a green nobody earned. A tool that exits non-zero is HFS_DIST_CHECK_FAILED with its exit and last lines; a name or an image outside the
// declarations is HFS_DIST_DRIFT. An app without a distribution runs none of it.
//
// A green verdict is kept in the store of this machine (machine-store.mts), one per chart, per terraform root and for the install scripts, keyed on the digest of this code
// (judge-digest.mts), the version the tool prints and the content of every file it reads (distribution-inputs.mts). A red one is not kept, and nothing is in CI. What a tool
// fetches is in the key only through the lock or digest that pins it; a part that fetches something unpinned runs every time and its line says why. For a chart the
// record holds what helm rendered: the drift is computed from it on every run (it reads the declarations). kubeconform takes its schemas from one commit (KUBERNETES_SCHEMAS),
// never from a branch, so its green verdict over one render is kept too, and a schema published overnight turns no check red.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { childrenInTurn } from '../runtime/scripts/api/node/run-node.mjs';
import { chartInputs, shellInputs, terraformConfigDigest, terraformInputs, type DistInputs } from './distribution-inputs.mjs';
import { combineHashes, hashText } from './hash.mjs';
import { judgeDigest } from './judge-digest.mjs';
import type { MachineStore } from './machine-store.mjs';
import type { CheckFinding } from '../runtime/scripts/hfs/check.mjs';
import type { CommandRun } from './steps.mjs';
import { isUnitId } from '../runtime/scripts/lib/stack-units.mjs';

/**
 * Where kubeconform reads the Kubernetes schemas: its own default, at one commit of the schema repository instead of its moving branch. Raising the commit is a change of this
 * code, which judges every render again.
 */
export const KUBERNETES_SCHEMAS = 'https://raw.githubusercontent.com/yannh/kubernetes-json-schema/d1c4696e4196b30341bd6831f1eaead0585ce936/{{ .NormalizedKubernetesVersion }}-standalone{{ .StrictSuffix }}/{{ .ResourceKind }}{{ .KindSuffix }}.json';

/** The findings of the family. */
export const DIST_TOOL_MISSING = 'HFS_DIST_TOOL_MISSING';
export const DIST_CHECK_FAILED = 'HFS_DIST_CHECK_FAILED';
export const DIST_DRIFT = 'HFS_DIST_DRIFT';
export const DIST_DEPS_FAILED = 'HFS_DIST_DEPS_FAILED';
/** The most lines of a red tool's output its finding carries. */
const TAIL_LINES = 20;
const APPLICATION_STACKS = '.starcistacks/application-stacks.yaml';
/** The key roster of a unit (`<env>/<stack>`): what its README and KEYS.md list for the deploy. */
const KEYS_OF = (unit: string): string => `.starcistacks/${unit}/runtime/env/KEYS.md`;
const ROSTERS = '.starcistacks/<env>/<stack>/runtime/env/KEYS.md';
const IMAGE_NAME = /^[a-z][a-z0-9-]*$/u;

/** The tools the family runs. */
export type DistTool = 'helm' | 'kubeconform' | 'terraform' | 'shellcheck';

/** The command that installs one tool, per host platform (named in the warning of a missing tool). */
export function installCommand(tool: DistTool, platform: NodeJS.Platform): string {
  const windows: Record<DistTool, string> = { helm: 'winget install Helm.Helm', kubeconform: 'scoop install kubeconform', terraform: 'winget install Hashicorp.Terraform', shellcheck: 'winget install koalaman.shellcheck' };
  const mac: Record<DistTool, string> = { helm: 'brew install helm', kubeconform: 'brew install kubeconform', terraform: 'brew install hashicorp/tap/terraform', shellcheck: 'brew install shellcheck' };
  const linux: Record<DistTool, string> = { helm: 'sudo snap install helm --classic', kubeconform: 'go install github.com/yannh/kubeconform/cmd/kubeconform@latest', terraform: 'sudo snap install terraform --classic', shellcheck: 'sudo apt-get install -y shellcheck' };
  return (platform === 'win32' ? windows : platform === 'darwin' ? mac : linux)[tool];
}

/** True when a CI runner runs the check (an unrun tool is then an error). */
export const inCi = (env: NodeJS.ProcessEnv): boolean => ((env['CI'] ?? '') !== '' && env['CI'] !== 'false') || env['GITHUB_ACTIONS'] === 'true';

/** The default `which`: the executable on PATH (with the PATHEXT of Windows), or null. */
export function onPath(tool: string, env: NodeJS.ProcessEnv): string | null {
  const dirs = (env['PATH'] ?? env['Path'] ?? '').split(path.delimiter).filter((dir) => dir !== '');
  const extensions = process.platform === 'win32' ? ['', ...(env['PATHEXT'] ?? '.EXE;.CMD;.BAT').split(';').filter((ext) => ext !== '')] : [''];
  for (const dir of dirs) for (const ext of extensions) {
    const file = path.join(dir, `${tool}${ext}`);
    try { if (fs.statSync(file).isFile()) return file; } catch { /* not here */ }
  }
  return null;
}

/** What the family finds in the tracked tree: the chart folders, the terraform root modules and the install scripts. */
export interface Distribution { readonly charts: readonly string[]; readonly modules: readonly string[]; readonly scripts: readonly string[] }

/** The distribution of the tracked paths `tracked` (app-relative posix): a chart is a folder `charts/<x>/` with a Chart.yaml, a module a folder tracking a .tf file. */
export function distributionOf(tracked: readonly string[]): Distribution {
  const charts = new Set<string>();
  const modules = new Set<string>();
  const scripts: string[] = [];
  for (const file of tracked) {
    const chart = /^(charts\/[^/]+)\/Chart\.yaml$/u.exec(file);
    if (chart !== null) charts.add(chart[1] as string);
    if (/^terraform\/(?:.+\/)?[^/]+\.tf$/u.test(file)) modules.add(file.slice(0, file.lastIndexOf('/')));
    if (/^deploy\/k3s\/[^/]+\.sh$/u.test(file)) scripts.push(file);
  }
  return { charts: [...charts].sort(), modules: [...modules].sort(), scripts: scripts.sort() };
}

/** True when a chart's Chart.yaml (its text) declares dependencies, which `helm dependency build` must fetch before the chart can be linted or rendered. */
export function declaresDependencies(chartYaml: string): boolean {
  let parsed: unknown;
  try { parsed = parseYaml(chartYaml); } catch { return false; }
  const dependencies = mappingOf(parsed)['dependencies'];
  return Array.isArray(dependencies) && dependencies.length > 0;
}

/** What a failed `helm dependency build` printed means: the network or a registry did not answer (`offline`), or the lock cannot be built (`lock`). */
export function dependencyFailureOf(output: string): 'offline' | 'lock' {
  return /dial tcp|no such host|i\/o timeout|connection refused|actively refused|network is unreachable|proxyconnect|tls handshake timeout|temporary failure in name resolution|context deadline exceeded|could not resolve host|connection reset/iu.test(output) ? 'offline' : 'lock';
}

/** The last TAIL_LINES non-empty lines of an output, joined. */
const tailOf = (text: string): string => text.split(/\r?\n/u).map((line) => line.trimEnd()).filter((line) => line.trim() !== '').slice(-TAIL_LINES).join('\n');

/** The names of the env vars and the images a rendered chart (multi-document YAML) hands its containers. */
export function renderedUse(rendered: string): { env: Set<string>; images: Set<string> } {
  const env = new Set<string>();
  const images = new Set<string>();
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) { for (const item of node) visit(item); return; }
    if (node === null || typeof node !== 'object') return;
    const record = node as Record<string, unknown>;
    for (const key of ['containers', 'initContainers']) {
      const list = record[key];
      if (!Array.isArray(list)) continue;
      for (const container of list as Record<string, unknown>[]) {
        if (typeof container?.['image'] === 'string') images.add(container['image']);
        if (Array.isArray(container?.['env'])) for (const entry of container['env'] as Record<string, unknown>[]) if (typeof entry?.['name'] === 'string') env.add(entry['name']);
      }
    }
    for (const value of Object.values(record)) visit(value);
  };
  for (const document of rendered.split(/^---\s*$/mu)) {
    let parsed: unknown;
    try { parsed = parseYaml(document); } catch { continue; }
    visit(parsed);
  }
  return { env, images };
}

/** The repository name of an image reference: the last path segment, without tag or digest. */
export const imageName = (reference: string): string => (reference.split('@')[0] ?? '').replace(/:[^/:]*$/u, '').split('/').at(-1) ?? reference;

/** The parsed stack declaration, or null when it does not parse (the regex readers below still read its text). */
// reason: parsed YAML; every field below is checked before it is read
const parsedStacks = (stacks: string): any => { try { return parseYaml(stacks); } catch { return null; } };
const mappingOf = (value: unknown): Record<string, unknown> => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {});

/** The key rosters the drift reads: the KEYS.md path of every unit the declaration names (dev, k3s and Swarm alike), sorted; a key that is no unit id is skipped. */
export function rosterFiles(stacks: string): string[] {
  return Object.keys(mappingOf(parsedStacks(stacks)?.environments)).filter(isUnitId).sort().map(KEYS_OF);
}

/** One render of a chart: the name its lines and findings carry and the value files (paths from the root) it takes, in order. */
interface ChartRender { readonly name: string; readonly values: readonly string[] }

/** The renders of `chart`: one per values file directly in its ci/ folder, one per k3s unit that installs it with the values that unit declares; its defaults when it has neither. */
export function chartRenders(chart: string, tracked: readonly string[], stacks: string): ChartRender[] {
  const ci = tracked.filter((file) => file.startsWith(`${chart}/ci/`) && /^[^/]+\.ya?ml$/u.test(file.slice(chart.length + 4))).map((file) => ({ name: path.posix.basename(file), values: [file] }));
  const units = Object.entries(mappingOf(parsedStacks(stacks)?.environments)).sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([unit, environment]) => {
    const k3s = mappingOf(mappingOf(mappingOf(environment)['deploy'])['k3s']);
    const values = Array.isArray(k3s['values']) ? k3s['values'].filter((file): file is string => typeof file === 'string') : [];
    return isUnitId(unit) && k3s['chart'] === chart ? [{ name: unit, values: values.map((file) => `.starcistacks/${unit}/${file}`) }] : [];
  });
  return ci.length + units.length === 0 ? [{ name: '', values: [] }] : [...ci, ...units];
}

/** The env var names the declarations hold: every upper-case name of application-stacks.yaml and of the key rosters of its environments (joined in `keys`). */
export function declaredNames(stacks: string, keys: string): Set<string> {
  const names = new Set<string>();
  for (const match of `${stacks}\n${keys}`.matchAll(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*\b/gu)) if (match[0].length >= 3) names.add(match[0]);
  return names;
}

/**
 * The image names application-stacks.yaml declares, by repository name: a component's `image: <registry>/<name>:<tag>@<digest>`, the name every `deploy.images`
 * entry publishes (its `image`, else its app) and every job image of `images.jobs`: the images the release builds and pushes.
 */
export function declaredImages(stacks: string): Set<string> {
  const images = new Set<string>();
  for (const match of stacks.matchAll(/^\s*image:\s*["']?([^"'\s{]+)/gmu)) images.add(imageName(match[1] as string));
  const doc = parsedStacks(stacks);
  for (const environment of Object.values(mappingOf(doc?.environments))) {
    for (const entry of Object.values(mappingOf(mappingOf(mappingOf(environment)['deploy'])['images']))) {
      const image = mappingOf(entry);
      const name = typeof image['image'] === 'string' ? image['image'] : image['app'];
      if (typeof name === 'string' && IMAGE_NAME.test(name)) images.add(name);
    }
  }
  const jobs = mappingOf(doc?.images)['jobs'];
  if (Array.isArray(jobs)) for (const name of jobs) if (typeof name === 'string' && IMAGE_NAME.test(name)) images.add(name);
  return images;
}

/** The drift of one rendered chart (`label` names the render when a chart has several): each env var name and each image outside the declarations (a `NAME_FILE` is the file form of a declared NAME). */
export function driftOf({ chart, label = chart, rendered, stacks, keys }: { chart: string; label?: string; rendered: string; stacks: string; keys: string }): CheckFinding[] {
  const use = renderedUse(rendered);
  const names = declaredNames(stacks, keys);
  const images = declaredImages(stacks);
  const findings: CheckFinding[] = [];
  for (const name of [...use.env].sort()) {
    if (names.has(name) || (name.endsWith('_FILE') && names.has(name.slice(0, -5)))) continue;
    findings.push({ code: DIST_DRIFT, level: 'error', path: chart, message: `${label} renders the env var ${name}, which neither ${APPLICATION_STACKS} nor the key roster of one of its environments (${ROSTERS}) declares: map the chart to the declared names, or declare it there first (\`dist-check-failed\`, contexts/release/target/distribution.yaml)` });
  }
  if (images.size > 0) for (const image of [...use.images].sort()) {
    if (images.has(imageName(image))) continue;
    findings.push({ code: DIST_DRIFT, level: 'error', path: chart, message: `${label} renders the image ${image}, whose name ${imageName(image)} is no image ${APPLICATION_STACKS} declares (a component, a deploy image or a job image: ${[...images].sort().join(', ')}): ship the images the stack declares (\`dist-check-failed\`)` });
  }
  return findings;
}

/** The kind of the family's entries in the machine store. */
export const DIST_STORE = 'distribution';

/** The ports the family needs: the governed run, the host's PATH and the files the drift reads. */
export interface DistributionPorts {
  readonly repoRoot: string; readonly tracked: readonly string[]; readonly run: CommandRun; readonly env: NodeJS.ProcessEnv; readonly which?: (tool: string, env: NodeJS.ProcessEnv) => string | null; readonly platform?: NodeJS.Platform;
  /** The store the green verdicts are kept in; without one nothing is reused or kept. It is never read in CI. */
  readonly store?: MachineStore | undefined;
  /** `--fresh`: kept verdicts are not read (they are written again). */
  readonly fresh?: boolean | undefined;
}

/** Runs the family: its findings and one line per check. An app that tracks no distribution gets none of either. */
export async function runDistributionChecks(ports: DistributionPorts): Promise<{ findings: CheckFinding[]; lines: string[] }> {
  const { repoRoot, run, env } = ports;
  const found = distributionOf(ports.tracked);
  const findings: CheckFinding[] = [];
  const lines: string[] = [];
  if (found.charts.length + found.modules.length + found.scripts.length === 0) return { findings, lines };
  const which = ports.which ?? onPath;
  const ci = inCi(env);
  const missing = new Set<DistTool>();
  /** True when `tool` is on this machine; a missing one is reported once. */
  const have = (tool: DistTool, why: string, file: string): boolean => {
    if (which(tool, env) !== null) return true;
    if (!missing.has(tool)) {
      missing.add(tool);
      findings.push({ code: DIST_TOOL_MISSING, level: ci ? 'error' : 'warning', path: file, message: `${tool} is not installed here, so ${why} was not run${ci ? ' (in CI an unrun distribution check is an error: install it in the job)' : '; CI runs it'}. Install it: ${installCommand(tool, ports.platform ?? process.platform)}` });
    }
    lines.push(`  distribution ${why}: not run, ${tool} is not installed`);
    return false;
  };
  /** One tool command: green on exit 0, HFS_DIST_CHECK_FAILED with the exit and the last lines otherwise; the result, for a caller that reads stdout. */
  const children = childrenInTurn();
  const exec = async (label: string, cwd: string, argv: readonly string[], file: string, kind: 'build' | 'install' = 'build') => {
    const result = await children.of(() => run({ kind, label: `app check distribution ${label}`, cwd, argv, env }));
    if (result === undefined) return { green: false, stdout: '' };
    const exit = result.error === undefined ? `exit ${String(result.status)}` : result.error.message;
    const green = result.status === 0 && result.error === undefined;
    if (green) lines.push(`  distribution ${label}: green`);
    else {
      const output = tailOf(`${result.stdout}\n${result.stderr}`);
      findings.push({ code: DIST_CHECK_FAILED, level: 'error', path: file, message: `${argv.join(' ')} failed (${exit}) in ${path.relative(repoRoot, cwd) || '.'}${output === '' ? '' : `\n${output}`}` });
      lines.push(`  distribution ${label}: red (${exit})`);
    }
    return { green, stdout: result.stdout };
  };
  const read = (file: string): string => { try { return fs.readFileSync(path.join(repoRoot, file), 'utf8'); } catch { return ''; } };
  const stacks = read(APPLICATION_STACKS);
  const keys = rosterFiles(stacks).map(read).join('\n');

  const store = ci ? undefined : ports.store;
  let judge: string | null | undefined;
  const versions = new Map<DistTool, Promise<string | null>>();
  /** The first line the tool prints of itself; null when it does not say. */
  const versionOf = (tool: DistTool): Promise<string | null> => {
    let known = versions.get(tool);
    if (known === undefined) {
      const argv = tool === 'helm' ? ['helm', 'version', '--short'] : tool === 'shellcheck' ? ['shellcheck', '--version'] : tool === 'kubeconform' ? ['kubeconform', '-v'] : [tool, 'version'];
      known = children.of(() => run({ kind: 'build', label: `app check distribution ${tool} version`, cwd: repoRoot, argv, env })).then((result) => {
        if (result === undefined || result.status !== 0 || result.error !== undefined) return null;
        // shellcheck names itself on the first line and its version on the second
        const lines = result.stdout.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
        const line = tool === 'shellcheck' ? lines.find((entry) => entry.startsWith('version:')) : lines[0];
        // a kubeconform built from source calls itself `development`, which names no version
        return line === undefined || line === 'development' ? null : line;
      });
      versions.set(tool, known);
    }
    return known;
  };
  /** The key of a part and how to tell that nothing it read moved while it ran; null when it is not to be kept, which the line says. */
  const keyOf = async (part: string, tool: DistTool, inputs: () => DistInputs, extra: Readonly<Record<string, string>>): Promise<{ key: string; same(): boolean } | null> => {
    if (store === undefined) return null;
    const first = inputs();
    if ('reason' in first) { lines.push(`  distribution ${part}: runs every time, ${first.reason}`); return null; }
    judge ??= judgeDigest(repoRoot, [new URL('./distribution-checks.mjs', import.meta.url)]);
    const version = await versionOf(tool);
    if (judge === null || version === null) { lines.push(`  distribution ${part}: runs every time, ${judge === null ? 'the code that judges could not be read' : `${tool} did not say its version`}`); return null; }
    const made = (files: Readonly<Record<string, string>>): string => combineHashes({ ...Object.fromEntries(Object.entries(files).map(([file, hash]) => [`file:${file}`, hash])), ...extra, '#part': part, '#judge': judge as string, '#tool': version, '#platform': `${process.platform}-${process.arch}` });
    const key = made(first.files);
    return { key, same: () => { const now = inputs(); return 'files' in now && made(now.files) === key; } };
  };
  const held = (key: string | undefined): Record<string, unknown> | undefined => {
    const value = key === undefined || ports.fresh === true ? undefined : store?.read(DIST_STORE, key);
    return value !== null && typeof value === 'object' ? value as Record<string, unknown> : undefined;
  };

  /**
   * The folder a chart is judged from: the chart itself when it declares no dependencies, else a temporary copy of the tracked charts/ tree whose chart
   * `helm dependency build` filled from its Chart.lock (null when that failed: HFS_DIST_DEPS_FAILED, offline or a broken lock).
   */
  const judgedChart = async (chart: string, scratch: string): Promise<string | null> => {
    if (!declaresDependencies(read(`${chart}/Chart.yaml`))) return chart;
    const copy = path.join(scratch, 'tree');
    for (const file of ports.tracked.filter((tracked) => tracked.startsWith('charts/'))) {
      const target = path.join(copy, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      try { fs.copyFileSync(path.join(repoRoot, file), target); } catch { /* a tracked file deleted in the working tree is not copied */ }
    }
    const folder = path.join(copy, chart);
    const label = `helm dependency build ${chart}`;
    const result = await children.of(() => run({ kind: 'install', label: `app check distribution ${label}`, cwd: folder, argv: ['helm', 'dependency', 'build', '.'], env }));
    if (result === undefined) return null;
    if (result.status === 0 && result.error === undefined) { lines.push(`  distribution ${label}: green`); return folder; }
    const exit = result.error === undefined ? `exit ${String(result.status)}` : result.error.message;
    const output = tailOf(`${result.stdout}\n${result.stderr}`);
    const offline = dependencyFailureOf(`${output}\n${exit}`) === 'offline';
    const lock = ports.tracked.includes(`${chart}/Chart.lock`) ? `${chart}/Chart.lock` : `${chart}/Chart.yaml (no Chart.lock is tracked)`;
    findings.push({
      code: DIST_DEPS_FAILED, level: offline && !ci ? 'warning' : 'error', path: chart,
      message: offline
        ? `helm dependency build of ${chart} could not reach a chart repository (${exit}), so the chart was not linted or rendered${ci ? ' (in CI an unrun distribution check is an error: give the job network access to the repositories of Chart.lock)' : '; CI runs it'}${output === '' ? '' : `\n${output}`}`
        : `helm dependency build of ${chart} failed (${exit}): the dependencies of ${lock} cannot be built. Run \`helm dependency update ${chart}\` and commit its Chart.lock when it is out of sync with Chart.yaml, or pin a version the repository serves${output === '' ? '' : `\n${output}`}`,
    });
    lines.push(`  distribution ${label}: ${offline ? 'not run, offline' : `red (${exit})`}`);
    return null;
  };

  /** kubeconform and the drift over one render. */
  const judgeRender = async (chart: string, label: string, manifestText: string): Promise<void> => {
    const schema = have('kubeconform', `the schema check of ${label}`, chart)
      ? { kept: await keyOf(`kubeconform ${label}`, 'kubeconform', () => ({ files: { 'rendered.yaml': hashText(manifestText) } }), {}) }
      : null;
    if (schema !== null && held(schema.kept?.key)?.['green'] === true) lines.push(`  distribution kubeconform ${label}: green (reused)`);
    else if (schema !== null) {
      const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-dist-'));
      const manifest = path.join(folder, 'rendered.yaml');
      try {
        fs.writeFileSync(manifest, manifestText);
        const judged = await exec(`kubeconform ${label}`, repoRoot, ['kubeconform', '-strict', '-ignore-missing-schemas', '-schema-location', KUBERNETES_SCHEMAS, '-summary', manifest], chart);
        if (judged.green && schema.kept !== null) store?.write(DIST_STORE, schema.kept.key, { green: true });
      } finally { fs.rmSync(folder, { recursive: true, force: true }); }
    }
    if (stacks === '') lines.push(`  distribution drift ${label}: not judged, ${APPLICATION_STACKS} is missing`);
    else {
      const drift = driftOf({ chart, label, rendered: manifestText, stacks, keys });
      findings.push(...drift);
      lines.push(`  distribution drift ${label}: ${drift.length === 0 ? 'green' : `red (${drift.length})`}`);
    }
  };

  for (const chart of found.charts) {
    if (!have('helm', `helm lint and helm template of ${chart}`, chart)) continue;
    const renders = chartRenders(chart, ports.tracked, stacks);
    const labelOf = (name: string): string => `${chart}${name === '' ? '' : ` (${name})`}`;
    const kept = await keyOf(chart, 'helm', () => chartInputs(repoRoot, chart, ports.tracked, renders.flatMap((render) => render.values)), { '#renders': JSON.stringify(renders) });
    const record = held(kept?.key)?.['renders'];
    if (Array.isArray(record) && record.length === renders.length && record.every((entry) => typeof entry === 'string')) {
      for (const [at, { name }] of renders.entries()) {
        lines.push(`  distribution helm lint ${labelOf(name)}: green (reused)`, `  distribution helm template ${labelOf(name)}: green (reused)`);
        await judgeRender(chart, labelOf(name), record[at] as string);
      }
      continue;
    }
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-chart-'));
    try {
      const judged = await judgedChart(chart, scratch);
      if (judged === null) continue;
      const manifests: string[] = [];
      for (const { name, values } of renders) {
        const flags = values.flatMap((file) => ['-f', judged === chart ? file : path.join(repoRoot, file)]);
        const label = labelOf(name);
        const linted = await exec(`helm lint ${label}`, repoRoot, ['helm', 'lint', judged, ...flags], chart);
        const rendered = await exec(`helm template ${label}`, repoRoot, ['helm', 'template', 'release', judged, ...flags], chart);
        if (!rendered.green) continue;
        if (linted.green) manifests.push(rendered.stdout);
        await judgeRender(chart, label, rendered.stdout);
      }
      if (kept !== null && manifests.length === renders.length && kept.same()) store?.write(DIST_STORE, kept.key, { renders: manifests });
    } finally { fs.rmSync(scratch, { recursive: true, force: true }); }
  }

  for (const module of found.modules) {
    if (!have('terraform', `terraform fmt and validate of ${module}`, module)) continue;
    const cwd = path.join(repoRoot, module);
    const lock = `${module}/.terraform.lock.hcl`;
    const kept = await keyOf(module, 'terraform', () => terraformInputs(repoRoot), { '#config': terraformConfigDigest(env) });
    if (held(kept?.key)?.['green'] === true) {
      lines.push(...['fmt', 'init', 'validate'].map((verb) => `  distribution terraform ${verb} ${module}: green (reused)`));
      continue;
    }
    const format = await exec(`terraform fmt ${module}`, cwd, ['terraform', 'fmt', '-check', '-diff', '-no-color'], module);
    const init = await exec(`terraform init ${module}`, cwd, ['terraform', 'init', '-backend=false', '-input=false', '-no-color'], module, 'install');
    const validated = init.green ? await exec(`terraform validate ${module}`, cwd, ['terraform', 'validate', '-no-color'], module) : { green: false };
    if (kept === null || !format.green || !init.green || !validated.green) continue;
    // Providers are pinned by the tracked lock alone: an init that wrote or changed it resolved something nothing had pinned.
    if (!kept.same() || (fs.existsSync(path.join(repoRoot, lock)) && !ports.tracked.includes(lock))) lines.push(`  distribution ${module}: not kept, terraform init resolved providers that no tracked .terraform.lock.hcl pins`);
    else store?.write(DIST_STORE, kept.key, { green: true });
  }

  if (found.scripts.length > 0 && have('shellcheck', `shellcheck of ${found.scripts.join(', ')}`, found.scripts[0] as string)) {
    const kept = await keyOf('deploy/k3s', 'shellcheck', () => shellInputs(repoRoot, found.scripts, ports.tracked, env), { '#scripts': found.scripts.join('\0'), '#options': env['SHELLCHECK_OPTS'] ?? '' });
    if (held(kept?.key)?.['green'] === true) lines.push('  distribution shellcheck deploy/k3s: green (reused)');
    else {
      const checked = await exec('shellcheck deploy/k3s', repoRoot, ['shellcheck', '-x', ...found.scripts], found.scripts[0] as string);
      if (kept !== null && checked.green && kept.same()) store?.write(DIST_STORE, kept.key, { green: true });
    }
  }
  children.end();
  return { findings, lines };
}
