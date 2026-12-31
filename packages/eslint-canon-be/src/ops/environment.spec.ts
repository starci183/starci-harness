import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { appEnvRequired } from "./environment.ts"

const MAIN = at("apps/api/src/main.ts")

test("app-env-required: the environment is read in platform/config and nowhere else", () => {
    plainTester().run("app-env-required", appEnvRequired, {
        valid: [
            { filename: MAIN, code: 'import { EnvSource } from "@modules/platform/config"\nimport { readApiEnv } from "./api.env"\nconst env = readApiEnv(EnvSource.fromProcess())' },
            { filename: at("src/modules/platform/config/env-source.config.ts"), code: "const values = { ...process.env }" },
            { filename: at("src/tests/world/database.ts"), code: "const url = process.env.CORE_DB_URL" },
            { filename: MAIN, code: "process.on('SIGTERM', stop)" },
            { filename: MAIN, code: "const process = { env: 1 }\nprocess.env" },
            { filename: MAIN, code: 'import { env } from "node:process"' },
            { filename: at("apps/api/src/api.env.ts"), code: 'import { env } from "process"' },
        ],
        invalid: [
            { filename: at("src/modules/integrations/mail/mail.client.ts"), code: 'import { env as vars } from "node:process"', errors: [{ messageId: "env" }] },
            { filename: MAIN, code: "const port = process.env.PORT", errors: [{ messageId: "env" }] },
            { filename: at("src/modules/integrations/mail/mail.client.ts"), code: 'const { env } = { env: globalThis.process["env"] }', errors: [{ messageId: "env" }] },
        ],
    })
})
