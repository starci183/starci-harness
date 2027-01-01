# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 2.10.15 - 2027-01-01

- The line follows `@starci/eslint-grammar` 0.68. App follow-up: raise both in one change.

## 2.10.14 - 2027-01-01

- The line follows `@starci/eslint-grammar` 0.67. App follow-up: raise both in one change.

## 2.10.13 - 2027-01-01

- The line follows `@starci/eslint-grammar` 0.66. App follow-up: raise both in one change.

## 2.10.12 - 2027-01-01

- Fixed: the lockfile holds `@starci/seed` 0.4.0 as npm serves it. App follow-up: none.

## 2.10.11 - 2027-01-01

- `starci/token-only` leaves: a colour, a type value and an unpublished `var()` are `raw-brand-value`'s, a distance `spacing-scale`'s (a step written as a length included), a corner `radius-role`'s. App follow-up: delete `starci/token-only` from a config or a disable comment that names it.
- `starci/no-css-module` leaves: the module file is refused by hfs. App follow-up: delete the rule name from a config that names it.
- `starci/no-important` leaves: stylelint's `declaration-no-important` is on in the factory config, and `no-apply-raw` refuses `!` on an `@apply` utility. App follow-up: delete the old rule name from a config that names it.
- A private token of the Grammar is one finding (`no-grammar-private-token`); a value in `globals.css` is `globals-shape`'s; a corner in `brand.css` is `theme-layer-shape`'s, `--field-radius` included. App follow-up: none.
- The advice of `spacing-scale` names a prop of the Grammar box or a theme-contract token; the scale and the colour patterns are read from `@starci/eslint-grammar`. App follow-up: none.
- Each rule has its own finding code and `why` holds only the code (`en` and `fix` leave, with the hand-written breakpoint list of `breakpoint-scale`: its message lists the steps it checks). App follow-up: none.
- Removed: `starci/no-inline-lint-config` (`ignoreDisables` makes the comment do nothing), `starci/source-resolves`, and the exports nobody read: `crossFileInputs` and the token constants. App follow-up: none.
- Changed: takes @starci/eslint-grammar 0.65. App follow-up: none.
- Fixed: `starci/no-hand-built-lookalike` leaves a sheet that draws another company's screen: every Fragment of the modules beside it that import it says `reason="external: <product>"`. Any other Fragment sheet is judged as before.
  App follow-up: none.
- Removed: the theme layer refuses `--informative*`, names the Grammar does not publish. App follow-up: set `--info*`.

## 2.10.10 - 2026-12-31

- Changed: comments and README name the pages of 2.0.0. The rules are as they were.
  App follow-up: none.

## 2.10.9 - 2026-12-31

- Changed: The lockfile holds the current @starci/hfs and @starci/eslint-grammar. The rules are as they were.
  App follow-up: none.

## 2.10.8 - 2026-12-31

- Changed: The lockfile holds the current @starci/hfs and @starci/eslint-grammar. The rules are as they were.
  App follow-up: none.

## 2.10.7 - 2026-12-30

- Changed: CSS lint references use HFS rule names.
  App follow-up: none.

## 2.10.6 - 2026-12-30

- Changed: `starci/spacing-scale` reads the wider scale of Grammar 0.64.141: 16 and 48 are steps like any other, no longer the card inset alone.
  App follow-up: none; what passed still passes.
- Changed: the vocabulary is read again from the CSS of Grammar 0.64.141 and from the HeroUI theme it stands on (`--fill` and `--fill-hover` are known, the breakpoint 29.999rem is gone).
