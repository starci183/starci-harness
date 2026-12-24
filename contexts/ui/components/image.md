# Image

Contract: [Image](../../grammar/contract.md#image). Vendor: none (a native `img` in a reserved box).

## Job
Show one picture that carries content, in a box that holds its ratio before the bytes arrive.

## Choose

Which component: [pick/read/image.element](../pick/read/image.element.yaml) `image.choose.element`.

`MediaRow` holds a `Video`, an `Image`, an `Illustration` or a product frame. `Image measure` bounds a picture to the reading width.

Choice `image.choose.ratio`: which ratio the box claims. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| square | an avatar-like or catalogue-grid picture, a logo | `1:1` | judgement |
| photo | a photograph or a screenshot of a landscape page | `4:3`, or `16:9` for a wide scene or a video still | judgement |
| tall | a phone screenshot, a portrait, a story | `3:4`, or `9:16` for a full-height phone frame | judgement |
| banner | a strip across a page head or a promotion | `21:9` | judgement |
| unknown | the file's shape is not known when the page is written (an upload) and a jump on arrival is acceptable | `auto` | judgement |

Choice `image.choose.fit`: how the picture fills the box.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| crop | the picture may lose its edges: a photograph | `cover` (the default) | judgement |
| whole | nothing of the picture may be cut: a logo, a screenshot, a diagram | `contain` | judgement |

Choice `image.choose.source`: where the file is named.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| static | the file is one of the app's statics (`statics/` at the repository root, mirrored to object storage) | `staticsKey`, resolved by the `StaticsProvider` the app mounts once | `STATICS_KEY_UNRESOLVED` in development |
| url | the URL is data already resolved: an upload, a record's `imageUrl` | `src` | judgement |
| sizes | several widths of the file exist | `renditions` (`{ src or staticsKey, width }`, or `density`) and `sizes`, with the file of the smallest width as the source | judgement |

## Use
- `caption` makes the picture a figure; `zoom` (the open and close labels) lets the reader open it larger. `plate="none"` is for cut-out art with an alpha channel (a logo).
- The app bounds the width with its layout (a column, a grid track); the picture takes its host's width.
- `alt` is the words a person who cannot see it needs; `""` only for a picture the words already state.
- **The first screen's picture** takes `loading="eager"`, which paints with its bytes and waits for no script, so an app needs no global CSS to show its hero early. `fetchPriority="high"` is for the one picture that is the page's largest paint, `low` for
  an eager picture that can wait.

## A collection of files: MediaGrid

`MediaGrid` draws the files of a collection as previews (`layout="grid"`) or as rows (`layout="list"`). The item's name is the button that opens the app's detail (`onOpen`); `meta` is one line of facts, `source` the link back to the record that uses the file,
`selectedId` marks the open one. The detail is the app's `Drawer`, never a card in the grid.

## Rules
A11Y-2, MOTION-2; lint `starci-grammar/no-raw-media` (R442) (R338).
