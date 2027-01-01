import type { NextMonitorConfig } from "@starci/monitor/next"

/** The only process-environment reader in the web app. */
const required = (name: string, value: string | undefined): string => {
    if (value === undefined || value === "") throw new Error(`${name} is not set`)
    return value
}

/** The public origin used for metadata. */
export const siteUrl = (): string => required("NEXT_PUBLIC_SITE_URL", process.env.NEXT_PUBLIC_SITE_URL)
/** The public origin of the API whose auth doors modules/auth calls; the browser holds no credential of its own. */
export const apiUrl = (): string => required("NEXT_PUBLIC_API_URL", process.env.NEXT_PUBLIC_API_URL)

/** A setting that may be left out; an empty one is left out too. */
const optional = (value: string | undefined): string | undefined => (value === "" ? undefined : value)

/** What the web app is monitored with, on the server and in the browser; without a tracker address nothing is sent. */
export const monitorConfig = (): NextMonitorConfig => ({
    app: "{{project}}",
    web: "{{app}}",
    env: optional(process.env.NEXT_PUBLIC_APP_ENV) ?? "unknown",
    version: optional(process.env.NEXT_PUBLIC_APP_BUILD_VERSION) ?? "unversioned",
    commit: optional(process.env.NEXT_PUBLIC_APP_COMMIT) ?? "unknown",
    dsn: optional(process.env.NEXT_PUBLIC_GLITCHTIP_DSN),
})
