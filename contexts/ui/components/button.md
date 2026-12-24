# Button and IconButton

Contract: [Button variant](../../grammar/token/button-variant.yaml), [Button](../../grammar/contract.md#button). Vendor: [Button](../../grammar/heroui.md#button). How the looks are drawn: [core](../../grammar/core/look.md#button), [offset-pop](../../grammar/offset-pop/look.md#button).

## Job
Carry one action: a command (changes state) or a destination (goes to an address, `href`). One button, one effect (ACTION-1).

## Choose

Which component: [pick/act/button.role](../pick/act/button.role.yaml) `button.choose.role`.

What its rows leave to this page:
- **A brand image that leads somewhere** (`media-destination`): the Image owns the target's dimensions, the required `label` names the destination.
- **Suggestions** (`suggest`): one pattern, a `Cluster gap="inline"` with a `label` of `border` `Button`s. `TagGroup`, `Badge`, a HeroUI `Chip` and a row of `Link`s are never suggestions.
- **A file** (`file`): a drop area is [upload](upload.md).

Choice `button.choose.variant`: which of the FOUR looks the action takes, on a Button and an IconButton alike. The first row that applies wins; the label word never decides ("Cancel offer" is destructive, a "Cancel" that changes nothing is `border`),
nor where the button sits.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| danger | the press is destructive or irreversible: cancel an order, delete, disconnect, stop for good (the entry that opens the confirmation and the confirming press alike). It is always confirmed and never the filled primary | `variant="danger"` | judgement |
| primary | the ONE main forward action of its region (a page head, a card, a review sheet): the next step of its one decision. None when the region has no clear main action | `variant="primary"` | `DNA-COMMON-ONE-PRIMARY-PER-REGION`, `DNA-COMMON-ONE-ACCENT-FILL`; lint `single-commit-per-render`, `no-commit-in-collection-item` |
| link | ONLY a button in a TIGHT spot: a per-row or per-cell action repeated down a list or table (a row "...", a table cell's actions), an action inside a narrow frame head (the explorer head, a side panel's tab strip, a pane head), an action inside another control (attach, mic in an input or the composer), one of several same-kind icon actions side by side. Never a page header action, a dialog or form footer, an empty state's call to action, or a single row action a person must take now ("Sửa" on a broken account): those are `border` or `primary` | `variant="link"` (`RowMore` and `SidePanel` draw it themselves) | lint `starci-grammar/link-placement` (warn) |
| border | every secondary action: opening another view, cancel, close, back, a retry, a negative outcome of the decision ("Not won", "Decline"), the other option beside the primary, a command outside the decision, any per-item command, a section head action, a suggestion | `variant="border"` or no `variant` | judgement |

When a region or the view (a page, or the open modal; CTA-1, ACCENT-6) has a second candidate for the primary, it falls to `border`; peers of equal consequence get no primary at all. A text destination is a `Link`, never a Button (CTA-2).

`tone` (`accent`, `info`, `success`, `warning`) is the colour of a `primary`, never a look of its own. An `Alert`'s buttons do not use it: they take the look the banner gives them ([toast-alert](toast-alert.md) "Buttons in a banner").
`ground="accent"` or `"inverse"` says the button stands on a band that is not the page's ground, so it keeps its rank there without a class; never together with `tone`.

Choice `button.choose.width`: content, fill, fill-narrow or wrap.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| fill | the button is a form submit, the action of an auth panel, or the only action of a phone action bar (a single-column band at a narrow width, a pinned action bar) | `width="fill"` | candidate: a fill button's row holds no other control |
| fill-narrow | the button is a primary submit that hugs its label on a desktop form and fills the width on a phone (a booking card, a public form) | `width="fill-narrow"` | judgement |
| wrap | the label is not the app's own short copy and may be longer than its container: a suggestion or a quick reply carrying an agent's or a customer's sentence | `width="wrap"`. Never `fill` to stop a long one spilling: `fill` stretches the short ones too. Replies a card offers are `message-bubble.choose.suggestions` | story `Navigation & Data/Chat surfaces` `ChatPane` |
| content | every other place, and always a page or pane command (R352 refuses `width="fill"` in `Page` `header.actions` and in `labelEnd`) | omit `width`; the label is one line and never breaks, so keep it short | judgement |

Choice `button.choose.glyph`: what a button's glyph says. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| leads | the press goes somewhere: a page, a tab, a next step (any look) | `endArrow`. Never a typed arrow in the label, never an arrow icon through `endContent` | lint `starci-grammar/button-arrow` |
| does | the press does something (add, upload, send, download) AND the button is the primary | `startGlyph` naming the action (`plus`, `upload`, `send`, ...) | type: `startGlyph` / `startContent` need `variant="primary"` |
| brand | the press signs in with an identity provider (Google, GitHub) | `SocialSignIn` below, which sets `startBrand` | type |
| text-only | the button is not the primary: `border`, `danger`, a suggestion, a row or tile action | no glyph: the label alone. `IconButton` (icon only, named by its label) is unaffected | type |
| both | the button would carry both an arrow and a glyph | neither pair is written: the start says what the action is, the end says where it goes, and one button says one | type: the pair does not compile; lint `starci-grammar/button-arrow` (message `both`) |
| plain | neither is true | no glyph | judgement |

The same words apply to an `EmptyNotice` action (`actionEndArrow`) and to a row or tile `ItemAction` (`endArrow`).

**No typed arrows or marks, anywhere.** No arrow, check or cross character (→ ↗ ↻ ➜ ✓ ✕, or ASCII `->`) appears in any rendered text: a label, a title, a description, a row, a chip, a toast. A direction is `Button endArrow`, `Link`'s own arrow or
the Grammar arrow or chevron icon; a check or a cross is the outline icon. Lint `starci-grammar/no-typed-arrow` (`FE_NO_TYPED_ARROW`) holds the list of characters; `starci-grammar/button-arrow` also refuses a `›` or `»` in a Button's label.

Choice `button.choose.link`: how a destination written inside text looks. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| row-title | the row or its chevron already opens the destination | no link: the row is the one pressable and its title is plain text (a second target on the same row is a second tab stop for the same place) | lint `starci-grammar/row-title-link` |
| inline | a destination inside a sentence or a description | `Link` | judgement |
| external | the destination leaves the product | `Link` with its external `href`; the grammar marks it | judgement |

## Size
There is nothing to choose but one case: `lg` for a landing hero's call to action. Every other Button and IconButton is the one control size ([scale](../scale.md) `scale.choose.step`; lint `starci-grammar/one-control-size`), and size is never emphasis.

## Waiting and refused
- `pending` while the work this control accepted runs; never replace it with disabled (CTA-3).
- A disabled button takes its `disabledReason` ([button.disabled-reason](../../grammar/rule/act/button.disabled-reason.yaml)). A page whose reader must see why its primary waits before pointing at it says so in its own content (the field's error or description, an `Alert`).
- A disabled primary never stands in for an empty state (CTA-5).

## Sign in with a provider (`SocialSignIn`)
The one block every app uses to sign in with an identity provider: the `providers` in the order they stand, the `dividerLabel` ("hoặc") that leads to the credential form below it, and `pendingId` with a `pendingLabel` that names the provider while one runs.
Every word comes from the app. Story `Controls/Social sign-in (0.64.30)`.

## Send a link to a service (`ShareTargets`)
The row of places a link can be sent to. Each target has its mark (`logo`, the app's own logo of the service, or `source`, a glyph) and what a press does: `href` (a real link, opened in a new tab) or `onPress` (a command of the page, such as the
system's share sheet). It stands above the `CopyField` that holds the address. An app never builds the row from `IconTile`, `IconButton` and `Text`. Story `Controls/Share targets (0.64.125)`.

## App bar custom buttons (TOPBAR-CUSTOM-BUTTONS)
`TopBar customButtons` are the app's own icon buttons (a bell, a help) before the bar's fixed cluster, whose order never changes; never a hand-built button beside it. `badge` is set only when work is waiting. An app writes no variant for an icon
action in a header bar: the bar draws it. On a phone only the first stays in the bar; append the entries `useTopBarOverflowEntries()` returns to the account menu. Story `Surfaces/Top bar custom buttons`.

## Rules
CTA-1..6, ACTION-1..3, ACCENT-6. Lint: `starci-grammar/button-arrow`, `starci-grammar/no-typed-arrow`, `starci-grammar/row-title-link`, `starci-fe/single-commit-per-render`, `no-commit-in-collection-item`, `control-height`.
Proof: TASTE-5, TASTE-11, UX-4, UX-10, A11Y-2.
