# Color swatch and color picker

Contract: [ColorSwatch](../../grammars/contract.md#colorswatch), ColorPicker (role `color-picker` of contract.yaml). Vendor:
[ColorSwatch](https://heroui.com/en/docs/react/components/color-swatch), HeroUI v3's ColorPicker, ColorField, ColorArea, ColorSlider and
ColorSwatchPicker.

## Job
Preview one actual color value as content, with an accessible name; or let a person pick one (`ColorPicker`).

## Choose

Which component: [pick/choose/color-swatch.role](../pick/choose/color-swatch.role.yaml) `color-swatch.choose.role`.

- **`ColorSwatch`** reports the actual value; the visible name and value beside it stay available without colour perception.
- **`ColorPicker`** is one 40 field, the swatch button at its start and the hex as editable text; the swatch opens the vendor's colour area, hue slider and the app's
  `presets`. The value is any `#RRGGBB`; `onValueChange` hands canonical capitals.

A brand kit's approved specimen or example slot: [pick/recognise/color-swatch.specimen](../pick/recognise/color-swatch.specimen.yaml) `color-swatch.choose.specimen`. Their props, each a discriminated `kind` union
(`NoChildren`), with `isLoading`:

- **`SpecimenCard`**: `kind: "artwork"` with `artwork`, `label`, `artworkInk`, `caption`; `kind: "type"` with `glyph`, `sample`, `marks`, `label`.
- **`PlaceholderSlot`**: `kind: "mark"` with `label`, `tag`; `kind: "card"` with `tag`, `eyebrow`, `meta`, `headline`, `summary`, `footnote`.

## Anatomy and states

The vendor owns the swatch and its transparency checkerboard. Grammar uses one small square preview; the app supplies
no size, shape, style, class or children. `isLoading` retains that preview's geometry under the existing inert skeleton.
The swatch selects nothing and starts no drag. An existing `Cluster` groups the preview with its visible copy.

## Owner split

- **Grammar owns:** the vendor preview, its fixed role size and shape, and loading geometry.
- **App owns:** the literal color data, its accessible name and accompanying visible value.

The value is content, so it does not become a theme token or a status tone.

## The brand accent

A tenant's brand colour is not a swatch and not a status: it is the accent of the whole console. An app passes the stored pick to
`BrandTheme` (`@starci/grammar/common`, `scope="document"` around the console, `scope="subtree"` for a live preview) and never writes
`--accent`, the soft pair, `--focus` or any HeroUI or Grammar variable itself (owner: `@starci/grammar src/common/brand.ts`,
`BrandTheme.tsx`, `brand.css`). Any colour is accepted; `deriveBrandAccent` derives, per mode, the fill, its text (`#ffffff` or the near-black ink,
the higher contrast), its hover, a line colour at 3:1 on the ground (focus ring, tab underline), the soft pair with words at 4.5:1 and the
dot. A null pick writes nothing, so the app's own accent stays the default of every unbranded tenant. A server validates only that the value
is a hex (`isBrandHex` is the rule's statement; a server repeats the regex, never imports the Grammar).
