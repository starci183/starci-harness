# Security policy

## Supported versions

Only the latest published version of `starci-harness` and of each package under `packages/` receives security fixes.
While the CLI is in its `1.0.0-alpha` line, a fix lands in the next alpha.

## Reporting a vulnerability

Report it privately through GitHub's security advisories: open
[a private vulnerability report](https://github.com/starci183/starci-harness/security/advisories/new) on this
repository. Do not open a public issue, pull request or discussion for it.

Say what is affected (the CLI verb, a package, CI), how to reproduce it and what an attacker gains. Never paste a live
secret: describe where it is instead. The maintainer answers in the advisory; a confirmed issue is fixed, released
and then disclosed there, with credit if you want it.

## Scope

The CLI runs host processes and keeps [runtime state](contexts/harness/state.md) on the host.
Report commands that exceed their documented effect, secrets reaching commits or logs, leaks missed by
`starci check secrets` and CI token handling issues. Actions an independent agent takes with its own permissions
fall outside this scope.
