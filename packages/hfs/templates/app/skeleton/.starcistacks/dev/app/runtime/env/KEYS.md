# Environment key roster (dev)

Names only. Dev values are generated once by the owner-armed `starci app secret init --env dev/app --execute`, sealed in
`.starcistacks/dev/app/secrets/<member>.enc.yaml` and opened by `starci app stack up --env dev/app --execute` into private files outside the repository
(`<KEY>_FILE`, which the back end reads first). The public front-end configuration is supplied by the manifest's `local.processes` environment.

| Key | Consumer |
| --- | --- |
| `PORT`, `HTTP_SECURITY_ALLOWED_ORIGINS`, `CORE_DB_SCHEMA`, `CORE_DB_POOL_MAX`, `CORE_DB_ACQUIRE_TIMEOUT` | API listener, origin allowlist, the core database's schema, pool size and acquire timeout (manifest `local.processes.api.env`) |
| `CORE_DB_URL` | API least-privilege connection as `core_app` (DML only) with this environment's own password; composed by the stack verb, read through `CORE_DB_URL_FILE` |
| `POSTGRES_PASSWORD` | The db service's superuser password (member `db`) |
| `DB_OWNER_PASSWORD` | The root the dev passwords of the logins `core_migrator` (runs the migrations under `SET ROLE core_owner`, the NOLOGIN owner of every object) and `core_readonly` derive from, and of `core_app` unless `DB_APP_PASSWORD` is declared (member `db`). No login but `postgres` (the db service's superuser, bootstrap and backup only) is a superuser |
| `DB_APP_PASSWORD` | The password of the `core_app` role in this environment's database (member `db`) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CALLBACK_URL` | API Google OAuth client and callback (local placeholders in the manifest) |
| `GOOGLE_CLIENT_SECRET` | API Google OAuth client secret (member `google`) |
| `AUTH_JWT_ISSUER`, `AUTH_JWT_AUDIENCE`, `AUTH_JWT_KEY_ID` | API access-token claims and key id (the key id is published in the JWKS) |
| `AUTH_WEB_ORIGIN` | API origin of the web app: where the Google callback lands and the only origin a return address may name |
| `AUTH_JWT_PRIVATE_KEY` | API Ed25519 (EdDSA) signing key (member `auth`) |
| `STORAGE_ENDPOINT`, `STORAGE_REGION`, `STORAGE_BUCKET` | API storage address: the dev `storage` service (MinIO) on its S3 port, and the bucket the api creates there |
| `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY` | API storage credentials and the `storage` service's root credentials (member `storage`, granted to the service through `STACK_GRANT_STORAGE`) |
| `MAIL_HOST`, `MAIL_PORT`, `MAIL_SECURITY`, `MAIL_FROM`, `MAIL_FROM_NAME` | API outgoing mail server (the dev `mail` service, Mailpit, on its SMTP port: a plain channel on loopback only) and the sender of the confirmation and reset mails |
| `MAIL_DEFAULT_LANGUAGE`, `MAIL_CONFIRM_TTL_SECONDS`, `MAIL_RESET_TTL_SECONDS` | API mail language (`vi` or `en`) and link lifetimes; optional |
| `MAIL_USER`, `MAIL_PASSWORD` | API mail server login; optional, the password reads `MAIL_PASSWORD_FILE` |
| `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_GRAPHQL_URL` | Front-end site, auth doors and GraphQL transport |
| `NEXT_PUBLIC_STATICS_URL` | Front-end public base of the repo-owned statics: `http://localhost:<storage port>/<bucket>/statics` (`contexts/app/brand.md`) |
| `STATICS_BUCKET`, `STATICS_PREFIX`, `STATICS_PUBLIC` | The dev `storage-init` service: the bucket, the prefix it mirrors `statics/` into, and whether that prefix alone is publicly readable (`download` or `none`) |
| `APP_ENV`, `APP_BUILD_VERSION`, `APP_COMMIT`, `METRICS_PORT`, `GLITCHTIP_DSN`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_TRACES_SAMPLER_ARG`, `OTEL_SERVICE_NAME` | Monitoring of every back-end program (`@starci/monitor`); all optional, each part is off without its setting. `GLITCHTIP_DSN` is a secret |
| `NEXT_PUBLIC_APP_ENV`, `NEXT_PUBLIC_APP_BUILD_VERSION`, `NEXT_PUBLIC_APP_COMMIT`, `NEXT_PUBLIC_GLITCHTIP_DSN` | Front-end monitoring (`@starci/monitor`); all optional, no error is sent without the tracker address |
| `DATABASE_URL` | `starci app db` verbs; the stack verb composes it in memory for the migration |
