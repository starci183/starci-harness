// What is drawn in place of code that throws: which error file stands where, and what it is given.
import assert from "node:assert/strict"
import { test } from "node:test"
import * as React from "react"
import { boundaryOf, isNotFound, isSignal, nestOf, reasonOf, servedError } from "./crash.ts"

const signal = (digest: string): Error => Object.assign(new Error("x"), { digest })

test("an error file stands inside the layout of its own folder and outside everything deeper", () => {
    const nested = nestOf(["(a)/layout.tsx", "(a)/w/[id]/layout.tsx"], ["(a)/w/[id]/error.tsx", "(a)/w/error.tsx", "error.tsx"])
    assert.deepEqual(nested.map((one) => one.file), ["(a)/w/[id]/error.tsx", "(a)/w/[id]/layout.tsx", "(a)/w/error.tsx", "(a)/layout.tsx", "error.tsx"])
    assert.deepEqual(nested.map((one) => one.isError), [true, false, true, false, true])
})

test("an error of the server reaches its file with a digest and without its words, the gallery still says them", () => {
    const served = servedError(new Error("no rows")) as Error & { digest?: string }
    assert.match(served.digest ?? "", /^\d+$/u)
    assert.equal(served.digest, (servedError(new Error("no rows")) as Error & { digest?: string }).digest, "the same at each draw")
    assert.doesNotMatch(served.message, /no rows/u)
    assert.equal(reasonOf(served), "no rows")
    assert.deepEqual([reasonOf(new Error("plain")), reasonOf("words")], ["plain", "words"])
    const own = signal("E1")
    assert.equal(servedError(own), own)
})

test("notFound() and redirect() are no failure", () => {
    assert.deepEqual([signal("NEXT_HTTP_ERROR_FALLBACK;404"), signal("NEXT_REDIRECT;replace;/;307;"), signal("E1"), "x"].map((one) => [isNotFound(one), isSignal(one)]), [[true, true], [false, true], [false, false], [false, false]])
})

test("the boundary draws its page, then its error file with the error and the ways to try again, and lets a signal through", () => {
    const Boundary = boundaryOf(React) as unknown as {
        new (props: object): { state: object; props: object; setState: (next: object) => void; render: () => React.ReactNode; componentDidCatch: (error: unknown) => void }
        getDerivedStateFromError: (error: unknown) => object
    }
    const File = (): null => null
    const crashes: unknown[] = []
    const boundary = new Boundary({ file: File, onCrash: (error: unknown) => crashes.push(error), children: "the page" })
    boundary.setState = (next) => { boundary.state = next }
    assert.equal(boundary.render(), "the page")
    const error = new Error("broken")
    boundary.state = Boundary.getDerivedStateFromError(error)
    boundary.componentDidCatch(error)
    assert.deepEqual(crashes, [error])
    const drawn = boundary.render() as React.ReactElement<{ children: React.ReactElement<{ error: unknown; reset: () => void; retry: () => void; unstable_retry: () => void }> }>
    const { type, props } = drawn.props.children
    assert.deepEqual([drawn.type, type, props.error], [React.Suspense, File, error])
    assert.deepEqual([props.retry, props.unstable_retry], [props.reset, props.reset])
    props.reset()
    assert.equal(boundary.render(), "the page")
    assert.throws(() => Boundary.getDerivedStateFromError(signal("NEXT_HTTP_ERROR_FALLBACK;404")), /x/u)
})
