// spec-runner.ts - the test runner of the unit project: Jest's circus, and a second look at a spec that failed in an environment other files had used before it. It runs
// again in one of its own, as every spec would without the sharing, and that verdict stands. Red both times is the spec's own fault. Green alone means a library keeps
// something of an earlier file: the spec is green, the run says so by name, and the environment is let go.
import { createRequire } from "node:module"
import type { Config } from "@jest/types"
import type { TestResult } from "@jest/test-result"
import type SharedEnvironment = require("./shared-environment.ts")
import type SharedRuntime = require("./shared-runtime.ts")
import environments = require("./shared-environment.ts")

const fromJest = createRequire(require.resolve("jest"))
const fromCore = createRequire(fromJest.resolve("@jest/core"))
const fromConfig = createRequire(fromCore.resolve("jest-config"))
const fromRunner = createRequire(fromCore.resolve("jest-runner"))

type Runner = (globalConfig: Config.GlobalConfig, config: Config.ProjectConfig, environment: InstanceType<typeof SharedEnvironment>, runtime: InstanceType<typeof SharedRuntime>, testPath: string, send?: unknown) => Promise<TestResult>
type RunTest = (testPath: string, globalConfig: Config.GlobalConfig, config: Config.ProjectConfig, resolver: unknown, context: unknown) => Promise<TestResult>

const circus = fromConfig("jest-circus/runner") as Runner
const runTest = (fromRunner("./runTest") as { default: RunTest }).default

/** How much of the first failure the note repeats, and how many of the earlier files it names. */
const FAILURE_LINES = 12
const NAMED_FILES = 10

const isGreen = (result: TestResult): boolean => !result.testExecError && !result.failureMessage && result.numFailingTests === 0

const specRunner: Runner = async (globalConfig, config, environment, runtime, testPath, send) => {
  const before = environment.shared?.files ?? []
  let first: string
  try {
    const result = await circus(globalConfig, config, environment, runtime, testPath, send)
    if (before.length === 0 || isGreen(result)) return result
    first = result.failureMessage ?? String(result.testExecError?.stack ?? "")
  } catch (error) {
    if (before.length === 0) throw error
    first = error instanceof Error ? (error.stack ?? error.message) : String(error)
  }
  const files = [...before]
  environment.letGo()
  environments.runAlone(testPath)
  const own = await runTest(testPath, globalConfig, config, runtime._resolver, runtime._coverageOptions)
  runtime.answerWith(own.v8Coverage ?? [], isGreen(own) ? files.length : 0)
  const console = environment.global.console as Console & { _buffer?: unknown }
  // What the spec printed is what it printed alone.
  if ("_buffer" in console) console._buffer = own.console ?? []
  if (isGreen(own)) {
    const named = files.slice(-NAMED_FILES).reverse()
    console.warn(`JEST_PRESET_SHARED_STATE: this spec failed after ${String(files.length)} spec ${files.length === 1 ? "file" : "files"} had used the same environment, and passes in one of its own, which is the verdict that stands. A library keeps something an earlier file did, out of the reach of what the preset takes back between two files.\nBefore it ran, latest first: ${named.join(", ")}${files.length > named.length ? ", ..." : ""}\nIt had failed with:\n${first.split("\n").slice(0, FAILURE_LINES).join("\n")}`)
  }
  return own
}

export = specRunner
