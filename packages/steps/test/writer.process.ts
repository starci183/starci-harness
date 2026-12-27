/** Writes the same run again and again, a small and a large version in turn, until it is killed. */
import { FileJournal } from "../src/machine/file-journal.ts"

const journal = new FileJournal(process.env.SHOP_FOLDER ?? "")
const small = { v: 1, id: "20260102-030405000-ab12", verb: "a", input: {}, values: {}, version: "1.0.0", startedAt: "", endedAt: null, outcome: null, over: false, held: false, behind: null, covered: false, way: null, steps: [] } as const
const large = { ...small, verb: "b", values: { text: "x".repeat(3_000_000) } }

for (;;) {
    await journal.write(small)
    await journal.write(large)
}
