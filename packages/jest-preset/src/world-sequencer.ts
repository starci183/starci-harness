/**
 * The stock test sequencer of the jest that loads this preset, noting the files of the run for the globalSetup (world-gate.ts): jest sorts them before
 * it calls any globalSetup.
 */

import { createRequire } from "node:module"
import path from "node:path"
import type { Test } from "jest-runner"
import { noteSelected } from "./world-gate"
import { kindOf } from "./world-kind"

/** What this module uses of the stock sequencer; jest constructs it with its own arguments. */
type Sequencer = new (...args: unknown[]) => { sort(tests: Test[]): Test[] | Promise<Test[]> }

/** Resolved through jest's own dependency chain (jest -> @jest/core -> @jest/test-sequencer), like the runner. */
function stockSequencer(root = process.cwd()): Sequencer {
  const fromRoot = createRequire(path.join(root, "package.json"))
  const fromJest = createRequire(fromRoot.resolve("jest/package.json"))
  const fromCore = createRequire(fromJest.resolve("@jest/core"))
  const loaded: { default?: Sequencer } & Sequencer = fromCore("@jest/test-sequencer")
  return loaded.default ?? loaded
}

const Stock = stockSequencer()

class WorldSequencer extends Stock {
  override async sort(tests: Test[]): Promise<Test[]> {
    const sorted = await super.sort(tests)
    noteSelected(sorted.map((test) => ({ path: test.path, kind: kindOf(test), rootDir: test.context.config.rootDir })))
    return sorted
  }
}

export = WorldSequencer
