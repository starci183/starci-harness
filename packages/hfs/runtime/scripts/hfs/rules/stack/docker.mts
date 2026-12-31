// docker.mts - every app builds its own image: be/apps/<app>/Dockerfile and fe/apps/<app>/Dockerfile (slot repo.app-image, required per declared
// app; a Dockerfile anywhere else is owned by no slot) built from the APP ROOT, which holds the one package.json and the managed .dockerignore.
// The Dockerfile is app-owned (starci app scaffold writes it once from templates/<side>/image) and judged here, structurally, from its parsed
// instructions (scripts/lib/dockerfile.mts), never by matching the text:
//   HFS_DOCKER_BUILD_CONTEXT  the header comment states the app's own build command (`starci docker build <app>` or `docker build -f <side>/apps/<app>/Dockerfile ... .`, the
//                             context the app root) and no COPY or ADD source leaves the context (`..`, an absolute path); a Next image of a front end
//                             that reads be/contracts/ copies that folder only when the back end holds it (a COPY of a missing folder fails the build); the
//                             COPY stays the app's choice when it does, since the side-wide read does not say which of its Next apps runs the codegen
//   HFS_DOCKER_STAGES         a `build` stage and a last `runtime` stage; the runtime is unprivileged (`USER node`) and runs no build; every install
//                             is `npm ci` (never `npm install`); a back-end runtime installs `--omit=dev --ignore-scripts`, a front-end runtime installs nothing
//   HFS_DOCKER_ENTRY          the runtime starts the app's own built entry (be: node be/dist/apps/<app>/src/main.js; fe: node fe/apps/<app>/server.js); an api or
//                             next app EXPOSEs the PORT it serves and carries a HEALTHCHECK, a worker carries a process HEALTHCHECK, the cli app
//                             says `HEALTHCHECK NONE` and exposes nothing; a Next app builds `output: "standalone"` (in its
//                             next.config.ts or in the file that re-exports lead to) and its build runs turbo for its own workspace
//   HFS_DOCKER_BASE_PIN       every FROM is a prior stage, the one node base image of the canon, or an image pinned by digest; never a moving tag
//   HFS_DOCKER_SECRETS        no secret enters an image: no COPY or ADD of an .env file or of .starcistacks, .secrets, a key or a certificate, no ADD of a
//                             URL, no ARG or ENV whose name is a credential (NEXT_PUBLIC_* are published by design and are the one exception)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTypescript } from '../../../lib/package-at.mjs';
import { propertyText } from '../../../lib/ts-ast.mjs';
import { execForm, parseDockerfile, shellCommands, words } from '../../../lib/dockerfile.mjs';
import { found, readText } from '../read.mjs';
import { configTarget } from '../fe/next-config.mjs';
import { healthProbeReachesLive } from './docker-health.mjs';
import { isHttpApp } from '../../app/server-transports.mjs';
import type { Finding, Parsed, Repo, Ts } from '../rule-types.mjs';

const DOCKER_BUILD_CONTEXT = 'HFS_DOCKER_BUILD_CONTEXT';
const DOCKER_STAGES = 'HFS_DOCKER_STAGES';
const DOCKER_ENTRY = 'HFS_DOCKER_ENTRY';
const DOCKER_BASE_PIN = 'HFS_DOCKER_BASE_PIN';
const DOCKER_SECRETS = 'HFS_DOCKER_SECRETS';
const DOCKER_HEALTHCHECK_FAKE = 'HFS_DOCKER_HEALTHCHECK_FAKE';

/** The one node base image of every Dockerfile of the canon: an exact node version on an exact alpine release. */
export const NODE_IMAGE = 'node:22.24.0-alpine3.24';
/** The two stages every Dockerfile has: the build, then the runtime that ships. */
const BUILD_STAGE = 'build';
const RUNTIME_STAGE = 'runtime';
/** The port a listening app serves unless its environment says otherwise (ENV PORT of the runtime stage). */
export const DEFAULT_PORT = '3000';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const hasHttpListener = (app: { kind: string; transports?: readonly string[] }) => isHttpApp(app) || (app.kind === 'server' && (app.transports ?? []).some((t) => t === 'websocket' || t === 'sse'));
const BE_KINDS_ONE_SHOT = new Set(['cli']);
const CREDENTIAL_PARTS = new Set(['PASSWORD', 'PASSWD', 'SECRET', 'SECRETS', 'TOKEN', 'TOKENS', 'KEY', 'KEYS', 'CREDENTIAL', 'CREDENTIALS', 'PRIVATE']);
const SECRET_FOLDERS = new Set(['.starcistacks', '.secrets', '.volume', '.git', '.ssh', '.aws']);
const SECRET_SUFFIXES = ['.key', '.pem', '.p12', '.pfx', '.crt'];
const BUILD_TOOLS = new Set(['tsc', 'tsc-alias', 'next', 'turbo', 'nest', 'webpack', 'vite', 'esbuild']);
const DIGEST = /@sha256:[0-9a-f]{64}$/;
/** The back-end contracts a front end reads in place (`sides.fe.reads`), its codegen input. */
const CONTRACTS = 'be/contracts';

/** The path of the Dockerfile of a be or fe app, app-relative. */
export const dockerfilePath = (side: string, app: Parsed) => `${side}/apps/${app}/Dockerfile`;
/** The entry a built be app starts (from the app root). */
const beEntry = (app: Parsed) => `be/dist/apps/${app}/src/main.js`;
/** The entry a Next standalone fe app starts (from the app root: the standalone tree keeps the workspace layout). */
const feEntry = (app: Parsed) => `fe/apps/${app}/server.js`;

const instructionsOf = (stage: Parsed, keyword: string) => stage.instructions.filter((item: Parsed) => item.keyword === keyword);
/** The commands a stage's RUN instructions run, each as its words (shell form; an exec-form RUN is one command) with the line of its RUN. */
export function commandsOf(stage: Parsed) {
  return instructionsOf(stage, 'RUN').flatMap((run: Parsed) => {
    const exec = execForm(run.text);
    if (exec) return [{ words: exec, line: run.line }];
    return shellCommands(run.text.replace(/^(?:--\S+\s+)+/, '')).map((parts: string[]) => ({ words: parts, line: run.line }));
  });
}
/** `npm ci`, `npm install`, `npm run <script>`, ... as { tool, verb, args }. */
const npmCall = (parts: string[]) => (parts[0] === 'npm' ? { verb: parts[1] ?? '', args: parts.slice(2) } : null);
const isBuildCommand = (parts: string[]) => {
  const call = npmCall(parts);
  if (call) return call.verb === 'run' && String(call.args[0] ?? '').startsWith('build');
  const tool = parts[0] === 'npx' ? parts[1] : parts[0];
  return BUILD_TOOLS.has(tool!);
};

/** The environment `ENV` instructions of a stage set: name -> value (both `ENV A=1 B=2` and `ENV A 1`). */
function envOf(stage: Parsed) {
  const env = new Map();
  for (const item of instructionsOf(stage, 'ENV')) {
    const parts = words(item.text);
    if (parts.length >= 2 && !(parts[0] as string).includes('=')) { env.set(parts[0], parts.slice(1).join(' ')); continue; }
    for (const part of parts) { const at = part.indexOf('='); if (at > 0) env.set(part.slice(0, at), part.slice(at + 1)); }
  }
  return env;
}

/** Accept the app command or the equivalent explicit Dockerfile and root context. */
const statesBuildCommand = (parsed: Parsed, wanted: Parsed, app: Parsed) => parsed.comments.some((comment: Parsed) => {
  const parts = words(comment.text);
  const build = parts.findIndex((part: Parsed, index: number) => part === 'docker' && parts[index + 1] === 'build');
  if (build < 0) return false;
  if (parts[build - 1] === 'starci') return parts[build + 2] === app;
  const flag = parts.indexOf('-f', build);
  return flag > 0 && parts[flag + 1] === wanted && parts.at(-1) === '.';
});

/** The context sources of a COPY or ADD (none for a COPY from a stage). */
const contextSources = (item: Parsed): string[] => {
  const parts = words(item.text);
  if (parts.some((part: Parsed) => part.startsWith('--from='))) return [];
  return parts.filter((part: Parsed) => !part.startsWith('--')).slice(0, -1);
};

function copySourceFindings(file: string, item: Parsed) {
  const findings: Finding[] = [];
  for (const source of contextSources(item)) {
    if (/^[a-z]+:\/\//i.test(source)) continue;
    const segments = source.split('/');
    if (source.startsWith('/') || segments.includes('..')) findings.push(found(DOCKER_BUILD_CONTEXT, file, `${file}:${item.line} ${item.keyword} source ${source} leaves the build context; every source is a path inside the app root.`, { line: item.line, source }));
  }
  return findings;
}

/** `docker-build-context`: the header states this app's build command, and the build never reaches outside its context. */
function contextFindings(file: string, parsed: Parsed, side: string, app: Parsed) {
  const findings = [];
  const wanted = dockerfilePath(side, app);
  if (!statesBuildCommand(parsed, wanted, app)) findings.push(found(DOCKER_BUILD_CONTEXT, file, `${file} does not state its build command in a header comment: \`docker build -f ${wanted} -t <image> .\` (the context is the app root, the folder with the one package.json and lockfile).`, { expected: wanted }));
  for (const item of parsed.instructions.filter((entry: Parsed) => entry.keyword === 'COPY' || entry.keyword === 'ADD')) findings.push(...copySourceFindings(file, item));
  return findings;
}


/** `docker-build-context`: a Next image copies be/contracts only when the back end holds it (a back end that emits no contract has no such folder). */
function contractCopyFindings(file: string, parsed: Parsed, holdsContracts: boolean) {
  if (holdsContracts) return [];
  const copies = parsed.instructions.filter((entry: Parsed) => entry.keyword === 'COPY' || entry.keyword === 'ADD').find((entry: Parsed) => contextSources(entry).some((source) => source.replace(/\/$/u, '') === CONTRACTS));
  return copies ? [found(DOCKER_BUILD_CONTEXT, file, `${file}:${copies.line} copies ${CONTRACTS}, which the app does not hold (its back end emits no contract), so the image build fails; drop the COPY until a contract is emitted.`, { line: copies.line, source: CONTRACTS })] : [];
}

/** `docker-stages`: the stages and the install, the user and the build discipline of each. */
function stageInstallFindings(file: string, stages: Parsed) {
  const findings = [];
  for (const stage of stages) {
    for (const command of commandsOf(stage)) {
      const call = npmCall(command.words);
      if (call && (call.verb === 'install' || call.verb === 'i')) findings.push(found(DOCKER_STAGES, file, `${file}:${command.line} runs \`npm ${call.verb}\`; an image installs with \`npm ci\` from the lockfile.`, { line: command.line }));
    }
  }
  return findings;
}

function runtimeStageFindings(file: string, runtime: Parsed, side: string, kind: string) {
  const findings = [];
  for (const command of commandsOf(runtime)) {
    if (isBuildCommand(command.words)) findings.push(found(DOCKER_STAGES, file, `${file}:${command.line} the ${RUNTIME_STAGE} stage runs the build (\`${command.words.join(' ')}\`); it only receives what the ${BUILD_STAGE} stage built.`, { line: command.line }));
  }
  const users = instructionsOf(runtime, 'USER').map((item: Parsed) => words(item.text)[0]);
  if (!users.length || users.at(-1) !== 'node') findings.push(found(DOCKER_STAGES, file, `${file} ${RUNTIME_STAGE} stage does not end as \`USER node\` (found ${JSON.stringify(users.at(-1) ?? 'root')}); the process runs unprivileged.`, { user: users.at(-1) ?? 'root' }));
  const installs = commandsOf(runtime).map((command: Parsed) => ({ call: npmCall(command.words), line: command.line })).filter((entry: Parsed) => entry.call?.verb === 'ci');
  if (side === 'fe' && installs.length) findings.push(found(DOCKER_STAGES, file, `${file}:${installs[0].line} the ${RUNTIME_STAGE} stage of a Next app installs nothing: it copies the standalone output, which carries its own dependencies.`, { line: installs[0].line }));
  if (side === 'be' && !installs.some((entry: Parsed) => entry.call.args.includes('--omit=dev') && entry.call.args.includes('--ignore-scripts'))) findings.push(found(DOCKER_STAGES, file, `${file} ${RUNTIME_STAGE} stage does not run \`npm ci --omit=dev --ignore-scripts\`; a back-end runtime holds production dependencies only and runs no lifecycle script.`, { kind }));
  return findings;
}

function stageFindings(file: string, parsed: Parsed, side: string, kind: string) {
  const findings = [];
  const { stages } = parsed;
  const names = stages.map((stage: Parsed) => stage.name);
  if (!names.includes(BUILD_STAGE) || stages.at(-1)?.name !== RUNTIME_STAGE || stages.length < 2) {
    findings.push(found(DOCKER_STAGES, file, `${file} has stages ${JSON.stringify(names)}; an image is multi-stage: a stage named ${BUILD_STAGE} (installs and builds) and a last stage named ${RUNTIME_STAGE} (what ships).`, { stages: names }));
    if (!stages.length) return findings;
  }
  findings.push(...stageInstallFindings(file, stages));
  const runtime = stages.at(-1);
  if (runtime.name !== RUNTIME_STAGE) return findings;
  findings.push(...runtimeStageFindings(file, runtime, side, kind));
  return findings;
}

/** The Next config's `output` property, read with TypeScript's parser: the string literal assigned to `output` in an object literal. */
function nextOutput(ts: Ts, text: string) {
  return propertyText(ts, text, { file: 'next.config.ts', key: 'output' });
}

function listenerHealthFindings(file: string, runtime: Parsed, exposes: Parsed, health: Parsed, none: Parsed) {
  const findings = [];
  const port = envOf(runtime).get('PORT');
  if (!port || !exposes.includes(port)) findings.push(found(DOCKER_ENTRY, file, `${file} ${RUNTIME_STAGE} stage must set \`ENV PORT=<port>\` and \`EXPOSE\` the same port (found PORT ${JSON.stringify(port ?? null)}, EXPOSE ${JSON.stringify(exposes)}); a listening app declares the port it serves.`, { port: port ?? null, exposes }));
  if (!health.length || none) findings.push(found(DOCKER_ENTRY, file, `${file} ${RUNTIME_STAGE} stage has no HEALTHCHECK; an api or Next app answers a health probe the platform can run.`, {}));
  return findings;
}

function oneShotHealthFindings(file: string, kind: string, exposes: Parsed, none: Parsed) {
  const findings = [];
  if (!none) findings.push(found(DOCKER_ENTRY, file, `${file} ${RUNTIME_STAGE} stage must say \`HEALTHCHECK NONE\`; a ${kind} app is a one-shot command, not a service.`, { kind }));
  if (exposes.length) findings.push(found(DOCKER_ENTRY, file, `${file} ${RUNTIME_STAGE} stage EXPOSEs ${exposes.join(', ')}; a ${kind} app listens on nothing.`, { exposes }));
  return findings;
}

function processHealthFindings(file: string, kind: string, exposes: Parsed, health: Parsed, none: Parsed) {
  const findings = [];
  if (!health.length || none) findings.push(found(DOCKER_ENTRY, file, `${file} ${RUNTIME_STAGE} stage has no process HEALTHCHECK; a ${kind} app serves nothing, so its healthcheck probes its process.`, { kind }));
  if (exposes.length) findings.push(found(DOCKER_ENTRY, file, `${file} ${RUNTIME_STAGE} stage EXPOSEs ${exposes.join(', ')}; a ${kind} app listens on nothing.`, { exposes }));
  return findings;
}

function entryHealthFindings(file: string, runtime: Parsed, side: string, kind: string, transports: readonly string[] | undefined, exposes: Parsed, health: Parsed, none: Parsed) {
  if (side === 'fe' || hasHttpListener({ kind, ...(transports === undefined ? {} : { transports }) })) return listenerHealthFindings(file, runtime, exposes, health, none);
  if (BE_KINDS_ONE_SHOT.has(kind)) return oneShotHealthFindings(file, kind, exposes, none);
  return processHealthFindings(file, kind, exposes, health, none);
}

/** `be-ready-real` strengthens only HTTP-serving API/server images: a constant success or an absent/local-unreachable live route is refused. */
function healthReachabilityFindings({ repoRoot, file, parsed, side, app, kind, transports, ts }: { repoRoot: string; file: string; parsed: Parsed; side: string; app: Parsed; kind: string; transports?: readonly string[]; ts: Ts | null }) {
  if (side !== 'be' || !isHttpApp({ kind, ...(transports === undefined ? {} : { transports }) }) || !ts) return [];
  const runtime = parsed.stages.at(-1);
  if (runtime?.name !== RUNTIME_STAGE) return [];
  const health = instructionsOf(runtime, 'HEALTHCHECK').at(-1);
  if (!health || /^NONE\b/i.test(health.text)) return [];
  const body = health.text.replace(/^(?:--\S+\s+)*CMD\s+/i, '');
  const port = envOf(runtime).get('PORT') ?? DEFAULT_PORT;
  if (healthProbeReachesLive({ repoRoot, app, ts, body, port })) return [];
  return [found(DOCKER_HEALTHCHECK_FAKE, file, `${file}:${health.line} the API HEALTHCHECK must request its reachable /health/live route on the runtime's local port and fail when the probe fails; a constant-success command or a URL without a registered live route does not probe this app.`, { line: health.line })];
}

/** `docker-entry`: the config the app builds with, its own or the one its re-exports lead to, asks Next for the standalone output. */
function standaloneFindings({ repoRoot, tracked, file, app, ts }: { repoRoot: string; tracked: readonly string[]; file: string; app: Parsed; ts: Ts | null }) {
  const config = `fe/apps/${app}/next.config.ts`;
  const text = readText(repoRoot, config);
  if (text === null || !ts) return [];
  const target = configTarget({ ts, repoRoot, tracked, config, text });
  const ships = `the runtime stage of ${file} ships the standalone output`;
  if ('nowhere' in target) return [found(DOCKER_ENTRY, config, `${config} re-exports a config and the chain leads nowhere: ${target.nowhere}; ${ships}, so point the re-export at a file that sets \`output: "standalone"\`.`, { expected: 'standalone' })];
  if (nextOutput(ts, target.text) === 'standalone') return [];
  const subject = target.file === config ? `${config} does not set` : `${config} re-exports ${target.file}, which does not set`;
  return [found(DOCKER_ENTRY, config, `${subject} \`output: "standalone"\`; ${ships}.`, { expected: 'standalone' })];
}

function nextEntryFindings({ repoRoot, tracked, file, parsed, app, project, ts }: { repoRoot: string; tracked: readonly string[]; file: string; parsed: Parsed; app: Parsed; project: Parsed; ts: Ts | null }) {
  const findings = [];
  const build = parsed.stages.find((stage: Parsed) => stage.name === BUILD_STAGE);
  const filter = `--filter=@${project}/${app}`;
  const builds = build && commandsOf(build).some((command: Parsed) => command.words.some((word: string) => word === 'turbo' || word.endsWith('/turbo')) && command.words.includes('build') && command.words.includes(filter));
  if (!builds) findings.push(found(DOCKER_ENTRY, file, `${file} ${BUILD_STAGE} stage does not run \`turbo run build ${filter}\`; a Next image builds its own workspace (and the packages it imports) through turbo.`, { expected: filter }));
  findings.push(...standaloneFindings({ repoRoot, tracked, file, app, ts }));
  return findings;
}

/** The options of Node that take the next word as their value; one written `--name=value` is a single word. */
const NODE_VALUE_OPTIONS = new Set(['--import', '--require', '-r', '--loader', '--experimental-loader', '--conditions', '-C']);

/** The file an exec form runs with node: the first word after Node's own options and their values; null when the command is not node. */
function nodeEntryOf(exec: readonly string[] | null): string | null {
  if (exec?.[0] !== 'node') return null;
  let at = 1;
  while (exec[at]?.startsWith('-') === true) at += NODE_VALUE_OPTIONS.has(exec[at] as string) ? 2 : 1;
  return exec[at] ?? null;
}

/** `docker-entry`: the entry, the port and the health of the runtime. */
function entryFindings({ repoRoot, tracked, file, parsed, side, app, kind, transports, project, ts }: { repoRoot: string; tracked: readonly string[]; file: string; parsed: Parsed; side: string; app: Parsed; kind: string; transports?: readonly string[]; project: Parsed; ts: Ts | null }) {
  const findings: Finding[] = [];
  const runtime = parsed.stages.at(-1);
  if (runtime?.name !== RUNTIME_STAGE) return findings;
  const entry = side === 'be' ? beEntry(app) : feEntry(app);
  const starts = [...instructionsOf(runtime, 'ENTRYPOINT'), ...instructionsOf(runtime, 'CMD')].map((item) => execForm(item.text));
  if (!starts.some((exec) => nodeEntryOf(exec) === entry)) findings.push(found(DOCKER_ENTRY, file, `${file} ${RUNTIME_STAGE} stage does not start \`["node", "${entry}"]\` in exec form (CMD or ENTRYPOINT); the app runs its own built entry.`, { expected: entry }));
  const exposes = instructionsOf(runtime, 'EXPOSE').flatMap((item: Parsed) => words(item.text).map((port: Parsed) => port.replace(/\/(tcp|udp)$/i, '')));
  const health = instructionsOf(runtime, 'HEALTHCHECK').map((item: Parsed) => words(item.text));
  const none = health.some((parts: string[]) => parts[0]?.toUpperCase() === 'NONE');
  findings.push(...entryHealthFindings(file, runtime, side, kind, transports, exposes, health, none));
  if (side === 'fe') findings.push(...nextEntryFindings({ repoRoot, tracked, file, parsed, app, project, ts }));
  return findings;
}

/** The image reference of a FROM with its build arguments resolved against the ARG defaults before the first FROM; null when one cannot be. */
function resolvedImage(parsed: Parsed, image: string) {
  const defaults = new Map();
  for (const item of parsed.preamble.filter((entry: Parsed) => entry.keyword === 'ARG')) {
    const [name, ...rest] = words(item.text)[0]?.split('=') ?? [];
    if (name && rest.length) defaults.set(name, rest.join('='));
  }
  let unresolved = false;
  const text = image.replace(/\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*)/g, (whole: Parsed, braced: Parsed, bare: Parsed) => {
    const value = defaults.get(braced ?? bare);
    if (value === undefined) unresolved = true;
    return value ?? whole;
  });
  return unresolved ? null : text;
}

/** `docker-base-pin`: every FROM is a prior stage, the canon node image, or an image pinned by digest. */
function pinFindings(file: string, parsed: Parsed) {
  const findings = [];
  const earlier = new Set();
  for (const stage of parsed.stages) {
    const image = resolvedImage(parsed, stage.image);
    const ok = image !== null && (earlier.has(image) || image === NODE_IMAGE || DIGEST.test(image));
    if (!ok) findings.push(found(DOCKER_BASE_PIN, file, `${file}:${stage.line} stage ${stage.name ?? stage.index} starts FROM ${stage.image}; the base is ${NODE_IMAGE} (the one node image of the canon), a prior stage, or an image pinned by @sha256 digest. A moving tag changes the image without a change of this file.`, { line: stage.line, image: stage.image, expected: NODE_IMAGE }));
    if (stage.name) earlier.add(stage.name);
  }
  return findings;
}

const isCredentialName = (name: string) => !name.startsWith('NEXT_PUBLIC_') && name.split('_').some((part: Parsed) => CREDENTIAL_PARTS.has(part.toUpperCase()));
const isSecretPath = (source: Parsed) => {
  const segments = source.split('/').filter((part: Parsed) => part && part !== '.');
  const base = segments.at(-1) ?? '';
  const env = base.startsWith('.env') && base !== '.env.example';
  return env || segments.some((segment: Parsed) => SECRET_FOLDERS.has(segment)) || SECRET_SUFFIXES.some((suffix) => base.endsWith(suffix)) || base.startsWith('kubeconfig');
};

function copySecretFindings(file: string, item: Parsed) {
  const findings: Finding[] = [];
  const parts = words(item.text);
  if (parts.some((part: Parsed) => part.startsWith('--from='))) return findings;
  const sources = parts.filter((part: Parsed) => !part.startsWith('--')).slice(0, -1);
  for (const source of sources) {
    if (/^https?:\/\//i.test(source)) findings.push(found(DOCKER_SECRETS, file, `${file}:${item.line} ADD of a URL (${source}); a download is a checksum-verified stage, never an ADD.`, { line: item.line, source }));
    else if (isSecretPath(source)) findings.push(found(DOCKER_SECRETS, file, `${file}:${item.line} ${item.keyword} of ${source}, which holds secret material; credentials are mounted at run time, never copied into an image.`, { line: item.line, source }));
  }
  return findings;
}

function variableSecretFindings(file: string, item: Parsed) {
  const findings = [];
  const parts = words(item.text);
  const names = item.keyword === 'ENV' && parts.length >= 2 && !(parts[0] as string).includes('=') ? [parts[0]] : parts.map((part: Parsed) => part.split('=')[0]);
  for (const name of names) if (isCredentialName(name)) findings.push(found(DOCKER_SECRETS, file, `${file}:${item.line} ${item.keyword} ${name} names a credential; an image carries none (an ARG or ENV stays in the image history). Mount it at run time; only NEXT_PUBLIC_* values, which are published by design, are build arguments.`, { line: item.line, name }));
  return findings;
}

/** `docker-secrets`: no secret enters an image. */
function secretFindings(file: string, parsed: Parsed) {
  const findings = [];
  for (const item of parsed.instructions) {
    if (item.keyword === 'COPY' || item.keyword === 'ADD') findings.push(...copySecretFindings(file, item));
    else if (item.keyword === 'ARG' || item.keyword === 'ENV') findings.push(...variableSecretFindings(file, item));
  }
  return findings;
}

/** The TypeScript compiler of the app (else of the runtime), or null. */
const typescriptFor = (repoRoot: string) => loadTypescript(repoRoot, HERE);

/** The findings of the docker rules over the tracked paths `files` (app-relative) of the app at `repoRoot`. */
export function dockerFindings({ repoRoot, files, repo }: { repoRoot: string; files: string[]; repo: Repo }) {
  if (!repo?.sides) return [];
  const tracked = new Set(files);
  const apps = [
    ...repo.sides.be.apps.map((entry: Parsed) => ({ side: 'be', app: entry.name, kind: entry.kind, transports: entry.transports as readonly string[] | undefined })),
    ...repo.sides.fe.apps.map((entry: Parsed) => ({ side: 'fe', app: entry.name, kind: entry.kind, transports: undefined as readonly string[] | undefined })),
  ];
  const ts = apps.some((entry) => entry.side === 'fe' || isHttpApp(entry)) ? typescriptFor(repoRoot) : null;
  const readsContracts = (repo.sides.fe.reads ?? []).includes(`${CONTRACTS}/`);
  const holdsContracts = files.some((name) => name.startsWith(`${CONTRACTS}/`));
  return apps.flatMap(({ side, app, kind, transports }) => {
    const file = dockerfilePath(side, app);
    if (!tracked.has(file)) return [];
    const text = readText(repoRoot, file);
    if (text === null) return [found(DOCKER_STAGES, file, `${file} is not readable text.`)];
    const parsed = parseDockerfile(text);
    return [
      ...contextFindings(file, parsed, side, app),
      ...(side === 'fe' && kind === 'next' && readsContracts ? contractCopyFindings(file, parsed, holdsContracts) : []),
      ...stageFindings(file, parsed, side, kind),
      ...entryFindings({ repoRoot, tracked: files, file, parsed, side, app, kind, ...(transports === undefined ? {} : { transports }), project: repo.project, ts }),
      ...healthReachabilityFindings({ repoRoot, file, parsed, side, app, kind, ...(transports === undefined ? {} : { transports }), ts }),
      ...pinFindings(file, parsed),
      ...secretFindings(file, parsed),
    ];
  });
}
