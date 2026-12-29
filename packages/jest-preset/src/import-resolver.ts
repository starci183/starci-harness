import { typeNear } from "./module-kind.ts"

interface Options {
    readonly basedir?: string
    readonly conditions?: readonly string[]
    readonly defaultResolver: (request: string, options: Options) => string
}

// ts-jest emits require for ESM imports. Retry an unresolved dependency from installed code
// under the import condition, keeping Node's other conditions and normal dual-package priority.
function resolveImport(request: string, options: Options): string {
    try {
        return options.defaultResolver(request, options)
    } catch (error) {
        const { basedir, conditions } = options
        if (!basedir || !/[\\/]node_modules(?:[\\/]|$)/u.test(basedir) || !conditions?.includes("require") ||
            !/^(?:@[\w.-]+\/)?[\w-][\w.-]*(?:\/|$)/u.test(request)) throw error
        const owner = /^.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+/u.exec(basedir)?.[0]
        if (!owner || typeNear(basedir, owner, new Map()) !== "module") throw error
        try {
            return options.defaultResolver(request, {
                ...options,
                conditions: conditions.map(condition => condition === "require" ? "import" : condition),
            })
        } catch {
            throw error
        }
    }
}

export = resolveImport
