# Page tabs stand in the header

Law module: `layout/page.ts`. Catalogue: `fe-page-tabs-outside-header` FE_PAGE_TABS_OUTSIDE_HEADER.

Grammar's `Page` is a route page: the header band full width, then the body inside the page measure and gutter one region step below it (or, with `chrome="bleed"`, an app surface whose body fills the region). It is the single owner of the page inset and the page rhythm, so the page tabs belong to its header.

Every rule below is an error in `grammarConfig`; none can be switched off or suppressed inline.

## `starci-grammar/page-tabs-in-header`

A `Tabs` element that is the first element child of a `Page` is a finding, reported on the `Tabs`. Whitespace text and JSX comments are not children. A `Tabs` lower in the body, or inside a body section, is region tabs and is not judged.

**Invalid**

```tsx
<Page header={{ title }}>
  <Tabs label={label} items={items} />
  <SettingsGrid />
</Page>
```

**Valid**

```tsx
<Page header={{ title, tabs: { label, items } }}>
  <SettingsGrid />
</Page>
```

**Finding code:** `FE_PAGE_TABS_OUTSIDE_HEADER`
