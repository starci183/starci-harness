# `@starci/gallery`

The gallery of a StarCi app's shapes. The states of an app's components (`shape.yaml` and `shape.json` beside each component under `fe/`) are no pictures: the
book draws every shape in a frame from the app's own code, with the sample's answers, without a server or an API of the app.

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
silent; no request leaves the frame. `storage` (`{ "<key>": <value> }`) is what the browser remembers when the app starts; a frame reads no other's memory, and an
action never reloads the page. A path key is `/<path>` or `<METHOD> /<path>`, a regular expression over the whole path.

**What a page that is not there or fails is drawn as.** As in Next: `notFound()` gives the nearest `not-found`, an address no route answers the one of `src/app`, and code that throws
the nearest `error` file above it, then `global-error`. What was thrown is a warning on the shape; with no error file above it the frame says it instead. `global-error` and a `not-found` above `[locale]` are drawn without the app's providers. A file address (`/gone.svg`) that the `matcher` of `proxy.ts` leaves
out gets no locale, so `[locale]` does not answer it.

**A record of an `error`, `global-error`, `loading` or `not-found` page** is drawn through the nearest such file over its `at` that imports the record's folder, when no `page` of the app
does: in the layouts over that file, an error file with an error that has a `digest`. An answer its page cannot read still wins: then the error file gets what the page threw. Where several
files draw one record, or a `page` does too, the `at` of the shape names the file: `/orders#global-error`, `#error`, `#loading`, `#not-found`, and `#error-without-digest`.

**Public files.** The frames of an app have that app's `public/`. The root of the site holds the files of the first app; what another app has otherwise lies in `/public/<app>/`, and its frames ask there.

**Which Grammar.** The frames draw with the `@starci/grammar` the app's code resolves. The copy this package brings into `fe/gallery/node_modules` draws the book round them alone. A running `live` is started again after an install.

**What a shape holds.** A page is what the page itself draws; a layout is the window with a striped place for its page; a block is itself with a small margin; an
overlay is itself alone.

**The book.** The menu filters by kind, review status and area; the wall shows each thing by its first shape; a thing shows all its shapes small, one of them
large, where it can be pressed and scrolled, with what the review found. `#/sheet?things=<Name>,...` lays every shape of the named things on one page, 390 beside
1440. Frames are made near the window, a few at once.

A public build holds no schema, no path of the computer, no source map and no environment value. The faces of `next/font/google` are fetched once into
`fe/gallery/node_modules/.cache` and served from the folder.

## Pictures of a draft

`starci test shoot -- node <fe/gallery>/node_modules/@starci/gallery/dist/shooter/cli.js --draft <module.tsx> --out <folder>`, run at the root of the app, draws a
screen that is not built yet, with the real Grammar. `--widths` takes 1440 and 390, `--scale` the device scale, `--json` writes the results.

The module lies anywhere on disk. Its default export is an object with one entry for each shape id of the record: a React element, or a component without props.
It is Grammar only: an intrinsic JSX tag, `style=` or `className=` in it is refused by file and line before a browser starts.

```tsx
import { Page, Text } from "@starci/grammar/core"

export default { empty: <Page header={{ title: "Orders" }}><Text>No order yet</Text></Page> }
```

The next app of `sides.fe.apps` marked `signIn` (else the first) lends its `node_modules`, its tsconfig `paths`, its `public/` and its `src/app/globals.css`
through its own Tailwind; the root of `sides.fe.grammar` wraps each shape. `next/navigation`, `next/link` and `next/image` are stand-ins with no router behind
them. vite comes from `fe/gallery/` or the app, and typescript from the app. A server on a free port of 127.0.0.1 lives for the run only, and no web server or api of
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

`@starci/gallery` exports the pure side: `defineGallery`, `kindOfFolder`, `SHAPE_KINDS`, `SHOT_SIZES`, `LABELS`, `galleryLocale`, `fill`, `capitalize`.
`@starci/gallery/acts` is what `starci test gallery` runs.
