# Changelog

Earlier release notes are in Git at `85624cbbe`.

## Unreleased

- Removed: `starci/no-inline-lint-config` (`ignoreDisables` makes the comment do nothing), `starci/source-resolves`, and the exports nobody read: `crossFileInputs` and the token constants. App follow-up: none.

## 2.10.11 - 2027-01-01

- Changed: takes @starci/eslint-grammar 0.65. App follow-up: none.

## 2.10.11 - 2027-01-01

- Fixed: `starci/no-hand-built-lookalike` leaves a sheet that draws another company's screen: every Fragment of the modules beside it that import it says `reason="external: <product>"`. Any other Fragment sheet is judged as before.
  App follow-up: none.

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
