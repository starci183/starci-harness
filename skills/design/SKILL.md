---
name: design
description: >-
  Draw a StarCi app's screens before code: every page and state at 1440 and 390 on the app's canvas, from its real business
  and its Grammar, published as an Artifact. Use when somebody asks for a mockup or a drawn screen of a StarCi app
  ("vẽ mockup", "vẽ màn", "vẽ lại trang", "canvas mockup"), or on /design.
---

# Design

The app's canvas, `.starcistacks/canvas/`, is the one drawing surface. Where it lives, the screen ids and states, the note,
`design.json` and who sets each status are
[media/canvas/purpose](../../contexts/media/canvas/purpose.yaml);
when a change is drawn is
[media/ui-change/order](../../contexts/media/ui-change/order.yaml).

## Read

1. The app's brand ([media/brand/read-first](../../contexts/media/brand/read-first.yaml)).
2. The business, from the code: the page's backend operations in `be/`, the fields, the states of a record, who may do what,
   and the app's concepts ([rule 10](../../contexts/harness/rules.md#hard-rules)).
3. The Grammar, in the [reading order](../../contexts/ui/README.md#reading-order), with the app's own family (`hfs.json`
   `sides.fe.grammar`) and the installed `@starci/grammar`.

## Place before drawing

Write the list of regions and actions, each with its place and reason
([LAYOUT-7](../../contexts/ui/composition.md#layout-7-show-the-decision-fold-the-rest)), then draw from that list.

## Produce

[references/format.md](references/format.md) has the markup of a page fragment; [references/production.md](references/production.md)
has the brief, the lane prompt and the lead's review.

1. **Lead:** reads the app (routes, operations, `.starcistacks/canvas/design.json`, gallery ids), puts the kit in the canvas
   (`canvas.css` copied from [kit/](kit/), `tokens.css` written from the app's brand) and writes one brief per page.
2. **Lanes:** one page each, one fragment each, in parallel. A single page needs no lane: the lead draws it.
3. **Assemble:** [kit/build.mjs](kit/build.mjs), run in the canvas folder.
4. **Lead:** reviews the canvas at full size, records the status of each drawn screen, publishes the canvas as an Artifact and
   records its link.
5. The later statuses follow PROJECT-GALLERY-6 item 5.

## Done means

The Artifact link and the committed canvas; per page, the screens drawn and the states left out with the reason; the
`cần Grammar` and `cần API` items; the business questions for the owner. A fix round redraws only the pages the owner names.
