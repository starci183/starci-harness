# Secrets: custody and CI names

Where an app's secrets are sealed, who may open them and what CI holds. The units that declare them are
[stacks.md](stacks.md); what reads them in code is [code/be/config.md](../code/be/config.md).

## PROJECT-STACKS-5 Secrets are sealed, granted least and never regenerated

- **Sealed only, one member per provider.** A secret exists in the tree only as a SOPS envelope; a member holds the keys
  of one provider or service (the owner's group: an app's own keys, the keys one service reads),
  `<env>/<stack>/secrets/<provider>.enc.yaml`, sops YAML whose values come back byte for byte (a multi-line key, a trailing
  newline), committed (R06, R277; the names are `scripts/lib/sealed-member.mjs` of @starci/hfs).
  A member is `<provider>.enc.yaml` only. Nothing else under `.starcistacks/` is ciphertext.
  A business package keeps its provider keys the same way: `packages/<pkg>/secrets/<name>.sops.yaml`, committed only as a valid sops
  document (every leaf `ENC[...]`, a `sops` block with age recipients) sealed to the recipients of the package's own `.sops.yaml`
  (R277: `HFS_PACKAGE_SECRET_NOT_SEALED` for plaintext, `HFS_PACKAGE_SECRET_RECIPIENT` for a missing or different recipient set);
  `.env` and `*.secrets.env` stay refused.
- **Declared per consumer.** An app runtime key is one entry of its environment's `secrets:` in
  `application-stacks.yaml` (`name: <kebab of the key>`, `member`, `key`, `where: secrets/<member>`); `materialize` writes
  each key to its own file in host-local custody and the back end reads it through `<KEY>_FILE` as BE-CONFIG-4 in
  [code/be/config.md](../code/be/config.md) says. `set` declares the keys of a compose environment itself; a swarm
  environment's secret is wired with its stack (runtimeName and the deploy grant) by hand.
  A delivery or quality-service key is declared by its exact `services.<id>.credentials[]` member path and `key`
  instead (PROJECT-STACKS-8); `set` keeps it out of runtime secret declarations and binds a quality-service member (`sonar.enc.yaml`) to its service, the
  `credentials` entry and the `ci.secrets` entry the template shows, or prints the exact binding when the file's shape is not the template's.
  The audit recognizes both consumers.
- **One shared dev key, one key per server; one rule per unit** (R451). Every member is sealed
  to exactly the public recipients of its unit's rule in the app's `.sops.yaml` (path rule `\.starcistacks[/\]<env>[/\]<stack>[/\]secrets[/\][^/\]+\.enc(?:\.yaml)?$`), one rule per unit and no catch-all
  (`HFS_SOPS_CATCH_ALL`). The recipients are data: `packages/hfs/runtime/knowledge/hfs/sops-recipients.yaml` of the harness repository (public halves only, shipped to
  @starci/hfs as `knowledge/hfs/sops-recipients.yaml`) names the harness recipient, each managed VPS's server and backup recipient, and
  each environment level's set: a unit's set is the one of its `<env>` level, whatever its stack.
  - **dev** holds the harness recipient alone, the public half of `SOPS_AGE_KEY` in the harness .config/secret.env (`age173qf…`). Every app
    made from the harness shares it; there is no app-only identity, and `starci app secret init` and the scaffold mint none and write
    nothing into the app's `.claude/secret.env`. A freshly scaffolded app gets the dev rule only: its production has no server yet, so it
    gets no rule and no sealed placeholders, R451 reports `HFS_SOPS_RECIPIENT_UNDECLARED` for it as a warning (it never fails `--env prod`
    before the app has a server while `enforce` is false), and its absent production members are not each `STACKS_SEALED_MEMBER_MISSING`.
  - **staging and prod** hold the key of the VPS the unit deploys to (`deploy.remote.serverRecipient`) plus that server's
    ONE backup recipient, and never the harness key. The backup is a dedicated age key per VPS whose private half exists only in a GitHub
    Environment secret of the harness repository (break-glass), not a copy of the server key: rotating the server key leaves the backup as
    it is, and losing the server does not lose the backup. The dev machine holds the public halves only: it seals a deployed member to
    them (`set`, `init`) and never needs, or looks for, a private server or backup key; a deployed member is opened on its server, in CI
    bound to its GitHub Environment, or by the break-glass workflow. Owed to a follow-up lane: the `vps` verbs that mint the backup key
    and set or rotate a deployed value on the server, and the break-glass workflow.
  - **The accepted cost.** Whoever holds the harness key opens every app's dev members in the whole git history, so it never leaves the
    harness .config/secret.env. A value that was ever sealed to a dev-side key (the harness key or an app-only key) is rotated, not only resealed,
    when its environment moves to the server-only set, since git keeps the old envelope.

  `starci app check` holds this (R451). Its severity is data: while `enforce` of `packages/hfs/runtime/knowledge/hfs/sops-recipients.yaml` is false (and a server's own
  `enforce` for the environments that deploy to it), every R451 finding is a warning in every env, so nothing blocks a push before the
  owner-approved migration; the owner flips a server to `true` when its environments are resealed, and the global value when every app
  is on the policy, and from then on a finding is an error, report-only in `--env local` and blocking in `--env prod`. It reports a rule that does not name exactly its
  environment's set, naming each stranger as the harness key, another server's key or an app-only identity (`HFS_SOPS_RECIPIENTS`); an
  environment whose set cannot be resolved yet (`HFS_SOPS_RECIPIENT_UNDECLARED`: no recorded server, an undeclared server, a backup not
  minted); and a member whose cleartext `sops.age` recipients differ from the set (`HFS_SOPS_MEMBER_RECIPIENTS`). A rewrite (`set`,
  `migrate`, `split`, an edit) seals to the rule's set, or to the member's own set when no rule reaches an existing member; a new member
  no rule reaches is refused `SECRET_SOPS_RULE_MISSING` before sops runs (`starci app secret init` writes the per-environment rules).
- **The dev identity, found by itself and guarded.** Every verb that opens a dev member (`starci app secret`, `stack`, `release`, `db`,
  the CLI's custody) finds the identity with nothing exported or pointed to through one lookup, taking the first of: SOPS_AGE_KEY or
  SOPS_AGE_KEY_FILE of the environment, the app's git-ignored `.claude/secret.env` (its main checkout's for a worktree), the harness
  `.config/secret.env` (the running CLI's own, then the harness home's: the nearest ancestor of the app that is a harness checkout or holds one as
  `.claude`, `cli/src/core/config/secret-env.ts`), the sops `keys.txt` (`decryptionIdentity`, @starci/hfs `secret-init.mjs`), and with none
  refuses before asking for a value, naming each place. Before sops runs, the SOPS_AGE_KEY guard (`secret-identity-guard.mjs`) compares
  the public recipient of each SOPS_AGE_KEY that lookup could take with the dev member's recipients. When the one it takes opens nothing,
  `stack up` (and every verb that opens a dev member) refuses `SECRET_IDENTITY_MISMATCH`, naming the file the key was read from, its
  recipient prefix, the prefix expected and any later place that would have matched, and `starci app check --env local` warns
  `HFS_SOPS_IDENTITY_MISMATCH`. It guards dev members only: a dev machine holding no identity for a deployed environment is expected, and
  `stack down` opens no member. **A package key lives under its own variable name** (e.g. `SHOP_PACKAGE_AGE_KEY`), never
  `SOPS_AGE_KEY`: a package key pasted over `SOPS_AGE_KEY` in an app's `.claude/secret.env` shadows the identity its dev
  members are sealed to. A member it cannot open is refused naming the member, the format it was read as, its recipients, the
  identity's source and recipient, and why.
- **The server's own identity, made on the server.** `starci app secret server-key --env <env>` (a dry run until `--execute`)
  reaches the environment's deploy server the way the deploy does (`deploy.remote`, the same host, user and key source;
  without one it refuses) and there keeps `/root/.config/sops/age/keys.txt`, sops' default key file of root that a decrypt on
  the server reads with nothing set (SOPS_AGE_KEY_FILE names it where one is set), or makes it with `age-keygen` (umask 077,
  mode 600, owner root), installing age through stack prepare's installer when it is missing. Every script runs as root and
  resolves age-keygen there (root's PATH, then `/usr/local/bin`, `/usr/bin`, `/bin`), the presence check the same way, since
  sudo's secure_path can leave `/usr/local/bin` out; the static installer puts age in `/usr/local/bin` and links it from
  `/usr/bin`. Only `age-keygen -y` comes
  back: the private key never leaves the server and the owner's key never makes it. Locally the recipient is recorded as
  `deploy.remote.serverRecipient` and joins the environment's rule. Under the recipient policy that rule is the server key plus the
  server's backup and nothing else (R451), so the members are wrapped again ON the server with its key (sops updatekeys, no plaintext
  on disk), never with a dev-side identity. `--rotate --execute` stages a new identity, wraps the
  members to it, swaps it in keeping the old file on the server as `keys.txt.retired-<UTC stamp>` until the owner deletes it,
  then drops the old recipient. The server's backup key is the way back when the server loses its identity: the
  break-glass workflow opens the members with it and seals them again to the new server key and the backup. The server key
  is never copied into a repository: `--backup` is refused, and its break-glass backup lives only in the harness repository's
  break-glass environment. An app's CI opens the members with its own CI key, a recipient of the environment whose private half
  is that repository's Actions secret SOPS_AGE_KEY, which may only be the CI key, never the server key or the owner key. The deploy's owner-machine transport opens `deploy.remote.sealed`, one member
  (`sealed: vps`, `.starcistacks/<env>/<stack>/secrets/vps.enc.yaml`) holding `VPS_HOST`, `VPS_USER`, an optional `VPS_PORT` (the SSH port, default 22; the transport passes `-p`, `-i` and `UserKnownHostsFile` explicitly, so a non-default port and the pinned key work on Windows, Git Bash and Linux CI alike), the PEM private key under
  `privateKey` and the pinned known_hosts under `knownHosts` (`SEALED_SSH_KEYS`, @starci/hfs `stack/remote.mjs`). A member per
  role is refused; `starci app secret split --env <env> <member> --group <KEY>=vps --into-existing` folds each into `vps`. `stack deploy` opens the members where it runs (the owner machine with the owner key, or CI with the bound
  environment's server key) and hands each value to a Swarm secret over the deploy transport; a decrypt on the server reads
  this key file (@starci/hfs `stack/server-key.mjs`).
- **Set in one write.** `starci app secret set --env <env> <provider> <KEY>...` prompts for each key with masked input on a
  terminal (or reads redirected stdin, or `--from-file KEY=path` byte for byte) and seals them all in one write, so no member
  is left half filled. `starci app secret audit [--env <env>]` names every deviation (a member mixing providers by
  the first word of its keys unless the stack groups it on purpose, each key declared by its runtime consumer or exact
  service credential reference; one sealed to other recipients than its rule, a key not declared, a declared member not sealed, an untracked
  member, a rule that does not name the recorded `deploy.remote.serverRecipient` beside the owner key, a production swarm
  deploy that records none) and exits 1 while any stands; `split` repairs them, a dry run until `--execute`, decrypting in
  memory only. It merges into a member that already exists only with `--into-existing`: a key the target holds with
  another value refuses the whole move, naming the key, an identical one merges, each target is written once and the
  source goes only after every target is written. The audit is a verb, not a gate row.
- **A sealed file outside the stack: `--ext <target>`.** A project may keep credentials in a sealed file that is no member of its `.starcistacks`:
  a package's seed standard holds them in `secrets.<env>.enc.yaml` of its own checkout, the data around it plain. The project's extension declares
  each such file once, in `secretTargets` of `ext/manifest.json` ([lint.md](lint.md) PROJECT-LINT-3): `{id, why, root, environments: {<env>: <file>},
  recipients, under?, depth?}`, `root` the checkout folder (relative to the app root, `../` allowed), `environments` the sealed file of each stack
  environment it serves, `recipients` the `.sops.yaml` below `root` whose creation rule names who the file is sealed to, `under` the mapping path the
  keys live below and `depth` how many `/`-joined segments a key has (1: a flat `KEY`; 2 below `under: [accounts]`: `<account>/<member>`).
  `starci app secret set --env <env> --ext <target> <KEY>...` (and `unset`, `list`) is the same command as for a member, with the same masked prompt,
  redirected stdin, `--from-file` and `--generate`, the same writer claim and the same sops seam, rooted at the target's checkout so its own `.sops.yaml`
  decides the recipients; the harness reads nothing of what the file means. It refuses an unknown target (naming the declared ones), an environment the
  target does not seal, a checkout that is not on the machine, a missing `.sops.yaml`, and a key of another depth or one that carries an
  environment (a leading DEV, PROD, PRODUCTION, STAGING, LOCAL or TEST: the environment is the file). A value never reaches the stack, the
  manifest, an argument or the output, and `get` is refused for a target (the project's own door opens the file in memory). `--from-host` still
  works for one key. Enforced by R429 (`secret-targets`: `HFS_SECRET_TARGET_MISSING`, `HFS_SECRET_TARGET_UNSEALED`, `HFS_SECRET_TARGET_PLAIN`: a declared
  file that is absent, not a sops envelope, or carrying a plain value, judged when the checkout is on the machine) and, for the declaration, R381.

  ```json
  "secretTargets": [{
    "id": "blocks-core", "why": "Credentials of the blocks-core seed standard, sealed per environment.",
    "root": "../../Repositories/blocks-core-seed-standard",
    "environments": {"dev/app": "secrets.dev.enc.yaml", "prod/app": "secrets.prod.enc.yaml"},
    "recipients": ".sops.yaml", "under": ["accounts"], "depth": 2
  }]
  ```

  `starci app secret set --env dev --ext blocks-core crm-main/credential` prompts for the value masked and seals it as `accounts.crm-main.credential`.
- **Moving an app to the standard.** In the app root, with the harness CLI:
  1. `starci app secret audit` lists what deviates; `starci app secret recipients --env <env>` shows each environment's
     recipients.
  2. The managed templates hold the `.gitignore` block that tracks `secrets/*.enc.yaml`.
  3. `starci app secret recipients --env dev --add <the harness recipient> --execute` puts the harness key on dev, and an app-only
     recipient leaves with `--remove <age1...> --execute` (R451 names both); `starci app secret server-key --env prod/app --execute`
     makes the server key, and each deployed environment moves to its server key plus the server's backup as the next bullet says; CI deploys
     with the app's own CI key (PROJECT-STACKS-7), never the server key.
  4. `starci app secret split --env <env> <member> [--group KEY=member ...]
     [--group-file <yaml>] [--into-existing]` (dry run, then `--execute`) divides a member that mixes providers, each key to its
     first word's member unless `--group` (or the file's `KEY: member` map) names the owner's. One target for every key renames the member,
     merges it into an existing one, or, under its own name, seals it again to its environment's rule; `audit` prints that command. A member no identity here
     opens is removed (`remove --env <env> <member> --force-nonempty --execute`) and its keys set again. A member the deploy names
     (`deploy.secrets.grants`, `deploy.secrets.settings`, one `{ member, keys }` or a list of them, `deploy.remote.sealed`)
     is renamed there in the same change, and each key's `secrets:` entry names its new member.
  5. `starci app secret set --env <env> <provider> <KEY>...` seals the provider's keys and declares them.
  6. `starci app secret verify --env <env>` opens every member and checks the shapes the app reads; `audit` is clean.
  7. Commit the members, `.sops.yaml`, `.gitignore` and `application-stacks.yaml` together.
- **Moving an environment to the recipient policy.** A deployed environment's members are resealed where its key lives, never on a dev
  machine: on the server with the server key (`sops rotate --in-place --rm-age <old> --add-age <backup>`, which also makes a new data key, so
  an old envelope in git and a removed key open nothing new; no plaintext on disk, as root or through the harness's server verbs), or in the break-glass workflow with the backup key. The
  resealed files come back into the repository, tracked, through a PR, and a dev machine verifies them by their recipient list alone
  (R451 `HFS_SOPS_MEMBER_RECIPIENTS`). Every value that was ever sealed to a dev-side key is rotated on the server first (new value,
  applied to the running service, sealed to the server key and the backup), each rotation armed by the owner's yes.
- **Plaintext never enters the tree.** A decrypted member reaches a process through `*_FILE` from host-local custody
  (the `goesTo` of slot `app.plaintext-env`) or memory, never a file in the checkout, ignored or not. Each
  environment's `.gitignore` still ignores everything under `secrets/` except its sealed members, so a mistaken decrypt cannot be
  committed.
- **Never printed.** No agent opens, decrypts, echoes or logs a secret; a member is judged by its name
  ([contexts/harness/rules.md](../harness/rules.md) hard rule 1, `neverRead` in [checks/security.yaml](../checks/security.yaml)).
  Logs keep tokens, prompts and decrypted values out.
- **Dev values are created once, by the owner's yes.** `starci app secret init --env <dev env> [--execute]` creates the dev-only values the
  environment's `local.custody` declares (hex, base64, password, uuid, RSA or EC key pairs), seals them like any member, declares their keys and
  keeps every value that is already sealed; it refuses a staging or prod unit and a half-present pair. `up` and `prepare` open the
  members into private files outside the checkout; a machine that holds no identity the members are sealed to is refused with the owner step to
  obtain it.
- **Refuse, never regenerate.** Missing ciphertext or a missing or wrong identity refuses `prepare`; a failed decrypt
  is never answered by minting a replacement. Rotation mints a new value under a new versioned name, re-encrypts,
  updates the grant, waits for every consumer and only then retires the old version; a name is never reused. Key
  rotation is owner-run. A credential is changed in this order: the value stays on the server, only its ciphertext
  lands through a lane, the new access is proved before the old identity is retired, and the report holds no secret.
- **Least grant.** Each secret is granted only to the components that consume it; two consumers of different
  authority never share one member.

## PROJECT-STACKS-7 CI holds names; every value stays with its consumer

One key belongs to one class, and the manifest's `ci` block declares names and public values only:

| class | read by | lives in |
|---|---|---|
| app secret | the app's containers at runtime | a sealed member (PROJECT-STACKS-5) |
| app public config | the app's build and runtime | the manifest's build arguments and environment record |
| CI execution credential | the CI workflows | the CI provider's secret store, repository or environment scope; a project service copy explicitly links its sealed source |
| CI public config | the CI workflows | the CI provider's variables, repository or environment scope |
| dependency-bot secret | the dependency bot | its own secret store |

A name is upper snake case, never in the CI provider's reserved prefix, and declared once across the classes; an
environment-scoped name names its environment; a variable whose value only the owner may give is declared as such and
set from standard input, never argv. A project service credential has one retrievable source in its product's sealed
custody and one explicitly linked execution copy in the CI provider: `services.<id>.ci.secrets[]` names the CI secret and
its `credential` id, while `ci.token` selects that same analysis copy. `starci app ci secret set <NAME> --from-custody`
judges the binding without decrypting or contacting the provider; `--execute` opens the selected key in memory and sends
it on the provider tool's stdin. Custody input requires terminal or closed/null stdin: a pipe or file is refused as a
competing input channel without reading it, even when empty. A same-named key in another project is
unrelated; a missing, ambiguous or unopenable member is a failure, with no global token fallback. An app runtime key
never reaches CI; sealed tooling classification requires the exact service, project, environment, member and key
binding (R296, R297). Every workflow reference is declared and every required declaration read (R298).
The decryption identity CI holds is a key the environment's members are sealed to, never the owner key, and the server key
never leaves the server (PROJECT-STACKS-5). Every job that reads SOPS_AGE_KEY is bound to the
GitHub Environment of the unit whose members it opens (`environment: <env>-<stack>`), so it reads that unit's key, injected into that job
alone and gone when it ends; a job that only builds or checks needs no key (R251, R252).

**CI-key custody.** A private repository on a plan without Environments (GitHub Free) cannot bind one, so
`environments.<env>/<stack>.deploy.custody: ci-key` (default `environment`) renders stack-deploy.yml with a dispatch choice of the
declared units and no binding for that name: its jobs read the repository secret SOPS_AGE_KEY, the app's own CI key
(a recipient of the environment, never the server key), and the pause is the repository variable
`STARCI_DEPLOY_PAUSED_<ENV>` (the name upper-cased, `-` as `_`). Any workflow on any ref can read a repository secret, so
the guard is the workflow allow-list, the job's release-tag steps (a `v*` tag that is the package version, a dispatch
included) and R251, which accepts the unbound read only in stack-deploy.yml behind those steps for a name declared ci-key.
That is the exposure the tag deploy already has with the CI key, so nothing new is exposed, though it is weaker than an
Environment's deployment-ref policy; `approval: reviewers` needs `environment`. The app needs no owner step.

## Read with

[stacks.md](stacks.md), [production.md](production.md).
