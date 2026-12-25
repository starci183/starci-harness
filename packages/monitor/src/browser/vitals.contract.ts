/** The vitals that are measured. */
export const VITALS = ["lcp", "inp", "cls"] as const

/** The pages of each web app, as templates of their routes. */
export type VitalsPages = Readonly<Record<string, readonly string[]>>

/** One of `VITALS`. */
export type VitalName = (typeof VITALS)[number]

/** One value; `lcp` and `inp` in seconds. */
export interface VitalSample {
    readonly name: VitalName
    readonly web: string
    readonly page: string
    readonly value: number
}

/** The highest value that is believed; what stands above it is counted as this. */
const HIGHEST: Readonly<Record<VitalName, number>> = { lcp: 60, inp: 60, cls: 10 }

/** So many values one page can have. */
const AT_MOST = 6

const OTHER = "other"

const isVital = (name: unknown): name is VitalName => VITALS.some((vital) => vital === name)

/** What a page sends: `{ "web": "web", "vitals": [["lcp", "/orders", 1.2]] }`. */
export const vitalsBody = (web: string, vitals: readonly VitalSample[]): string => JSON.stringify({ web, vitals: vitals.map(({ name, page, value }) => [name, page, value]) })

const field = (value: unknown, name: string): unknown => (typeof value === "object" && value !== null ? Reflect.get(value, name) : undefined)

const listed = (value: unknown, list: readonly string[] | undefined): string => (typeof value === "string" && list?.includes(value) === true ? value : OTHER)

/**
 * Reads what somebody sent to the door of the vitals. Anybody can send anything there: a web or a page that is not in the lists is `other`, a
 * value is held within bounds, and what cannot be read is no value. It never throws.
 */
export const parseVitals = (text: string, pages: VitalsPages): readonly VitalSample[] => {
    let body: unknown
    try {
        body = JSON.parse(text)
    } catch {
        return []
    }
    const web = listed(field(body, "web"), Object.keys(pages))
    const known = Object.hasOwn(pages, web) ? pages[web] : undefined
    const rows: unknown = field(body, "vitals")
    if (!Array.isArray(rows)) return []
    return rows.slice(0, AT_MOST).flatMap((row: unknown) => {
        const [name, page, value] = [field(row, "0"), field(row, "1"), field(row, "2")]
        if (!isVital(name) || typeof value !== "number" || !Number.isFinite(value) || value < 0) return []
        return [{ name, web, page: listed(page, known), value: Math.min(value, HIGHEST[name]) }]
    })
}
