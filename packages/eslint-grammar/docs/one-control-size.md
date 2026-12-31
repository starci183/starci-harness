# One control size

Law module: `control/one-control-size.ts`. Finding code: `FE_ONE_CONTROL_SIZE`. Knowledge: `packages/grammar/contract/token/size.yaml`.

Every Grammar control has ONE size, the field height (`--starci-core-field-min-height`: 40 on a desk, 44 on a phone), wherever it stands: a page head, a toolbar, a form, a card, a drawer, a pane head, on the same row as other controls or not. The deprecated `size="sm"` renders exactly as the default, so the attribute says nothing; this rule keeps a new small control from being written. The truth is [packages/grammar/contract/token/size](../../../packages/grammar/contract/token/size.yaml).

## `starci-grammar/one-control-size`

In product source it reports a literal `size="sm"` or `size="xs"` on a Grammar `Button`, `IconButton`, `Input`, `Select`, `ComboBox`, `SearchField` or `NumberField` (message `small`). The fix removes the attribute.

It leaves alone `size="md"`, `size="lg"` (48, the landing hero step, never smaller), a `size` that is not a literal, a `Select appearance="compact"` (a look at the one height), and the sizes of marks and labels that are not controls (`Avatar`, `Badge`, `Spinner`, `Text`, `TagGroup`, `Dialog`).

Runs at error (`eslint --fix` drops deprecated `size="sm"` and `size="xs"` attributes automatically).

**Invalid**

```tsx
<Button size="sm" onPress={add}>Add provider</Button>
<IconButton size="sm" label="More" glyph="more" />
<Input label="Name" size="sm" />
```

**Valid**

```tsx
<Button onPress={add}>Add provider</Button>
<IconButton label="More" glyph="more" />
<Select label="Status" appearance="compact" options={options} />
<Button size="lg" href="/start">Start</Button>
```

Rule ownership: [code/fe/ownership/placement](../../../contexts/code/fe/ownership/placement.yaml).
