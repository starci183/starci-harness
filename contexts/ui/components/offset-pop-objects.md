# Offset Pop objects and answers

## Job

Say, by its shape, what stands on the ground and what answers the reader, in `offset-pop` only ([the family](../../grammars/offset-pop.md), TOON-2).

## Choose

Choice `offset-pop-objects.choose.shape`: what a thing on an Offset Pop screen is drawn as. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| enter | the reader goes into it (the current lesson, a round, a booking) | `Ticket`, at most one unused on a screen | type: `action` required |
| finish | a lesson has just ended | `FinishScreen`, a job screen with no navigation | type: `ticket` and `primaryAction` required |
| earned | the progress of one chapter of at most six steps | `StickerAlbum` | development error above six |
| long | the progress of more than six steps | `Progress` | the same error |
| read | an object that is only read | `SurfaceCard` (flat), or words on the ground | judgement |

## Variants

`Ticket isUsed`: the stub is torn off and the face stamped; its `action` moves onto the stub as the second-rank button. `FinishScreen album` and
`earnedId`: the sticker that lands. There is no look prop; a sticker's `shape` and `tone` are its identity in the chapter.

The Common components drawn another way here keep their API: `Alert` (a tape across: hazard stripes for cautionary, a torn edge for negative,
a ringed mark otherwise), `Toast` (a speech bubble at the foot; it is not anchored to its cause), `Dialog` and `AlertDialog` (a tilted panel,
words straight), a bottom `Drawer` (a sheet whose grab handle is an index tab), `EmptyNotice` (icon in a dashed ring; a failed read without the
ring, one wobble; the 404 wears the broken road sign in place of the app's picture), `Skeleton` (the dashed outline of what will come), list rows
(`state: 'affirmative'` a done stamp; `edgeTone: 'accent'` with no leading a small ticket, the current one; `state: 'unavailable'` with no leading
a dashed lock ring).

## Size

None. A ticket fills its column; an album's six places share its width.

## States

`Ticket`: ready, used, loading. `StickerAlbum`: none to all earned, loading. `FinishScreen`: the last frame is the whole content; the stamp, the
tear and the sticker follow one another within 1.8 s, nothing waits for them, and reduced motion shows the last frame at once. A toast, a tape and
a row never carry their meaning in colour alone.

## Keyboard

A ticket and a finish screen hold ordinary buttons and links, in reading order; the album and the stamp are not focusable.

## Look

[offset-pop](../../grammars/offset-pop.md), and the page shapes in [its layout](../../grammars/layout/offset-pop.md).

## API

`Ticket`: `title`, `meta`, `number?`, `kicker?`, `action` (`label` and `onAction` or `href`), `isUsed?`, `isLoading?`, `labels?.used`.
`StickerAlbum`: `items` (`id`, `label`, `glyph`, `shape`, `tone`), `earned`, `label`, `isLoading?`, `labels?` (`earned`, `missing`).
`FinishScreen`: `title`, `ticket` (`title`, `meta`, `number?`, `kicker?`), `album?`, `earnedId?`, `note?`, `primaryAction`, `secondaryAction?`,
`labels?.used`.

## Owner split

Grammar owns the shapes, the order of the motion and the reading of each state. The app supplies every word, which lesson is current and what was
earned.

## Rules

TOON-1 to TOON-9 of [offset-pop](../../grammars/offset-pop.md).
