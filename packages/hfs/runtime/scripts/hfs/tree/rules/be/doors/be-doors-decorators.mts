// be-doors-decorators.mts - what the decorators and written types of a door say: where a controller stands, no guard per door, what a transport class is
// given, the reason of a public door, and no free-form JSON.
import path from 'node:path';
import { fileText } from '../../../../../lib/tree-texts.mjs';
import type { TreeRule } from '../../../rule.mjs';
import type { Written } from '../../../skeleton.mjs';
import {
  propertyOf,
  follow,
  declaredClasses, decoratedBy, decoratorsIn, enumMember, fileRule, injectedOf, isDecoratorOf, isOwner, FILE_AT, isSpec, KIND_DOOR_SLOTS, lastName, slotName,
} from './be-doors-shared.mjs';

const CONTROLLER_SLOTS = ['be.transport.http', 'be.feature.webhooks.http', 'be.feature.realtime.sse'];
const JSON_SCALARS = ['GraphQLJSON', 'GraphQLJSONObject', 'JSON', 'JSONObject', 'JSONResolver', 'JSONObjectResolver'];

const SSE_SLOT = 'be.feature.realtime.sse';

/** A header or a type call that opens a server-sent event stream; the skeleton keeps no body, so the text is read. */
const STREAM_TEXT = /content-type['"`]?\s*[,:]\s*['"`]text\/event-stream|\.(?:type|contentType)\(\s*['"`]text\/event-stream/iu;
const COMMENTS = /\/\*[\s\S]*?\*\/|(?<![:'"`\\])\/\/[^\n]*/gu;

const doorLives = fileRule('BE_TRANSPORT_SHAPE', ({ tree, ask, file, say }) => {
  const slot = slotName(file) ?? '';
  const stream = `an SSE door is the one \`@Sse\` method of \`<channel>.controller.ts\` under \`features/realtime/<channel>/transport/sse/\`; this file is in slot \`${slot || 'none'}\`.`;
  // A spec's stand-in door proves a guard or an interceptor: it is no door of the app.
  if (isSpec(file.rel)) return;
  for (const decorator of decoratorsIn(file.skeleton)) {
    if (!CONTROLLER_SLOTS.includes(slot) && isDecoratorOf(ask, file.rel, decorator, '@nestjs/common', 'Controller')) say(decorator.at, `A \`@Controller\` belongs in the \`transport/http\` slot of a feature (or the webhook or sse door slot of its kind); this file is in slot \`${slot || 'none'}\`.`);
    if (slot !== SSE_SLOT && isDecoratorOf(ask, file.rel, decorator, '@nestjs/common', 'Sse')) say(decorator.at, `\`@Sse\` opens a server-sent event stream; ${stream}`);
  }
  if (slot === SSE_SLOT || !file.rel.startsWith('src/') || file.rel.startsWith('src/tests/')) return;
  const text = fileText(path.join(tree.config.root, ...file.rel.split('/')));
  if (STREAM_TEXT.test(text.replace(COMMENTS, ' '))) say(FILE_AT, `This file writes a \`text/event-stream\` answer; ${stream}`);
});

const noUseGuards = fileRule('BE_DEFAULT_DENY', ({ ask, file, say }) => {
  if (isSpec(file.rel)) return;
  for (const decorator of decoratorsIn(file.skeleton)) {
    if (lastName(decorator.name) === 'UseGuards' || ask.origin(file.rel, decorator.name)?.name === 'UseGuards') say(decorator.at, '`@UseGuards(...)` picks a guard per door, so a door can forget it. Authentication and authorization are the global `APP_GUARD` chain.');
  }
});

const transportInjections = fileRule('BE_TRANSPORT_SHAPE', ({ ask, file, say }) => {
  const slot = slotName(file) ?? '';
  if (!slot.startsWith('be.transport.') || isSpec(file.rel)) return;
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
  if (file.rel.endsWith('.d.ts') || isSpec(file.rel)) return;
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
const jsonScalar = fileRule('BE_DOOR_UNTYPED', ({ ask, file, say }) => {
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
      if (isScalar) say(binding.at, `\`${imported}\` is the free-form JSON scalar. An input or output of a door is a typed class: write an input type.`);
    }
  }
});

export const DOOR_DECORATOR_RULES: readonly TreeRule[] = [doorLives, noUseGuards, transportInjections, publicReason, jsonScalar];
