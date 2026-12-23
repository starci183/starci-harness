import { answersOf, seenFrom } from "./pick.js"
import type { PickAnswer, PickBook } from "./pick.js"
import type { PickTree } from "./pick-files.js"
import { STOPWORDS, stem } from "./search-rank.js"

/**
 * How `contexts pick` leads a request to its rows. The rows are few and their words are requests (`say`), so the ranking is by words
 * alone: the same answer on every machine, with no model to load. The cases of a choice are not read here: they are what tests the ranking. A request for a screen names several parts, so it is read clause by clause.
 */

/** One place a request leads to: the answer of a row, or the choice to go on with when the row only leads there and the request says no more. */
export interface PickHit {
    /** The row whose words matched. */
    readonly ref: string
    /** What answers it, in one family: one answer, or every row of the choice it leads to. */
    readonly answers: readonly PickAnswer[]
    readonly score: number
}

// Words that say nothing about a screen, in the marks they are written with.
const EMPTY_WORDS = new Set("và là có cho thì mà của các những được ở với để này đó khi ra vào lại nào gì rồi còn cũng sẽ đã một cái trong bằng như nếu hay hoặc phải người ta mình tôi em anh ai theo nên vì want need show let user users people page screen".split(" "))
const WORD = /[\p{L}\p{N}]+/gu
const ASCII = /^[a-z0-9]+$/

const syllables = (text: string): string[] =>
    [...text.normalize("NFC").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().matchAll(WORD)].map((match) => match[0])

/** The terms of a text: each telling word, and each pair of neighbours, since a Vietnamese word is mostly two syllables. */
const termsOf = (text: string): Set<string> => {
    const all = syllables(text)
    const terms = new Set<string>()
    for (const [at, word] of all.entries()) {
        const next = all[at + 1]
        const telling = !EMPTY_WORDS.has(word) && !STOPWORDS.has(word)
        if (telling) terms.add(ASCII.test(word) ? stem(word) : word)
        if (next !== undefined && !(ASCII.test(word) && ASCII.test(next) && STOPWORDS.has(word))) terms.add(`${word} ${next}`)
    }
    return terms
}

const MIN_CLAUSE = 2

/** A request and its parts: the whole, then each clause that says something of its own. */
export const clausesOf = (question: string): string[] => {
    const parts = question.split(/[,;:.?!\n]+|\s(?:còn|rồi|and|then)\s/).map((part) => part.trim())
    const clauses = parts.filter((part) => [...termsOf(part)].filter((term) => !term.includes(" ")).length >= MIN_CLAUSE)
    return clauses.length < 2 ? [question] : [question, ...clauses]
}

interface Entry {
    readonly ref: string
    readonly choice: string
    /** The requests that lead here, each its own terms. */
    readonly phrases: readonly ReadonlySet<string>[]
    /** What the row says of itself: its question, its condition, its component. */
    readonly body: ReadonlySet<string>
}

// A request that fits what a row says of itself, but none of its requests, counts this much of a full match.
const BODY_WEIGHT = 0.45
// Under this a match is a word in common, not an answer.
const FIT = 0.17

/** The rows a family has, ranked for a question. */
export const pickRanker = (tree: PickTree, book: PickBook, family: string): ((question: string, limit: number) => readonly PickHit[]) => {
    const entries: Entry[] = tree.choices
        .filter((choice) => choice.family === undefined || choice.family === family)
        .flatMap((choice) =>
            choice.rows.map((row) => {
                const ref = `${choice.id}:${row.row}`
                const answer = book.answer(ref, family)
                return { ref, choice: choice.id, phrases: row.say.map(termsOf), body: termsOf(`${row.row} ${row.when} ${answer?.use ?? ""} ${answer?.how ?? ""}`) }
            }),
        )
    const seen = new Map<string, number>()
    for (const entry of entries) for (const term of new Set([...entry.body, ...entry.phrases.flatMap((phrase) => [...phrase])])) seen.set(term, (seen.get(term) ?? 0) + 1)
    const weight = (term: string): number => Math.log(1 + entries.length / (1 + (seen.get(term) ?? 0)))
    const mass = (terms: Iterable<string>): number => [...terms].reduce((sum, term) => sum + weight(term), 0)
    const shared = (asked: ReadonlySet<string>, has: ReadonlySet<string>): number => mass([...asked].filter((term) => has.has(term)))
    const like = (asked: ReadonlySet<string>, askedMass: number, phrase: ReadonlySet<string>): number => shared(asked, phrase) / Math.sqrt(askedMass * mass(phrase) || 1)
    const rank = (clause: string): { readonly entry: Entry; readonly score: number }[] => {
        const asked = termsOf(clause)
        const total = mass(asked)
        if (total === 0) return []
        return entries
            .map((entry) => ({ entry, score: Math.max(0, ...entry.phrases.map((phrase) => like(asked, total, phrase))) + BODY_WEIGHT * (shared(asked, entry.body) / total) }))
            .filter((one) => one.score >= FIT)
            .sort((left, right) => right.score - left.score)
    }
    const resolve = (ref: string, ranked: readonly { readonly entry: Entry; readonly score: number }[]): readonly PickAnswer[] => {
        const own = book.answer(ref, family)
        if (own !== undefined) return [own]
        const leads = seenFrom(tree, ref)
        const said = ranked.find((one) => leads.includes(one.entry.choice))
        const told = said === undefined ? undefined : book.answer(said.entry.ref, family)
        return told === undefined ? leads.flatMap((lead) => answersOf(book, lead, family)) : [told]
    }
    return (question, limit) => {
        const lists = clausesOf(question).map(rank)
        const hits: PickHit[] = []
        const take = (one: { readonly entry: Entry; readonly score: number } | undefined, ranked: (typeof lists)[number]): void => {
            if (one === undefined || hits.length >= limit || hits.some((hit) => hit.ref === one.entry.ref)) return
            const answers = resolve(one.entry.ref, ranked)
            if (answers.length > 0 && !(answers.length === 1 && hits.some((hit) => hit.answers.length === 1 && hit.answers[0]?.ref === answers[0]?.ref))) hits.push({ ref: one.entry.ref, answers, score: Number(one.score.toFixed(3)) })
        }
        // first the best row of each part of the request, the surest part first; then the next best
        for (let depth = 0; depth < entries.length && hits.length < limit; depth += 1) {
            const next = lists.map((ranked) => ({ one: ranked[depth], ranked })).filter(({ one }) => one !== undefined).sort((left, right) => (right.one?.score ?? 0) - (left.one?.score ?? 0))
            if (next.length === 0) break
            for (const { one, ranked } of next) take(one, ranked)
        }
        return hits
    }
}
