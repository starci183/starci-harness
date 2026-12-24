# Changing the harness

Find the moment you are in and read its page before the first edit. Every page has four parts: When, Do, Never, Held by.

| You are about to | Read |
| --- | --- |
| **The harness** | |
| add a `starci` command, or a flag to one | [harness/add-command-or-flag](harness/add-command-or-flag.md) |
| remove, replace or rename anything | [harness/remove-or-rename](harness/remove-or-rename.md) |
| change what an app is judged by or handed: a rule, a check, a lint rule, a finding code or its message, a template | [harness/change-rule](harness/change-rule.md) |
| change a config key, the state database, the heavy queue, a lock or a cache, or remove a worktree | [harness/change-shared-state](harness/change-shared-state.md) |
| change any other code: the CLI, a package, a file of `infra/`, a chart, an image, a workflow | [harness/change-code](harness/change-code.md) |
| **The Grammar** | |
| change a component, a prop, a look, a token, a story, or the lint of the Grammar | [grammar/README](grammar/README.md), then the one page it names |
| **An app** | |
| take a new version of the harness or of any `@starci/*` package, or repair an app a version turned red | [app/take-version](app/take-version.md) |
| take a new version of the Grammar | the same page, then [app/take-grammar-version](app/take-grammar-version.md) |

Two moments at once are common: read both pages. A page you edit only because the code it describes changed is no moment of its own. The `paths` at the head of a page say where that moment usually happens. They help the search; the moment decides.

## The general laws

They hold for every change and have names. Numbered laws are the Grammar's: "Grammar law 7".

- **One change holds it all.** The text, the code, the spec and the message move together. Search the whole tree first for what a changed sentence means: [CONTRIBUTING.md](../../CONTRIBUTING.md) CONTRIB-6.
- **Add only what is missing.** CONTRIB-21.
- **No old form.** It goes in the same change: no alias, no second form, no reader of the old one, no period in which both work.
- **The harness first, the apps after.** An app pins exact versions, so nothing breaks in it until it takes the new one, by hand, in a lane of its own. No harness lane edits an app, and no command does it for them: [harness/rules.md](../harness/rules.md) rule 15.
- **Beside the older versions.** Several versions of the CLI run on one host at once and share its settings and its worktrees; two whose database has another shape each open a file of their own.
- **Repair the rule, not the app.** A wrong rule is mended here and never excepted in an app, which keeps its version until the repair is out.

Held by review, except where a page names a gate.

## When you ask the owner

Decide everything else yourself and say in your report what you decided. Stop and ask only for:

1. a change of the CLI's structure: [harness/cli.md](../harness/cli.md) HARNESS-CLI-9;
2. a new check, lint rule or finding code: CONTRIB-10. A command may refuse bad input of its own without asking;
3. a changed path, presence, import edge or budget of the app manifest: [hfs/README.md](../hfs/README.md) "Editing";
4. a removal that leaves something an app does today without a replacement, or of a Grammar component an app still uses on `origin/dev`. A component no app uses there, and another covers, is removed without asking: [grammar/remove-or-rename](grammar/remove-or-rename.md);
5. a new dependency: CONTRIB-14;
6. in the Grammar, the taste row of [who decides](grammar/README.md#who-decides);
7. an action [harness/rules.md](../harness/rules.md) rule 5 keeps for the owner.
