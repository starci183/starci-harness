// stacks.mts - HFS_STACKS_SHAPE (`stacks-shape`): standard stack shape, Sonar owner and deployment runtime consistency.
//   - every tracked path under the app root's `.starcistacks/` is one the app.starcistacks slot allows (its `allows` list is the shape:
//     application-stacks.yaml, images/<name>/** (a customised service's image folder) and <env>/{README.md, environment.json, infra/{compose,swarm,k8s,terraform}, runtime/{config,env},
//     secrets/<slug>.enc.yaml}, and the seed levels seeds/ and <env>/seeds/); a `.enc` outside <env>/secrets/ is never allowed, `runtime/files/`, a root `DESIGN.md`,
//     `deployment.json` and `k8s/` are not in the list, so they fall out of it;
//   - the declaration (read by scripts/lib/stack-declaration.mts, the one reader of it) states a sonar service, a local
//     Sonar is owned by the host (`stack.owner: host`, root `.claude/ext/sonar`).
// The overlay admits Swarm compute and its own db service. Runtime rules are shared with the stack gates.
// HFS_BRANCH_PROFILE_INVALID (`branch-profile-invalid`): the `branches` block of the declaration (readBranchProfiles of the stack-declaration reader) lowers only a polish gate
// (lint, sonar, codecov) on a branch contexts/lane/data/loosening.yaml branchProfiles allows, never on the default branch.
// HFS_GATE_DECLARATION_INVALID (`gate-declaration-invalid`): the `gates` block (readGateDeclarations of the same reader) switches off any gate but hfs and secrets for the whole app, each with a reason;
// an id that is no gate, a gate that is never switchable (hfs and secrets), a gate whose reader stays on and a missing reason are findings, and a refused block switches nothing off.
import { braceVariants, globExpression } from '../../lib/glob.mjs';
import { declaredStack, findStackDeclaration, readBranchProfiles, readGateDeclarations, STACK_ROOT, text } from '../../lib/stack-declaration.mjs';
import { found } from './read.mjs';
import { declaredUnits, ENVIRONMENT_LEVELS, legacyEnvironmentKeys, legacyLayoutMessage, legacyPathOf, UNIT_SOURCE } from '../../lib/stack-units.mjs';
import { hostCrontabFindings, stacksRuntimeFindings } from './stacks-runtime.mjs';
import type { Parsed, Resolver } from './rule-types.mjs';

const STACKS_SHAPE = 'HFS_STACKS_SHAPE';
export const BRANCH_PROFILE_INVALID = 'HFS_BRANCH_PROFILE_INVALID';
export const GATE_DECLARATION_INVALID = 'HFS_GATE_DECLARATION_INVALID';
const STACKS_SLOT = 'app.starcistacks';
/** The Work folders whose own slot lists what they hold: a file outside it is agent data or a retired record. */
const WORK_SLOTS: ReadonlyMap<string, string> = new Map([['concepts', 'app.starcistacks.concepts'], ['writing', 'app.starcistacks.writing'], ['uat', 'app.starcistacks.uat']]);
/** The folder of the known debts: every file of it is judged by its own rule (rules/tech-debt.mts, `tech-debt`). */
const DEBT_FOLDER = 'tech-debt';
const HOST_SONAR_ROOT = '.claude/ext/sonar';
const INSIDE_SECRETS = new RegExp(String.raw`^${UNIT_SOURCE}/secrets/[^/]+\.enc(?:\.yaml)?$`, 'u');
/** The folders of .starcistacks/ that are no environment, each with what it holds: the one list every stack check reads. */
export const RESERVED_STACK_FOLDERS: ReadonlyMap<string, string> = new Map([['cache', 'the committed check cache'], ['brand', 'the brand sheet the images are prompted from (contexts/media/brand/sheet.yaml)'], ['concepts', 'the concepts the owner ruled (contexts/project/concept/what-it-holds.yaml)'], ['writing', "how the app's agents write its content (PROJECT-WORK)"], ['canvas', 'the design canvas drawn before code'], ['uat', 'the journeys a walk of the running app follows (contexts/project/work/journey.yaml)'], ['security', 'the time-boxed audit exceptions (contexts/lane/lint/audit-exception.yaml)'], [DEBT_FOLDER, 'the known debts of the app (contexts/project/work/tech-debt.yaml)'], ['images', 'the image folders of the services the app customises'], ['seeds', 'the shared seed level']]);

/** The anchored expressions of a slot's `allows` entries: `<name>` is one path segment, braces alternate. */
/** `<env>` is one of the environments (dev, staging, prod); every other `<name>` is one segment. */
const allowedExpressions = (allows: Parsed) => allows.flatMap((entry: Parsed) => braceVariants(entry.replaceAll('<env>', `{${ENVIRONMENT_LEVELS.join(',')}}`).replace(/<[a-z][a-z0-9-]*>/g, '*'))).map((variant: Parsed) => globExpression(variant.endsWith('/') ? `${variant}**` : variant));

const shapeFinding = (file: string, message: string, extra?: Parsed) => found(STACKS_SHAPE, file, message, extra);

function treeFindings(files: string[], allowed: Parsed, prefix: string) {
  const findings = [];
  // A folder that is neither reserved nor an environment is the one-level layout of before (.starcistacks/<env>/): one finding per folder, naming the verb.
  const legacy = new Set<string>();
  // `cache` and `canvas` are reserved, each its own slot and never an environment: .starcistacks/cache/ is the committed check cache (slot app.starcistacks.cache), written by
  // the CLI; .starcistacks/canvas/ is the design canvas (slot app.starcistacks.canvas, contexts/media/canvas/files.yaml), written by the /design lanes; .starcistacks/brand/ is the brand
  // sheet the images are prompted from (slot app.starcistacks.brand, contexts/media/brand/sheet.yaml), scaffolded once and edited by the app.
  for (const file of files.filter((f: Parsed) => f.startsWith(prefix) && !f.startsWith(`${prefix}cache/`) && !f.startsWith(`${prefix}brand/`) && !f.startsWith(`${prefix}canvas/`) && !f.startsWith(`${prefix}security/`) && !f.startsWith(`${prefix}${DEBT_FOLDER}/`) && ![...WORK_SLOTS.keys()].some((folder) => f.startsWith(`${prefix}${folder}/`)))) {
    const rel = file.slice(prefix.length);
    const old = legacyPathOf(file, RESERVED_STACK_FOLDERS);
    if (old !== null) { legacy.add(old); continue; }
    if (/\.enc(?:\.yaml)?$/.test(rel) && !INSIDE_SECRETS.test(rel)) findings.push(shapeFinding(file, `${file} is a sealed secret outside <env>/<stack>/secrets/<slug>.enc.yaml; move it to .starcistacks/<env>/<stack>/secrets/`));
    else if (!allowed.some((expression: Parsed) => expression.test(rel))) findings.push(shapeFinding(file, `${file} is not part of the standard .starcistacks shape (application-stacks.yaml, master-plan.yaml, images/<name>/ and <env>/<stack>/{README.md, environment.json, infra, runtime/{config,env}, secrets/<slug>.enc.yaml} with <env> one of dev, staging, prod, and the seed levels seeds/ and <env>/<stack>/seeds/ with their seeds.yaml, sql/, data/ and files/); move or delete it`));
  }
  for (const old of legacy) findings.push(shapeFinding(old, legacyLayoutMessage(old)));
  return findings;
}

/** A file of concepts/, writing/ or uat/ its slot does not list: they hold what an agent reads (Markdown, a journey, an older concept record), never evidence, logs, data or a secret. */
function workFolderFindings(files: string[], resolver: Resolver, prefix: string) {
  return [...WORK_SLOTS].flatMap(([folder, id]) => {
    const slot = resolver.slot(id), root = `${prefix}${folder}/`;
    if (!slot) return [];
    const allowed = allowedExpressions(slot.allows ?? []);
    return files.filter((file) => file.startsWith(root) && !allowed.some((expression: Parsed) => expression.test(file.slice(root.length))))
      .map((file) => shapeFinding(file, `${file} is not what ${root} holds (${(slot.allows ?? []).join(', ')}); move it to the folder that owns it or delete it`));
  });
}

function declarationFindings(files: string[], prefix: string, declaration: Parsed) {
  const declared = `${prefix}application-stacks.yaml`;
  if (!files.includes(declared)) return [];
  const findings = [];
  const environments = declaration.doc?.environments;
  for (const [name, holds] of RESERVED_STACK_FOLDERS) {
    if (environments !== null && typeof environments === 'object' && Object.hasOwn(environments, name)) findings.push(shapeFinding(declared, `${declared} declares an environment named ${name}; the name is reserved for ${holds} (.starcistacks/${name}/)`));
  }
  if (declaration.error) return [shapeFinding(declared, `${declared} cannot be read: ${declaration.error}`)];
  for (const key of legacyEnvironmentKeys(declaration.doc)) findings.push(shapeFinding(declared, `${declared} ${legacyLayoutMessage(`environments.${key}`)}`));
  const stacks = declaration.doc?.stacks;
  for (const unit of declaredUnits(declaration.doc)) {
    const stack = unit.split('/')[1] as string;
    if (stacks === null || typeof stacks !== 'object' || !Object.hasOwn(stacks, stack)) findings.push(shapeFinding(declared, `${declared} environments.${unit} runs the stack ${stack}, which stacks: does not declare; declare stacks.${stack} with what it runs`));
  }
  for (const problem of readBranchProfiles(declaration.doc).problems) findings.push(found(BRANCH_PROFILE_INVALID, declared, `${declared} ${problem.at}: ${problem.message}`));
  for (const problem of readGateDeclarations(declaration.doc).problems) findings.push(found(GATE_DECLARATION_INVALID, declared, `${declared} ${problem.at}: ${problem.message}`));
  const services = declaration.doc?.services;
  if (services === undefined || typeof services.sonar !== 'object' || services.sonar === null) {
    findings.push(shapeFinding(declared, `${declared} declares no sonar service; every repository states its Sonar owner (a local one is owned by the host: stack.owner host, root ${HOST_SONAR_ROOT})`));
    return findings;
  }
  for (const [id, entry] of Object.entries<Parsed>(services)) {
    const stack = declaredStack(entry);
    if (id === 'sonar' && text(entry?.mode) === 'local' && !(stack?.hostOwned && stack.root === HOST_SONAR_ROOT)) {
      findings.push(shapeFinding(declared, `${declared} services.sonar is a local Sonar but is not owned by the host; declare stack.owner host with root ${HOST_SONAR_ROOT}`));
    }
  }
  return findings;
}

/** The shape findings of the `.starcistacks` tree at the app root (`repoRoot` is the app root, `files` its own tracked paths). */
export function stacksFindings({ repoRoot, files, resolver }: { repoRoot: string; files: string[]; resolver: Resolver }) {
  const slot = resolver.slot(STACKS_SLOT);
  if (!slot) return [];
  const prefix = `${STACK_ROOT}/`;
  const declaration = findStackDeclaration(repoRoot);
  return [
    ...treeFindings(files, allowedExpressions(slot.allows ?? []), prefix),
    ...workFolderFindings(files, resolver, prefix),
    ...declarationFindings(files, prefix, declaration),
    ...hostCrontabFindings({ repoRoot, files }),
    ...(declaration.doc ? stacksRuntimeFindings({ repoRoot, files, doc: declaration.doc }) : []),
  ];
}
