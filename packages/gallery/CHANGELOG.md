# Changelog

Versioned history starts at beta; earlier history is in git.

## 0.1.81 - 2026-12-26

- Changed: requires `@starci/grammar` 0.64.136. App follow-up: none.

## 0.1.80 - 2026-12-26

- Pins Grammar 0.64.135. App follow-up: none.

## 0.1.79 - 2026-12-25

- Pins Grammar 0.64.133. App follow-up: none.

## 0.1.78 - 2026-12-25

- Pins Grammar 0.64.132. App follow-up: none.

## 0.1.77 - 2026-12-25

- Pins Grammar 0.64.131. App follow-up: none.

## 0.1.75 - 2026-12-25

- Removed: the reading of a `shape.yaml` of `schema: 1`, with the export `overlayState` and the fields `screen` and `state` of a shape. A record of another number is not shot and is told that it needs `schema: 2`. App follow-up: none, every record on the apps' dev is schema 2 and no app imports `overlayState`.
- Removed: the reading of a `screen.yaml` of `schema: 1`: `readScreen` returns null for it, and the shooter does not shoot it and says it needs `schema: 2`. App follow-up: miamia rewrites its 20 files, as in `@starci/hfs` 6.18.87.

## 0.1.74 - 2026-12-25

- Pins Grammar 0.64.128: on a phone the gallery's own buttons and fields are 44 high. App follow-up: none.

## 0.1.73 - 2026-12-24

- Changed: the messages and comments name the truth that answers, `contexts/<folder>/<question>.yaml`. App follow-up: none.
- Removed: the design board: the view "Board", the option `board`, `readBoard`, `boardFrameUrl` and the frames under `/__board/`. The canvas is the one drawing.
- The state of a record reads as `starci app shape status` reads it, with two new ones: "Waiting for the owner", for a question only the owner answers, and "To be reviewed again", for a review whose pictures have changed.
- Pins Grammar 0.64.127.

## 0.1.72 - 2026-12-24

- Pins Grammar 0.64.126.

## 0.1.71 - 2026-12-23

- Pins Grammar 0.64.125.

## 0.1.70 - 2026-12-23

- Pins Grammar 0.64.124.

## 0.1.69 - 2026-12-23

- Pins Grammar 0.64.123.

## 0.1.68 - 2026-12-23

- Pins Grammar 0.64.122.

## 0.1.67 - 2026-12-23

- Pins Grammar 0.64.121.

## 0.1.66 - 2026-12-23

- Takes `@starci/grammar` 0.64.120.

## 0.1.65 - 2026-12-23

- Takes `@starci/grammar` 0.64.119.

## 0.1.64 - 2026-12-23

- Takes `@starci/grammar` 0.64.118.

## 0.1.63 - 2026-12-23

- The first-view check also reads the chips of repeated rows: more than one on a row, the same word on every row, or a chip that states no progress is reported as `CHIP` (`chip.choose.repeat`). It reminds, it never blocks.
- The shapes open on a wall of pictures with where each review stands, narrowed by kind, status and area; one of them shows 1440 with 390 beside it, its open findings first, and why it is built so in closed rows.
- Security: a public host gets the built gallery (`vite preview`), pictures and names only; the live server answers localhost only and serves the gallery folder and this package. `/@fs/` gave the whole repository to whoever had the tunnel address. `vite build --mode full` keeps the reviews.
- Fixed: Grammar's layers load first, so Core's look is whole.

## 0.1.62 - 2026-12-22

- Added: a record of `schema: 2` (parts by id, `at`, samples in `gallery/data/`); the view "Shape" shows the review and what was weighed, and a gallery with no screens opens on it.
- Fixed: the picture of a block no longer runs on over blank ground for the content a closed disclosure folds away.
- Pins raised: @starci/grammar 0.64.116.

## 0.1.61 - 2026-12-22

- Added: the gallery by shape. `gallery/shapes/<kind>s/<Name>/shape.yaml` lists what a block, a page, a layout or an overlay is made of; the view "Shape" (`#/shapes`) shows them, and `gallery-shooter --shapes` shoots each one cut out of its page. Loading is no shape and is not shown; `--skeletons` shoots the skeletons for a check.
- Pins raised: @starci/grammar 0.64.115, @heroui/react and @heroui/styles 3.2.9, react-aria-components 1.23.0.
- The first-view check of the shooter also refuses a blank band over 240px.

## 0.1.60 - 2026-12-20

- Pins raised: @starci/grammar 0.64.113.

## 0.1.59 - 2026-12-20

- Pins raised in h-batch-34: @starci/grammar 0.64.112.

## 0.1.58 - 2026-12-19

- Pins raised in h-batch-32: @starci/grammar 0.64.109.

## 0.1.57 - 2026-12-19

- Pins raised in h-batch-31-2-1: @starci/grammar 0.64.108.

## 0.1.56 - 2026-12-19

- Pins raised in h-batch-31-1: @starci/grammar 0.64.107.

## 0.1.55 - 2026-12-19

- Pins raised in h-batch-30: @starci/grammar 0.64.106.

## 0.1.54 - 2026-12-19

- Pins raised in h-batch-29: @starci/grammar 0.64.105.

## 0.1.53 - 2026-12-19

- Pins raised in h-batch-26: @starci/grammar 0.64.104.

## 0.1.52 - 2026-12-19

- Migrated `ExplainPanel` and `ScreenDocView` from removed `DisclosureList` onto `Accordion` (`allowsMultipleExpanded`, `summary`, `headingLevel={3}`) (`M10`).

## 0.1.51 - 2026-12-19

- Pins raised in h-batch-24: @starci/grammar 0.64.102.

## 0.1.50 - 2026-12-19

- Pins raised in h-batch-23: @starci/grammar 0.64.101.

## 0.1.49 - 2026-12-19

- Pins raised in h-batch-22: @starci/grammar 0.64.100.

## 0.1.48 - 2026-12-19

- Pins raised in h-batch-21: @starci/grammar 0.64.99.

## 0.1.47 - 2026-12-19

- Pins raised in h-batch-19: @starci/grammar 0.64.98.

## 0.1.46 - 2026-12-19

- Pins raised in h-batch-18: @starci/grammar 0.64.97.

## 0.1.45 - 2026-12-19

- Pins raised in h-batch-17-2: @starci/grammar 0.64.96.

## 0.1.44 - 2026-12-19

- Pins raised in h-batch-17-1-1: @starci/grammar 0.64.95.

## 0.1.43 - 2026-12-19

- Pins raised in h-batch-16: @starci/grammar 0.64.94.

## 0.1.42 - 2026-12-19

- Pins raised in h-batch-15: @starci/grammar 0.64.93.

## 0.1.41 - 2026-12-19

- Pins raised in h-batch-14: @starci/grammar 0.64.92.

## 0.1.40 - 2026-12-19

- Pins raised in h-batch-13: @starci/grammar 0.64.91.

## 0.1.39 - 2026-12-19

- Pins raised in h-batch-12: @starci/grammar 0.64.90.

## 0.1.38 - 2026-12-18

- Pins raised in h-batch-11: @starci/grammar 0.64.89.

## 0.1.37 - 2026-12-18

- Pins raised in h-batch-10: @starci/grammar 0.64.88.

## 0.1.36 - 2026-12-18

- Pins raised in h-batch-8: @starci/grammar 0.64.87.

## 0.1.35 - 2026-12-18

- Pins raised in h-batch-7: @starci/grammar 0.64.86.

## 0.1.34 - 2026-12-18

- Require `@starci/grammar@0.64.83`.

## 0.1.33 - 2026-12-18

- Require `@starci/grammar@0.64.81`.

## 0.1.32 - 2026-12-18

- Require `@starci/grammar@0.64.80`.

## 0.1.31 - 2026-12-18

- Require `@starci/grammar@0.64.78`.

## 0.1.30 - 2026-12-16

- Added: `@starci/gallery/shooter` and `@starci/gallery/shooter-cli` shared Playwright gallery shooter engine (`runGalleryShooter`, `gallery/shoot.json` / `gallery/fixtures/` / `gallery/screens/` declarative entries, session locking + guest mode, GraphQL/REST/clock/`--local-web` arrangement, and reusable viewport/Playwright helpers).

## 0.1.29 - 2026-11-26

- Changed: requires @starci/grammar 0.60.3 (sideways strips fade their end; the selected tab opens clear of the strip's fade).

## 0.1.28 - 2026-11-26

- Changed: requires @starci/grammar 0.59.4 (tech logo icons in the Mermaid diagram).

## 0.1.27 - 2026-11-25

- Changed: requires @starci/grammar 0.59.3 (MermaidDiagram always opens the whole drawing, contain-fitted and clear of its controls row).

## 0.1.26 - 2026-11-25

- Changed: requires @starci/grammar 0.59.2 (EmptyNotice buttons at 40px, the Section head wraps its action at 390px).

## 0.1.25 - 2026-11-25

- Changed: requires @starci/grammar 0.59.1 (the overlay description is a `div`).

## 0.1.24 - 2026-11-24

- The screenshot gallery of a StarCi app as one Vite config.
