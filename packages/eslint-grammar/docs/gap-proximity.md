# Children stand closer than their container's siblings

Law module: `layout/gap-proximity.ts`. Finding code: `FE_GAP_PROXIMITY`.

Inside any container, its children stand at least one step closer than the container stands to its siblings. The gap roles rise strictly: identity 4, inline 8, row 16, section 32, region 48.

Every rule below is an error in `grammarConfig`; none can be switched off or suppressed inline.

## `starci-grammar/gap-proximity`

A Grammar layout element nested directly in another (through fragments, `cond ? <x/> : null`, `cond && <x/>` and `items.map(() => <x/>)`) whose gap role is not below its parent's is refused. Roles: `Stack` and `Cluster` their literal `gap`; `PaneSection` its `gap` (default `inline`); `Section` row; `Grid` by kind (`cards`, `week`, `week-summary` inline; `sections`, `pair`, `featured`, `form` section; `main-rail` region); `Form` and `Fieldset` section.

Left alone: a `SurfaceCard`, `Drawer`, `Dialog`, `AlertDialog` or `Popover` resets the comparison (a surface is its own edge); a field stack (`Stack gap="section"` whose children are all form controls) directly in a `Form` or `Fieldset`; a `Form` or `Fieldset` directly in a `Section` (a form on a page: the section's 16 is head to body, the fields' 32 is their own); `Grid kind="main-rail"` as parent or child; a `Grid` of kind `pair`, `sections` or `featured` directly in a `PaneSection gap="section"` (its portions are sections of the pane standing side by side, and a PaneSection takes no wider gap); a non-literal `gap`; an element in between that is not a layout element.

**Invalid**

```tsx
<Stack gap="section"><Stack gap="section"><Text>A</Text></Stack></Stack>
<Section><Section kind="list" /></Section>
```

**Valid**

```tsx
<Stack gap="section"><Stack gap="row"><Text>A</Text></Stack></Stack>
<Form><Stack gap="section"><Input label="Name" /><Select label="Role" /></Stack></Form>
```

The message names the child and its role, the parent and its role, and what to write: a gap the child takes, a gap the parent takes, or, where neither takes one that fits (a `Section` in a `Section`), not to nest.
