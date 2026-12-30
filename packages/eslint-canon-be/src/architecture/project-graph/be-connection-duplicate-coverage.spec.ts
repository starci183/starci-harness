/** `be-connection-duplicate` keeps database construction and the declared connection map behind one owner. */
// proves: BE_CONNECTION_DUPLICATE
// proves: BE_CONNECTION_DUPLICATE
import assert from "node:assert/strict"
import test from "node:test"
import { projectFixture } from "../../../fixtures/project/tester.ts"
import { rules } from "./project-graph.ts"
import { ruleNamed } from '../../../fixtures/rule-tester.ts';

const DATABASE = "src/modules/platform/database"
const DECORATORS = `${DATABASE}/database.decorators.ts`
const BILLING = `${DATABASE}/billing.connection.ts`
const FILES = {
    [`${DATABASE}/index.ts`]: "export { InjectEntityManagerOf } from './database.decorators';\n",
    [DECORATORS]: "import { getEntityManagerToken } from '@nestjs/typeorm'; declare function injector(token: unknown): unknown; export const entityManagerToken = (name: string) => getEntityManagerToken(name); export const InjectEntityManagerOf = (name: string) => injector(getEntityManagerToken(name));\n",
    [`${DATABASE}/database.config.ts`]: "export const parseDatabaseConfig = () => ({ core: process.env.CORE_DB_URL, schema: process.env.CORE_DB_SCHEMA, billing: process.env.BILLING_DB_URL });\n",
    [BILLING]: 'export const BILLING_CONNECTION = "billing";\n',
}
  test(`\`be-connection-duplicate\` accepts the one injector of declared databases and rejects a per-database file`, (t) => {
      const fixture = projectFixture({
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
