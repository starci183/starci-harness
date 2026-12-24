# Color swatch and color picker

Contract: [ColorSwatch](../../grammar/contract.md#colorswatch), [ColorPicker](../../grammar/role/color-picker.yaml).

## Job
Preview one actual color value as content, with an accessible name; or let a person pick one (`ColorPicker`).

## Choose

Which component: [pick/choose/color-swatch.role](../pick/choose/color-swatch.role.yaml) `color-swatch.choose.role`. A brand kit's approved specimen or example slot: [pick/recognise/color-swatch.specimen](../pick/recognise/color-swatch.specimen.yaml) `color-swatch.choose.specimen`.

- **`ColorSwatch`**: the visible name and value stand beside it (a `Cluster`), so they stay available without colour perception. It selects nothing. The value is content, so it never becomes a theme token or a status tone.
- **`ColorPicker`**: `presets` are the app's quick picks; `onValueChange` hands canonical `#RRGGBB` capitals.
- **`SpecimenCard` and `PlaceholderSlot`** take a `kind` and no children; the props of each kind are in the types.

## The brand accent
A tenant's brand colour is not a swatch and not a status: it is the accent of the whole console. An app passes the stored pick to `BrandTheme` (`scope="document"` around the console, `scope="subtree"` for a live preview) and writes no variable itself ([theme.brand](../../grammar/rule/theme/theme.brand.yaml)).
Any colour is accepted, and a null pick keeps the app's own accent. A server validates only that the value is a hex: it repeats the regex of `isBrandHex` and never imports the Grammar.
