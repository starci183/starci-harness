import {
    COMMON_GRAMMAR_COMPONENTS,
    defineGrammarFamily,
    type GrammarComponentRenderer,
    type GrammarRootProps,
} from "../common/index.js"
import { createElement } from "react"

// Offset Pop inherits every Common renderer and type, exactly like Core; the names Offset Pop defines
// itself (its root, tokens, DNA) win over the same names below. A consumer may import
// renderers from this entry or from @starci/grammar/common; both name the same Common components.
export * from "../common/index.js"

// What this family does not have: a local name wins over the same name above.
export { CardKeyboard, ComboBox, MessageBubble, Select, Slider, Stepper, type NotInOffsetPop } from "./absent.js"

// What only this family has.
export * from "./parts-keys.js"
export * from "./parts-journey.js"
export * from "./parts-objects.js"
export * from "./parts-conversation.js"

export {
    OFFSET_POP_BAND_TOKEN_NAMES,
    OFFSET_POP_DNA,
    OFFSET_POP_SPACING_SCALE,
    type OffsetPopBandTokenName,
    type OffsetPopDna,
    type OffsetPopSpacingStep,
    type OffsetPopSpacingValue,
} from "./dna.js"


/** Installs the Offset Pop scope without changing Common root props or behavior. */
const OffsetPopGrammarRootRenderer: GrammarComponentRenderer<GrammarRootProps> = (props) => {
    const CommonGrammarRoot = COMMON_GRAMMAR_COMPONENTS.GrammarRoot
    return createElement(CommonGrammarRoot, { ...props, "data-grammar-family": "offset-pop" })
}

/**
 * Official product-neutral Offset Pop sibling family over the Common contract: learning, play and shopping on a phone, one thing on a screen.
 * An app themes it with HeroUI's tokens alone. It adds no border, shadow, gradient or second accent of its own over the objects: that breaks the dark
 * theme and forced colours.
 */
export const offsetPopGrammar = defineGrammarFamily({
    id: "offset-pop",
    styles: {
        entrypoint: "@starci/grammar/offset-pop/styles.css",
        scope: { attribute: "data-grammar-family", value: "offset-pop" },
    },
    components: {
        replacements: {
            GrammarRoot: OffsetPopGrammarRootRenderer,
        },
        extensions: {},
    },
})

export const OffsetPopGrammarRoot = offsetPopGrammar.components.GrammarRoot
