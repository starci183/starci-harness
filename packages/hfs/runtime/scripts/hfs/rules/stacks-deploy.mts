// stacks-deploy.mts - `stacks-deploy-config-invalid`: `environments.<env>/<stack>.deploy` in .starcistacks/application-stacks.yaml is coherent.
// The block is judged by the same `normalizeDeploy` the `starci app stack` verbs use (scripts/hfs/stack-deploy-config.mts), against a
// probe of the real tree: the files below .starcistacks/<env>/<stack>/, the services of the first composeFiles entry and the sealed members.
// One finding per problem; an environment without a deploy block is not a finding.
import fs from 'node:fs';
import { isSealedName, memberOfName } from '../../lib/sealed-member.mjs';
import path from 'node:path';
import { isPlainObject as plain } from '../../../engine/plain-object.mjs';
import { findStackDeclaration, readDeclaration, STACK_ROOT } from '../../lib/stack-declaration.mjs';
import { normalizeDeploy, pendingOf, SEALED_MEMBER_PENDING } from '../stack-deploy-config.mjs';
import { devRegistryHost, imageChartsBlock, imageChecksBlock, imageJobsBlock, imagesRegistryBlock, normalizeImageCharts, normalizeImageChecks, normalizeImageJobs, normalizeImagesRegistry, type ImagesRegistry } from '../stack-images-registry.mjs';
import { found, readJson } from './read.mjs';
import type { Parsed, Repo } from './rule-types.mjs';
import { UNIT_ID } from '../../lib/stack-units.mjs';

const DECLARATION = `${STACK_ROOT}/application-stacks.yaml`;
/** An environments key judged here: a unit id `<env>/<stack>` (a key that is no unit id is the one-level layout, refused by the shape rule). */
const ENV_NAME = UNIT_ID;
const mapping = (value: Parsed) => (plain(value) ? value : {});

/** Service names of the first composeFiles entry; an unreadable stack source means unknown services (empty set). */
function stackServices(envDir: Parsed, spec: Parsed) {
  const relative = Array.isArray(spec.composeFiles) ? spec.composeFiles[0] : undefined;
  if (typeof relative !== 'string' || path.isAbsolute(relative) || relative.split(/[\\/]/).includes('..')) return new Set<string>();
  const { doc } = readDeclaration(path.join(envDir, relative));
  return new Set<string>(Object.keys(mapping(doc?.services)));
}

function sealedMembers(envDir: Parsed) {
  try {
    return new Set<string>(fs.readdirSync(path.join(envDir, 'secrets')).filter(isSealedName).map(memberOfName));
  } catch { return new Set<string>(); }
}

function probeOf(envDir: Parsed, spec: Parsed) {
  return { exists: (relative: string) => fs.existsSync(path.join(envDir, relative)), services: stackServices(envDir, spec), members: sealedMembers(envDir) };
}

/** The shell scripts below the environment directory (node_modules aside), as absolute paths. */
function shellScripts(directory: string): Parsed {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry): Parsed => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : shellScripts(file);
    return entry.name.endsWith('.sh') ? [file] : [];
  });
}

/** A shell script with CRLF line endings fails inside the container (`set: Illegal option -`): one finding per such file. */
function lineEndingFindings({ repoRoot, envDir, environment }: { repoRoot: string; envDir: Parsed; environment: Parsed }) {
  if (!fs.existsSync(envDir)) return [];
  const crlf = String.fromCodePoint(13, 10);
  return shellScripts(envDir).filter((file: string) => fs.readFileSync(file, 'utf8').includes(crlf)).map((file: string) => found(
    'STACKS_DEPLOY_CONFIG_INVALID',
    path.relative(repoRoot, file).split(path.sep).join('/'),
    `environments.${environment}: this shell script has CRLF line endings and fails in the container; commit it with LF (.gitattributes: *.sh text eol=lf) and save it again`,
  ));
}

/**
 * The report-only findings of the grant sources that wait for their member (STACKS_SEALED_MEMBER_PENDING, a warning): a deploy grant source declared
 * `required: false` and every shared-service opt-in not marked required, whose member the environment has not sealed yet. The render leaves them out.
 */
function pendingFindings(environment: string, grants: Parsed[], spec: Parsed, members: Set<string>) {
  const optIns = Object.values<Parsed>(mapping(spec.services)).flatMap((entry) => {
    if (!plain(entry) || entry.required === true || typeof entry.member !== 'string') return [];
    const consumers: string[] = Array.isArray(entry.consumers) ? entry.consumers.map(String) : Object.keys(mapping(spec.deploy?.images));
    return consumers.map((service) => ({ service, from: [{ member: String(entry.member), keys: [String(entry.key ?? 'its key')], optional: true as const }] }));
  });
  return pendingOf([...grants, ...optIns], members).pending.map((source) => {
    const keys = source.keys?.join(', ') ?? 'the keys';
    const message = `environments.${environment}: ${source.service} is granted ${keys} of the sealed member ${source.member}, which is not sealed yet; it renders without them until starci app secret set --env ${environment} ${source.member} seals it (report only)`;
    return { ...found(SEALED_MEMBER_PENDING, DECLARATION, message), level: 'warning' };
  });
}

function environmentFindings({ repoRoot, project, environment, spec, imagesRegistry }: { repoRoot: string; project: Parsed; environment: Parsed; spec: Parsed; imagesRegistry: ImagesRegistry | null }) {
  const envDir = path.join(repoRoot, STACK_ROOT, environment);
  const probe = { ...probeOf(envDir, spec), repoExists: (relative: string) => fs.existsSync(path.join(repoRoot, relative)) };
  const k3s = spec.runtime === 'k3s';
  // runtime k3s and deploy.kind k3s go together (contexts/release/target/k3s-declare.yaml): one without the other is a finding, and the block is then judged as the runtime says.
  const kindMismatch = k3s !== (spec.deploy?.kind === 'k3s') ? [found('STACKS_K3S_KIND_MISMATCH', DECLARATION, `environments.${environment}: runtime ${spec.runtime} and deploy.kind ${spec.deploy?.kind ?? 'swarm'} must agree: a k3s environment declares both runtime: k3s and deploy.kind: k3s`)] : [];
  const { config, problems } = normalizeDeploy(spec.deploy, { project, probe, imagesRegistry });
  return [...problems.map((problem: Parsed) => found(
    problem.code ?? 'STACKS_DEPLOY_CONFIG_INVALID',
    DECLARATION,
    `environments.${environment}.${problem.at}: ${problem.message}`,
  )), ...kindMismatch, ...pendingFindings(environment, config?.secrets.grants ?? [], spec, probe.members), ...lineEndingFindings({ repoRoot, envDir, environment })];
}

/** Only docker-swarm and k3s environments that declare a deploy block are judged. */
function judged([environment, spec]: Parsed) {
  return ENV_NAME.test(environment) && plain(spec) && (spec.runtime === 'docker-swarm' || spec.runtime === 'k3s') && spec.deploy !== undefined;
}

/** The findings of the top-level `images.registry` (STACKS_IMAGES_REGISTRY_INVALID), and its normalised form for the environments. */
function registryOf(doc: Parsed) {
  const { registry, problems } = normalizeImagesRegistry(imagesRegistryBlock(doc));
  const findings = problems.map((problem: Parsed) => found(problem.code ?? 'STACKS_IMAGES_REGISTRY_INVALID', DECLARATION, `${problem.at}: ${problem.message}`));
  if (doc?.images?.devRegistry !== undefined && !devRegistryHost(doc.images.devRegistry)) findings.push(found('STACKS_IMAGES_REGISTRY_INVALID', DECLARATION, 'images.devRegistry.host must name 127.0.0.1 and a valid port'));
  return { registry, findings };
}

/** The findings of the top-level `images.jobs` (STACKS_IMAGE_JOB_INVALID): each job image has its Dockerfile folder and shadows no app of a declared side. */
function imageJobFindings(repoRoot: string, repo: Repo, doc: Parsed) {
  const sideApps = new Set<string>((['be', 'fe'] as const).flatMap((side) => (repo.sides?.[side]?.apps ?? []).map((app: Parsed) => String(app.name))));
  const hasDockerfile = (name: string) => fs.existsSync(path.join(repoRoot, STACK_ROOT, 'images', name, 'Dockerfile'));
  return normalizeImageJobs(imageJobsBlock(doc), { hasDockerfile, sideApps }).problems.map((problem: Parsed) => found(problem.code ?? 'STACKS_IMAGE_JOB_INVALID', DECLARATION, `${problem.at}: ${problem.message}`));
}

/** The findings of the top-level `images.charts` (STACKS_IMAGE_CHART_INVALID): each chart folder holds a Chart.yaml and is pushed to the images' registry (judged once that registry is valid). */
function imageChartFindings(repoRoot: string, doc: Parsed, registry: ImagesRegistry | null) {
  const hasChart = (chart: string) => fs.existsSync(path.join(repoRoot, chart, 'Chart.yaml'));
  return normalizeImageCharts(imageChartsBlock(doc), { registry, hasChart }).problems.map((problem: Parsed) => found(problem.code ?? 'STACKS_IMAGE_CHART_INVALID', DECLARATION, `${problem.at}: ${problem.message}`));
}

/** The findings of the top-level `images.checks` (STACKS_IMAGE_CHECK_INVALID): each entry names an image of the app (an app of a side or a job) and a script that exists. */
function imageCheckFindings(repoRoot: string, repo: Repo, doc: Parsed) {
  const sideApps = (['be', 'fe'] as const).flatMap((side) => (repo.sides?.[side]?.apps ?? []).map((app: Parsed) => String(app.name)));
  const images = new Set([...sideApps, ...normalizeImageJobs(imageJobsBlock(doc)).jobs]);
  const hasScript = (script: string) => fs.existsSync(path.join(repoRoot, script));
  return normalizeImageChecks(imageChecksBlock(doc), { hasScript, images }).problems.map((problem: Parsed) => found(problem.code ?? 'STACKS_IMAGE_CHECK_INVALID', DECLARATION, `${problem.at}: ${problem.message}`));
}

/** Findings of every declared deploy block of the app root,. */
export function stacksDeployFindings({ repoRoot, repo, isRoot }: { repoRoot: string; repo: Repo; isRoot: boolean }) {
  if (repo?.kind !== 'app' || isRoot === false) return [];
  const { doc } = findStackDeclaration(repoRoot);
  const project = String(readJson(repoRoot, 'hfs.json')?.project ?? 'app');
  const { registry: imagesRegistry, findings } = registryOf(doc);
  return [...findings, ...imageJobFindings(repoRoot, repo, doc), ...imageCheckFindings(repoRoot, repo, doc), ...(findings.length > 0 ? [] : imageChartFindings(repoRoot, doc, imagesRegistry)), ...Object.entries(mapping(mapping(doc).environments)).filter(judged)
    .flatMap(([environment, spec]) => environmentFindings({ repoRoot, project, environment, spec, imagesRegistry }))];
}
