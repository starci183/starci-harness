# Developer documentation sites

An app repository may carry any number of developer documentation sites: built, served pages that explain its packages, its
command line and its concepts to the developers who use or extend it. Each is a folder of the app root, declared in `hfs.json`,
built with one of two stacks and written in two languages. The harness context of the repository (its `CLAUDE.md`, `AGENTS.md` and
`.claude/`) is the one context an agent reads; a site never carries one of its own. Rule R452 of [hfs/rules.yaml](../hfs/rules.yaml)
holds the tree to this page; its checker is `@starci/hfs runtime/scripts/hfs/rules/docs-sites.mts`, and the declaration and the
stack shapes are `runtime/scripts/hfs/docs-sites.mts`.

## PROJECT-DOCS-1 An app declares each docs site in hfs.json and keeps it under docs

A site lives at `docs/<site>/` of the app root, one folder per site, named in kebab case. `hfs.json` declares every site under the
top-level key `docs`:

```json
"docs": {
  "sites": [
    { "name": "<site>", "stack": "nextra", "locales": ["vi", "en"], "defaultLocale": "vi" },
    { "name": "<other-site>", "stack": "docusaurus", "locales": ["vi", "en"], "defaultLocale": "vi" }
  ]
}
```

| key | meaning | rule |
|---|---|---|
| `name` | the folder `docs/<name>/` | kebab case, once |
| `stack` | what builds the site (PROJECT-DOCS-2) | `nextra` or `docusaurus` |
| `locales` | the languages of the site (PROJECT-DOCS-3) | exactly `vi` and `en` |
| `defaultLocale` | the language served at the site root | `vi` |

The shape is judged with the rest of `hfs.json` (`HFS_DECLARATION_INVALID`). A declared site is the slot `app.docs-site` (declared by
`docs`, as `app.nivoos-package` is by `sides.nivoos`), so a folder of `docs/` that no entry names belongs to no slot. The declaration
and the tree agree each way: a folder `docs/<x>/` that tracks a `package.json` and is not declared is `HFS_DOCS_SITE_UNDECLARED`, and a
declared site whose folder tracks nothing is `HFS_DOCS_SITE_MISSING`.

**Sites and the Markdown records of a side.** The slot `repo.docs` (`be/docs/` and `fe/docs/`, Markdown under `adr/`, `runbooks/`
and `guides/`) stays what it is: the decision records, runbooks and guides of one side, read in the repository beside the code they
govern. A site is the app's published developer documentation, built and served. The two never share a folder (a side's records sit
under its side, the sites under the root `docs/`), and a site page that relies on a record links to it rather than copying it.

## PROJECT-DOCS-2 A site is built with Nextra or Docusaurus and holds the files its stack needs

| | `nextra` (Nextra 4 on Next.js) | `docusaurus` (Docusaurus 3) |
|---|---|---|
| packages its `package.json` declares | `next`, `nextra`, `nextra-theme-docs` | `@docusaurus/core` |
| packages it never declares | `@docusaurus/core` | `nextra`, `nextra-theme-docs` |
| files it tracks | `package.json`, `package-lock.json`, `next.config.mjs`, `app/layout.jsx` or `.tsx` (`app/[lang]/layout.*` when the locale is a route segment) | `package.json`, `package-lock.json`, `docusaurus.config.js` or `.ts` |
| pages of the default locale | `content/vi/` | `docs/` |
| pages of the other locale | `content/en/` | `i18n/en/docusaurus-plugin-content-docs/current/` |
| build output, never tracked | `.next/`, `out/`, `public/_pagefind/` | `build/`, `.docusaurus/` |

A package of the wrong stack, or one of its own stack missing, is `HFS_DOCS_SITE_STACK`; a required file, or a page folder that holds
nothing for a declared locale, is `HFS_DOCS_SITE_FILE_MISSING`. The values each stack reads are `DOCS_STACK_SHAPES` of
`runtime/scripts/hfs/docs-sites.mts`.

## PROJECT-DOCS-3 Every site carries Vietnamese and English page for page

Every site is written in Vietnamese (`vi`, the default locale) and English (`en`). Every page (`.md`, `.mdx`) of the default locale has
its counterpart at the same relative path in the other locale's page folder (PROJECT-DOCS-2), and the other locale holds no page the
default lacks; a page missing on either side is `HFS_DOCS_SITE_LOCALE_PARITY`. A new page, a renamed page and a removed page change
both locales in the same commit. Navigation files that are no page (Nextra's `_meta` files, Docusaurus's `_category_.json`) are not
compared. The stack's own i18n configuration names the same two locales and the same default (Nextra: `i18n` of `next.config.mjs`;
Docusaurus: `i18n` of `docusaurus.config`). Known gap: no check reads that configuration; review holds it.

## PROJECT-DOCS-4 A site is its own npm project outside the app's workspaces

A site has its own `package.json` and `package-lock.json` and is no npm workspace of the app root (the root `workspaces` are exactly
R143's, so a workspace entry for `docs/*` is `HFS_MONO_WORKSPACES`). It declares a `dev` script (its dev server) and a `build` script
(its static build), `HFS_DOCS_SITE_STACK` otherwise, and is installed, served and built from its own folder: `npm ci`, `npm run dev`,
`npm run build` (an agent installs with `starci npm ci` and builds with `starci npm run build`, [cli/README.md](../../cli/README.md) "npm and docker").

The app's own gates do not judge a site's code: its `package.json` is read by neither the one-version rule (R14) nor the canon pins
(R15), the root typecheck, lint, test and coverage reach only the sides and the workspaces, and the formatter skips it (each site's
folder is a managed `.prettierignore` line). What its build writes is the slot `app.docs-site-build`, ignored through the managed
`.gitignore` lines `starci app sync --execute` renders from `docs.sites` (`@starci/hfs sync/docs-sites.mts`; `node_modules/` and `.next/`
are the base list's). Known gap: `starci app check` never installs or builds a site, so a page that fails the stack's build (a broken
MDX component, a Docusaurus broken link) is found by the site's own `npm run build`, run before a change to the site is committed.

## PROJECT-DOCS-5 A site is written from the app's own sources and changes with them

A page states what the code does now, read from the sources it documents: the packages' code and READMEs, each command line's README
and `--help`, the `starci explain` of a verb, and the repository's `.starciwork/concepts` for its terms and rules; never from memory
or from another product's documentation. A change to a documented package, command or concept changes its page, in both locales, in
the same commit. A page names a secret by its key or its custody (`.starcistacks/<env>/<stack>/secrets/<slug>.enc`), never by its value; the
plaintext-secret rule (R06) and the push scan read every tracked file of a site as they read the rest of the tree. Site pages are
documentation to R270: a path, an npm script, a `starci` verb or a rule id a page cites exists (`HFS_DOC_PATH_MISSING`,
`HFS_DOC_COMMAND_UNKNOWN`, `HFS_DOC_RULE_UNKNOWN`), so a page links another page by its site route (`/en/...`, a leading slash) or, in
Docusaurus, by its file path with the extension. That a page matches the code it describes, and moves with it, is held by review.

## PROJECT-DOCS-6 A site holds no harness context and no build output

A site never holds a `CLAUDE.md`, an `AGENTS.md` or a `.claude/` folder, at any depth, tracked or not: the repository's harness context
is the one context, and a second one inside the site would give an agent working there other rules than the repository's. A tool that
writes one into the folder (a site generator, a dev server) is answered by deleting it. A site never tracks what its build or install
writes (`node_modules/`, `.next/`, `out/`, `build/`, `.docusaurus/`). Either is `HFS_DOCS_SITE_FORBIDDEN`.
