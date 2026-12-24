---
paths: [packages/grammar/src/common/ramps.css, "packages/grammar/src/*/theme.css", "packages/grammar/src/*/dna.ts", packages/grammar/src/common/layers.css, packages/grammar/src/common/themeContract.ts]
---
# Change paint, a token or a layer

An app must be able to theme every component with HeroUI's tokens alone.

**When** you write a colour, a tone, a token, a ramp, a layer or an icon, or change the public theme contract.

**Do**

- Read HeroUI's tokens first, with no literal fallback and no private token in front. Size and weight come from the Common type ramp.
- Take the pair: a tint is `x-soft` and the words on it `x-soft-foreground`. Words in a tone always read `x-soft-foreground`, with or without a ground. `x` alone is for a mark: a dot, a border, a ring, a wire, an effect.
- Let the two edge chips of a step card (run status on the top edge, trigger count on the bottom edge) follow the node instead: the card's own surface as ground, the node's tone on border and effects only, words in `x-foreground`. A chip inside the card is an ordinary Chip.
- Keep Core on HeroUI's palette, with none of its own. Offset Pop may keep its own; its needs never drive a rule of Core.
- Let an app add a tone with four tokens in its theme and one `GrammarToneRegistry` declaration.
- Derive a new token from HeroUI's, with a default. A public token is a row of the [theme contract](../../grammars/theme-contract.md).
- Draw a mark as a Heroicons outline icon through `Icon` (`leaf/Icon/heroicons.tsx`), or design the part again.
- After a change to a token, ramp or layer, look at every family and mode: it moves every component, and an app will shoot all its shapes for it.

**Never**

- write a colour, radius, font family, shadow or duration in a component rule or in TS;
- add a token an app must set, or a hook an app may set outside the theme contract;
- judge an app's colours: contrast belongs to a family's own defaults, in its own stories;
- use a character as a glyph (→ ⇄ ↻ ✓ ✗ ★ ▲ or an emoji) in a component, label, constant or story. Content keeps its characters: a reaction somebody sends, a terminal line in Markdown.

**Held by** `starci-grammar/no-literal` and `no-literal-look` (R363); `check:tones` and `DNA-COMMON-TONE-CUSTOM-COMPLETE`; `check:type`; `check:hooks`, which keeps the list of app hooks true (it is empty); `check:brand-contract`. A glyph in the Grammar's own source is review; in an app `starci-grammar/no-typed-arrow` refuses it. A base colour, typeface or corner is the owner's ([who decides](README.md#who-decides)).
