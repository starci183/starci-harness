# A fold states its answer, stops at two levels and hides nothing that is wrong

Law module: `fold-shape.ts`. Finding code: `FE_FOLD_SHAPE`. Knowledge: `contexts/ui/composition.md#layout-7-show-the-decision-fold-the-rest` (`contexts/ui/composition.md`, LAYOUT-7 "Show the decision, fold the rest").

Every rule below is an error in `grammarConfig`; none can be switched off or suppressed inline. There is no allowlist and no option.

## `starci-grammar/fold-shape`

| Message | Refused | Allowed |
| --- | --- | --- |
| `summary` | A Grammar `Accordion` item with no `summary`, or one that is `null`, `undefined`, `false` or `""` in every branch | A FAQ, which says so: `<Accordion kind="faq">` (a static string). Nothing else exempts an item, a title ending in `?` included |
| `faq` | An item of a `kind="faq"` Accordion whose static `title` does not end in `?` | A title the source does not spell (data, a translation) |
| `level` | An `Accordion` inside an Accordion item's `content`; an `Accordion`, `Dialog` or `Drawer` inside `Dialog` content (children, `description`, `footer`); a `Disclosure` inside a `Disclosure`; a second `Disclosure` in one item, `Dialog` or `Drawer` | One `Disclosure` inside an item, a `Dialog` or a `Drawer`; one `Accordion` inside a `Drawer` (a detail drawer stands for a page); an `AlertDialog` anywhere |
| `hidden` | An `Alert` with `tone="negative"` (danger) or `tone="cautionary"` (warning) inside an Accordion item's `content` or a `Disclosure` `body` | An alert in a `Dialog` or `Drawer`; the answer to an action of the folded content (below) |
| `trigger` | An item `title` or `Disclosure` `title` that is only "Xem thêm", "Chi tiết", "Khác", "Thêm", "More", "Details", "Other", "See more" or "Show more" (trimmed, any case) | Any title that names the thing ("Chi tiết kỹ thuật") |

### A single Disclosure

A second `Disclosure` is reported only when the source shows that both are always drawn: written as JSX in the same item `content` or in the children of the same `Dialog` or `Drawer`, through elements and fragments only. One behind a condition, a `.map`, a const or a component is not reported.

### The alert that answers an action

An error of a form that lives inside the fold is raised where the reader acted. It is allowed when both hold:

1. its render is guarded: it stands under `&&`, `||`, `??`, a `? :` branch, or a `return` behind (or after) a condition; and
2. the same folded content holds a form control or a `Form` (`Input`, `Select`, `Textarea`, `Switch`, `Checkbox`, a native `form` or `input`, and the like; `CopyField` is read-only and does not count).

An alert that is always drawn, or a guarded one in content with no form, is refused. A form inside an imported component is not seen, so such an alert is refused too: keep the alert and its form in one place.

### What it reads

The JSX of the file, and one step through a same-file `const`, component or helper; `.map`, `.filter`, `useMemo`, conditions and array spreads. It never reports what it cannot see: imported components and data, props and parameters, hook results, `let`, items pushed into an array, a title or tone that is not a literal, an accordion whose `kind` is not spelled (a `kind={x}` or an opaque spread), and an item whose object spread may bring the `summary`. It does not judge the other rows of LAYOUT-7 (what belongs in the first view, the four-region budget, settings rows).

**Invalid**

```tsx
<Accordion label="Hồ sơ" items={[{ id: "quote", title: "Báo giá", content: <Alert tone="cautionary" title="Chờ duyệt" /> }]} />
<Dialog title="Sửa"><Accordion label="Thêm" items={items} /></Dialog>
<Disclosure title="Chi tiết" body={body} />
```

**Valid**

```tsx
<Alert tone="cautionary" title="Chờ duyệt báo giá" action={{ label: "Duyệt", onAction: approve }} />
<Accordion label="Hồ sơ" items={[{ id: "history", title: "Lịch sử", summary: "5 mốc, mới nhất 10:12", content: <History /> }]} />
<Accordion kind="faq" label="FAQ" items={[{ id: "price", title: "Giá tính thế nào?", content: answer }]} />
<Disclosure title="Đổi tên" body={<Form>{error && <Alert tone="negative" title={error} />}<Input label="Tên" /></Form>} />
```

Rule ownership: [FE-RULE-OWNERSHIP](../../../contexts/code/fe/README.md#the-placement-test-fe-rule-ownership).
