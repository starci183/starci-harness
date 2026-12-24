---
paths: ["**"]
---
# Remove or rename something

The old form goes completely, in one change, and each app follows when it takes the version.

**When** something others use goes away, is replaced or gets another name: a command, a flag, a rule, a finding code, a setting, a file, a folder, an export, a package. For the Grammar read this page first, then [its places](../grammar/remove-or-rename.md).

**Do**

1. Say what replaces it. If an app would lose something it does today, stop: the owner decides ([when you ask](../README.md#when-you-ask-the-owner)).
2. Find every use by its name: callers, specs, documents, skills, hooks, workflows, templates and generated tables here; then the apps, which you only search.
3. Delete it everywhere: code, types, exports, fixtures, baselines, lint rules, enforcer and catalog rows, documents and every link to it. A new name replaces the old one in all these places.
4. Rewrite the pages that own the concept to describe what exists now (CONTRIB-5).
5. End the CHANGELOG section with `App follow-up:`: the old form, the new form and the edit, or `none`. It is the work list of the app that [takes the version](../app/take-version.md).
6. A setting, a column, a lock or a cache folder is also used by older copies on this host: [change-shared-state](change-shared-state.md) first.
7. Search the tree for the old name again. The empty result, or the reason a hit stays, goes into your report.

**Never**

- an alias, a re-export, a shim, an old flag still accepted, a `deprecated` value or notice;
- a page, a comment or a check that says what the thing was called before. A CHANGELOG is the one place;
- a removal held back until every app has moved: the apps stay on their pins.

**Held by** the compiler for a missing export; `starci contexts anchor` for a link to a section that is gone; `HFS_DOC_COMMAND_UNKNOWN` for an app document that names a command that is gone; review for the rest.
