// `stacks-shape` runtime consistency: app-owned scheduling, managed backing and Swarm deployment safety.
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject as plain } from '../../../engine/plain-object.mjs';
import { deploymentFindings } from '../../lib/deployment-findings.mjs';
import { findStackDeclaration, readDeclaration } from '../../lib/stack-declaration.mjs';
import { isInside } from '../../lib/walk.mjs';
import { composeIncludePaths, swarmInventoryIssues, swarmModelIssues } from '../../lib/swarm-stack.mjs';
import { isUnitId, UNIT_PATH_SOURCE, unitOfPath } from '../../lib/stack-units.mjs';
import { found, readText } from './read.mjs';
import type { Finding, Parsed } from './rule-types.mjs';

const CODE = 'HFS_STACKS_SHAPE';
const DECLARATION = '.starcistacks/application-stacks.yaml';
// The Work beside the stacks (concepts, writing, the journeys, the Master Plan) is prose no machine runs, so it may name what it forbids.
const HOST_CRON_PATH = /^(?:\.github\/workflows|deploy|scripts|\.starcistacks(?!\/(?:concepts\/|uat\/|writing\/|master-plan\.yaml$)))\//;
const HOST_CRON = /\bcrontab\s+(?:-l\b|-(?=\s|[;|&)]|$))|(?:\/etc\/)?\bcron\.d(?:\/|\b)|@reboot\b/i;
const mapping = (value: Parsed) => plain(value) ? value : {};
/** The units of `environments:` (keys `<env>/<stack>`); a key that is no unit id is the one-level layout, refused by the shape rule, and judged by nothing here. */
const unitMapping = (value: Parsed) => Object.fromEntries(Object.entries<Parsed>(mapping(value)).filter(([key]) => isUnitId(key)));
/** A Swarm source of a unit, `.starcistacks/<env>/<stack>/infra/swarm/...`, capturing the unit id. */
const SWARM_SOURCE = new RegExp(`^${UNIT_PATH_SOURCE}infra/swarm/`, 'u');
const issueFinding = (file: string, issue: Parsed) => found(CODE, file, `${file}: ${issue.at}: ${issue.message}`);

/** The app's tracked automation sources; locations are reported without returning any source text. */
export function hostCrontabFindings({ repoRoot, files }: { repoRoot: string; files: string[] }) {
  const findings = [];
  for (const file of files.filter((file: string) => HOST_CRON_PATH.test(file) && !/\.enc(?:\.yaml)?$/.test(file))) {
    const text = readText(repoRoot, file);
    if (text === null) continue;
    for (const [index, line] of text.split(/\r?\n/).entries()) {
      if (HOST_CRON.test(line)) findings.push(found(CODE, file,
        `${file}:${index + 1}: host crontab installation is forbidden; recurring work must use an app queue scheduler, a pg_cron tick enqueueing through the queue outbox, or a declared Swarm scheduler and replicated-job`, { line: index + 1 }));
    }
  }
  return findings;
}

function safeStackFile(repoRoot: string, envDir: Parsed, relative: string) {
  if (typeof relative !== 'string' || path.isAbsolute(relative) || relative.split(/[\\/]/).includes('..')) return null;
  const target = path.resolve(envDir, relative);
  const base = path.resolve(repoRoot);
  if (!isInside(base, envDir) || !isInside(envDir, target)) return null;
  let cursor = target;
  while (true) {
    if (fs.existsSync(cursor) && fs.lstatSync(cursor).isSymbolicLink()) return null;
    if (cursor === base) break;
    cursor = path.dirname(cursor);
  }
  return target;
}

function mergeMapping(current: Parsed, incoming: Parsed) {
  const result = { ...mapping(current) };
  for (const [key, value] of Object.entries<Parsed>(mapping(incoming))) {
    result[key] = plain(value) ? mergeMapping(result[key], value) : value;
  }
  return result;
}

function includePaths(doc: Parsed, relative: string, file: string, findings: Finding[]) {
  const { paths, errors } = composeIncludePaths(doc);
  for (const message of errors) findings.push(issueFinding(file, { at: 'include', message }));
  return paths.map((value: Parsed) => path.isAbsolute(value) ? value : path.posix.join(path.posix.dirname(relative), value));
}

function loadSwarmModel({ repoRoot, environment, spec, files, findings }: { repoRoot: string; environment: Parsed; spec: Parsed; files: string[]; findings: Finding[] }) {
  const prefix = `.starcistacks/${environment}/`, envDir = path.resolve(repoRoot, prefix);
  const queue = [...(Array.isArray(spec.composeFiles) ? spec.composeFiles : [])], seen = new Set();
  let model = {};
  if (!queue.length) findings.push(found(CODE, DECLARATION, `${DECLARATION}: environments.${environment}.composeFiles must declare the Swarm stack sources`));
  while (queue.length) {
    const relative = queue.shift();
    if (seen.has(relative)) continue;
    seen.add(relative);
    const file = `${prefix}${relative}`, target = safeStackFile(repoRoot, envDir, relative);
    const parsed = target && files.includes(file) ? readDeclaration(target) : { error: 'missing, untracked or unsafe stack source' };
    if (parsed.error) {
      findings.push(found(CODE, file, `${file}: Swarm stack cannot be read: ${parsed.error}`));
      continue;
    }
    model = mergeMapping(model, parsed.doc);
    queue.push(...includePaths(parsed.doc, relative, file, findings));
  }
  return { model, sources: new Set([...seen].map(relative => `${prefix}${relative}`)) };
}

function swarmDeploymentFiles(repoRoot: string, files: string[]) {
  return files.filter((file: string) => {
    const environment = SWARM_SOURCE.exec(file)?.[1];
    if (!environment || /\.enc(?:\.yaml)?$/.test(file)) return false;
    const target = safeStackFile(repoRoot, path.resolve(repoRoot, '.starcistacks', environment), file.split('/').slice(3).join('/'));
    if (!target) return true;
    const parsed = readDeclaration(target);
    return path.basename(file) === 'stack.yaml' || plain(parsed.doc?.services) || Array.isArray(parsed.doc?.include);
  });
}

function deliveryEnvironmentFindings({ doc, environments, deployments }: { doc: Parsed; environments: Parsed; deployments: Parsed }) {
  const findings = [];
  const delivery = deployments.length || Object.values<Parsed>(environments).some(spec => Array.isArray(spec?.composeFiles) && spec.composeFiles.length);
  if (delivery && (doc.backing?.db?.provider !== 'postgres' || doc.backing?.db?.component !== 'db'))
    findings.push(found(CODE, DECLARATION, `${DECLARATION}: a Swarm delivery declares backing.db with provider: postgres and component: db (its db service)`));
  for (const [environment, spec] of Object.entries<Parsed>(environments)) {
    if (!Array.isArray(spec?.composeFiles) || !spec.composeFiles.length) continue;
    // The dev kind (contexts/project/stacks/unit-kinds.yaml): docker-compose sources under infra/compose/ with the local block `starci app stack up` runs; judged by `stacks-local-config-invalid`.
    if (spec.runtime === 'docker-compose' && spec.local !== undefined && spec.composeFiles.every((file: string) => typeof file === 'string' && file.startsWith('infra/compose/'))) continue;
    if (spec.runtime !== 'docker-swarm' || spec.composeFiles.some((file: string) => typeof file !== 'string' || !file.startsWith('infra/swarm/')))
      findings.push(found(CODE, DECLARATION, `${DECLARATION}: environments.${environment} delivery uses runtime: docker-swarm and infra/swarm sources`));
  }
  return findings;
}

function undeclaredSwarmFindings(deployments: Parsed, environments: Parsed, sources: Parsed) {
  return deployments.filter((file: string) => !sources.has(file)).map((file: string) => {
    const environment = unitOfPath(file) as string, spec = environments[environment];
    const reason = spec?.runtime === 'docker-swarm' ? 'is not declared or reachable from composeFiles' : 'has no declared docker-swarm environment';
    return found(CODE, file, `${file}: Swarm deployment ${reason}`);
  });
}

/** Declared Swarm sources: a docker-swarm delivery declares its db backing, each model is judged, and no deployment goes undeclared. */
export function stacksRuntimeFindings({ repoRoot, files, doc }: { repoRoot: string; files: string[]; doc: Parsed }) {
  const findings = [], components = mapping(doc?.components), environments = unitMapping(doc?.environments);
  const deployments = swarmDeploymentFiles(repoRoot, files), sources = new Set();
  findings.push(...swarmInventoryIssues({ components }).map((issue: Parsed) => issueFinding(DECLARATION, issue)));
  findings.push(...deliveryEnvironmentFindings({ doc, environments, deployments }));
  for (const [environment, entry] of Object.entries<Parsed>(environments)) {
    const spec = mapping(entry);
    if (spec.runtime !== 'docker-swarm') continue;
    const loaded = loadSwarmModel({ repoRoot, environment, spec, files, findings });
    for (const file of loaded.sources) sources.add(file);
    const rendered = renderedDeployment({ repoRoot, environment, spec, files });
    if (spec.renderedModel !== undefined && !rendered.unavailable) sources.add(rendered.file);
    const file = `.starcistacks/${environment}/${spec.composeFiles?.[0] ?? 'infra/swarm/stack.yaml'}`;
    findings.push(...swarmModelIssues({ model: loaded.model, components, bindings: spec.components, images: spec.deploy?.images }).map((issue: Parsed) => issueFinding(file, issue)));
  }
  findings.push(...undeclaredSwarmFindings(deployments, environments, sources));
  return findings;
}

function renderedDeployment({ repoRoot, environment, spec, files }: { repoRoot: string; environment: Parsed; spec: Parsed; files: string[] }) {
  const relative = spec.renderedModel ?? spec.composeFiles?.[0] ?? 'infra/swarm/stack.yaml';
  const prefix = `.starcistacks/${environment}/`, file = `${prefix}${relative}`;
  const envDir = path.resolve(repoRoot, prefix);
  const target = safeStackFile(repoRoot, envDir, relative);
  const modelDirectory = 'infra/swarm/';
  const allowed = typeof relative === 'string' && relative.startsWith(modelDirectory) && /\.(?:ya?ml|json)$/i.test(relative);
  const parsed: { doc?: Parsed } = allowed && target && files.includes(file) ? readDeclaration(target) : {};
  const model = mapping(parsed.doc);
  const rendered = plain(model.services) && Object.keys(model.services).length > 0 && model.include === undefined;
  const complete = spec.renderedModel !== undefined || spec.composeFiles?.length === 1;
  return { environment, spec, model, file, unavailable: !rendered || !complete };
}

/** Tracked rendered Swarm models shared by the alpha.15 finders and the app-check gate. */
export function stacksDeploymentContexts(context: Parsed = {}) {
  const files = context.all ?? context.files ?? [];
  const empty = { doc: {}, deployments: [], files };
  if (!context.repoRoot || context.isRoot === false) return empty;
  if (context.repo?.profile && context.repo.profile !== 'app') return empty;
  if (!files.includes(DECLARATION)) return empty;
  if (!safeStackFile(context.repoRoot, path.resolve(context.repoRoot, '.starcistacks'), 'application-stacks.yaml')) return empty;
  const doc = findStackDeclaration(context.repoRoot).doc;
  if (!doc) return empty;
  const deployments = Object.entries<Parsed>(unitMapping(doc.environments))
    .filter(([, spec]) => spec?.runtime === 'docker-swarm')
    .map(([environment, spec]) => renderedDeployment({ repoRoot: context.repoRoot, environment, spec, files }));
  return { doc, deployments, files };
}

/** Apply a static Swarm contract to tracked rendered models and project standard HFS findings. */
export function stacksDeploymentFindings(context: Parsed, issuesFor: Parsed) {
  const { doc, deployments, files } = stacksDeploymentContexts(context);
  return deploymentFindings(deployments,
    (entry: Parsed) => issuesFor({ doc, ...entry, files, repoRoot: context.repoRoot, repo: context.repo }), found, DECLARATION);
}
