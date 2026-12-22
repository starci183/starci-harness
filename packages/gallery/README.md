# `@starci/gallery`

The screenshot gallery of a StarCi app ([contexts/project/gallery.md](../../contexts/project/gallery.md)) as one Vite config. The app's `gallery/`
folder holds the pages (`pages/<area>/<screen>/` with the shots, `screen.yaml`, `links.json`), `flows.json` and `routes.json`; this package reads them with the
design canvas (`.starcistacks/canvas`: `design.json` and the fragments of `pages/`) and shows each screen.

```js
// gallery/vite.config.js (managed by `starci app sync`)
import { defineGallery } from "@starci/gallery/vite"

export default defineGallery({ app: "starci-next", locale: "vi", allowedHosts: [] })
```

| option | meaning |
|---|---|
| `app` | the app's name (title and top bar) |
| `locale` | the app's default locale; `vi` and `en` have a table, any other reads `en` |
| `allowedHosts` | the public hosts that get the built gallery from `vite preview`: pictures and names only (`vite build --mode full` keeps the reviews). The live server answers localhost only |
| `devUrl` | the base URL of the dev app: a screen with a static route gets "Mở trên dev" |
| `pages` | the pages folder, default `pages` |
| `canvas` | the canvas folder, default `../.starcistacks/canvas` |
| `board` | the design board folder, default `board` |

`defineGallery` also sets the dev server the stack expects (the IPv4 loopback, the PNGs not watched) and Tailwind for the Grammar's stylesheet. The page
`index.html` of the app loads the entry `/@starci-gallery/main.js`.

## What it shows

- The top bar: counts ("127 màn · 0 khớp · 6 đã code chưa ghi duyệt · 121 chưa code", which add up), the width switch (1440, 390), the three views (Bản vẽ, Đối chiếu, Ảnh thật) and a legend of the dots. Đối chiếu compares the approved design frame and the real shot side by side, with a slider, as an onion skin or as a difference (a shape that differs lights up); a view that needs the missing side is disabled with its reason. A canvas page with no shot yet (drafted, or approved and not coded) shows read-only with its note. The flow map is a second view.
- The tree: areas and screens, each with the dot of its status in `design.json`: matches green, built but differs amber, stale red (the shots are not the recorded
  sha256, or an approved screen still records shots), not built grey.
- The states of a page: sibling screens named with the state suffixes of PROJECT-GALLERY-6 (`-detail`, `-empty`, `-first-visit`, `-loading`, `-error`,
  `-no-match`, `-editing`) are chips over the viewer.
- The explanation: the screen's `screen.yaml` (sections, the options considered and the UI audit table) (or the note of its canvas fragment when it has no folder yet), the overview as rows, each region with
  its `Vì sao`, `Luật` and `Grammar` lines, the flags `CHƯA RÕ` and `SAI`.

## The gallery by shape

An app that keeps `gallery/shapes/` ([PROJECT-GALLERY-11](../../contexts/project/gallery.md)) gets the view "Shape" (`#/shapes`): its blocks, pages, layouts and overlays, one record
`gallery/shapes/<kind>s/<Name>/shape.yaml` each, and for the one opened every shape as a picture with the parts it is made of, then what its review found ([PROJECT-GALLERY-12](../../contexts/project/gallery.md)) and what was weighed. Loading is no shape, so no skeleton is shown.
`gallery-shooter --shapes [<kind>s/<Name>[/<shape>] ...]` takes the pictures from the samples in `gallery/data/` (or the screens of a gallery that still has them): a block is cut out by the name of its component (a development
build keeps the names) or by `select`, a layout is the window with its `main` masked, an overlay is the dialog, menu or list its `actions` open, a page is the whole page.
`--skeletons` shoots the skeletons instead, to compare each with the shape it borrows.

## The design board

An app that keeps `gallery/board/board.yaml` ([PROJECT-GALLERY-9](../../contexts/project/gallery.md)) gets the view "Board" (`#/board`): every section of the record, area by area, with its route, the
`screen.yaml` it becomes, its "cần API" and planned marks, and each named state as two frames, 1440 and 390, side by side at one scale. A section is drawn by its module
`gallery/board/<area>/<screen>.tsx`, whose default export takes `{ state }` and composes the Grammar; each frame is its own page (`/__board/frame.html?s=&state=&w=`), mounted in
the Grammar root with the Grammar's stylesheet and then the app's token stylesheets (`tokens` of the record, app-root relative), and it reports its content height so the board
fits it. The config compiles the modules with the automatic JSX runtime and lets the dev server read the app root (the tokens). The board is a dev-server view: `vite build`
leaves it out.

## API

`@starci/gallery` exports the pure side: `parseExplain`, `linkList`, `flowList`, `noteToMarkdown`, `buildModel`, `statusOf`, `splitState`, `devPath`, `readBoard`, `boardFrameUrl`,
`LABELS`. `npm test` typechecks, lints and runs the specs of the loader (tree, statuses, counts and states of a fixture gallery with its `design.json`).
