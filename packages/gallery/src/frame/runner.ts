// The actions of a sample, run in the frame.
import type { Action } from "./job.ts"
import { pseudoOf, roleOf, spaced, splitTop, withNth } from "./selector.ts"

export const isVisible = (element: Element): boolean => {
    const box = element.getBoundingClientRect()
    return box.width > 0 && box.height > 0 && element.checkVisibility({ visibilityProperty: true })
}

function byCss(scope: readonly Element[] | null, selector: string): Element[] {
    const query = (words: string): Element[] => (scope === null ? [...document.querySelectorAll(words)] : scope.flatMap((one) => [...one.querySelectorAll(`:scope ${words}`)]))
    const pseudo = pseudoOf(selector)
    if (pseudo === null) return query(selector)
    let found = query(pseudo.head)
    if (pseudo.kind === "has-text") found = found.filter((one) => spaced(one.textContent).toLowerCase().includes(spaced(pseudo.text).toLowerCase()))
    else if (pseudo.kind === "text-is") found = found.filter((one) => spaced(one.textContent) === spaced(pseudo.text))
    else found = found.filter(isVisible)
    if (pseudo.tail === "") return found
    // another word of its own holds of the same element; anything else looks further down
    if (pseudo.tail.startsWith(":")) {
        const own = pseudoOf(`*${pseudo.tail}`)
        if (own === null) return found.filter((one) => one.matches(`*${pseudo.tail}`))
        return found.filter((one) => own.kind === "visible" ? isVisible(one) : spaced(one.textContent).toLowerCase().includes(spaced(own.text).toLowerCase()))
    }
    return [...new Set(byCss(found, pseudo.tail.trim()))]
}

function byText(words: string): Element[] {
    const isExact = /^(["']).*\1$/u.test(words)
    const want = spaced(isExact ? words.slice(1, -1) : words)
    const holds = (one: Element): boolean => (isExact ? spaced(one.textContent) === want : spaced(one.textContent).toLowerCase().includes(want.toLowerCase()))
    return [...document.body.querySelectorAll("*")].filter((one) => !/^(?:SCRIPT|STYLE)$/u.test(one.tagName) && holds(one) && ![...one.children].some(holds))
}

const ROLE_TAGS: Readonly<Record<string, string>> = { button: "button,[role=button]", link: "a[href],[role=link]" }

function nameOf(element: Element): string {
    const labelled = (element.getAttribute("aria-labelledby") ?? "")
        .split(" ")
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" ")
        .trim()
    return spaced(element.getAttribute("aria-label") ?? labelled) || spaced(element.textContent)
}

function byRole(words: string): Element[] {
    const { role, name } = roleOf(words)
    return [...document.querySelectorAll(ROLE_TAGS[role] ?? `[role=${role}]`)].filter((one) => name === null || (typeof name === "string" ? nameOf(one).includes(name) : name.test(nameOf(one))))
}

export function find(selector: string): Element[] {
    const asked = withNth(selector)
    const words = asked.selector
    let all: Element[]
    if (words.startsWith("text=")) all = byText(words.slice("text=".length))
    else if (words.startsWith("role=")) all = byRole(words.slice("role=".length))
    else all = [...new Set(splitTop(words, ",").flatMap((one) => byCss(null, one)))].sort((one, other) => ((one.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING) === 0 ? 1 : -1))
    if (asked.nth === null) return all
    const one = all.at(asked.nth)
    return one === undefined ? [] : [one]
}

export const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

export async function until<T>(test: () => T | null | undefined | false, timeout: number): Promise<T | null> {
    const end = performance.now() + timeout
    for (;;) {
        const got = test()
        if (got !== null && got !== undefined && got !== false) return got
        if (performance.now() > end) return null
        await sleep(50)
    }
}

function click(element: HTMLElement): void {
    element.scrollIntoView()
    const box = element.getBoundingClientRect()
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    const at = document.elementFromPoint(x, y)
    const target = at instanceof HTMLElement && element.contains(at) ? at : element
    const base = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, view: window }
    const pointer = { ...base, pointerId: 1, pointerType: "mouse", isPrimary: true, width: 1, height: 1, pressure: 0.5 }
    target.dispatchEvent(new PointerEvent("pointerover", pointer))
    target.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: 1 }))
    if (target.dispatchEvent(new MouseEvent("mousedown", { ...base, buttons: 1 }))) (target.closest<HTMLElement>("button,a,input,textarea,[tabindex]") ?? target).focus()
    target.dispatchEvent(new PointerEvent("pointerup", { ...pointer, pressure: 0 }))
    target.dispatchEvent(new MouseEvent("mouseup", base))
    target.dispatchEvent(new MouseEvent("click", { ...base, detail: 1 }))
}

/** One step: a press, a script, words typed or a key; then the page stands still again. An `optional` step that finds nothing is passed over. */
export async function act(action: Action, still: (max: number) => Promise<void>): Promise<void> {
    const timeout = action.optional === true ? 1500 : Math.min(action.timeout ?? 6000, 10_000)
    const element = async (selector: string): Promise<HTMLElement | null> => {
        const found = await until(() => find(selector).find((one) => isVisible(one) && !(one as HTMLButtonElement).disabled), timeout)
        if (found === null && action.optional !== true) throw new Error(`action found nothing: ${selector}`)
        return found as HTMLElement | null
    }
    if (action.click !== undefined) {
        const target = await element(action.click)
        if (target === null) return
        click(target)
    }
    // a sample's own script, written in the app's repository and drawn from it
    if (action.eval !== undefined) (0, eval)(action.eval)
    if (action.type !== undefined && action.into !== undefined) {
        const target = await element(action.into)
        if (target === null) return
        target.focus()
        const prototype = target instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
        Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(target, action.type)
        target.dispatchEvent(new InputEvent("input", { bubbles: true, data: action.type, inputType: "insertText" }))
        target.dispatchEvent(new Event("change", { bubbles: true }))
    }
    if (action.press !== undefined) for (const name of ["keydown", "keyup"]) (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent(name, { key: action.press, bubbles: true }))
    await still(Math.max(action.settle ?? 500, 1500))
}
