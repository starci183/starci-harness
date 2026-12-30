// stacks-local.mts - `stacks-local-config-invalid` and `stacks-base-port-undeclared`: the dev environment of an app is declared runnable and its native ports follow the base port.
//   `stacks-local-config-invalid` STACKS_LOCAL_CONFIG_INVALID  every docker-compose environment carries a `local` block that the dev verbs of `starci app stack`
//                                      normalise (scripts/hfs/stack-local-config.mts), and its compose services exist in the compose files; an app declares at
//                                      least one docker-compose environment (the dev kind of contexts/project/stacks/unit-kinds.yaml); `local.database.holds` and every
//                                      `local.processes[].database.name` name only databases hfs.json `databases` declares, and a process binds only a
//                                      database its unit holds (contexts/project/dev-stack/held-databases.yaml "The databases a unit holds");
//   `stacks-base-port-undeclared` STACKS_LOCAL_CONFIG_INVALID  the native process ports of an environment that declares `local.basePort` follow the role table of
//                                      scripts/hfs/stack-base-port.mts (front end base, api base+1, AI gateway base+2, the rest up to base+79), its compose ports that
//                                      play a role of the table do too (database base+90, mail SMTP base+91, mail UI base+92, object storage API base+93, its console
//                                      base+94), and its compose files publish every host port from `local.ports` (`${STACK_PORT_<NAME>}`), never a literal port;
//        STACKS_BASE_PORT_UNDECLARED   a warning: an environment with native processes on ports declares no `local.basePort` yet.
import path from 'node:path';
import { isPlainObject as plain } from '../../../engine/plain-object.mjs';
import { findStackDeclaration, readDeclaration, STACK_ROOT } from '../../lib/stack-declaration.mjs';
import { basePortProblems, literalPublishes, nativeProcesses } from '../stack-base-port.mjs';
import { normalizeLocal } from '../stack-local-config.mjs';
import { found, readJson } from './read.mjs';
import type { Parsed, Repo } from './rule-types.mjs';
import { UNIT_ID } from '../../lib/stack-units.mjs';

const DECLARATION = `${STACK_ROOT}/application-stacks.yaml`;
/** An environments key judged here: a unit id `<env>/<stack>` (a key that is no unit id is the one-level layout, refused by the shape rule). */
const ENV_NAME = UNIT_ID;
const mapping = (value: Parsed) => (plain(value) ? value : {});

/** The services of each compose file of the environment, keyed by the file's environment-relative path. */
function composeFiles(envDir: string, spec: Parsed): Map<string, Record<string, unknown>> {
  const files = new Map<string, Record<string, unknown>>();
  for (const relative of Array.isArray(spec.composeFiles) ? spec.composeFiles : []) {
    if (typeof relative !== 'string' || path.isAbsolute(relative) || relative.split(/[\\/]/u).includes('..')) continue;
    files.set(relative, mapping(readDeclaration(path.join(envDir, relative)).doc?.services));
  }
  return files;
}

/** `stacks-base-port-undeclared`: the role table of the base port and the compose files that publish from it, or the warning that an app with native processes on ports declares no base yet. */
function basePortFindings(config: Parameters<typeof basePortProblems>[0], at: string, environment: string, files: ReadonlyMap<string, Record<string, unknown>>) {
  if (config.basePort === null) {
    if (nativeProcesses(config).length === 0) return [];
    return [found('STACKS_BASE_PORT_UNDECLARED', DECLARATION, `${at}.basePort is not declared: declare the project base port so the host ports follow the role table (front end base, api base+1, AI gateway base+2, the compose services from base+80) and two apps on one machine never collide (contexts/project/dev-stack/port-table.yaml)`, { level: 'warning' })];
  }
  const table = basePortProblems(config).map((problem) => found(problem.code, DECLARATION, `${at}.${problem.at}: ${problem.message} (basePort ${config.basePort}, contexts/project/dev-stack/port-table.yaml)`));
  const literal = [...files].flatMap(([relative, services]) => literalPublishes(services).map((publish) => found('STACKS_LOCAL_CONFIG_INVALID', `${STACK_ROOT}/${environment}/${relative}`,
    `services.${publish.service}.ports publishes "${publish.entry}", a literal host port the base port cannot move: declare the port in ${at}.ports by the role table and publish "127.0.0.1:\${STACK_PORT_<NAME>}:<container port>" (basePort ${config.basePort}, contexts/project/dev-stack/port-table.yaml)`)));
  return [...table, ...literal];
}

/** The database names of the unit (`database.holds`, its process bindings) that hfs.json `databases` does not declare. */
function databaseFindings(config: NonNullable<ReturnType<typeof normalizeLocal>['config']>, at: string, declared: ReadonlySet<string>) {
  const named = [
    ...(config.database?.holds ?? []).map((name, index) => ({ where: `database.holds[${index}]`, name })),
    ...config.processes.flatMap((process, index) => (process.database === null ? [] : [{ where: `processes[${index}].database.name`, name: process.database.name }])),
  ];
  return named.filter(({ name }) => !declared.has(name)).map(({ where, name }) => found('STACKS_LOCAL_CONFIG_INVALID', DECLARATION,
    `${at}.${where}: ${name} is no database hfs.json \`databases\` declares (${[...declared].join(', ') || 'none'}): a unit holds, and a process connects to, only declared databases (contexts/project/dev-stack/held-databases.yaml)`));
}

function localFindings({ repoRoot, project, environment, spec, declared }: { repoRoot: string; project: string; environment: string; spec: Parsed; declared: ReadonlySet<string> }) {
  const at = `environments.${environment}.local`;
  if (spec.local === undefined) return [found('STACKS_LOCAL_CONFIG_INVALID', DECLARATION, `environments.${environment} runs docker-compose and declares no local block: declare the ports, services, processes and probes \`starci app stack up --env ${environment}\` runs`)];
  const { config, problems } = normalizeLocal(spec.local, { project, env: environment });
  const findings = problems.map((problem) => found('STACKS_LOCAL_CONFIG_INVALID', DECLARATION, `${at}.${problem.at}: ${problem.message}`));
  if (config) {
    const files = composeFiles(path.join(repoRoot, STACK_ROOT, environment), spec);
    const services = new Set([...files.values()].flatMap((mapped) => Object.keys(mapped)));
    for (const service of config.services) if (!services.has(service.name)) findings.push(found('STACKS_LOCAL_CONFIG_INVALID', DECLARATION, `${at}.services: ${service.name} is not a service of the compose files of ${environment}`));
    findings.push(...basePortFindings(config, at, environment, files), ...databaseFindings(config, at, declared));
  }
  return findings;
}

/** Findings of the dev environments of the app root. */
export function stacksLocalFindings({ repoRoot, repo, isRoot }: { repoRoot: string; repo: Repo; isRoot: boolean }) {
  if (repo?.kind !== 'app' || isRoot === false) return [];
  const { doc } = findStackDeclaration(repoRoot);
  if (!doc) return [];
  const hfs = readJson(repoRoot, 'hfs.json');
  const project = String(hfs?.project ?? 'app');
  const declared = new Set<string>(plain(hfs?.databases) ? Object.keys(hfs.databases as object) : []);
  const judged = Object.entries(mapping(mapping(doc).environments)).filter(([environment, spec]) => ENV_NAME.test(environment) && plain(spec) && (spec as Parsed).runtime === 'docker-compose');
  const findings = judged.flatMap(([environment, spec]) => localFindings({ repoRoot, project, environment, spec, declared }));
  if (judged.length === 0) findings.push(found('STACKS_LOCAL_CONFIG_INVALID', DECLARATION, 'an app declares its dev environment: an environment with runtime docker-compose and a local block, run by `starci app stack up --env dev` (contexts/project/stacks/unit-kinds.yaml, contexts/project/stacks/operations.yaml)'));
  return findings;
}
