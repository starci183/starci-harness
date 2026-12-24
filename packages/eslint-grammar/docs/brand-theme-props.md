# `starci-grammar/brand-theme-props`

Enforces Grammar's closed theme contract in app TS/TSX (including inside `<Fragment>` bodies):

1. `<BrandTheme>` (or `<ns.BrandTheme>`) accepts **only** `accent`, `scope`, and `mode` (plus React `key` and `children`). All other props (including the 7 retired surface props `sectionDividers`, `scheduleToday`, `fieldRingTone`, `fieldRingWeight`, `controlPlate`, `quoteSurface`, `quoteEdge`) and JSX spread attributes (`{...props}`) are refused at error level.
2. No app TSX `style={{ "--...": ... }}` or `.style.setProperty("--...", ...)` may write any Grammar-owned `--*` custom property (public theme-contract tokens like `--accent`, `--surface`, `--radius`, `--info-soft` as well as private `--grammar-*`, `--starci-core-*`, `--offset-pop-*` tokens). Apps theme strictly in `theme.css` / `brand.css` or via `<BrandTheme accent scope mode />`.
