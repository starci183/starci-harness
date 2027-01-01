# Production environment key roster

This inventory declares names, consumers and mounted file paths. `starci app secret init` seals a placeholder for each member the deploy grants once the environment has a recipient rule (`starci app secret server-key`). Replace every value through `starci app secret set --env prod/app` before the first release; the deploy makes the Swarm secrets from them. The runtime template tracks no ciphertext; its specs generate members with ephemeral identities in disposable copies. Scaffolding supplies no deployment credential or successful deployment.

| Key | Consumer |
| --- | --- |
| `PORT` | API listener |
| `HTTP_SECURITY_ALLOWED_ORIGINS` | API origin allowlist |
| `CORE_DB_URL` | API least-privilege database connection; sealed in `secrets/core-db-url`; reads `CORE_DB_URL_FILE` at `/run/secrets/CORE_DB_URL` |
| `CORE_DB_SCHEMA` | API core database schema |
| `CORE_DB_POOL_MAX` | API core database pool size (default 20) |
| `CORE_DB_ACQUIRE_TIMEOUT` | API core database connection acquire timeout (default 10s) |
| `POSTGRES_PASSWORD` | The db service's superuser password; sealed in `secrets/db-password`; reads `POSTGRES_PASSWORD_FILE` at `/run/secrets/POSTGRES_PASSWORD` |
| `GOOGLE_CLIENT_ID` | API Google OAuth client |
| `GOOGLE_CLIENT_SECRET` | API Google OAuth client; sealed in `secrets/google-client-secret`; reads `GOOGLE_CLIENT_SECRET_FILE` at `/run/secrets/GOOGLE_CLIENT_SECRET` |
| `GOOGLE_CALLBACK_URL` | API Google OAuth callback door |
| `AUTH_JWT_ISSUER` | API access-token issuer |
| `AUTH_WEB_ORIGIN` | API origin of the web app: where the Google callback lands and the only origin a return address may name |
| `AUTH_JWT_AUDIENCE` | API access-token audience |
| `AUTH_JWT_KEY_ID` | API signing key id, published in the JWKS |
| `AUTH_COOKIE_DOMAIN` | API cookie `Domain` (a bare domain such as `example.com`, no scheme or port); optional while the web and the API share one host, required when they are served on different hosts, because a host-only refresh cookie never reaches the web server's forwarded `Cookie` header |
| `AUTH_COOKIE_NAME` | API refresh cookie name (an RFC 6265 token, default `refresh_token`); optional. Apps that share a parent cookie `Domain` must each set a distinct name, or one app's sign-in overwrites the other's and its refresh cookie reaches the other API |
| `AUTH_JWT_PRIVATE_KEY` | API Ed25519 (EdDSA) signing key; sealed in `secrets/auth-jwt-private-key`; reads `AUTH_JWT_PRIVATE_KEY_FILE` at `/run/secrets/AUTH_JWT_PRIVATE_KEY` |
| `STORAGE_ENDPOINT` | API storage endpoint: the public host of the app's own `storage` service (the ingress routes it to the S3 port, never the console) |
| `STORAGE_REGION` | API storage signing region |
| `STORAGE_BUCKET` | API storage bucket |
| `STORAGE_ACCESS_KEY_ID` | API storage credential; sealed in `secrets/storage-access-key-id`; reads `STORAGE_ACCESS_KEY_ID_FILE` at `/run/secrets/STORAGE_ACCESS_KEY_ID` |
| `STORAGE_SECRET_ACCESS_KEY` | API storage credential; sealed in `secrets/storage-secret-access-key`; reads `STORAGE_SECRET_ACCESS_KEY_FILE` at `/run/secrets/STORAGE_SECRET_ACCESS_KEY` |
| `MINIO_ROOT_USER` | The object store and its loader: the same value as `STORAGE_ACCESS_KEY_ID`; sealed in `secrets/storage-root`; reads `MINIO_ROOT_USER_FILE` at `/run/secrets/MINIO_ROOT_USER` |
| `MINIO_ROOT_PASSWORD` | The object store and its loader: the same value as `STORAGE_SECRET_ACCESS_KEY`; sealed in `secrets/storage-root`; reads `MINIO_ROOT_PASSWORD_FILE` at `/run/secrets/MINIO_ROOT_PASSWORD` |
| `MAIL_HOST`, `MAIL_PORT`, `MAIL_SECURITY` | API outgoing mail server and how its channel is secured (`starttls` is required to succeed, `tls` is implicit TLS) |
| `MAIL_FROM`, `MAIL_FROM_NAME` | API sender address and name of the confirmation and reset mails |
| `MAIL_DEFAULT_LANGUAGE`, `MAIL_CONFIRM_TTL_SECONDS`, `MAIL_RESET_TTL_SECONDS` | API mail language (`vi` or `en`) and link lifetimes; optional |
| `MAIL_USER`, `MAIL_PASSWORD` | API mail server login; optional, the password sealed, its member granted to the api; reads `MAIL_PASSWORD_FILE` at `/run/secrets/MAIL_PASSWORD` |
| `APP_ENV`, `APP_BUILD_VERSION`, `APP_COMMIT`, `METRICS_PORT`, `GLITCHTIP_DSN`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_TRACES_SAMPLER_ARG`, `OTEL_SERVICE_NAME` | Monitoring of every back-end program (`@starci/monitor`); all optional, each part is off without its setting. `GLITCHTIP_DSN` is a secret |
| `NEXT_PUBLIC_APP_ENV`, `NEXT_PUBLIC_APP_BUILD_VERSION`, `NEXT_PUBLIC_APP_COMMIT`, `NEXT_PUBLIC_GLITCHTIP_DSN` | Front-end monitoring (`@starci/monitor`); all optional, no error is sent without the tracker address |
| `DATABASE_URL` | `starci app db migrate` connects as the database's migrator (`core_migrator`), which runs every migration under `SET ROLE core_owner`; the superuser only bootstraps the roles and backs up, and migrate refuses it (`DB_MIGRATE_ROLE`). `starci app db dump` and `contract:emit` read it from the operator's environment |
| `NEXT_PUBLIC_SITE_URL` | Front-end site URL |
| `NEXT_PUBLIC_API_URL` | Front-end auth doors of the API |
| `NEXT_PUBLIC_GRAPHQL_URL` | Front-end GraphQL transport |
| `STATICS_BUCKET`, `STATICS_PREFIX`, `STATICS_PUBLIC` | The `storage-init` job: the bucket, the prefix it mirrors `statics/` into, and whether that prefix alone is publicly readable (`download` or `none`) |
| `NEXT_PUBLIC_STATICS_URL` | Front-end public base of the repo-owned statics: `https://storage.<host>/<bucket>/statics` (the `storage` service, `contexts/app/brand.md`) |

Public front-end configuration is supplied at build time and stays outside sealed custody. Set real values in the `.starcistacks/prod/app/secrets/*.enc.yaml` members the deploy grants; the deploy makes each Swarm secret, named by its content, so nobody creates one by hand. The database deploy workflow reads `DATABASE_URL` from the sealed `database-url` member of its environment; it never enters an API container.
