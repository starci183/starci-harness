# Button variant: the one primary (`contexts/ui/structure/action/primary-count.yaml`)

Owner: contexts/ui/structure/action/primary-count.yaml

A Grammar `Button` takes its `variant` from `contexts/grammar/token/button-variant.yaml`. A `Button` or `IconButton` with `variant="primary"` marks the main action of its view. There is no intent, step, ghost, tertiary, secondary or soft-danger look. These laws apply to every Grammar family in both app editions; aliases and namespace imports retain the same obligations.

| Rule | Finding code | Required behavior |
| --- | --- | --- |
| `starci-fe/single-commit-per-render` | `FE_SINGLE_COMMIT_PER_RENDER` | Render at most one `variant="primary"` per active view. A `Dialog`, `AlertDialog` or `Drawer` has its own action while open. Its `trigger` belongs to the view that opens it. Different return paths, opposite conditional arms and opposite guards are mutually exclusive. |
| `starci-fe/no-commit-in-collection-item` | `FE_NO_COMMIT_IN_COLLECTION_ITEM` | An item's command is `border` (the default). A `.map` callback or explicit Grammar collection item context cannot expose a primary, except the one lead item of a `.map` (`contexts/ui/structure/action/primary-in-item.yaml` below). |

```tsx
<AlertDialog>
  <Button>Cancel</Button>
  <Button variant="danger">Delete record</Button>
</AlertDialog>
```

## `contexts/ui/structure/action/primary-in-item.yaml` The lead item

The law exists so a collection never shows a primary in every item (N solid buttons, no main action). A set of peers may still
recommend ONE of them (the lead path, the popular plan: `SurfaceCard emphasis="accent"`), and that one item may carry the view's
one primary, provided the guard that chooses `primary` provably picks one item. The rule accepts a primary inside a `.map`
callback only when every way to it (the `variant` value's conditional arms, and the `cond ? x : y`, `cond && x` and `if` arms
around the Button) holds one of:

- the callback's index equal to a value that does not read the item (`index === 1`, `index === actions.length - 1`);
- the item's React `key` expression equal to such a value (`key={path.number}` and `path.number === lead`): keys are unique among
  siblings, so one item at most matches.

A flag every item may carry (`row.isLead`), all-but-one (`index === 0 ? "border" : "primary"`), a value read from the item or
derived inside the callback, an `||` of guards, a Grammar item (`ListRow`, `ListBox.Item`, `GridList.Item`, `Table.Row`) and a
`DataTable` `renderCell` stay refused. `single-commit-per-render` still counts the lead's primary against every other primary of
the render. Pick the lead once, outside the items:

```tsx
const lead = paths.find((path) => path.isLead === true)?.number
return paths.map((path) => (
  <SurfaceCard key={path.number} {...(path.number === lead ? { emphasis: "accent" as const } : {})}>
    <Button variant={path.number === lead ? "primary" : "border"} href={path.cta.href}>{path.cta.label}</Button>
  </SurfaceCard>
))
```
