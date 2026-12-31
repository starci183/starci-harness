import { Refusal } from "../../shared/errors.js"
import { componentsOf, familiesOf, findGrammar } from "../../shared/grammar-components.js"
import type { GrammarComponent } from "../../shared/grammar-components.js"
import { runtimeRoot } from "../../shared/state/ledger.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"

/** The components whose name or line holds `word`; all of them without one. */
const matching = (components: readonly GrammarComponent[], word: string): readonly GrammarComponent[] => {
    const said = word.toLowerCase()
    return said === "" ? components : components.filter(({ name, line }) => `${name} ${line}`.toLowerCase().includes(said))
}

/** `starci contexts components [word] [--family core]`: which Grammar component to use, by the line beside its code. */
export const contextsComponentsVerb = defineVerb({
    path: ["contexts", "components"],
    summary: "list the components of @starci/grammar with the line of their JSDoc and the import path, by family; a word keeps those whose name or line holds it. Read from the Grammar of the folder you stand in, else the harness's own",
    effect: "read",
    roles: EVERYONE,
    schema: "starci/contexts-components",
    flags: {
        word: { kind: "string", positional: true, summary: "only the components whose name or line holds this word" },
        family: { kind: "string", summary: "one family, such as core or offset-pop (default every one)" },
    },
    run: (context, flags) => {
        const place = findGrammar(context.cwd) ?? findGrammar(runtimeRoot())
        if (place === undefined) throw new Refusal("GRAMMAR_NOT_FOUND", `no @starci/grammar at or above ${context.cwd}: run it in the app that installs it, or install it there`)
        const families = flags.family === undefined ? familiesOf(place) : [flags.family]
        const components = families.flatMap((family) => matching(componentsOf(place, family), flags.word ?? ""))
        const lines = families.flatMap((family) => {
            const own = components.filter((one) => one.family === family)
            return own.length === 0 ? [] : [`${family}:`, ...own.map((one) => `  ${one.name} - ${one.line === "" ? "(no line)" : one.line}  [${one.from}]`)]
        })
        const message = lines.length === 0 ? `no component holds "${flags.word ?? ""}"` : lines.join("\n")
        return Promise.resolve({ data: { grammar: place.dir, components }, message })
    },
})
