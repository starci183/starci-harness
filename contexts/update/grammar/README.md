---
paths: [packages/grammar/, packages/eslint-grammar/, contexts/grammars/]
---
# Changing the Grammar

Open this page before any change to `@starci/grammar`, then the one page of what you are about to do. The [general laws](../README.md#the-general-laws) hold here too. The default answer to an addition is no: every component is one more choice for each later author.

| You are about to | Open |
| --- | --- |
| mend something that looks wrong, on a page or in a component | [mend-a-finding](mend-a-finding.md) |
| add a new grammar, a family of its own | [the reading order for an author](../../grammars/README.md#reading-order-for-an-author) |
| add a component | [add-component](add-component.md), then [choose-tier](choose-tier.md) |
| add or change a prop, a `kind`, a slot or a context | [add-prop](add-prop.md) |
| change how a component looks (its CSS, its layout on a phone) | [change-look](change-look.md) |
| use or change a colour, a tone, a token, a ramp, a layer or an icon | [change-paint](change-paint.md) |
| change state, focus, names, loading, or what a server may import | [change-behaviour](change-behaviour.md) |
| change only Core or only Offset Pop | [change-family](change-family.md) |
| rename or remove a component, prop, value, token or export | the [general page](../harness/remove-or-rename.md), then [remove-or-rename](remove-or-rename.md) |
| add or change a lint rule or a DNA law | the [general page](../harness/change-rule.md), then [change-rule](change-rule.md) |
| write a story, or hand the change to review | [prove-and-review](prove-and-review.md) |
| raise a version or write a CHANGELOG | [release](release.md) |
| take a new Grammar version in an app | [take-version](../app/take-version.md), then [take-grammar-version](../app/take-grammar-version.md) |

## The Grammar laws

Cite them as "Grammar law 7". Their numbers stand in code comments and do not move.

| Law | Says | Held by |
| --- | --- | --- |
| 1 One job, one component | two components that could carry one job become one, in the same change | review |
| 2 A fact in, a look out | a prop states a fact the caller knows at run time; no prop chooses a look; a default needs no prop | types; review |
| 3 Data, then slots, then children | a typed field first, then a named slot, `children` only on a frame | `NoChildren`, `LabelChild`, `starci-grammar/tier-props` |
| 4 A wrong composition fails early | it does not compile, else does not lint, else throws in development, else breaks a DNA law | the type or rule each page names |
| 5 The app owns its paint, the Grammar its structure | neither reaches into the other | in an app `starci/theme-layer-shape` and `starci/no-grammar-private-token` (R61); in the package the lock layers of `src/common/layers.css` |
| 6 A claim names its enforcer | a sentence that says "refused" names code that runs, or says "review" (CONTRIB-8) | review |
| 7 One component owns its look | paint, edge, corner, type and shadow are set only in its own CSS section; a parent changes a child only through a context or a fact the child reads | review: `starci/component-owns-look` can judge it, but no run points it at the Grammar's own CSS |
| 8 No interim | a gap is filled in the Grammar first and the app follows; no app fills it "for now" | `starci-grammar/fragment-reason-form` in an app |

## Who decides

Choice `finding.choose.authority`: who may decide a change. A change that meets both rows is taste.

| Row | When | Who |
| --- | --- | --- |
| plain | everything the taste row does not list, and always: it breaks a written rule; it can be measured (contrast, overflow, a target too small); two or more strong colours compete in one part; a colour carries no meaning | the agent does it and says so |
| taste | it changes a base colour, the typeface or the corners; it adds a component, or removes one an app still uses; it changes what the owner settled; two agents disagree; it gives `children` to a tier that takes none; it removes something an app uses and nothing replaces | the owner, from before and after of an app's shape at 390, light and dark |

A component no app uses on `origin/dev`, and another component covers, is removed without asking: [remove-or-rename](remove-or-rename.md).

Two more need the owner's yes and no picture: a new check, lint rule or finding code (CONTRIB-10), and a new dependency (CONTRIB-14).
