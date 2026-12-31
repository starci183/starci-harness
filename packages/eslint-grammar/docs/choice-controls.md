# One way to choose among a few

Law module: `control/choice-controls.ts`. Catalogue: `fe-grouped-choice-control` FE_GROUPED_CHOICE_CONTROL.

A choice among a few has one component by meaning. The rules below hold what is still writable: buttons dressed as tabs.

Every rule below is an error in `grammarConfig`; none can be switched off or suppressed inline.

## `starci-grammar/no-button-view-switch`

Finding code: `FE_GROUPED_CHOICE_CONTROL` (`fe-grouped-choice-control`). Two or more adjacent `Button` or `IconButton` elements, or one written in a `.map`, that carry `aria-pressed`, `isSelected` or `isActive` are a view switch drawn as buttons and are a finding; one toggle button on its own is a command with a state and is not. Use `Tabs`.

**Invalid** (`src/components/blocks/Cash/component.tsx`)

```tsx
<div>
  <Button aria-pressed={period === "this"} onPress={() => setPeriod("this")}>This month</Button>
  <Button aria-pressed={period === "last"} onPress={() => setPeriod("last")}>Last month</Button>
</div>
```

**Valid**

```tsx
<Section title="Cash" action={<Tabs appearance="primary" label="Period" items={periods} selectedKey={period} onSelect={setPeriod} />}><DataTable label="Cash" columns={columns} rows={rows} renderCell={renderCell} emptyContent={empty} /></Section>
```
