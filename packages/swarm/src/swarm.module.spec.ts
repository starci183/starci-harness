import "reflect-metadata"
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { Module } from "@nestjs/common"
import type { DynamicModule } from "@nestjs/common"
import { Test } from "@nestjs/testing"
import { InjectSwarmJobs, InjectSwarmSecrets, InjectSwarmServices, SWARM_ERROR_CODES, SWARM_JOBS, SWARM_SECRETS, SWARM_SERVICES, SwarmJobs, SwarmModule, SwarmSecrets, SwarmServices } from "./index.ts"
import type { SwarmOptions } from "./index.ts"
import { resolveSettings, systemClock, systemTimers } from "./swarm.options.ts"
import { createTestSwarm, swarmTestingModule } from "./testing/index.ts"

const OPTIONS = Symbol("app.swarm.options")

/** What a domain service holds: the three adapters, injected with the package's decorators. */
class Consumer {
    readonly jobs: SwarmJobs
    readonly secrets: SwarmSecrets
    readonly services: SwarmServices

    constructor(jobs: SwarmJobs, secrets: SwarmSecrets, services: SwarmServices) {
        this.jobs = jobs
        this.secrets = secrets
        this.services = services
    }
}
InjectSwarmJobs()(Consumer, undefined, 0)
InjectSwarmSecrets()(Consumer, undefined, 1)
InjectSwarmServices()(Consumer, undefined, 2)

const consumerModule = (imports: DynamicModule[]): DynamicModule => {
    class ConsumerModule {
        readonly kind = "consumer"
    }
    Module({})(ConsumerModule)
    return { module: ConsumerModule, imports, providers: [Consumer], exports: [Consumer] }
}

describe("SwarmModule", () => {
    it("registers the three adapters from typed options and injects them by decorator", async () => {
        const app = await Test.createTestingModule({ imports: [consumerModule([SwarmModule.register({ connection: { kind: "socket", path: "/nonexistent.sock" } })])] }).compile()
        const consumer = app.get(Consumer)
        assert.ok(consumer.jobs instanceof SwarmJobs)
        assert.ok(consumer.secrets instanceof SwarmSecrets)
        assert.ok(consumer.services instanceof SwarmServices)
        assert.equal(SwarmModule.register({ connection: { kind: "off" } }).global, false)
        await app.close()
    })

    it("registers asynchronously and globally, and an off connection refuses with OFF", async () => {
        class SettingsModule {
            readonly kind = "settings"
        }
        Module({ providers: [{ provide: OPTIONS, useValue: { connection: { kind: "off" } } }], exports: [OPTIONS] })(SettingsModule)
        const swarmModule = SwarmModule.registerAsync({ isGlobal: true, imports: [SettingsModule], inject: [OPTIONS], useFactory: (options: SwarmOptions) => options })
        assert.equal(swarmModule.global, true)
        const app = await Test.createTestingModule({ imports: [swarmModule, consumerModule([])] }).compile()
        await assert.rejects(app.get(Consumer).jobs.list(), { code: SWARM_ERROR_CODES.Off })
        await assert.rejects(app.get<SwarmSecrets>(SWARM_SECRETS).put("x", "y"), { code: SWARM_ERROR_CODES.Off })
        await app.close()
    })

    it("builds a TLS connection without opening it", async () => {
        const app = await Test.createTestingModule({
            imports: [SwarmModule.register({ connection: { kind: "tcp", host: "manager.internal", port: 2376, tls: { ca: "ca", cert: "cert", key: "key" } } })],
        }).compile()
        assert.ok(app.get<SwarmServices>(SWARM_SERVICES) instanceof SwarmServices)
        await app.close()
    })

    it("lets a spec compose the adapters over the fake engine", async () => {
        const swarm = createTestSwarm()
        const app = await Test.createTestingModule({ imports: [swarmTestingModule(swarm), consumerModule([])] }).compile()
        assert.equal(app.get(Consumer).jobs, swarm.jobs)
        assert.equal(app.get<SwarmJobs>(SWARM_JOBS), swarm.jobs)
        await app.close()
        const fallback = await Test.createTestingModule({ imports: [swarmTestingModule()] }).compile()
        assert.ok(fallback.get<SwarmJobs>(SWARM_JOBS) instanceof SwarmJobs)
        await fallback.close()
    })
})

describe("SwarmModule shutdown", () => {
    it("stops the watches of the registered adapters when the application shuts down", async () => {
        const app = await Test.createTestingModule({ imports: [SwarmModule.register({ connection: { kind: "socket", path: process.platform === "win32" ? "\\\\.\\pipe\\starci-swarm-none" : "/nonexistent/engine.sock" } })] }).compile()
        await app.init()
        const errors: string[] = []
        const watch = await app.get<SwarmJobs>(SWARM_JOBS).watch({ initialBackoffMs: 60_000 }, () => undefined)
        const other = await app.get<SwarmJobs>(SWARM_JOBS).watch({ onError: (error) => errors.push(error.code) }, () => undefined)
        await new Promise((resolve) => setTimeout(resolve, 50))
        assert.deepEqual([watch.state().connected, watch.state().lastError, errors[0]], [false, SWARM_ERROR_CODES.Unavailable, SWARM_ERROR_CODES.Unavailable])
        await app.close()
        assert.deepEqual([watch.state().stopped, other.state().stopped], [true, true])
    })

    it("stops the watches of a testing module's adapters too", async () => {
        const swarm = createTestSwarm()
        const app = await Test.createTestingModule({ imports: [swarmTestingModule(swarm)] }).compile()
        await app.init()
        const watch = await swarm.jobs.watch({}, () => undefined)
        await app.close()
        assert.deepEqual([watch.state().stopped, swarm.engine.openStreams], [true, 0])
    })
})

describe("options", () => {
    it("applies the defaults", () => {
        const resolved = resolveSettings({ connection: { kind: "off" } })
        assert.deepEqual([resolved.apiVersion, resolved.requestTimeoutMs, resolved.pollIntervalMs, resolved.updateAttempts, resolved.clock, resolved.nameSuffix], ["1.44", 30_000, 2000, 3, systemClock, undefined])
    })

    it("refuses an API version older than 1.44 and non-positive numbers", () => {
        for (const apiVersion of ["1.41", "1.43", "2.0", "v1.44", "1.4"]) assert.throws(() => resolveSettings({ connection: { kind: "off" }, apiVersion }), { code: SWARM_ERROR_CODES.SpecInvalid }, apiVersion)
        assert.equal(resolveSettings({ connection: { kind: "off" }, apiVersion: "1.56" }).apiVersion, "1.56")
        assert.throws(() => resolveSettings({ connection: { kind: "off" }, requestTimeoutMs: 0 }), { code: SWARM_ERROR_CODES.SpecInvalid })
        assert.throws(() => resolveSettings({ connection: { kind: "off" }, updateAttempts: 1.5 }), { code: SWARM_ERROR_CODES.SpecInvalid })
    })

    it("has system timers that run and cancel", async () => {
        let ran = 0
        systemTimers.schedule(() => (ran += 1), 1)
        systemTimers.schedule(() => (ran += 10), 1).cancel()
        await new Promise((resolve) => setTimeout(resolve, 20))
        assert.equal(ran, 1)
        const resolved = resolveSettings({ connection: { kind: "off" } })
        assert.deepEqual([resolved.timers, resolved.random], [systemTimers, Math.random])
    })

    it("has a system clock that sleeps", async () => {
        const before = systemClock.now()
        await systemClock.sleep(5)
        assert.ok(systemClock.now() >= before)
    })
})
