# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 0.2.10 - 2027-01-02

- Fixed: the pictures of a draft said "nothing was drawn" of a drawer or a dialog alone, whose picture was right: it hangs over the page and gives `#root` no height. What is seen on the page counts now; a shape that draws nothing is still named. App follow-up: words added to a draft only to get past it can go.
- Changed: it is built and checked on `@starci/grammar` 0.68.10. App follow-up: none.

## 0.2.9 - 2027-01-01

- Changed: it is built and checked on `@starci/grammar` 0.68.0. App follow-up: none.

## 0.2.8 - 2027-01-01

- Changed: it is built and checked on `@starci/grammar` 0.67.2. App follow-up: none.

## 0.2.7 - 2027-01-01

- Changed: it is built and checked on `@starci/grammar` 0.67.1. App follow-up: none.

## 0.2.6 - 2027-01-01

- Fixed: a page whose code throws is drawn as Next does it: its nearest `error` file with `error`, `reset`, `retry` and `unstable_retry`, inside the layouts that stand over that file, then `global-error`. An error of a server component has a `digest`. The shape says with a warning what was thrown; with no error file above it, or when a block is not there because of it, the frame says so.
  App follow-up: a `review` that kept "the gallery never mounts the error file" is out of date; look at the shape again.
- Fixed: a record whose page only an `error`, `global-error`, `loading` or `not-found` file draws is drawn through that file at its `at`, in the layouts over it, with an error of a server component; it showed the sound page of the address. Data its page cannot read still wins. The `at` of a shape may name the file: `#error`, `#error-without-digest`, `#global-error`, `#loading`, `#not-found`.
  App follow-up: where one record holds shapes of several files, name the file in their `at`; look again at the records that said the gallery never mounts a loading file.
- Fixed: a shape gets the `public/` files of its own app, also where two apps have another file at the same path; only the folders of the first app were served. App follow-up: none.
- Fixed: a stylesheet `globals.css` imports from a workspace package is read from its source, as the code is; without the package's `dist` the build stopped. App follow-up: none.
- Added: a spec that the frames hold one Grammar, the one the app's code resolves, also when `fe/gallery/node_modules` has another; that one draws the book round them alone. App follow-up: none; after an install, start a running `live` again.
- Fixed: a shape with `loading: true`, or one drawn through a `loading` file, may have no words when a logo, a spinner or a skeleton is seen; it was refused with "the shape drew no words". A wait that draws nothing is still refused. App follow-up: none.
- Fixed: an address no route answers is drawn as the `not-found` of `src/app`; so is a file address the `matcher` of the app's `proxy.ts` leaves out, which went to the catch-all of `[locale]`. A file above `[locale]` is drawn without the app's providers and may bring its own `<html>`. App follow-up: none.
- Fixed: a shape whose folder name another app uses too has its short name in the frames of its app (`shape.html?s=NotFoundPage__console`) and in `#/sheet?things=`; it answered "no shape named". App follow-up: none.
- Fixed: Vite's parts are bundled again when the app's lockfile changes, or a `@starci` package linked from outside the repository is built again at the same version; Vite itself saw only the gallery's own install. App follow-up: none.
- Changed: it is built and checked on `@starci/grammar` 0.67.0. App follow-up: none.

## 0.2.5 - 2027-01-01

- Changed: it is built and checked on `@starci/grammar` 0.66.3. App follow-up: none.

## 0.2.4 - 2027-01-01

- Changed: it is built and checked on `@starci/grammar` 0.66.2. App follow-up: none.

## 0.2.3 - 2027-01-01

- Changed: requires `@starci/grammar` 0.66.1. App follow-up: none.
- Fixed: an address that only a `[...name]` or `[[...name]]` page answers is drawn, after a written name and `[name]`. App follow-up: none.
- Fixed: a page that calls `notFound()` is drawn as its nearest `not-found`, in the layouts that stand over that file. App follow-up: none.
- Fixed: the frame of a shape that cannot be drawn says why, in the words of the record's check. App follow-up: none.

## 0.2.2 - 2027-01-01

- Changed: requires `@starci/grammar` 0.66.0. App follow-up: none.

## 0.2.1 - 2027-01-01

- Changed: requires `@starci/grammar` 0.65.1. App follow-up: none.

## 0.2.0 - 2027-01-01

- Removed: the gallery of screens: the exports `@starci/gallery/vite` and `@starci/gallery/shooter`, the parsers of `explain.md` and `screen.yaml`, the flow map, the design comparison and the run over running pages of `shooter-cli`, which now draws a draft alone (`--draft`). App follow-up: delete the root `gallery/` folder and draw the pages from their `shape.yaml` in `fe/gallery/`.
- Changed: requires `@starci/grammar` 0.65.0. App follow-up: none.

## 0.1.92 - 2026-12-31

- Fixed: the live server bundles its parts again when an installed `@starci` package changes; it showed new styles with old scripts.
- Added: `storage` in shape.json, what the browser remembers when the app starts. A frame reads no other frame's memory.
- Fixed: a picture of a dialog keeps its dimmed ground, it is no more black.
- Fixed: a frame gets the media of `statics/` and the sheets of the root layout, holds one React, and reads code marked `server-only`.
- Changed: uses @starci/grammar 0.64.143; a frame that fails to load shows what the build said; texts name the pages of 2.0.0.
  App follow-up: find `git grep -n "@starci/gallery" -- "*package.json"`; raise it with the Grammar, by hand.

## 0.1.91 - 2026-12-31

- Changed: the README says that a gallery is written when somebody asks for one. The code is as it was.
  App follow-up: none.

## 0.1.90 - 2026-12-30

- Changed: The gallery uses @starci/grammar 0.64.142.
  App follow-up: none.

## 0.1.89 - 2026-12-30

- Changed: the package brings no command of its own: the bin `starci-gallery` is gone, `@starci/gallery/acts` exports `buildGallery`, `devGallery` and `liveGallery`, and `starci test gallery build|dev|live` of `@starci/cli` 1.0.82 calls those of the app's installed version. Arguments and behaviour are as before.
  App follow-up: in `fe/gallery/package.json` the scripts `dev`, `live` and `build` run `starci test gallery ...` instead of `starci-gallery ...`; raise `@starci/cli` with it.

## 0.1.88 - 2026-12-30

- Changed: a wall is usable before anything draws, and reads well on a phone: a frame shows as soon as its content stands, one draws first and then two, the nearest the middle of the window, none while the reader scrolls, and only a few live (four on a phone). Tiles stand one to a row on a phone, wear the ground the shape has in the app, and show the upper part of a tall one. The menu groups are parted by room, the sheet names a shape by its words first, and the Vietnamese title says "Thư viện giao diện".
- Fixed: a build writes no review and no reason into any file again (notes, findings, statuses, the reviewer, the question, why a thing is drawn so), and no source path or route into the book's data; `live` shows them all. `publicReviews: true` in `defineGallery`, default `false`, keeps the reviews in a build.
  App follow-up: an app that wants its reviews at its public address sets `publicReviews: true` in `fe/gallery/gallery.config.ts`.
- Fixed: a block's frame is no longer cut to what was drawn before the last change (content that arrived later fell outside it), and `live`'s frames get their stylesheet and one copy of React.
- Measured, the aims not reached: at 390 with the processor slowed four times the page is usable in 1.9 to 6.3 s over four runs (aim 2 s), the first shape stands in 7.4 to 26.6 s (aim 6 s) and 95 of 100 frames of a scroll take under 0.8 to 1.2 s (aim 50 ms). At 390 unslowed: 0.3 to 0.6 s, 1.7 to 3.0 s and 17 ms.

## 0.1.87 - 2026-12-30

- Changed: a shape is drawn live from the app's code, in a frame of the book; no picture of a shape is taken or shown. The records are read beside the components (`fe/**/shape.yaml`, `shape.json`); a layout masks its page; answers come from `fe/gallery/shared/answers.json`, the sample and its patch only.
- Added: the command `starci-gallery` (`build`, `dev`, `live`) of `fe/gallery/`, `defineGallery` from `@starci/gallery`, and the sheet `#/sheet?things=<Name>,...`. `graphql` and `vite` are its own dependencies.
- Removed: `shooter --shapes` and `--skeletons`, `readShapes`, `shapeShot`, `publicReviews`, and the book of shapes in `@starci/gallery/vite`.
  App follow-up: move the records beside their components, add `fe/gallery/` (`package.json`, `gallery.config.ts`, `shared/answers.json`) and build with `starci-gallery build`; drop `publicReviews` from `gallery/vite.config.js`.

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
