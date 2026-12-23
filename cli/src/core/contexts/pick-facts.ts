/** What can be counted of a situation: `{ values: 1, options: 2, label: 11, toolbar: false }`. */
export type Facts = Readonly<Record<string, number | string | boolean>>
/** What a row asks of the facts: a value exactly, or a range `[from, to]` of a number, both ends in it and `null` for an open end. */
export type FactRule = Readonly<Record<string, number | string | boolean | readonly [number | null, number | null]>>

const range = (rule: FactRule[string]): readonly [number, number] | undefined => {
    if (typeof rule === "number") return [rule, rule]
    return typeof rule === "object" ? [rule[0] ?? -Infinity, rule[1] ?? Infinity] : undefined
}

const holds = (rule: FactRule[string], value: Facts[string] | undefined): boolean => {
    const span = range(rule)
    return span === undefined ? rule === value : typeof value === "number" && value >= span[0] && value <= span[1]
}

/** Whether the facts are the situation of a row: every fact it asks for is given and holds. */
export const sameFacts = (rule: FactRule, facts: Facts): boolean => Object.entries(rule).every(([key, asked]) => holds(asked, facts[key]))

/** Whether one set of facts could match both rules: no fact both ask for keeps them apart. */
export const meet = (left: FactRule, right: FactRule): boolean =>
    Object.entries(left).every(([key, mine]) => {
        const theirs = right[key]
        if (theirs === undefined) return true
        const [a, b] = [range(mine), range(theirs)]
        return a === undefined || b === undefined ? mine === theirs : a[0] <= b[1] && b[0] <= a[1]
    })

/** The whole numbers between the ranges of the counted rows that no row covers, one line per fact. */
export const gapsOf = (rules: readonly FactRule[]): string[] =>
    [...new Set(rules.flatMap((rule) => Object.keys(rule)))].flatMap((key) => {
        const spans = rules.flatMap((rule) => (rule[key] === undefined ? [] : [range(rule[key])])).filter((span) => span !== undefined)
        const sorted = spans.sort((left, right) => left[0] - right[0])
        let end = sorted[0]?.[1] ?? Infinity
        const gaps: string[] = []
        for (const [from, to] of sorted.slice(1)) {
            if (from > end + 1) gaps.push(`no counted row answers ${key} ${end + 1 === from - 1 ? String(end + 1) : `${String(end + 1)} to ${String(from - 1)}`}`)
            end = Math.max(end, to)
        }
        return gaps
    })
