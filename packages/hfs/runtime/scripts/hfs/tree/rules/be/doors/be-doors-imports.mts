// be-doors-imports.mts - who may name which module: one table of forbidden names and modules with one rule over it, then the imports judged by where they lead,
// and the two bases nobody stands on: the framework logger and an in-process event bus.
import { calledName } from '../../../ask.mjs';
import type { Judging, TreeRule } from '../../../rule.mjs';
import type { TreeFile } from '../../../side-tree.mjs';
import type { At, Binding, Use } from '../../../skeleton.mjs';
import { declaredClasses, fileRule, isOwner, isPackage, slotName, spelled, writtenValues } from './be-doors-shared.mjs';

const CQRS = '@nestjs/cqrs';
const CLIENT_CLI_SLOTS = ['be.app.client-cli', 'be.client-cli'];
const CLI_OWNER_SLOTS = ['be.app.cli', 'be.cli', ...CLIENT_CLI_SLOTS];
const OUTSIDE_WORLD = ['be.tests.fixtures', 'be.tests.integration', 'be.tests.e2e', 'be.tests.contract'];
const CAPABILITY_TIERS = ['domain', 'platform', 'integrations'];
const SERVER_TIERS = ['domain', 'events', 'queues', 'projections'];
const DATABASE_LIBRARIES = ['typeorm', '@nestjs/typeorm', 'pg'];
const FRAMEWORK_LOGGERS = ['Logger', 'ConsoleLogger'];
const BUS_TYPES = ['CommandBus', 'QueryBus', 'EventBus'];
const GATEWAY_CLIENTS = ['ChatOpenAI', 'OpenAIEmbeddings'];
const ACTOR_FILE = /\.(?:handler|consumer|job)\.ts$/u;
const UPLOAD_PACKAGES = ['multer', 'express-fileupload', 'graphql-upload', 'graphql-upload-minimal', '@fastify/multipart', 'fastify-multipart', 'busboy', 'formidable', 'multiparty', 'connect-multiparty'];
const NEST_UPLOADS: Readonly<Record<string, readonly string[]>> = {
  '@nestjs/common': ['UploadedFile', 'UploadedFiles'],
  '@nestjs/platform-express': ['MulterModule', 'FileInterceptor', 'FilesInterceptor', 'AnyFilesInterceptor', 'FileFieldsInterceptor'],
};
const INFRA_MESSAGE = 'This test imports infrastructure (testcontainers, typeorm\'s DataSource). It belongs to `src/tests/world`.';

const under = (value: string, names: readonly string[]): boolean => names.some(name => value === name || value.startsWith(`${name}/`));

interface Place { readonly judging: Judging; readonly file: TreeFile; readonly slot: string | null; readonly isE2e: boolean }

/** One row: the modules it speaks of, where it holds, and what it says of an import. Without `names` it is the module that is forbidden. */
interface Forbidden {
  readonly code: string;
  readonly module: (specifier: string) => boolean;
  /** The names that are forbidden, of those an import takes. */
  readonly names?: (binding: Binding) => boolean;
  /** Where the row holds; everywhere when absent. */
  readonly holds?: (place: Place) => boolean;
  readonly message: (what: string, place: Place) => string;
  /** Where a finding stands: the specifier, the statement, or (with names) the name. */
  readonly at?: 'specifier' | 'statement';
  /** Only an `import` statement is read. */
  readonly isStatementOnly?: true;
  /** A member asked of a namespace import is not counted. */
  readonly isNamedOnly?: true;
}

const exactly = (...modules: readonly string[]) => (specifier: string): boolean => modules.includes(specifier);
const named = (...names: readonly string[]) => (binding: Binding): boolean => names.includes(binding.name);
const isOutsideLogging = ({ judging, file }: Place): boolean => !isOwner(judging.ask, file.rel, 'platform', 'logging');

const FIXED: readonly Forbidden[] = [
  {
    code: 'BE_AUTH_JWT_OWN_JWKS', module: exactly('jose'), names: named('createRemoteJWKSet', 'decodeJwt', 'decodeProtectedHeader', 'jwtVerify'), isStatementOnly: true, isNamedOnly: true,
    message: name => `\`${name}\` of jose reads or verifies a token in the app. \`@starci/auth\` verifies the app's own access tokens.`,
  },
  {
    code: 'BE_LOGGER_REQUIRED', module: exactly('@nestjs/common'), names: named(...FRAMEWORK_LOGGERS), holds: isOutsideLogging, isStatementOnly: true,
    message: name => `\`${name}\` from \`@nestjs/common\` bypasses the \`Logger\` port of \`platform/logging\`.`,
  },
  {
    code: 'BE_SPEC_QUALITY', module: specifier => /^(?:@anthropic-ai\/|openai$|openai\/|ollama$|@google\/generative-ai|@google\/genai|@mistralai\/|cohere-ai)/u.test(specifier),
    holds: place => place.isE2e, at: 'statement', isStatementOnly: true,
    message: module => `\`${module}\` reaches a model provider from an e2e. Point the model integration at the world's network fake.`,
  },
  {
    code: 'BE_SPEC_QUALITY', module: exactly(CQRS), names: named(...BUS_TYPES), holds: place => place.isE2e, isStatementOnly: true, isNamedOnly: true,
    message: name => `\`${name}\` is an internal dispatcher. Enter through GraphQL, HTTP, socket, broker or scheduler.`,
  },
  {
    code: 'BE_CLI_OWNER', module: specifier => under(specifier, ['nest-commander']), holds: place => !CLI_OWNER_SLOTS.includes(place.slot ?? '') && !isPackage(place.file.rel), at: 'specifier',
    message: (_, place) => `\`nest-commander\` is imported outside a cli app and a cli feature root (this file is in slot \`${place.slot ?? 'none'}\`).`,
  },
  {
    code: 'BE_CLI_OWNER', module: exactly('commander', 'yargs', 'yargs/yargs', 'yargs/helpers', 'minimist'), holds: place => !isPackage(place.file.rel), at: 'specifier',
    message: module => `\`${module}\` parses command-line arguments. A command line of the back end is a cli app on nest-commander.`,
  },
  {
    code: 'BE_AI_GATEWAY_CLIENT', module: specifier => under(specifier, ['@langchain/openai']), names: binding => /^[A-Z]/u.test(binding.name) && !binding.typeOnly && !GATEWAY_CLIENTS.includes(binding.name),
    message: name => `\`${name}\` of \`@langchain/openai\` is not a gateway client.`,
  },
];

const uploadMessage = (what: string): string => `\`${what}\` accepts multipart files in the API. Return a short-lived presigned PUT and send the file directly to storage.`;
const busMessage = (name: string): string => `\`${name}\` is an in-process event mechanism. Publish an event with \`eventBus.publish(event, tx)\` in the transaction instead.`;

/** The names an import or re-export takes: its bindings, else the members a namespace is asked for. */
const taken = (use: Use): readonly Binding[] => (use.names ?? []).flatMap(item => (item.name === '*' ? (use.members ?? []).map(name => ({ name, as: name, at: item.at })) : [item]));

const sayRow = (place: Place, row: Forbidden, use: Use): void => {
  if (!row.module(use.specifier) || (row.holds && !row.holds(place))) return;
  if (use.form === 'import-type' || (row.isStatementOnly && use.form !== 'import')) return;
  const report = (at: At, what: string): void => { place.judging.report(row.code, place.file.rel, at, row.message(what, place)); };
  if (!row.names) report(row.at === 'statement' ? use.from : use.at, use.specifier);
  else for (const binding of row.isNamedOnly ? use.names ?? [] : taken(use)) if (row.names(binding)) report(binding.at, binding.name);
};

/** The uploads and the event mechanisms: one finding for the specifier of the first, one for each name of the second. */
const judgeUploadsAndBus = (place: Place, use: Use): void => {
  const { judging, file } = place;
  if (use.form === 'import-type') return;
  const names = taken(use).map(item => item.name);
  const upload = under(use.specifier, UPLOAD_PACKAGES) ? use.specifier
    : names.filter(name => Object.entries(NEST_UPLOADS).some(([pkg, list]) => under(use.specifier, [pkg]) && list.includes(name))).join(', ');
  if (upload) judging.report('BE_UPLOAD_BUFFERED', file.rel, use.at, uploadMessage(upload));
  const banned = judging.ask.params?.['eventBus']?.imports as Readonly<Record<string, readonly string[]>> | undefined;
  const members = banned && Object.hasOwn(banned, use.specifier) ? banned[use.specifier] : undefined;
  if (members === undefined) return;
  for (const name of members.length === 0 ? [use.specifier] : names.filter(item => members.includes(item))) judging.report('BE_CQRS_SHAPE', file.rel, members.length === 0 ? use.at : use.from, busMessage(name));
};

/** The file of the side an import leads to, else what its spelling says. */
const targetOf = ({ judging, file }: Place, use: Use): string | null => judging.tree.lead(file.rel, use.specifier) ?? spelled(file.rel, use.specifier);

const judgeCapability = (place: Place, use: Use): void => {
  const { judging, file } = place;
  const tier = judging.ask.tierOf(file.rel);
  if (!CAPABILITY_TIERS.includes(tier ?? '')) return;
  const target = targetOf(place, use);
  if (target !== null && judging.ask.tierOf(target) === 'feature') judging.report('BE_TRANSPORT_SHAPE', file.rel, use.at, `\`${use.specifier}\` resolves into a feature, and this file is in tier \`${String(tier)}\`. A capability is called by a door and stays ignorant of who calls it.`);
};

const judgeClientCli = (place: Place, use: Use): void => {
  const { judging, file, slot } = place;
  if (!CLIENT_CLI_SLOTS.includes(slot ?? '') || use.form === 'import-type') return;
  const report = (message: string): void => { judging.report('BE_CLI_CLIENT_BOUNDARY', file.rel, use.at, message); };
  if (under(use.specifier, DATABASE_LIBRARIES)) { report(`\`${use.specifier}\` is a database library. A client cli holds no database connection.`); return; }
  const target = targetOf(place, use);
  if (target === null) return;
  const { ask } = judging;
  const tier = ask.tierOf(target) ?? '';
  const what = SERVER_TIERS.includes(tier) ? `a ${tier} module`
    : ask.slotOf(target) === 'be.persistence' ? 'a persistence folder'
      : ask.classify(target).bindings?.['capability'] === 'database' && tier === 'platform' ? 'the database capability' : null;
  if (what !== null) report(`\`${use.specifier}\` is ${what}. A client cli calls the server through an integration client.`);
};

/** A test outside the world starts no infrastructure and imports no cli. */
const judgeTestInfra = (place: Place, use: Use): void => {
  const { judging, file, slot } = place;
  if (!OUTSIDE_WORLD.includes(slot ?? '') || use.form !== 'import') return;
  const report = (at: At, message: string): void => { judging.report('BE_TEST_TOPOLOGY', file.rel, at, message); };
  if (/^(?:testcontainers|@testcontainers\/[a-z0-9-]+)$/u.test(use.specifier) || (use.specifier === 'typeorm' && (use.names ?? []).some(item => item.name === 'DataSource'))) {
    report(use.from, INFRA_MESSAGE);
    return;
  }
  for (const binding of use.names ?? []) {
    const target = judging.ask.origin(file.rel, binding.as)?.file ?? judging.tree.lead(file.rel, use.specifier);
    if (target !== null && ['be.app.cli', 'be.cli'].includes(judging.ask.slotOf(target) ?? '')) report(binding.at, 'This test imports the cli. The schema is prepared once by `src/tests/world/global-setup.ts`.');
  }
};

/** A flow takes no actor out of a handler, consumer or job file: it enters through the transport. */
const judgeActorImport = (place: Place, use: Use): void => {
  const { judging, file, isE2e } = place;
  if (!isE2e || use.form !== 'import' || !use.runtime) return;
  for (const binding of use.names ?? []) {
    if (binding.typeOnly) continue;
    const origin = judging.ask.origin(file.rel, binding.as);
    if (origin?.file && ACTOR_FILE.test(origin.file)) judging.report('BE_SPEC_QUALITY', file.rel, binding.at, `\`${origin.name}\`, declared in \`${origin.file.slice(origin.file.lastIndexOf('/') + 1)}\`, bypasses the transport and the broker that own it.`);
  }
};

const IMPORT_CODES = ['BE_AUTH_JWT_OWN_JWKS', 'BE_LOGGER_REQUIRED', 'BE_SPEC_QUALITY', 'BE_CLI_OWNER', 'BE_AI_GATEWAY_CLIENT', 'BE_UPLOAD_BUFFERED', 'BE_CQRS_SHAPE',
  'BE_TRANSPORT_SHAPE', 'BE_CLI_CLIENT_BOUNDARY', 'BE_TEST_TOPOLOGY'];

const importRule: TreeRule = {
  codes: IMPORT_CODES, sides: ['be'],
  judge(judging) {
    for (const file of judging.tree.sources.values()) {
      const place: Place = { judging, file, slot: slotName(file), isE2e: file.rel.endsWith('.e2e-spec.ts') };
      for (const use of file.skeleton.uses) {
        for (const row of FIXED) sayRow(place, row, use);
        judgeUploadsAndBus(place, use);
        judgeCapability(place, use);
        judgeClientCli(place, use);
        judgeTestInfra(place, use);
        judgeActorImport(place, use);
      }
    }
  },
};

/** The classes of the in-process buses the manifest declares, by their package. */
const busClasses = (judging: Judging): Readonly<Record<string, readonly string[]>> => (judging.ask.params?.['eventBus']?.classes ?? {}) as Readonly<Record<string, readonly string[]>>;

/** A class stands on neither the framework logger nor an event bus. */
const loggerBase = fileRule('BE_LOGGER_REQUIRED', ({ ask, file, say }) => {
  if (isOwner(ask, file.rel, 'platform', 'logging')) return;
  const isLogger = (written: string | null): boolean => {
    const origin = written === null ? null : ask.origin(file.rel, written);
    return origin?.module === '@nestjs/common' && FRAMEWORK_LOGGERS.includes(origin.name);
  };
  for (const { item } of declaredClasses(file.skeleton)) {
    if (item.extends && isLogger(calledName(item.extends.value))) say(item.extends.value.at, 'This class extends the framework logger. Implement the `Logger` port of `platform/logging` instead.');
  }
  for (const value of writtenValues(file.skeleton)) {
    const written = value.is === 'new' ? calledName(value.of) : null;
    if (written !== null && isLogger(written)) say(value.at, `\`new ${written}(...)\` builds the framework logger. Inject the \`Logger\` port.`);
  }
});

const busBase = fileRule('BE_CQRS_SHAPE', (judging) => {
  const { ask, file, say } = judging;
  const classes = busClasses(judging);
  const isBus = (written: string | null): boolean => {
    const origin = written === null ? null : ask.origin(file.rel, written);
    return origin?.module != null && classes[origin.module]?.includes(origin.name) === true;
  };
  for (const { item } of declaredClasses(file.skeleton)) {
    const written = item.extends ? calledName(item.extends.value) : null;
    if (item.extends && isBus(written)) say(item.extends.value.at, `\`${String(written)}\` is extended here as an in-process event bus. Publish an event with \`eventBus.publish(event, tx)\` in the transaction instead.`);
  }
  for (const value of writtenValues(file.skeleton)) {
    const written = value.is === 'new' ? calledName(value.of) : null;
    if (isBus(written)) say(value.at, `\`${String(written)}\` is constructed here as an in-process event bus.`);
  }
});

export const DOOR_IMPORT_RULES: readonly TreeRule[] = [importRule, loggerBase, busBase];
