# HeroUI: what it ships and why

HeroUI v3 is a set of compound components over React Aria: each component is a root plus named parts, the
behaviour and accessibility come from React Aria, and the paint is vendor CSS that reads semantic variables
(`--accent`, `--surface`, `--default`, `--field-*`, `--radius`, `--shadow-surface`). That split is why a grammar
can re-skin by binding variables without touching anatomy. Exact classes and values are in the generated
reference ([below](#the-vendor-reference-is-generated-not-kept-here)); sizes below were read at the
pinned version and explain the reasoning, not replace the reference.

Four ideas recur across the families, and most variants are one of them:

1. **Emphasis ladder.** Variants rank how loudly a thing asks for attention: a filled accent, a neutral fill
   with accent text, a neutral fill, a border, nothing. Button, Chip and Badge use it.
2. **Tone x emphasis.** Status components separate which fact (`color`/`status`: default, accent, success,
   warning, danger) from how loud (`variant`). A soft emphasis puts the tone in the text over a tint.
3. **Surface ladder.** `surface.css` defines default, secondary, tertiary and transparent surfaces, shared by
   Card, Accordion, Alert, Popover, Modal, Drawer, Dropdown, Select and the pickers. A variant there is a level,
   not an emphasis.
4. **Secondary means inside a surface.** Fields, Tabs and Table each ship a `secondary` look meant for content
   that already sits on a surface, where the primary look (a white fill, a tray) would vanish or double up.

States are data attributes on the root (`data-hovered`, `data-pressed`, `data-focus-visible`, `data-disabled`,
`data-pending`), hover applies only where the device can hover, and focus is drawn only for keyboard focus.

What a Grammar keeps of HeroUI is judged in one of two modes, declared per grammar. **Strict** (Core) keeps
HeroUI's paint and arrangement and changes tokens only; every other deviation is a declared override in
[wrappers.yaml](wrappers.yaml). **Custom** (Offset Pop) may re-skin and re-arrange inside its own scope. Both
modes keep every vendor component's parts, required parts, embedded components, roles, keyboard, focus management,
props, closed values and defaults. Common's wrappers and sheets are judged strict for every grammar, so a size or
layout deviation all grammars share is a declared override. Arrangement (indicator side, separators, icon size,
density) is declared in each grammar's DNA defaults, never inferred from CSS. Every family holds the size steps
`sm`, `md` and `lg` at every breakpoint. In each section below, **Keep** is what every grammar keeps of that
family, and *may change* what a custom grammar typically re-skins.

## Button

Root only (no parts); it embeds a Spinner for `isPending`. Variants `primary`, `secondary`, `tertiary`,
`outline`, `ghost`, `danger`, `danger-soft`; sizes `sm`, `md`, `lg`; `isIconOnly`, `fullWidth`; default `md`
`primary`. The variants are the emphasis ladder plus the danger pair: primary is the accent fill with its
foreground, secondary a neutral `--default` fill with accent-soft text, tertiary the neutral fill with neutral
text, outline a border with no fill, ghost nothing until hover, danger and danger-soft the solid and soft
destructive. Pressing scales the button slightly, less for larger buttons. Sizes are touch-first: each steps down
4px from the `md` breakpoint. Icon-only is the same square at the size, the glyph one step smaller at `sm`. The
corner is `rounded-3xl`, three times `--radius`, so with a mid-size radius every Button is a pill.

House: a Grammar Button takes one of four looks, `variant` primary, border, danger or link, which the grammar draws with the vendor's `primary`, `outline`, `danger` and `ghost` (no secondary, tertiary or danger-soft); sizes are held at every breakpoint; `href`
renders the vendor Link with button paint ([contract](contract.md#roles)).

**Keep:**

- button: variant names and the emphasis ladder, sizes md lg, isIconOnly square, embedded Spinner for pending, pressed and focus-visible states; *may change*: fill, border, shadow, font weight, press transform.
- toggle-button: variants default ghost, the Button size scale, selected state; *may change*: selected paint.
- close-button: accessible name; *may change*: paint.
- link: anchor semantics; *may change*: colour, underline.

## ColorSwatch

ColorSwatch previews an actual color value, including transparency, and gives it a color name for assistive technology.
Its `color` is reported content rather than a semantic theme tone. Grammar keeps that vendor preview and uses one
small square role; visible name and value copy stay with the app's content.

**Keep:**

- color-swatch: actual color value, transparency checkerboard, accessible color name.
- color-picker: ColorField plus popover dialog, focus trap and return; *may change*: popover edge.
- color-field: hex parsing, commit on enter and blur, accessible name; *may change*: field box paint.
- color-area: two-channel keyboard stepping, localized channel names.
- color-slider: hue channel, keyboard stepping, localized channel name.
- color-swatch-picker: listbox semantics, selected state, accessible color names.

## ButtonGroup

ButtonGroup is Root plus Separator with `orientation` and `fullWidth`; its root borrows the Button `size` and `variant`
props through the vendor context. Grammar borrows that native size type and forwards the resolved step to each member.
Its arrangement makes several buttons read as one object: no gap, inner corners squared, outline
borders collapsed between neighbours, the press scale turned off (a scaling button would break the joined edge),
the focused button raised above its neighbours, a short faint separator. House: an action group is only for peers
of one intent.

**Keep:**

- button-group: joined arrangement, separator part, no press scale inside a group, focused button raised; *may change*: separator paint, outer edge.

## ToggleButtonGroup

ToggleButtonGroup is the ButtonGroup arrangement
for toggles plus `isDetached`; ToggleButton repeats the Button size scale with variants `default` and `ghost`.

**Keep:**

- toggle-button-group: joined arrangement, isDetached, radio-like single selection; *may change*: track and segment paint.

## Tabs

Parts Root, ListContainer, List, Tab, Indicator (required), Separator, Panel; variants `primary`, `secondary`;
`align`; no size prop. `primary` is a segmented pill: the list container is a soft `--default` track, the
selected tab sits on a full-size indicator segment with the surface shadow that slides between tabs, and
separators fade beside the selection. `secondary` is an underline bar: no track, a bottom border, a thin accent
indicator, the selected label in the foreground colour. The tab is 32px and the track pads it to a 40px bar, the
height of an `md` button on touch: tabs align with controls without a size prop. House: names are kept one to one
and the look comes from context.

**Keep:**

- tabs: variant names primary=pill secondary=underline, required Indicator, panels owned by tabs, keyboard roving; *may change*: track, indicator and label paint.

## Chip

Chip is Root plus Label on the two status axes: `color` default, accent, success, warning, danger, and `variant`
primary (solid tone), secondary (neutral fill, toned text; the default), soft (tone tint, soft text), tertiary
(transparent). Sizes `sm`, `md`, `lg` run about 20 to 28px: chips live below the control scale because they label,
they are not targets. Badge is the same tone x emphasis (primary, secondary, soft) placed on an Anchor at a corner.
Tag is the interactive sibling inside a TagGroup, with a required RemoveButton and grid roles, variants `default`
and `surface`. House: the Badge and the StatusDot with text are the soft chip; picking among peers is a TagGroup.

**Keep:**

- chip: tone x emphasis axes, sizes below the control scale; *may change*: tone paint.
- badge: anchor placement, tone x emphasis; *may change*: tone paint, outline.
- tag-group: grid roles, required RemoveButton on removable tags, selection modes; *may change*: tag paint, selected paint.
- tag: variants default surface; *may change*: paint.

## Input

TextField is the field frame (Label, the control, Description, FieldError); InputGroup adds Prefix and Suffix and
squares the input's inner corners beside them. Variants `primary` and `secondary` only, and no size prop.
`primary` is a field on the page: `--field-background` with `--field-shadow`. `secondary` is a field inside a
surface: the neutral `--default` fill and no shadow, because a white field on a white card disappears. Text is
16px on touch and 14px above, since a smaller focused input makes iOS zoom. Every single-line field family
(InputGroup, Select trigger, Search, Number, Date and Time fields) is 36px, one step under a button. House: fields
are 40px so a field and its submit align, and a field is always `primary`, in a surface as on the page: one look, its edge
set by the theme's field tokens; the grammar never draws `secondary`.

**Keep:**

- textfield: frame: Label, control, Description, FieldError, label is the accessible name.
- input: variants primary (on the canvas) and secondary (inside a surface), 16px text on touch; *may change*: fill, border, focus treatment, corner as the surface role (field-radius reads --grammar-radius-surface).
- input-group: Prefix and Suffix parts, inner corners squared beside them; *may change*: fill, border.
- textarea: the field frame; *may change*: fill, border.
- search-field: clear button, field frame; *may change*: fill, border.
- number-field: increment and decrement buttons, field frame; *may change*: fill, border.
- date-field: segments, field frame; *may change*: fill, border.
- time-field: segments, field frame; *may change*: fill, border.
- input-otp: one slot per character; *may change*: slot paint.
- form: validation errors by field name.
- fieldset: legend semantics; *may change*: paint.

## Select

Select is Trigger, Value, Indicator, ClearButton and Popover (Trigger and Popover required), embedding ListBox,
Label and Description; variants as fields. ComboBox replaces the trigger with an InputGroup. Options are ListBox
items, `min-h-9` rows with a gap and a soft corner: the same 36px row as a menu item, so every list of choices
reads alike. House: the indicator and the option check sit at the end.

**Keep:**

- select: required Trigger and Popover, Value, Indicator, embedded ListBox Label Description; *may change*: trigger paint, popover edge, indicator side.
- combo-box: InputGroup trigger, required Popover, embedded ListBox; *may change*: popover edge.
- list-box: Item ItemIndicator Section, variants default danger, row height equal to the menu item; *may change*: row state paint, indicator side.
- date-picker: DateField plus popover Calendar; *may change*: popover edge.
- date-range-picker: two DateFields plus RangeCalendar; *may change*: popover edge.
- calendar: grid roles, selected and today states; *may change*: cell paint.

## Card

Root, Header, Title, Description, Content, Footer. The variant is a surface level (`default`, `secondary`,
`tertiary`, `transparent`), not an emphasis; padding, a small gap and the surface shadow; the corner is capped so
large radii do not balloon. No size. House: the card has one depth, raised by its shadow on the page with a 1px separator border, and a surface nested in a card keeps the border and drops the shadow, and a zoned card divides by the seams its shell draws.

**Keep:**

- card: Header Title Description Content Footer, surface-level variants; *may change*: fill, edge, radius, shadow.
- accordion: Item Heading Trigger Indicator Panel Body, heading semantics; *may change*: surface paint, indicator.
- disclosure: trigger and panel, expanded state; *may change*: paint.

## Modal

One anatomy: Trigger, Backdrop, Container, Dialog, Header, Heading, Icon, Body, Footer, CloseTrigger, with Trigger,
Dialog, Heading and CloseTrigger required: an overlay must be named and closable. The variant is the backdrop
(`opaque`, `blur`, `transparent`), not the dialog's paint. Modal size is a maximum width (`xs` to `lg`) plus
`cover` (fills its container) and `full` (edge to edge, no corner or shadow); `scroll` inside or outside.
AlertDialog adds `status` (default danger) and has no `full`. Drawer replaces size with `placement` (bottom by
default, or top, left, right) and adds a Handle with a grab bar. The rhythm is fixed: padded dialog, a small step
from header to body, a larger one to the footer, footer actions at the end with a small gap. Popover is Trigger,
Content, Dialog, Heading and an optional Arrow, on the surface ladder. House: Dialog and Drawer delegate Trigger
and CloseTrigger to the caller; overlays portal into the grammar root.

**Keep:**

- modal: required Trigger Dialog Heading CloseTrigger, backdrop variants, size as max width, scroll modes, focus trap and restore, Escape; *may change*: dialog surface, backdrop paint.
- alert-dialog: the modal anatomy, status, no full size; *may change*: dialog surface, backdrop paint.
- drawer: the modal anatomy plus Handle, placement from an edge; *may change*: surface, shadow direction, handle bar paint.
- popover: Trigger Content Dialog, optional Arrow, placement; *may change*: surface, edge.
- tooltip: Trigger Content, describes its trigger; *may change*: surface.

## Dropdown

Trigger, Popover, Menu, Section, Item, ItemIndicator, SubmenuTrigger, SubmenuIndicator; embeds Label,
Description and Separator. No variant at the root; danger is per item. Items are 36px rows with the indicator at
the start; roles menu, menuitem, menuitemcheckbox, menuitemradio. A Section carries the vendor's separator, so a
wrapper that renders sections without it breaks parity. House: the selection mark at the start, the submenu mark
at the end, 20px leading glyphs, separators between sections.

**Keep:**

- dropdown: menu roles, Section with embedded Separator, per-item danger, submenu parts; *may change*: item paint, indicator side, leading glyph size.

## Table

Table has fourteen parts (ScrollContainer, Content, Header, Column, SortableColumnHeader, ColumnResizer, Body, Row,
Cell, Footer, LoadMore and more), with Content, Column, Row, Cell and ColumnResizer required. `primary` sits the
table in a secondary-surface tray; `secondary` drops the tray, tints the header and divides rows with faint lines:
the "inside a surface" idea again. Density is fixed: small muted column labels, roomier cells. ListBox is Item,
ItemIndicator and Section, variants `default` and `danger`. House: DataTable wraps Table with a selection
checkbox and delegates the resizer.

**Keep:**

- table: required Content Column Row Cell ColumnResizer, variants primary (tray) and secondary (inside a surface), sortable header semantics; *may change*: tray, header and row paint.
- pagination: Previous Next Item Link Ellipsis, current page semantics, sizes; *may change*: current paint.
- breadcrumbs: current page semantics; *may change*: separator, paint.

## Alert

Alert is Indicator, Content, Title, Description with only `status` (default, accent, success, warning, danger)
and one paint for every status: the surface with its shadow, the tone only on the indicator glyph and the title.
A status is information about the content, not a new surface. HeroUI's Toast is not used: the grammar's Toast is
its own queue (timeouts, persistence for actions and errors, pause on hover and focus) rendering this Alert and a
Spinner.

**Keep:**

- alert: Indicator Content Title Description, status only, tone on indicator and title; *may change*: surface, tone paint.

## Avatar

Image and Fallback parts, `color` on the tone axis, `variant` default or soft, sizes `sm`, `md`, `lg` at 32, 40,
48px: the only vendor family already on an 8px ladder, which is why the house control ramp copies it.
AvatarGroup stacks members with a count. House: the fallback is generated initials coloured by a stable seed, a
bar avatar is `control` size, and a group identity is one composite at one size.

**Keep:**

- avatar: Image and Fallback, sizes sm md lg; *may change*: ring, fallback paint.
- avatar-group: members and count; *may change*: ring.

## Small members

Spinner `sm` to `xl`, 16 to 40px; the vendor's CloseButton and Kbd 24px (the grammar wraps no CloseButton: a dismiss is a border `IconButton`, which draws the close glyph by default); Checkbox control 16px; Pagination links one step under Button; ProgressBar and Meter tracks thin; Label small, Description
and errors extra small and muted.

**Keep:**

- checkbox: control and label, indeterminate; *may change*: checked paint.
- radio-group: radio roles, group label; *may change*: checked paint.
- radio: control and label; *may change*: checked paint.
- switch: Control Thumb Content Icon, sizes; *may change*: track and thumb paint.
- slider: track, fill, thumb, value semantics; *may change*: paint.
- spinner: sizes sm md lg xl, colours.
- skeleton: shape follows the content it stands for; *may change*: paint.
- progress-bar: value semantics and label; *may change*: track and fill paint.
- progress-circle: value semantics and label; *may change*: paint.
- meter: value semantics and label; *may change*: track and fill paint.
- separator: orientation, decorative role; *may change*: colour, thickness.
- kbd: keyboard semantics; *may change*: paint.
- scroll-shadow: orientation, edge fade.
- typography: heading levels; *may change*: font family, display weight.

## How sizes align

| Family | sm | md (default) | lg | Size prop | Note |
|---|---|---|---|---|---|
| Button, ToggleButton, icon-only | 36, 32 from `md:` | 40, 36 from `md:` | 44, 40 from `md:` | yes | steps down on desktop |
| Pagination link | 32 | 36 | 40 | yes | one step under Button |
| Tabs bar | | 40 | | no | 32px tab plus the track padding |
| Single-line fields | | 36 | | no | |
| Menu and ListBox row | | at least 36 | | no | |
| Avatar | 32 | 40 | 48 | yes | already an 8px ladder |
| Chip, Badge, Tag | about 20 | about 24 | about 28 | yes | labels, below the controls |
| Spinner | 16 | 24 | 32 (xl 40) | yes | glyph scale |

The vendor clusters controls at 36 to 40px with a 4px step and a desktop step-down, and keeps labels and glyphs
on smaller scales; only Avatar is on an 8px 32/40/48 ladder, which is the one the house ramp adopts
([contract](contract.md#the-shared-scale)).

## The vendor reference is generated, not kept here

Exact vendor facts (parts, data slots, classes, defaults, closed values, every CSS rule and the paint families it
decides, the ARIA roles per part) are measured from the installed packages, never written by hand and never
committed to knowledge. The contract between the generator and its readers:

- **Input**: the installed `@heroui/react` and `@heroui/styles` at the pinned version, plus `aria-query` for roles.
- **Output**: an untracked cache keyed by version, `vendor/heroui@<version>/` under the build cache of the
  package that runs the parity gate: one file per component (anatomy, variants, parts with their paint
  families), one file per vendor CSS file (each shared sheet once, referenced by the components that load it),
  and one roles file.
- **Freshness**: a cache whose version differs from the pin is rebuilt before any judge reads it; nothing reads a
  stale cache.
- **Completeness**: class discovery resolves `tailwind-variants` slot tables (`buttonVariants` and its siblings),
  so a part whose classes come from a variant table is measured. A part measured with no paint is a generator
  defect, not a pass: zero findings on the most-used component is suspicious.
- **Coverage**: the reference covers every vendor component, wrapped or not, so "may a grammar use X" is answerable.

The parity judge reads the cache, [wrappers.yaml](wrappers.yaml) and each grammar's DNA `vendor.parity`. Its
findings: `role` (a role the vendor ships is hand-rolled), `anatomy` (a part dropped or added), `undeclared` (a
HeroUI import missing from wrappers), and for strict paint `slot`, `style`, `default` and `stale` (an override
with no matching deviation).
