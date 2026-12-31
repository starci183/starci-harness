# One control size

Law module: `control/one-control-size.ts`. Finding code: `FE_ONE_CONTROL_SIZE`. Knowledge: `packages/grammar/contract/token/size.yaml`.

## `starci-grammar/one-control-size`

A `Button`, an `IconButton` and a field have one height, 40 on a desk and 44 on a phone. `size="lg"` (48) is for the call to action of a landing hero: a file below a `landing`, `hero` or `marketing` folder, or below a `Landing...` or `Hero...` one. The types refuse every smaller step.

```tsx
<Button size="lg" onPress={add}>Add provider</Button>   // refused outside the hero
<Button onPress={add}>Add provider</Button>
```
