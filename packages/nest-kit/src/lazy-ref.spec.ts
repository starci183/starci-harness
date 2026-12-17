import "reflect-metadata"
import assert from "node:assert/strict"
import { test } from "node:test"
import { Inject, Injectable, Scope } from "@nestjs/common"
import type { Provider } from "@nestjs/common"
import type { TestingModule } from "@nestjs/testing"
import { Test } from "@nestjs/testing"
import { InjectLazy, LazyRefError, lazyProvider, lazyTokenOf } from "./index.ts"
import type { LazyRef } from "./index.ts"

/** The service at the far end of the cycle: it injects the posting side directly. */
class Rooms {
    readonly posted: string[] = []
    readonly #workflows: Workflows

    constructor(workflows: Workflows) {
        this.#workflows = workflows
    }

    post(text: string): number {
        this.posted.push(text)
        return this.#workflows.count()
    }
}

/** The service that closes the cycle through a lazy handle on `Rooms`. */
class Workflows {
    #runs = 0
    readonly rooms: LazyRef<Rooms>

    constructor(rooms: LazyRef<Rooms>) {
        this.rooms = rooms
    }

    count(): number {
        return this.#runs
    }

    run(text: string): number {
        this.#runs += 1
        return this.rooms.get().post(text)
    }
}
Inject(Workflows)(Rooms, undefined, 0)
Injectable()(Rooms)
InjectLazy(Rooms)(Workflows, undefined, 0)
Injectable()(Workflows)

/** A service that asks too early: in its constructor. */
class Eager {
    readonly first: Rooms

    constructor(rooms: LazyRef<Rooms>) {
        this.first = rooms.get()
    }
}
InjectLazy(Rooms)(Eager, undefined, 0)
Injectable()(Eager)

const built = async (...extra: Provider[]): Promise<TestingModule> => {
    const module = await Test.createTestingModule({ providers: [Rooms, Workflows, lazyProvider<Rooms>(Rooms), ...extra] }).compile()
    await module.init()
    return module
}

test("a lazy handle breaks a constructor cycle: the method asks for the instance after the container is built", async () => {
    const module = await built()
    const workflows = module.get(Workflows)
    assert.equal(workflows.run("hello"), 1)
    assert.equal(workflows.rooms.get(), module.get(Rooms))
    assert.deepEqual(module.get(Rooms).posted, ["hello"])
    await module.close()
})

test("the instance is cached on the handle: a second get answers the same instance", async () => {
    const module = await built()
    const handle = module.get(Workflows).rooms
    assert.equal(handle.get(), handle.get())
    await module.close()
})

test("two apps built separately each resolve their own instance through their own handle", async () => {
    const first = await built()
    const second = await built()
    const one = first.get(Workflows).rooms
    const two = second.get(Workflows).rooms
    assert.notEqual(one, two)
    assert.equal(one.get(), first.get(Rooms))
    assert.equal(two.get(), second.get(Rooms))
    assert.notEqual(one.get(), two.get())
    first.get(Workflows).run("a")
    assert.deepEqual(second.get(Rooms).posted, [])
    await first.close()
    await second.close()
})

test("a lookup during construction is refused too-early", async () => {
    await assert.rejects(
        Test.createTestingModule({ providers: [Rooms, Workflows, Eager, lazyProvider<Rooms>(Rooms)] }).compile(),
        (error: unknown) => error instanceof LazyRefError && error.code === "too-early" && error.message.startsWith("LazyRef(Rooms):"),
    )
})

class Scoped {
    readonly kind = "scoped"
}

test("a transient or request-scoped token is refused: a lazy handle holds one singleton", async () => {
    for (const scope of [Scope.TRANSIENT, Scope.REQUEST]) {
        const token = Symbol(`scoped-${String(scope)}`)
        const module = await built({ provide: token, useClass: Scoped, scope }, lazyProvider<Scoped>(token))
        const handle = module.get<LazyRef<Scoped>>(lazyTokenOf(token), { strict: false })
        assert.throws(() => handle.get(), (error: unknown) => error instanceof LazyRefError && error.code === "scoped")
        await module.close()
    }
})

test("a token nothing provides is refused missing, named in the message", async () => {
    const module = await Test.createTestingModule({ providers: [lazyProvider<object>("ABSENT")] }).compile()
    await module.init()
    const handle = module.get<LazyRef<object>>(lazyTokenOf("ABSENT"))
    assert.throws(() => handle.get(), (error: unknown) => error instanceof LazyRefError && error.code === "missing" && error.message.startsWith("LazyRef(ABSENT):"))
    await module.close()
})

test("the handle token is one per token: stable for a class, a string and a symbol", () => {
    assert.equal(lazyTokenOf(Rooms), lazyTokenOf(Rooms))
    assert.notEqual(lazyTokenOf(Rooms), lazyTokenOf(Workflows))
    assert.equal(lazyTokenOf("ROOMS"), Symbol.for("starci.lazy:ROOMS"))
    assert.equal(lazyTokenOf(Symbol.for("rooms")), Symbol.for("starci.lazy:rooms"))
    assert.equal(lazyTokenOf(Symbol("described")), Symbol.for("starci.lazy:described"))
    assert.equal(lazyTokenOf(Symbol()), Symbol.for("starci.lazy:symbol"))
})
