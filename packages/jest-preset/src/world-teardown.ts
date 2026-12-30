/** The globalTeardown of the world projects: the app's `src/tests/world/global-teardown.ts`, when its world was started (world-setup.ts). */

import fs from "node:fs"
import path from "node:path"
import { withImportCondition } from "./main-process-import"

type Hook = (globalConfig: object, projectConfig: { readonly rootDir: string }) => unknown

async function worldTeardown(globalConfig: object, projectConfig: { readonly rootDir: string }): Promise<void> {
  const file = path.join(projectConfig.rootDir, "src", "tests", "world", "global-teardown.ts")
  if (!fs.existsSync(file)) return
  await withImportCondition(async () => {
    const loaded: unknown = require(file)
    const hook = (typeof loaded === "function" ? loaded : Reflect.get(Object(loaded), "default")) as Hook
    await hook(globalConfig, projectConfig)
  })
}

export = worldTeardown
