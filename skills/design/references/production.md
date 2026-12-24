# Producing the canvas: one lead, ten lanes

Everything is written in the app's `.starcistacks/canvas/` (its layout, ids and statuses are
PROJECT-GALLERY-6's) and committed on the lane's branch.

## The kit (the lead)

- `canvas.css`: copied unchanged from [kit/canvas.css](../kit/canvas.css), the board, frame, label, status and note classes.
- `tokens.css`: the app's Grammar look (the brand token names are the ones `.starcistacks/brand/brand.md` lists, [PROJECT-BRAND-3](../../../contexts/project/brand.md#project-brand-3-a-design-or-image-brief-reads-the-brand-folder-first)). Custom properties taken from the app's brand.css and the Grammar's theme hooks
  (`--bg`, `--fg`, `--fg2`, `--muted`, `--faint`, `--border`, `--sep`, `--hover`, `--fill`, `--selected`, `--accent`,
  `--accent-soft`, `--accent-text`, the `--ok`, `--warn`, `--err` and `--info` pairs, `--r`, `--r-card`, `--shadow-pop`), and one
  class per Grammar role a lane draws, named after the role in `contexts/ui/components/` (`.btn.primary`, `.btn.secondary`,
  `.input`, `.card`, `.badge` with `.b-ok`, `.b-warn`, `.b-err`, `.b-info`, `.b-neutral`, `table.t`, `.nav-item`, `.ribbon`,
  `.pop`...), so a lane draws roles, never styles.

## A brief (the lead, `briefs/<NN>-<slug>.md`)

```
# <Trang>  (gallery: <area>/<screen>, route <route>)
Mục tiêu: <the business job, in the owner's words>
Thao tác: <each backend operation by its name in the code, what it reads or writes; each missing one as cần API: <operation>>
Dữ liệu: <the fields, and 5 to 8 rows of real Vietnamese sample data>
Trạng thái: <the states of the record and which screen states of PROJECT-GALLERY-6 apply; those left out and why>
Quyền: <who may see and do what; the approvals a step needs>
Grammar: <the elements, kinds and slots to draw with; each missing one as cần Grammar: <what>>
Hành động chính: <one>
Lọc: <search, filters, sort>
Việc đổi: <the jobs added, merged, moved or dropped against today's app>
Xung đột: <source A says, source B says, follow which and why>
```

## The lane prompt (Sonnet, one page each)

"You draw the page of `.starcistacks/canvas/briefs/<NN>-<slug>.md` in the app <repo>, following
`<harness>/skills/design/SKILL.md` (Read, Place before drawing), `references/format.md` and PROJECT-GALLERY-6 item 3. Read the brief, the
operations it names in `be/`, `tokens.css` and `canvas.css`. Write only `.starcistacks/canvas/pages/<NN>-<slug>.html`:
one section per screen (the base screen, then each state of the brief), each with its 1440 and 390 frames and its note,
which is the screen's explain.md. Mark each gap as item 3 says. Preview with `node <harness>/skills/design/kit/build.mjs <app> "<Title>"` from
`.starcistacks/canvas/` (other lanes' fragments may be present), open the board in the built-in browser, read your
frames at full size and fix what looks off. Report your screen ids, the operations each uses, every `cần Grammar` and
`cần API` item, and any business question for the owner. No commit, no npm install, no python, no other lane's files."

## The assembler

[kit/build.mjs](../kit/build.mjs), run from `.starcistacks/canvas/`, joins `tokens.css`, `canvas.css` and the fragments
in `NN` order into `<app>-design.html` with an index of the screens, and refuses a fragment with a `<script>` or a section
without `id`, `data-pid` and `data-title`.

## The lead's review

At full size, every section, against PROJECT-GALLERY-6 items 2 and 3:

- [ ] the gallery id follows the state names, both widths are there, the label has the format of [format.md](format.md);
- [ ] one primary per view ([CTA-1](../../../contexts/ui/composition.md#cta-1-one-primary-per-view)), grounds and cards
      ([LAYOUT-8](../../../contexts/ui/composition.md#layout-8-words-stand-on-the-ground-a-surface-has-a-reason)), badges ([chip](../../../contexts/ui/components/chip.md));
- [ ] the 390 frame is reflowed, not shrunk, and the sample data reads as real ([CONTENT-4](../../../contexts/ui/content.md#content-4-a-drawing-carries-real-sample-data));
- [ ] the note is a whole `explain.md`.

Fix by editing the fragment or the kit, rebuild, record each drawn screen's status in `design.json`, publish
`<app>-design.html` as an Artifact (the same path for a later round, so the link stays) and record the link as `board`.

## After the drawing

The statuses of a screen, who sets each and what each records are [PROJECT-GALLERY-6](../../../contexts/project/gallery.md#project-gallery-6-an-area-can-be-drawn-before-code-the-design-canvas-mirrors-the-gallery-and-records-each-screens-design-status)
item 5. The review of the built screen is [PROJECT-GALLERY-7](../../../contexts/project/gallery.md#project-gallery-7-a-ui-change-goes-board-first-then-code-then-the-gallery-then-one-review)
item 4; its steps are [a visible change](../../starci/references/screen.md).
