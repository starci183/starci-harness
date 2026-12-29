# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 0.1.86 - 2026-12-30

- Changed: the shapes view is a book in the Grammar's workspace frame: a menu that is the filter, a wall of whole covers, all shapes of a thing small with one large over the window, the review beside them, and the system's dark look. A shape has its own address, `#/shapes/<kind>s/<Name>/<shape>`. Added: `publicReviews`, which keeps the reviews in a normal `vite build`; default `false`.
  App follow-up: none; an app that wants its reviews at its public address sets `publicReviews: true` in `gallery/vite.config.js`.

## 0.1.85 - 2026-12-30

- Changed: the picture of a page is its `main` (or the record's `select`) to its end, without the top bar, menu and bottom bar of its layout; the picture of an overlay is its own box with nothing of the page behind it. A page without a `main` is still shown whole, and the run says so.
  App follow-up: take the pictures of `pages/` and `overlays/` again (`starci test shoot --shapes pages,overlays`); a `review` of an older picture is out of date.

## 0.1.84 - 2026-12-29

- Added: the shooter takes `--draft <module.tsx> --out <folder>`: it mounts a module of Grammar parts in a browser with the front end of the app and writes `<shape>.<width>.png` at 1440 and 390. No web server or api of the app is read. Hand-made markup in the module is refused.
- Changed: requires `@starci/grammar` 0.64.139.
  App follow-up: none to keep what runs; an app draws drafts from this version on.

## 0.1.83 - 2026-12-26

- Changed: requires `@starci/grammar` 0.64.138. App follow-up: none.
