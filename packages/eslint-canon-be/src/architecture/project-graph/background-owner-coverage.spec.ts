// proves: BE_BACKGROUND_UNOWNED
import fs from "node:fs"
import test from "node:test"
import { projectFixture } from "../../../fixtures/project/tester.ts"
import { rules } from "./project-graph.ts"
import { ruleNamed } from "../../../fixtures/rule-tester.ts"

const owned = "src/features/api/owned/transport/message/owned.consumer.ts"
const apiOnly = "src/features/api/api-only/transport/message/api-only.consumer.ts"
const orphan = "src/features/api/orphan/transport/message/orphan.consumer.ts"
const apps = [{ name: "core", kind: "api" }, { name: "jobs", kind: "worker" }]
const files = {
    "apps/core/src/app.module.ts": 'import { Module } from "@nestjs/common"; import { ApiOnlyMessageModule } from "../../../src/features/api/api-only"; @Module({ imports: [ApiOnlyMessageModule] }) export class AppModule {}\n',
    "apps/jobs/src/main.ts": "void 0;\n",
    "apps/jobs/src/app.module.ts": 'import { Module } from "@nestjs/common"; import { OwnedMessageModule } from "../../../src/features/api/owned"; @Module({ imports: [OwnedMessageModule] }) export class AppModule {}\n',
    "src/features/api/owned/index.ts": 'export { OwnedMessageModule } from "./transport/message/owned-message.module";\n',
    "src/features/api/owned/transport/message/owned-message.module.ts": 'import { Module } from "@nestjs/common"; import { OwnedConsumer } from "./owned.consumer"; @Module({ providers: [OwnedConsumer] }) export class OwnedMessageModule {}\n',
    [owned]: "export class OwnedConsumer {}\n",
    "src/features/api/api-only/index.ts": 'export { ApiOnlyMessageModule } from "./transport/message/api-only-message.module";\n',
    "src/features/api/api-only/transport/message/api-only-message.module.ts": 'import { Module } from "@nestjs/common"; import { ApiOnlyConsumer } from "./api-only.consumer"; @Module({ providers: [ApiOnlyConsumer] }) export class ApiOnlyMessageModule {}\n',
    [apiOnly]: "export class ApiOnlyConsumer {}\n",
    "src/features/api/orphan/index.ts": "export const orphan = true;\n",
    [orphan]: "export class OrphanConsumer {}\n",
}

test(`\`be-background-unowned\`: worker-composed consumers pass while api-only and unowned consumers are refused`, (t) => {
      const fixture = projectFixture({ apps, files })
      t.after(fixture.cleanup)
      fixture.tester.run("background-unowned", ruleNamed(rules, "background-unowned"), {
          valid: [{ filename: fixture.at(owned), code: fs.readFileSync(fixture.at(owned), "utf8") }],
          invalid: [
              {
                  filename: fixture.at(apiOnly),
                  code: fs.readFileSync(fixture.at(apiOnly), "utf8"),
                  errors: [{ line: 1, message: /BE_BACKGROUND_UNOWNED.*is a consumer that no (?:worker|service) app composes/ }],
              },
              {
                  filename: fixture.at(orphan),
                  code: fs.readFileSync(fixture.at(orphan), "utf8"),
                  errors: [{ line: 1, message: /BE_BACKGROUND_UNOWNED.*is a consumer that no (?:worker|service) app composes/ }],
              },
          ],
      })
  })
