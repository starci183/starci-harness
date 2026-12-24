# Policy

Which gates run where, and how they are configured. Policy selects and configures; it never restates a rule. What a
gate or marker detects is code (`cli/src/core/check/`, `cli/src/shared/secrets.ts`), and the lint and config rules
live in the canon packages ([packages/](../packages/README.md)). The CLI validates every file here when it reads it.

| file | holds | read by |
|---|---|---|
| [quality.yaml](quality.yaml) | the two gate tiers, the profiles, the default profile of each kind of tree, and `requireCi` | the actions `requireCi` lists |
| [canon.yaml](canon.yaml) | the canon package of each stack and tool, by npm name | the CLI's policy reader |
| [cli.yaml](cli.yaml) | the commands that break the CLI's structure today, by rule, until a date ([contexts/harness/cli.md](../contexts/harness/cli.md)) | the specs of `cli/` |
| [loosening.yaml](loosening.yaml) | the banned loosening markers, the scan bounds, the declared exceptions and `branchProfiles`, the polish gates an app's branch profile may lower on the branches it names, and `optionalGates`, the gates an app may switch off for the whole app (every gate but hfs, secrets and db, PROJECT-LINT-4) | `check loosening`; `starci app`, which hands `branchProfiles` to @starci/hfs |
| [security.yaml](security.yaml) | the secret scan's configuration: sops envelopes per profile, `neverRead`, exceptions; `secretKeys`, the keys the CLI's secret loader may read | `check secrets`, `release push` |

## Tiers

- **Runtime tier**: the gates of a profile that judge a change before it is pushed. They are run one by one on what changed: the
  package's own typecheck and lint, `starci check secrets` and `starci check loosening`.
- **CI tier**: CI runs it on main after the push. Nobody waits for it, except the actions `requireCi` lists, which
  refuse `CI_NOT_GREEN` unless `starci check ci` of their commit is green. A deliver contract that ships main
  waits for CI with the `ci-green` check preset ([ops/checks.yaml](../ops/checks.yaml)).

A gate name the CLI does not implement is refused when the file is read.

## Profiles and project overlays

A project picks its profile in its `hfs.json` (`"policy": "<profile>"`); without one, `defaults` in `quality.yaml`
chooses by the kind of tree. `starci doctor` prints the profile and why.

A project may carry its own `policy/loosening.yaml` and `policy/security.yaml` at its repository root. An overlay only
tightens: it bans more markers, adds `neverRead` globs and declares its own exceptions, in the form
and on the files the header of [loosening.yaml](loosening.yaml) states. It never unbans, and a project that carries `quality.yaml` or `canon.yaml` is refused
(`POLICY_OVERLAY_REFUSED`).
