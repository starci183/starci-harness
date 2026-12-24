# `@starci/gallery`

The screenshot gallery of a StarCi app ([contexts/media/gallery/](../../contexts/media/gallery)) as one Vite config. The app's `gallery/`
folder holds the pages (`pages/<area>/<screen>/` with the shots, `screen.yaml`, `links.json`), `flows.json` and `routes.json`; this package reads them with the
design canvas (`.starcistacks/canvas`: `design.json` and the fragments of `pages/`) and shows each screen.

```js
// gallery/vite.config.js (managed by its template)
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

`defineGallery` also sets the dev server the stack expects (the IPv4 loopback, the PNGs not watched) and Tailwind for the Grammar's stylesheet. The page
`index.html` of the app loads the entry `/@starci-gallery/main.js`.

## What it shows

- The top bar: counts ("127 màn · 0 khớp · 6 đã code chưa ghi duyệt · 121 chưa code", which add up), the width switch (1440, 390), the three views (Bản vẽ, Đối chiếu, Ảnh thật) and a legend of the dots. Đối chiếu compares the approved design frame and the real shot side by side, with a slider, as an onion skin or as a difference (a shape that differs lights up); a view that needs the missing side is disabled with its reason. A canvas page with no shot yet (drafted, or approved and not coded) shows read-only with its note. The flow map is a second view.
- The tree: areas and screens, each with the dot of its status in `design.json`: matches green, built but differs amber, stale red (the shots are not the recorded
  sha256, or an approved screen still records shots), not built grey.
- The states of a page: sibling screens named with the state suffixes of `contexts/media/canvas/purpose.yaml` (`-detail`, `-empty`, `-first-visit`, `-loading`, `-error`,
  `-no-match`, `-editing`) are chips over the viewer.
- The explanation: the screen's `screen.yaml` (sections, the options considered and the UI audit table) (or the note of its canvas fragment when it has no folder yet), the overview as rows, each region with
  its `Vì sao`, `Luật` and `Grammar` lines, the flags `CHƯA RÕ` and `SAI`.

## The gallery by shape

An app that keeps `gallery/shapes/` ([media/shape/record](../../contexts/media/shape/record.yaml)) gets the view "Shape" (`#/shapes`): its blocks, pages, layouts and overlays, one record
`gallery/shapes/<kind>s/<Name>/shape.yaml` each, and for the one opened every shape as a picture with the parts it is made of, then what its review found ([media/shape/review](../../contexts/media/shape/review.yaml)) and what was weighed. Loading is no shape, so no skeleton is shown.
`starci test shoot --shapes <list>` takes the pictures, against the web server that already runs. The list is `all`, or `<kind>s`, `<kind>s/<Name>` and `<kind>s/<Name>/<shape>` with commas between.
It starts this package's module `@starci/gallery/shooter-cli`; the package declares no command of its own. The pictures come from the samples in `gallery/data/` (or the screens of a gallery that still has them): a block is cut out by the name of its component (a development
build keeps the names) or by `select`, a layout is the window with its `main` masked, an overlay is the dialog, menu or list its `actions` open, a page is the whole page.
`--skeletons` beside `--shapes` shoots the skeletons instead, to compare each with the shape it borrows.

## API

`@starci/gallery` exports the pure side: `parseExplain`, `linkList`, `flowList`, `noteToMarkdown`, `buildModel`, `statusOf`, `splitState`, `devPath`,
`LABELS`. `npm test` typechecks, lints and runs the specs of the loader (tree, statuses, counts and states of a fixture gallery with its `design.json`).
