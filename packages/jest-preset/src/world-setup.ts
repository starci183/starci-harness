/**
 * The globalSetup of the world projects: the app's `src/tests/world/global-setup.ts`.
 * jest's transform hook is live while this function runs, so the app's TypeScript file is required from here.
 */

import path from "node:path"
import { withImportCondition } from "./main-process-import"

type Hook = (globalConfig: object, projectConfig: { readonly rootDir: string }) => unknown

async function worldSetup(globalConfig: object, projectConfig: { readonly rootDir: string }): Promise<void> {
  await withImportCondition(async () => {
    const loaded: unknown = require(path.join(projectConfig.rootDir, "src", "tests", "world", "global-setup.ts"))
    const hook = (typeof loaded === "function" ? loaded : Reflect.get(Object(loaded), "default")) as Hook
    await hook(globalConfig, projectConfig)
  })
}

export = worldSetup
