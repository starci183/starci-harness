# Changelog

Versioned history starts at beta; earlier history is in git.

## 0.64.17 - 2026-12-23

- README only: the link to the core grammar's pages follows their move to `contexts/grammars/core/README.md`. No rule changed.

## 0.64.16 - 2026-12-18

- Follows `@starci/eslint-grammar-common` 0.65.0: every Grammar family rule now runs at `error` (blocking) with `COUNTING` empty.

## 0.64.15 - 2026-12-18

- README: `@starci/eslint-grammar-common` peers `@starci/hfs`, not `@starci/eslint-canon-fe`. No rule, level or id changed.

## 0.64.14 - 2026-12-17

- Follows `@starci/eslint-grammar-common` 0.64.1 (the shared readers and the Fragment region detection moved into Common). No rule, level or id changed.

## 0.64.13 - 2026-12-17

- The rules and their docs, specs and fixtures moved to the new `@starci/eslint-grammar-common` 0.64.0 (Common owns every renderer, prop and anatomy, so every check holds in every grammar). This package is now the core family's entry: `coreGrammarConfig` and `coreGrammarPackagesConfig` are Common's factories with the `core` family selected, and `rules`, `recommended`, `COUNTING`, `ruleOwners`, `lawOwners`, `ruleDeclarations`, `why`, `crossFileInputs`, the default plugin and the Fragment inventory are re-exported from Common unchanged. It peers `@starci/eslint-grammar-common` (`~0.64.0`) in place of the canon and hfs. A config-diff spec proves the same rule levels over a representative file set as 0.64.12.

## 0.64.12 - 2026-12-17

- The Fragment inventory lists, for each region, the `*.fragment.css` files its module imports (`stylesheets` in the report and JSON, `css: ...` in the text).

## 0.64.11 - 2026-12-17

- Align `@starci/hfs` dependency range to `~6.18.0` for the `.mts` extension/script clean cut.

## 0.64.10 - 2026-12-16

- Require ESLint `>=10` (`10.17.0`), align `@typescript-eslint/*` to `^8.76.0` and `typescript` to `5.9.3`, and read `context.filename` directly without legacy fallbacks.

## 0.64.9 - 2026-12-15

- Read packaged knowledge and source phrases under plain StarCi schema identifiers.

## 0.64.8 - 2026-12-11

- Changed: version only, for the lite-word removal and doc edits of h-no-lite and h-no-lite-2; no behaviour change.

## 0.64.7 - 2026-12-09

- Removed (owner 2026-12-09, with @starci/grammar 0.64.63): `starci-grammar/freestyle-has-reason` (R341, `FE_FREESTYLE_REASON_MISSING`) and the Freestyle exemption of the pane, media, icon, token, spacing and type laws; `Fragment` (`fragment-has-reason`) is the one escape hatch and its region stays exempt from every law.

## 0.64.6 - 2026-12-03

- Added (owner 2026-12-03, with @starci/grammar 0.64.54): `starci-grammar/link-placement` (`FE_LINK_PLACEMENT`, law LINK-PLACEMENT), a hint in the counting cohort at warn. It reports a Grammar `Button` or `IconButton` with a literal `variant="link"` in a `PageHeader` `actions`, the `actions` of a `Page` `header`, or a `Dialog`, `Drawer` or `AlertDialog` `footer`: `link` is only for a button in a tight spot. Docs `docs/link-placement.md`.

## 0.64.5 - 2026-12-02

- Added (owner 2026-12-02 "button cũng thế, k có button nhỏ hơn", with @starci/grammar 0.64.49): `starci-grammar/one-control-size` (`FE_ONE_CONTROL_SIZE`, law ONE-CONTROL-SIZE), in the counting cohort at warn. It reports a literal `size="sm"` or `"xs"` on a Grammar `Button`, `IconButton`, `Input`, `Select`, `ComboBox`, `SearchField` or `NumberField`, and its fix removes the attribute (the deprecated small step renders as the one control size, 40). Blocking once both apps have dropped it and its `COUNTING` entry is deleted; docs `docs/one-control-size.md`.
- Changed (`section-head-action`): the head's border text Button is the one control size: no `size` and `size="md"` pass (they were refused), the deprecated `size="sm"` still passes, `size="lg"` is refused.

## 0.64.4 - 2026-12-02

- Changed (`no-typed-arrow`, widened, owner 2026-12-02 "no emoji or Unicode arrow or symbol characters as UI glyphs"): the rule also refuses the dingbat check and cross marks U+2713-U+2718 (✓ ✔ ✕ ✖ ✗ ✘) in rendered text; a check or a cross is the Heroicons outline check or x through the Grammar. Same code (`FE_NO_TYPED_ARROW`).

## 0.64.3 - 2026-12-02

- Changed (`outline-icons`): its docs, source comment and the grammar-laws knowledge state that a brand mark (an identity provider's logo, drawn by Grammar as `BrandMark` through `Button startBrand` and `SocialSignIn`) is a logo, not an icon, so the rule never reports it and no inline disable is allowed; no rule's behaviour changed.

## 0.64.2 - 2026-11-30

- Changed (h-grammar-full-white): rule docs, `why` messages and the grammar-laws knowledge speak of the one white ground (the page body, panes) instead of the pink well; no rule's behaviour changed.

## 0.64.1 - 2026-11-28

- Added (owner 2026-11-28 "phông chữ label lúc nhỏ lúc to"): `starci-grammar/type-nesting` (`FE_TYPE_NESTING`, law TYPE-NESTING), at error. It refuses a `Text` with a literal `reading.body`, `reading.title` or `lead` role inside a `Section`, `SurfaceCard`, `Accordion` or `Disclosure` (the reading sizes are the page's own narration), and a headed block whose literal `headingLevel` is not deeper than the block around it. The static half of DNA-COMMON-TYPE-NESTED-NOT-LARGER and DNA-COMMON-TYPE-LEAD-PAGE-ONLY; docs `docs/type-nesting.md`.

## 0.64.0 - 2026-11-26

- Versioned with @starci/grammar 0.64 (h-grammar-flowgraph-midpoint): the family minor moved with the FlowGraph spine layout (a centred spine, midpoint ports, edge kinds, merge points and bars, the step drawer); no rule changed.

## 0.63.0 - 2026-11-26

- Versioned with @starci/grammar 0.63 (h-grammar-graph-v2): the family minor moved with the MermaidDiagram graph v2 (brand-coloured logo chips, ports, the edit mark, calls and data, hover focus); no rule changed.

## 0.62.0 - 2026-11-26

- Versioned with @starci/grammar 0.62 (h-grammar-board-touch): the family minor moved with the Board drag and drop on react-aria (touch, keyboard and screen reader); no rule changed.

## 0.61.0 - 2026-11-26

- Versioned with @starci/grammar 0.61 (h-grammar-chat-avatars): the family minor moved with the chat card, the avatar cluster and the channel badge; no rule changed.

## 0.60.0 - 2026-11-26

- Versioned with @starci/grammar 0.60 (h-ci-red-1126): the family minor moved with the Grammar's board and form surfaces; no rule changed.

## 0.59.0 - 2026-11-24

- Lint rules of the Grammar's layout, text, form and surface laws, versioned with @starci/grammar; a `Pane` may hold the one `ChatFrame` of a chat pane (`pane-children`).
