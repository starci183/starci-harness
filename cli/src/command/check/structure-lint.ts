import { existsSync, readFileSync } from "node:fs"
import { dirname, posix } from "node:path"
import type { Rule } from "eslint"
import type { Program, Symbol as TypeSymbol, Type } from "typescript"

/**
 * The lint rules of the CLI's structure (contexts/harness/cli/): `structure/imports` holds contexts/harness/cli/imports.yaml, who may name whose files, and
 * `structure/orchestrator` contexts/harness/cli/tool-or-orchestrator.yaml, a command that names steps and does none itself. `structure/array-callback` holds
 * contexts/harness/cli/array-callback.yaml, a function an array method hands more than it means to take. cli/eslint.config.ts runs them.
 */

/** Any node of the syntax tree, read by its keys: the rules look at TypeScript nodes the ESTree types do not know. */
type SyntaxNode = Readonly<Record<string, unknown>> & { readonly type: string }

const isNode = (value: unknown): value is SyntaxNode => typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string"
const nodes = (value: unknown): SyntaxNode[] => (Array.isArray(value) ? value : [value]).filter(isNode)

/** Every node of a tree, the root first. */
const walk = (root: SyntaxNode): SyntaxNode[] => [root, ...Object.entries(root).flatMap(([key, value]) => (key === "parent" ? [] : nodes(value).flatMap(walk)))]

/** The name of an identifier, or of a string that stands for one (`import { "a" as b }`, `x["y"]`). */
const nameOf = (value: unknown): string | undefined => {
    if (!isNode(value)) return undefined
    if (value.type === "Identifier") return typeof value.name === "string" ? value.name : undefined
    return value.type === "Literal" && typeof value.value === "string" ? value.value : undefined
}

/** The text a string or template opens with: all of a plain string, a template up to its first hole. */
const openingText = (value: unknown): string | undefined => {
    if (!isNode(value)) return undefined
    if (value.type === "Literal") return typeof value.value === "string" ? value.value : undefined
    if (value.type !== "TemplateLiteral") return undefined
    const cooked = (nodes(value.quasis)[0]?.value as { cooked?: unknown } | undefined)?.cooked
    return typeof cooked === "string" ? cooked : undefined
}

const slashed = (file: string): string => file.replaceAll("\\", "/")

/** The path of a file inside cli/src, or undefined outside it. */
const inSource = (file: string): string | undefined => /(?:^|\/)cli\/src\/(.+)$/.exec(slashed(file))?.[1]

/** What a relative module name points at inside cli/src, seen from the file `from` (itself inside cli/src). */
const resolved = (from: string, specifier: string): string | undefined => {
    if (!/^\.\.?\/[\w@./-]*$/.test(specifier)) return undefined
    const path = posix.join(posix.dirname(from), specifier)
    return path.startsWith("..") ? undefined : path
}

/** The command group of a path of cli/src: the folder under command/, or the file of a command of one word. */
const groupOf = (path: string): string | undefined => {
    if (!path.startsWith("command/")) return undefined
    const name = path.split("/")[1]?.split(".")[0]
    return name === "" ? undefined : name
}

/** Why `from` may not name `to`, or undefined when it may. */
const importProblem = (from: string, to: string): string | undefined => {
    if (from.startsWith("shared/")) {
        const other = /^(command)\//.exec(to)?.[1] ?? /^(main|registry)\.[a-z]+$/.exec(to)?.[1]
        return other === undefined ? undefined : `contexts/harness/cli/imports.yaml: shared/ never imports ${other} (${to}). Take what you need as an argument the caller hands in, or move the shared part into shared/`
    }
    const group = groupOf(from)
    if (group === undefined) return undefined
    const other = groupOf(to)
    if (other !== undefined && other !== group) return `contexts/harness/cli/imports.yaml: the group ${group} never imports a file of the group ${other} (${to}). Call the command as a step through shared/orchestrate, or move what both use into shared/`
    // A spec reads the registry to judge it; a command is handed what it needs of the others.
    if (/^(?:main|registry)\.[a-z]+$/.test(to) && !from.endsWith(".test.ts")) return `contexts/harness/cli/imports.yaml: a command never imports ${to}. The verbs of this build are context.verbs; another command is a step through shared/orchestrate`
    return undefined
}

/**
 * contexts/harness/cli/imports.yaml. It judges every relative path written as a string, whatever carries it: an import, a type import, a re-export, `import()`, `require`, a
 * constant handed to one of them, a template up to its first hole. A path that names another group's file has no other use in a command.
 */
const imports: Rule.RuleModule = {
    meta: { type: "problem", docs: { description: "a command group imports shared/ and its own files, shared/ imports shared/" }, schema: [] },
    create: (context) => {
        const from = inSource(context.filename)
        if (from === undefined) return {}
        const judge = (node: Rule.Node): void => {
            const text = openingText(node)
            const to = text === undefined ? undefined : resolved(from, text)
            const problem = to === undefined ? undefined : importProblem(from, to)
            if (problem !== undefined) context.report({ node, message: problem })
        }
        return { Literal: judge, TemplateLiteral: judge }
    },
}

/** Modules that start a process or write a store: an orchestrator takes nothing from them but types. */
const CLOSED_MODULES = new Set(["child_process", "worker_threads", "cluster", "sqlite"])
const FS_MODULES = new Set(["fs", "fs/promises"])

/** The functions of node:fs that only read. What is not named here is refused, so a new writer needs no entry. */
const FS_READS = new Set(["access", "accessSync", "constants", "createReadStream", "existsSync", "globSync", "lstat", "lstatSync", "readFile", "readFileSync", "readdir", "readdirSync", "readlink", "readlinkSync", "realpath", "realpathSync", "stat", "statSync"])

/** The runners of shared/ and what an orchestrator may still take from each: names that start nothing of the caller's choosing. */
const RUNNERS: readonly (readonly [RegExp, ReadonlySet<string>])[] = [
    [/^shared\/exec\.[jt]s$/, new Set(["EXIT_TIMEOUT", "ToolNotStarted", "headline", "npmVersion", "pidAlive", "stderrTail"])],
    // The named readers of git: a plan needs the branch and the changed files. The runners that take any arguments are a tool's.
    [/^shared\/git\.[jt]s$/, new Set(["CHECK_CACHE_DIR", "HARNESS_CACHE_DIR", "branchBase", "changedFiles", "currentBranch", "gitCommonDir", "isAncestor", "isCacheRecordPath", "mainCheckout", "nulPaths", "refExists", "repositoryRoot", "resolveSha", "samePath", "trackedChanges", "trackedWorkChanges"])],
    [/^shared\/relay\.[jt]s$/, new Set()],
    [/^shared\/heavy(?:\/|$)/, new Set()],
]

const NONE: ReadonlySet<string> = new Set()

/** What an orchestrator may take by name from a module, or undefined when the module is no concern of the rule. */
const allowedNames = (from: string, specifier: string): ReadonlySet<string> | undefined => {
    const builtin = specifier.replace(/^node:/, "")
    if (CLOSED_MODULES.has(builtin)) return NONE
    if (FS_MODULES.has(builtin)) return FS_READS
    const to = resolved(from, specifier)
    return to === undefined ? undefined : RUNNERS.find(([file]) => file.test(to))?.[1]
}

/** One place an orchestrator's file starts a process or writes: the node and what it takes. */
interface Work {
    readonly node: SyntaxNode
    readonly what: string
}

const LOADERS = new Set(["require", "getBuiltinModule"])

/** The module a load at run time names: `import("x")`, `require("x")`, `process.getBuiltinModule("x")`. */
const loadedModule = (node: SyntaxNode): string | undefined => {
    if (node.type === "ImportExpression") return openingText(node.source)
    if (node.type !== "CallExpression" || !isNode(node.callee)) return undefined
    const callee = node.callee.type === "MemberExpression" ? node.callee.property : node.callee
    return LOADERS.has(nameOf(callee) ?? "") ? openingText(nodes(node.arguments)[0]) : undefined
}

/** The name one specifier takes from its module; `*` for the whole of it. */
const takenName = (specifier: SyntaxNode): string => {
    if (specifier.type === "ImportSpecifier") return nameOf(specifier.imported) ?? "*"
    return (specifier.type === "ExportSpecifier" ? nameOf(specifier.local) : undefined) ?? "*"
}

/** The names an import or re-export takes as values; `*` for a whole module (a namespace, a default, `export *`). */
const takenNames = (node: SyntaxNode): readonly string[] => {
    if (node.importKind === "type" || node.exportKind === "type") return []
    if (node.type === "ExportAllDeclaration") return ["*"]
    return nodes(node.specifiers)
        .filter((specifier) => specifier.importKind !== "type" && specifier.exportKind !== "type")
        .map(takenName)
}

const FROM_MODULE = new Set(["ImportDeclaration", "ExportNamedDeclaration", "ExportAllDeclaration"])

/** Every place of a file (its path inside cli/src and its tree) that takes a way to start a process or to write. */
const workOf = (from: string, tree: readonly SyntaxNode[]): Work[] =>
    tree.flatMap((node): Work[] => {
        const loaded = loadedModule(node)
        if (loaded !== undefined) return allowedNames(from, loaded) === undefined ? [] : [{ node, what: `loads ${loaded}` }]
        const specifier = FROM_MODULE.has(node.type) ? openingText(node.source) : undefined
        const allowed = specifier === undefined ? undefined : allowedNames(from, specifier)
        if (specifier === undefined || allowed === undefined) return []
        const refused = takenNames(node).filter((name) => !allowed.has(name))
        return refused.length === 0 ? [] : [{ node, what: `takes ${refused.map((name) => (name === "*" ? "all" : name)).join(", ")} from ${specifier}` }]
    })

/** The files of the same folder a tree imports as values, each with the node that names it. */
const neighbours = (tree: readonly SyntaxNode[]): { readonly node: SyntaxNode; readonly name: string }[] =>
    tree.flatMap((node) => {
        const name = loadedModule(node) ?? (FROM_MODULE.has(node.type) && takenNames(node).length > 0 ? openingText(node.source) : undefined)
        return name !== undefined && /^\.\/[^/]+$/.test(name) ? [{ node, name }] : []
    })

/** The object a `defineVerb({...})` call declares its verb with. */
const verbObjects = (tree: readonly SyntaxNode[]): SyntaxNode[] => tree.filter((node) => node.type === "CallExpression" && nameOf(node.callee) === "defineVerb").flatMap((node) => nodes(node.arguments).slice(0, 1))

const declaresOrchestrator = (verb: SyntaxNode): boolean => nodes(verb.properties).some((property) => nameOf(property.key) === "orchestrator" && isNode(property.value) && property.value.value === true)

/** Parses a source file with the parser that parses the linted one; a file it cannot parse is an error, never a file with nothing in it. */
type Parse = (text: string) => SyntaxNode

const parserOf = (context: Rule.RuleContext): Parse => {
    const parser = (context.languageOptions as { readonly parser?: { readonly parseForESLint?: (text: string, options: object) => { readonly ast: unknown } } }).parser
    return (text) => {
        const tree = parser?.parseForESLint?.(text, { range: true, loc: true, sourceType: "module" }).ast
        if (!isNode(tree)) throw new Error("structure/orchestrator needs the TypeScript parser to read the files a command imports")
        return tree
    }
}

/** The work of the files a file reaches through its own folder, each reported at the import that leads there. */
const reachedWork = (context: Rule.RuleContext, from: string, tree: readonly SyntaxNode[]): Work[] => {
    const parse = parserOf(context)
    const folder = dirname(slashed(context.filename))
    const seen = new Set([posix.basename(from)])
    const follow = (name: string, at: SyntaxNode): Work[] => {
        const file = posix.basename(name).replace(/\.js$/, ".ts")
        const path = `${folder}/${file}`
        if (seen.has(file) || !existsSync(path)) return []
        seen.add(file)
        const inner = walk(parse(readFileSync(path, "utf8")))
        const own = workOf(`${posix.dirname(from)}/${file}`, inner).map(({ what }) => ({ node: at, what: `reaches ${file}, which ${what}` }))
        return [...own, ...neighbours(inner).flatMap((next) => follow(next.name, at))]
    }
    return neighbours(tree).flatMap(({ node, name }) => follow(name, node))
}

/**
 * contexts/harness/cli/tool-or-orchestrator.yaml. A file that defines an orchestrator, and the files of its own folder it reaches, take no way to start a process or to write a file. A
 * judge step is a function in one of these files, so it is held by the same line: it may read, decide and ask for more steps.
 */
const orchestrator: Rule.RuleModule = {
    meta: { type: "problem", docs: { description: "an orchestrator names steps: it starts no process and writes no file" }, schema: [] },
    create: (context) => {
        const from = inSource(context.filename)
        if (from === undefined) return {}
        return {
            Program: (program): void => {
                const tree = walk(program as unknown as SyntaxNode)
                const report = (node: SyntaxNode, message: string): void => {
                    context.report({ node: node as unknown as Rule.Node, message })
                }
                const verbs = verbObjects(tree)
                if (!verbs.some(declaresOrchestrator)) {
                    const uses = tree.find((node) => node.type === "ImportDeclaration" && takenNames(node).length > 0 && /^shared\/orchestrate(?:\/|$)/.test(resolved(from, openingText(node.source) ?? "") ?? ""))
                    if (uses !== undefined && verbs.length > 0) report(uses, "contexts/harness/cli/tool-or-orchestrator.yaml: this command calls steps through shared/orchestrate, so it is an orchestrator. Say so in its definition: orchestrator: true")
                    return
                }
                for (const { node, what } of [...workOf(from, tree), ...reachedWork(context, from, tree)]) {
                    report(node, `contexts/harness/cli/tool-or-orchestrator.yaml: an orchestrator starts no process and writes no file, and this one ${what}. Name the command that does it as a step; a judge step reads, decides and asks for more steps. From node:fs import the reading functions by name`)
                }
            },
        }
    },
}

/** The array methods that hand their callback the index and the array after the value (a reducer gets its total before them). */
const CALLBACK_METHODS = new Set(["every", "filter", "find", "findIndex", "findLast", "findLastIndex", "flatMap", "forEach", "map", "reduce", "reduceRight", "some"])

/** The functions an argument names: a name or a member, in each branch of a condition. A function written in place or made by a call names its own parameters. */
const namedFunctions = (argument: unknown): SyntaxNode[] => {
    if (!isNode(argument)) return []
    if (argument.type === "ConditionalExpression") return [argument.consequent, argument.alternate].flatMap((branch) => namedFunctions(branch))
    return argument.type === "Identifier" || argument.type === "MemberExpression" ? [argument] : []
}

const isRest = (parameter: TypeSymbol | undefined): boolean => {
    const declared = parameter?.valueDeclaration
    return declared !== undefined && "dotDotDotToken" in declared && declared.dotDotDotToken !== undefined
}

/** Whether a function takes more than one value in one of its forms; one whose parameters nobody can tell does as well. */
const takesMore = (type: Type): boolean => {
    const forms = (type.isUnion() ? type.types : [type]).map((part) => part.getCallSignatures())
    return forms.some((signatures) => signatures.length === 0 || signatures.some(({ parameters }) => parameters.length > 1 || isRest(parameters.at(-1))))
}

/** What the TypeScript parser hands a rule when it lints with types. */
interface TypedServices {
    readonly program: Program
    readonly getTypeAtLocation: (node: SyntaxNode) => Type
}

const isTyped = (services: object): services is TypedServices => "program" in services && services.program !== null && "getTypeAtLocation" in services

/**
 * contexts/harness/cli/array-callback.yaml. It judges as Sonar's S7727 does: the receiver is an array and the function passed by its name has a second parameter. A rest parameter,
 * which takes the index just as well, Sonar lets pass and this rule does not.
 */
const arrayCallback: Rule.RuleModule = {
    meta: { type: "problem", docs: { description: "a function passed by name to an array method takes the value alone" }, schema: [] },
    create: (context) => {
        const services = context.sourceCode.parserServices as object
        if (!isTyped(services)) throw new Error("structure/array-callback needs the types: lint with the projectService of cli/eslint.config.ts")
        const checker = services.program.getTypeChecker()
        const typeOf = (node: SyntaxNode): Type => services.getTypeAtLocation(node)
        const isArray = (node: SyntaxNode): boolean => {
            const type = checker.getNonNullableType(typeOf(node))
            const known = checker.getBaseConstraintOfType(type) ?? type
            return (known.isUnion() ? known.types : [known]).every((part) => checker.isArrayType(part) || checker.isTupleType(part))
        }
        return {
            CallExpression: (call): void => {
                const { callee } = call as unknown as SyntaxNode
                if (!isNode(callee) || callee.type !== "MemberExpression" || callee.computed === true || !isNode(callee.object)) return
                const method = nameOf(callee.property) ?? ""
                const functions = CALLBACK_METHODS.has(method) ? namedFunctions(call.arguments[0]).filter((node) => takesMore(typeOf(node))) : []
                if (functions.length === 0 || !isArray(callee.object)) return
                for (const node of functions) {
                    const name = context.sourceCode.getText(node as unknown as Rule.Node)
                    context.report({ node: node as unknown as Rule.Node, message: `contexts/harness/cli/array-callback.yaml: ${method} hands ${name} the index and the array as well, and it has a parameter for them. Name in the call what it is to get, as in .${method}((one) => ${name}(one))` })
                }
            },
        }
    },
}

/** The plugin cli/eslint.config.ts loads as `structure`. */
export const structureLint = { rules: { imports, orchestrator, "array-callback": arrayCallback } }
