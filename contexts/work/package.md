# A library, or a new version of the harness

## A new library

Take the first that does the job: the language, Node, the browser or the framework; a library the app already has or a `@starci` package (never a second one for the same job); else, if a second unrelated app could use it unchanged, a package of ours ([CONTRIBUTING](../../CONTRIBUTING.md)); else a new dependency, pinned exactly. Ask the owner only when it costs money or its licence asks more than keeping its notice.

```sh
starci npm install <package>@<version>        # in the folder of the package.json that needs it; --dev for build-only
starci app audit --omit-dev                   # a production dependency came or went up
```

A vulnerability is mended by raising the version. Only the owner writes an exception (`.starcistacks/security/audit-exceptions.yaml`, at most 14 days, only while no fix exists).

## Taking a new `@starci` or harness version

In a lane of the app, one app first when several take it. No command edits the app.

1. Read the CHANGELOG from the version the app has to the one it takes. Each `App follow-up:` is your work list; for the Grammar read the `Look:` lines too.
2. `starci npm install-local <package>@<version>... --execute` takes it from this computer's registry. If it is not there, `starci npm publish-local --execute` in the harness worktree that makes it. The `-dev` builds a landing puts there serve the dev checkout and are never pinned.
3. `starci npm run codegen --kind build` where the app has it, before you judge anything, and before committing check records.
4. `starci app check`. A file the app has to match is copied from the text the finding prints.
5. A message was unclear or a follow-up line missing: mend that in the harness before the next app starts.

**The Grammar.** Green types say nothing about looks. Before and after the raise, look at what it reaches (gallery, else running pages) at 390 and 1440, and in dark mode on a running app. Worse the same way everywhere: mend the Grammar and keep the app on the old version, with no local style, wrapper or `Fragment` over the fault. Worse on one page only: that page used the part wrongly.

## Local pins

An app that declares `deps.devAllowsLocalRegistry` in `hfs.json` may commit them to `dev` and lanes. Such a `dev` has no CI verdict (the landing marks `[skip ci]`) and releases nothing.

Before `main`, a tag or production, go back to npm: `starci npm install-local --restore` **in the worktree that installed** (only it holds the record of the old pins), raise each pin to the version npm serves, commit pins and lockfile.

## Publishing an edited harness package

As soon as its own specs, types, lint and build are green, from any branch, without waiting for a gate or npm:

```sh
starci npm publish-local --package <name> --execute
```

A CLI that needs a new `@starci/hfs` goes up in the same run as it. Tell whoever waits the version, branch and commit. Nothing here reaches npm. Never link or copy a package into an app's `node_modules`.

A name npm has never seen: once, `npm stage publish --access public` from an empty folder holding that name at `0.0.1`, left unapproved. It touches public npm, so it takes the owner's yes. CI publishes the real version.
