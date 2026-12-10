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
const CORE = `${DATABASE}/core.connection.ts`
const BILLING = `${DATABASE}/billing.connection.ts`
const FILES = {
    [`${DATABASE}/index.ts`]: "export { CORE_CONNECTION } from './core.connection'; export { BILLING_CONNECTION } from './billing.connection';\n",
    [CORE]: 'export const CORE_CONNECTION = "core";\n',
    [BILLING]: 'export const BILLING_CONNECTION = "wrong";\n',
    [`${DATABASE}/core.decorators.ts`]: "import { getEntityManagerToken } from '@nestjs/typeorm'; import { CORE_CONNECTION } from './core.connection'; declare function injector(token: unknown): unknown; export const InjectCoreEntityManager = () => injector(getEntityManagerToken(CORE_CONNECTION));\n",
    [`${DATABASE}/billing.decorators.ts`]: "import { getEntityManagerToken } from '@nestjs/typeorm'; import { BILLING_CONNECTION } from './billing.connection'; declare function injector(token: unknown): unknown; export const InjectBillingEntityManager = () => injector(getEntityManagerToken(BILLING_CONNECTION));\n",
    [`${DATABASE}/core.config.ts`]: "export const coreConfig = () => ({ host: process.env.CORE_HOST });\n",
    [`${DATABASE}/billing.config.ts`]: "export const billingConfig = () => ({ host: process.env.BILLING_HOST });\n",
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
    test(`R84 accepts declared connection names and rejects a mismatched constant in ${edition}`, (t) => {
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
            valid: [{ filename: fixture.at(CORE), code: FILES[CORE] }],
            invalid: [{ filename: fixture.at(BILLING), code: FILES[BILLING], errors: [{ message: /BE_CONNECTION_DUPLICATE/ }] }],
        }) })
    })
}
