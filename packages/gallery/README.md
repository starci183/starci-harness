# `@starci/gallery`

The screenshot gallery of a StarCi app ([contexts/media/gallery/](../../contexts/media/gallery)) as one Vite config. The app's `gallery/`
folder holds the pages (`pages/<area>/<screen>/` with the shots, `screen.yaml`, `links.json`), `flows.json` and `routes.json`; this package reads them with the
design canvas (`.starcistacks/canvas`: `design.json` and the fragments of `pages/`) and shows each screen.

```js
// gallery/vite.config.js (managed by its template)
import { defineGallery } from "@starci/gallery/vite"

export default defineGallery({ app: "shop", locale: "vi", allowedHosts: [] })
```

| option | meaning |
|---|---|
| `app` | the app's name (title and top bar) |
| `locale` | the app's default locale; `vi` and `en` have a table, any other reads `en` |
| `allowedHosts` | the public hosts that get the built gallery from `vite preview`: pictures and names (`vite build --mode full` keeps everything, for its owner). The live server answers localhost only |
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

## The gallery by shape: drawn live from the code

The states of an app's components ([media/shape/record](../../contexts/media/shape/record.yaml): `shape.yaml` and `shape.json` beside each component under
`fe/`) are no pictures. The book draws every shape in a frame from the app's own code, with the sample's answers, without a server or an API of the app.
It lives in `fe/gallery/`, whose `package.json` names this package as its only dependency:

| command | what it does |
|---|---|
| `starci test gallery build` | writes the static book to `fe/gallery/dist`, reviews left out, and lists what cannot be drawn |
| `starci test gallery dev --port <port> [--allow-host <host>]...` | builds, then serves the folder on this computer and to the named hosts |
| `starci test gallery live --port <port>` | follows the code as it changes; 127.0.0.1 only |

```ts
// fe/gallery/gallery.config.ts: only what the tree cannot say
import { defineGallery } from "@starci/gallery"

export default defineGallery({ title: "Shop", locale: "vi", timeZone: "Europe/Paris" })
```

| field | meaning |
|---|---|
| `title`, `locale` | the product's name and the one language the book is drawn in |
| `timeZone` | the zone of the frames |
| `publicReviews` | `true` keeps the notes, the statuses and why a thing is drawn so in the built folder; default `false`. `live` always shows them. Source paths, routes and dev addresses stay out either way |
| `env` | public values that change what is drawn; every other `NEXT_PUBLIC_*` answers nothing |
| `user` | who is signed in for the samples |
| `apps.<app>.words` | a module of `fe/gallery/` whose default export is the messages, where the app joins its message files in code |
| `apps.<app>.providers` | a module exporting `Providers`, where the stack is not `src/app/[locale]/providers.tsx`; `./` means from `fe/gallery/` |

**What a frame answers.** `fe/gallery/shared/answers.json` (`{ "<operation or /path>": <answer> }`) lies under every shape; the record's `shared`, the shape's
`mock` and then its `patch` lie over it. Nothing is taken from another record. An answer nobody gives is a warning on the shape; an event stream stays open and
silent; no request leaves the frame. A path key is `/<path>` or `<METHOD> /<path>`, a regular expression over the whole path.

**What a shape holds.** A page is what the page itself draws; a layout is the window with a striped place for its page; a block is itself with a small margin; an
overlay is itself alone.

**The book.** The menu filters by kind, review status and area; the wall shows each thing by its first shape; a thing shows all its shapes small, one of them
large, where it can be pressed and scrolled, with what the review found. `#/sheet?things=<Name>,...` lays every shape of the named things on one page, 390 beside
1440. Frames are made near the window, a few at once.

A public build holds no schema, no path of the computer, no source map and no environment value. The faces of `next/font/google` are fetched once into
`fe/gallery/node_modules/.cache` and served from the folder.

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
