import fs from 'node:fs';
import path from 'node:path';
import type { ClassDeclaration, Declaration, Expression, Node, ObjectLiteralElementLike, ObjectLiteralExpression, Type } from 'typescript';
import { canonical } from './config.mjs';
import type { ArchitectureConfig } from './config.mjs';
import { relativePath } from './typescript.mjs';
import type { TypeContext } from './type-context.mjs';
import type { ArchitectureViolation, CheckInput } from './hfs-graph.mjs';
import { allMoldSources, inTestWorld, isOwnedOrigin, isPlatformOwner, moldSources, originsOfType, packageMoldSources, packageOfDeclaration, resolved, type MoldSource } from './mold-sources.mjs';
import { sourceLocation } from '../../lib/ts-ast.mjs';

/**
 * `be-job-next-declared` `job-next-declared` (BE_JOB_NEXT_DECLARED) and the mold of `be-job-progress-shape` `job-progress-shape` (BE_JOB_PROGRESS_SHAPE): what a
 * `defineJob` declaration says must match other places. `next` names declared jobs, `progress.topic` returns the
 * `JobProgressTopic`, and a job with progress has the app's one job-progress door, which has a job to follow, stands behind a
 * registered guard, and is the only place that follows. What a function body does with the hub or in the door is lint's.
 */
export const JOB_NEXT_DECLARED_RULE_IDS = ['BE_JOB_NEXT_DECLARED'];
export const JOB_PROGRESS_RULE_IDS = ['BE_JOB_PROGRESS_SHAPE'];

/** The one door of the app for job progress, from the side root. */
const PROGRESS_DOOR = 'src/features/realtime/job-progress/transport/sse/job-progress.controller.ts';
/** The folder of the one job-progress door: the only place of a feature that asks the follow service. */
const PROGRESS_FOLDER = '/src/features/realtime/job-progress/';
const FOLLOW_CALLS: ReadonlySet<string> = new Set(['assertMayFollow', 'follow']);

/** One `defineJob` call with the object literal it declares. */
interface Definition {
  source: MoldSource;
  call: Node;
  object: ObjectLiteralExpression;
}

/** Visits every node of a source file. */
function walk(context: TypeContext, root: Node, visit: (node: Node) => void): void {
  const step = (node: Node): void => { visit(node); context.ts.forEachChild(node, step); };
  step(root);
}

/** The member `name` of an object literal (assignment, shorthand or method), or undefined. */
function memberOf(context: TypeContext, object: ObjectLiteralExpression, name: string): ObjectLiteralElementLike | undefined {
  const { ts } = context;
  return object.properties.find((property) => property.name !== undefined && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) && property.name.text === name);
}

/** The initializer of a `name: value` member, or undefined: the form the declaration-wide scans read. */
function assignedValue(context: TypeContext, object: ObjectLiteralExpression, name: string): Expression | undefined {
  const member = memberOf(context, object, name);
  return member && context.ts.isPropertyAssignment(member) && context.ts.isIdentifier(member.name) ? member.initializer : undefined;
}

/** The type a member's value has. */
function memberType(context: TypeContext, source: MoldSource, member: ObjectLiteralElementLike): Type | undefined {
  const { ts } = context;
  if (ts.isPropertyAssignment(member)) return source.checker.getTypeAtLocation(member.initializer);
  if (ts.isShorthandPropertyAssignment(member)) {
    const symbol = source.checker.getShorthandAssignmentValueSymbol(member);
    return symbol && source.checker.getTypeOfSymbolAtLocation(symbol, member);
  }
  return source.checker.getTypeAtLocation(member);
}

/** The declarations a name stands for, after import and re-export aliases. */
function declarationsOf(context: TypeContext, source: MoldSource, node: Node): readonly Declaration[] {
  return resolved(context, source.checker, source.checker.getSymbolAtLocation(node))?.getDeclarations() ?? [];
}

/** Whether a callee resolves to the `defineJob` of `platform/jobs` or of `@starci/jobs`. */
function isDefineJob(config: ArchitectureConfig, context: TypeContext, source: MoldSource, callee: Expression): boolean {
  const { ts } = context;
  const target = ts.isPropertyAccessExpression(callee) ? callee.name : callee;
  const symbol = resolved(context, source.checker, source.checker.getSymbolAtLocation(target));
  if (symbol?.getName() !== 'defineJob') return false;
  return (symbol.getDeclarations() ?? []).some((declaration) => isOwnedOrigin(config,
    [{ name: 'defineJob', file: declaration.getSourceFile().fileName, module: packageOfDeclaration(context, declaration) }], 'defineJob', 'jobs'));
}

/** Every `defineJob({...})` of the queues slot. */
function definitionsOf(config: ArchitectureConfig, context: TypeContext, sources: readonly MoldSource[]): Definition[] {
  const { ts } = context;
  const found: Definition[] = [];
  for (const source of sources) {
    if (config.hfs.classifyPath(source.rel).slot !== 'be.queues') continue;
    walk(context, source.sourceFile, (node) => {
      if (!ts.isCallExpression(node) || !isDefineJob(config, context, source, node.expression)) return;
      const [object] = node.arguments;
      if (object && ts.isObjectLiteralExpression(object)) found.push({ source, call: node, object });
    });
  }
  return found;
}

const violation = (ruleId: string, source: MoldSource, node: Node | null, message: string): ArchitectureViolation =>
  ({ ruleId, path: source.rel, ...(node ? sourceLocation(source.sourceFile, node) : { line: 1, column: 1 }), message });

export function checkJobNextDeclared({ config, context: checked }: CheckInput): { violations: ArchitectureViolation[]; coverage: { status: string; files: number } } {
  const context = checked as TypeContext;
  const { ts } = context;
  const definitions = definitionsOf(config, context, moldSources(config, context));
  // Declared anywhere: read only when a judged declaration names a job.
  let known: Set<string> | null = null;
  const declared = (): Set<string> => (known ??= new Set(definitionsOf(config, context, allMoldSources(config, context)).flatMap(({ source, object }) => {
    const name = assignedValue(context, object, 'name');
    const type = name && source.checker.getTypeAtLocation(name);
    return type?.isStringLiteral() ? [type.value] : [];
  })));
  const violations: ArchitectureViolation[] = [];
  for (const { source, object } of definitions) {
    const next = memberOf(context, object, 'next');
    if (!next) continue;
    const value = ts.isPropertyAssignment(next) ? next.initializer : next;
    const report = (node: Node, message: string): void => { violations.push(violation('BE_JOB_NEXT_DECLARED', source, node, message)); };
    const shape = '`next` of a job declaration is an array literal of job names. A computed, spread or variable list hides which jobs the job may enqueue, and the queue platform refuses an enqueue its `next` does not list; write the names out.';
    if (!ts.isArrayLiteralExpression(value)) { report(value, shape); continue; }
    for (const entry of value.elements) {
      if (ts.isOmittedExpression(entry) || ts.isSpreadElement(entry)) { report(entry, shape); continue; }
      const type = source.checker.getTypeAtLocation(entry);
      if (!type.isStringLiteral()) report(entry, 'This `next` entry is not a statically readable job name (a string literal or an enum member). Name the job the way its own `defineJob` does, so the chain can be read from the declarations.');
      else if (!declared().has(type.value)) report(entry, `\`next\` lists the job \`${type.value}\`, but no \`defineJob\` of the program declares a job of that name. A chain is the jobs the declarations name: declare the next job, or delete the entry.`);
    }
  }
  return { violations, coverage: { status: 'checked', files: new Set(definitions.map((definition) => definition.source.rel)).size } };
}

/** Whether an expression is typed as the follow service of `@starci/jobs`, however the app passes the type on. */
function isJobFollow(context: TypeContext, source: MoldSource, node: Expression): boolean {
  return originsOfType(context, source.checker, source.checker.getTypeAtLocation(node)).some((origin) => origin.name === 'JobFollow' && origin.module === '@starci/jobs');
}

/** The guard classes that ask `JobFollow.assertMayFollow` and are provided under `APP_GUARD`, so they run before every handler. */
function registeredGuards(context: TypeContext, sources: readonly MoldSource[]): { key: string; file: string }[] {
  const { ts } = context;
  const found: { key: string; file: string }[] = [];
  const asksAccess = (source: MoldSource, declaration: ClassDeclaration): boolean => {
    let asks = false;
    walk(context, declaration, (node) => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'assertMayFollow'
        && isJobFollow(context, source, node.expression.expression)) asks = true;
    });
    return asks;
  };
  for (const source of sources) {
    walk(context, source.sourceFile, (node) => {
      if (!ts.isObjectLiteralExpression(node)) return;
      const provide = assignedValue(context, node, 'provide');
      const used = assignedValue(context, node, 'useClass') ?? assignedValue(context, node, 'useExisting');
      if (!provide || !used || !declarationsOf(context, source, provide).some((declaration) => (declaration as { name?: Node }).name?.getText() === 'APP_GUARD'
        && packageOfDeclaration(context, declaration) === '@nestjs/core')) return;
      for (const declaration of declarationsOf(context, source, used)) {
        if (ts.isClassDeclaration(declaration) && asksAccess(source, declaration)) found.push({ key: keyOf(declaration), file: declaration.getSourceFile().fileName });
      }
    });
  }
  return found;
}

/** A declaration's identity across programs. */
const keyOf = (node: Node): string => `${canonical(node.getSourceFile().fileName)}:${node.pos}`;

/** Whether the door class or a member of it carries a decorator of the capability that owns a guard: the mark the guard acts on. */
function isMarkedFor(config: ArchitectureConfig, context: TypeContext, source: MoldSource, door: ClassDeclaration, guards: readonly { file: string }[]): boolean {
  const { ts } = context;
  const ownerOfFile = (file: string): string | null => config.hfs.ownerOf(relativePath(config.root, canonical(file)))?.root ?? null;
  const owners = new Set(guards.map((guard) => ownerOfFile(guard.file)));
  return [door, ...door.members].flatMap((member) => (ts.canHaveDecorators(member) ? ts.getDecorators(member) ?? [] : [])).some((decorator) => {
    const callee = ts.isCallExpression(decorator.expression) ? decorator.expression.expression : decorator.expression;
    return declarationsOf(context, source, callee).some((declaration) => {
      const owner = ownerOfFile(declaration.getSourceFile().fileName);
      return owner !== null && owners.has(owner);
    });
  });
}

export function checkJobProgress({ config, context: checked }: CheckInput): { violations: ArchitectureViolation[]; coverage: { status: string; files: number } } {
  const context = checked as TypeContext;
  const { ts } = context;
  const sources = moldSources(config, context);
  const definitions = definitionsOf(config, context, sources);
  const violations: ArchitectureViolation[] = [];
  const report = (source: MoldSource, node: Node | null, message: string): void => { violations.push(violation('BE_JOB_PROGRESS_SHAPE', source, node, message)); };
  const hasDoor = fs.existsSync(path.join(config.root, ...PROGRESS_DOOR.split('/')));
  // Whether any job of the side declares progress: asked only for a judged door.
  const followed = (): boolean => definitionsOf(config, context, allMoldSources(config, context)).some(({ object }) => {
    const value = assignedValue(context, object, 'progress');
    return Boolean(value && !(ts.isIdentifier(value) && value.text === 'undefined'));
  });
  for (const { source, object } of definitions) {
    const progress = memberOf(context, object, 'progress');
    if (!progress) continue;
    const given = ts.isPropertyAssignment(progress) ? progress.initializer : null;
    if (!(given && ts.isIdentifier(given) && given.text === 'undefined') && !hasDoor) report(source, progress, `This job declares \`progress\` but the app has no job-progress door, so nobody can follow it. Add the one door of the app, \`be/${PROGRESS_DOOR}\`, or delete \`progress\`.`);
    if (!given || !ts.isObjectLiteralExpression(given)) continue;
    const topic = memberOf(context, given, 'topic');
    const signatures = (topic && memberType(context, source, topic)?.getCallSignatures()) ?? [];
    const sound = signatures.length > 0 && signatures.every((signature) => isOwnedOrigin(config,
      originsOfType(context, source.checker, source.checker.getReturnTypeOfSignature(signature)), 'JobProgressTopic', 'jobs'));
    if (!sound) report(source, topic ?? given, 'The `progress.topic` of this job does not return a `JobProgressTopic` of `@starci/jobs`. A progress topic is principal first, then the chain root, so a client can only read what its principal owns: build it with a function whose declared return type is `JobProgressTopic`, never an object literal or a string.');
  }
  let guards: { key: string; file: string }[] | null = null;
  const guardsOnce = () => (guards ??= registeredGuards(context, allMoldSources(config, context).filter((source) => source.text.includes('useClass') || source.text.includes('useExisting'))));
  for (const source of [...sources, ...packageMoldSources(config, context)]) {
    const slashed = `/${source.rel}`;
    const isDoor = slashed.endsWith(`/${PROGRESS_DOOR}`);
    if (isDoor) {
      if (!followed()) report(source, null, 'This job-progress door has nothing to follow: no `defineJob` of the program declares `progress`. Declare `progress: { topic }` on the job a person watches, or delete the door.');
      for (const door of source.sourceFile.statements) {
        if (!ts.isClassDeclaration(door)) continue;
        if (guardsOnce().length === 0 || !isMarkedFor(config, context, source, door, guardsOnce())) report(source, door.name ?? door, 'This job-progress door has no access guard before it. A refusal from inside the stream answers 200 with an error event once an interceptor stands before the door, so the client comes back for ever. Register a guard that awaits `JobFollow.assertMayFollow` as an `APP_GUARD` of the api app, after `AuthGuard`, and mark the door with the decorator of the capability that owns that guard.');
      }
    }
    if (slashed.includes(PROGRESS_FOLDER) || isPlatformOwner(config, source.rel, 'jobs') || inTestWorld(config, source.rel)) continue;
    if (![...FOLLOW_CALLS].some((method) => source.text.includes(method))) continue;
    walk(context, source.sourceFile, (node) => {
      if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
      const method = node.expression.name.text;
      if (!FOLLOW_CALLS.has(method) || !isJobFollow(context, source, node.expression.expression)) return;
      if (method === 'assertMayFollow') {
        const keys = new Set(guardsOnce().map((guard) => guard.key));
        for (let current: Node | undefined = node; current; current = current.parent) if (keys.has(keyOf(current))) return;
      }
      report(source, node, `\`${node.expression.getText(source.sourceFile)}\` follows jobs outside the app's one job-progress door. Delete it: a client follows jobs through \`features/realtime/job-progress/\`, which takes the roots of any job that declares \`progress\`.`);
    });
  }
  return { violations, coverage: { status: 'checked', files: sources.length } };
}
