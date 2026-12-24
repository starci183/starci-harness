// Which ports a wire enters by: plain values, which a server component can read too.

/** Whether a port is an entry: its id starts with `in` (`in`, `in:0`, ...), so its handle is a target; every other port is a source. */
export const isEntryPort = (id: string): boolean => id.startsWith("in")
