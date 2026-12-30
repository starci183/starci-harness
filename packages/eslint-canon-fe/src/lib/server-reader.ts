/**
 * The one file of `hooks/` that is not client code: `hooks/<domain>/<name>.server.ts`, a guest read for the document head and the preview
 * image of a page (`fe-swr-outside-family`, contexts/code/fe/data/page-head.yaml). Its place is judged by its path alone, so a rule that lints it and a rule that lints its importer agree.
 */
import type { HfsView } from "./hfs.ts"

/** A server reader is named for what it reads, never like a hook: `publicCvHead.server.ts`. */
const READER_FILE = /^(?!use[A-Z0-9])[a-z][A-Za-z0-9]*\.server\.ts$/

/** True for a file (absolute or repo-relative) that is a server reader: directly in a domain folder of `hooks/`, never in a family folder (`hooks/swr`, `hooks/rhf`, ...). */
export const isServerReaderPath = (hfs: HfsView, file: string): boolean => {
  const found = hfs.classify(file)
  if (found.slot !== "fe.hooks" || found.root === undefined) return false
  const relative = hfs.relative(file)
  if (relative === found.root) return false
  return READER_FILE.test(relative.slice(found.root.length + 1))
}
