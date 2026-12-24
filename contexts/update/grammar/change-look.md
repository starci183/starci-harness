---
paths: ["packages/grammar/src/common/*.css", "packages/grammar/src/core/look-*.css", "packages/grammar/src/offset-pop/*.css"]
---
# Change how a component looks

A look is changed in the component's own section, seen at phone width in both families and both modes, and checked where the part is used.

**When** you touch CSS or the markup that lays a component out.

**Do**

1. Write only in the component's own section of `src/common/styles.css` or of its `components-<group>.css`, selected by its own class or by a stamp it sets on itself. A family's departure: [change-family](change-family.md).
2. When a parent must change a child, the parent provides a context, the child stamps itself, and the child's section holds the look:

   ```tsx
   <MarkerContext.Provider value={true}><IconTile icon={HeroCheckCircle} tone="success" size="item" /></MarkerContext.Provider>
   // IconTile
   const inMarker = useContext(MarkerContext)
   <span className="starci-core-icon-tile" data-grammar-in-marker={inMarker ? "" : undefined}>
   ```
   ```css
   .starci-core-icon-tile[data-grammar-in-marker] { background: transparent; color: inherit; }
   ```
3. Look in Storybook at 390 wide first, then wide; Core and Offset Pop; light and dark; the longest text, an empty value, a large count; and in a card, a pane and a row. Add what no story draws yet ([prove-and-review](prove-and-review.md)).
4. Read the last changes to the same part in the CHANGELOG. If your fix undoes one of them, neither found the cause ([mend-a-finding](mend-a-finding.md)).
5. In a lane of the app that reported it, install the local build ([packages](../../authority/packages.md#the-local-registry-an-urgent-package-change-is-used-at-once)) and shoot the shapes that draw the part. A shape that got worse stops the change. Other apps look when they [take the version](../app/take-grammar-version.md).
6. Rewrite what the contract row and the family page say about the look.

**Never**

- write `.parent .child` for paint, edge, corner, type or shadow; placing a child (margin, flex, grid) is the parent's right;
- repair one width, one mode or one family and leave the others unseen;
- commit a picture of the Grammar ([GRAMMAR-NO-TESTS](../../ui/proof.md#grammar-no-tests-the-grammar-carries-no-tests-and-no-shots)).

**Held by** `starci-grammar/no-literal`, `starci-grammar/spacing-scale` and `starci-grammar/soft-ground` in the package's Stylelint. The own section, the widths, dark and the neighbours are review.
