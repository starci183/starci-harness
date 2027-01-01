// monitored.mts - an app that runs is watched from its first day: nobody learns of a fault in a program that tells nobody.
//   HFS_MONITOR_MISSING (`app-unmonitored`)  a warning, on one of four facts:
//     - a program of the back end (`be/apps/<app>/src/main.ts`) never registers MonitorModule of @starci/monitor;
//     - a Next app (`fe/apps/<app>/src/app/`) has no `src/instrumentation.ts` that starts @starci/monitor/next, or no `src/instrumentation-client.ts` that
//       starts @starci/monitor/browser;
//     - a prod unit leaves a part of the monitoring centre empty. On Docker Swarm `monitoring` names its numbers (Prometheus), logs (Loki), traces (Tempo), the
//       measurers of its backing, the probe from outside and who is told (Alertmanager), and it is granted GLITCHTIP_DSN (GlitchTip); on Kubernetes a values file turns
//       on the collector of its chart (`monitoring.enabled`);
//     - `unmonitored` of `.starcistacks/application-stacks.yaml` says something that is not so: a program that is not there or registers the module after all, or
//       a measurer that is missing, unknown or itself not watched.
//   `unmonitored` is the app's own word on a program nothing can watch from inside, with why, and with who measures it instead.
//   Known gap: what the collector of a chart sends is the chart's own and is not read here.
import { parseYaml } from '../../../../engine/yaml.mjs';
import { isPlainObject as plain } from '../../../../engine/plain-object.mjs';
import { DECLARATION, STACK_ROOT } from '../../../lib/stack-declaration.mjs';
import { found, readText } from '../read.mjs';
import type { Finding, Parsed } from '../rule-types.mjs';

export const HFS_MONITOR_MISSING = 'HFS_MONITOR_MISSING';
const STACKS = `${STACK_ROOT}/${DECLARATION}`;
const COMPOSITION = 'be/src/modules/platform/composition/';

/** The start of a program of the back end. */
const PROGRAM = /^be\/apps\/([^/]+)\/src\/main\.ts$/u;
const REGISTERS = /\bMonitorModule\s*\.\s*register(?:Async)?\s*\(/u;
const USES_COMPOSITION = /["']@modules\/platform\/composition(?:\/[^"']*)?["']/u;
/** The file of a Next app, and the entry of the package it starts. */
const STARTS = [['instrumentation.ts', '@starci/monitor/next', 'startNextMonitor'], ['instrumentation-client.ts', '@starci/monitor/browser', 'startBrowserMonitor']] as const;

const warn = (file: string, message: string): Finding => ({ ...found(HFS_MONITOR_MISSING, file, message), level: 'warning' });
const namesOf = (all: readonly string[], pattern: RegExp): string[] => [...new Set(all.flatMap((file) => pattern.exec(file)?.[1] ?? []))].sort((a, b) => a.localeCompare(b));
const isSource = (file: string): boolean => /\.ts$/u.test(file) && !/\.(?:spec|test|d)\.ts$/u.test(file);

/** The declaration of the stacks; undefined where there is none to read. */
function declarationOf(repoRoot: string, all: readonly string[]): Parsed | undefined {
  const text = all.includes(STACKS) ? readText(repoRoot, STACKS) : null;
  if (text === null) return undefined;
  try { return parseYaml(text); } catch { return undefined; }
}

/** The programs of the back end that register the module, in their own folder or through the shared composition they import. */
function watchedPrograms(repoRoot: string, all: readonly string[], programs: readonly string[]): Set<string> {
  const sources = all.filter((file) => file.startsWith('be/') && isSource(file));
  const registersIn = (folder: string): boolean => sources.some((file) => file.startsWith(folder) && REGISTERS.test(readText(repoRoot, file) ?? ''));
  const shared = registersIn(COMPOSITION);
  return new Set(programs.filter((name) => {
    const folder = `be/apps/${name}/src/`;
    return registersIn(folder) || (shared && sources.some((file) => file.startsWith(folder) && USES_COMPOSITION.test(readText(repoRoot, file) ?? '')));
  }));
}

/** What is wrong with the app's word on one program; undefined when it stands. */
function wrongWord(name: string, word: Parsed, programs: readonly string[], watched: ReadonlySet<string>): string | undefined {
  if (!programs.includes(name)) return `names ${name}, and there is no be/apps/${name}/src/main.ts: take it out`;
  if (watched.has(name)) return `names ${name}, which registers MonitorModule: take it out`;
  if (word?.why === 'personal-machine') return undefined;
  const by: unknown = word?.measuredBy;
  if (typeof by !== 'string') return `says of ${name} that it is measured from outside (${String(word?.why)}) and not by which program: name it in \`measuredBy\``;
  if (by === name || !watched.has(by)) return `says that ${by} measures ${name}, and ${by} is no other program of be/apps that registers MonitorModule`;
  return undefined;
}

function backEndFindings(repoRoot: string, all: readonly string[], stated: Readonly<Record<string, Parsed>>): Finding[] {
  const programs = namesOf(all, PROGRAM);
  const watched = watchedPrograms(repoRoot, all, programs);
  return [
    ...programs.filter((name) => !watched.has(name) && !Object.hasOwn(stated, name)).map((name) => warn(`be/apps/${name}/src/main.ts`, `nothing watches this program: register MonitorModule of @starci/monitor where be/apps/${name} is put together (src/compose/platform.ts), once; a program nothing can watch from inside is stated in \`unmonitored\` of ${STACKS} with why: personal-machine, child-process or foreign-code`)),
    ...Object.entries(stated).flatMap(([name, word]) => {
      const wrong = wrongWord(name, word, programs, watched);
      return wrong === undefined ? [] : [warn(STACKS, `\`unmonitored\` ${wrong}`)];
    }),
  ];
}

function frontEndFindings(repoRoot: string, all: readonly string[]): Finding[] {
  return namesOf(all, /^fe\/apps\/([^/]+)\/src\/app\//u).flatMap((name) => STARTS.flatMap(([file, entry, call]) => {
    const rel = `fe/apps/${name}/src/${file}`;
    const text = all.includes(rel) ? readText(repoRoot, rel) ?? '' : '';
    return text.includes(entry) && text.includes(call) ? [] : [warn(rel, `nothing watches ${file === 'instrumentation.ts' ? 'the server' : 'the pages'} of this Next app: ${rel} calls ${call} of ${entry}`)];
  }));
}

/** The backing a unit runs, by the image of its component, that the collector has a measurer for. */
const MEASURED = [['postgres', /(?:^|\/)postgres(?:ql)?[:@]/u], ['redis', /(?:^|\/)redis[:@]/u], ['minio', /(?:^|\/)minio[:@]/u], ['qdrant', /(?:^|\/)qdrant[:@]/u]] as const;
const filled = (value: unknown): boolean => Array.isArray(value) && value.length > 0;

/** What a Swarm unit leaves out of `monitoring`, each part with the tool that stays empty without it. */
function missingParts(spec: Parsed, components: Readonly<Record<string, Parsed>>, hasPrograms: boolean): string[] {
  const block: Parsed = plain(spec.monitoring) ? spec.monitoring : {};
  const names: string[] = Array.isArray(spec.components) ? spec.components.map(String) : Object.keys(plain(spec.components) ? spec.components : {});
  const images = names.map((name) => String(components[name]?.image ?? ''));
  const measured = new Set((Array.isArray(block.exporters) ? block.exporters : []).map((entry: Parsed) => entry?.kind));
  const unmeasured = MEASURED.filter(([kind, image]) => !measured.has(kind) && images.some((text) => image.test(text))).map(([kind]) => kind);
  const parts: [boolean, string][] = [
    [!hasPrograms || filled(block.metrics), '`metrics` (Prometheus: the port each program serves its numbers on)'],
    [plain(spec.monitoring) && (block.logs !== false || filled(block.logPush)), '`logs` or `logPush` (Loki)'],
    [!hasPrograms || block.traces === true || filled(block.traces), '`traces` (Tempo)'],
    [!hasPrograms || JSON.stringify(spec).includes('GLITCHTIP_DSN'), 'the sealed key GLITCHTIP_DSN (GlitchTip: the errors of the code)'],
    [unmeasured.length === 0, `\`exporters\` of ${unmeasured.join(', ')}`],
    [plain(spec.monitoring) && block.probes !== false, '`probes` (the call from outside that tells when the app is down)'],
    [plain(block.alerts?.telegram), '`alerts.telegram` (Alertmanager: who is told)'],
  ];
  return parts.filter(([there]) => !there).map(([, part]) => part);
}

/** Whether a values file of a Kubernetes unit turns the collector of its chart on. */
function chartCollects(repoRoot: string, all: readonly string[], unit: string, spec: Parsed): boolean {
  const named: unknown = spec.deploy?.k3s?.values;
  return (Array.isArray(named) ? named.map(String) : []).some((file) => {
    const rel = `${STACK_ROOT}/${unit}/${file}`;
    const text = all.includes(rel) ? readText(repoRoot, rel) : null;
    if (text === null) return false;
    try { return parseYaml(text)?.monitoring?.enabled === true; } catch { return false; }
  });
}

function unitFindings(repoRoot: string, all: readonly string[], doc: Parsed | undefined): Finding[] {
  const environments = plain(doc?.environments) ? doc.environments : {};
  const components = plain(doc?.components) ? doc.components : {};
  const hasPrograms = all.some((file) => PROGRAM.test(file));
  return Object.entries<Parsed>(environments).filter(([unit, spec]) => /^prod(?:\/|$)/u.test(unit) && plain(spec) && spec.status !== 'deferred').flatMap(([unit, spec]) => {
    if (spec.runtime === 'k3s') {
      return chartCollects(repoRoot, all, unit, spec) ? [] : [warn(STACKS, `nothing collects what environments.${unit} tells: no file of its deploy.k3s.values sets \`monitoring.enabled: true\` of the chart`)];
    }
    if (spec.runtime !== 'docker-swarm') return [];
    const missing = missingParts(spec, components, hasPrograms);
    return missing.length === 0 ? [] : [warn(STACKS, `environments.${unit}.monitoring leaves out ${missing.join('; ')}`)];
  });
}

/** `app-unmonitored` findings of an app root: `all` is every tracked path of the app, app-relative. */
export function monitoredFindings({ repoRoot, all }: { repoRoot: string; all: readonly string[] }): Finding[] {
  const doc = declarationOf(repoRoot, all);
  return [...backEndFindings(repoRoot, all, plain(doc?.unmonitored) ? doc.unmonitored : {}), ...frontEndFindings(repoRoot, all), ...unitFindings(repoRoot, all, doc)];
}
