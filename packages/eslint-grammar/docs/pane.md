# A pane grid holds panes

Law module: `surface/pane.ts`. Catalogue: `fe-pane-grid` FE_PANE_GRID_CHILD_NOT_PANE, FE_PANE_GRID_FRAME.

`PaneGrid` places each child by the `area` of a `Pane` element and drops the rest. A tabbed app page mounts its grid as
`Page chrome="panes"`, flush under the tab line; a grid in a card or a viewport-fill wrapper re-decides the frame and the
bottom edge that chrome owns.

Every rule below is an error in `grammarConfig`; none can be switched off or suppressed inline. They apply to product
source (the route, feature, component, hook, foundation, module and transport tiers and the workspace packages); a script or
a file no slot owns is not judged. Code inside a Grammar `Fragment` region is the app's own and is not judged.

Children are read through `cond ? <Pane/> : null`, `cond && <Pane/>`, `items.map(() => <Pane/>)`, arrays and fragments (a
fragment inside a `Pane` is read through; a fragment as a `PaneGrid` child is refused). null, false and `undefined` render
nothing.

## `starci-grammar/pane-grid-children`

A child of `PaneGrid` that is not a literal `Pane` element (a wrapper component, a raw element, a fragment or a variable) is a
finding: its cell renders blank.

**Invalid** (`src/components/blocks/BrainDossiers/component.tsx`)

```tsx
<PaneGrid areas={areas}>
  <CategoryPane area="list" />
  <Pane area="main">…</Pane>
</PaneGrid>
```

**Valid**

```tsx
<PaneGrid areas={areas}>
  <Pane area="list">…</Pane>
  {hasDetail ? <Pane area="detail">…</Pane> : null}
</PaneGrid>
```

**Finding code:** `FE_PANE_GRID_CHILD_NOT_PANE`

## `starci-grammar/pane-grid-page`

A `PaneGrid` whose nearest framing element in the file is a `FillViewport`, a `SurfaceCard`, `SurfaceListCard` or
`SurfaceAccordionCard`, a `Page` with another chrome than `panes`, or a `Page chrome="panes"` with an element between them, is
a finding. A grid in a `Pane` is nested and fine; a grid whose frame lives in another file is judged where the frame is.

**Invalid**

```tsx
<FillViewport><PaneGrid areas={areas}>…</PaneGrid></FillViewport>
<SurfaceCard composition="joined"><PaneGrid areas={areas}>…</PaneGrid></SurfaceCard>
```

**Valid**

```tsx
<Page chrome="panes" header={header}><PaneGrid areas={areas}>…</PaneGrid></Page>
```

**Finding code:** `FE_PANE_GRID_FRAME`

Rule ownership: [code/fe/ownership/placement](../../../contexts/code/fe/ownership/placement.yaml).
