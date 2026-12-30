import { join } from "node:path"
import type { HfsView } from "../shared/hfs.ts"

/** The path template of a slot the manifest must declare. */
const slotPath = (hfs: HfsView, id: string): string => {
  const slot = hfs.slot(id)
  if (slot === null) throw new Error(`The slot manifest declares no slot ${id}`)
  return slot.path
}

/**
 * The stylesheets an app declares its theme in: the route slot's `globals.css` (`fe.route`, named by its `allows`) and the brand slot's
 * `brand.css` (`fe.modules.brand`), both with `<app>` filled from the linted file's slot; none for a file of no app (a shared package has no
 * theme of its own). The candidates are side-relative and include missing files: the rule that reads them and its cache declaration ask
 * exactly the same slot view.
 */
export const themeFiles = (file: string, hfs: HfsView): readonly string[] => {
  const app = hfs.classify(file).bindings?.app
  if (app === undefined) return []
  return [
    join(slotPath(hfs, "fe.route").replace("<app>", app), "globals.css"),
    slotPath(hfs, "fe.modules.brand").replace("<app>", app),
  ]
}
