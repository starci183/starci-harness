---
name: install-vps
description: >-
  Install or repair a managed VPS from its one file .config/vps/<id>.yaml: scan the box, choose the `starci vps` primitives,
  dry run them, get the owner's yes, execute and verify. Only on an explicit /install-vps <id> request or explicit native
  skill selection.
disable-model-invocation: true
---

# Install a VPS

The rules are [managed VPS](../../contexts/harness/managed-vps.md): what the harness installs and what it leaves alone
([only the stacks it installs](../../contexts/harness/managed-vps.md#only-the-stacks-it-installs)), the
[one file](../../contexts/harness/managed-vps.md#install-from-one-file) and how a server is reached
([keys](../../contexts/harness/managed-vps.md#keys-never-passwords)). `starci` is the harness checkout's CLI
([state](../../contexts/harness/state.md)); `starci explain <word>` prints a command's flags.

1. **The file.** `.config/vps/<id>.yaml`. When it is missing: `starci config init` for the folder, then
   `starci vps import <id> --from <config folder>` (both dry until `--execute`; the shape is the example of [one file](../../contexts/harness/managed-vps.md#install-from-one-file)). A server with
   no inventory entry (`VPS_SERVER_UNKNOWN`) is added by the owner with `starci vps add`.
2. **Plan offline:** `starci vps plan <id> --app <checkout>`, one `--app` for each participating app.
3. **Read the box:** `starci vps scan <id>`, and `starci vps doctor <id>` when you need a verdict.
4. **Choose** the primitives by [facts to primitives](../../contexts/harness/managed-vps.md#facts-to-primitives). A fact the table
   does not cover: tell the owner what the scan says and what you propose. A step no primitive fits is a script for
   `starci vps exec <id> --script <file>`.
5. **Dry run** every chosen command (without `--execute`) and read each plan.
6. **Ask once:** show the scan's relevant lines and the numbered commands, one yes or no for that box.
7. **Execute** on the yes, in order, with `--execute`; stop at the first failure and report its output and the rollback its plan printed.
8. **Verify:** request each URL of the file's `verify` list, then `starci host doctor --host <id>` and `starci vps doctor <id>`. Report each primitive's
   outcome and each URL's answer; a red result is reported as red.
