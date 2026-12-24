# Video

Contract: [Video](../../grammar/contract.md#video). Vendor: none (a native `video`; hls.js and dash.js for streams).

## Job
Play one video in a box that holds its ratio, loading nothing until it is near the reader.

## Choose

Which component: [pick/read/video.player](../pick/read/video.player.yaml) `video.choose.player`.

Choice `video.choose.sources`: which files the author lists, in the order of preference. The first source the browser can play is the one it loads.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| clip | a short recording (a demo, a lesson clip, a product loop) | `video/webm` then `video/mp4`: both containers, the lighter first | judgement |
| long | a long recording, or one that must adapt to the connection | an HLS playlist (`application/vnd.apple.mpegurl`): native in Safari, hls.js elsewhere; then an MP4 as the last resort | judgement |
| dash | the media only exists as an MPEG-DASH manifest (`application/dash+xml`) | that source, dash.js plays it; list a file after it when one exists | judgement |

Choice `video.choose.behaviour`: how the video starts.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| watch | the reader came to watch | `controls` (the default), a `poster`, no `autoPlay` | judgement |
| ambient | a muted loop that carries no information (a background) | `autoPlay` `loop` and `controls={false}`; the browser may refuse it and the poster stays | judgement |
| first screen | the video is in the first screen | `loading="eager"`; every other video keeps `lazy` | judgement |

Choice `video.choose.captions`: what the speech has.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| spoken | the video has speech or relevant sounds | a `tracks` entry of kind `captions` (WebVTT), `isDefault` on the app's language | judgement |
| translated | the speech is translated for other readers | one `subtitles` track per language, each with `srcLang` | judgement |
| silent | nothing is said or heard | no track; never a placeholder track | judgement |

Choice `video.choose.ratio`: `16:9` (the default) for a landscape recording, `9:16` for a phone recording, `1:1` for a square one; the ratio
of the file, never a crop.

A picture drawn by code instead of read from a file is a `CompositionPlayer` ([contract](../../grammar/contract.md#compositionplayer)): it has no controls of its own, so the app's own controls drive its `ref`.

## Use
A source, a track and the poster name their file by `src` or by a `staticsKey` ([image](image.md) `image.choose.source`). `title` is the video's accessible name. The app bounds the width with its layout, and passes the words of the
notices in `labels` in its locale (English by default).

## Rules
A11Y-2, MOTION-2; lint `starci-grammar/no-raw-media` (R442).
