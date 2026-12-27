/**
 * Whether a run of the world projects needs the test world at all. A world's globalSetup (containers, migrations) runs in jest's main process before any
 * runner could skip a file, so the question is asked there: the sequencer (world-sequencer.ts) notes the files jest selected, and the globalSetup the preset
 * configures (world-setup.ts) calls the app's own only when one of them has to run. Any doubt starts the world.
 */

import { CACHED_KINDS, CACHE_ENV, SpecCache, SpecInputs, type CacheMode, type Plan } from "./world-cache"

/** One spec file jest selected for this run. */
export interface Selected {
  readonly path: string
  readonly kind: string
  readonly rootDir: string
}

const SELECTED = Symbol.for("@starci/jest-preset/selected")
const STANDING = Symbol.for("@starci/jest-preset/all-cached")
const held = globalThis as { [SELECTED]?: readonly Selected[]; [STANDING]?: ReadonlyMap<string, Plan> | undefined }

/** The files of the run that is about to start. */
export function noteSelected(specs: readonly Selected[]): void {
  held[SELECTED] = specs
}

/** How this jest run reads the cache: `--fresh`, spec paths named on the command line, a test-name filter. */
export function modeOf(config: object): CacheMode {
  const patterns: unknown = Reflect.get(config, "testPathPatterns") ?? Reflect.get(config, "testPathPattern")
  const listed = typeof patterns === "object" && patterns !== null ? Reflect.get(patterns, "patterns") : patterns
  const named = Array.isArray(listed) ? listed.length > 0 : typeof listed === "string" && listed !== ""
  const filter: unknown = Reflect.get(config, "testNamePattern")
  return { fresh: process.env[CACHE_ENV] === "off", named, partial: typeof filter === "string" && filter !== "" }
}

/** The plans of the selected world specs when the cache holds every one of them green, by path; undefined when one has to run or nothing can be said. */
function everyPlan(config: object): Map<string, Plan> | undefined {
  try {
    const specs = (held[SELECTED] ?? []).filter((spec) => CACHED_KINDS.includes(spec.kind))
    const caches = new Map<string, SpecCache>()
    const plans = new Map<string, Plan>()
    for (const spec of specs) {
      const cache = caches.get(spec.rootDir) ?? new SpecCache(new SpecInputs(spec.rootDir), modeOf(config))
      caches.set(spec.rootDir, cache)
      if (!cache.available) return undefined
      const plan = cache.plan(spec.path, spec.kind)
      // the first file that has to run settles it: the world starts, and the runner plans the files itself
      if (plan.run) return undefined
      plans.set(spec.path, plan)
    }
    return plans.size > 0 ? plans : undefined
  } catch {
    return undefined
  }
}

/** Decides for the run that is starting, and keeps the answer for the runner and the teardown. */
export function standDown(config: object): boolean {
  held[STANDING] = everyPlan(config)
  return held[STANDING] !== undefined
}

/** The plans of a run that started no world; undefined when the world is up. */
export const stoodDown = (): ReadonlyMap<string, Plan> | undefined => held[STANDING]
