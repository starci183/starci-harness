import { MONITOR_ERROR_CODES, MonitorError } from "./monitor.error.ts"

/** What the package reads of the settings of an app. */
export interface MonitorEnv {
    /** The text of a setting, or undefined. */
    optional(key: string): string | undefined
}

/** What an app knows of itself; it wins over the setting. */
export interface MonitorIdentity {
    /** The short name of the app, as `shop`. Its processes share it. */
    readonly app: string
    readonly env?: string | undefined
    readonly version?: string | undefined
    readonly commit?: string | undefined
}

/** Who a process is and which parts of its monitor run. A part that is not there is off. */
export interface MonitorConfig {
    readonly app: string
    readonly env: string
    readonly version: string
    readonly commit: string
    /** Where the metrics are served: a port nothing public leads to. */
    readonly serve?: { readonly port: number }
    /** Where faults are sent. */
    readonly errors?: { readonly dsn: string }
    /** Where traces are sent, the share of them that is, and the name of this process among the others of the app. */
    readonly traces?: { readonly endpoint: string; readonly ratio: number; readonly service?: string }
}

const refuse = (key: string, why: string): never => {
    const refusal: Error = new MonitorError(MONITOR_ERROR_CODES.ConfigInvalid, { key, why })
    throw refusal
}

const settingOf = (env: MonitorEnv, key: string): string | undefined => {
    const text = env.optional(key)?.trim()
    return text === "" ? undefined : text
}

const portOf = (env: MonitorEnv): number | undefined => {
    const text = settingOf(env, "METRICS_PORT")
    if (text === undefined) return undefined
    const port = Number(text)
    if (!/^\d{1,5}$/u.test(text) || port < 1 || port > 65_535) refuse("METRICS_PORT", "it is no port")
    const own = settingOf(env, "PORT")
    if (own !== undefined && Number(own) === port) refuse("METRICS_PORT", "it is the port of the app itself, which the public reaches")
    return port
}

/** An address of the form, without ever repeating it: a DSN carries a key. */
const addressOf = (env: MonitorEnv, key: string, fits: (url: URL) => boolean): string | undefined => {
    const text = settingOf(env, key)
    if (text === undefined) return undefined
    if (!URL.canParse(text)) return refuse(key, "it is no address")
    const url = new URL(text)
    if (!["http:", "https:"].includes(url.protocol) || !fits(url)) return refuse(key, "it is not of the form it needs")
    return text
}

const ratioOf = (env: MonitorEnv): number => {
    const text = settingOf(env, "OTEL_TRACES_SAMPLER_ARG")
    if (text === undefined) return 0.1
    const ratio = Number(text)
    if (!(ratio >= 0 && ratio <= 1)) refuse("OTEL_TRACES_SAMPLER_ARG", "it is no number from 0 to 1")
    return ratio
}

/** Reads the settings of the monitor. An absent one turns its part off; a wrong one refuses the start, for a monitor that is silently off is noticed when it is needed. */
export const parseMonitorConfig = (env: MonitorEnv, given: MonitorIdentity): MonitorConfig => {
    const port = portOf(env)
    const dsn = addressOf(env, "GLITCHTIP_DSN", (url) => url.username !== "" && /\/\d+$/u.test(url.pathname))
    const service = settingOf(env, "OTEL_SERVICE_NAME")
    const endpoint = addressOf(env, "OTEL_EXPORTER_OTLP_ENDPOINT", () => true)
    return {
        app: given.app,
        env: given.env ?? settingOf(env, "APP_ENV") ?? "unknown",
        version: given.version ?? settingOf(env, "APP_BUILD_VERSION") ?? "unversioned",
        commit: given.commit ?? settingOf(env, "APP_COMMIT") ?? "unknown",
        ...(port === undefined ? {} : { serve: { port } }),
        ...(dsn === undefined ? {} : { errors: { dsn } }),
        ...(endpoint === undefined ? {} : { traces: { endpoint, ratio: ratioOf(env), ...(service === undefined ? {} : { service }) } }),
    }
}
