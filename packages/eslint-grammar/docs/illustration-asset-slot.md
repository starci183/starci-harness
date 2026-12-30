# An Illustration names its asset slot

Law module: `art/illustration-asset-slot.ts`. Catalogue: `fe-illustration-asset-slot-missing` FE_ILLUSTRATION_ASSET_SLOT_MISSING.

Grammar's `Illustration` renders decorative and generated character art (with `fit="contain"` on a transparent ground for cut-out character art). It carries the asset-slot props (`assetSlot`, `assetSha256`, `assetPrompt`) that tie the render to the request.

Every rule below is an error in `grammarConfig`; none can be switched off or suppressed inline. It applies to
product source (the route, feature, component, hook, foundation, module and transport tiers and the workspace packages);
a script or a file no slot owns is not judged.

## `starci-grammar/illustration-asset-slot-required`

An `Illustration` element with no `assetSlot`, or with one that names nothing (`""`, `{undefined}`), is a finding, reported on
the element. An element with a spread attribute is not judged: the spread may carry the slot.

**Invalid**

```tsx
<Illustration src="/images/character/welcome.webp" fit="contain" />
```

**Valid**

```tsx
<Illustration src="/images/character/welcome.webp" fit="contain" assetSlot="auth.sign-in" assetSha256={sha} />
```

**Finding code:** `FE_ILLUSTRATION_ASSET_SLOT_MISSING`

Rule ownership: [code/fe/ownership/placement](../../../contexts/code/fe/ownership/placement.yaml).
