# Select and ComboBox

Contract: [Select](../../grammars/contract.md#select). Vendor: [Select, ComboBox, ListBox](../../vendor/heroui.md#select).

## Job
Pick one value (or several) of a form or a toolbar. A `Select` or a `ComboBox` opens a list; a `RadioGroup`, a `CheckboxGroup` and a `Switch` show what there is without a press. Views and filters are [tabs](tabs.md), settled first; so may be a value of two to four short names inside a settings row ([CHOICE-ROW-CONTROL](card.md)).

A grammar without `Select` and `ComboBox` says in its README what it picks with instead ([offset-pop](../../grammars/offset-pop/README.md#only-here-and-not-here)).

## Choose

Which component: [pick/choose/select.role](../pick/choose/select.role.yaml) `select.choose.role`.

Two or three short options are laid out, not hidden behind a press (owner 2026-12-23).

What a `RadioGroup` draws comes from what its options carry; the app never names a shape:

| Each option carries | Drawn |
| --- | --- |
| `color` | round swatches; the group's `ownColor={{ label }}` adds one more that opens the system colour picker |
| `preview` (a small picture of a theme, a layout, a template; decorative, the `label` names the option) | picture tiles with the name, 12 apart |
| `detail` (a second short figure: credit and its price) | a grid of tiles, 12 apart, wider when a detail is a price with its period; a figure never breaks from its unit |
| `description`, `reveal` or `disabledReason` | rows, each the label with its sentence; an option that cannot be chosen states why in `disabledReason` |
| a `label` only, 2 or 3 options of 16 characters or fewer (one after another, all at once) | a segmented control |
| a `label` only, otherwise | bare radios |

The group stands in a `Section` or a `Form`, never in a card (COLLECTION-4). An option taken by somebody else is a disabled option of the list, not a missing one.

Several values of a filter in a toolbar are a `DropdownMenu` with a `multiple` selection group behind a compact trigger. Known gap: `Select` has no multiple selection, so
that filter has no field-looking trigger.

A long list is never one of the drawn shapes: more options than a reader takes in at a glance stay a `Select` or a `ComboBox`. Every shape above is one radio group (arrow keys move and select, Tab leaves it), and the chosen one is marked by a shape, never by colour alone ([core](../../grammars/core/look.md#choice), [offset-pop](../../grammars/offset-pop/look.md#choice)).

## Variants
Same layer rule as a [text field](text-field.md): the grammar resolves the treatment from context. The selection
indicator side is the contract's arrangement.

## Size
`md` only; options are list rows on the ramp ([../scale.md](../scale.md)).

## States
Label always visible; error on the field; the option list keeps keyboard typeahead; disabled options are skipped
by arrow traversal.

## Owner split
- **Grammar owns:** trigger and popover anatomy, option rows, indicator side, height.
- **Knowledge decides:** select vs combo vs radio vs tabs vs menu (`select.choose.role`).
- **App author decides:** options, labels, the value.

## Leading icon
`icon` (an icon source) draws a decorative 20px glyph (the chip icon size) at the start of the trigger, before any `prefix` and the value, in every appearance (a calendar on a period, a funnel on a filter). It is muted, `aria-hidden` and never the name: `label` names the control. The app owns the glyph; no appearance changes with it.

## Compact
`appearance="compact"` is the trigger as wide as its value, with no prefix room, for a picker in a toolbar, a pane head or a `Section` `filter` row. It is a look, never a smaller height: every appearance is the one control size, 40 (lint `starci-grammar/one-control-size`; 0.64.49 folds in the toolbar hotfix that first lifted it), so it stands level with the search field and the buttons beside it.

A `pill` or `compact` trigger sizes to its value, in a `Cluster`, a `Stack` or a page head alike: never under
8rem nor over 20rem (nor its row), a longer value cut with an ellipsis on one line. It never fills its row; the `field`
appearance fills its column.

## Rules
FEEDBACK-1, STATE-6. Lint: `starci-fe/no-native-form-control`. Proof: A11Y-1, FOCUS-2, UX-8.
