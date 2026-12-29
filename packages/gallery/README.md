# `@starci/gallery`

The screenshot gallery of a StarCi app ([contexts/media/gallery/](../../contexts/media/gallery)) as one Vite config. The app's `gallery/`
folder holds the pages (`pages/<area>/<screen>/` with the shots, `screen.yaml`, `links.json`), `flows.json` and `routes.json`; this package reads them with the
design canvas (`.starcistacks/canvas`: `design.json` and the fragments of `pages/`) and shows each screen.

```js
// gallery/vite.config.js (managed by its template)
import { defineGallery } from "@starci/gallery/vite"

export default defineGallery({ app: "starci-next", locale: "vi", allowedHosts: [], publicReviews: false })
```

| option | meaning |
|---|---|
| `app` | the app's name (title and top bar) |
| `locale` | the app's default locale; `vi` and `en` have a table, any other reads `en` |
| `allowedHosts` | the public hosts that get the built gallery from `vite preview`: pictures and names, and the reviews only with `publicReviews` (`vite build --mode full` keeps everything, for its owner). The live server answers localhost only |
| `publicReviews` | `true` keeps in a normal `vite build` what the reviews say: the notes beside a thing, the badges, the statuses of the menu, why it is drawn so. Routes, source paths, samples, design frames and `devUrl` stay out. Default `false` |
| `devUrl` | the base URL of the dev app: a screen with a static route gets "Mở trên dev" |
| `pages` | the pages folder, default `pages` |
| `canvas` | the canvas folder, default `../.starcistacks/canvas` |

`defineGallery` also sets the dev server the stack expects (the IPv4 loopback, the PNGs not watched) and Tailwind for the Grammar's stylesheet. The page
`index.html` of the app loads the entry `/@starci-gallery/main.js`.

## What it shows

- The top bar: counts ("127 màn · 0 khớp · 6 đã code chưa ghi duyệt · 121 chưa code", which add up), the width switch (1440, 390), the three views (Bản vẽ, Đối chiếu, Ảnh thật) and a legend of the dots. Đối chiếu compares the approved design frame and the real shot side by side, with a slider, as an onion skin or as a difference (a shape that differs lights up); a view that needs the missing side is disabled with its reason. A canvas page with no shot yet (drafted, or approved and not coded) shows read-only with its note. The flow map is a second view.
- The tree: areas and screens, each with the dot of its status in `design.json`: matches green, built but differs amber, stale red (the shots are not the recorded
  sha256, or an approved screen still records shots), not built grey.
- The states of a page: sibling screens named with the state suffixes of `contexts/media/canvas/states.yaml` (`-detail`, `-empty`, `-first-visit`, `-loading`, `-error`,
  `-no-match`, `-editing`) are chips over the viewer.
- The explanation: the screen's `screen.yaml` (sections, the options considered and the UI audit table) (or the note of its canvas fragment when it has no folder yet), the overview as rows, each region with
  its `Vì sao`, `Luật` and `Grammar` lines, the flags `CHƯA RÕ` and `SAI`.

## The gallery by shape

An app that keeps `gallery/shapes/` ([media/shape/record](../../contexts/media/shape/record.yaml)) gets the book of shapes (`#/shapes`): its pages, blocks, overlays and layouts, one record
`gallery/shapes/<kind>s/<Name>/shape.yaml` each. It follows the system's light or dark.

- The menu is the filter: the kinds, the statuses of the reviews and the areas, each with its count; the flow map and the screens keep an entry when the app has them. On a phone a bottom bar holds the first three kinds and the faults, and "more" the rest. The search looks through every thing.
- The wall of a place: every thing as its cover, whole in a 4:3 field, with its area, its number of shapes and where its review stands.
- A thing: all its shapes at once, small, at the width chosen (desktop or phone); beside them what its review found ([media/shape/review](../../contexts/media/shape/review.yaml)) and why it is drawn so. A press opens one shape large, never blown up past its own size, with the arrows to the next (also the arrow keys), Escape to close, and the open finding under it.
- Every place, thing and shape has an address: `#/shapes/<kind>s/<Name>/<shape>`.

Loading is no shape, so no skeleton is shown.
`starci test shoot --shapes <list>` takes the pictures, against the web server that already runs. The list is `all`, or `<kind>s`, `<kind>s/<Name>` and `<kind>s/<Name>/<shape>` with commas between.
It starts this package's module `@starci/gallery/shooter-cli`; the package declares no command of its own. The pictures come from the samples in `gallery/data/` (or the screens of a gallery that still has them): a block is cut out by the name of its component (a development
build keeps the names) or by `select`, a layout is the window with its `main` masked, a page is its `main` (or `select`) to its end, without the layout round it, an overlay is the box of the dialog, menu or list its `actions` open, without what it covers.
`--skeletons` beside `--shapes` shoots the skeletons instead, to compare each with the shape it borrows.

## Pictures of a draft

`starci test shoot -- node <gallery>/node_modules/@starci/gallery/dist/shooter/cli.js --draft <module.tsx> --out <folder>`, run at the root of the app, draws a
screen that is not built yet, with the real Grammar. `--widths` and `--scale` mean what they mean elsewhere, `--json` writes the results; no other target goes with `--draft`.

The module lies anywhere on disk. Its default export is an object with one entry for each shape id of the record: a React element, or a component without props.
It is Grammar only: an intrinsic JSX tag, `style=` or `className=` in it is refused by file and line before a browser starts.

```tsx
import { Page, Text } from "@starci/grammar/core"

export default { empty: <Page header={{ title: "Orders" }}><Text>No order yet</Text></Page> }
```

The next app of `sides.fe.apps` marked `signIn` (else the first) lends its `node_modules`, its tsconfig `paths`, its `public/` and its `src/app/globals.css`
through its own Tailwind; the root of `sides.fe.grammar` wraps each shape. `next/navigation`, `next/link` and `next/image` are stand-ins with no router behind
them. vite comes from `gallery/` or the app, and typescript from the app. A server on a free port of 127.0.0.1 lives for the run only, and no web server or api of
the app is read. Each shape is written whole as `<folder>/<shape>.<width>.png` at 1440 and 390, after its fonts are loaded and two frames agree. A console error, a
failed render, an empty page or a React Flow frame without a height is a problem of the report, and any problem exits 1. A missing `playwright-core` is
installed into `.tools/gallery-shooter` of the app, as for any shoot.

Known gap:
- The layout of the app is not run: fonts of `next/font`, providers (messages, store, theme) and anything a layout puts on `<html>` are absent. A module that
  renders a component needing a provider passes that provider around it.
- Other `next/*` modules are not stand-ins, and server components and server actions do not run.
- Only the draft module is read for hand-made markup, not the modules it imports.
- Only the one next app named above is drawn with.
- A graph whose frame has no height of its own draws nothing: give it `height="content"`.

`render.ts` is the engine (front end, aliases, stand-ins, stylesheet, family root, server, browser page); `draft.ts` reads the draft module.

## API

`@starci/gallery` exports the pure side: `parseExplain`, `linkList`, `flowList`, `noteToMarkdown`, `buildModel`, `statusOf`, `splitState`, `devPath`,
`LABELS`. `npm test` typechecks, lints and runs the specs of the loader (tree, statuses, counts and states of a fixture gallery with its `design.json`).
