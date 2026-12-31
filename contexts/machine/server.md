# A server

Reached only through `starci`, by key, never raw ssh or a password, and changed in its declaration, not by hand on the box. `.config/settings.yaml` names the machines; `.config/vps/<id>.yaml` says what one runs. The harness repository is public: no address or login in anything tracked.

Match the server asked for by name, role, host and `verify` names. More than one fits: ask. Dry runs are free; `--execute` on a server with customers takes the owner's yes for that run.

## Add one

The owner adds it: `starci vps add <id> --host <address> --user <login> --roles <roles>` (writes at once). A server that only takes a password: `starci vps add <id> --host <address> --os <os> --provider <name> --generate-key`, then `--execute` once the owner has checked the host key fingerprint in the provider's console, then they paste the printed public key there.

## Change one, in this order

1. `starci vps plan <id> --app <checkout>` (offline), `starci vps doctor <id>`, `starci host doctor --host <id>`.
2. Pick only what the facts call for, skipping what is right already: `starci vps bootstrap <id>`, `vps up <id> [--service <name>]`, `vps restart <id> --service <name>`, `vps down <id> --service <name>`.
3. Run each without `--execute` and read the plan and its way back.
4. Ask once: the findings that matter and the numbered commands.
5. Run them in that order with `--execute`; stop at the first failure.
6. Both doctors again, and every `verify` address answers 200.

No command fits: `starci vps exec <id> --script <file>`.

Ask before `bootstrap` on a bare box whose sshd must keep password logins, and when the file says `tunnel` yet turns Traefik on, or runners meet cgroup v1. On a box with CSF and Docker: `DOCKER="0"` in `csf.conf`, and never `csf -r`, which flushes Docker's chains.

Apply only the plan that was reviewed; a changed one is reviewed again, and one that replaces or destroys a VM or a volume is not applied without the owner. Anything that costs money is the owner's yes.

## It does not answer

Run `starci vps doctor <id>` once. Do not retry: failed logins get this address banned. Look from outside (`nslookup`, `curl -I` on its public names). A changed host key: stop, the owner compares it. Getting back in is done in the provider's console, by the owner.

## Doors, access, keys

All are dry until `--execute` too.

- A public name: the owner first runs `starci vps cloudflare set-token --account <id> --execute`; then `starci vps domain add <id> <name> --to <target>`. An admin UI goes through the tunnel behind Cloudflare Access.
- A project's access: `starci vps grant <id> --app <path> --env <env>/<stack>`, taken away with `revoke`. With `--service`, the key of a shared service.
- CI's key: `starci vps deploy-key rotate <id> --member <file>`; `retire` with `--fingerprint <old>` only after a green deploy with the new one.
- Any live credential: make the new one, grant it, see every consumer use it, retire the old one last ([app/secret](../app/secret.md)). A value the server itself made is sealed into a member with `starci vps seal <id> --member <file> --key <KEY> --armor <file>`. A database login on k3s: `starci app stack rotate-login` with `--env`, `--role`, `--secret`, `--keys`, `--db-service`; a `deploy.dispatch` unit uses its workflow.

- An app's alert bot: `starci app alerts --env <env>/<stack> --owner @<name>` (writes at once); the owner types the token, then presses Start in the bot.

What a command writes into an app (a sealed key, a recipient) is committed there by a lane, in the same commit as the opt-in or `secrets:` entry that uses it.

## What cannot be taken back

- A sealed key of a shared service is rotated by the owner only.
- Another embedding model means every app re-embeds its whole index.
- A server that lost its own age identity is recovered with its backup key, by the owner.

Runners change the repository's settings, so the owner registers them or says yes. Moving CI to them: `gh variable set STARCI_CI_RUNNER --body self-hosted`. No `starci` command installs the monitoring centre: it is Helm (`charts/monitor`), on the owner's word. A backup the server holds only on itself is not a backup.
