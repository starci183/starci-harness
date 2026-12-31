/**
 * The compiler the hermetic apps are typed with: TypeScript itself, parsing each of its own `lib.*.d.ts` files once per spec process.
 * The project graph builds new programs for every fixture app, and parsing the libraries (DOM included) was most of the cost of each one. Only the files of
 * the compiler's own lib folder are kept, which no spec writes; a fixture's files are parsed afresh every time, also when a case rewrites them in place.
 */
import { createRequire } from "node:module"
import path from "node:path"
import type tsModule from "typescript"

const real = createRequire(import.meta.url)("typescript") as typeof tsModule

const fold = (file: string): string => (process.platform === "win32" ? path.resolve(file).toLowerCase() : path.resolve(file))
const LIB_FOLDER = fold(path.dirname(real.getDefaultLibFilePath({})))
const isLib = (file: string): boolean => fold(path.dirname(file)) === LIB_FOLDER && /^lib(\..+)?\.d\.ts$/.test(path.basename(file))

const parsed = new Map<string, tsModule.SourceFile>()

const createCompilerHost = (options: tsModule.CompilerOptions, setParentNodes?: boolean): tsModule.CompilerHost => {
    const host = real.createCompilerHost(options, setParentNodes)
    const read = host.getSourceFile.bind(host)
    host.getSourceFile = (file, version, onError, fresh) => {
        if (fresh === true || !isLib(file)) return read(file, version, onError, fresh)
        const key = `${fold(file)}\0${String(setParentNodes)}\0${JSON.stringify(version)}`
        const kept = parsed.get(key) ?? read(file, version, onError, fresh)
        if (kept !== undefined) parsed.set(key, kept)
        return kept
    }
    return host
}

const createProgram = (first: tsModule.CreateProgramOptions | readonly string[], options?: tsModule.CompilerOptions, host?: tsModule.CompilerHost, old?: tsModule.Program, diagnostics?: readonly tsModule.Diagnostic[]): tsModule.Program =>
    "rootNames" in first
        ? real.createProgram({ ...first, host: first.host ?? createCompilerHost(first.options) })
        : real.createProgram(first, options ?? {}, host ?? createCompilerHost(options ?? {}), old, diagnostics)

let libraries: tsModule.DocumentRegistry | undefined

/** A registry of the caller's own, which hands the compiler's libraries to the one registry of the process. */
const createDocumentRegistry = (useCaseSensitiveFileNames?: boolean, currentDirectory?: string): tsModule.DocumentRegistry => {
    const own = real.createDocumentRegistry(useCaseSensitiveFileNames, currentDirectory)
    const shared = (libraries ??= real.createDocumentRegistry(useCaseSensitiveFileNames, currentDirectory))
    return { ...own, acquireDocument: (file, ...rest) => (isLib(file) ? shared : own).acquireDocument(file, ...rest) }
}

/** TypeScript with the three doors that parse a library going through the process's one copy of it. */
export const ts: typeof tsModule = { ...real, createCompilerHost, createProgram, createDocumentRegistry }
