# Brand sheet

How an app looks and sounds, and how each of its pictures is made: one folder, `.starcistacks/brand/`, that every design or picture starts from.
It restates no token value and no grammar rule: the colours are the app's own token names, the components are the app's Grammar.
The Work record beside it (`index.yaml`, [work.md](work.md) PROJECT-WORK) is the owner's decision; the other files are the sheet an agent works from, and they point at that record instead of copying it.

**To make a picture:** write `shots/<name>.yaml` (PROJECT-BRAND-2), read the prompt with `starci app brand draw <name>`, draw it with `--execute`, then look (PROJECT-BRAND-6).

## PROJECT-BRAND-1 An app carries its brand sheet in `.starcistacks/brand/`, written once by scaffold and edited by the app

`.starcistacks/brand/` at the app root (slot `app.starcistacks.brand`; a reserved folder, never an environment) is tracked and holds:

| file | holds |
|---|---|
| `brand.md` | the product's name, the brand colour tokens by NAME (the token names of the app's theme file, such as its `brand.css`; never a value, so a retheme never leaves the sheet stale) and the voice and tone |
| `illustration.yaml` | `basePrompt`: the art direction of every picture and its version (PROJECT-BRAND-2). The one place it is written |
| `illustration.md` | what a field cannot say: why the pictures look so, who the characters are, what is right about each reference. It copies no field |
| `media.yaml`, `media.md` | the same for other media, as named bases: the starter holds `social-image`, `video-broll` and `presenter`. Optional |
| `references/` | one to three pictures the owner approved (PNG or WebP). A base names each one with what it is there for |
| `shots/` | one YAML a picture: what this picture shows and where it stands |
| `index.yaml`, `assets/` | the Work record of the brand direction and its drawings ([work.md](work.md)), of an app that keeps one |

**Scaffold once, never managed.** `starci app scaffold` writes the starter from `templates/app/skeleton*/.starcistacks/brand/` with the project
name filled and placeholders (`TODO(brand)`) where the app decides; it has an empty `references/` and one example shot. No template renders it and no check compares
it, because an app must be able to edit its own brand: it is an app-owned starter, like the rest of the skeleton, not a managed file. The managed
`.gitignore` block re-includes it (`!.starcistacks/brand/**`), so the references are tracked beside the sheet. An app that predates the folder
copies the starter from the template once.

## PROJECT-BRAND-2 A picture is a brand and a shot, and its prompt file says which

The brand is what every picture shares; the shot is what only this one has. A fact stands in one of them. "Thick black ink" said in a shot is a brand that drifts; "at a desk" said in a brand is
a desk in every picture.

**The brand**, `basePrompt` of `illustration.yaml` (and each base of `media.yaml`):

| field | says | weak | strong |
|---|---|---|---|
| `version` | raised with every change of a field below; every picture of an older version is drawn again | | |
| `medium` | what it is made with, as a craftsman would name it. The one must beside the version | modern illustration | hand-inked comic, printed on an old offset press |
| `line` | weight, colour, where it breaks | clean lines | thick uneven ink outside, thinner broken lines inside |
| `colour` | every colour in words and as a value, and the one accent | brand colours | cream `#FFF6E9`, ink `#1C1524`; hot pink `#FF3593` on one thing only |
| `texture` | the surface, and where it may be | some grain | halftone dots in shadow only |
| `light` | where it comes from, what a shadow is made of | nice lighting | one key light, upper left; shadow is dots, never a gradient |
| `shape` | proportions and silhouette | cute | very large heads, tiny bodies, one silhouette each |
| `characters` | by name: what it looks like, mark by mark, and what it is like | a friendly mascot | one orange patch over the right eye, coral scarf; quick, eager |
| `references` | `{ file, use, keep }`: the picture, what to take from it, `strict` (copy it exactly) or `loose` (the feeling only) | "like this" | the faces and markings, strict |
| `negative` | what no picture of the app ever shows | ugly, bad | 3D render, airbrush gradient, a second tail |

A model reads no token, so this is the one sheet that holds colour values; `brand.md` keeps the names, and a retheme changes both and raises the version.

**The shot**, `shots/<name>.yaml`. Only `subject` is a must; what is left out is the model's to choose, so leave out what does not matter and say what does:

| field | says |
|---|---|
| `subject` | who or what, doing what, in one sentence. It names each character that is there: one it does not name stays out |
| `story` | what happened a second ago, or is about to. This is what makes a picture more than a pose |
| `composition`, `camera` | what stands where, what is big, where the eye ends; how high and how close |
| `pose`, `expression` | a text, or a text for each character by name |
| `setting`, `light` | where it is, and how little of it is seen; what this light adds to the brand's |
| `empty_space` | the part kept calm, for words the page lays over it |
| `negative` | what this subject invites and must not have |
| `ratio` | `"3:2"`; the `ratio` of `illustration.yaml` when it is left out |
| `place` | `key` (its staticsKey without the extension; `illustrations/<name>` when left out), `at` (where it stands) and `sizes` (the width it is shown at). Where a page may carry a picture at all: [illustration.choose.place](../ui/pick/recognise/illustration.place.yaml) |
| `base` | a base of `media.yaml`; `illustration` when it is left out |

**The negative list.** Name things an eye can find: "text on the book spines", not "bad quality". Take them from three places: what the medium is mistaken for (a comic: 3D render, soft gradient), what
the model gets wrong (extra limbs, a mark on the wrong side), and what the subject invites (a classroom: words on the board). What no picture may have goes in the brand, the rest in the shot.
When a drawing goes wrong, add what you saw to the list before you draw again.

**Quotes.** ` #` starts a comment in YAML, and a comma inside `{ }` or `[ ]` starts the next entry. A text that holds a colour, or a comma inside braces, stands in quotes. `starci app brand draw` refuses a sheet that lost
a colour that way.

**A base in one text.** `{ version, text }` in place of the fields is a base too: the text as it is, a blank line, then the shot. With the fields, the command writes the block itself, in the order of the table above.

**The prompt file.** Beside each picture under `statics/` ([statics.md](statics.md) PROJECT-STATICS-1) stands `<name>.prompt.yaml`, written by the command:

```yaml
basePrompt: { name: illustration, version: 3 }   # the base and the version it was drawn from
shot: shots/not-found.yaml
references: [{ file: references/two.png, sha256: ... }]   # the bytes that were sent
subject: ...                                      # the shot's
prompt: ...                                       # the whole text: the base's block, a blank line, the shot
model: codex image_gen
ratio: "1:1"
aiGenerated: true
approvedBy: null                                  # a draft, until a person who looked at it writes their name
```

The gate (R437, enforcer `brand`, owner `@starci/hfs` `runtime/scripts/hfs/rules/brand.mts`) judges the sheets and the prompt files it finds under `statics/`:

- `HFS_BRAND_INVALID` (an error): `illustration.yaml` or `media.yaml` is not YAML, or a base in it is neither `{ version: <integer from 1>, text: <non-empty> }` nor a `version`, a `medium` and fields of the form above; or a
  name in `bases` is not lowercase kebab-case, or is `illustration`.
- `HFS_BRAND_PROMPT_INVALID`: a `statics/**/*.prompt.yaml` exists and the app has neither sheet; or a prompt file is not YAML, has no `subject`, names a base no sheet defines, records no `basePrompt.version` or
  one other than that base's current one, or its `prompt` does not start with that base's current block. The message says which.

`HFS_BRAND_PROMPT_INVALID` is a warning in `--env local` (the brand moves while pictures are redrawn) and an error in `--env prod`, the same
pattern as the gallery rules ([gallery.md](gallery.md) PROJECT-GALLERY-1). An app with no prompt file has no finding. No check reads a shot, or whether anybody looked at the picture: that is held by review.

## PROJECT-BRAND-3 A design or image brief reads the brand folder first

Before it draws a screen or writes a shot, an agent reads `.starcistacks/brand/` whole: `brand.md` for the name, the token names and the voice, `illustration.yaml` and `illustration.md` for the look and its
reasons, the reference pictures, and the shots there are, so that a new one is their sibling. `/claude-design` ([skills/claude-design/SKILL.md](../../skills/claude-design/SKILL.md)) and the UI flow of the harness skill
([skills/starci/references/ui-on-grammar.md](../../skills/starci/references/ui-on-grammar.md)) start there. In a design a colour is named by its token, never by a value.
The gallery and canvas rules ([gallery.md](gallery.md) PROJECT-GALLERY-6, PROJECT-GALLERY-7) decide how a page is approved; this page decides what its pictures are made from.

## PROJECT-BRAND-4 The brand is one source: the site, the app and the canvas read the same colours

An app has ONE brand token file, `modules/brand/brand.css` of its front end (code rule [FE-CSS-3](../code/fe/ui.md#fe-css-3-colour-lives-in-one-brand-file)); the
marketing site, the console and every other web app import it through their one global stylesheet ([FE-CSS-4](../code/fe/ui.md#fe-css-4-one-global-stylesheet-per-web-app)),
and their 404, 500 and offline pages are the same shared components ([FE-STATE-PAGES](../code/fe/ui.md#fe-state-pages-one-page-per-system-state)). The canvas
([gallery.md](gallery.md) PROJECT-GALLERY-6) follows the same source:

- `.starcistacks/canvas/tokens.css` is generated from the brand file by `node node_modules/@starci/hfs/runtime/scripts/hfs/canvas-tokens.mjs` (`--check` writes nothing and exits 1 when it is stale): a stamp line (the brand file's path and the sha256 of its text), then the brand layer byte for byte. Run it after every brand change and commit the result.
- A canvas generator under `.starcistacks/canvas/gen/` holds no colour literal (a hex, a colour function, a named colour in a colour property, a Tailwind arbitrary or palette colour class); it writes `var(--token)` over `tokens.css`. The claude-design copy `gen/kit/` (the board's own chrome) is outside the rule.

Enforced by (R445, `packages/hfs/runtime/scripts/hfs/rules/brand-one.mts`):

- `FE_BRAND_NOT_ONE`: the web apps of a front end have no `modules/brand/brand.css`, or more than one.
- `FE_BRAND_CANVAS_LITERAL`: a canvas generator writes a colour literal.
- `FE_BRAND_CANVAS_TOKENS_STALE`: `.starcistacks/canvas/tokens.css` is absent or is not what the brand file generates.

The colour literals in TypeScript, in CSS and in inline styles are the lint of R61 ([FE-CSS-3](../code/fe/ui.md#fe-css-3-colour-lives-in-one-brand-file): eslint `no-raw-brand-value`, which also refuses a Tailwind arbitrary named colour and a default-palette class, and stylelint `raw-brand-value`, which also refuses a named colour in a colour property).

## PROJECT-BRAND-5 One module loads the typeface, `<body>` carries it, and the app serves it

One module of the app's brand code holds the face (`modules/brand/font.ts`, or the brand package several apps share), and the root layout puts its class on `<body>` once:

```tsx
// modules/brand/font.ts
import { Inter } from "next/font/google"   // next/font/local for a font file of your own

const brandFont = Inter({ subsets: ["latin", "vietnamese"], variable: "--font-sans", display: "swap" })

/** The class of `<body>`: it defines `--font-sans` and sets the family. */
export const brandFontClass: string = `${brandFont.variable} ${brandFont.className}`

// the root layout, and the document `global-error.tsx` draws in its place
<body className={brandFontClass}>
```

- **`<body>`, once.** Every page inherits it, and so does every overlay, which is portalled to `<body>`. The class carries `className` beside `variable`, because an overlay outside `GrammarRoot` inherits a family and does not read the variable.
- **`--font-sans` is the only name.** Grammar reads it and nothing else. No component, page or stylesheet names a font family, and no CSS sets the variable again beside the module. A demo that draws another company's product keeps that product's face.
- **`vietnamese` is always among the subsets** when the app has Vietnamese: a subset that is not listed is not preloaded, so the marked letters show in the fallback face first.
- **The app's own origin.** Next fetches the face at build and serves it with the app: no link, `@import` or preconnect to `fonts.googleapis.com` or `fonts.gstatic.com`.
- **A page with a Content-Security-Policy says `font-src 'self'`**, exactly that.
- **Which face is the brand's choice.** Core's theme is drawn for Inter. An app that wants the system face says so on purpose, in this module or in its brand sheet.

Why the policy line: the public Harness Monitor sent `default-src 'none'` with no `font-src`, so the browser refused every font file and drew the page in Arial while the code was right. No build, test or
gallery picture showed it, because the pictures were taken without the policy. So the proof is the served page: the computed `font-family` is the brand's face, and the console has no policy error.

Enforced by R464 (`FE_FONT_LOAD`, `packages/hfs/runtime/scripts/hfs/rules/font-load.mts`), an error in `--env local` and `--env prod`, at `--level dev` too: a Google Fonts URL, a
`next/font/google` call without `vietnamese` in an app that has Vietnamese, and a page policy that refuses the app's own font files. What one file shows is lint, in the editor:
`starci-fe/next-font-owner` (`next/font` imported outside `brand/font` and the root layout), `starci-fe/no-raw-font` (a family in a class, a style or an SVG attribute) and stylelint
`starci/token-only` (a family in a stylesheet). A Grammar `<Fragment reason>` region and its `*.fragment.css` keep their own face.

## PROJECT-BRAND-6 Every picture of a project is drawn by `starci app brand draw`

One road: a brand, a shot, this command. No picture of a project comes from another image tool, a design connector, a website, an API key, or a prompt typed into a chat, because then nobody can
draw it again and no two look alike. A product feature that makes pictures for its customers is the product's code, not a picture of the project. A moving clip has no command yet; its prompt file names its base all the same.

1. **Write the shot**, then `starci app brand draw <name>`. It draws nothing and prints the prompt. Read it as the painter will: could two people paint two different pictures from it where it matters?
2. **`starci app brand draw <name> --execute`** hands the prompt and the reference pictures to the Codex CLI of this machine (`codex`, signed in with `codex login`), which draws on the person's own plan. The harness reads no
   key and no sign-in file. When Codex is missing, stops or gives no picture, the command says so and writes nothing; there is no second road.
3. **Look.** Codex has no field for what must not be there: the negative list is only words in the prompt, and a model overlooks words. So the command prints the list, and you open the picture at full size and look for each item, then:
   - at the size of its `place`: does the subject still read?
   - beside each `strict` reference: the same face, the same marks on the same side, the same clothes?
   - the story, before you read the shot again: is it there?
   - the empty space: is it empty?
4. **Draw again** when one fails: change the shot or the brand, never only the luck. `--redraw` replaces a draft.
5. **A person approves**: they write their name in `approvedBy`. An approved picture is never drawn over. A new one takes a new key (`place.key: illustrations/not-found-v2`, PROJECT-STATICS-1), and the person sees both before the old one goes.

**The margin is measured, not asked for.** A model told to leave 10 % leaves 0 to 3 %. So `margin: 10` on a base (percent of the shorter side, on each side) is not in the prompt: after the drawing the
command measures the picture. A subject too close to an edge is made to fit and set in the middle, on the picture's own ground; one that has its margin stays where Codex drew it, so an empty side kept for words
survives. A scene that fills its frame has no plain ground to take a margin from: the command says so and leaves it, and its shot says `margin: 0`.

**Two files.** The `.webp` is no wider than twice the largest of the shot's `sizes` and under 2 MiB: commit it with its prompt file. The large PNG beside it is for your eyes; it is not committed. Both steps use the
app's own `sharp`; an app without it is told so before anything is drawn.

**A colour stands in quotes.** In YAML ` #` starts a comment, so `colour: cream #FFF6E9, ink` reads as `cream`. The command refuses such a sheet; write `colour: "cream #FFF6E9, ink"`.

**Worked example.** An app whose characters are a fox and a bear needs its 404 page.

```yaml
# shots/not-found.yaml
subject: the fox alone, on a stack of books at an empty shelf, reaching for a book that is not there
story: she was sure it stood here; the gap in the row is exactly one book wide
composition: the fox left of the middle, leaning far into the gap on the right; the gap is where the eye ends
pose: { fox: "on tiptoe, one paw in the gap, tail up for balance" }
expression: { fox: "puzzled and a little cross, one ear down" }
setting: one shelf with a few plain book spines, nothing behind it
empty_space: a calm margin on every side
negative: [the bear, titles on the book spines, question marks, tears]
place: { key: illustrations/not-found, at: the 404 page, sizes: { "1440": 160, "390": 120 } }
```

The page says "not found"; the picture says how that feels, with no word in it. The negative list names the bear because the brand describes him too, the spines because a book invites a title, and the question mark because it is
the first thing everybody draws here. Nothing in the shot says ink, dots or cream: that is the brand's, and the next picture gets it for nothing.
