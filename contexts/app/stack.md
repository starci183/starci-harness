# What an app runs

Services, ports, domains, environments, images and CI are declared in `.starcistacks/application-stacks.yaml` and `hfs.json`. **Declare first**, then write the infra files, runbook and key list of each unit that runs it. A managed file (its first line says so) is never edited: change the declaration and copy the text `starci app check` prints.

```sh
starci app scaffold <name> [--without <side>]   # a new app
starci app slot <path>                          # where a file may lie
starci app stack doctor --env <dev unit>
starci app secret audit
```

A unit on a server changes only at a [release](../work/release.md). Your report names what only the owner can give (a value, a name server, a server) and which unit waits for it.

## The dev stack

It is shared: take it only when the task gives it, and put each command that starts or stops something under `starci lane lock stack -- <command>`.

```sh
starci app stack up --env <dev unit> --execute        # --with <process> for on-demand ones; --watch for reload
starci app stack restart --env <dev unit> --process <name> --execute
starci app stack verify --env <dev unit>
starci app stack status --env <dev unit>
starci app stack logs --env <dev unit> --service <name>
starci app stack down --env <dev unit> --execute
```

- A process without `serve` runs `argv` even without `--watch`, so merged code reloads half-written.
- Start Next without `-H 127.0.0.1`: it loops on locale redirects.
- The bring-up runs no ops `cli` command. By hand: `node be/dist/apps/cli/src/main.js <group> <command>` with what `be/apps/cli/src/cli.env.ts` reads, the database URL as the file the stack keeps in `StarCi/secrets/<project>/<env>/<stack>/` of the user's data folder. Never declare it as a seed or process.
- A tunnel is a public door to the dev data. A route not already declared takes the owner's yes, is removed afterwards, and never reaches the database, mail or object-store console.

## Things that look fine and are not

- The ingress publishes in host mode where a limit counts per client IP; the Swarm routing mesh hides it.
- Web and api on different hosts need `AUTH_COOKIE_DOMAIN` on the api; two apps under one parent domain need different `AUTH_COOKIE_NAME`s. No check reads either.
- On k3s nothing opens a bucket for presigned uploads: route only that bucket's path in the app's chart, keep it private, and upload once from a browser on staging.
- A third-party script that watches visitors is the owner's decision.
- A front-end build argument is public: it stands in the image's provenance. A secret is a mounted file. For one image across staging and prod, set `runtimePublicEnv` so `NEXT_PUBLIC_*` arrive at runtime.
- A reused image keeps its old root `package.json`: show the version from `<APP>_VERSION`, set by the chart.
- A database a chart installs is prepared by hook jobs in this order, each with `--execute`: `starci app db bootstrap --db-url-env <NAME> --database <a>,<b>`, `db adopt --if-pending`, `db migrate`, then bootstrap again for the grants that waited.
- A server needs its backup outside itself before the first `up`.
- A command an operator may need (backup now, `queues resume`, first account) is declared before it is needed; on k3s its Deployment ships in an earlier release or the same.
- `k3ses.<guest>.size` and the app's terraform table change in one commit. A `vcpu` or memory plan says "update" but shuts the VM down; a disk change shows no plan at all. Owner's yes, with the time.
- A `statics/` object is never deleted by the sync, and the whole folder stays under 256 MiB. A new page origin is added to the store's CORS.

## Desktop

`sides.desktop` wraps the deployed web app: `starci app desktop init`, `doctor`, `dev`, `build`; releases come from a `v*` tag, never a laptop. The `identifier` never changes after the first release. The updater key is the owner's. A private repository's downloads are unreachable to the public: a public releases repository is the owner's act.

## Shared services and monitoring

A unit opts in with `services.embeddings` or `monitoring`; it runs no Prometheus or Grafana of its own. The server side is [machine/server](../machine/server.md).
