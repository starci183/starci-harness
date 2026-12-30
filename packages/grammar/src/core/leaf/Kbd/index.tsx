import { Kbd as HeroKbd } from "@heroui/react"
import type { NoChildren } from "../../tier.js"
import { KbdChord } from "./KbdChord.js"
import type { KBD_NAMED_KEYS } from "./keys.js"

export { KBD_NAMED_KEYS } from "./keys.js"

export type KbdNamedKey = (typeof KBD_NAMED_KEYS)[number]

export type KbdProps = NoChildren & {
    /**
     * The chord, in press order. A named key (`ctrl`, `shift`, `enter`...) reads as it is printed on the reader's keyboard: on a Mac its sign, inside an `<abbr>`
     * whose title spells the key; elsewhere its word ("Alt", "Ctrl", "Enter"), the four arrows as signs. `command` is the Ctrl key there. Any other string (`K`, `F6`) renders verbatim.
     */
    readonly keys: readonly string[]
}

/** LEAF - `Kbd`: one neutral shortcut chord as a single `<kbd>` element (contexts/ui/judge/truth/neutral-fact.yaml); a named key shows as on the reader's keyboard. */
export const Kbd = ({ keys }: KbdProps) => (
    <HeroKbd data-tier="leaf" data-component="Kbd" className="starci-core-kbd">
        <KbdChord keys={keys} />
    </HeroKbd>
)
