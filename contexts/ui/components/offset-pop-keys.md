# PickRow, TokenBank and CheckBar (Offset Pop)

Only in `@starci/grammar/offset-pop`. Laws: [offset-pop](../../grammars/offset-pop.md) TOON-1 to TOON-9. Vendor: [Button](../../vendor/heroui.md#button), Drawer, RadioGroup.

## Job
The answer of a phone screen, under the thumb: choose one value (`PickRow`), put blocks in order (`TokenBank`), and check and hear the verdict (`CheckBar`).

## Choose

Choice `offset-pop-keys.choose.role`: how a reader gives an answer on an Offset Pop screen. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| order | the answer is an order of known pieces (lines of code, words of a sentence) | `TokenBank`, never typing | judgement |
| question | one question of a screen, its answers visible | `RadioGroup` (graded with `result`) or `GradedChoice`, then `CheckBar` | judgement |
| setting | one value of a setting, 2 to 8 choices | `PickRow`; `Select` and `ComboBox` are not in this family | type: `NotInOffsetPop` |
| number | a small count | `NumberField` | judgement |
| long | more than 8 choices | a screen of its own with a `SearchField` over a list | judgement |

## API

- `PickRow`: `label`, `options` (`id`, `label`, `description?`, `isDisabled?`, `reason?`), `value`, `onValueChange`, `isDisabled?`, `isLoading?`, `labels?` (`question`, `empty`, `done`, `close`).
- `TokenBank`: `label`, `tokens` (`id`, `label`), `value` (ids in the reader's order), `onValueChange`, `result?` (`right`, `wrong`), `isDisabled?`, `isLoading?`, `labels?`. One line that wraps; it keeps no line breaks or indents.
- `CheckBar`: `status` (`idle`, `ready`, `checking`, `right`, `wrong`), `actionLabel`, `title?`, `message?`, `onAction`. Stuck to the bottom of its scroller.
- `RadioGroup result={{ answer, labels? }}` (every family): the group is read-only, the chosen option says right or wrong and the answer is named.
- The app gives every word; the defaults are English.

## States

| Part | Drawn so that it reads with no colour |
| --- | --- |
| PickRow disabled or loading | dashed, no wall |
| TokenBank used block | a dashed socket where it stood |
| TokenBank right, wrong | a thick edge, or a dashed edge; a tick or a cross with its word |
| CheckBar idle | a dashed button whose words say what is missing |
| CheckBar checking | the key held half way, three squares |
| CheckBar right, wrong | a wavy top edge, or a torn one, with the title |
| graded choice | a star stamp with a tick; a torn, struck key with a cross; the answer dashed |

## Keyboard
Every key is a real button. `PickRow`: Enter or Space opens the sheet, arrows move and choose, Escape closes and returns focus to the row. `TokenBank`: Tab walks the blocks, Enter or Space
places or takes back; each move is announced. `CheckBar`: the verdict is a live region.

## Look
Pressed things stand on a wall, filled things are carved, read things are flat (TOON-1). Stories: `Offset Pop/PickRow`, `Offset Pop/TokenBank`, `Offset Pop/CheckBar`.
