// proves: BE_CONTEXT_OWNER
// proves: BE_CONTEXT_OWNER
// proves: BE_CONTEXT_COUPLING
// proves: BE_CONTEXT_COUPLING
// proves: BE_CONTEXT_TRANSACTION
// proves: BE_CONTEXT_TRANSACTION
// proves: BE_CONTEXT_PLATFORM_TABLES
// proves: BE_CONTEXT_PLATFORM_TABLES
import test from "node:test"
import { projectFixture } from "../fixtures/project/tester.ts"
import { rules } from "./project-graph.ts"
import type { TestContext } from "node:test"
import type { SideDeclaration } from "../fixtures/app.ts"
import { ruleNamed } from '../fixtures/rule-tester.ts';

// R174, R175, R176 and R178 share three contexts: identity, order (with cart), and billing.
// A connection is a context; a capability belongs to the connection its persistence arrays are registered on.
const DATABASE = "src/modules/platform/database"
const DOMAIN = "src/modules/domain"
const pascal = (name: string) => name.charAt(0).toUpperCase() + name.slice(1)
/** The text of a fixture file the spec wrote (a spec naming a file it did not write fails here, as the tester would). */
const textAt = (files: Readonly<Record<string, string>>, rel: string) => {
    const text = files[rel]
    if (text === undefined) throw new Error(`no fixture file ${rel}`)
    return text
}

const databaseFiles = {
    [`${DATABASE}/index.ts`]: "export { sql } from './sql';\nexport { DatabaseModule } from './database.module';\n",
    [`${DATABASE}/sql.ts`]: 'export const sql = (strings: TemplateStringsArray, ...values: unknown[]): string => strings.join("?") + values.length;\n',
    [`${DATABASE}/database.module.ts`]: "import { Module } from '@nestjs/common';\n@Module({})\nexport class DatabaseModule {\n  static register(options: { connections: { name: string }[] }) { return { module: DatabaseModule, ...options }; }\n}\n",
    [`${DATABASE}/manager.ts`]: "export declare class EntityManager { transaction<T>(run: (manager: EntityManager) => Promise<T>): Promise<T>; save(entity: unknown): Promise<void> }\n",
}
/** The one injector and the one config of the platform database capability; every declared database is reached through them. */
const injectorFiles = {
    [`${DATABASE}/database.decorators.ts`]: "export const entityManagerToken = (name: string): string => name;\nexport const InjectEntityManagerOf = (name: string): PropertyDecorator & ParameterDecorator => () => { void name; };\n",
    [`${DATABASE}/database.config.ts`]: "export const parseDatabaseConfig = () => ({ url: process.env.IDENTITY_DB_URL, schema: process.env.IDENTITY_DB_SCHEMA, order: process.env.ORDER_DB_URL, billing: process.env.BILLING_DB_URL });\n",
}
const entity = (klass: string, table: string) => `import { Column, Entity, PrimaryColumn } from 'typeorm';\n@Entity("${table}")\nexport class ${klass} {\n  @PrimaryColumn({ name: 'id', type: 'uuid' }) id!: string;\n}\n`
/** A capability with one entity and its `<c>Entities` list in persistence/entities/index.ts, exported from its index. */
const capability = (tier: string, name: string, table: string, extraIndex = "") => {
    const root = `src/modules/${tier}/${name}`
    const camel = name.replace(/-(.)/g, (_, c) => c.toUpperCase())
    const klass = `${pascal(camel)}Entity`
    return {
        [`${root}/index.ts`]: `export { ${camel}Entities } from './persistence/entities';\n${extraIndex}`,
        [`${root}/persistence/entities/index.ts`]: `import { ${klass} } from './${name}.entity';\nexport const ${camel}Entities = [${klass}];\n`,
        [`${root}/persistence/entities/${name}.entity.ts`]: entity(klass, table),
    }
}
const IDENTITY_INDEX = "export class IdentityService { lookup(): string { return 'user'; } }\n"
const BILLING_INDEX = "export class BillingService { charge(): string { return 'record'; } }\n"
const CART_INDEX = "export class CartService { total(): number { return 1; } }\n"
/** The imports an entry needs: the entity lists of every capability it names. */
const IMPORTS = {
    identityEntities: "import { identityEntities } from '../../../src/modules/domain/identity';\n",
    orderEntities: "import { orderEntities } from '../../../src/modules/domain/order';\nimport { cartEntities } from '../../../src/modules/domain/cart';\n",
    billingEntities: "import { billingEntities } from '../../../src/modules/domain/billing';\n",
}
const registration = (entry: readonly string[]) => `import { Module } from '@nestjs/common';\nimport { DatabaseModule } from '../../../src/modules/platform/database';\n${Object.entries(IMPORTS).filter(([name]) => entry.some((text: string) => text.includes(name))).map(([, text]) => text).join("")}@Module({ imports: [DatabaseModule.register({ connections: [${entry.join(", ")}] })] })\nexport class AppModule {}\n`
const IDENTITY_ENTRY = "{ name: 'identity', entities: identityEntities }"
const ORDER_ENTRY = "{ name: 'order', entities: [...orderEntities, ...cartEntities] }"
const BILLING_ENTRY = "{ name: 'billing', entities: billingEntities }"

const BASE = {
    ...databaseFiles,
    ...injectorFiles,
    ...capability("domain", "identity", "users", IDENTITY_INDEX),
    ...capability("domain", "order", "orders"),
    ...capability("domain", "cart", "carts", CART_INDEX),
    ...capability("domain", "billing", "records", BILLING_INDEX),
    "apps/identity/src/app.module.ts": registration([IDENTITY_ENTRY]),
    "apps/order/src/app.module.ts": registration([ORDER_ENTRY]),
    "apps/billing/src/app.module.ts": registration([BILLING_ENTRY]),
    "apps/cli/src/app.module.ts": registration([IDENTITY_ENTRY, ORDER_ENTRY, BILLING_ENTRY]),
}
const CONNECTIONS = [
    { name: "identity", envPrefix: "IDENTITY", owner: "identity", isolation: "database" },
    { name: "order", envPrefix: "ORDER", owner: "order", isolation: "schema" },
    { name: "billing", envPrefix: "BILLING", owner: "billing", isolation: "schema" },
]
const APPS = [{ name: "identity", kind: "api" }, { name: "order", kind: "api" }, { name: "billing", kind: "api" }, { name: "cli", kind: "cli" }]
const repo = (t: TestContext, edition: "full" | "lite", files: Readonly<Record<string, string>> = {}, options: { readonly connections?: SideDeclaration["connections"]; readonly apps?: readonly { readonly name: string; readonly kind: string }[] } = {}) => {
    const f = projectFixture({ edition, files: { ...BASE, ...files }, declaration: { connections: options.connections ?? CONNECTIONS, databases: Object.fromEntries((options.connections ?? CONNECTIONS).map((connection) => [connection.name, { schema: connection.name, apps: [connection.owner ?? connection.name] }])) }, apps: options.apps ?? APPS })
    t.after(f.cleanup)
    return f
}

const MANAGER = "import type { EntityManager } from '../../platform/database/manager';\n"
const service = (body: string) => [
    "import { InjectEntityManagerOf } from '../../platform/database/database.decorators';",
    MANAGER,
    'export class OrderService {',
    '  constructor(',
    "    @InjectEntityManagerOf('order') private readonly entityManager: EntityManager,",
    "    @InjectEntityManagerOf('billing') private readonly billingManager: EntityManager,",
    '  ) {}',
    body,
    '}',
].join('\n')
const busFiles = capability('platform', 'event-bus', 'event_outbox',
    'export class EventBus { publish(event: unknown, manager: unknown): void { void event; void manager; } }\n')
const BUS_ORDER_ENTRY = "{ name: 'order', entities: [...orderEntities, ...cartEntities, ...eventBusEntities] }"
const withBus = (entries: readonly string[]) => registration(entries).replace('@Module(', "import { eventBusEntities } from '../../../src/modules/platform/event-bus';\n@Module(")
const publisher = (prefix: string) => [
    "import { InjectEntityManagerOf } from '../../platform/database/database.decorators';",
    "import { EventBus } from '../../platform/event-bus';",
    MANAGER,
    'export class Publisher {',
    "  constructor(@InjectEntityManagerOf('" + prefix.toLowerCase() + "') private readonly entityManager: EntityManager, private readonly bus: EventBus) {}",
    "  async publish() { await this.entityManager.transaction(async (manager) => { this.bus.publish('order.placed', manager); }); }",
    '}',
].join('\n')

for (const edition of ['lite'] as const) {
    test(edition + ' context-owner accepts owned composition and rejects a foreign context', (t) => {
        const files = { 'apps/order/src/app.module.ts': registration([ORDER_ENTRY, BILLING_ENTRY]) }
        const f = repo(t, edition, files)
        f.tester.run('context-owner', ruleNamed(rules, 'context-owner'), {
            valid: [{ filename: f.at('apps/identity/src/app.module.ts'), code: BASE['apps/identity/src/app.module.ts'] }],
            invalid: [{
                filename: f.at('apps/order/src/app.module.ts'),
                code: files['apps/order/src/app.module.ts'],
                errors: [
                    { message: /App order imports src.modules.domain.billing, a capability of context billing of billing/ },
                    { message: /App order composes database billing, the context of billing/ },
                ],
            }],
        })
    })

    test(edition + ' context-coupling accepts a same-context import and rejects a foreign context', (t) => {
        const files = {
            [DOMAIN + '/order/clean.service.ts']: "import { CartService } from '../cart';\nexport const local = CartService;\n",
            [DOMAIN + '/order/foreign.service.ts']: "import { IdentityService } from '../identity';\nexport const foreign = IdentityService;\n",
        }
        const f = repo(t, edition, files)
        f.tester.run('context-coupling', ruleNamed(rules, 'context-coupling'), {
            valid: [{ filename: f.at(DOMAIN + '/order/clean.service.ts'), code: textAt(files, DOMAIN + '/order/clean.service.ts') }],
            invalid: [{
                filename: f.at(DOMAIN + '/order/foreign.service.ts'),
                code: textAt(files, DOMAIN + '/order/foreign.service.ts'),
                errors: [{ message: /imports src.modules.domain.identity .context identity./ }],
            }],
        })
    })

    test(edition + ' context-transaction accepts one manager and rejects a second connection', (t) => {
        const files = {
            [DOMAIN + '/order/clean.service.ts']: service('  async place() { await this.entityManager.transaction(async (manager) => { await manager.save(1); }); }'),
            [DOMAIN + '/order/foreign.service.ts']: service('  async place() { await this.entityManager.transaction(async (manager) => { await manager.save(1); await this.billingManager.save(2); }); }'),
        }
        const f = repo(t, edition, files)
        f.tester.run('context-transaction', ruleNamed(rules, 'context-transaction'), {
            valid: [{ filename: f.at(DOMAIN + '/order/clean.service.ts'), code: textAt(files, DOMAIN + '/order/clean.service.ts') }],
            invalid: [{
                filename: f.at(DOMAIN + '/order/foreign.service.ts'),
                code: textAt(files, DOMAIN + '/order/foreign.service.ts'),
                errors: [{ message: /uses the entity manager of connection billing/ }],
            }],
        })
    })

    test(edition + ' context-platform-tables accepts registered tables and rejects a missing registration', (t) => {
        const files = {
            ...busFiles,
            'apps/order/src/app.module.ts': withBus([BUS_ORDER_ENTRY]),
            'apps/cli/src/app.module.ts': withBus([IDENTITY_ENTRY, BUS_ORDER_ENTRY, BILLING_ENTRY]),
            [DOMAIN + '/order/publisher.service.ts']: publisher('Order'),
            [DOMAIN + '/billing/publisher.service.ts']: publisher('Billing'),
        }
        const f = repo(t, edition, files)
        f.tester.run('context-platform-tables', ruleNamed(rules, 'context-platform-tables'), {
            valid: [{ filename: f.at(DOMAIN + '/order/publisher.service.ts'), code: textAt(files, DOMAIN + '/order/publisher.service.ts') }],
            invalid: [{
                filename: f.at(DOMAIN + '/billing/publisher.service.ts'),
                code: textAt(files, DOMAIN + '/billing/publisher.service.ts'),
                errors: [{ message: /passes the entity manager of connection billing to event-bus, but the tables of event-bus are not registered on billing/ }],
            }],
        })
    })
}
