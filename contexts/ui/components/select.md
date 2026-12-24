# Select and ComboBox

Contract: [Select](../../grammar/contract.md#select), [RadioGroup](../../grammar/role/radio-group.yaml). Vendor: [Select, ComboBox, ListBox](../../grammar/heroui.md#select).

## Job
Pick one value (or several) of a form or a toolbar. A `Select` or a `ComboBox` opens a list; a `RadioGroup`, a `CheckboxGroup` and a `Switch` show what there is without a press. Views and filters are [tabs](tabs.md), settled first; so may be a value of two to four short names inside a settings row ([CHOICE-ROW-CONTROL](card.md)).

A grammar without `Select` and `ComboBox` says in its README what it picks with instead ([offset-pop](../../grammar/offset-pop/README.md#only-here-and-not-here)).

## Choose

Which component: [pick/choose/select.role](../pick/choose/select.role.yaml) `select.choose.role`.

Two or three short options are laid out, not hidden behind a press.

What a `RadioGroup` draws comes from what its options carry; the app never names a shape:

| Each option carries | Drawn |
| --- | --- |
| `color` | round swatches; the group's `ownColor={{ label }}` adds one more that opens the system colour picker |
| `preview` (a small picture of a theme, a layout, a template; decorative, the `label` names the option) | picture tiles with the name |
| `detail` (a second short figure: credit and its price) | a grid of tiles |
| `description`, `reveal` or `disabledReason` | rows, each the label with its sentence; an option that cannot be chosen states why in `disabledReason` |
| a `label` only, 2 or 3 options of 16 characters or fewer (one after another, all at once) | a segmented control |
| a `label` only, otherwise | bare radios |

The group stands in a `Section` or a `Form`, never in a card (COLLECTION-4). An option taken by somebody else is a disabled option of the list, not a missing one.

Several values of a filter in a toolbar are a `DropdownMenu` with a `multiple` selection group behind a compact trigger: `Select` has no multiple selection.

A long list is never one of the drawn shapes: more options than a reader takes in at a glance stay a `Select` or a `ComboBox`. How the chosen one is marked: [core](../../grammar/core/look.md#choice), [offset-pop](../../grammar/offset-pop/look.md#choice).

## Use
- **`appearance`**: the default fills its column in a form; `"compact"` is the trigger for a picker in a toolbar, a pane head or a `Section` `filter` row, as wide as its value. It is never a smaller height.
- **`icon`** (a calendar on a period, a funnel on a filter) is decorative and never the name: `label` names the control and stays visible.

## Rules
FEEDBACK-1, STATE-6. Lint: `starci-fe/no-native-form-control`, `starci-grammar/one-control-size`. Proof: A11Y-1, FOCUS-2, UX-8.
