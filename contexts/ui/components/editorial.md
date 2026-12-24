# Editorial: Clause, FigureFrame and ChangelogEntry

Contract: [contract](../../grammars/contract.md). Vendor: none (semantic editorial primitives over Grammar tokens).

## Job
Present structured long-form document units — numbered clauses, captioned non-cropping figures, and dated release entries — with semantic HTML and zero raw structural markup.

## Choose

Which component: [pick/read/editorial.role](../pick/read/editorial.role.yaml) `editorial.choose.role`.

A bitmap sized or cropped to an aspect ratio or a measure stays `Image`, whose own `caption` makes the figure.

## Variants
Each component states document facts (`kind` on `Clause`, `category` and `version` on `ChangelogEntry`, `label` and `source` on `FigureFrame`); none takes look props.

## Size
Follows the Common reading measure and type scale (`--grammar-text-md`, `--grammar-text-xs`) with responsive stacking on narrow viewports.
A clause's number stands inline 8 from its body, clauses row 12 apart; a figure's caption row 12 under its content; a changelog date section 24 from its body, its items inline 8 apart.

## States
Ready and `isLoading` skeleton parity (`Clause`, `ChangelogEntry`).

## Owner split
- **Grammar owns:** semantic `<figure>`/`<figcaption>`, `<time dateTime>`, clause number column alignment, and spacing roles.
- **Knowledge decides:** when a block is `Clause`, `FigureFrame`, `ChangelogEntry`, or `Image` (`measure`).
- **App author decides:** clause numbers, captions, release dates, and document copy.

## Rules
HIERARCHY-3, A11Y-2, STATE-8; lint `starci-grammar/no-raw-structural-element`.
