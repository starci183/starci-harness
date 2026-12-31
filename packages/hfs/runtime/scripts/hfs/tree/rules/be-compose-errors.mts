// be-compose-errors.mts - an error code names one refusal of one capability (BE_ERROR_HOME), and the token a service is injected
// with is one a unit spec can import (BE_RAW_INJECT).
import path from 'node:path';
import { byCodeUnit } from '../../../lib/list.mjs';
import { lastName } from '../ask.mjs';
import type { Judging, TreeRule } from '../rule.mjs';
import type { TreeFile } from '../side-tree.mjs';
import type { Declaration, Parameter, Value } from '../skeleton.mjs';
import { declaredAt, walkValue } from './be-compose-shared.mjs';

const upperSnake = (name: string): string => name.replaceAll('-', '_').toUpperCase();

const ERROR_HOME: TreeRule = {
  codes: ['BE_ERROR_HOME'], sides: ['be'],
  judge({ tree, report }) {
    const seen = new Map<string, string>();
    const files = [...tree.files.values()].filter(file => file.slot === 'be.errors' && file.owner !== null && file.rel.endsWith('.error.ts'))
      .sort((a, b) => a.rel.localeCompare(b.rel));
    for (const file of files) {
      const capability = upperSnake(path.posix.basename(file.owner?.root ?? ''));
      const shape = new RegExp(`^${capability}_[A-Z0-9]+(?:_[A-Z0-9]+)*$`, 'u');
      for (const item of file.skeleton.declarations) {
        if (item.is !== 'enum' || !item.name.endsWith('ErrorCode')) continue;
        for (const member of item.members) {
          const say = (message: string): void => { report('BE_ERROR_HOME', file.rel, member.at, message); };
          const name = member.name || '?';
          const { value } = member;
          if (typeof value !== 'string') { say(`${item.name}.${name} must be a string literal code (\`${capability}_<WHAT>\`); a computed or numeric code cannot be checked or told apart in a log.`); continue; }
          if (!shape.test(value) || /_(?:ERROR|EXCEPTION)$/u.test(value)) say(`${item.name}.${name} = "${value}" must match ${capability}_<WHAT> in UPPER_SNAKE with the capability prefix and no _ERROR or _EXCEPTION suffix.`);
          if (seen.has(value)) say(`Error code "${value}" is already declared in ${seen.get(value) ?? ''}; a code is unique across the repository.`);
          else seen.set(value, file.rel);
        }
      }
    }
  },
};

const INJECT_NAME = /^Inject(?:[A-Z][A-Za-z0-9]*)?$/u;
/** `InjectEntityManagerOf("core")` names the constant `CORE_ENTITY_MANAGER` beside the decorator. */
const NAMED_INJECT = /^Inject([A-Za-z0-9]+)Of$/u;

/** The `injector(…)` call a decorator is built with. */
const injectorCallOf = (declaration: Declaration): Extract<Value, { is: 'call' | 'new' }> | null => {
  let found: Extract<Value, { is: 'call' | 'new' }> | null = null;
  if (declaration.is !== 'variable' || !declaration.value) return null;
  walkValue(declaration.value, (inner) => {
    if (!found && inner.is === 'call' && inner.of.is === 'name' && lastName(inner.of.name) === 'injector') found = inner;
  });
  return found;
};

/** The token a decorator names: the name it is declared under and the file that declares it, or why it cannot be followed. */
type Token = { readonly name: string; readonly file: string } | { readonly reason: string } | null;

const tokenOf = (judging: Judging, file: string, written: string, parameter: Parameter, argument: Value | undefined): Token => {
  const thing = NAMED_INJECT.exec(written)?.[1];
  const literal = (parameter.decorators ?? []).find(item => lastName(item.name) === written)?.args?.[0];
  if (thing && literal?.is === 'literal' && typeof literal.value === 'string') {
    const wanted = `${upperSnake(literal.value)}_${thing.replace(/([a-z0-9])([A-Z])/gu, '$1_$2').toUpperCase()}`;
    if (judging.tree.files.get(file)?.skeleton.declarations.some(item => item.is === 'variable' && item.name === wanted)) return { name: wanted, file };
  }
  if (argument?.is !== 'name' || argument.name.includes('.')) return { reason: 'its token is not a plain identifier of an exported const' };
  const origin = declaredAt(judging, file, argument);
  if (origin?.module) return null;
  return origin?.file && origin.declarations.some(item => item.is === 'variable') ? { name: origin.name, file: origin.file } : { reason: `the token ${argument.name} does not resolve to a declaration` };
};

const exportsName = (file: TreeFile | undefined, name: string): boolean => Boolean(file && (
  file.skeleton.declarations.some(item => item.is === 'variable' && item.exported !== undefined && item.name === name)
  || (file.skeleton.lists ?? []).some(item => item.as === name)
  || file.skeleton.uses.some(use => use.form === 'export' && (use.names ?? []).some(item => item.name !== '*' && item.as === name))));

const INJECTION_TOKEN: TreeRule = {
  codes: ['BE_RAW_INJECT'], sides: ['be'],
  judge(judging) {
    const { tree, report } = judging;
    const seen = new Set<string>();
    const indexOf = (file: string): TreeFile | undefined => {
      const owner = tree.files.get(file)?.owner;
      return owner ? tree.files.get(`${owner.root}/index.ts`) : undefined;
    };
    const services = [...tree.files.values()].filter(file => file.rel.endsWith('.service.ts')).sort((a, b) => byCodeUnit(a.rel, b.rel));
    for (const service of services) {
      const parameters = service.skeleton.declarations.flatMap(item => (item.is === 'class' ? item.class.members.find(member => member.form === 'constructor')?.parameters ?? [] : []));
      for (const parameter of parameters) {
        for (const decorator of parameter.decorators ?? []) {
          if (!INJECT_NAME.test(decorator.name) || decorator.name === 'Inject') continue;
          const origin = judging.ask.origin(service.rel, decorator.name);
          const home = origin?.file;
          const call = origin?.declarations.map(injectorCallOf).find(item => item !== null);
          if (!home || !call || seen.has(`${home}\0${String(call.at)}`)) continue;
          seen.add(`${home}\0${String(call.at)}`);
          const token = tokenOf(judging, home, decorator.name, parameter, call.args[0]);
          if (!token) continue;
          if ('reason' in token) {
            report('BE_RAW_INJECT', home, call.at, `${decorator.name}() cannot be followed to its token (${token.reason}); name an exported \`unique symbol\` const so a unit spec can provide it.`);
            continue;
          }
          const homes = [tree.files.get(home), token.file.endsWith('.decorators.ts') ? tree.files.get(token.file) : undefined, indexOf(home), indexOf(token.file)];
          if (homes.some(file => exportsName(file, token.name))) continue;
          report('BE_RAW_INJECT', home, call.at, `${decorator.name}() injects ${token.name}, which is not exported from ${path.posix.basename(home)} nor from the capability index.ts; export the token so a unit spec can provide it (\`{ provide: ${token.name}, useValue: double }\`).`);
        }
      }
    }
  },
};

export const COMPOSE_ERROR_RULES: readonly TreeRule[] = [ERROR_HOME, INJECTION_TOKEN];
