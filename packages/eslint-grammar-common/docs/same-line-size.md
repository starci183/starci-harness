# One line, one size

Law module: `same-line-size.ts`. Finding code: `FE_SAME_LINE_SIZE`. Knowledge: `knowledge/ui/presentation/grammar-laws.yaml#SAME-LINE-SIZE`.

Texts that stand side by side on one line share one size; the size is the size of the line's role. The final type scale has 14px for all UI text (`md`, and `sm`, which is kept as a name and equals `md`), 12px for small names (`xs`: meta lines, badges, counts, timestamps) and display sizes (`figure`). A line that mixes 14, 12 and display words reads as several lines glued together.

Every rule below is an error in `commonGrammarConfig`; none can be switched off or suppressed inline.

## `starci-grammar/same-line-size`

Among the direct `Text` children of one `Cluster` (and of a `Text` that holds `Text` runs, whose own size is the line size), seen through fragments, `cond && <Text />` and ternaries, the first `Text` sets the line's size (an absent `size` is `md`, and `sm` counts as `md`: both are 14) and every later `Text` of another size is a finding. A `Text` whose `size` is not a literal, or that has a spread attribute, is skipped. `Badge`, `StatusDot`, `Chip` and `TagGroup` are not `Text`, so they are exempt. Nested Clusters are separate lines.

A figure's unit is lighter than its value by design ([composition](../../../contexts/ui/composition.md) DISCIPLINE-2): a price's "/tháng", a count's "người". It is the figure's own `unit` prop, which Grammar draws right after the value on its line in the body size and muted ink (the look of a figure cell's unit in `Section kind="figures"`), so the line holds one `Text`. A smaller `Text` beside or inside a `figure` or `display.figure` Text is reported with message `unit`, which names the prop; a `unit` on a `Text` whose literal role is not `figure` or `display.figure` (no role is `body`) is reported with message `unitRole`, so the prop never mixes two sizes on an ordinary line.

**Invalid**

```tsx
<Cluster><Text>Deploy</Text><Text size="xs" tone="muted">2 min ago</Text></Cluster>
<Text role="figure">490.000đ<Text as="span" role="body" tone="muted">/tháng</Text></Text>  // message `unit`
<Text unit="/tháng">490.000đ</Text>                                                   // message `unitRole`
```

**Valid**

```tsx
<Cluster><Text>Deploy</Text><Text size="sm" tone="muted">2 min ago</Text></Cluster>
<Cluster><Text size="xs">Deploy</Text><Text size="xs" tone="muted">2 min ago</Text></Cluster>
<Cluster><Text>Deploy</Text><Badge>Live</Badge></Cluster>
<Text role="figure" tabular unit="/tháng">490.000đ</Text>
```

Rule ownership: [FE-RULE-OWNERSHIP](../../../contexts/code/fe/README.md#the-placement-test-fe-rule-ownership).
