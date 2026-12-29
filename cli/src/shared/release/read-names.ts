/** The variables that tell the processes of a gate step to write down what they read (read-trace.ts, which a gate must not load into itself). */

/** The folder the notes go to. */
export const READS_FOLDER = "STARCI_READS"
/** The repository whose files are noted. */
export const READS_ROOT = "STARCI_READS_ROOT"
/** The spec file a process works for, once it is known. */
export const READS_OWNER = "STARCI_READS_OWNER"
/** A word of a command longer than this is cut in its note: what follows is unknown to the reader, which then trusts none of it. No shell of Windows takes a longer one. */
export const MOST_CHARS = 8000

const preload = `--import=${new URL("./read-trace.js", import.meta.url).href}`

/** Remove just the option we added. Keep spacing inside quoted options. */
export const withoutRecorder = (options = ""): string => options.split(" ").filter((word) => word !== preload).join(" ").trim()

/** Watch the step's own preloads too, even if a parent already added the recorder after them. */
export const withRecorder = (options?: string): string => `${preload} ${withoutRecorder(options)}`.trim()
