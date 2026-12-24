# Text field

Contract: [Input](../../grammar/contract.md#input), [CopyField](../../grammar/contract.md#copyfield). Vendor: [Input, TextField](../../grammar/heroui.md#input). How it is drawn: [core](../../grammar/core/look.md#field), [offset-pop](../../grammar/offset-pop/look.md#field).

## Job
Let the reader type one value, or take away one value the product holds, with a persistent label, an optional standing description under the control, and its own error.

## Choose

Which component: [pick/choose/text-field.role](../pick/choose/text-field.role.yaml) `text-field.choose.role`, `text-field.choose.date`.

- **`CopyField masked`** shows `lastFour`. A command, URL or header that carries the secret passes `shown` instead, its own words with the secret hidden (`curl … Bearer ••••4387`), and no second copy of it is printed under the field. The clear value is only in `onCopy`.
- **`SearchField`** is named, with its shortcut hint in chrome. `measure`: `"fill"` the default, `"compact"` above a list's tabs, `"toolbar"` at the start of a toolbar row beside other controls.
- **Several values of one kind** are one `Input` per value with its remove action and an "add another" command (COLLECTION-1), never one textarea.
- **Source code the reader writes** is `Textarea isCode`; code that is only read is `CodeBlock`. Story `Forms / Textarea code`.

Choice `text-field.choose.columns`: how the fields of one form are laid out. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| narrow | the form's owner is narrow (drawer, rail, dialog) or every field is long | one column: `Grid kind="form" columns={1}` or the fields stacked in the `Form` | judgement |
| repeated | the fields of one repeated row under its own name (each scene, each price line) | `Grid kind="form" gap="row"` per row, the rows a section step apart (FIELD-5) | judgement |
| pairs | short fields that read as pairs (name and plan, retries and URL) in a wide owner | `Grid kind="form"` | judgement |

## Variants
None to pass: the host decides, and a field parts from the ground it stands on.

## Use
- The label is always visible; a placeholder never replaces it. The error lives on the field, once (FEEDBACK-1); standing guidance is the `description`.
- A field's end action (a secret's reveal eye, its copy) goes in the field's own slot; `revealLabel` and `hideLabel` are its accessible names.
- A known field type declares its autofill and input-mode hints.

## Chat composer
A `Textarea` with `onSubmitShortcut` is a chat composer, and every chat uses it. `send={{ label, onPress, isDisabled, isPending }}` draws the send action after the box, `startAction={{ glyph | source, label, onPress, isDisabled }}` one icon button inside it (attach, emoji). The app writes no `Cluster` or gap around them.

The `count / max` of a `Textarea` with `maxLength` shows only near the limit; `isCountShown` keeps it at every length, for a field whose budget is the task (a bio, a headline). Story `Forms / Textarea count`.

## Rules
FEEDBACK-1, COLLECTION-1, RESPONSIVE-1, ANATOMY-2, FIELD-1..5 ([field](field.md)). Lint: `starci-fe/no-native-form-control`, `starci-grammar/field-label`. Proof: A11Y-1, UX-3, UX-8, FOCUS-1.
