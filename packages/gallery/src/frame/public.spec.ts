// The public files of a frame's own app, asked for where the site has them.
import assert from "node:assert/strict"
import { test } from "node:test"
import { addressesOf, inSet, inStyle, redirect } from "./public.ts"

const change = addressesOf("/public/site", ["/brand/os.svg", "/brand/a b.png"], "http://localhost:1")

test("only a moved file of this origin is asked for elsewhere, its query kept", () => {
    assert.deepEqual(
        ["/brand/os.svg", "/brand/os.svg?v=2#mark", "http://localhost:1/brand/os.svg", "/brand/a%20b.png"].map(change),
        ["/public/site/brand/os.svg", "/public/site/brand/os.svg?v=2#mark", "/public/site/brand/os.svg", "/public/site/brand/a%20b.png"],
    )
    for (const address of ["/brand/other.svg", "//cdn.test/brand/os.svg", "https://cdn.test/brand/os.svg", "data:image/svg+xml,/brand/os.svg", "brand/os.svg", "#mark", "/public/site/brand/os.svg", "/%E0%A4%A"]) assert.equal(change(address), address)
    assert.equal(addressesOf("/public/site", [], "http://localhost:1")("/brand/os.svg"), "/brand/os.svg")
})

test("the addresses in a stylesheet and in a srcset are changed each by itself", () => {
    assert.equal(inStyle(`a{background:url("/brand/os.svg"),url( /brand/other.svg )}b{mask:url('/brand/os.svg')}`, change), `a{background:url("/public/site/brand/os.svg"),url(/brand/other.svg)}b{mask:url('/public/site/brand/os.svg')}`)
    assert.equal(inSet("/brand/os.svg 1x, /brand/other.svg 2x", change), "/public/site/brand/os.svg 1x, /brand/other.svg 2x")
})

test("a picture asks for the file of its app however its address is set, and a link keeps its own", () => {
    class Node {
        readonly set: string[] = []
        setAttribute(name: string, value: string): void {
            this.set.push(`${name}=${value}`)
        }
        setAttributeNS(_space: string | null, name: string, value: string): void {
            this.set.push(`${name}=${value}`)
        }
    }
    class Picture extends Node {
        set src(value: string) {
            this.set.push(`src=${value}`)
        }
    }
    class Anchor extends Node {}
    class Other extends Node {}
    class Observer {
        observe = (): void => undefined
    }
    redirect({ Element: Node, HTMLAnchorElement: Anchor, HTMLImageElement: Picture, HTMLSourceElement: Other, HTMLMediaElement: Other, HTMLVideoElement: Other, MutationObserver: Observer } as unknown as Window & typeof globalThis, change)
    const picture = new Picture()
    picture.src = "/brand/os.svg"
    picture.setAttribute("SRC", "/brand/os.svg")
    picture.setAttribute("style", "mask:url(/brand/os.svg)")
    picture.setAttribute("alt", "/brand/os.svg")
    picture.setAttributeNS("http://www.w3.org/1999/xlink", "xlink:href", "/brand/os.svg")
    assert.deepEqual(picture.set, ["src=/public/site/brand/os.svg", "SRC=/public/site/brand/os.svg", "style=mask:url(/public/site/brand/os.svg)", "alt=/brand/os.svg", "xlink:href=/public/site/brand/os.svg"])
    const anchor = new Anchor()
    anchor.setAttribute("href", "/brand/os.svg")
    assert.deepEqual(anchor.set, ["href=/brand/os.svg"])
})
