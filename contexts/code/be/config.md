---
slots: [be.app, be.app.api, be.app.worker, be.app.cli, be.app.client-cli, be.platform]
---
# Configuration and secrets

Who reads the environment, who parses it and how values reach code: one `EnvSource`, a typed reader per app, a parser
per capability, options through injectors, no default for a secret or an address. Agents never read, print or
generate a secret value.

## BE-CONFIG-1 One reader of the environment, one reader per app

`EnvSource` of `platform/config` is the only reader of `process.env`: `EnvSource.fromProcess()` reads it once, a
declared `<KEY>_FILE` supplies the exact contents of `<KEY>` (an unreadable path stops boot), and typed readers
(`string`, `int`, `bool`, `url`, `enum`, `duration`, `secret`, `optional`, `has`, `anyDeclared`) name the missing or
malformed key in a `ConfigError`. Each app has `<app>.env.ts` exporting the `<App>Options` interface (members typed
`ReturnType<typeof parse<C>Config>`) and `read<App>Env(env: EnvSource): <App>Options`, which only calls parsers; only
`main.ts` calls it. Nothing else reads the environment: no config service, dotenv or module-level read. The env file keeps
its budget of 150 lines (`<app>.env.ts` in the `budget` of the app slots): as integrations grow (passport and
object storage among them), each integration's keys live in its own grouped options file and parser
(`<integration>.options.ts`, `parse<Integration>Config` in `<integration>.config.ts`), and the env file only names one
member per integration; it never inlines their keys.

A plain key that a chart or an environment's value file passes to a service carries the name the service's code reads. A key no code of
that service reads configures nothing while it looks set (`MESSAGE_NATS_URL` in the values, `NATS_URL` in the code); a `KEYS.md` row
names it but does not read it.

Why: one reader makes every dependency on the environment visible and fails boot on the first bad key, by name.

```ts
/** Everything the API needs from its environment, parsed once and handed to `AppModule.register`. */
export interface ApiOptions {
    /** The HTTP listener. */
    readonly server: ReturnType<typeof parseServerConfig>
    /** The least-privilege connection to the `core` database. */
    readonly database: ReturnType<typeof parseDatabaseConfig>
}

/** Parses every capability's options; a missing key stops boot naming the key. */
export const readApiEnv = (env: EnvSource): ApiOptions => ({
    server: parseServerConfig(env),
    database: parseDatabaseConfig(env, "core"),
})
```

Enforced by: `no-direct-env-read`, `config-parsed-in-main` (R43), `app-env-required` (R289), R248 ENV_PLAIN_UNREAD.

## BE-CONFIG-2 A capability parses its own config; classes read it through the injector

A configured capability or provider has `<c>.config.ts` exporting `parse<C>Config(env: EnvSource): <C>Options` (or
`| null` for an optional integration) and `<c>.options.ts` with the type. The app hands the value to
`X.register({ isGlobal: true, ...options.x })`; the module definition uses the capability's options token as its
`optionsInjectionToken`, and a class reads it with `@Inject<C>Options()`. No central config file knows every provider.

Why: a central config imports every domain and integration type and grows without an owner.

Enforced by: `config-parsed-in-main` (R43), `infra-needs-injector` (R85).

## BE-CONFIG-3 No default for a secret or an address

A secret, token, key, host, URL, bucket or database name has no default of any kind; a secret is typed `Secret`
(`env.secret(KEY)`, masked when serialized, `reveal()` only where a library needs it). A tunable (a timeout, a size, a
public provider origin) may default, inside its `<c>.config.ts` only. An optional integration with none of its keys set
parses to `null` and the app composes nothing for it; with some set, boot stops naming the missing ones.

Why: a default secret ships to production silently, and a default address points a process at the wrong system.

Enforced by: `no-secret-default` (R44), R248.

## BE-CONFIG-4 Secrets live only sealed in the stack

A secret is a sealed member of the app's stack, in the custody of PROJECT-STACKS-5
([project/secrets.md](../../project/secrets.md)), and reaches the process at runtime only through `<KEY>_FILE`, which
`EnvSource` reads (BE-CONFIG-1). Key lists name slugs, never values. A key name carries no environment: the environment of
a key is its folder (`.starcistacks/<env>/<stack>/secrets/`), so one name (`DB_OWNER_PASSWORD`) serves dev, prod and every other
unit, and each seals its own value. A sealed or declared key that starts with an environment name (`DEV_`, `PROD_`,
`PRODUCTION_`, `STAGING_`, `LOCAL_`, `TEST_`) is not used (`starci secret` refuses to seal one).

Why: one sealed location makes custody auditable and keeps plaintext out of history and agent context; a name that carries
its environment makes two environments declare two keys for one role, and the code that reads one cannot run in the other.

Enforced by: R06, R277, R253, R248 (hfs).
