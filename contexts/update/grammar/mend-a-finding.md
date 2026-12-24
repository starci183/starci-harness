---
paths: [packages/grammar/src/, "gallery/shapes/**/shape.yaml"]
---
# Mend something that looks wrong

A fault is mended where it lives, once, never on the page where somebody happened to see it.

**When** a picture is ugly, crowded or off, or a review finding has no home yet.

**Do**

1. Name the root. Choice `finding.choose.root`: where a finding is fixed. The first row that applies wins.

   | Row | When | Fix | Written as |
   | --- | --- | --- | --- |
   | sample | the part is right and the data it was drawn with is not | `gallery/data` of the app | `root: sample` |
   | page | the Grammar draws it right elsewhere; this page took the wrong component, too many, or a wrong order | that page | `root: page` |
   | grammar | the component is used as its page says, and every page that uses it looks wrong the same way | the Grammar, once | `root: grammar` |
   | law | the rules were kept and it is still wrong, or no rule speaks of it | the rule, with the picture as its reason | `root: law` |

2. Ask who decides: [finding.choose.authority](README.md#who-decides).
3. On a page, write the finding (picture, rule, `root`) and go on with the page. One agent holds the Grammar, gathers the findings that say the same, and fixes the cause once.
4. Holding the Grammar, look for the cause above the component: a token, a context, a shared helper. The third repair of one part is a sign that the cause is not in that part.
5. Write the rule into the harness in the same change, or the next agent repeats the fault. It lands as a type or prop that removes the choice, a stricter row in the Choose table that owns the decision, or a stricter sentence in the one section that owns the concept; never as a case noted beside a rule.

Examples: a page of raised boxes becomes lines on the ground (`page`); a notice in a dialog loses its ground (`grammar`); a step bar drawn four ways becomes one (`grammar`, taste); a failed read stops looking like an alert (`law`); one family looks like the other with outlines because its law forbids any other arrangement (`law`, taste).

**Never**

- open the Grammar in the middle of a page's work;
- hide a Grammar fault with a local style, a wrapper or another component on the page.

**Held by** the form of a finding: `packages/hfs/runtime/scripts/hfs/shape-yaml.mts` refuses an unknown `root`. That the root is the right one is review; the holder of the Grammar may move it.
