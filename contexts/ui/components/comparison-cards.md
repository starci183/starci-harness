# Comparison, shift and price cards

Contract: [contract](../../grammars/contract.md). Vendor: none (structured comparison composites over Grammar surfaces).

## Job
Present side-by-side option comparisons, before-and-after operational shifts, and pricing plans as typed facts with at most one recommended commit.

## Choose

Choice `comparison-cards.choose.role`: which structured comparison card fits the content. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| comparison | two options, states, or approaches contrasted side by side | `ComparisonCard` (`label`, `sides` as a 2-tuple of `{ title, items, summary? }`, `isLoading`) | type: typed 2-tuple `sides` (`NoChildren`); lint `no-hand-built-lookalike` |
| shift | a retired practice struck through beside the current practice that replaces it | `ShiftCard` (`before`, `after`, optional `label`, `isLoading`) | type: `before` and `after` required (`NoChildren`) |
| price | a plan or pricing tier showing name, figure with unit, billing period, included features, and its single action | `PriceCard` (`name`, `price`, `unit`, `features`, `action`, optional `isRecommended`, `isLoading`) | type: typed plan fields (`NoChildren`); R319 one primary commit |

## Variants
`isRecommended` on `PriceCard` states the product fact that one peer plan is the recommended choice, matching CTA-6b (at most one primary commit among peer plans). No look props exist.

## Size
Card inset 16, internal lists at inline gap 8; side-by-side layouts stack into one column on narrow viewports.

## States
Ready, recommended plan (`PriceCard isRecommended`), and `isLoading` skeleton parity.

## Owner split
- **Grammar owns:** card surface anatomy, column alignment, strikethrough semantics for retired practices, figure-with-unit typography, and responsive stacking.
- **Knowledge decides:** when a comparison is `ComparisonCard`, `ShiftCard`, `PriceCard`, or `DataTable`.
- **App author decides:** plan names, figures, units, feature lists, and comparison copy.

## Rules
CTA-1, CTA-6b (R319 one primary commit), STATE-8; lint `starci-grammar/no-hand-built-lookalike`.
