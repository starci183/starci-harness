---
paths: ["policy/**", "contexts/hfs/**", "cli/src/command/check/**", "packages/hfs/runtime/**", "packages/hfs/templates/**", "packages/eslint-canon-*/**", "packages/stylelint-canon/**"]
---
# Change a rule

A rule, its check, its spec and its message change together, and every app that turns red is told what to edit.

**When** an app can turn red or gets another file because of your change: a rule, a form (a folder, a file shape, a declaration), a check, a lint rule, a finding code or its message, a template, a managed hook or workflow. An app that found a rule wrong ends here too. For a lint rule or a DNA law of the Grammar read this page first, then [its homes](../grammar/change-rule.md).

**Do**

1. Take the first that can hold it: a type, a form that cannot be written wrong, an existing check made wider, a new check. A new one needs the owner (CONTRIB-10). A rule without a check is held by review, and that is complete.
2. Judge a pattern of the code. A business rule is held by a test ([harness/rules.md](../../harness/rules.md) rule 13).
3. Rewrite the page that owns the rule, then the check, its spec and its message with it. The old form goes out ([remove-or-rename](remove-or-rename.md)).
4. Write the message for the agent that will meet it: which file, what is wrong, what is expected. It must be enough to edit the code by hand: for a file an app has to match, it prints the expected text or the whole difference, because no command writes that file.
5. Judge a clean copy of each app's `dev` with the new rule before it lands, and write nothing into the app. Say in the commit message which codes turn red and how often.
6. End the CHANGELOG section with `App follow-up:`: the edit each finding asks for, or `none`. Raise the version as [change-code](change-code.md) says.

**Never**

- a message, a document or a plan that offers a command as the way out ([harness/rules.md](../../harness/rules.md) rule 15);
- an exception, an allowlist entry or a second accepted form for one app;
- a sentence that says a check exists when none does (CONTRIB-8);
- the name or the business of one app in a rule, an example or a fixture ([harness/rules.md](../../harness/rules.md) rule 9).

**Held by** `starci contexts anatomy` for a code two rules claim, a rule without a page and a catalog that differs from the one hfs ships; the check's own spec; `starci check loosening` for an exception; review for the wording and for the run over the apps.
