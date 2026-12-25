/**
 * The setup file of every project: a spec, or the code it runs, never ends the process jest runs in. `process.exit(0)` there ends the whole run with code 0 and without a
 * report, green even when a spec in another file is red, with and without `--forceExit`. So the three calls that end a process throw during tests, and the spec that met
 * one is red and named. A spec that puts its own mock on the call keeps it: `jest.spyOn(process, "exit")` replaces this one, and a restore brings this one back.
 * jest gives each spec file its own `process` object, so nothing here reaches jest itself or a child process.
 */

/** The failure code of a call that would have ended the run. */
const PROCESS_ENDED = "JEST_PRESET_PROCESS_ENDED"

/** The running spec file and test, as jest's `expect` knows them; a call outside a test names the file alone. */
function whereabouts(): string {
  const { testPath, currentTestName } = expect.getState()
  return `${testPath ?? "a spec"}${currentTestName === undefined ? "" : ` ("${currentTestName}")`}`
}

function refuse(call: string): never {
  throw Object.assign(
    new Error(
      `${PROCESS_ENDED}: ${call} was called in ${whereabouts()}. It would end the whole jest run, green whatever the other specs found. Put a mock on it ` +
        `(jest.spyOn(process, "exit").mockImplementation(...)) and assert the call, or run the code that exits in a child process and assert its exit code`,
    ),
    { code: PROCESS_ENDED },
  )
}

const refusalOf = (name: string) => (...args: readonly unknown[]): never => refuse(`process.${name}(${args.map(String).join(", ")})`)

for (const name of ["exit", "reallyExit", "abort"]) Object.defineProperty(process, name, { value: refusalOf(name), configurable: true, enumerable: true, writable: true })

export {}
