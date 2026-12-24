# The addon catalog

`ops/host-config/catalog/<category>.yaml` (schema `starci/host-catalog`, loaded by `cli/src/core/host-config/catalog.ts`) holds
the tools a server can run, in 13 categories: manage, ci, cd, registry, git, secrets, auth, monitor, logs, backup, data,
security, status. `starci vps plan` judges a server's file against it ([managed-vps.md](managed-vps.md)).

Each entry declares its platforms (`swarm`, `docker`, `k3s`), its install, pinned images (keys of `contexts/stack/pins.yaml`,
digests only) or a chart version, its limits, its UI (`auth: app` for its own login, `basic` for the edge basic-auth, `public`)
and, for a UI that is not public, how it signs in (`sso`; the catalog refuses a UI without it), its health, its backup paths,
its monitor wiring (scrape target, dashboard, alerts of `ops/vps/monitor/alerts.yml`), and what IDLE means for it.

A catalog file that does not parse is `HOST_CATALOG_INVALID`.
