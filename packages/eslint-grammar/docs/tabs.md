# Tabs: where the pill stands, and how many layers

Law module: `layout/tabs.ts`. Knowledge: `grammar-laws.yaml` `TABS-SWITCH-ZONE`, `TABS-DEPTH`, `TABS-IN-WELL`. Component law: `contexts/ui/use/tabs/tabs.choose.placement.yaml`.

Underline tabs switch panels: the page tabs (`Page header.tabs`) and, inside a tab's panel, a region set. The pill (`appearance="primary"`) is a different thing: a mode or period switch of one block's data. The three rules are errors in `grammarConfig`; none can be switched off or suppressed inline.

## `starci-grammar/tabs-switch-zone`

Finding code: `FE_TABS_SWITCH_ZONE`. A `<Tabs appearance="primary">` written in JSX is a finding wherever it stands (a page body, under the page tabs, a pane, a drawer). The pill stands as the `action` of the block's `Section` (`action={<Tabs appearance="primary" ... />}`) and as the value of a row `control` (an object property named `control` in a list row literal, or a JSX attribute `control={...}`, directly or through a fragment, conditional or `&&`): a row-level mode choice such as "Auto | Ask" lives in the row. The item checks (two to four options, no `count`, `href` or `isAttention`) stay in `no-primary-tabs-misuse` (`fe-grouped-choice-control`).

**Invalid**

```tsx
<Page header={{ title, tabs }}>
  <Tabs appearance="primary" label="Views" items={views} selectedKey={view} onSelect={setView} />
</Page>
```

**Valid**

```tsx
<Section kind="list" title="Agent" items={[{ id: "send", title: "Send", control: <Tabs appearance="primary" label="Send" items={modes} selectedKey={mode} onSelect={setMode} /> }]} empty={null} />
<Section title="Cash" action={<Tabs appearance="primary" label="Period" items={periods} selectedKey={period} onSelect={setPeriod} />}><DataTable label="Cash" columns={columns} rows={rows} renderCell={renderCell} emptyContent={empty} /></Section>
```

## `starci-grammar/tabs-depth`

Finding code: `FE_TABS_DEPTH`. Over the underline `Tabs` of one file. Every tab is one size, so only the layer count is judged.

- `depth`: a page stacks at most two underline layers, the page tabs and one region set. A `Tabs` is in the panel of another when it stands inside a conditional, `&&` or `switch` case whose test reads the other's `selectedKey`; it is in the page's panel when it stands in the children of a `Page` whose `header` object carries `tabs`. A `Tabs` that is the third layer is the finding. A `Drawer`, `Dialog`, `Modal`, `Popover` or `Sheet` starts its own surface and ends the climb.

**Invalid**

```tsx
<Page header={{ title, tabs }}>
  <Tabs label="Status" items={statuses} selectedKey={status} onSelect={setStatus} />
  {status === "open" && <Tabs label="Inbox" items={inbox} selectedKey={inboxView} onSelect={setInboxView} />}
</Page>
```

**Valid**

```tsx
<Page header={{ title, tabs }}>
  <Tabs label="Status" items={statuses} selectedKey={status} onSelect={setStatus} />
</Page>
```

The rule reads one file. A set whose page tabs are drawn by another file (a layout, or a frame component such as a renderer package) is not judged against them: that link is runtime composition, not an import the rule can follow.

## `starci-grammar/tabs-in-well`

Finding code: `FE_TABS_IN_WELL`. An underline `Tabs` written as a child of a `Page`, `Pane` or `PaneSection` stands loose in the page body or in a pane body: the second layer is `Page header.subTabs`. A `Tabs` stands in a header row of its own, and passes, as `kind="filter"`, in the `filter` row of a `Section` (a list's or a region's alike, 0.43.1, `contexts/ui/use/list-table/filter-row.yaml`), directly or through a fragment, conditional or `&&`. A `Drawer`, `Dialog`, `Modal`, `Popover` or `Sheet` starts its own surface and ends the climb.

**Invalid**

```tsx
<Page header={{ title, tabs }}>
  <Tabs label="Status" items={statuses} selectedKey={status} onSelect={setStatus} />
  <Section title="Catalog" filter={<Tabs label="Views" items={views} selectedKey={view} onSelect={setView} />}>{body}</Section>
</Page>
```

**Valid**

```tsx
<Page header={{ title }}>
  <Section kind="list" title="Topics" items={rows} empty={empty} filter={<><Tabs label="Level" kind="filter" items={levels} selectedKey={level} onSelect={setLevel} /><SearchField label="Search" /></>} />
</Page>
```
