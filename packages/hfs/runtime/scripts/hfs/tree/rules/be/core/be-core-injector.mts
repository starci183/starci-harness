// be-core-injector.mts - `BE_RAW_INJECT`, the shape of an injector: a `provide:` is a class or a token, and `<owner>.decorators.ts` declares its injectors and
// tokens one way.
import path from 'node:path';
import type { Ask } from '../../../ask.mjs';
import type { Judging, TreeRule } from '../../../rule.mjs';
import type { TreeFile } from '../../../side-tree.mjs';
import type { At, Declaration, Parameter, Value, Written } from '../../../skeleton.mjs';
import { inPlatform, judgedFiles, walkValues } from './be-core-shared.mjs';

const CODE = 'BE_RAW_INJECT';

// -- `provide:` --------------------------------------------------------------------------------------------------

const SHAPES: Readonly<Record<string, string>> = { object: 'object', array: 'array', function: 'function' };

/** The written kind of a value that is proven neither a string nor a token, else null. */
const refusedKind = (ask: Ask, rel: string, value: Value, seen: ReadonlySet<Value> = new Set()): string | null => {
  if (value.is === 'literal') return typeof value.value === 'string' ? null : String(value.value);
  const shape = SHAPES[value.is];
  if (shape) return shape;
  if (value.is !== 'name') return null;
  const found = ask.origin(rel, value.name);
  const item = found?.declarations.find(entry => entry.is === 'variable' && entry.keyword === 'const');
  if (item?.is !== 'variable' || !item.value || !found?.file || item.type || seen.has(item.value)) return null;
  return refusedKind(ask, found.file, item.value, new Set([...seen, item.value])) === null ? null : value.name;
};

const judgeProvides = ({ ask, report }: Judging, { rel, skeleton }: TreeFile): void => {
  walkValues(skeleton, ({ value, entry }) => {
    if (entry?.name !== 'provide') return;
    const kind = refusedKind(ask, rel, value);
    if (kind !== null) report(CODE, rel, value.at, `\`provide:\` must be a class or a \`unique symbol\` token, not a value of type \`${kind}\`.`);
  });
};

// -- the injectors and the tokens of `<owner>.decorators.ts` -----------------------------------------------------

interface Injector {
  readonly name: string;
  readonly at: At;
  readonly parameters: readonly Parameter[];
  readonly result?: Written | undefined;
  /** What an arrow gives; a function declaration keeps none. */
  readonly gives?: Value | undefined;
  /** The place of the function itself, where a finding about its body stands; absent for a declaration. */
  readonly body?: At;
}

const exportedFunctions = (item: Declaration): readonly Injector[] => {
  if (item.exported !== 'named') return [];
  if (item.is === 'function') return [{ name: item.name, at: item.at, parameters: item.parameters, result: item.result }];
  if (item.is !== 'variable' || item.of !== undefined || item.value?.is !== 'function') return [];
  return [{ name: item.name, at: item.at, parameters: item.value.parameters, result: item.value.result, gives: item.value.gives, body: item.value.at }];
};

const isDecoratorType = (type: Written | undefined): type is Written & { is: 'name' } => type?.is === 'name' && type.name === 'TypedParameterDecorator';
const callsInjector = (value: Value | undefined): boolean => value?.is === 'call' && value.of.is === 'name' && value.of.name === 'injector';

/** Whether a name is declared by `platform/composition`. */
const fromComposition = (ask: Ask, rel: string, name: string): boolean => {
  const file = ask.origin(rel, name)?.file;
  return Boolean(file && ask.tierOf(file) === 'platform' && path.posix.basename(ask.ownerOf(file) ?? '') === 'composition');
};

const judgeInjector = ({ ask, report }: Judging, rel: string, { name, at, parameters, result, gives, body }: Injector): void => {
  if (!/^Inject[A-Z][A-Za-z0-9]*$/u.test(name)) report(CODE, rel, at, `\`${name}\` must be named \`Inject\` followed by a PascalCase thing (\`InjectClock\`, \`InjectDatabaseProbe\`).`);
  const [first] = parameters;
  // the one keyed injector: `InjectEntityManagerOf(name)` of the platform database capability
  const isKeyed = name === 'InjectEntityManagerOf' && rel.endsWith('/database.decorators.ts') && inPlatform(ask, rel, 'database') && parameters.length === 1;
  if (first && !isKeyed) report(CODE, rel, first.at, `\`${name}\` takes a parameter. An injector is zero-argument; a keyed variant is a separate injector (\`InjectDigitalOceanS3\`, \`InjectMinioS3\`, never \`InjectS3(key)\`); the one exception is \`InjectEntityManagerOf(name)\` of \`platform/database/database.decorators.ts\`, keyed by a declared database name.`);
  if (!isDecoratorType(result) || result.args?.length !== 1 || !fromComposition(ask, rel, result.name)) {
    report(CODE, rel, at, `\`${name}\` must declare its return type \`TypedParameterDecorator<T>\` from \`platform/composition\`, so the lint rule can compare \`T\` with the parameter annotation.`);
    return;
  }
  if (body === undefined) return;
  const isBuilt = gives?.is === 'call' && callsInjector(gives) && gives.args.length === 1 && gives.types?.length === 1
    && JSON.stringify(gives.types[0]) === JSON.stringify(result.args[0]) && fromComposition(ask, rel, 'injector');
  if (!isBuilt) report(CODE, rel, gives?.is === 'call' ? gives.at : body, `\`${name}\` must be exactly \`injector<T>(token)\` with the same \`T\` as its return type, \`injector\` imported from \`platform/composition\`.`);
};

const isUniqueSymbol = (type: Written | undefined): boolean => type?.is === 'other' && type.syntax === 'TypeOperator' && type.parts.some(part => part.is === 'basic' && part.name === 'symbol');

const judgeToken = ({ report }: Judging, rel: string, ownerName: string, item: Declaration): void => {
  if (item.is !== 'variable' || item.exported !== 'named' || item.of !== undefined || item.value?.is !== 'call' || item.value.of.is !== 'name') return;
  const { args, of } = item.value;
  const [root] = of.name.split('.');
  if (root !== 'Symbol') return;
  const [first] = args;
  const description = of.name === 'Symbol' && args.length === 1 && first?.is === 'literal' && typeof first.value === 'string' ? first.value : null;
  if (!isUniqueSymbol(item.type)) report(CODE, rel, item.at, `The token \`${item.name}\` must be declared \`export const ${item.name}: unique symbol = Symbol("<owner>.<thing>")\`.`);
  else if (description === null || !/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/u.test(description) || !description.split('.').includes(ownerName)) {
    report(CODE, rel, item.at, `The token \`${item.name}\` must be described \`<owner>.<thing>\` in lower-case dotted words that include its owner \`${ownerName}\` (\`Symbol("platform.clock")\`).`);
  }
};

const judgeDecoratorsFile = (judging: Judging, { rel, skeleton }: TreeFile): void => {
  if (!rel.endsWith('.decorators.ts')) return;
  const ownerName = path.posix.basename(judging.ask.ownerOf(rel) ?? '');
  for (const item of skeleton.declarations) {
    for (const found of exportedFunctions(item)) {
      if (found.name !== 'injector' && (/^[Ii]nject/u.test(found.name) || isDecoratorType(found.result) || callsInjector(found.gives))) judgeInjector(judging, rel, found);
    }
    judgeToken(judging, rel, ownerName, item);
  }
};

export const BE_CORE_INJECTOR_RULES: readonly TreeRule[] = [{
  codes: [CODE], sides: ['be'],
  judge(judging) {
    for (const file of judgedFiles(judging.tree)) {
      judgeProvides(judging, file);
      judgeDecoratorsFile(judging, file);
    }
  },
}];
