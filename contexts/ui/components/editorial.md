# Editorial: Clause, FigureFrame and ChangelogEntry

Contract: [Clause](../../grammar/role/clause.yaml), [FigureFrame](../../grammar/role/figure-frame.yaml), [ChangelogEntry](../../grammar/role/changelog-entry.yaml).

## Job
Present structured long-form document units (numbered clauses, captioned non-cropping figures, dated release entries) with semantic HTML and no raw structural markup.

## Choose

Which component: [pick/read/editorial.role](../pick/read/editorial.role.yaml) `editorial.choose.role`.

A bitmap sized or cropped to an aspect ratio or a measure stays `Image`, whose own `caption` makes the figure. Each component takes document facts (`kind` on `Clause`, `category` and `version` on `ChangelogEntry`, `label` and `source` on `FigureFrame`), never a look.

## Rules
HIERARCHY-3, A11Y-2, STATE-8; lint `starci-grammar/no-raw-structural-element`.
