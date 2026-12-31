// shared-environment.ts - the environment of the unit project: Jest's node environment, handed to one spec file after the other of a process. Between two files
// everything on its globals goes back to what it was when the environment was made; an environment that cannot be put back, or that has grown old, is let go.
import { createRequire } from "node:module"
import { getHeapStatistics } from "node:v8"
import type { EnvironmentContext, JestEnvironmentConfig } from "@jest/environment"
import { SharedState } from "./shared-state.ts"

const fromJest = createRequire(require.resolve("jest"))
const fromCore = createRequire(fromJest.resolve("@jest/core"))
const fromConfig = createRequire(fromCore.resolve("jest-config"))
const NodeEnvironment = (fromConfig("jest-environment-node") as typeof import("jest-environment-node")).TestEnvironment

/** An environment is let go after this many files, or once the heap is this full: what a library keeps of every file it met goes with it. */
const MOST_FILES = 150
const MOST_HEAP = 0.6

/** The environment kept for each project of the process (its config id, and the options a spec file may set). */
const kept = new Map<string, SharedEnvironment>()
/** The spec files that get an environment of their own the next time they run. */
const alone = new Set<string>()

const isObject = (value: unknown): value is object => (typeof value === "object" && value !== null) || typeof value === "function"

class SharedEnvironment extends NodeEnvironment {
  /** Undefined for a file that runs alone. */
  readonly shared: SharedState | undefined
  /** The spec file that runs in it now. */
  private testPath = ""

  constructor(config: JestEnvironmentConfig, context: EnvironmentContext) {
    const { projectConfig } = config
    const own = alone.delete(context.testPath) || process.env["STARCI_SPEC_ALONE"] === "1"
    const key = `${projectConfig.id}\0${JSON.stringify(projectConfig.testEnvironmentOptions)}`
    const known = own ? undefined : kept.get(key)
    if (known !== undefined) {
      known.testPath = context.testPath
      return known
    }
    super(config, context)
    this.testPath = context.testPath
    if (own) return
    this.shared = new SharedState()
    this.holdGlobals(this.shared)
    kept.set(key, this)
  }

  /** The next run of `file` shares nothing. */
  static runAlone(file: string): void {
    alone.add(file)
  }

  /** Lets go of this environment: the next file makes a new one. */
  letGo(): void {
    for (const [key, environment] of kept) if (environment === this) kept.delete(key)
  }

  override async teardown(): Promise<void> {
    const { shared } = this
    if (shared === undefined || ![...kept.values()].includes(this)) return super.teardown()
    this.fakeTimers?.useRealTimers()
    this.fakeTimersModern?.useRealTimers()
    this.moduleMocker?.resetAllMocks()
    shared.current = undefined
    shared.files.push(this.testPath)
    const restored = [shared.restoreLibraries(), shared.globals.restore().length === 0].every(Boolean)
    const { used_heap_size: used, heap_size_limit: limit } = getHeapStatistics()
    if (restored && shared.files.length < MOST_FILES && used < limit * MOST_HEAP) return
    this.letGo()
    return super.teardown()
  }

  /** Keeps the globals, what each of them carries and its prototype. A getter is one of Node's lazy globals and is not read. */
  private holdGlobals(shared: SharedState): void {
    const { global } = this
    shared.globals.hold(global)
    for (const key of Reflect.ownKeys(global)) {
      const value: unknown = Reflect.getOwnPropertyDescriptor(global, key)?.value
      if (!isObject(value) || (value as unknown) === global) continue
      shared.globals.hold(value)
      const prototype: unknown = Reflect.getOwnPropertyDescriptor(value, "prototype")?.value
      if (isObject(prototype)) shared.globals.hold(prototype)
    }
    shared.globals.hold(global.process.env)
    const listeners: unknown = Reflect.get(global.process, "_events")
    if (isObject(listeners)) shared.globals.hold(listeners)
  }
}

export = SharedEnvironment
