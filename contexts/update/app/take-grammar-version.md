---
paths: ["fe/apps/*/package.json", "gallery/shapes/**"]
---
# An app takes a new Grammar version

Green types say that nothing is missing, not that it looks right: somebody opens the pictures.

**When** an app raises `@starci/grammar`, `@starci/eslint-grammar` or `@starci/stylelint-canon`. [take-version](take-version.md) holds the lane, the registry, the edits and the way back to npm; this page adds the look.

**Do**

1. Before raising anything, note which records in `gallery/shapes` have no settled `review`. Those are not yours.
2. Beside the `App follow-up:` lines, list the `Look:` lines. Take the Grammar and the lint package the CHANGELOG names together.
3. Choose what to shoot. A token, ramp, layer, root, `Page` or shell changed: every shape. Otherwise the shapes that draw a component of the `Look:` lines, **or a component that draws it**: a list row is seen through `Section`, not through its own import. Unsure: every shape.
4. Shoot them with `starci gallery shoot` (the capture command is `gallery-shooter --shapes`, with `--skeletons` when loading changed). `starci shape review --all --out <folder>` then opens a round for every record whose picture is not the one last judged. Open each of those pictures, 390 first, then 1440.
5. Look at each: cut or overlapping text, sideways scroll, a target that shrank, a gap that closed, two strong colours, a part that vanished. Then open the same pages in dark mode: the shooter takes light only.
6. Decide by the first row that holds:

   | You see | Then |
   | --- | --- |
   | the same, or better | a review round records the new picture |
   | worse, because this page used the part wrongly | mend the page in this lane |
   | worse, the same way on every page | `root: grammar` ([mend-a-finding](../grammar/mend-a-finding.md)); the app keeps its old version until the Grammar is mended |
   | another look, neither right nor wrong | before and after at 390 to the owner, once for all pages |

7. When the pins go back to npm, look again only if the version is another one: then start at step 1.

**Never**

- a local style, wrapper or `Fragment` that brings the old look back;
- a version taken without looking because the types are green.

**Held by** the type check and lint for the edits. `UI_REVIEW_DUE` never blocks, and it speaks only of a page whose own code changed, not of a picture a new version changed. That somebody looked, at 390 and in dark, is review.
