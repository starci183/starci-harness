# Brand, pictures, shapes

## The brand

`.starcistacks/brand/` is what every design and picture starts from: read all of it first, shots and references included. `brand.md` names colour tokens, never values; `illustration.yaml` is the art direction, the one sheet with colour values (quote them: ` #` starts a YAML comment). The product's colours live once, in `modules/brand/brand.css`.

`references/pages/` holds the pages the owner approved, each as `<page>.1440.webp` and `<page>.390.webp` with sample data only. They are the measure of every page drawn after them. One enters or is replaced on the owner's word alone, and a picture of one app never lies in the repository of another.

A changed brand is the owner's choice, and reaches further than the file:

- raise the `version` of the base: every picture of an older version is drawn again;
- where the app keeps a canvas: `node node_modules/@starci/hfs/runtime/scripts/hfs/canvas-tokens.mjs`, commit the result;
- look at the screens that show the brand;
- a new typeface: change the one font module, then read the computed `font-family` and the console on the served page. A build or gallery picture does not show a content-security fault.

## A picture

Only this road, so that pictures stay alike and can be drawn again: no other image tool, site, API key or chat prompt. It needs the Codex signed in on this computer; without it, say so and stop.

1. Write `.starcistacks/brand/shots/<name>.yaml`. The brand holds what every picture shares, the shot only what this one has; no character, mark, text or person the brand does not name.
2. `starci app draw <name>` and read the prompt.
3. `starci app draw <name> --execute`.
4. Open it at full size against the printed list. A failure changes the shot or brand (`--execute --redraw`), not the list; after the third, show the nearest and what fails.
5. `approvedBy` in its `.prompt.yaml` takes the name of who looked, on their word, never yours.
6. Commit the `.webp` and its prompt file, not the large PNG.

A redrawn picture keeps its name and replaces the old file. `app draw --redraw` draws over a draft only: remove an approved picture and its prompt file first, on the owner's word. The storage job of the app's stack uploads with `Cache-Control: no-cache`, so a browser asks again and takes the new one. An object uploaded without that header keeps what it had until it is uploaded again, and a CDN that overrides the header needs a purge: say either in the report.

Pictures and video live in `statics/`, not beside code; code holds keys, never URLs. A supplied photo names its source and permission in the commit; a real person on it needs their permission.

## Shapes and drawing a screen first

`shape.yaml` and `shape.json` lie beside the component, are written in English and change with it. `starci check shape-pick` checks them. A screen is drawn before its data is wired only when somebody asks:

1. Write the record of each part drawn and a draft module outside the app, Grammar components only.
2. `starci test shoot -- node <shooter> --draft <module> --out <folder>` from the app root; the shooter is in `@starci/gallery`.
3. Open every picture, 390 before 1440; then have an agent that did not draw it name the three weakest spots, from the pictures alone. Mend and shoot again.

A canvas drawing the new page made untrue is named in the report; removing it is asked. No app has to keep a gallery.
