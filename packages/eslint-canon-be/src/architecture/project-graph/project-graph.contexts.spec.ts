import fs from "node:fs"
import test from "node:test"
import { projectFixture } from "../../../fixtures/project/tester.ts"
import { rules } from "./project-graph.ts"
import type { TestContext } from "node:test"
import type { ProjectFixture } from "../../../fixtures/project/tester.ts"
import type { SideDeclaration } from "../../../fixtures/app.ts"
import { ruleNamed } from '../../../fixtures/rule-tester.ts';

// Bounded contexts (`be-context-owner` BE_CONTEXT_OWNER, `be-context-coupling` BE_CONTEXT_COUPLING, `be-context-transaction` BE_CONTEXT_TRANSACTION, `be-context-platform-tables` BE_CONTEXT_PLATFORM_TABLES, and the
// per-connection carve-out of BE_SCHEMA_OWNER). One repository of three contexts: identity, order (with the cart capability) and billing.
// A connection is a context; a capability belongs to the connection its persistence arrays are registered on.
const DATABASE = "src/modules/platform/database"
const DOMAIN = "src/modules/domain"
const PLATFORM = "src/modules/platform"
const pascal = (name: string) => name.charAt(0).toUpperCase() + name.slice(1)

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
const IDENTITY_INDEX = "export class IdentityService { lookup(): string { return 'user'; } }\nexport class AuthGuard {}\nexport class CredentialGuard {}\n"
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

const BASE: Readonly<Record<string, string>> = {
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
const repo = (t: TestContext, files: Readonly<Record<string, string>> = {}, options: { readonly connections?: SideDeclaration["connections"]; readonly apps?: readonly { readonly name: string; readonly kind: string }[]; readonly rootFiles?: Readonly<Record<string, string>> } = {}) => {
    const f = projectFixture({ files: { ...BASE, ...files }, ...(options.rootFiles ? { rootFiles: options.rootFiles } : {}), declaration: { connections: options.connections ?? CONNECTIONS, databases: Object.fromEntries((options.connections ?? CONNECTIONS).map((connection) => [connection.name, { schema: connection.name, apps: [connection.owner ?? connection.name] }])) }, apps: options.apps ?? APPS })
    t.after(f.cleanup)
    return f
}
const textOf = (f: ProjectFixture, files: Readonly<Record<string, string>>, rel: string) => files[rel] ?? BASE[rel] ?? fs.readFileSync(f.at(rel), "utf8")
const lineOf = (text: string, needle: string) => text.split("\n").findIndex((line: string) => line.includes(needle)) + 1
const ok = (f: ProjectFixture, files: Readonly<Record<string, string>>, rels: readonly string[]) => rels.map((rel: string) => ({ filename: f.at(rel), code: textOf(f, files, rel) }))
/** A violating case: [rel, [needle, /message/], ...]; the line is the first line holding the needle. */
const bad = (f: ProjectFixture, files: Readonly<Record<string, string>>, list: readonly (readonly [string, ...(readonly [string, RegExp])[]])[]) => list.map(([rel, ...errors]) => {
    const code = textOf(f, files, rel)
    return { filename: f.at(rel), code, errors: errors.map(([needle, message]) => ({ line: lineOf(code, needle), message })) }
})

// BE_CONTEXT_OWNER ----------------------------------------------------------------------------------------------------------
test("context-owner: an app composes only the contexts it owns, the cli app composes them all", (t) => {
    const files = {
        "apps/order/src/app.module.ts": registration([ORDER_ENTRY, BILLING_ENTRY]),
        "apps/billing/src/app.module.ts": registration([BILLING_ENTRY]),
        "apps/cli/src/app.module.ts": registration([IDENTITY_ENTRY, ORDER_ENTRY]),
    }
    const f = repo(t, files)
    f.tester.run("context-owner", ruleNamed(rules, "context-owner"), {
        valid: ok(f, files, ["apps/identity/src/app.module.ts", "apps/billing/src/app.module.ts"]),
        invalid: [...bad(f, files, [
            ["apps/order/src/app.module.ts", ["import { billingEntities", /App order imports src\/modules\/domain\/billing, a capability of context billing of billing/], ["@Module", /App order composes database billing, the context of billing/]],
            ["apps/cli/src/app.module.ts", ["import { Module }", /cli app cli does not compose database billing/]],
        ])],
    })
})

test("context-owner: an app imports no capability of a context it does not own", (t) => {
    const files = {
        "apps/order/src/app.module.ts": `${registration([ORDER_ENTRY])}import { IdentityService } from '../../../src/modules/domain/identity';\nexport const lookup = IdentityService;\n`,
        "apps/billing/src/app.module.ts": `${registration([BILLING_ENTRY])}import { cartEntities as carts } from '../../../src/modules/domain/cart';\nexport const own = carts;\n`,
        "apps/billing/src/auth.module.ts": `import { AuthGuard, CredentialGuard } from '../../../src/modules/domain/identity';\nexport const guards = [AuthGuard, CredentialGuard];\n`,
    }
    const f = repo(t, files)
    f.tester.run("context-owner", ruleNamed(rules, "context-owner"), {
        valid: ok(f, files, ["apps/identity/src/app.module.ts", "apps/cli/src/app.module.ts", "apps/billing/src/auth.module.ts"]),
        invalid: [...bad(f, files, [
            ["apps/order/src/app.module.ts", ["import { IdentityService }", /App order imports src\/modules\/domain\/identity, a capability of context identity of identity/]],
            ["apps/billing/src/app.module.ts", ["import { cartEntities as carts }", /App billing imports src\/modules\/domain\/cart, a capability of context order of order/]],
        ])],
    })
})

// BE_CONTEXT_COUPLING -------------------------------------------------------------------------------------------------------
const importing = (specifier: string, symbol: string) => `import { ${symbol} } from '${specifier}';\nexport class OrderService { run() { return ${symbol}; } }\n`
test("context-coupling: no import of another context's capability; a same-context or platform import is fine", (t) => {
    const files = {
        [`${DOMAIN}/order/order.service.ts`]: importing("../identity", "IdentityService"),
        [`${DOMAIN}/order/cart.service.ts`]: importing("../cart", "CartService"),
        [`${DOMAIN}/order/db.service.ts`]: importing("../../platform/database", "sql"),
        [`${DOMAIN}/billing/billing.service.ts`]: importing("../order", "orderEntities"),
    }
    const f = repo(t, files)
    f.tester.run("context-coupling", ruleNamed(rules, "context-coupling"), {
        valid: ok(f, files, [`${DOMAIN}/order/cart.service.ts`, `${DOMAIN}/order/db.service.ts`]),
        invalid: [...bad(f, files, [
            [`${DOMAIN}/order/order.service.ts`, ["import { IdentityService }", /imports src\/modules\/domain\/identity \(context identity\)/]],
            [`${DOMAIN}/billing/billing.service.ts`, ["import { orderEntities }", /context billing\) imports src\/modules\/domain\/order \(context order\)/]],
        ])],
    })
})

test("context-coupling: an entity relation never crosses a context", (t) => {
    const files = {
        [`${DOMAIN}/order/persistence/entities/order.entity.ts`]: "import { Column, Entity, PrimaryColumn, ManyToOne } from 'typeorm';\nimport { UserEntity } from '../../../identity/persistence/entities/identity.entity';\nimport { CartEntity } from '../../../cart/persistence/entities/cart.entity';\n@Entity(\"orders\")\nexport class OrderEntity {\n  @PrimaryColumn({ name: 'id', type: 'uuid' }) id!: string;\n  @ManyToOne(() => UserEntity) buyer!: UserEntity;\n  @ManyToOne(() => CartEntity) cart!: CartEntity;\n}\n",
        [`${DOMAIN}/identity/persistence/entities/identity.entity.ts`]: entity("UserEntity", "users"),
        [`${DOMAIN}/cart/persistence/entities/cart.entity.ts`]: entity("CartEntity", "carts"),
    }
    const f = repo(t, files)
    f.tester.run("context-coupling", ruleNamed(rules, "context-coupling"), {
        valid: ok(f, files, [`${DOMAIN}/identity/persistence/entities/identity.entity.ts`, `${DOMAIN}/cart/persistence/entities/cart.entity.ts`]),
        invalid: [...bad(f, files, [[`${DOMAIN}/order/persistence/entities/order.entity.ts`, ["@ManyToOne(() => UserEntity)", /ManyToOne relation in src\/modules\/domain\/order \(context order\) targets an entity of src\/modules\/domain\/identity \(context identity\)/]]])],
    })
})

// BE_CONTEXT_TRANSACTION ----------------------------------------------------------------------------------------------------
const MANAGER = "import type { EntityManager } from '../../platform/database/manager';\n"
const SERVICE = (body: string) => `import { InjectEntityManagerOf } from '../../platform/database/database.decorators';\nimport { BillingService } from '../billing';\nimport { CartService } from '../cart';\n${MANAGER}export class OrderService {\n  constructor(\n    @InjectEntityManagerOf('order') private readonly entityManager: EntityManager,\n    @InjectEntityManagerOf('billing') private readonly billingManager: EntityManager,\n    private readonly billing: BillingService,\n    private readonly cart: CartService,\n  ) {}\n${body}}\n`
test("context-transaction: a transaction uses one connection and calls no other context", (t) => {
    const files = {
        [`${DOMAIN}/order/clean.service.ts`]: SERVICE("  async place() {\n    const total = this.cart.total();\n    await this.entityManager.transaction(async (manager) => { await manager.save(total); });\n    await this.billingManager.save(this.billing.charge());\n  }\n"),
        [`${DOMAIN}/order/split.service.ts`]: SERVICE("  async place() {\n    await this.entityManager.transaction(async (manager) => { await manager.save(1); await this.billingManager.save(2); });\n  }\n"),
        [`${DOMAIN}/order/call.service.ts`]: SERVICE("  async place() {\n    await this.entityManager.transaction(async (manager) => { await manager.save(this.billing.charge()); });\n  }\n"),
        [`${DOMAIN}/order/nested.service.ts`]: SERVICE("  async place() {\n    await this.entityManager.transaction(async (manager) => { await this.billingManager.transaction(async (inner) => { await inner.save(1); }); });\n  }\n"),
    }
    const f = repo(t, files)
    f.tester.run("context-transaction", ruleNamed(rules, "context-transaction"), {
        valid: ok(f, files, [`${DOMAIN}/order/clean.service.ts`]),
        invalid: [...bad(f, files, [
            [`${DOMAIN}/order/split.service.ts`, ["this.billingManager.save(2)", /uses the entity manager of connection billing/]],
            [`${DOMAIN}/order/call.service.ts`, ["this.billing.charge()", /calls src\/modules\/domain\/billing of context billing/]],
            [`${DOMAIN}/order/nested.service.ts`, ["this.billingManager.transaction", /uses the entity manager of connection billing/]],
        ])],
    })
})

// BE_CONTEXT_PLATFORM_TABLES and the per-connection carve-out of BE_SCHEMA_OWNER ---------------------------------------------
const BUS_INDEX = "export class EventBus { publish(event: unknown, manager: unknown): void { void event; void manager; } }\n"
const busFiles = capability("platform", "event-bus", "event_outbox", BUS_INDEX)
const BUS_ORDER_ENTRY = "{ name: 'order', entities: [...orderEntities, ...cartEntities, ...eventBusEntities] }"
const BUS_BILLING_ENTRY = "{ name: 'billing', entities: [...billingEntities, ...eventBusEntities] }"
const withBus = (entry: readonly string[]) => registration(entry).replace("@Module(", "import { eventBusEntities } from '../../../src/modules/platform/event-bus';\n@Module(")
const PUBLISHER = `import { InjectEntityManagerOf } from '../../platform/database/database.decorators';\nimport { EventBus } from '../../platform/event-bus';\n${MANAGER}export class Publisher {\n  constructor(\n    @InjectEntityManagerOf('order') private readonly entityManager: EntityManager,\n    @InjectEntityManagerOf('billing') private readonly billingManager: EntityManager,\n    private readonly bus: EventBus,\n  ) {}\n  async publishOrder() { await this.entityManager.transaction(async (manager) => { this.bus.publish('order.placed', manager); }); }\n  async publishBilling() { await this.billingManager.transaction(async (manager) => { this.bus.publish('record.issued', manager); }); }\n}\n`
test("context-platform-tables: the event-bus tables exist on every connection that publishes through it", (t) => {
    const missing = {
        ...busFiles,
        "apps/order/src/app.module.ts": withBus([BUS_ORDER_ENTRY]),
        "apps/cli/src/app.module.ts": withBus([IDENTITY_ENTRY, BUS_ORDER_ENTRY, BILLING_ENTRY]),
        [`${DOMAIN}/billing/publisher.service.ts`]: PUBLISHER,
    }
    const f = repo(t, missing)
    f.tester.run("context-platform-tables", ruleNamed(rules, "context-platform-tables"), {
        valid: ok(f, missing, [`${PLATFORM}/event-bus/index.ts`]),
        invalid: [...bad(f, missing, [[`${DOMAIN}/billing/publisher.service.ts`, ["this.bus.publish('record.issued', manager)", /passes the entity manager of connection billing to event-bus, but the tables of event-bus are not registered on billing \(registered: order\)/]]])],
    })
    const complete = {
        ...busFiles,
        "apps/order/src/app.module.ts": withBus([BUS_ORDER_ENTRY]),
        "apps/billing/src/app.module.ts": withBus([BUS_BILLING_ENTRY]),
        "apps/cli/src/app.module.ts": withBus([IDENTITY_ENTRY, BUS_ORDER_ENTRY, BUS_BILLING_ENTRY]),
        [`${DOMAIN}/billing/publisher.service.ts`]: PUBLISHER,
    }
    const g = repo(t, complete)
    g.tester.run("context-platform-tables", ruleNamed(rules, "context-platform-tables"), { valid: ok(g, complete, [`${DOMAIN}/billing/publisher.service.ts`]), invalid: [] })
})

// The per-connection carve-out of BE_SCHEMA_OWNER for http-security: each service keeps its rate-limit windows in its own domain database
// (perConnection of slot be.persistence, the harness's list alone), while a domain table in two databases is still refused.
const FOUR = [...CONNECTIONS, { name: "ledger", envPrefix: "LEDGER", owner: "ledger", isolation: "schema" }]
const FOUR_APPS = [...APPS.filter((app) => app.kind !== "cli"), { name: "ledger", kind: "api" }, { name: "cli", kind: "cli" }]
const securityFiles = capability("platform", "http-security", "rate_limit_windows", "export class RateLimitGuard {}\n")
const withSecurity = (entry: readonly string[]) => registration(entry).replace("@Module(", "import { httpSecurityEntities } from '../../../src/modules/platform/http-security';\n@Module(")
const SECURED = {
    identity: "{ name: 'identity', entities: [...identityEntities, ...httpSecurityEntities] }",
    order: "{ name: 'order', entities: [...orderEntities, ...cartEntities, ...httpSecurityEntities] }",
    billing: "{ name: 'billing', entities: [...billingEntities, ...httpSecurityEntities] }",
    ledger: "{ name: 'ledger', entities: httpSecurityEntities }",
}
const securedApps = {
    ...securityFiles,
    "apps/identity/src/app.module.ts": withSecurity([SECURED.identity]),
    "apps/order/src/app.module.ts": withSecurity([SECURED.order]),
    "apps/billing/src/app.module.ts": withSecurity([SECURED.billing]),
    "apps/ledger/src/app.module.ts": withSecurity([SECURED.ledger]),
    "apps/cli/src/app.module.ts": withSecurity(Object.values(SECURED)),
}
const APP_MODULES = ["identity", "order", "billing", "ledger", "cli"].map((app) => `apps/${app}/src/app.module.ts`)
test("schema-owner: the http-security rate-limit table on 4 databases passes, a domain table on 2 databases is refused", (t) => {
    const f = repo(t, securedApps, { connections: FOUR, apps: FOUR_APPS })
    f.tester.run("schema-owner", ruleNamed(rules, "schema-owner"), {
        valid: ok(f, securedApps, [...APP_MODULES, `${PLATFORM}/http-security/index.ts`, `${PLATFORM}/http-security/persistence/entities/http-security.entity.ts`]),
        invalid: [],
    })
    const LEAK = "{ name: 'ledger', entities: [...billingEntities, ...httpSecurityEntities] }"
    const leaked = {
        ...securedApps,
        "apps/ledger/src/app.module.ts": withSecurity([LEAK]),
        "apps/cli/src/app.module.ts": withSecurity([SECURED.identity, SECURED.order, SECURED.billing, LEAK]),
    }
    const g = repo(t, leaked, { connections: FOUR, apps: FOUR_APPS })
    g.tester.run("schema-owner", ruleNamed(rules, "schema-owner"), {
        valid: ok(g, leaked, ["apps/identity/src/app.module.ts", "apps/order/src/app.module.ts", `${PLATFORM}/http-security/index.ts`]),
        invalid: [...bad(g, leaked, [["apps/cli/src/app.module.ts", ["{ name: 'ledger'", /BE_SCHEMA_OWNER.*The billing capability's entities are registered on databases billing and ledger/]]])],
    })
})

// BE_SQL_TABLE_OWNER, tightened: a context reads and writes only its own context's tables ------------------------------------
const SQL_FILE = (statements: readonly (readonly [string, string])[]) => `import { sql } from '../../../platform/database';\n${statements.map(([name, text]) => `export const ${name} = sql\`${text}\`;\n`).join("")}`
// The app reads its tables from db/migrations (SQL authority); a capability owns the table named for it.
const TABLES = { "db/migrations/order/20261105000000_tables.sql": ["identity", "order", "cart", "billing"].map((table) => `CREATE TABLE public.${table} (id uuid PRIMARY KEY);`).join("\n") + "\n" }
test("sql-owner: a cross-context JOIN or read is refused, a same-context read passes", (t) => {
    const files = {
        [`${DOMAIN}/order/persistence/order.sql.ts`]: SQL_FILE([
            ["SAME_CONTEXT", "SELECT o.id FROM cart o WHERE o.id = $1"],
            ["CROSS_JOIN", "SELECT o.id FROM cart o JOIN billing i ON i.id = o.id WHERE o.id = $1 LIMIT 1"],
            ["CROSS_READ", "SELECT u.id FROM identity u WHERE u.id = $1"],
        ]),
    }
    const f = repo(t, files, { rootFiles: TABLES })
    f.tester.run("sql-owner", ruleNamed(rules, "sql-owner"), {
        valid: [],
        invalid: [...bad(f, files, [[`${DOMAIN}/order/persistence/order.sql.ts`,
            ["CROSS_JOIN", /reads table billing, owned by src\/modules\/domain\/billing \(context billing\); a context reads and writes only its own context's tables/],
            ["CROSS_READ", /reads table identity, owned by src\/modules\/domain\/identity \(context identity\)/],
        ]])],
    })
    const clean = { [`${DOMAIN}/order/persistence/order.sql.ts`]: SQL_FILE([["SAME_CONTEXT", "SELECT o.id FROM cart o WHERE o.id = $1"]]) }
    const g = repo(t, clean, { rootFiles: TABLES })
    g.tester.run("sql-owner", ruleNamed(rules, "sql-owner"), { valid: ok(g, clean, [`${DOMAIN}/order/persistence/order.sql.ts`]), invalid: [] })
})

// BE_CONTEXT_OWNER through the options file of an app: the registration literal names the connection, the database module is passed an options object.
const OPTIONS_FILE = (entry: readonly string[]) => `${Object.entries(IMPORTS).filter(([name]) => entry.some((text: string) => text.includes(name))).map(([, text]) => text).join("")}export const databases = [${entry.join(", ")}];\n`
test("context-owner: a registration literal in an app options file counts, an unresolvable runner registration is not judged", (t) => {
    const files = {
        "apps/order/src/order.options.ts": OPTIONS_FILE([ORDER_ENTRY, BILLING_ENTRY]),
        "apps/billing/src/billing.options.ts": OPTIONS_FILE([BILLING_ENTRY]),
        "apps/cli/src/app.module.ts": "import { Module } from '@nestjs/common';\nimport { DatabaseModule } from '../../../src/modules/platform/database';\nimport { orderEntities } from '../../../src/modules/domain/order';\ndeclare const name: string;\n@Module({ imports: [DatabaseModule.register({ connections: [{ name, entities: orderEntities }] })] })\nexport class AppModule {}\n",
    }
    const f = repo(t, files)
    f.tester.run("context-owner", ruleNamed(rules, "context-owner"), {
        valid: [...ok(f, files, ["apps/billing/src/billing.options.ts", "apps/cli/src/app.module.ts"])],
        invalid: [...bad(f, files, [["apps/order/src/order.options.ts", ["import { billingEntities", /App order imports src\/modules\/domain\/billing/], ["databases = [", /App order composes database billing, the context of billing/]]])],
    })
})

test("sql-owner checks entity targets of the injected manager and its transaction, ignoring unrelated receivers", (t) => {
    const service = "src/modules/domain/order/order.service.ts"
    const prelude = [
        "import { InjectEntityManagerOf } from '../../platform/database/database.decorators'",
        "import { OrderEntity } from './persistence/entities/order.entity'",
        "import { CartEntity as Basket } from '../cart/persistence/entities/cart.entity'",
        "import { IdentityEntity } from '../identity/persistence/entities/identity.entity'",
        "import type { EntityManager } from 'typeorm'",
        "export class OrderService {",
        "  constructor(@InjectEntityManagerOf('order') private readonly em: EntityManager) {}",
        "  async change(cache: Map<unknown, unknown>) {",
        "    cache.delete(Basket)",
        "    await this.em.update(OrderEntity, {}, {})",
    ]
    const source = (extra: string[]) => [...prelude, ...extra, "  }", "}", ""].join("\n")
    const clean = { [service]: source([]) }
    const valid = repo(t, clean)
    valid.tester.run("sql-owner", ruleNamed(rules, "sql-owner"), { valid: ok(valid, clean, [service]), invalid: [] })
    const files = { [service]: source([
        "    await this.em.delete(Basket, {})",
        "    await this.em.transaction(tx => tx.find(IdentityEntity, { take: 1 }))",
        "    this.em.createQueryBuilder(Basket, 'cart')",
    ]) }
    const f = repo(t, files)
    f.tester.run("sql-owner", ruleNamed(rules, "sql-owner"), {
        valid: [],
        invalid: bad(f, files, [[service, ["em.delete", /BE_SQL_TABLE_OWNER.*cart/], ["tx.find", /BE_SQL_TABLE_OWNER.*identity/], ["createQueryBuilder", /BE_SQL_TABLE_OWNER.*cart/]]]),
    })
})
