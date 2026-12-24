---
paths: [packages/eslint-grammar/, packages/grammar/scripts/lint/, contexts/grammars/contract.yaml]
---
# Change a lint rule or a DNA law

A rule judges how the Grammar is composed and what was invented beside it, never how a component looks. The [general page](../harness/change-rule.md) says how a rule changes; this one says where a rule of the Grammar lives.

**When** a wrong form got through, or a rule refuses a right one.

**Do**

1. Read the general page. Here the first thing that can hold a rule is a type, then a component that draws it right by itself.
2. Put it where it is true:

   | True | Home |
   | --- | --- |
   | of any use of the Grammar in an app | `packages/eslint-grammar` |
   | of any front end | `packages/eslint-canon-fe`, or `packages/stylelint-canon` for CSS |
   | of the Grammar's own source | `packages/grammar/scripts/lint` or a `check:*` script |
   | of what is rendered, and measurable | a `mustKeep` law of `contexts/grammars/contract.yaml` |

3. Ship a lint rule whole: a spec with a refused and an accepted form, its `why`, its doc page, its row in `contexts/hfs/rules.yaml`, and the page that teaches the rule.
4. For a DNA law, name selector, metric and expected value, and see that a story exercises it. A law that matches nothing is not kept; it is not measured.
5. When a rule refuses a right form, mend the rule. An exception for one file is not a repair.

**Never**

- judge a component's own paint, size or shape by lint;
- add a warning level, an off switch or an inline disable;
- add a second Grammar lint package, or one for a family: `@starci/eslint-grammar` is the one.

**Held by** each package's specs in `npm test`; `ANATOMY_RULE_NO_DOC` (a rule no page names). `starci dna check` measures the laws on demand and reports `not-exercised`; no gate runs it. The Grammar itself gets no spec (GRAMMAR-NO-TESTS).
