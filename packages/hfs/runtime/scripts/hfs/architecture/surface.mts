/**
 * Standalone editors report this subset. APP CHECK runs these rules in HFS.
 * Single source of truth. Each enforcer id is the rules.yaml enforcer; `codes` are the exact violation.ruleId strings its
 * check file emits on source files. plugins: 'be' = back-end profile repos, 'fe' = front-end profile, graph checks run for both.
 */
import fs from 'node:fs';
import path from 'node:path';

const BE = ['be'];
const FE = ['fe'];
const BOTH = ['be', 'fe'];

// `via` names the machine check (the key of its run in index.mts) when two enforcers share a code; `origin: 'repo'` marks a finding of the
// slot manifest's per-path judgement (hfs-path-findings.mjs) instead of the machine. A finding reaches exactly one rule: a row without `via` or `mold` leaves what another row claims.
/** One lint enforcer: the rules.yaml enforcer id, the plugins that run it and the violation codes it owns. */
export interface LintEnforcer {
  readonly id: string;
  readonly plugins: readonly string[];
  readonly codes: readonly string[];
  readonly description: string;
  readonly via?: string;
  readonly mold?: string;
  readonly origin?: string;
}

/** A finding as the lint surface reads it: a machine violation (`ruleId`) or a repository finding (`code`). */
export interface SurfaceFinding {
  ruleId?: string | undefined;
  code?: string | undefined;
  path?: string | null | undefined;
  origin?: string | undefined;
  check?: string | undefined;
  mold?: string | undefined;
}

const enforcer = (id: string, plugins: string[], codes: string[], description: string, extra: { via?: string; mold?: string; origin?: string } = {}): LintEnforcer => Object.freeze({ id, plugins: Object.freeze(plugins), codes: Object.freeze(codes), description, ...extra });

/** Native canon rules that take a machine check only on files their blocking ESLint run actually covered.
 * These never register as graph rules: the canon already owns their implementations. */
export const NATIVE_ENFORCERS = Object.freeze([
  enforcer('jwt-alg-pinned', BE, ['BE_JWT_ALG_PINNED'], 'A JWT verifier pins its algorithms, issuer and audience.'),
]);

/** A native rule only takes its own machine code. Route handlers and own-token verification stay on the machine. */
const nativeLintOwns = (files: ReadonlySet<string>, violation: SurfaceFinding): boolean =>
  typeof violation.path === 'string' && files.has(violation.path) && NATIVE_ENFORCERS.some((owner) => owner.codes.includes(codeOf(violation) as string));

/**
 * The machine's report without what the run's blocking lint judged on `files` (the files it covered; none without them). The machine always judges every file, so
 * it needs nothing of the lint and its record serves a run with and without one: the delegated violations are left out where the report is read.
 */
export function withoutDelegated<T extends { ok?: boolean; violations: SurfaceFinding[]; errors: unknown[] }>(report: T, files: ReadonlySet<string> | undefined): T {
  if (files === undefined) return report;
  const violations = report.violations.filter((violation) => !nativeLintOwns(files, violation));
  return violations.length === report.violations.length ? report : { ...report, violations, ok: violations.length === 0 && report.errors.length === 0 };
}

export const LINT_ENFORCERS: readonly LintEnforcer[] = Object.freeze([
  enforcer('duplicate-code', BOTH, ['HFS_DUPLICATE_CODE'], 'A block of production code never repeats elsewhere in the owner graph.'),
  enforcer('duplicate-symbol', BOTH, ['HFS_DUPLICATE_SYMBOL'], 'A symbol name is declared once across the production source.'),
  enforcer('alias-reexport', BOTH, ['HFS_ALIAS_REEXPORT'], 'An owner entry re-exports a symbol under its own name, never through a const alias.'),
  // cross-app-duplicate emits only FE_CROSS_APP_DUPLICATE today; HFS_DUPLICATE_CODE is named in its comment only.
  enforcer('cross-app-duplicate', FE, ['FE_CROSS_APP_DUPLICATE'], 'A file is never copied between apps; shared code lives in a package.'),
  enforcer('dead-exports', BOTH, ['HFS_UNUSED_EXPORT', 'HFS_UNUSED_FILE'], 'Every owner export and every production file is reached by a root.'),
  enforcer('tier-direction', BOTH, ['BE_TIER_DIRECTION', 'FE_TIER_DIRECTION'], 'An import goes only to a tier the slot matrix allows.'),
  enforcer('owner-cycle', BOTH, ['ARCH_OWNER_CYCLE'], 'Owners never import each other in a cycle.'),
  enforcer('feature-imports-feature', BE, ['BE_FEATURE_IMPORTS_FEATURE'], 'A feature never imports another feature.'),
  enforcer('kind-isolation', BE, ['BE_KIND_ISOLATION'], 'A feature never imports a feature of another trigger kind, even for a type.'),
  enforcer('app-isolation', FE, ['FE_APP_ISOLATION'], 'An app never imports another app.'),
  enforcer('feature-layout', BE, ['BE_FEATURE_LAYOUT_INVALID'], 'A feature file sits in the folder its role names.'),
  enforcer('application-never-imports-transport', BE, ['BE_APPLICATION_IMPORTS_TRANSPORT', 'BE_APPLICATION_TRANSPORT_FRAMEWORK'], 'Application code never imports transport code, directly or through a chain.'),
  enforcer('owner-export-bypass', BOTH, ['ARCH_OWNER_EXPORT_BYPASS', 'ARCH_OWNER_EXPORT_STAR'], 'Another owner is imported only through its index entry, and an entry never uses export star.'),
  enforcer('feature-not-composed', BE, ['BE_FEATURE_NOT_COMPOSED'], 'Every feature owner is composed into an app.'),
  enforcer('owner-reachable', FE, ['FE_OWNER_REACHABLE', 'FE_HREF_RESOLVES'], 'Every owner is mounted by a route and every href resolves to a route.'),
  enforcer('app-composition-only', BE, ['BE_APP_COMPOSITION_ONLY', 'BE_APP_BUSINESS_ROLE'], 'An app only composes modules and holds no business role.'),
  enforcer('entrypoint-only-in-apps', BE, ['BE_ENTRYPOINT_ONLY_IN_APPS'], 'NestFactory and bootstrap live only in an app main file.'),
  enforcer('schema-owner', BE, ['BE_SCHEMA_OWNER'], 'Each entity array is registered by one owner across all apps.'),
  enforcer('sql-returning', BE, ['BE_SQL_RETURNING_SHAPE'], 'A test-world SQL UPDATE or DELETE with RETURNING is wrapped in a CTE SELECT, because EntityManager.query returns it as [rows, count].'),
  enforcer('context-owner', BE, ['BE_CONTEXT_OWNER'], 'An app composes only the contexts (connections) it owns; the migration apps compose all of them.'),
  enforcer('context-coupling', BE, ['BE_CONTEXT_COUPLING'], 'Contexts are never coupled by a relation, a foreign key or an import; only by events.'),
  enforcer('context-transaction', BE, ['BE_CONTEXT_TRANSACTION'], 'One transaction touches one context connection.'),
  enforcer('context-platform-tables', BE, ['BE_CONTEXT_PLATFORM_TABLES'], 'A per-connection platform capability registers its tables on every connection that uses it.'),
  enforcer('error-code-unique', BE, ['BE_ERROR_HOME'], 'An error code is declared once in the repository.'),
  enforcer('error-masked', BE, ['BE_ERROR_MASKED'], 'Every app wires the error filter that masks internal errors.'),
  enforcer('default-deny-app-guard', BE, ['BE_DEFAULT_DENY'], 'Every app registers the default-deny guard before any other guard.'),
  // BE_MODULE_SHAPE is emitted by both register-once and module-per-transport.
  enforcer('register-once', BE, ['BE_MODULE_SHAPE'], 'A module is registered once and imported by one module.', { via: 'registerOnce' }),
  enforcer('module-per-transport', BE, ['BE_MODULE_SHAPE'], 'An app imports transport modules only.', { via: 'modulePerTransport' }),
  enforcer('module-registration', BE, ['BE_MODULE_HANDLER_REGISTRATION', 'BE_MODULE_PROVIDER_REREGISTRATION'], 'Every handler is registered by a module and no provider is registered twice.'),
  enforcer('background-unowned', BE, ['BE_BACKGROUND_UNOWNED'], 'Every background job is reachable from a worker app.'),
  enforcer('test-world-files', BE, ['BE_TEST_TOPOLOGY'], 'The test world files match the stack declaration.'),
  enforcer('unit-spec-providers', BE, ['BE_SPEC_QUALITY'], 'A unit spec provides exactly the dependencies its service constructor takes.'),
  enforcer('transport-owner', FE, ['FE_TRANSPORT_OWNER'], 'One client and one outcome type own the transport of the repository.', { via: 'transportOwner' }),
  enforcer('swr-data-lifecycle', FE, ['FE_SWR_KEY_IDENTITY', 'FE_SWR_MUTATION_RESOURCE_IDENTITY'], 'SWR keys and mutations share one resource identity.'),
  enforcer('route-files-thin', FE, ['FE_ROUTE_FILES_THIN'], 'A route file only mounts one feature owner.'),
  enforcer('route-adapter', FE, ['FE_ROUTE_ONE_PAGE', 'FE_ROUTE_DRAWING_DECISION', 'FE_ROUTE_CLIENT_BOUNDARY', 'FE_ROUTE_CLIENT_HOOK', 'FE_ROUTE_DEFAULT_EXPORT'], 'A page route is a server adapter that mounts one pages-tier component.'),
  enforcer('client-reaches-server', FE, ['FE_CLIENT_REACHES_SERVER'], 'Client code never reaches server-only code through any import chain.'),
  // The canon's three rules of the same checks judge the plain trees the machine never reads; these are their names in an app.
  enforcer('client-imports-server-module', FE, ['FE_CLIENT_SERVER_IMPORT'], 'A client file imports nothing that exists only on the server.'),
  enforcer('server-action-forbidden', FE, ['FE_SERVER_ACTION_FORBIDDEN'], 'A source file carries no server directive.'),
  enforcer('second-i18n-library', FE, ['FE_I18N_PLACEMENT'], 'next-intl is the only i18n library.', { via: 'feSecondI18nStack' }),
  enforcer('server-safe-entry', FE, ['FE_ENTRY_REACHES_CLIENT'], 'A server-safe package entry (src/entries/<name>.ts) reaches no hook-using module, no createContext and no non-component value of a "use client" module through any import chain; a "use client" module is a legal boundary the walk does not enter.'),
  enforcer('hooks-are-hooks', FE, ['FE_HOOKS_ARE_HOOKS'], 'A hooks folder holds hooks only, one shared file per domain.', { via: 'hooksAreHooks' }),
  enforcer('hook-location', FE, ['FE_CUSTOM_HOOK_LOCATION', 'FE_BLOCK_PRODUCT_HOOK_DEFINITION', 'FE_COMPONENT_DEEP_HOOK_IMPORT'], 'A custom hook is defined in the hooks folder and imported through its entry.'),
  enforcer('connection-map', BE, ['BE_CONNECTION_DUPLICATE'], 'Each database connection is declared once and matches the connection map.'),
  enforcer('injection-token-exported', BE, ['BE_RAW_INJECT'], 'An injection token is exported by its owner and never injected raw.'),
  enforcer('sql-owner', BE, ['BE_SQL_TABLE_OWNER'], 'A capability uses its own entities on its injected manager and in its transactions.'),
  enforcer('readonly-boundary', BE, ['BE_READONLY_BOUNDARY'], 'Messages and injected classes crossing a boundary are readonly.'),
  enforcer('source-names', BE, ['BE_SOURCE_FORM'], 'Names and forms inside a source file follow its role.'),
  enforcer('public-contract-form', BE, ['BE_PUBLIC_CONTRACT_FORM'], 'A public signature is typed by a named contract, never inline or untyped.'),
  enforcer('frontend-source-layout', FE, ['FE_SOURCE_LAYOUT_INVALID'], 'A front-end source file sits in a tier folder.'),
  enforcer('component-purity', FE, ['FE_COMPONENT_WORLD_OWNERSHIP', 'FE_WORLD_OWNER_RENDER_BOUNDARY', 'FE_CONNECTED_BLOCK_RENDER_PAIR', 'FE_PURE_REACHES_DATA', 'FE_PURE_WORLD_HOOK', 'FE_PURE_WORLD_IMPORT'], 'A pure component reaches no data or world state; its connected entry owns them.'),
  // Package-manifest contract findings stay with app check; only source import bypasses belong to lint.
  enforcer('grammar-entry', FE, ['ARCH_GRAMMAR_EXPORT_BYPASS'], 'Vendor grammar is reached only through its owner entry.'),
  enforcer('i18n-keys', FE, ['FE_I18N_KEYS'], 'Translation keys read by source and keys held by catalogs agree both ways.'),
  // The per-path judgements of the slot manifest (scripts/hfs/path-findings.mts), on a tracked TypeScript file.
  enforcer('surface-folder-two-files-only', FE, ['FE_SOURCE_FORM'], 'A page, layout or overlay folder holds its entry, drawing and styles and nothing else.', { via: 'feSurfaceFolder' }),
  enforcer('no-helper-folder-in-components', FE, ['FE_SOURCE_FORM'], 'No constants, utils, types or hooks folder lives under a component owner.', { via: 'feHelperFolder' }),
  enforcer('monorepo-tier-belongs-to-its-side', FE, ['FE_SOURCE_FORM'], 'With several apps a layer lives on its side: the shared package or the app.', { via: 'feTierSide' }),
  enforcer('route-tree-holds-routes-only', FE, ['FE_SOURCE_FORM'], 'A file under app/ is a route file of the framework.', { via: 'feRouteTree' }),
  enforcer('export-matches-folder', FE, ['FE_SOURCE_FORM'], 'A component folder exports a name of its family.', { via: 'feFolderExport' }),
  enforcer('source-tier-marker-matches-folder', FE, ['FE_SOURCE_FORM'], 'The shape a file declares matches the folder it sits in.', { via: 'feTierMarker' }),
  enforcer('route-slot-fixed-name', FE, ['FE_SOURCE_FORM'], 'A route slot file default-exports the name of the slot.', { via: 'feRouteSlotName' }),
  enforcer('use-client-only-at-boundary', FE, ['FE_CLIENT_BOUNDARY'], 'The client directive stands only on a file that needs the client.', { via: 'feClientMark' }),
  enforcer('server-module-marks-server-only', FE, ['FE_SERVER_ONLY_MARK'], 'A module that uses a server API starts with the server-only marker.', { via: 'feServerMark' }),
  enforcer('web-storage-only-in-modules', FE, ['FE_STORAGE_OUTSIDE_MODULES'], 'Web storage is touched only inside modules.', { via: 'feWebStorage' }),
  enforcer('fe-stack-import', FE, ['FE_STACK_FORBIDDEN'], 'The front-end stack has one library per concern.', { via: 'feStackImport' }),
  enforcer('i18n-stack-in-one-module', FE, ['FE_I18N_PLACEMENT'], 'The next-intl stack is built by @starci/next-i18n alone.', { via: 'feI18nModule' }),
  enforcer('navigation-from-intl', FE, ['FE_I18N_NAVIGATION'], 'Navigation comes from the locale-aware owner.', { via: 'feNavigation' }),
  enforcer('next-font-owner', FE, ['FE_FONT_LOAD'], 'One module loads the fonts.', { via: 'feFontOwner' }),
  enforcer('page-exports-metadata', FE, ['FE_PAGE_METADATA_MISSING'], 'A page exports its metadata.', { via: 'fePageMetadata' }),
  enforcer('no-env-outside-config', FE, ['FE_ENV_OWNER'], 'Only the config owner reads the environment.', { via: 'feEnvOwner' }),
  enforcer('fetch-only-in-api-client', FE, ['FE_TRANSPORT_OWNER'], 'Only the API client talks over the wire.', { via: 'feWireOwner' }),
  enforcer('class-names-in-colocated-file', FE, ['FE_COMPONENT_API'], 'Reusable className declarations stand in the colocated classNames.ts.', { via: 'feClassNamesFile' }),
  enforcer('base-import-pair', FE, ['FE_COMPONENT_API'], 'A pure component is reached only through its own connected entry.', { via: 'feBaseImportPair' }),
  enforcer('hooks-folder-holds-hooks-only', FE, ['FE_HOOKS_ARE_HOOKS'], 'A file under hooks defines hooks.', { via: 'feHooksMold' }),
  enforcer('swr-only-in-family', FE, ['FE_SWR_OUTSIDE_FAMILY'], 'A request hook is used only inside the SWR family.', { via: 'feSwrOwner' }),
  enforcer('slot-undeclared', BOTH, ['HFS_SLOT_UNDECLARED', 'HFS_SLOT_AMBIGUOUS', 'HFS_SLOT_NOT_ENABLED'], 'A TypeScript file is owned by exactly one slot of the repository.', { origin: 'repo' }),
  enforcer('source-suffix', BE, ['BE_SOURCE_FORM'], 'A source file name is index.ts, main.ts, a migration or <kebab-name>.<suffix>.ts with a suffix of the closed list.', { origin: 'repo' }),
  enforcer('spec-placement', BE, ['BE_SPEC_PLACEMENT'], 'A spec file lives in one of the four test layers and nowhere else.', { origin: 'repo' }),
  // The two below are emitted into context.errors today, not into violations.
  enforcer('package-imports-app', BOTH, ['ARCH_PACKAGE_IMPORTS_APP'], 'A package never imports an app.'),
  enforcer('package-export-bypass', BOTH, ['ARCH_PACKAGE_EXPORT_BYPASS'], 'A package is imported only through its declared exports.'),
  // The molds of the back-end files (`be-entrypoint-only-in-apps`, R117, `be-job-shape`, `be-third-party-owner`): a file's place, siblings and base class.
  enforcer('job-shape', BE, ['BE_JOB_SHAPE'], 'A job processor extends `FencedProcessor` and a job step implements `JobStep`, each in its job folder and nowhere else.', { via: 'jobShape' }),
  enforcer('module-definition-required', BE, ['BE_MODULE_DEFINITION_MISSING'], 'A module has a sibling module definition and options file, extends its `ConfigurableModuleClass`, and is imported only as `X.register(...)`.', { via: 'moduleDefinition' }),
  enforcer('third-party-import-owner', BE, ['BE_THIRD_PARTY_OWNER'], 'A declared third-party SDK is imported only by one integration owner.', { via: 'thirdPartyOwner' }),
  enforcer('health-signals', BE, ['BE_HEALTH_SIGNALS'], 'Every API app exposes /health/live and /health/ready.', { via: 'healthSignals' }),
  // The molds that moved from the back-end canon, one machine check under the name of the rule (mold-core-checks.mts).
  enforcer('no-global-decorator', BE, ['BE_MODULE_SHAPE'], 'No module is decorated `@Global()`.', { via: 'no-global-decorator' }),
  enforcer('typed-module-definition', BE, ['BE_MODULE_SHAPE'], 'A configurable module builder names its options type.', { via: 'typed-module-definition' }),
  enforcer('one-module-per-file', BE, ['BE_MODULE_SHAPE'], 'A file declares one module.', { via: 'one-module-per-file' }),
  enforcer('import-owner-entry', BE, ['BE_PUBLIC_SURFACE'], 'Another owner is imported through its `index.ts`, never through a tier or a deep path.', { via: 'import-owner-entry' }),
  enforcer('no-self-module-alias', BE, ['BE_PUBLIC_SURFACE'], 'A file imports its own owner relatively, never through the module alias.', { via: 'no-self-module-alias' }),
  enforcer('no-folder-reexport', BE, ['BE_PUBLIC_SURFACE'], 'An `index.ts` is the surface of one owner and re-exports named symbols only.', { via: 'no-folder-reexport' }),
  enforcer('no-relative-capability-escape', BE, ['BE_PUBLIC_SURFACE'], 'A relative import never leaves its own capability.', { via: 'no-relative-capability-escape' }),
  enforcer('service-isolation', BE, ['BE_SERVICE_ISOLATION'], 'A service app imports no file of a sibling service app.', { via: 'service-isolation' }),
  enforcer('no-repository-class', BE, ['BE_UNNAMED_DATA_ACCESS'], 'No repository or DAO class wraps the `EntityManager`.', { via: 'no-repository-class' }),
  enforcer('must-inject-entity-manager', BE, ['BE_UNNAMED_DATA_ACCESS'], 'An `EntityManager` parameter carries `InjectEntityManagerOf` of a declared database.', { via: 'must-inject-entity-manager' }),
  enforcer('no-injected-repository', BE, ['BE_UNNAMED_DATA_ACCESS'], 'No `@InjectRepository`, no `Repository` type, no `TypeOrmModule.forFeature`.', { via: 'no-injected-repository' }),
  enforcer('require-entity-table-name', BE, ['BE_UNNAMED_DATA_ACCESS'], '`@Entity()` names its table.', { via: 'require-entity-table-name' }),
  enforcer('no-test-double-in-source', BE, ['BE_SOURCE_FORM'], 'Production source declares nothing named as a test double.', { via: 'no-test-double-in-source' }),
  enforcer('infra-needs-injector', BE, ['BE_RAW_INJECT'], 'A constructor parameter typed by infrastructure or a package carries its injector.', { via: 'infra-needs-injector' }),
  enforcer('no-module-ref', BE, ['BE_RAW_INJECT'], 'No `ModuleRef`: a provider is injected, never looked up.', { via: 'no-module-ref' }),
  enforcer('no-forward-ref', BE, ['BE_RAW_INJECT'], 'No `forwardRef`: a dependency cycle is broken, never hidden.', { via: 'no-forward-ref' }),
  enforcer('em-injection-slots', BE, ['BE_TRANSPORT_SHAPE'], 'Only the layers allowed to hold the `EntityManager` receive it.', { via: 'em-injection-slots' }),
  enforcer('entity-extends-base', BE, ['BE_ENTITY_EXTENDS_BASE'], 'An entity takes the shared columns from the base class.', { via: 'entity-extends-base' }),
  enforcer('sql-text-files', BE, ['BE_PERSISTENCE_NO_RAW_SQL'], 'Only the test world holds `*.sql.ts` files and imports the names of the `sql` tag.', { via: 'no-raw-sql' }),
  // The door, event, error and test molds: one machine check judges several rules, and each finding names its mold.
  enforcer('door-lives-in-features', BE, ['BE_TRANSPORT_SHAPE'], 'A door is declared in a feature, never in a capability.', { mold: 'door-lives-in-features' }),
  enforcer('cli-command-shape', BE, ['BE_CLI_COMMAND_SHAPE'], 'A cli command file declares one command in its one shape.', { mold: 'cli-command-shape' }),
  enforcer('cli-client-boundary', BE, ['BE_CLI_CLIENT_BOUNDARY'], 'A cli client reaches the back end only through its doors.', { mold: 'cli-client-boundary' }),
  enforcer('cli-owner', BE, ['BE_CLI_OWNER'], 'Command-line libraries stay in the cli owners.', { mold: 'cli-owner' }),
  enforcer('realtime-shape', BE, ['BE_REALTIME_SHAPE'], 'A realtime door sits in its place with its one shape.', { mold: 'realtime-shape' }),
  enforcer('realtime-read-only', BE, ['BE_REALTIME_WRITES'], 'A realtime door reads and pushes, never writes.', { mold: 'realtime-read-only' }),
  enforcer('message-carries-params-only', BE, ['BE_CQRS_SHAPE'], 'A command or query holds one `params` constructor parameter and declares nothing else.', { mold: 'message-carries-params-only' }),
  enforcer('message-typed-result', BE, ['BE_CQRS_SHAPE'], 'A message extends `Command<R>` / `Query<R>` from `@nestjs/cqrs` and declares `readonly params`.', { mold: 'message-typed-result' }),
  enforcer('projection-write-owner', BE, ['BE_PROJECTION_WRITE_OWNER'], 'A projection table is written only by its projection.', { mold: 'projection-write-owner' }),
  enforcer('job-write-owner', BE, ['BE_JOB_WRITE_OUTSIDE_OWNER'], 'The job entity is written only by `platform/jobs`.', { mold: 'job-write-owner' }),
  enforcer('test-world-shape', BE, ['BE_TEST_TOPOLOGY'], 'The test world declares itself in its one shape.', { mold: 'test-world-shape' }),
  enforcer('own-jwks-only', BE, ['BE_AUTH_JWT_OWN_JWKS'], 'A token is verified against the own JWKS only.', { mold: 'own-jwks-only' }),
  enforcer('no-auth-use-guards', BE, ['BE_DEFAULT_DENY'], 'No `@UseGuards` of an authentication guard: the app guard denies by default.', { mold: 'no-auth-use-guards' }),
  enforcer('no-guard-injects-guard', BE, ['BE_DEFAULT_DENY'], 'A guard never injects another guard.', { mold: 'no-guard-injects-guard' }),
  enforcer('schema-place', BE, ['BE_SCHEMA_PLACE'], 'A validation schema sits in a schema file.', { mold: 'schema-place' }),
  enforcer('schema-file-values-only', BE, ['BE_SCHEMA_PLACE'], 'A schema file declares values only.', { mold: 'schema-file-values-only' }),
  enforcer('error-home', BE, ['BE_ERROR_HOME'], 'An error class sits in the errors file of its owner.', { mold: 'error-home' }),
  enforcer('no-model-call-in-e2e', BE, ['BE_SPEC_QUALITY'], 'An end-to-end spec calls no real model.', { mold: 'no-model-call-in-e2e' }),
  enforcer('e2e-uses-production-transport', BE, ['BE_SPEC_QUALITY'], 'An end-to-end spec drives the app through its production transport.', { mold: 'e2e-uses-production-transport' }),
  enforcer('no-buffered-upload', BE, ['BE_UPLOAD_BUFFERED'], 'An upload is streamed, never buffered.', { mold: 'no-buffered-upload' }),
  enforcer('public-needs-reason', BE, ['BE_DEFAULT_DENY'], '`@Public` names its reason.', { mold: 'public-needs-reason' }),
  enforcer('event-dedupe-key', BE, ['BE_EVENT_BUS_SHAPE'], 'An event payload carries a business dedupe key.', { mold: 'event-dedupe-key' }),
  enforcer('no-framework-logger', BE, ['BE_LOGGER_REQUIRED'], 'The framework logger is used only by `platform/logging`.', { mold: 'no-framework-logger' }),
  enforcer('transport-injections', BE, ['BE_TRANSPORT_SHAPE'], 'A transport class injects only the bus.', { mold: 'transport-is-thin' }),
  enforcer('handler-dependencies', BE, ['BE_CQRS_SHAPE'], 'A handler injects services and projections only.', { mold: 'handler-is-thin' }),
  enforcer('use-case-files', BE, ['BE_CQRS_SHAPE'], 'The application layer holds no use-case file or class.', { mold: 'no-use-case' }),
  enforcer('in-process-events', BE, ['BE_CQRS_SHAPE'], 'No in-process event mechanism is imported, built or extended.', { mold: 'no-event-bus' }),
  enforcer('event-consumer-placement', BE, ['BE_EVENT_CONSUMER_SHAPE'], 'An event consumer sits in the message transport, named after its event.', { mold: 'event-consumer-shape' }),
  enforcer('projection-vocabulary', BE, ['BE_PROJECTION_SHAPE'], 'A projection recomputes or reads, and keeps its entity to itself.', { mold: 'projection-shape' }),
  enforcer('ai-gateway-clients', BE, ['BE_AI_GATEWAY_CLIENT'], 'Only the gateway clients of the model library are built.', { mold: 'ai-client-through-gateway' }),
  enforcer('graphql-json-tunnel', BE, ['BE_DEFAULT_DENY'], 'No `GraphQLJSON` tunnels untyped data through the schema.', { mold: 'no-untyped-body' }),
  // The capability-ownership and app-root molds (mold-core-checks.mts).
  enforcer('injector-only', BE, ['BE_RAW_INJECT'], 'A raw injection decorator is written only by the owner\'s injector.', { via: 'injector-only' }),
  enforcer('infra-import-owner', BE, ['BE_INFRA_OWNER'], 'A library is imported only by the capability that owns it.', { via: 'infra-import-owner' }),
  enforcer('http-client-only-in-integrations', BE, ['BE_INFRA_OWNER'], 'The `HttpClient` port is called only by an integration.', { via: 'http-client-only-in-integrations' }),
  enforcer('one-connection-per-database', BE, ['BE_CONNECTION_DUPLICATE'], 'A connection is registered once, in the platform database capability.', { via: 'one-connection-per-database' }),
  enforcer('entity-manager-holding', BE, ['BE_UNNAMED_DATA_ACCESS'], 'A connection is held, typed and provided only by the platform database capability.', { via: 'named-entity-manager-only' }),
  enforcer('app-env-reader', BE, ['BE_APP_ENV_REQUIRED'], 'Every app env file exports its typed `EnvSource` reader.', { via: 'app-env-required' }),
  enforcer('entity-file-imports', BE, ['BE_ENTITY_IN_CONTRACT'], 'An entity file imports no GraphQL types and no validators.', { via: 'no-entity-in-contract' }),
  // The module, app-root and composition molds (mold-core-checks.mts).
  enforcer('is-global-only-in-app', BE, ['BE_MODULE_SHAPE'], 'Only an app registers a module with `isGlobal`.', { via: 'is-global-only-in-app' }),
  enforcer('no-cross-owner-module-import', BE, ['BE_MODULE_SHAPE'], 'A module never imports the module of another owner.', { via: 'no-cross-owner-module-import' }),
  enforcer('capability-module-shape', BE, ['BE_MODULE_SHAPE'], 'A capability module is built by its module definition and registers through it.', { via: 'capability-module-shape' }),
  enforcer('static-module-register', BE, ['BE_MODULE_SHAPE'], 'A module is configured by a static `register`.', { via: 'static-module-register' }),
  enforcer('no-direct-env-read', BE, ['BE_CONFIG_OWNER'], 'Only the config owner reads the process environment.', { via: 'no-direct-env-read' }),
  enforcer('app-options-composition-free', BE, ['BE_APP_OPTIONS_COMPOSITION'], 'An app options file composes no modules.', { via: 'app-options-composition-free' }),
  enforcer('app-composition-typed', BE, ['BE_COMPOSITION_UNTYPED', 'BE_APP_BUSINESS_ROLE'], 'A composition file declares typed composition only.', { via: 'app-composition-typed' }),
  enforcer('app-module-list-inline', BE, ['BE_APP_MODULE_LIST_INLINE'], 'The app module writes its module list in place.', { via: 'app-module-list-inline' }),
  enforcer('ddl-renderer-imports', BE, ['BE_SCHEMA_AUTHORITY'], 'A DDL renderer imports no database client and is reached only from the cli and the root packages.', { via: 'no-runtime-schema' }),
  enforcer('injector-form', BE, ['BE_RAW_INJECT'], 'An injector is a zero-argument typed `injector<T>(token)` over a `unique symbol`; `provide:` is a class or such a token.', { via: 'injector-shape' }),
  // The door molds (mold-door-*.mts).
  enforcer('handler-overrides-process', BE, ['BE_CQRS_SHAPE'], 'A handler overrides `process`, never `execute`.', { mold: 'handler-overrides-process' }),
  enforcer('provider-key-custody', BE, ['BE_AI_KEY_CUSTODY'], 'Only the AI gateway names an upstream provider key.', { mold: 'provider-key-custody' }),
  enforcer('error-family-shape', BE, ['BE_ERROR_HOME'], 'An error file declares one error family in its one shape.', { mold: 'error-family-shape' }),
  enforcer('no-capability-imports-features', BE, ['BE_TRANSPORT_SHAPE'], 'A capability never imports a feature.', { mold: 'no-capability-imports-features' }),
  enforcer('tests-infra-only-in-world', BE, ['BE_TEST_TOPOLOGY'], 'Only the test world builds or changes infrastructure.', { mold: 'tests-infra-only-in-world' }),
  enforcer('graphql-json-scalar', BE, ['BE_TRANSPORT_SHAPE'], 'A door imports no free-form JSON scalar.', { mold: 'no-graphql-json' }),
  // The declaration and door checks (job-declarations, rest-doors, webhook-doors, unit-test-colocated).
  enforcer('job-next-declared', BE, ['BE_JOB_NEXT_DECLARED'], 'The `next` of a job names declared jobs.', { via: 'jobNextDeclared' }),
  enforcer('job-progress-door', BE, ['BE_JOB_PROGRESS_SHAPE'], 'Job progress has its typed topic and the one guarded job-progress door.', { via: 'jobProgress' }),
  enforcer('rest-door-needs-a-reason', BE, ['BE_REST_DOOR_EVIDENCE'], 'A REST door shows why it is one.', { via: 'restDoorReason' }),
  enforcer('rest-route-declared', BE, ['BE_REST_ROUTE_UNDECLARED'], 'A REST route is declared by its operation.', { via: 'restRouteDeclared' }),
  enforcer('webhook-door', BE, ['BE_WEBHOOK_SHAPE'], 'A webhook file declares one signed door that injects only what a door may.', { via: 'webhookShape' }),
  enforcer('webhook-signature-scope', BE, ['BE_WEBHOOK_SCOPE'], 'Signed metadata and public delivery routes belong to the webhook kind.', { via: 'webhookScope' }),
  enforcer('unit-test-colocated', BE, ['BE_TEST_TOPOLOGY'], 'A unit spec sits beside its subject, and every logic file has one.', { via: 'unitTestColocated' }),
]);

/** The exact editor rules APP CHECK hands to HFS on both full and partial runs. */
export const HFS_EDITOR_RULES = new Set(LINT_ENFORCERS.flatMap(rule => rule.plugins.map(plugin => `starci-${plugin}/${rule.id}`)));
export const LINT_CODES = new Set(LINT_ENFORCERS.flatMap(e => e.codes));

export const TS_SOURCE = /\.(?:[cm]?tsx?)$/;

/** The code and check pairs a row with `via` claims: a row without one leaves them alone, so a finding reaches one rule. */
const CLAIMED = new Set(LINT_ENFORCERS.flatMap(rule => (rule.via === undefined ? [] : rule.codes.map(code => `${code} ${rule.via}`))));

/** The molds a row claims by name: a machine check that judges several rules names the one on each finding. */
const MOLDS = new Set(LINT_ENFORCERS.flatMap(rule => (rule.mold === undefined ? [] : [rule.mold])));

/** True when a finding sits on an existing TypeScript file of the repository: the only findings an editor can show on a line. */
function attachesToSource(repositoryRoot: string, violation: SurfaceFinding | null | undefined): boolean {
  const file = violation?.path;
  if (typeof file !== 'string' || !TS_SOURCE.test(file)) return false;
  return fs.existsSync(path.join(repositoryRoot, ...file.split('/')));
}

/** The finding's code: a machine violation spells it `ruleId`, a repository finding `code`. */
export const codeOf = (finding: SurfaceFinding | null | undefined): string | undefined => finding?.ruleId ?? finding?.code;

/** Whether `finding` (with its origin and check tags) belongs to `enforcer`. */
export const belongsTo = (enforcer: LintEnforcer, finding: SurfaceFinding): boolean => enforcer.codes.includes(codeOf(finding) as string)
  && (finding.origin ?? 'machine') === (enforcer.origin ?? 'machine')
  && (enforcer.mold === undefined ? (finding.mold === undefined || !MOLDS.has(finding.mold)) && (enforcer.via === undefined ? !CLAIMED.has(`${codeOf(finding)} ${finding.check}`) : finding.check === enforcer.via)
    : finding.mold === enforcer.mold);

/** True when some lint rule owns the finding and it sits on an existing TypeScript file: it is an ESLint report, not a `starci app check` finding. */
export const onLintSurface = (repositoryRoot: string, finding: SurfaceFinding): boolean => LINT_ENFORCERS.some(enforcer => belongsTo(enforcer, finding)) && attachesToSource(repositoryRoot, finding);
