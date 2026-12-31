// guards.mts - a guard stands alone: it takes no other guard in its constructor.
import { classesIn, lastName } from '../ask.mjs';
import type { TreeRule } from '../rule.mjs';
import type { Parameter, Written } from '../skeleton.mjs';

const GUARD = /Guard$/u;
const isGuardType = (type: Written | undefined): boolean => {
  if (type?.is === 'name') return lastName(type.name) === 'CanActivate' || GUARD.test(type.name) || (type.args ?? []).some(isGuardType);
  return (type?.is === 'union' || type?.is === 'intersection') && type.parts.some(isGuardType);
};
const isGuardToken = (parameter: Parameter): boolean => (parameter.decorators ?? []).some(item => (item.args ?? []).some(value => value.is === 'name' && GUARD.test(value.name)));

export const GUARD_RULES: readonly TreeRule[] = [{
  codes: ['BE_DEFAULT_DENY'], sides: ['be'],
  judge({ tree, report }) {
    for (const { rel, skeleton } of tree.sources.values()) {
      for (const item of classesIn(skeleton)) {
        if (!GUARD.test(item.name ?? '') && !(item.implements ?? []).some(type => type.is === 'name' && lastName(type.name) === 'CanActivate')) continue;
        for (const parameter of item.members.find(member => member.form === 'constructor')?.parameters ?? []) {
          if (isGuardToken(parameter) || isGuardType(parameter.type)) report('BE_DEFAULT_DENY', rel, parameter.at, `A guard must not inject another guard (found a \`${parameter.name ?? '{…}'}\` constructor parameter).`);
        }
      }
    }
  },
}];
