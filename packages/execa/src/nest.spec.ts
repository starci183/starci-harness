import assert from "node:assert/strict"
import { test } from "node:test"
import { Test } from "@nestjs/testing"
import { EXECA, ExecaModule, InjectExeca } from "./nest.ts"
import type { Execa } from "./nest.ts"

class Consumer {
    readonly client: Execa

    constructor(client: Execa) {
        this.client = client
    }
}

// Apply the parameter decorator just as the Nest TypeScript compiler does.
InjectExeca()(Consumer, undefined, 0)

const build = () => Test.createTestingModule({ imports: [ExecaModule], providers: [Consumer] })

test("InjectExeca resolves both launchers from the imported module", async () => {
    const app = await build().compile()
    try {
        const { client } = app.get(Consumer)
        assert.equal(client, app.get<Execa>(EXECA))
        assert.equal((await client.run(process.execPath, ["--version"])).stdout, process.version)
        assert.equal(client.runSync(process.execPath, ["--version"]).stdout, process.version)
    } finally {
        await app.close()
    }
})

test("overriding EXECA replaces the injected client without launching a process", async () => {
    const fake = { run: () => Promise.resolve({ stdout: "fake", failed: false }) }
    const app = await build().overrideProvider(EXECA).useValue(fake).compile()
    try {
        const { client } = app.get(Consumer)
        assert.equal(client, fake)
        assert.equal((await client.run("missing-test-binary", [])).stdout, "fake")
    } finally {
        await app.close()
    }
})
