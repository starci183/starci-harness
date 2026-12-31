// be-compose-jobs.mts - a job's processor and step files (BE_JOB_SHAPE; what one step file holds is the mold of its slot), the
// chain a `defineJob` declares (BE_JOB_NEXT_DECLARED) and the app's one job-progress door (BE_JOB_PROGRESS_SHAPE).
import fs from 'node:fs';
import path from 'node:path';
import { calledName, classesIn, type Origin } from '../ask.mjs';
import type { Judging, TreeRule } from '../rule.mjs';
import type { TreeFile } from '../side-tree.mjs';
import { isTestWorldSlot } from '../../test-world-slot.mjs';
import { atOf, type At, type Class, type Value, type Written } from '../skeleton.mjs';
import { declaredAt, entryNamed, isFrom, stringOf, walkFile } from './be-compose-shared.mjs';

const isJobsPlatform = ({ ask }: Judging, rel: string): boolean => !rel.startsWith('../') && ask.tierOf(rel) === 'platform'
  && (ask.classify(rel).bindings?.['capability'] ?? ask.ownerOf(rel)?.split('/').pop()) === 'jobs';

/** The classes of a file with the place of their statement. */
const placedClasses = (file: TreeFile): { item: Class; at: At }[] => {
  const places = new Map(file.skeleton.declarations.flatMap(declaration => (declaration.is === 'class' ? [[declaration.class, declaration.at] as const] : [])));
  return classesIn(file.skeleton).map(item => ({ item, at: places.get(item) ?? item.at }));
};

const judgeJobFile = (judging: Judging, file: TreeFile): void => {
  const { ask, report } = judging;
  const { rel } = file;
  const base = path.posix.basename(rel);
  const isProcessor = base.endsWith('.processor.ts');
  const isStep = base.endsWith('.step.ts');
  const { slot, bindings } = ask.classify(rel);
  // A step file in its folder is the mold of slot be.feature.jobs.steps.
  if (isStep && slot === 'be.feature.jobs.steps') return;
  const inJob = slot === 'be.feature.jobs.queue';
  const stem = base.slice(0, -'.processor.ts'.length);
  const job = bindings?.['job'];
  const inPlatform = isJobsPlatform(judging, rel);
  const classes = placedClasses(file);
  const say = (at: At, message: string): void => { report('BE_JOB_SHAPE', rel, at, message); };
  for (const { item, at } of classes) {
    const name = item.name ?? 'this class';
    const extended = item.extends ? declaredAt(judging, rel, item.extends.value) : null;
    const implementsStep = ask.isPlatform((item.implements ?? []).flatMap(type => ask.origins(rel, type)), 'JobStep', 'jobs');
    if (isProcessor && !inPlatform) {
      if (!inJob) say(at, `\`${name}\` is in a \`.processor.ts\` file outside \`features/jobs/<job>/transport/queue/\`. A job processor lives only in the queue transport of its job, so the jobs kind stays one place.`);
      else {
        if (job !== undefined && job !== stem) say(at, `The processor of job \`${job}\` is \`${job}.processor.ts\`, but this file is \`${stem}.processor.ts\`.`);
        if (!ask.isPlatform([extended], 'FencedProcessor', 'jobs')) say(at, `\`${name}\` is a job processor that does not extend \`FencedProcessor\` of \`@starci/jobs\`. The base class claims the job with a bumped fencing token and settles it through the guarded writes; a processor without it has no fence.`);
      }
    }
    const misplaced = `\`${name}\` implements \`JobStep\` outside \`features/jobs/<job>/steps/<step>.step.ts\`.`;
    if (isStep || (implementsStep && !inPlatform)) say(at, misplaced);
  }
  if (isProcessor && inJob && classes.length !== 1) say(classes[1]?.at ?? atOf(1, 1), `\`${base}\` declares ${String(classes.length)} classes. A processor file of a job declares exactly one class, the processor itself.`);
};

const JOB_SHAPE: TreeRule = {
  codes: ['BE_JOB_SHAPE'], sides: ['be'],
  judge(judging) {
    for (const file of judging.tree.sources.values()) if (!file.package?.nivoos) judgeJobFile(judging, file);
  },
};

/** One `defineJob({…})` of the queues slot. */
interface Definition { readonly rel: string; readonly object: Value }

const definitionsOf = (judging: Judging): Definition[] => {
  const found: Definition[] = [];
  for (const { rel, skeleton } of judging.tree.sources.values()) {
    if (judging.ask.slotOf(rel) !== 'be.queues') continue;
    walkFile(skeleton, (value) => {
      if (value.is !== 'call' || value.of.is !== 'name') return;
      const [object] = value.args;
      if (object?.is === 'object' && judging.ask.isPlatform([judging.ask.origin(rel, value.of.name)], 'defineJob', 'jobs')) found.push({ rel, object });
    });
  }
  return found;
};

const SHAPE = '`next` of a job declaration is an array literal of job names. A computed, spread or variable list hides which jobs the job may enqueue, and the queue platform refuses an enqueue its `next` does not list; write the names out.';

const JOB_NEXT: TreeRule = {
  codes: ['BE_JOB_NEXT_DECLARED'], sides: ['be'],
  judge(judging) {
    const definitions = definitionsOf(judging);
    const declared = new Set(definitions.flatMap(({ rel, object }) => stringOf(judging, rel, entryNamed(object, 'name')?.value) ?? []));
    for (const { rel, object } of definitions) {
      const next = entryNamed(object, 'next')?.value;
      if (!next) continue;
      const say = (at: At, message: string): void => { judging.report('BE_JOB_NEXT_DECLARED', rel, at, message); };
      if (next.is !== 'array') { say(next.at, SHAPE); continue; }
      for (const entry of next.items) {
        if (entry.is === 'spread' || (entry.is === 'other' && entry.syntax === 'OmittedExpression')) { say(entry.at, SHAPE); continue; }
        const name = stringOf(judging, rel, entry);
        if (name === null) say(entry.at, 'This `next` entry is not a statically readable job name (a string literal or an enum member). Name the job the way its own `defineJob` does, so the chain can be read from the declarations.');
        else if (!declared.has(name)) say(entry.at, `\`next\` lists the job \`${name}\`, but no \`defineJob\` of the program declares a job of that name. A chain is the jobs the declarations name: declare the next job, or delete the entry.`);
      }
    }
  },
};

/** The one door of the app for job progress, from the side root. */
const PROGRESS_DOOR = 'src/features/realtime/job-progress/transport/sse/job-progress.controller.ts';
const PROGRESS_FOLDER = '/src/features/realtime/job-progress/';
const PROGRESS = 'BE_JOB_PROGRESS_SHAPE';

const isUndefined = (value: Value): boolean => value.is === 'name' && value.name === 'undefined';

/** The written type of what `topic` returns, with the file it is written in; null when the declaration of `topic` cannot be seen. */
const topicResult = (judging: Judging, rel: string, value: Value): { rel: string; result: Written | undefined } | null => {
  if (value.is === 'function') return { rel, result: value.result };
  if (value.is !== 'name') return value.is === 'call' || value.is === 'member' ? null : { rel, result: undefined };
  const origin: Origin | null = declaredAt(judging, rel, value);
  if (!origin?.file) return null;
  for (const item of origin.declarations) {
    if (item.is === 'function') return { rel: origin.file, result: item.result };
    if (item.is === 'variable') {
      if (item.type?.is === 'function') return { rel: origin.file, result: item.type.result };
      return item.value ? topicResult(judging, origin.file, item.value) : null;
    }
  }
  return null;
};

const judgeTopics = (judging: Judging, definitions: readonly Definition[], hasDoor: boolean): void => {
  for (const { rel, object } of definitions) {
    const progress = entryNamed(object, 'progress');
    if (!progress) continue;
    const given = progress.value;
    if (!isUndefined(given) && !hasDoor) judging.report(PROGRESS, rel, progress.at, `This job declares \`progress\` but the app has no job-progress door, so nobody can follow it. Add the one door of the app, \`be/${PROGRESS_DOOR}\`, or delete \`progress\`.`);
    if (given.is !== 'object') continue;
    const topic = entryNamed(given, 'topic');
    const answer = topic ? topicResult(judging, rel, topic.value) : { rel, result: undefined };
    if (!answer || judging.ask.isPlatform(judging.ask.origins(answer.rel, answer.result), 'JobProgressTopic', 'jobs')) continue;
    judging.report(PROGRESS, rel, topic?.at ?? given.at, 'The `progress.topic` of this job does not return a `JobProgressTopic` of `@starci/jobs`. A progress topic is principal first, then the chain root, so a client can only read what its principal owns: build it with a function whose declared return type is `JobProgressTopic`, never an object literal or a string.');
  }
};

/** A constructor parameter or a decorated property typed as the follow service of `@starci/jobs`. */
const followersOf = (judging: Judging, rel: string, item: Class): { name: string; at: At }[] => [
  ...item.members.find(member => member.form === 'constructor')?.parameters ?? [],
  ...item.members.filter(member => member.form === 'property' && member.decorators !== undefined),
].flatMap(held => (judging.ask.origins(rel, held.type).some(origin => origin.name === 'JobFollow' && origin.module === '@starci/jobs') ? [{ name: held.name ?? '{…}', at: held.at }] : []));

/** The classes provided under `APP_GUARD` that take the follow service: the access guard of the door. */
const registeredGuards = (judging: Judging): Map<Class, string> => {
  const found = new Map<Class, string>();
  for (const { rel, skeleton } of judging.tree.sources.values()) {
    walkFile(skeleton, (value) => {
      const provide = entryNamed(value, 'provide')?.value;
      const used = entryNamed(value, 'useClass')?.value ?? entryNamed(value, 'useExisting')?.value;
      if (provide?.is !== 'name' || !used || !isFrom(judging, rel, provide.name, 'APP_GUARD', '@nestjs/core')) return;
      const written = calledName(used);
      const origin = written === null ? null : judging.ask.origin(rel, written);
      for (const item of origin?.declarations ?? []) {
        if (origin?.file && item.is === 'class' && followersOf(judging, origin.file, item.class).length > 0) found.set(item.class, origin.file);
      }
    });
  }
  return found;
};

/** A door is marked when it or a member of it carries a decorator of the capability that owns a guard. */
const isMarkedFor = ({ ask }: Judging, rel: string, door: Class, guards: ReadonlyMap<Class, string>): boolean => {
  const owners = new Set([...guards.values()].map(file => ask.ownerOf(file)));
  return [...(door.decorators ?? []), ...door.members.flatMap(member => member.decorators ?? [])].some((decorator) => {
    const file = ask.origin(rel, decorator.name)?.file;
    const owner = file ? ask.ownerOf(file) : null;
    return owner !== null && owners.has(owner);
  });
};

const JOB_PROGRESS: TreeRule = {
  codes: [PROGRESS], sides: ['be'],
  judge(judging) {
    const definitions = definitionsOf(judging);
    judgeTopics(judging, definitions, fs.existsSync(path.join(judging.tree.config.root, ...PROGRESS_DOOR.split('/'))));
    const isFollowed = definitions.some(({ object }) => {
      const value = entryNamed(object, 'progress')?.value;
      return value !== undefined && !isUndefined(value);
    });
    const guards = registeredGuards(judging);
    for (const file of judging.tree.sources.values()) {
      const { rel } = file;
      const slashed = `/${rel}`;
      if (slashed.endsWith(`/${PROGRESS_DOOR}`)) {
        if (!isFollowed) judging.report(PROGRESS, rel, atOf(1, 1), 'This job-progress door has nothing to follow: no `defineJob` of the program declares `progress`. Declare `progress: { topic }` on the job a person watches, or delete the door.');
        for (const { item, at } of placedClasses(file)) {
          if (guards.size === 0 || !isMarkedFor(judging, rel, item, guards)) judging.report(PROGRESS, rel, at, 'This job-progress door has no access guard before it. A refusal from inside the stream answers 200 with an error event once an interceptor stands before the door, so the client comes back for ever. Register a guard that awaits `JobFollow.assertMayFollow` as an `APP_GUARD` of the api app, after `AuthGuard`, and mark the door with the decorator of the capability that owns that guard.');
        }
      }
      if (slashed.includes(PROGRESS_FOLDER) || isJobsPlatform(judging, rel) || isTestWorldSlot(judging.ask.slotOf(rel))) continue;
      for (const item of classesIn(file.skeleton)) {
        if (guards.has(item)) continue;
        for (const { name, at } of followersOf(judging, rel, item)) judging.report(PROGRESS, rel, at, `\`${name}\` follows jobs outside the app's one job-progress door. Delete it: a client follows jobs through \`features/realtime/job-progress/\`, which takes the roots of any job that declares \`progress\`.`);
      }
    }
  },
};

export const COMPOSE_JOB_RULES: readonly TreeRule[] = [JOB_SHAPE, JOB_NEXT, JOB_PROGRESS];
