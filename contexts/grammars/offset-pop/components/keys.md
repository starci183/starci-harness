# PickRow, TokenBank and CheckBar (Offset Pop)

Only in `@starci/grammar/offset-pop`. Laws: [offset-pop](../README.md) TOON-1 to TOON-9. Vendor: [Button](../../../vendor/heroui.md#button), Drawer, RadioGroup.

## Job
The answer of a phone screen, under the thumb: choose one value (`PickRow`), put blocks in order (`TokenBank`), and check and hear the verdict (`CheckBar`).

## Choose

Which component: [pick/choose/offset-pop-keys.role](../pick/choose/offset-pop-keys.role.yaml) `offset-pop-keys.choose.role` for blocks and
verdicts, [pick/choose/select.role](../pick/choose/select.role.yaml) `select.choose.role` for `PickRow`.

A `PickRow` hides its keys behind a press, so something else must need the room. The place decides first, then the number:

- **The only question of a screen** keeps its keys in sight, in a `RadioGroup`, as many as the screen holds; more are a list to search.
- **Among other values on a settings page** two or three short names are keys in sight under their label; from four on a `PickRow` says the value
  and opens its keys (owner 2026-12-23), and so it does when the names are nearly sentences. At the end of a row stands a `Switch`, never keys, never a pill.
- **Anywhere else** up to four short names are keys in sight; from five on they open from a `PickRow`.

## Space
`PickRow`: the row is a block of 8, its sheet's keys stand 12 apart. `TokenBank`: blocks stand 12 by 8. `CheckBar`: the bar's inset is 12, the verdict stands 8 over the button.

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

How a graded choice reads is in [look.md](../look.md#choice).

## Keyboard
Every key is a real button. `PickRow`: Enter or Space opens the sheet, arrows move and choose, Escape closes and returns focus to the row. `TokenBank`: Tab walks the blocks, Enter or Space
places or takes back; each move is announced. `CheckBar`: the verdict is a live region.

## Look
Pressed things stand on a wall, filled things are carved, read things are flat (TOON-1). Stories: `Offset Pop/PickRow`, `Offset Pop/TokenBank`, `Offset Pop/CheckBar`.
