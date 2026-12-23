# Color swatch and color picker

Contract: [ColorSwatch](../../grammars/contract.md#colorswatch), ColorPicker (role `color-picker` of contract.yaml). Vendor:
[ColorSwatch](https://heroui.com/en/docs/react/components/color-swatch), HeroUI v3's ColorPicker, ColorField, ColorArea, ColorSlider and
ColorSwatchPicker.

## Job
Preview one actual color value as content, with an accessible name; or let a person pick one (`ColorPicker`).

## Choose

Choice `color-swatch.choose.role`: what the color means.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| value | a palette, material sample or color specification reports an actual value | `ColorSwatch` with the data `color` and an accessible `label`, beside visible name and value copy | the preview reports the actual value; the words remain available without color perception |
| state | color communicates an operational outcome or category | the existing `Badge`, `StatusDot` or state carrier with its semantic tone | status keeps words and a non-color cue |
| pick | a person chooses a colour (a tenant's brand accent, a label colour) | `ColorPicker`: one 40 field, the swatch button at its start and the hex as editable text; the swatch opens the vendor's colour area, hue slider and the app's `presets` | the value is any `#RRGGBB`; `onValueChange` hands canonical capitals |

Choice `color-swatch.choose.specimen`: how a brand kit presents an approved specimen or an example slot. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| specimen | an approved logo lockup (`kind: "artwork"`) or typography sample with diacritics (`kind: "type"`) | `SpecimenCard` (`kind: "artwork"` with `artwork`, `label`, `artworkInk`, `caption` \| `kind: "type"` with `glyph`, `sample`, `marks`, `label`; `isLoading`) | type: discriminated `kind` union (`NoChildren`) |
| placeholder | an explicitly tagged example slot showing where a customer mark or story format will sit | `PlaceholderSlot` (`kind: "mark"` with `label`, `tag` \| `kind: "card"` with `tag`, `eyebrow`, `meta`, `headline`, `summary`, `footnote`; `isLoading`) | type: discriminated `kind` union (`NoChildren`) |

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
