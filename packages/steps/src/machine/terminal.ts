import { createInterface } from "node:readline"
import { Writable } from "node:stream"
import type { RunScreen } from "../ports.ts"

/** The terminal this program was started in. */
export class Terminal implements RunScreen {
    constructor() {
        // a terminal that is gone answers every line with an error, and the run goes on without it
        process.stdout.on("error", () => undefined)
    }

    print(line: string): void {
        process.stdout.write(`${line}\n`)
    }

    ask(question: string, hidden: boolean): Promise<string | null> {
        if (!process.stdin.isTTY) return Promise.resolve(null)
        process.stderr.write(question)
        // the line editor writes back what is typed; for a secret it writes into nothing
        const silent = new Writable({
            write: (_chunk, _encoding, done) => {
                done()
            },
        })
        const reader = createInterface({ input: process.stdin, output: hidden ? silent : process.stderr, terminal: true })
        return new Promise((resolve) => {
            const end = (answer: string | null): void => {
                reader.close()
                if (hidden) process.stderr.write("\n")
                resolve(answer)
            }
            reader.once("line", end)
            reader.once("SIGINT", () => {
                end(null)
                process.kill(process.pid, "SIGINT")
            })
        })
    }
}
