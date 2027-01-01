// One shape, drawn from the app's code: `shape.html?s=<job>`.
import type { ReactElement, ReactNode } from "react"
import { blockBox, groundOf, hasMark, maskPage, masksPage, overlayBox, PLACE_STYLE, withMargin } from "./box.ts"
import { install } from "./door.ts"
import type { Door } from "./door.ts"
import type { Box, FrameMessage, Job } from "./job.ts"
import { boundaryOf, errorProps, isNotFound, isSignal, nestOf, reasonOf, servedError } from "./crash.ts"
import { calm, memoryOf } from "./quiet.ts"
import { addressesOf, redirect } from "./public.ts"
import { act, find, isVisible, sleep, until } from "./runner.ts"
import { spaced } from "./selector.ts"
import { fill, labelsFor } from "../labels.ts"

type Result = { readonly ok: true; readonly box: Box; readonly warn: readonly string[]; readonly text: string } | { readonly ok: false; readonly why: string }

declare global {
    interface Window {
        /** What became of the frame, for a check run from outside. */
        __shape?: Result
        __route?: Job["route"]
        __intl?: { readonly locale: string; readonly messages: Record<string, unknown>; readonly timeZone: string }
    }
}

const started = performance.now()
const framed = window.parent !== window
const tell = (message: FrameMessage): void => {
    if (framed) window.parent.postMessage(message, location.origin)
}

/** What the app's code threw, in its order. */
const thrown: string[] = []
/** Whether a `not-found` is drawn in place of the page. */
const stood = { isMissing: false }

function fail(id: string, error: unknown): void {
    const said = error instanceof Error ? error.message : String(error)
    // a part that is not there may be missing because the page is
    const cause = thrown[0] !== undefined && !said.includes(thrown[0]) ? ` (the code threw: ${thrown[0]})` : stood.isMissing ? " (its address is a missing page)" : ""
    const why = `${said}${cause}`.slice(0, 300)
    window.reportError(new Error(`shape ${id}: ${why}`, { cause: error }))
    const note = document.createElement("div")
    note.style.cssText = "font:15px/1.5 sans-serif;color:#8a1c1c;background:#fdeeee;padding:16px;margin:8px;border-radius:8px"
    note.textContent = fill(labelsFor(document.documentElement.lang).shapeNotDrawn, { why })
    document.body.replaceChildren(note)
    window.__shape = { ok: false, why }
    tell({ t: "shape", phase: "done", ok: false, why, ms: performance.now() - started })
}

const frame = (): Promise<void> =>
    new Promise((done) => {
        const late = setTimeout(done, 50)
        requestAnimationFrame(() => {
            clearTimeout(late)
            done()
        })
    })

/** Waits until the page stands still: no request still being answered and no change of the document for a while. */
const stillOf = (door: Door) => (max = 6000, quiet = 150): Promise<void> =>
    new Promise((done) => {
        let last = performance.now()
        const end = last + max
        const seen = new MutationObserver(() => {
            last = performance.now()
        })
        seen.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true })
        const look = (): void => {
            const now = performance.now()
            if (now > end || (door.pending === 0 && now - last >= quiet)) {
                seen.disconnect()
                void frame().then(done)
            } else setTimeout(look, 30)
        }
        setTimeout(look, 30)
    })

/** Makes the frame as tall as the page's content. */
async function fit(still: ReturnType<typeof stillOf>): Promise<void> {
    if (!framed) return
    for (let pass = 0; pass < 3; pass += 1) {
        let tallest = document.documentElement.scrollHeight
        for (const element of document.querySelectorAll("*")) {
            if (element.scrollHeight > element.clientHeight + 4 && /auto|scroll/u.test(getComputedStyle(element).overflowY)) tallest = Math.max(tallest, innerHeight - element.clientHeight + element.scrollHeight)
        }
        const want = Math.min(Math.ceil(tallest), 6000)
        if (want <= innerHeight + 2) break
        tell({ t: "shape", phase: "size", want })
        const before = innerHeight
        for (let step = 0; step < 40 && innerHeight === before; step += 1) await sleep(25)
        await still(3000)
    }
}

async function read<T>(real: typeof fetch, url: string): Promise<T> {
    const answer = await real(url)
    const said: unknown = await answer.json().catch(() => null)
    const why = typeof said === "object" && said !== null && "error" in said && typeof said.error === "string" ? said.error : null
    if (!answer.ok || said === null || why !== null) throw new Error(why ?? `the build has no ${url}`)
    return said as T
}

async function draw(id: string): Promise<void> {
    const real = window.fetch.bind(window)
    const data = document.documentElement.dataset.jobs ?? ""
    const [job, defaults] = await Promise.all([read<Job>(real, `${data}/${encodeURIComponent(id)}.json`), read<Record<string, unknown>>(real, `${data}/answers.json`)])
    // before the app's own code, which may read what the browser remembers as soon as it is loaded
    Object.defineProperty(window, "localStorage", { value: memoryOf(job.storage), configurable: true })
    calm(job.now)
    const app = await import("virtual:starci-gallery/app")
    const fileOf = addressesOf(app.publicBase, app.movedFiles, location.origin)
    if (app.movedFiles.length > 0) redirect(window, fileOf)
    const door = install(window, job, defaults, fileOf)
    const still = stillOf(door)
    window.__route = job.route
    window.__intl = { locale: app.locale, messages: app.messages, timeZone: app.timeZone }
    history.replaceState(null, "", `${job.route.pathname}${job.route.search}${job.route.search === "" ? "?" : "&"}shape=${encodeURIComponent(id)}`)
    const [React, { createRoot }] = await Promise.all([import("react"), import("react-dom/client")])

    type Component = (props: Readonly<Record<string, unknown>>) => ReactNode
    const Thrown = ({ error }: { readonly error: unknown }): never => {
        throw error
    }
    /** What a component of the server gives. One that throws leaves the throw in its place, for the nearest error file. */
    const called = async (component: Component, props: Readonly<Record<string, unknown>>): Promise<ReactNode> => {
        let made: ReactNode
        try {
            made = component(props)
        } catch (error) {
            if (isSignal(error)) throw error
            // a component of the browser needs React round it: its hooks run there, and what it throws is thrown there
            return React.createElement(component, props)
        }
        try {
            return await made
        } catch (error) {
            if (isSignal(error)) throw error
            return React.createElement(Thrown, { error: servedError(error) })
        }
    }
    // a server component is async: awaited here, before React sees the tree
    const settle = async (node: ReactNode): Promise<ReactNode> => {
        if (Array.isArray(node)) return Promise.all((node as ReactNode[]).map(settle))
        if (!React.isValidElement(node)) return node
        const element = node as ReactElement<Record<string, unknown>>
        const type = element.type as unknown
        if (typeof type === "function" && type.constructor.name === "AsyncFunction") return settle(await called(type as Component, element.props))
        const props: Record<string, unknown> = {}
        let changed = false
        for (const [key, value] of Object.entries(element.props)) {
            const holds = React.isValidElement(value) || (Array.isArray(value) && (value as unknown[]).some((one) => React.isValidElement(one)))
            props[key] = holds ? await settle(value as ReactNode) : value
            changed ||= holds
        }
        if (!changed) return element
        const { children, ...rest } = props
        return React.createElement(element.type, { ...rest, key: element.key }, ...(children === undefined ? [] : [children as ReactNode]))
    }
    const moduleOf = async (files: typeof app.pages, file: string): Promise<Component> => {
        const load = files[file]
        if (load === undefined) throw new Error(`the build holds no ${file}`)
        return (await load()).default
    }
    const params = Promise.resolve(job.route.params)
    const searchParams = Promise.resolve(Object.fromEntries(new URLSearchParams(job.route.search)))
    /** What was thrown where an error file is drawn instead. */
    const crashes: { readonly file: string; readonly why: string }[] = []
    const onCrash = (file: string) => (error: unknown): void => {
        crashes.push({ file, why: reasonOf(error) })
    }
    const Boundary = boundaryOf(React)
    /** An error file, loaded when something throws: most frames never need it. */
    const errorFile = (file: string) =>
        React.lazy(async () => {
            door.pending += 1
            try {
                return { default: await moduleOf(app.pages, file) }
            } finally {
                door.pending -= 1
            }
        })
    const nested = async (page: ReactNode, layouts: readonly string[], errors: readonly string[]): Promise<ReactNode> => {
        let element = page
        for (const { file, isError } of nestOf(layouts, errors)) {
            element = isError ? React.createElement(Boundary, { file: errorFile(file), onCrash: onCrash(file) }, element) : await called(await moduleOf(app.layouts, file), { params, children: await settle(element) })
        }
        return settle(element)
    }
    const pageOf = async (file: string, props: Readonly<Record<string, unknown>> = { params, searchParams }): Promise<ReactNode> => settle(await called(await moduleOf(app.pages, file), props))
    interface Drawing {
        readonly element: ReactNode
        /** It stands above the app's providers and may bring its own document. */
        readonly isBare: boolean
    }
    const missing = async (instead: NonNullable<Job["missing"]>): Promise<Drawing> => {
        stood.isMissing = true
        return { element: await nested(await pageOf(instead.page), instead.layouts, instead.errors), isBare: instead.isBare }
    }
    const whole = async (): Promise<Drawing> => {
        if (job.kind === "layout") return { element: await nested(React.createElement("div", { "data-gallery-slot": "", style: PLACE_STYLE }), job.layouts, job.errors), isBare: false }
        try {
            if (job.page !== null) return { element: await nested(await pageOf(job.page), job.layouts, job.errors), isBare: false }
        } catch (error) {
            if (job.missing === null || !isNotFound(error)) throw error
        }
        if (job.missing === null) throw new Error("no page and no not-found answers the address")
        return missing(job.missing)
    }
    /** The file the record is one of, as Next draws it: an error file with an error, which stays when it is asked to try again. */
    const through = async ({ kind, page, layouts, errors, isBare, hasDigest }: NonNullable<Job["special"]>): Promise<Drawing> => {
        const isError = kind === "error" || kind === "global-error"
        const failure = new Error("the page of this address failed")
        const element = isError ? React.createElement(await moduleOf(app.pages, page), errorProps(hasDigest ? servedError(failure) : failure, () => undefined)) : await pageOf(page, {})
        return { element: await nested(element, layouts, errors), isBare }
    }
    const { special } = job
    let first: Drawing | null
    if (special === null) first = await whole()
    else if (!special.isTried) first = await through(special)
    // whatever the page of a tried one does, the file of the record is drawn in the end
    else first = await whole().catch(() => null)

    let fatal: string | null = null
    const isFatal = (): boolean => fatal !== null
    const say = (error: unknown): void => {
        thrown.push(reasonOf(error).slice(0, 200))
    }
    const mount = document.querySelector("#root")
    if (mount === null) throw new Error("the frame has no root")
    let outer = [...job.outer]
    let leave = (): void => undefined
    const show = ({ element, isBare }: Drawing): void => {
        let isLeft = false
        // the body, not a place in it: React hears the presses of a document the page brings itself
        if (isBare) mount.remove()
        else if (!mount.isConnected) document.body.append(mount)
        const root = createRoot(isBare ? document.body : mount, {
            onCaughtError: say,
            onUncaughtError: (error) => {
                say(error)
                if (isLeft) return
                isLeft = true
                door.pending += 1
                // React is done with the root before it is let go
                setTimeout(() => {
                    root.unmount()
                    instead(error)
                        .catch((broken: unknown) => {
                            fatal = reasonOf(broken)
                        })
                        .finally(() => {
                            door.pending -= 1
                        })
                })
            },
        })
        root.render(isBare ? element : React.createElement(app.Providers, { locale: app.locale, messages: app.messages, timeZone: app.timeZone, children: element }))
        leave = () => {
            root.unmount()
        }
    }
    /** Nothing of the tree caught it: the missing page, else the next error file above the providers. */
    const instead = async (error: unknown): Promise<void> => {
        if (isNotFound(error) && job.missing !== null && !stood.isMissing) {
            show(await missing(job.missing))
            return
        }
        const file = isSignal(error) ? undefined : outer.shift()
        if (file === undefined) {
            fatal = `the code threw${isSignal(error) || job.errors.length + job.outer.length > 0 ? "" : " and no error file stands over it"}: ${thrown[0] ?? ""}`
            return
        }
        onCrash(file)(error)
        const again = (): void => {
            leave()
            outer = [...job.outer]
            if (first !== null) show(first)
        }
        show({ element: React.createElement(await moduleOf(app.pages, file), errorProps(error, again)), isBare: true })
    }
    if (first !== null) show(first)
    if (special?.isTried === true) {
        await frame()
        await still(6000, 250)
        if (isFatal() || !crashes.some((one) => one.file === special.page)) {
            leave()
            // what the page did before is nothing of this shape
            fatal = null
            outer = [...job.outer]
            for (const left of [crashes, thrown]) left.length = 0
            door.unanswered.clear()
            first = await through(special)
            show(first)
        }
    }
    const sound = (): void => {
        if (fatal !== null) throw new Error(fatal)
    }
    const isWaiting = special?.kind === "loading"
    await frame()
    await document.fonts.ready
    // a shape no act changes is shown as soon as its content stands, before the quiet the check below waits for
    if (framed && job.actions.length === 0 && job.waitFor === null && job.kind !== "overlay" && !masksPage(job)) {
        await still(6000, 60)
        sound()
        const early = earlyBox(job, door, isWaiting)
        if (early !== null) tell({ t: "shape", phase: "paint", box: early, ground: groundOf(early, false) })
    }
    await still(10_000, 250)
    sound()
    if (job.waitFor !== null) {
        const wanted = job.waitFor
        await until(() => find(wanted).some(isVisible), masksPage(job) ? 1500 : 6000)
    }
    for (const action of job.actions) await act(action, (max) => still(max))
    await still(4000, 200)
    sound()
    if (job.kind !== "overlay") await fit(still)
    if (masksPage(job)) maskPage()

    const box = boxOf(job, door)
    const text = spaced(document.body.innerText)
    // the frame round a waiting page has words of its own
    const place = isWaiting && job.kind === "page" ? (document.querySelector("main") ?? document.body) : document.body
    const mayBeMute = isWaiting || job.isLoading
    if (spaced(place.innerText).length < 8 && !(mayBeMute && hasMark(place))) throw new Error(mayBeMute ? "the wait drew no words, mark, spinner or skeleton" : "the shape drew no words")
    const warn = warnings(text, door, stood.isMissing || crashes.length > 0 || special !== null, isWaiting)
    if (crashes[0] !== undefined) warn.push(`the code threw and its error file is drawn: ${crashes[0].why.slice(0, 200)}`)
    const ground = groundOf(box, job.kind === "overlay")
    window.__shape = { ok: true, box, warn, text }
    tell({ t: "shape", phase: "done", ok: true, box, ground, warn, ms: performance.now() - started })
}

/** The box of a shape that is still settling, or null while it shows a skeleton or cannot be found yet. */
function earlyBox(job: Job, door: Door, isWaiting: boolean): Box | null {
    if (!isWaiting && (document.querySelector('[class*="skeleton"]') !== null || document.body.innerText.trim().length < 8)) return null
    try {
        return boxOf(job, door, true)
    } catch {
        return null
    }
}

const wholeWindow = (): Box => ({ x: 0, y: 0, width: innerWidth, height: innerHeight })

function boxOf(job: Job, door: Door, isMeasureOnly = false): Box {
    if (job.kind === "layout") return wholeWindow()
    if (job.kind === "page") {
        const main = document.querySelector("main")?.getBoundingClientRect()
        const isOver = document.querySelector("[role=dialog],[role=alertdialog]") !== null
        return isOver || main === undefined || main.width === 0 ? wholeWindow() : { x: main.x + scrollX, y: main.y + scrollY, width: main.width, height: main.height }
    }
    if (job.kind === "block") {
        const found = blockBox(job, isMeasureOnly)
        const unanswered = door.unanswered.size === 0 ? "" : ` (no answer: ${[...door.unanswered].join(", ")})`
        if (found === null) throw new Error(`${job.select ?? job.component} is not drawn at ${String(innerWidth)}${unanswered}`)
        return withMargin(found, innerWidth)
    }
    const open = overlayBox(job.select)
    if (open === null) throw new Error("no overlay is open")
    return open
}

/** What is drawn but should be looked at: a skeleton left, the words of an error, a read nothing answers. */
function warnings(text: string, door: Door, isExpected: boolean, isWaiting: boolean): string[] {
    const warn: string[] = []
    const skeletons = [...document.querySelectorAll('[class*="skeleton"]')].filter((one) => one.getBoundingClientRect().height > 0 && one.checkVisibility({ visibilityProperty: true })).length
    if (skeletons > 0 && !isWaiting) warn.push(`skeleton (${String(skeletons)})`)
    const shown = /Không tìm thấy [^.]{0,40}|Đã (?:xảy ra|có) lỗi[^.]{0,40}|Không (?:tải|đọc|mở) được[^.]{0,40}|Chưa (?:tải|đọc) được[^.]{0,40}|Something went wrong[^.]{0,40}|Could not (?:load|read|open)[^.]{0,40}|gallery: no answer[^.]{0,60}/iu.exec(text)
    // a missing page and an error file say just that
    if (shown !== null && !isExpected) warn.push(`error words on screen: ${shown[0]}`)
    if (door.unanswered.size > 0) warn.push(`no answer: ${[...door.unanswered].join(", ")}`)
    return warn
}

const asked = new URLSearchParams(location.search).get("s") ?? ""
draw(asked).catch((error: unknown) => {
    fail(asked, error)
})
