# Select and ComboBox

Contract: [Select](../../grammars/contract.md#select). Vendor: [Select, ComboBox, ListBox](../../vendor/heroui.md#select).

## Job
Pick one value (or several) of a form or a toolbar. A `Select` picks from a list; a few choices are drawn from what is chosen (`select.choose.role`). A value of a form or toolbar is a `Select`; views and filters are [tabs](tabs.md).

A grammar without `Select` and `ComboBox` says in its README what it picks with instead ([offset-pop](../../grammars/offset-pop/README.md#only-here-and-not-here)).

## Choose

Choice `select.choose.role`: which list control picks the value. Views, filters and modes are [tabs](tabs.md) (`tabs.choose.role`) and are settled first. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| action | the entries are actions, not values | `menu.choose.placement` | judgement |
| switch | the value is on or off of one setting | `Switch` | judgement |
| seen | the options are things one can see (a theme, a layout, a template) | `RadioGroup`, each option with a `preview`: picture tiles with a name | type: `preview` |
| colour | the value is a colour | `RadioGroup`, each option with a `color`, `ownColor` for one's own: swatches | type: `color` |
| amount | the options are amounts or plans compared by two short figures (credit and price) | `RadioGroup`, each option with a `detail`: a grid of tiles, wider when a detail is a price with its period; a figure never breaks from its unit | type: `detail` |
| words | two or three short words, nothing to explain (one after another, all at once) | `RadioGroup` with labels only (labels of 16 characters or fewer) | judgement |
| radio | each option needs a sentence of explanation | `RadioGroup`, each option with a `description`; an option that cannot be chosen states why in `disabledReason` | judgement |
| multi-visible | several values, and every option fits on screen | `CheckboxGroup` | judgement |
| multi | several values from a longer list, or the values of a filter in a toolbar | a multi-selection list: `DropdownMenu` with a `multiple` selection group behind a compact trigger in a toolbar, `ListBox selectionMode="multiple"` in a form; never chips. Known gap: `Select` has no multiple selection, so a filter of several values has no field-looking trigger | judgement |
| combo | a long or searchable list, or free entry with suggestions | `ComboBox` | judgement |
| select | known options, one value, however few (a time, a size, a day, an answer, a tool, a plan level, an amount); a taken option is a disabled option of the list | `Select`: `appearance="field"` in a form, `"compact"` in a toolbar, a pane head or a `Section` filter row | judgement |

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
- **Knowledge decides:** select vs combo vs radio vs tabs vs menu.
- **App author decides:** options, labels, the value.

## Leading icon
`icon` (an icon source) draws a decorative 20px glyph (the chip icon size) at the start of the trigger, before any `prefix` and the value, in every appearance (a calendar on a period, a funnel on a filter). It is muted, `aria-hidden` and never the name: `label` names the control. The app owns the glyph; no appearance changes with it.

## Compact
`appearance="compact"` is the trigger as wide as its value, with no prefix room, for a picker in a toolbar, a pane head or a `Section` `filter` row. It is a look, never a smaller height: every appearance is the one control size, 40 (`scale.one-control-size`, `DNA-COMMON-ONE-CONTROL-SIZE`; 0.64.49 folds in the toolbar hotfix that first lifted it), so it stands level with the search field and the buttons beside it.

A `pill` or `compact` trigger sizes to its value, in a `Cluster`, a `Stack` or a page head alike: never under
8rem nor over 20rem (nor its row), a longer value cut with an ellipsis on one line. It never fills its row; the `field`
appearance fills its column.

## Rules
FEEDBACK-1, STATE-6. Lint: `starci-fe/no-native-form-control`. Proof: A11Y-1, FOCUS-2, UX-8.
