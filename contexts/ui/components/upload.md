# Upload: Dropzone (`@starci/grammar/core/ext/dropzone`)

Contract: [Upload](../../grammar/contract.md#upload), [FileDropzone](../../grammar/role/file-dropzone.yaml). Library: react-dropzone, an optional peer pinned in `contexts/stack/pins.yaml`: an app that uploads installs it. How it is drawn: [core](../../grammar/core/look.md#marks-and-media),
[offset-pop](../../grammar/offset-pop/look.md#marks-and-media).

## Job
Take files and folders from the reader for the app to upload, and show each upload until it is done. Apps use this extension for every upload but one picture (`FileDropzone image`, below), never `react-dropzone` or another upload library (`DNA-COMMON-NO-GRAPH-OR-MOTION-LIBRARY`). The upload itself (a presigned PUT, the queue, the retry) is the
app's; the zone gives it the files and draws the status the app reports.

## Choose

Which component: [pick/choose/upload.role](../pick/choose/upload.role.yaml) `upload.choose.role`.

`FileDropzone` without `image` is only for a file that is sent with its form's own submit and is never uploaded on its own. The files of a `FileButton` go to the same upload as a zone's.

## One image
`<FileDropzone label prompt image={{ src, alt, progress, onRetry, labels }} onFilesChange />` (`@starci/grammar/common`). The app uploads: it gives `src` (its own object URL while the upload runs), `progress` (0..100), and on failure `errorMessage` with `image.onRetry`. A command of the app ("Remove") goes in the same `Cluster`.

## API
- `onFiles(files)`: the accepted files of one drop or pick, each `{ file, path }` with its path relative to what was dropped (`photos/2026/a.jpg`); a folder is walked into its files.
- `accept` (a MIME type to its extensions, `{ "image/*": [".png", ".jpg"] }`), `maxSize` (bytes), `maxFiles` (more than it refuses the whole drop), `multiple` (default true), `folders` (the folder picker beside the file picker, default true; never with `multiple={false}`).
- `target`: where the files go, in the drag-over title. `items`: the app's uploads, `{ id, name, type?, status, progress? }` with `status` one of `waiting | uploading | done | error`; `onRetry(id)` puts the retry on a failed row.
- `labels`: every word, English by default; words with a number or a name are functions, so the app owns its plurals.

A file refused says why in words, and the accepted files of the same drop still reach `onFiles`.
