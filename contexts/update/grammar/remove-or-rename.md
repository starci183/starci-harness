---
paths: [packages/grammar/src/common/registry.tsx, "packages/grammar/src/*/index.ts*", contexts/grammars/contract.yaml]
---
# Remove or rename a part of the Grammar

The [general page](../harness/remove-or-rename.md) says how something goes. This one says where a part of the Grammar hides.

**When** a component, prop, value, token, class, story or export gets another name or goes away.

**Do**

1. Read the general page. For a component, search `origin/dev` of every app first (`git grep`, by every spelling of step 2 and by the components that draw it). Remove it on your own when no app uses it and another component covers its job; your report carries the search of each app, the empty results included, and names the component that covers it. When an app still uses it, the owner decides ([who decides](README.md#who-decides)), as for anything an app uses that nothing replaces.
2. List every place first, by every spelling (`FooBar`, `foo-bar`, `fooBar`, its stamp `data-grammar-foo-bar`, its DNA ids):
   - `packages/grammar`: `src` with registry, both families, stories and CSS; `scripts/check-*.mts`; `docs`, `README.md`, `ext-demo`;
   - `packages/eslint-grammar`, `stylelint-canon`, `eslint-canon-fe`: rules, `why`, `docs`, specs;
   - `packages/hfs` (rules, slots, runtime data), `packages/gallery`, `cli/src`, `skills`;
   - `contexts`: contract, families, `ui/components`, `ui/situations`, model pages.
3. Look at the open lanes that add stories or call the part. Tell each its new name before you land; the later one mends.
4. Change them all, and delete what only the old form needed: context, CSS section, check, lint rule, DNA law, exemption.
5. Count what the apps call (search only) and write it in the hand-over.
6. Ship it in a patch with its `App follow-up:` line ([release](release.md)).

**Never** leave a guard, a second spelling or a `deprecated` value for the old form.

**Held by** the type check, in this package and in each app, for components and props; `starci contexts anchor` and the contexts gate for a link to a section that is gone and a law a page cites that nobody has. A token, a class or a word in prose is review: the last search of the general page.
