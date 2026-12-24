# Dialog, AlertDialog and Drawer

Contract: [Dialog and Drawer](../../grammar/contract.md#dialog). Vendor: [Modal, AlertDialog, Drawer](../../grammar/heroui.md#modal). How a layer is drawn: [core](../../grammar/core/look.md#layers), [offset-pop](../../grammar/offset-pop/look.md#layers).

## Job
Hold a task that sits above the page. While open, the overlay is the view: the page behind is inert, and the overlay has its own one commit (CTA-1).

## Choose

Which component: [pick/act/dialog-drawer.role](../pick/act/dialog-drawer.role.yaml) `dialog-drawer.choose.role`. The app's places on a phone are [pick/go/bottom-nav.compact](../pick/go/bottom-nav.compact.yaml) `bottom-nav.choose.compact`; one search of the whole app is `command-palette.choose.search` there.

**How many fields** (LAYOUT-7): a `Dialog` up to five, a `Drawer` for more, a page for a large form.

Choice `dialog-drawer.choose.popover`: the `size` of a `Popover`. An app sets no width of its own; a panel that needs more than `lg` is a `Drawer` or a `Dialog`.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| note | a short note, a small action menu | `sm` | judgement |
| rows | a list of rows (a notification list) | `md` (the default) | judgement |
| wide | a list of wide rows or a small form | `lg` | judgement |

## Use
- **The body** is flat sections, an object card the only card in it: a list of rows is a `Section kind="list"` (BOUNDARY-7), a table the flat `DataTable` of `list-table.choose.role:table`. Fields stay one column.
- **The footer is the decision**, also when the body holds a form: the form carries an `id` and the footer's commit is a `Button` with `type="submit"` and `form` naming it. A footer with a command at its far start is one `Cluster justify="between"`.
- **An `AlertDialog`** has a cancel and a `danger` confirm that names the act, and no `primary` (CTA-4).
- **A body that runs edge to edge** (a chat well, a list that owns its rows) takes `bodyInset="none"` on a `Drawer`.
- **Scrolling** is the sheet's own: an app element with `overflow-y-auto` is refused by lint `no-raw-scroll`; use the Grammar scroller or `PaneSection scroll` (OVERFLOW-6).
- **Batch options** live in one closed disclosure below the main task (LAYOUT-1).
- **A layer over a layer** (a confirmation opened inside a drawer) needs no `z-index`: the one opened last is on top.
- **A picture of a dialog** (a demo frame, a reel, a design board) is `presentation="inline"`, never a panel rebuilt from Grammar classes. The app places the box.
- **`Spotlight`** wraps the target; `shape` follows its corners. An app never draws it with outline utilities. Story `Navigation & Data/Spotlight`.

## Rules
CTA-1, CTA-4, CTA-5, LAYOUT-1, LAYOUT-7, RESPONSIVE-1, FIELD-3, BOUNDARY-7. Lint: `starci-grammar/surface-in-surface`. Proof: FOCUS-3, UX-2, UX-6.
Stories `Overlays/Popover width (0.45.1)`, `Overlays/Popover sheet and the palette on a phone (0.48.0)`.
