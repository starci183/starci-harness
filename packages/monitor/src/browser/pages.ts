const segmentsOf = (path: string): readonly string[] => path.split("/").filter((part) => part !== "" && !/^\(.*\)$/u.test(part))

/** How exactly a template names a path: a written word counts more than a parameter; -1 when it is another page. */
const weigh = (template: readonly string[], path: readonly string[]): number => {
    let weight = 0
    for (const [index, part] of template.entries()) {
        if (part.startsWith("[[...")) return weight
        const word = path[index]
        if (word === undefined) return -1
        if (part.startsWith("[...")) return weight
        if (part.startsWith("[")) weight += 1
        else if (part === word) weight += 100
        else return -1
    }
    return path.length === template.length ? weight : -1
}

/** The template a path belongs to, `other` when it belongs to none: the path itself, with the ids in it, never leaves. */
export const pageOf = (path: string, templates: readonly string[]): string => {
    const asked = segmentsOf(path)
    let best = { template: "other", weight: -1 }
    for (const template of templates) {
        const weight = weigh(segmentsOf(template), asked)
        if (weight > best.weight) best = { template, weight }
    }
    return best.template
}
