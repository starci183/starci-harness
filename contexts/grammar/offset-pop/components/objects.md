# Offset Pop objects and answers

## Job

Say, by its shape, what stands on the ground and what answers the reader, in `offset-pop` only ([the family](../README.md), TOON-2).

## Choose

Which component: [pick/state/offset-pop-objects.shape](../pick/state/offset-pop-objects.shape.yaml) `offset-pop-objects.choose.shape`.

## Variants

`Ticket isUsed`: the stub is torn off and the face stamped; its `action` moves onto the stub as the second-rank button. `FinishScreen album` and
`earnedId`: the sticker that lands. `FinishScreen note`: one line on the torn stub, what the reader takes along; without it no stub is drawn.
There is no look prop; a sticker's `shape` and `tone` are its identity in the chapter.

The Common components this family draws another way (`Alert`, `Toast`, `Dialog`, `Drawer`, `EmptyNotice`, `Skeleton`, list rows) keep their API; how they look is
[look.md](../look.md).

## Size

None. A ticket fills its column; an album's six places share its width, the caption 8 under them. The parts of a finish screen stand a section apart (24), its buttons at the bottom.

## States

`Ticket`: ready, used, loading. `StickerAlbum`: none to all earned, loading. `FinishScreen`: the last frame is the whole content; the stamp, the
tear and the sticker follow one another within 1.8 s, nothing waits for them, and reduced motion shows the last frame at once. A sticker never
carries its meaning in colour alone.

## Keyboard

A ticket and a finish screen hold ordinary buttons and links, in reading order; the album and the stamp are not focusable.

## Look

`Ticket` is two pieces of one paper joined by a dashed line, bitten on both sides where they join, with the hard shadow and a large number; used, the stub hangs below with a toothed
edge and a round mint stamp stands on the face. `StickerAlbum` is a row of six places, each sticker tilted, a dashed hole where one is missing. The pages that hold them
are in [the layout](../layout.md).

## API

`Ticket`: `title`, `meta`, `number?`, `kicker?`, `action` (`label` and `onAction` or `href`), `isUsed?`, `isLoading?`, `labels?.used`.
`StickerAlbum`: `items` (`id`, `label`, `glyph`, `shape`, `tone`), `earned`, `label`, `isLoading?`, `labels?` (`earned`, `missing`).
`FinishScreen`: `title`, `ticket` (`title`, `meta`, `number?`, `kicker?`), `album?`, `earnedId?`, `note?`, `primaryAction`, `secondaryAction?`,
`labels?.used`.

## Owner split

Grammar owns the shapes, the order of the motion and the reading of each state. The app supplies every word, which lesson is current and what was
earned.

## Rules

TOON-1 to TOON-9 of [offset-pop](../README.md).
