# Brand, pictures, shapes

## The brand

`.starcistacks/brand/` is what every design and picture starts from: read all of it first, shots and references included. `brand.md` names colour tokens, never values; `illustration.yaml` is the art direction, the one sheet with colour values (quote them: ` #` starts a YAML comment). The product's colours live once, in `modules/brand/brand.css`.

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

A picture already in use is redrawn under a **new key** (`…-v2`), and the code that shows it changes with it: keys are not hashed, so the old one stays cached. An approved picture is never overwritten.

Pictures and video live in `statics/`, not beside code; code holds keys, never URLs. A supplied photo names its source and permission in the commit; a real person on it needs their permission.

## Shapes and drawing a screen first

`shape.yaml` and `shape.json` lie beside the component, are written in English and change with it. `starci check shape-pick` checks them. A screen is drawn before its data is wired only when somebody asks:

1. Write the record of each part drawn and a draft module outside the app, Grammar components only.
2. `starci test shoot -- node <shooter> --draft <module> --out <folder>` from the app root; the shooter is in `@starci/gallery`.
3. Open every picture, 390 before 1440; then have an agent that did not draw it name the three weakest spots, from the pictures alone. Mend and shoot again.

A redrawn page is not a copy of its present layout. An old canvas drawing of it is removed with its brief and `design.json` row. No app has to keep a gallery.
