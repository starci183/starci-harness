# One control size

Law module: `one-control-size.ts`. Finding code: `FE_ONE_CONTROL_SIZE`. Knowledge: `runtime/knowledge/ui/presentation/grammar-laws.yaml#ONE-CONTROL-SIZE`.

Every Grammar control has ONE size, the field height 40 (`--starci-core-field-min-height`), wherever it stands: a page head, a toolbar, a form, a card, a drawer, a pane head, a phone, on the same row as other controls or not (owner 2026-12-02: "button cũng thế, k có button nhỏ hơn"). Since `@starci/grammar` 0.64.49 the deprecated `size="sm"` renders exactly as the default, so the attribute says nothing; this rule keeps a new small control from being written. The rendered half is the DNA law `DNA-COMMON-ONE-CONTROL-SIZE` ([scale](../../../contexts/ui/scale.md) "One control size").

## `starci-grammar/one-control-size`

In product source it reports a literal `size="sm"` or `size="xs"` on a Grammar `Button`, `IconButton`, `Input`, `Select`, `ComboBox`, `SearchField` or `NumberField` (message `small`). The fix removes the attribute.

It leaves alone `size="md"`, `size="lg"` (48, the landing hero step, never smaller), a `size` that is not a literal, a `Select appearance="compact"` (a look at the one height), and the sizes of marks and labels that are not controls (`Avatar`, `Badge`, `Spinner`, `Text`, `TagGroup`, `Dialog`).

It is a counting rule (`COUNTING` in `src/index.ts`): reported and counted at warn while both apps drop their `size="sm"` (`eslint --fix` does it), then blocking once its entry is deleted.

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

Rule ownership: [FE-RULE-OWNERSHIP](../../../contexts/code/fe/README.md#the-placement-test-fe-rule-ownership).
