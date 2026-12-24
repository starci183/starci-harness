# One Label per section

Law module: `no-nested-label.ts`. Finding code: `FE_NO_NESTED_LABEL`. Knowledge: `contexts/ui/components/card.md#one-label-per-section-sublabels-for-the-groups-inside-label-sublabel-hierarchy`.

A section has exactly ONE Label (its head, 14 / 500, 12px above its content). The groups inside it are named by a Sublabel (12 / 500 muted, 8px above the card): a `Section` or `SurfaceCard` takes `sublabel` and then has no `title` / `label` (the types refuse both together). Groups stand 24px apart.

Every rule below is an error in `grammarConfig`; none can be switched off or suppressed inline.

## `starci-grammar/no-nested-label`

A Grammar `Section` with `title`, or a `SurfaceCard` with `label`, whose JSX ancestor in the same file is a Grammar `Section` with `title` or `SurfaceCard` with `label` (message `nested`). Nesting across files and elements passed as attribute values are not read.

**Invalid**

```tsx
<Section title="What the assistant knows">
  <SurfaceCard label="Allowed">...</SurfaceCard>
</Section>
```

**Valid**

```tsx
<Section title="What the assistant knows">
  <SurfaceCard sublabel="Allowed">...</SurfaceCard>
  <SurfaceCard sublabel="Ask first">...</SurfaceCard>
</Section>
```

Rule ownership: [FE-RULE-OWNERSHIP](../../../contexts/code/fe/README.md#the-placement-test-fe-rule-ownership).
