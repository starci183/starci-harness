// kept-objects.ts - objects several spec files share (the globals of their environment, what a library exports) and what stood on them: a file may set a variable of
// process.env, put a function on a prototype or register a plugin on a library, and the next one finds everything as if the first had never run.
import { types } from "node:util"

/** One property that is not what it was, `after` undefined when it is gone. */
export interface Change {
  readonly object: object
  readonly key: PropertyKey
  readonly after: PropertyDescriptor | undefined
}

type Collection = Map<unknown, unknown> | Set<unknown>

/** A longer list is data, not something a spec mends. */
const MOST_KEYS = 2000
/** The getter TypeScript and other compilers write for a re-exported name: reading it gives the name and runs nothing else. */
const BINDING_GETTER = /^(?:function\s*\w*\s*\(\)|\(\)\s*=>|get\s*\w*\s*\(\)|\w+\(\))\s*\{?\s*(?:return\s+)?(?!this\b)[\w$]+(?:\.[\w$]+|\[[\w$]+\])*;?\s*\}?$/u

const isObject = (value: unknown): value is object => (typeof value === "object" && value !== null) || typeof value === "function"
const same = (left: PropertyDescriptor, right: PropertyDescriptor): boolean =>
  Object.is(left.value, right.value) && left.get === right.get && left.set === right.set && left.enumerable === right.enumerable && left.writable === right.writable && left.configurable === right.configurable
const contentsOf = (collection: Collection): unknown[] => (types.isMap(collection) ? [...(collection as Map<unknown, unknown>).entries()].flat() : [...(collection as Set<unknown>)])

/** What a property names without running code of the library: its value, or what a binding getter gives. */
function named(object: object, key: PropertyKey, { value, get }: PropertyDescriptor): unknown {
  if (get === undefined) return value
  try {
    return BINDING_GETTER.test(Function.prototype.toString.call(get)) ? Reflect.get(object, key) : undefined
  } catch {
    return undefined
  }
}

/** Puts one property to `descriptor` (undefined takes it away); false when the object does not allow it. */
function put(object: object, key: PropertyKey, descriptor: PropertyDescriptor | undefined): boolean {
  try {
    if (descriptor === undefined) return Reflect.deleteProperty(object, key)
    // Jest's process.env is a proxy that keeps a second index of its names, which only an assignment reaches.
    if (types.isProxy(object) && "value" in descriptor) return Reflect.set(object, key, descriptor.value)
    if (Reflect.defineProperty(object, key, descriptor)) return true
    return "value" in descriptor && Reflect.set(object, key, descriptor.value)
  } catch {
    return false
  }
}

/** Puts changes back as they were made; false when one could not be. */
export const redo = (changes: Iterable<Change>): boolean => [...changes].map(({ object, key, after }) => put(object, key, after)).every(Boolean)

export class KeptObjects {
  private readonly held = new Map<object, Map<PropertyKey, PropertyDescriptor>>()
  private readonly contents = new Map<Collection, unknown[]>()

  /** Keeps the properties of `object` as they stand now; an object kept before stays as it was then. */
  hold(object: object): void {
    if (this.held.has(object)) return
    const keys = Reflect.ownKeys(object)
    if (keys.length > MOST_KEYS) return
    const properties = new Map<PropertyKey, PropertyDescriptor>()
    for (const key of keys) {
      const descriptor = Reflect.getOwnPropertyDescriptor(object, key)
      if (descriptor !== undefined) properties.set(key, descriptor)
    }
    this.held.set(object, properties)
    if ((types.isMap(object) || types.isSet(object)) && object.size <= MOST_KEYS) this.contents.set(object as Collection, contentsOf(object as Collection))
  }

  /** `hold` for `object`, the prototype of a class and, `depth` steps on, the objects its own properties name; `met` is told of each one that was new. */
  holdDeep(object: object, depth: number, met: (object: object) => void = () => undefined): void {
    if (this.held.has(object)) return
    this.hold(object)
    met(object)
    const properties = this.held.get(object)
    if (properties === undefined) return
    for (const [key, descriptor] of properties) {
      const value = named(object, key, descriptor)
      if (!isObject(value)) continue
      if (key === "prototype" && typeof object === "function") this.holdDeep(value, 0, met)
      else if (depth > 0 && key !== "constructor") this.holdDeep(value, depth - 1, met)
    }
  }

  /** Keeps `object` no longer. */
  forget(object: object): void {
    this.held.delete(object)
    this.contents.delete(object as Collection)
  }

  /** Takes every property that was added for good, and cannot be taken away, as one that belongs there. */
  acceptFixed(): void {
    for (const { object, key, after } of this.changes()) if (after?.configurable === false) this.held.get(object)?.set(key, after)
  }

  /** The objects something put a function or an accessor on that was not there. */
  extended(): Set<object> {
    return new Set(this.changes().filter(({ object, key, after }) => after !== undefined && (after.get !== undefined || typeof after.value === "function") && this.held.get(object)?.has(key) !== true).map(({ object }) => object))
  }

  /** Every property that is not what was kept. */
  changes(): Change[] {
    const changes: Change[] = []
    for (const [object, properties] of this.held) {
      let met = 0
      for (const key of Reflect.ownKeys(object)) {
        const now = Reflect.getOwnPropertyDescriptor(object, key)
        const was = properties.get(key)
        if (was !== undefined) met += 1
        if (now !== undefined && (was === undefined || !same(was, now))) changes.push({ object, key, after: now })
      }
      if (met < properties.size) for (const key of properties.keys()) if (!Object.prototype.hasOwnProperty.call(object, key)) changes.push({ object, key, after: undefined })
    }
    return changes
  }

  /** Puts everything back to what was kept; answers what could not be. */
  restore(): Change[] {
    for (const [collection, kept] of this.contents) {
      const now = contentsOf(collection)
      if (now.length === kept.length && now.every((item, index) => Object.is(item, kept[index]))) continue
      collection.clear()
      if (types.isMap(collection)) for (let index = 0; index < kept.length; index += 2) (collection as Map<unknown, unknown>).set(kept[index], kept[index + 1])
      else for (const item of kept) (collection as Set<unknown>).add(item)
    }
    let left = this.changes()
    // Twice: on Windows taking away `path` from process.env takes `PATH` with it.
    for (let pass = 0; pass < 2 && left.length > 0; pass += 1) {
      for (const { object, key } of left) put(object, key, this.held.get(object)?.get(key))
      left = this.changes()
    }
    return left
  }
}
