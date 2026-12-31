// be-doors-decorators.mts - what the decorators and written types of a door say: where a controller stands, no guard per door, what a transport class is
// given, the reason of a public door, and no free-form JSON.
import type { TreeRule } from '../../../rule.mjs';
import type { Member, Parameter, Written } from '../../../skeleton.mjs';
import {
  propertyOf,
  follow,
  declaredClasses, decoratedBy, decoratorsIn, enumMember, fileRule, injectedOf, isDecoratorOf, isOwner, KIND_DOOR_SLOTS, lastName, slotName, valuesOf, writtenValues,
} from './be-doors-shared.mjs';

const CONTROLLER_SLOTS = ['be.transport.http', 'be.feature.webhooks.http', 'be.feature.realtime.sse'];
const JSON_SCALARS = ['GraphQLJSON', 'GraphQLJSONObject', 'JSON', 'JSONObject', 'JSONResolver', 'JSONObjectResolver'];

const doorLives = fileRule('BE_TRANSPORT_SHAPE', ({ ask, file, say }) => {
  if (CONTROLLER_SLOTS.includes(slotName(file) ?? '')) return;
  for (const decorator of decoratorsIn(file.skeleton)) {
    if (isDecoratorOf(ask, file.rel, decorator, '@nestjs/common', 'Controller')) say(decorator.at, `A \`@Controller\` belongs in the \`transport/http\` slot of a feature (or the webhook or sse door slot of its kind); this file is in slot \`${slotName(file) ?? 'none'}\`.`);
  }
});

const noUseGuards = fileRule('BE_DEFAULT_DENY', ({ ask, file, say }) => {
  for (const decorator of decoratorsIn(file.skeleton)) {
    if (lastName(decorator.name) === 'UseGuards' || ask.origin(file.rel, decorator.name)?.name === 'UseGuards') say(decorator.at, '`@UseGuards(...)` picks a guard per door, so a door can forget it. Authentication and authorization are the global `APP_GUARD` chain.');
  }
});

const transportInjections = fileRule('BE_TRANSPORT_SHAPE', ({ ask, file, say }) => {
  const slot = slotName(file) ?? '';
  if (!slot.startsWith('be.transport.')) return;
  const isAllowed = (type: Written | undefined): boolean => ask.origins(file.rel, type).some(origin =>
    (origin.module === '@nestjs/cqrs' && (origin.name === 'CommandBus' || origin.name === 'QueryBus'))
    || (origin.name === 'RequestLocale' && slot === 'be.transport.http' && origin.file !== null && isOwner(ask, origin.file, 'platform', 'i18n')));
  for (const { item } of declaredClasses(file.skeleton)) {
    if (decoratedBy(ask, file.rel, item.decorators, '@nestjs/common', 'Module')) continue;
    for (const given of injectedOf(ask, file.rel, item, false)) {
      if (!isAllowed(given.type)) say(given.at, `\`${given.name}\` is injected into a transport class. A door maps its input and dispatches: it injects only \`CommandBus\` and \`QueryBus\` (plus \`RequestLocale\` in a REST door).`);
    }
  }
});

/** `@Public` names a member of the `PublicReason` enum of `domain/identity`. Options or a reason the tree cannot follow are not judged. */
const publicReason = fileRule('BE_DEFAULT_DENY', ({ tree, ask, file, say }) => {
  if (file.rel.endsWith('.d.ts')) return;
  for (const decorator of decoratorsIn(file.skeleton)) {
    const isPublic = lastName(decorator.name) === 'Public' || ask.origin(file.rel, decorator.name)?.name === 'Public';
    if (!isPublic) continue;
    const [options] = decorator.args ?? [];
    const held = options && follow(tree, file.rel, options).value;
    const reason = propertyOf(tree, file.rel, options, 'reason');
    const found = reason && enumMember(tree, reason.rel, reason.value);
    const isMissing = !held || held.is === 'literal' || (held.is === 'object' && !reason && !held.spreads);
    const isWrong = found ? found.name !== 'PublicReason' || !isOwner(ask, found.file, 'domain', 'identity') : reason !== null && follow(tree, reason.rel, reason.value).value.is === 'literal';
    if (isMissing || isWrong) say(decorator.at, '`@Public()` needs `{ reason: PublicReason.X }` with a member of the `PublicReason` enum of `domain/identity`.');
  }
});

/** A door's input and output are typed classes: no JSON scalar is imported there. */
const jsonScalar = fileRule('BE_TRANSPORT_SHAPE', ({ ask, file, say }) => {
  const slot = slotName(file) ?? '';
  if (!slot.startsWith('be.transport.') && !KIND_DOOR_SLOTS.includes(slot)) return;
  for (const use of file.skeleton.uses) {
    if (use.form !== 'import') continue;
    for (const binding of use.names ?? []) {
      if (binding.name === '*') continue;
      const imported = binding.name === 'default' ? binding.as : binding.name;
      const origin = ask.origin(file.rel, binding.as);
      const isScalar = use.specifier === 'graphql-type-json' || (use.specifier === 'graphql-scalars' && JSON_SCALARS.includes(imported))
        || origin?.module === 'graphql-type-json' || (origin?.module === 'graphql-scalars' && (JSON_SCALARS.includes(origin.name) || origin.name === 'default'));
      if (isScalar) say(binding.at, `\`${imported}\` is the free-form JSON scalar. An input or output of a door is a typed class.`);
    }
  }
});

const UNTYPED = 'GraphQLJSON';
const namesUntyped = (type: Written | undefined): boolean => {
  if (!type) return false;
  if (type.is === 'name') return lastName(type.name) === UNTYPED || (type.args ?? []).some(namesUntyped);
  if (type.is === 'typeof') return lastName(type.name) === UNTYPED;
  if (type.is === 'array') return namesUntyped(type.of);
  return 'parts' in type && type.parts.some(namesUntyped);
};

/** `GraphQLJSON` tunnels untyped data: nobody writes its name, as a value of a decorator or a field, or as a type. */
const untypedBody = fileRule('BE_DEFAULT_DENY', ({ file, say }) => {
  if (file.rel.endsWith('.d.ts')) return;
  const message = `\`${UNTYPED}\` tunnels untyped data through the schema.`;
  for (const value of writtenValues(file.skeleton)) if (value.is === 'name' && value.name.split('.').includes(UNTYPED)) say(value.at, message);
  const typed = (item: Member | Parameter): void => { if (namesUntyped(item.type)) say(item.at, message); };
  for (const { item } of declaredClasses(file.skeleton)) {
    for (const member of item.members) {
      typed(member);
      for (const parameter of member.parameters ?? []) typed(parameter);
    }
  }
  // A decorator argument written as an arrow (`() => GraphQLJSON`) gives the name.
  for (const value of decoratorsIn(file.skeleton).flatMap(item => item.args ?? [])) {
    if (value.is === 'function' && value.gives) for (const given of valuesOf(value.gives)) if (given.is === 'name' && given.name.split('.').includes(UNTYPED)) say(given.at, message);
  }
});

export const DOOR_DECORATOR_RULES: readonly TreeRule[] = [doorLives, noUseGuards, transportInjections, publicReason, jsonScalar, untypedBody];
