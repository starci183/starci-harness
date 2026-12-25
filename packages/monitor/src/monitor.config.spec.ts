import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { parseMonitorConfig } from "./monitor.config.ts"
import type { MonitorConfig } from "./monitor.config.ts"

const read = (settings: Readonly<Record<string, string>>): MonitorConfig => parseMonitorConfig({ optional: (key) => settings[key] }, { app: "shop" })
const DSN = "https://publickey@errors.example.com/7"

describe("the settings", () => {
    it("turn every part off when they are absent or empty", () => {
        const bare = { app: "shop", env: "unknown", version: "unversioned", commit: "unknown" }
        assert.deepEqual(read({}), bare)
        assert.deepEqual(read({ METRICS_PORT: "", GLITCHTIP_DSN: " " }), bare)
    })

    it("turn on what is set, and what the app says of itself wins", () => {
        const settings = { APP_ENV: "staging", APP_BUILD_VERSION: "1.2.3", APP_COMMIT: "abc", PORT: "3000", METRICS_PORT: "9464", GLITCHTIP_DSN: DSN, OTEL_EXPORTER_OTLP_ENDPOINT: "http://collector:4318", OTEL_SERVICE_NAME: "shop_api" }
        const parts = { serve: { port: 9464 }, errors: { dsn: DSN }, traces: { endpoint: "http://collector:4318", ratio: 0.1, service: "shop_api" } }
        assert.deepEqual(read(settings), { app: "shop", env: "staging", version: "1.2.3", commit: "abc", ...parts })
        assert.equal(parseMonitorConfig({ optional: () => undefined }, { app: "shop", env: "dev", version: "2", commit: "d" }).version, "2")
        assert.equal(read({ ...settings, OTEL_TRACES_SAMPLER_ARG: "1" }).traces?.ratio, 1)
    })

    const wrong: readonly (readonly [string, Readonly<Record<string, string>>])[] = [
        ["METRICS_PORT", { METRICS_PORT: "web" }],
        ["METRICS_PORT", { METRICS_PORT: "70000" }],
        ["METRICS_PORT", { METRICS_PORT: "3000", PORT: "3000" }],
        ["GLITCHTIP_DSN", { GLITCHTIP_DSN: "secretkey" }],
        ["GLITCHTIP_DSN", { GLITCHTIP_DSN: "https://errors.example.com/secretkey" }],
        ["OTEL_EXPORTER_OTLP_ENDPOINT", { OTEL_EXPORTER_OTLP_ENDPOINT: "grpc://secretkey:4317" }],
        ["OTEL_TRACES_SAMPLER_ARG", { OTEL_EXPORTER_OTLP_ENDPOINT: "http://collector:4318", OTEL_TRACES_SAMPLER_ARG: "all" }],
    ]
    for (const [key, settings] of wrong) {
        it(`refuse the start for ${JSON.stringify(settings)}, and never repeat an address`, () => {
            assert.throws(() => read(settings), (error: unknown) => error instanceof Error && Reflect.get(error, "code") === "MONITOR_CONFIG_INVALID" && error.message.includes(key) && !error.message.includes("secretkey"))
        })
    }
})
