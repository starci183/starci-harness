import { type EnvSource, parseServerConfig } from "@modules/platform/config"
import { parseDatabaseConfig } from "@modules/platform/database"
import { parseHttpConfig } from "@modules/platform/http"
import { parseHttpSecurityConfig } from "@modules/platform/http-security"
import { parseLoggingConfig } from "@modules/platform/logging"
import { parsePassportConfig } from "@modules/integrations/passport"
import { parseMailConfig } from "@modules/integrations/mail"
import { parseMonitorConfig } from "@starci/monitor"
import { parseObjectStorageConfig } from "@modules/integrations/object-storage"

/** The API environment values required before composition. */
export interface ApiEnv {
    /** The HTTP listener. */
    readonly server: ReturnType<typeof parseServerConfig>
    /** Where log lines go besides stdout and stderr: Loki when LOKI_URL is declared. */
    readonly logging: ReturnType<typeof parseLoggingConfig>
    /** Who this program is to its monitor, and which parts of it run: each is off without its setting. */
    readonly monitor: ReturnType<typeof parseMonitorConfig>
    /** The origin allowlist and rate limits. */
    readonly httpSecurity: ReturnType<typeof parseHttpSecurityConfig>
    /** What the outbound HTTP client trusts beyond Node's bundled certificate authorities. */
    readonly http: ReturnType<typeof parseHttpConfig>
    /** The least-privilege PostgreSQL connection to the app's own database. */
    readonly database: ReturnType<typeof parseDatabaseConfig>
    /** Google OAuth, the app's own access tokens and the refresh cookie. */
    readonly passport: ReturnType<typeof parsePassportConfig>
    /** S3-compatible object storage. */
    readonly objectStorage: ReturnType<typeof parseObjectStorageConfig>
    /** Outgoing mail: the SMTP server and the app's own mail settings. */
    readonly mail: ReturnType<typeof parseMailConfig>
}

/** Reads the API environment; missing or invalid values fail boot, and secrets use `_FILE` first. */
export const readApiEnv = (env: EnvSource): ApiEnv => ({
    server: parseServerConfig(env),
    logging: parseLoggingConfig(env, "api"),
    monitor: parseMonitorConfig(env, { app: "{{project}}" }),
    httpSecurity: parseHttpSecurityConfig(env),
    http: parseHttpConfig(env),
    database: parseDatabaseConfig(env, "core"),
    passport: parsePassportConfig(env),
    objectStorage: parseObjectStorageConfig(env),
    mail: parseMailConfig(env),
})
