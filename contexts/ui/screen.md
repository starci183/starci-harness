# A screen

You compose it from the Grammar. How it is arranged, what is large and what becomes a picture is yours.

## What holds on every screen

- **True.** Nothing stands there that the data, the code or the brand cannot show: a figure, a state, a name, a logo, an icon per item, a promise. A state colour is only for what the system reported.
- **In sight.** An error, a cost, what cannot be undone, what is required and what waits on the reader are never behind a press or cut short.
- **In words.** What happened, to whom and what comes next, in the reader's words.
- **Nothing lost.** A redrawn page still does everything the page did, at 390 as at 1440, by keyboard and with larger text.

## Where it goes flat though every check passes

- **One thing leads**: what the reader came for stands first, and everything else is quieter. It is what stays broken unless this person acts, not the first of the list: what the system will try again by itself stands lower. Where all rows weigh the same, only pills and buttons stand out, and nothing is urgent.
- **A row is a name, one line, at most one state.** A fact stands once, not as a tint and a pill, a badge and a word. Colour is for what needs somebody; "done" is plain text.
- **What repeats becomes one picture.** Rows that each hold times, amounts or states share one axis, so a glance finds the odd one. Only where that answers what the reader asks: a list one looks a name up in stays a list. Look first at what the data already keeps and the page never showed.

## In this order

1. Look at the page as it runs, and list what it does, before the first edit. Then arrange it from what the reader came for, as if it were new: a redrawn page is not a tidier copy of its present layout. This choice decides how good the page gets; polishing the old arrangement does not.
2. **Sketch before code, and go round until the sketch is good.** Three static pages outside the repository, at 1440 and 390, of what the code can build: the data the page gets today, the actions it has, and the parts of the installed Grammar with the markup and CSS taken from the running page. The doc comments of the installed Grammar say what each component is for and when to take it: `node_modules/@starci/grammar/dist/core/<tier>/<Component>/index.d.ts` (Offset Pop: `dist/offset-pop/`). A part the Grammar lacks is named as such on the sketch. They differ in what leads and in what becomes a picture, not in spacing or colour. Two fresh agents (step 8) look at them beside the page of today.
   - The best is below 8 from either: go round again with another arrangement drawn from what they missed, not a polish of the last one, and ask two new agents.
   - 8 or more from both: build that one.
   - Five rounds without it: build the best, and say its figures and what was missed.
3. `starci app add <kind> <name>` lays down a new part (page, layout, overlay, block, composite, branch, leaf); `starci app slot <path>` says where any other file lies.
4. The Grammar cannot do it: ask it of the Grammar, or draw it in one Fragment whose reason begins with `own:`. Never flatten the idea, never copy a component.
5. A value the screen shows is computed, filtered or sorted in a `.ts` file, not in the component: then [code/fe](../code/fe.md) is yours too.
6. A `shape.yaml` that stands for what you change is changed with it.
7. `starci npm exec -- eslint <files>` and `-- tsc --noEmit -p apps/<app>` in `fe/`, `starci check shape-pick` in the root where shapes stand. Only what you touched; the gate does the rest.
8. **Sketches and the built page are judged by fresh eyes, not yours.** Give an agent that knows nothing of the work only the pictures, shuffled, without saying which is new, whose they are or what figure you need, and ask:
   - What does the eye land on first, and is it what the reader came for?
   - Which one is better, and by how much?
   - What does one of them lack that another has?
   - What is the one worst thing of the best one?
   - How beautiful is each, 1 to 10? 5 is ordinary admin software, 8 is work one would show in a portfolio, 10 the best of its kind.

   The built page stands beside its sketch and the page before: where it falls below the sketch, mend the build. Small points are advice; mend the true faults and leave the rest.
9. After the landing see each route and state it reaches: `starci test look --env <dev unit> --paths <route,...>`. The owner's word on what dev shows ends it.
