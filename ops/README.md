# Operations

The CLI reads shared declarations here. Use `starci explain <group>` for the commands and flags.
Machine settings live in the runtime root's ignored `.config/`, with defaults in `.config.example/`.
See [host operations](../contexts/harness/host.md) for resource limits and diagnostics.

| Declaration | Purpose |
|---|---|
| [checks.yaml](checks.yaml) | Named check presets |
| [hotfix.yaml](hotfix.yaml) | Scope limits for direct hotfixes |
| [host.yaml](host.yaml), [host-roles.yaml](host-roles.yaml) | Host services and roles |
| [host-config](host-config/README.md), `host/stack/` | Service configuration and local stacks |
| [telegram.yaml](telegram.yaml) | Failed release alerts |
| [uat.yaml](uat.yaml) | Browser testing |
| [vps.yaml](vps.yaml), `vps/` | Managed VPS components |
