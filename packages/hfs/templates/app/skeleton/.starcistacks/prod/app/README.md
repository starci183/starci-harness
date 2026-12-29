# Production stack

The tracked model declares Docker Swarm application services and one digest-pinned Caddy ingress.
The `db` service (the digest-pinned StarCi PostgreSQL with pgvector and pgmq) supplies PostgreSQL on a named volume; sign-in is the API's own (Passport) and storage is the app's own MinIO: the `storage` service, the digest-pinned StarCi MinIO on the named volume `storage-data` (a backup entry covers it). The `storage-init` Swarm job (`deploy.mode: replicated-job`) runs the app's `static-assets` job image once per release whose statics changed: it mirrors `statics/` into the bucket through the S3 API, adds and overwrites only, never deletes an object the app uploaded, and makes the `statics` prefix, and nothing else, publicly readable. The ingress routes `storage.<host>` to the S3 port only, never the console. The app and its dependencies run on Docker Swarm. A Redis service runs only when `hfs.json` `sides.be.backing` declares it for a capability that needs it: one stateful replica with a digest-pinned image, a named volume with a backup entry and its password as a sealed member granted as a Swarm secret (Redis runs `--appendonly yes` with the volume at `/data`). The scaffold declares none; `starci app add queue|job` declares Redis and renders it here.
The model is a deployment declaration. It contains no owner credentials, real DNS receipt, completed release or restore proof. Public records under `.starcistacks/prod/app/infra/swarm/` explicitly mark those owner-run operations as pending.
Its application image references contain illustrative all-zero digests; they identify no published image and must be replaced before deployment.

The runtime template tracks no encrypted members and the scaffold seals none for this environment: once it has a recipient rule, `starci app secret init` seals a placeholder for each member `deploy.secrets.grants` names. Replace those values with `starci app secret set --env prod/app` using the matching host age identity in untracked local custody. Existing generated envelopes are decryptable with that app identity and can be updated in place. The deploy makes one Docker secret per key, named by its content, and each granted service receives it as the file `/run/secrets/<KEY>` with `<KEY>_FILE` beside it; the stack file declares no secret. The object store's login (`MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, member `storage-root`) holds the same values as `STORAGE_ACCESS_KEY_ID` and `STORAGE_SECRET_ACCESS_KEY`.

| Command | Operation |
| --- | --- |
| prepare | Owner provisions the Swarm, node label, database, DNS and real sealed secret members, then runs `starci app stack prepare --env prod/app --execute` to create the missing external volumes (the one-time swarm initialization stays an owner-approved step: `--init-swarm` with `--execute`, after the owner's explicit approval). Release images are built and pushed by the managed the managed stack-deploy workflow. |
| doctor | Run `starci app stack prepare --env prod/app` (a dry run, read-only): docker, swarm, volumes, services, secrets, configs and the release pointers on the intended manager. |
| up | After preparation and review, run the manual stack-deploy workflow (Actions, deploy stack) on a release tag; it builds the images and runs `starci app stack deploy --env prod/app --image <service>=<repository>@sha256:<digest> --sha <sha> --execute`. A dry run is `starci app stack render --env prod/app` or `deploy --env prod/app` without `--execute`. |
| status | Run `starci app stack prepare --env prod/app`, or `starci app stack converge --env prod/app --since <ISO time>` to inspect desired and running replicas plus update state. |
| logs | Run `docker service logs {{project}}-prod-app_api` on the manager; never include secret values in a receipt. |
| down | After the owner's removal decision, run `docker stack rm {{project}}-prod-app`; persistent external volumes remain in owner custody. |
| verification | Run `starci app stack verify --env prod/app` (the journeys declared in `deploy.verify`); also confirm public TLS and a signed-in GraphQL request before moving the release pointer. |

## Owner actions before the first release

Every item is pending. Swarm initialization, provider URIs, DNS changes and key rotation are owner-run steps.

| Area | Required owner action and evidence |
| --- | --- |
| Swarm and placement | Initialize the intended manager; label the intended stateful node `{{project}}=prod-app`. Only that node owns the external ingress volumes. |
| DNS | Replace the reserved `example.invalid` hosts consistently in the manifest, Caddyfile and public configuration; publish address records for the web and API hosts and retain a provider receipt in `.starcistacks/prod/app/infra/swarm/owner-actions.md`. |
| TLS | Caddy issues certificates after real DNS resolves. Provision `{{project}}-prod-app-ingress-data` and `{{project}}-prod-app-ingress-config-data` on the selected node; retain an issuance and renewal receipt in `.starcistacks/prod/app/infra/swarm/owner-actions.md`. |
| Database | Provision `{{project}}-prod-app-db-data` on the stateful node; the deploy's roles bootstrap (run as the superuser the db container holds) creates `core_owner`, `core_migrator`, `core_app` and `core_readonly` before the first migration, which then runs as `core_migrator` (`starci app db migrate --db-url-env DATABASE_URL --execute` connects as the migrator, never as the superuser). Record the recovery owner without copying credentials here. |
| Secret custody | Replace generated placeholder values with real values at the manifest's declared `.starcistacks/prod/app/secrets/*.enc` paths; record their keys in `.starcistacks/prod/app/runtime/env/KEYS.md`. The app's age identity stays only in the host's untracked `.claude/secret.env`. |
| Swarm secrets | None to create by hand: the deploy makes them from the sealed members. A changed value is a new secret name on the next release; the model is not edited. |
| Public build configuration | Build the front end with its declared public site, API and GraphQL URLs. Public browser values stay outside sealed secret custody. |
| Immutable release | Replace the illustrative all-zero application digests in the manifest, model and `.starcistacks/prod/app/infra/swarm/releases/images.lock.yaml` with digests produced by the verified release. Store each rendered release under `/srv/{{project}}/releases/<digest>`. Retain the last accepted record in `.starcistacks/prod/app/infra/swarm/releases/previous.yaml`, then move the current pointer and update `.starcistacks/prod/app/infra/swarm/releases/current.yaml` after verification. |
| Rollback | Retain the previous model and images, redeploy that model if convergence or health fails, and record the resulting convergence receipt. Database changes follow an expand/contract sequence. |
| Backup | Provision the manifest's thirty daily encrypted off-host database exports (`starci app db dump`) and ingress-volume snapshots. Record the actual destination and encryption custody in `.starcistacks/prod/app/infra/swarm/recovery/restore-proof.md`; the production operator owns both components. |
| Restore proof | Perform a restore into isolated infrastructure, verify the restored database and ingress state, and attach a dated receipt with artifact digests to `.starcistacks/prod/app/infra/swarm/recovery/restore-proof.md`. Its initial record is pending; no restore has been run by scaffolding. |

No host scheduler is installed. Scheduled application work belongs to the back-end scheduler or an explicitly declared replicated job.

Monitoring is opt-in: uncomment the `monitoring` block of the `prod/app` environment in `.starcistacks/application-stacks.yaml` to be scraped, probed and have logs kept by the server's shared monitoring stack (`starci vps up`, `contexts/machine/monitoring/opt-in.yaml` of the harness contexts). Without it the stack renders unchanged.
