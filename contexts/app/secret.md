# A secret or a credential

A secret lies in the tree only as a SOPS envelope, `.starcistacks/<env>/<stack>/secrets/<provider>.enc.yaml`, one member per provider or group of keys, declared in `application-stacks.yaml` (`secrets:`, or `deploy.secrets.grants` on Swarm). Code reads it from a file named by `<KEY>_FILE`; a decrypted value is never written into a checkout.

A value is the owner's: give them the line to run. Never `get --reveal`.

```sh
starci app secret set --env <unit> <member> <KEY>                        # masked prompt; writes at once
starci app secret set --env <unit> <member> <KEY> --from-host <HOST_KEY>  # copies a key this computer holds
starci app secret set --env <unit> --ext <target> <KEY>                  # a file outside the stack
starci app secret init --env <dev unit> --execute                        # the values dev makes up, once
starci app ci secret set <NAME> --from-custody --execute                 # what CI needs
starci app secret list --env <unit>
starci app secret verify --env <unit>
starci app secret audit
```

## Who can open what

- Dev members are sealed to the harness key alone, shared by every app: nothing real goes into them.
- Staging and prod are sealed to the server's own key, its backup key and the app's CI key; never to the harness key or the owner's.
- CI's `SOPS_AGE_KEY` is the CI key. The server's private key never leaves the server. An app's runtime key never goes into CI.
- A package's own age key gets its own variable name: put into `SOPS_AGE_KEY` it shadows the dev identity.

A decrypt that fails or an identity that is missing is never answered with a new value. The owner provides the identity.

## Changing things

`unset`, `rename`, `remove`, `recipients`, `split` and `server-key` do nothing until `--execute`.

**Rename** (`starci app secret rename --env <unit> <member> <OLD> <NEW>`): the member, the `secrets:` entry, the grant and the code change in one commit, in the release that reads the new name. Swarm keeps the old secret so the previous release can come back.

**Split or move** (`split --env <unit> <member>`): it moves values only. Every moved key's `secrets:` entry and grant change in the same commit.

**Rotate**: owner-run. New value under a new name, grant it, wait until every consumer uses it, only then retire the old. Names are not reused. A database login on k3s has its own command, which keeps the key names ([machine/server](../machine/server.md)); a migration never sets a password.

**Recipients**: a value once sealed to a dev-side key stays readable in git history. Rotate it when its environment moves to server-only keys; resealing is not enough.

**Server identity**: `starci app secret server-key --env <unit>`, `--rotate` for a new one. It covers this repository only: another app on the same server runs it too, and the old key file stays until every one has. `recipients` shows who is named.

## What cannot be taken back

- `remove --force-nonempty` drops a member nothing can open, values included: owner's yes.
- Renaming a GitHub Environment drops its secrets; they are set again by name.
- A lost desktop updater key means installed apps can never be updated.
- A secret pushed to a remote is published, even if a later commit removes it: rotate it.
