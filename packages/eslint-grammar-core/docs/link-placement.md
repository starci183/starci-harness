# Link placement

Law module: `link-placement.ts`. Finding code: `FE_LINK_PLACEMENT`. Knowledge: `runtime/knowledge/ui/presentation/grammar-laws.yaml#LINK-PLACEMENT`.

The `link` look of a Button or IconButton paints nothing (no background, border or tint; its content dims on hover). It is ONLY for a button in a TIGHT spot (owner 2026-12-03): a per-row or per-cell action repeated down a list or table, an action inside a narrow frame head (the explorer head, a side panel's tab strip, a pane head), an action inside another control (attach, mic in an input or the composer), one of several same-kind icon actions side by side. Page header actions, dialog and form footers, an empty state's call to action and a single row action a person must take now are `border` or `primary`.

## `starci-grammar/link-placement`

A hint in the counting cohort (`COUNTING` in `src/index.ts`): reported at warn, never failing a gate. In product source it reports a Grammar `Button` or `IconButton` with a literal `variant="link"` inside a `PageHeader` `actions`, the `actions` key of a `Page` `header`, or a `Dialog`, `Drawer` or `AlertDialog` `footer` (message `misplaced`). The tight spots themselves are judged in review.

**Invalid**

```tsx
<PageHeader title="Brain" actions={<Button variant="link" onPress={go}>Import</Button>} />
<Dialog title="Rename" footer={<Button variant="link" onPress={close}>Cancel</Button>}>...</Dialog>
```

**Valid**

```tsx
<PageHeader title="Brain" actions={<Button onPress={go}>Import</Button>} />
<IconButton variant="link" glyph="upload" label="Upload" />
```

Rule ownership: [FE-RULE-OWNERSHIP](../../../contexts/code/fe/README.md#the-placement-test-fe-rule-ownership).
