import { registerHooks } from "node:module"
import { dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { typeNear } from "./module-kind.ts"

const IN_PACKAGE = /^.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+/u

/**
 * What import-resolver.ts does for a spec, for a file jest's main process requires (the world's global setup and teardown): an ES module of an installed package is
 * compiled to `require` there too, so a dependency that exports only the `import` condition has no entry for it. That one failure is asked again under `import`; a
 * CommonJS package gains nothing, and a package with both entries keeps the one it has. Ends with the call it was made for.
 */
export async function withImportCondition<Result>(run: () => Promise<Result>): Promise<Result> {
    const hooks = registerHooks({
        resolve(specifier, context, nextResolve) {
            try {
                return nextResolve(specifier, context)
            } catch (error) {
                const { parentURL, conditions } = context
                if (Reflect.get(Object(error), "code") !== "ERR_PACKAGE_PATH_NOT_EXPORTED" || !parentURL?.startsWith("file:") || !conditions.includes("require")) throw error
                const folder = dirname(fileURLToPath(parentURL))
                const owner = IN_PACKAGE.exec(folder)?.[0]
                if (owner === undefined || typeNear(folder, owner, new Map()) !== "module") throw error
                // a `require` carries no import attributes, an import always does: a hook below this one may read them
                return nextResolve(specifier, { ...context, importAttributes: { ...context.importAttributes }, conditions: conditions.map((condition) => (condition === "require" ? "import" : condition)) })
            }
        },
    })
    try {
        return await run()
    } finally {
        hooks.deregister()
    }
}
