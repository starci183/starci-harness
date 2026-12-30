import path from 'node:path';
import type { ClassDeclaration, ClassExpression, ExpressionWithTypeArguments, Node } from 'typescript';
import type { ArchitectureConfig } from './config.mjs';
import type { TypeContext } from './type-context.mjs';
import type { ArchitectureViolation, CheckInput } from './hfs-graph.mjs';
import { classesOf, isOwnedOrigin, isPlatformOwner, moldSources, originsOfType, packageMoldSources, type MoldSource } from './mold-sources.mjs';
import { sourceLocation } from '../../lib/ts-ast.mjs';

/**
 * `be-job-shape` `job-shape` (BE_JOB_SHAPE), the mold of a job's processor and step files. A `<job>.processor.ts` sits in
 * `features/jobs/<job>/transport/queue/`, is named after its job and declares one class extending `FencedProcessor`; a
 * `steps/<step>.step.ts` declares one class implementing `JobStep`; neither role is declared elsewhere. Both bases are
 * recognised by where they are declared (`platform/jobs` or `@starci/jobs`), through import aliases and re-exports.
 * `platform/jobs` itself is the owner of the base classes and is not held to their use.
 */
export const JOB_SHAPE_RULE_IDS = ['BE_JOB_SHAPE'];

const RULE = 'BE_JOB_SHAPE';
type Class = ClassDeclaration | ClassExpression;

interface Role {
  processor: boolean;
  step: boolean;
  inJob: boolean;
  inSteps: boolean;
  job: string | undefined;
  inPlatform: boolean;
  stem: string;
}

function roleOf(config: ArchitectureConfig, rel: string): Role {
  const found = config.hfs.classifyPath(rel) as { slot?: string | null; bindings?: Record<string, string | undefined> };
  const base = path.posix.basename(rel);
  return {
    processor: base.endsWith('.processor.ts'),
    step: base.endsWith('.step.ts'),
    inJob: found.slot === 'be.feature.jobs.queue',
    inSteps: found.slot === 'be.feature.jobs.steps',
    job: found.bindings?.job,
    inPlatform: isPlatformOwner(config, rel, 'jobs'),
    stem: base.slice(0, -'.processor.ts'.length),
  };
}

/** The heritage types of one clause of a class (`extends` or `implements`). */
const heritage = (node: Class, keyword: number): readonly ExpressionWithTypeArguments[] =>
  node.heritageClauses?.find((clause) => clause.token === keyword)?.types ?? [];

function judgeClass(config: ArchitectureConfig, context: TypeContext, source: MoldSource, role: Role, node: Class): string[] {
  const { ts } = context;
  const name = node.name?.text ?? 'this class';
  const declaredBy = (target: Node, wanted: string) => isOwnedOrigin(config, originsOfType(context, source.checker, source.checker.getTypeAtLocation(target)), wanted, 'jobs');
  const extendsFenced = heritage(node, ts.SyntaxKind.ExtendsKeyword).some((entry) => declaredBy(entry.expression, 'FencedProcessor'));
  const implementsStep = heritage(node, ts.SyntaxKind.ImplementsKeyword).some((entry) => declaredBy(entry, 'JobStep'));
  const messages: string[] = [];
  if (role.processor && !role.inPlatform) {
    if (!role.inJob) messages.push(`\`${name}\` is in a \`.processor.ts\` file outside \`features/jobs/<job>/transport/queue/\`. A job processor lives only in the queue transport of its job, so the jobs kind stays one place.`);
    else {
      if (role.job !== undefined && role.job !== role.stem) messages.push(`The processor of job \`${role.job}\` is \`${role.job}.processor.ts\`, but this file is \`${role.stem}.processor.ts\`.`);
      if (!extendsFenced) messages.push(`\`${name}\` is a job processor that does not extend \`FencedProcessor\` of \`@starci/jobs\`. The base class claims the job with a bumped fencing token and settles it through the guarded writes; a processor without it has no fence.`);
    }
  }
  const stepPlacement = `\`${name}\` implements \`JobStep\` outside \`features/jobs/<job>/steps/<step>.step.ts\`.`;
  if (role.step) {
    if (!role.inSteps) messages.push(stepPlacement);
    else if (!implementsStep) messages.push(`\`${name}\` is in a step file but does not implement \`JobStep\` of \`@starci/jobs\`.`);
  } else if (implementsStep && !role.inPlatform) messages.push(stepPlacement);
  return messages;
}

export function checkJobShape({ config, context: checked }: CheckInput): { violations: ArchitectureViolation[]; coverage: { status: string; files: number } } {
  const context = checked as TypeContext;
  const violations: ArchitectureViolation[] = [];
  // A nivoos package authors SDK steps under the same suffix, so its profile leaves this mold out.
  const sources = [...moldSources(config, context), ...packageMoldSources(config, context).filter((source) => !source.nivoos)];
  for (const source of sources) {
    const role = roleOf(config, source.rel);
    // Only a processor or step file, or a file whose text can name JobStep, can carry this finding.
    if (!role.processor && !role.step && !source.text.includes('implements')) continue;
    const classes = classesOf(context, source);
    const report = (node: Node | null, message: string): void => {
      const at = node ? sourceLocation(source.sourceFile, node) : { line: 1, column: 1 };
      violations.push({ ruleId: RULE, path: source.rel, ...at, message });
    };
    for (const node of classes) for (const message of judgeClass(config, context, source, role, node)) report(node.name ?? node, message);
    // The one-class mold of the two files of a job.
    if (((role.processor && role.inJob) || (role.step && role.inSteps)) && classes.length !== 1) {
      report(classes[1]?.name ?? classes[1] ?? null, `\`${path.posix.basename(source.rel)}\` declares ${classes.length} classes. A ${role.processor ? 'processor' : 'step'} file of a job declares exactly one class, the ${role.processor ? 'processor' : 'step'} itself.`);
    }
  }
  return { violations, coverage: { status: 'checked', files: sources.length } };
}
