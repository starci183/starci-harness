/** R84 keeps database construction and the declared connection map behind one owner. */
// proves: BE_CONNECTION_DUPLICATE
// proves: BE_CONNECTION_DUPLICATE
import assert from "node:assert/strict"
import test from "node:test"
import { BE_DECLARATION, TYPED_ROOT, at, ruleTester } from "../fixtures/typed/tester.ts"
import { appDeclaration } from "../fixtures/app.ts"
import { hfsFromDeclaration } from "./lib/hfs.ts"
import { projectFixture } from "../fixtures/project/tester.ts"
import { oneConnectionPerDatabase } from "./connections.ts"
import { rules } from "./project-graph.ts"
import { ruleNamed } from '../fixtures/rule-tester.ts';

const DATABASE = "src/modules/platform/database"
const DECORATORS = `${DATABASE}/database.decorators.ts`
const BILLING = `${DATABASE}/billing.connection.ts`
const FILES = {
    [`${DATABASE}/index.ts`]: "export { InjectEntityManagerOf } from './database.decorators';\n",
    [DECORATORS]: "import { getEntityManagerToken } from '@nestjs/typeorm'; declare function injector(token: unknown): unknown; export const entityManagerToken = (name: string) => getEntityManagerToken(name); export const InjectEntityManagerOf = (name: string) => injector(getEntityManagerToken(name));\n",
    [`${DATABASE}/database.config.ts`]: "export const parseDatabaseConfig = () => ({ core: process.env.CORE_DB_URL, schema: process.env.CORE_DB_SCHEMA, billing: process.env.BILLING_DB_URL });\n",
    [BILLING]: 'export const BILLING_CONNECTION = "billing";\n',
}

for (const edition of ['lite'] as const) {
    test(`R84 accepts database-owned construction and rejects a domain connection in ${edition}`, () => {
        const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION), edition }, TYPED_ROOT)
        const code = 'import { DataSource } from "typeorm"; export const source = new DataSource({})'
        ruleTester({ root: TYPED_ROOT, hfs }).run("one-connection-per-database", oneConnectionPerDatabase, {
            valid: [{ filename: at(`${DATABASE}/database.module.ts`), code }],
            invalid: [{ filename: at("src/modules/domain/order/order.service.ts"), code, errors: [{ messageId: "registration" }] }],
        })
    })
    test(`R84 accepts the one injector of declared databases and rejects a per-database file in ${edition}`, (t) => {
        const fixture = projectFixture({
            edition,
            files: FILES,
            declaration: { connections: [
                { name: "core", envPrefix: "CORE", owner: "core", isolation: "database" },
                { name: "billing", envPrefix: "BILLING", owner: "core", isolation: "database" },
            ] },
        })
        t.after(fixture.cleanup)
        assert.doesNotThrow(() => { fixture.tester.run("connection-map", ruleNamed(rules, "connection-map"), {
            valid: [{ filename: fixture.at(DECORATORS), code: FILES[DECORATORS] }],
            invalid: [{ filename: fixture.at(BILLING), code: FILES[BILLING], errors: [{ message: /BE_CONNECTION_DUPLICATE/ }] }],
        }) })
    })
}
