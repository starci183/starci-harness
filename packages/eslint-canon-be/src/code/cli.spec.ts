import test from "node:test"
import { at, typedTester } from "../../fixtures/typed/tester.ts"
import { cliBootstrap } from "./cli.ts"

const declaration = {
    apps: [{ name: "api", kind: "api" }, { name: "cli", kind: "cli" }],
    connections: [{ name: "core", envPrefix: "CORE_DB", owner: "api", isolation: "database" }],
}
const tester = typedTester({ declaration })
const CLI_MAIN = at("apps/cli/src/main.ts")
const CLI_MODULE = at("apps/cli/src/app.module.ts")
const API_MAIN = at("apps/api/src/main.ts")

const BOOT = 'import { CommandFactory } from "nest-commander"\nimport { AppModule } from "./app.module"\nvoid CommandFactory.run(AppModule)\n'

test("BE_CLI_BOOTSTRAP: the cli app boots with CommandFactory.run and never serves", () => {
    tester.run("cli-bootstrap", cliBootstrap, {
        valid: [
            { filename: CLI_MAIN, code: BOOT },
            // a renamed or namespace import of nest-commander is the same CommandFactory
            { filename: CLI_MAIN, code: 'import * as commander from "nest-commander"\nimport { AppModule } from "./app.module"\nvoid commander.CommandFactory.run(AppModule)\n' },
            // the root module of the cli app is no entry: it composes, it does not boot
            { filename: CLI_MODULE, code: 'export class AppModule {}\n' },
            // an api app is not judged by this rule
            { filename: API_MAIN, code: 'import { NestFactory } from "@nestjs/core"\nconst app = await NestFactory.create(class {})\nawait app.listen(3000)\n' },
        ],
        invalid: [
            { filename: CLI_MAIN, code: 'import { AppModule } from "./app.module"\nexport const app = AppModule\n', errors: [{ messageId: "missing" }] },
            // a local CommandFactory is not nest-commander's
            { filename: CLI_MAIN, code: 'const CommandFactory = { run: (m: unknown) => m }\nvoid CommandFactory.run(1)\n', errors: [{ messageId: "missing" }] },
            { filename: CLI_MAIN, code: `${BOOT}import { NestFactory } from "@nestjs/core"\nconst app = await NestFactory.create(class {})\nawait app.listen(3000)\n`, errors: [{ messageId: "server" }, { messageId: "server" }] },
            { filename: CLI_MODULE, code: 'import { Transport } from "@nestjs/microservices"\nexport const t = Transport\n', errors: [{ messageId: "server" }] },
            { filename: CLI_MODULE, code: 'import { ExpressAdapter } from "@nestjs/platform-express"\nexport const a = ExpressAdapter\n', errors: [{ messageId: "server" }] },
        ],
    })
})

const CLIENT_DECLARATION = {
    apps: [{ name: "api", kind: "api" }, { name: "cli", kind: "cli" }, { name: "relay-cli", kind: "client-cli", package: "@acme/relay", bin: "relay" }],
    kinds: ["api", "cli", "client-cli"],
    connections: [{ name: "core", envPrefix: "CORE_DB", owner: "api", isolation: "database" }],
}
const clientTester = typedTester({ declaration: CLIENT_DECLARATION })
const CLIENT_MAIN = at("apps/relay-cli/src/main.ts")
const CLIENT_COMPOSE = at("apps/relay-cli/src/compose/cli.ts")

test("a client cli is a cli app: it boots with CommandFactory.run, owns nest-commander and keeps its commands in its own feature root", () => {
    clientTester.run("cli-bootstrap", cliBootstrap, {
        valid: [{ filename: CLIENT_MAIN, code: BOOT }],
        invalid: [
            { filename: CLIENT_MAIN, code: 'import { AppModule } from "./app.module"\nexport const app = AppModule\n', errors: [{ messageId: "missing" }] },
            { filename: CLIENT_COMPOSE, code: 'import { ExpressAdapter } from "@nestjs/platform-express"\nexport const a = ExpressAdapter\n', errors: [{ messageId: "server" }] },
        ],
    })
})
