---
paths: ["cli/src/command/**", cli/src/registry.ts]
---
# Add a command or a flag

A command does one thing, and a flag carries only what differs from call to call.

**When** you are about to write a `defineVerb` or split one, add `--something` to a command, or widen what a flag accepts.

**Do: a command**

1. Follow the six steps of [harness/cli.md](../../harness/cli.md) HARNESS-CLI-9: whether it is needed, where its file goes, what it is, which spec it brings. Nothing goes directly into `cli/src/` (HARNESS-CLI-1).
2. Put what protects the machine or the data inside the command (HARNESS-CLI-8). It may refuse bad input of its own.

**Do: a flag**

1. Ask what it carries: a path, a name, a number of this call. What stays the same on a machine is a setting ([change-shared-state](change-shared-state.md)).
2. Take the spelling the flag dictionary has for that meaning ([cli/README.md](../../../cli/README.md) "The verb standard"). A new meaning gets its row there.
3. Write a spec for its value, for a wrong value and for its absence.
4. Correct every document, skill, hook and workflow that shows how the command is called.

**Never**

- a flag that makes the command do another thing: that is another command;
- a second name, a short form, or a flag kept for an old caller: the caller is corrected;
- a flag that weakens a check;
- a command that only reads (HARNESS-CLI-6), one named after migrating or syncing code (HARNESS-CLI-10), or one that rewrites an app's files ([the harness first, the apps after](../README.md#the-general-laws)).

**Held by** `starci check shape` for a file in the wrong folder; `cli/src/command/check/registry.test.ts` for a second name and a command that only reads; `starci check heavy-sites` for a heavy child outside the governor; the type of `defineVerb` for a flag without a kind or a summary; review for the rest.
