// starci app add job-progress - the one job-progress door of an app (`be-job-progress-shape`): the SSE controller under features/realtime/job-progress, the
// job-follow capability that says who may follow (domain/job-follow: access rule, mark, guard), and what the api app must register beside
// them: the access as `followAccess` of JobsModule, the guard as an APP_GUARD after AuthGuard, and the error kinds and messages of
// @starci/jobs, without which a refused follower is answered 500 and not 403.
import fs from 'node:fs';
import path from 'node:path';
import { TEMPLATES_DIR } from '../managed/index.mjs';
import { compositionCode } from './add-compose.mjs';
import { ScaffoldError } from './service.mjs';

const TEMPLATES = path.join(TEMPLATES_DIR, 'be', 'patterns', 'job-progress');
const DOOR = 'be/src/features/realtime/job-progress';
const FOLLOW = 'be/src/modules/domain/job-follow';

const FILES: ReadonlyArray<readonly [target: string, template: string]> = [
  [`${DOOR}/index.ts`, 'door/index.ts.tpl'],
  [`${DOOR}/transport/sse/job-progress.controller.ts`, 'door/controller.ts.tpl'],
  [`${DOOR}/transport/sse/job-progress.controller.spec.ts`, 'door/controller.spec.ts.tpl'],
  [`${DOOR}/transport/sse/job-progress-sse.module.ts`, 'door/sse.module.ts.tpl'],
  [`${DOOR}/transport/sse/job-progress-sse.module-definition.ts`, 'door/sse.module-definition.ts.tpl'],
  [`${DOOR}/transport/sse/job-progress-sse.options.ts`, 'door/sse.options.ts.tpl'],
  [`${FOLLOW}/index.ts`, 'follow/index.ts.tpl'],
  [`${FOLLOW}/job-follow-access.service.ts`, 'follow/access.service.ts.tpl'],
  [`${FOLLOW}/job-follow-access.service.spec.ts`, 'follow/access.service.spec.ts.tpl'],
  [`${FOLLOW}/job-follow-roots.policy.ts`, 'follow/roots.policy.ts.tpl'],
  [`${FOLLOW}/job-follow.decorators.ts`, 'follow/decorators.ts.tpl'],
  [`${FOLLOW}/job-follow.guard.ts`, 'follow/guard.ts.tpl'],
  [`${FOLLOW}/job-follow.guard.spec.ts`, 'follow/guard.spec.ts.tpl'],
  [`${FOLLOW}/job-follow.module.ts`, 'follow/module.ts.tpl'],
  [`${FOLLOW}/job-follow.module-definition.ts`, 'follow/module-definition.ts.tpl'],
  [`${FOLLOW}/job-follow.options.ts`, 'follow/options.ts.tpl'],
];

/** What platform/jobs passes on for the door's refusals to be described; the messages of the package hold the queue's codes too. */
const JOBS_EXPORTS = ['JOBS_ERROR_KINDS', 'JOBS_MESSAGES', 'QUEUE_ERROR_KINDS'] as const;

/** What the follow service of the door is typed by. */
const FOLLOW_TYPES = ['JobFollow', 'JobFollowAccess', 'JobFollowMessage', 'JobFollowRequest', 'JobProgressTopic'] as const;

/** The app's own injector of the follow service, which the door gives platform/jobs. */
const INJECT_JOB_FOLLOW = `
/** Injects the follow service of the jobs: the job-progress door and its guard. Parameter type: JobFollow. */
export const InjectJobFollow = (): TypedParameterDecorator<JobFollow> => injector<JobFollow>(JOB_FOLLOW)
`;

/** The members the compose groups of the api app gain. */
export const JOB_PROGRESS_MEMBERS = Object.freeze({
  domain: [{ importLine: 'import { JobFollowModule } from "@modules/domain/job-follow"', entry: 'JobFollowModule.register({ isGlobal: true })' }],
  api: [{ importLine: 'import { JobProgressSseModule } from "@features/realtime/job-progress"', entry: 'JobProgressSseModule.register({})' }],
});

interface Patch {
  readonly file: string;
  text: string;
}

const read = (file: string): string => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

/** Puts `names` at the head of the array that `opening` opens. */
const prepend = (text: string, opening: RegExp, names: readonly string[]): string | null => {
  const found = opening.exec(compositionCode(text));
  if (!found) return null;
  const end = found.index + found[0].length;
  const at = text[end] === ' ' ? end + 1 : end;
  const indent = /^\n([ \t]*)/.exec(text.slice(at))?.[1];
  const added = indent === undefined ? `${names.join(', ')}, ` : names.map((name) => `\n${indent}${name},`).join('');
  return `${text.slice(0, at)}${added}${text.slice(at)}`;
};

/** Imports `names` from `module`: into the value import of that module the file already has, else on a new line after the last import. */
const importNames = (text: string, module: string, names: readonly string[]): string => {
  const lines = text.split('\n');
  const own = lines.findIndex((line) => line.startsWith('import { ') && line.replace(/;$/, '').endsWith(` } from "${module}"`));
  if (own < 0) {
    const last = lines.reduce((found, each, index) => (each.startsWith('import ') ? index : found), -1);
    lines.splice(last + 1, 0, `import { ${names.join(', ')} } from "${module}"`);
  } else {
    const line = lines[own]!;
    const present = line.slice('import { '.length, line.indexOf(' } from ')).split(',').map((name) => name.trim());
    lines[own] = `import { ${[...new Set([...present, ...names])].join(', ')} } from "${module}"${line.endsWith(';') ? ';' : ''}`;
  }
  return lines.join('\n');
};

/** The one file of the api app whose code holds `opening`, among app.module.ts and compose/. */
const fileHolding = (appSrc: string, opening: RegExp): string | null => {
  const compose = path.join(appSrc, 'compose');
  const candidates = [path.join(appSrc, 'app.module.ts'), ...(fs.existsSync(compose) ? fs.readdirSync(compose).filter((name) => name.endsWith('.ts')).map((name) => path.join(compose, name)) : [])];
  return candidates.find((file) => fs.existsSync(file) && opening.test(compositionCode(read(file)))) ?? null;
};

/**
 * Plans the door before anything is written: its files and the edits of the api app. An app that cannot take the door is refused whole.
 *
 * @returns apply() writes the files and edits and returns the app-relative paths.
 */
export function planJobProgress({ repoRoot, app }: { repoRoot: string, app: string }): { apply(): string[] } {
  const at = (relative: string): string => path.join(repoRoot, ...relative.split('/'));
  const jobsIndex = at('be/src/modules/platform/jobs/index.ts');
  if (!fs.existsSync(jobsIndex)) throw new ScaffoldError('HFS_ADD_JOB_PROGRESS_NO_JOBS', 'add job-progress follows the jobs of @starci/jobs, and this app has no platform/jobs: add the job first (starci app add job <name>)');
  const taken = FILES.filter(([target]) => fs.existsSync(at(target))).map(([target]) => target);
  if (taken.length) throw new ScaffoldError('HFS_ADD_EXISTS', `add job-progress would overwrite ${taken.join(', ')}`);
  const appSrc = at(`be/apps/${app}/src`);
  const patches = new Map<string, Patch>();
  const patchOf = (file: string): Patch => patches.get(file) ?? patches.set(file, { file, text: read(file) }).get(file)!;
  const edit = (opening: RegExp, names: readonly string[], module: string, imported: readonly string[], missing: string): void => {
    const file = fileHolding(appSrc, opening);
    if (file === null) throw new ScaffoldError('HFS_ADD_WIRE_MISSING', `add job-progress needs ${missing} in be/apps/${app}/src (app.module.ts or compose/)`);
    const patch = patchOf(file);
    patch.text = prepend(patch.text, opening, names)!;
    patch.text = importNames(patch.text, module, imported);
  };

  edit(/JobsModule\.register\(\{/, ['followAccess: JobFollowAccessService'], '@modules/domain/job-follow', ['JobFollowAccessService'],
    '`JobsModule.register({ ... })` of platform/jobs (with `mode: "client"` when the api app only writes jobs)');
  edit(/\bkinds:\s*\[/, ['JOBS_ERROR_KINDS', 'QUEUE_ERROR_KINDS'], '@modules/platform/jobs', ['JOBS_ERROR_KINDS', 'QUEUE_ERROR_KINDS'], 'the `kinds` of `ErrorsModule.register`');
  edit(/\bbundles:\s*\[/, ['JOBS_MESSAGES'], '@modules/platform/jobs', ['JOBS_MESSAGES'], 'the `bundles` of `I18nModule.register`');

  const root = path.join(appSrc, 'app.module.ts');
  const lines = patchOf(root).text.split('\n');
  const authGuard = compositionCode(lines.join('\n')).split('\n').findIndex((line) => /\{\s*provide: APP_GUARD, useClass: AuthGuard\s*\}/.test(line));
  if (authGuard < 0) throw new ScaffoldError('HFS_ADD_WIRE_MISSING', `add job-progress registers its guard after \`{ provide: APP_GUARD, useClass: AuthGuard }\`, which be/apps/${app}/src/app.module.ts does not list`);
  lines.splice(authGuard + 1, 0, `${/^[ \t]*/.exec(lines[authGuard]!)![0]}{ provide: APP_GUARD, useClass: JobFollowGuard },`);
  patchOf(root).text = importNames(lines.join('\n'), '@modules/domain/job-follow', ['JobFollowGuard']);

  const decorators = jobsIndex.replace(/index\.ts$/, 'jobs.decorators.ts');
  const own = read(decorators);
  if (!/\bInjectJobFollow\b/.test(compositionCode(own))) {
    patches.set(decorators, { file: decorators, text: importNames(importNames(`${own.trimEnd()}\n${INJECT_JOB_FOLLOW}`, '@starci/jobs', ['JOB_FOLLOW', 'type JobFollow']), '@modules/platform/composition', ['injector', 'type TypedParameterDecorator']) });
  }
  // the app's own injector stands where an earlier platform/jobs passed on the package's: a raw injection decorator of a package is refused where it is used
  const before = read(jobsIndex);
  let index = before.replace(/^export \{([^}]*)\} from "@starci\/jobs"/m, (line, names: string) => {
    const kept = names.split(',').map((name) => name.trim()).filter((name) => name && name !== 'InjectJobFollow');
    return kept.length === names.split(',').filter((name) => name.trim()).length ? line : `export { ${kept.join(', ')} } from "@starci/jobs"`;
  }).trimEnd();
  const added: string[] = [];
  if (!/\bInjectJobFollow\b[^}]*\} from "\.\/jobs\.decorators"/.test(index)) added.push('export { InjectJobFollow } from "./jobs.decorators"');
  const types = FOLLOW_TYPES.filter((name) => !new RegExp(String.raw`\b${name}\b`).test(compositionCode(index)));
  if (types.length) added.push(`export type { ${types.join(', ')} } from "@starci/jobs"`);
  const wanted = JOBS_EXPORTS.filter((name) => !new RegExp(String.raw`\b${name}\b`).test(compositionCode(index)));
  if (wanted.length) added.push(`export { ${wanted.join(', ')} } from "@starci/jobs"`);
  index = `${[index, ...added].join('\n')}\n`;
  if (index !== before) patches.set(jobsIndex, { file: jobsIndex, text: index });

  return {
    apply() {
      for (const [target, template] of FILES) {
        fs.mkdirSync(path.dirname(at(target)), { recursive: true });
        fs.writeFileSync(at(target), fs.readFileSync(path.join(TEMPLATES, ...template.split('/')), 'utf8'));
      }
      for (const patch of patches.values()) fs.writeFileSync(patch.file, `${patch.text.trimEnd()}\n`);
      return [...FILES.map(([target]) => target), ...[...patches.keys()].map((file) => path.relative(repoRoot, file).replaceAll('\\', '/'))];
    },
  };
}
