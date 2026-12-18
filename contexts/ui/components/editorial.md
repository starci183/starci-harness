# Editorial: Clause, FigureFrame and ChangelogEntry

Contract: [contract](../../grammars/contract.md). Vendor: none (semantic editorial primitives over Grammar tokens).

## Job
Present structured long-form document units — numbered clauses, captioned non-cropping figures, and dated release entries — with semantic HTML and zero raw structural markup.

## Choose

Choice `editorial.choose.role`: which editorial primitive carries the document unit. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| clause | a numbered legal clause, policy rule, or narrative article paragraph | `Clause` (`number`, `body`, optional `heading`, `id`, `kind`, `isLoading`) | type: `number` and `body` required (`NoChildren`); lint `no-raw-structural-element` |
| figure | a captioned figure pairing any Grammar frame, product window, diagram, table, or media with a `<figcaption>` without cropping (bitmaps sized or cropped to an aspect ratio/measure stay `Image`) | `FigureFrame` (`children`, `caption`, optional `label`, `source`, `id`) | type: `caption` required; lint `no-raw-structural-element` |
| changelog | a dated release-note or changelog record with version, category, summary, and change items | `ChangelogEntry` (`date`, `dateTime`, `title`, optional `headingLevel`, `summary`, `category`, `version`, `items`, `isLoading`) | type: `date`, `dateTime`, and `title` required (`NoChildren`) |

## Variants
Each component states document facts (`kind` on `Clause`, `category` and `version` on `ChangelogEntry`, `label` and `source` on `FigureFrame`); none takes look props.

## Size
Follows the Common reading measure and type scale (`--grammar-text-md`, `--grammar-text-xs`) with responsive stacking on narrow viewports.

## States
Ready and `isLoading` skeleton parity (`Clause`, `ChangelogEntry`).

## Owner split
- **Grammar owns:** semantic `<figure>`/`<figcaption>`, `<time dateTime>`, clause number column alignment, and spacing roles.
- **Knowledge decides:** when a block is `Clause`, `FigureFrame`, `ChangelogEntry`, or `Image` (`measure`).
- **App author decides:** clause numbers, captions, release dates, and document copy.

## Rules
HIERARCHY-3, A11Y-2, STATE-8; lint `starci-grammar/no-raw-structural-element`.
