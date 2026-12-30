/**
 * lib/foreign.ts is the only road from a rule of this canon to code that may stand in another file. A road beside it would hand a rule
 * a file nobody wrote down, and the result cache of `starci app check --gate lint` would keep a verdict that no longer holds. This spec
 * reads every source of the canon with the type checker and refuses every other road; what it cannot prove harmless it refuses too.
 */
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import ts from "typescript"
import plugin from "../index.ts"
import { declarationsOf, foreignMemo, isNoted, noted, programSourcesOf, sourcesMatching, type ForeignReads, type SourceQuery } from "./foreign.ts"
import type { RuleModule } from "./rule.ts"

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url))).replaceAll("\\", "/")
const DOOR = `${SRC}/lib/foreign.ts`
const PLANTED = `${SRC}/planted.ts`

/** The names by which code gets a node or a source of another file. */
const ROADS = new Set(["declarations", "valueDeclaration", "getDeclarations", "declaration", "getDeclaration", "getSourceFile", "getSourceFiles", "resolveModuleName"])
/** The caches a module may hold itself: none of them keeps anything the door handed out. */
const OWN_CACHES = new Map([
    ["lib/schema-values.ts", "CACHE"],
    ["lib/subject-values.ts", "VALUE_OBJECTS"],
    ["testing/unit-spec.ts", "COMPILED"],
])

const config = ts.parseJsonConfigFileContent(
    ts.readConfigFile(`${SRC}/../tsconfig.json`, (file) => ts.sys.readFile(file)).config,
    ts.sys,
    path.resolve(SRC, ".."),
)

/** A program of the canon's sources, with `planted` standing among them when it is given. */
const programOf = (planted: string | null): ts.Program => {
    const host = ts.createCompilerHost(config.options)
    const read = host.getSourceFile.bind(host)
    host.getSourceFile = (file, language, ...rest) => (planted !== null && file === PLANTED ? ts.createSourceFile(file, planted, language, true) : read(file, language, ...rest))
    const exists = host.fileExists.bind(host)
    host.fileExists = (file) => (planted !== null && file === PLANTED) || exists(file)
    return ts.createProgram(planted === null ? config.fileNames : [PLANTED], config.options, host)
}

/**
 * Whether reading `name` of `receiver` is provably no road: the property is one of the linted file's own AST
 * (`@typescript-eslint`), or the list a variable statement writes (`VariableDeclarationList.declarations`).
 */
const harmless = (checker: ts.TypeChecker, receiver: ts.Type, name: string): boolean => {
    const whole = checker.getNonNullableType(receiver)
    return (whole.isUnion() ? whole.types : [whole]).every((part) => {
        const declarations = checker.getPropertyOfType(part, name)?.getDeclarations() ?? []
        return declarations.length > 0 && declarations.every((declaration) => {
            const file = declaration.getSourceFile().fileName
            const holder = declaration.parent
            return file.includes("/node_modules/@typescript-eslint/")
                || (name === "declarations" && ts.isInterfaceDeclaration(holder) && holder.name.text === "VariableDeclarationList")
        })
    })
}

/** Every road beside the door in one source, as `line: text`. */
const roadsIn = (program: ts.Program, source: ts.SourceFile): string[] => {
    const checker = program.getTypeChecker()
    const found: string[] = []
    const refuse = (node: ts.Node): void => {
        found.push(`${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}: ${node.getText(source).split("\n")[0]}`)
    }
    const holdsForeign = (type: ts.Type): boolean => /^(Symbol|Signature|Program)$/.test(checker.getNonNullableType(type).getSymbol()?.getName() ?? "")
    const visit = (node: ts.Node): void => {
        if (ts.isPropertyAccessExpression(node) && ROADS.has(node.name.text) && !harmless(checker, checker.getTypeAtLocation(node.expression), node.name.text)) refuse(node)
        if (ts.isElementAccessExpression(node)) {
            const key = node.argumentExpression
            if ((ts.isStringLiteralLike(key) && ROADS.has(key.text)) || holdsForeign(checker.getTypeAtLocation(node.expression))) refuse(node)
        }
        if (ts.isObjectBindingPattern(node)) {
            for (const element of node.elements) {
                const key = element.propertyName ?? element.name
                if ((ts.isIdentifier(key) || ts.isStringLiteral(key)) && ROADS.has(key.text) && !harmless(checker, checker.getTypeAtLocation(node), key.text)) refuse(element)
            }
        }
        if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isObjectLiteralExpression(node.left)) {
            for (const property of node.left.properties) {
                if (property.name && ts.isIdentifier(property.name) && ROADS.has(property.name.text) && !harmless(checker, checker.getTypeAtLocation(node.right), property.name.text)) refuse(property)
            }
        }
        if (ts.isImportSpecifier(node) && ROADS.has((node.propertyName ?? node.name).text)) refuse(node)
        ts.forEachChild(node, visit)
    }
    visit(source)
    return found
}

/** The caches a source holds at module level: an empty `Map` or `WeakMap` that outlives the file being linted. */
const cachesIn = (source: ts.SourceFile): string[] => source.statements.flatMap((statement) => (!ts.isVariableStatement(statement) ? [] : statement.declarationList.declarations.flatMap((declaration) => {
    const made = declaration.initializer
    return made && ts.isNewExpression(made) && /^(Weak)?Map$/.test(made.expression.getText(source)) && !made.arguments?.length ? [declaration.name.getText(source)] : []
})))

const canonSources = (program: ts.Program): ts.SourceFile[] =>
    program.getSourceFiles().filter((source) => source.fileName.startsWith(`${SRC}/`) && source.fileName !== DOOR && !/\.spec\.ts$|\.d\.m?ts$/.test(source.fileName))

test("no source of the canon reaches foreign code beside the door", () => {
    const program = programOf(null)
    const sources = canonSources(program)
    const written = fs.readdirSync(SRC, { recursive: true, encoding: "utf8" }).map((file) => file.replaceAll("\\", "/")).filter((file) => file.endsWith(".ts") && !/\.spec\.ts$|\.d\.m?ts$/.test(file) && `${SRC}/${file}` !== DOOR)
    assert.deepEqual(sources.map((source) => source.fileName.slice(SRC.length + 1)).sort(), written.sort(), "every source is read")
    assert.deepEqual(sources.flatMap((source) => roadsIn(program, source).map((road) => `${source.fileName.slice(SRC.length + 1)}:${road}`)), [])
})

test("no source of the canon keeps a memo of its own beside the door", () => {
    const held = canonSources(programOf(null)).flatMap((source) => {
        const names = cachesIn(source)
        return names.length ? [[source.fileName.slice(SRC.length + 1), names.join(",")]] : []
    })
    assert.deepEqual(new Map(held as [string, string][]), OWN_CACHES)
})

const HEAD = `import ts from "typescript"
import type { TSESTree } from "@typescript-eslint/utils"
declare const symbol: ts.Symbol, signature: ts.Signature, program: ts.Program, node: ts.Node, loose: any, hidden: unknown
declare const statement: TSESTree.ExportNamedDeclaration, written: TSESTree.VariableDeclaration, list: ts.VariableDeclarationList
`
const planted = (line: string): string[] => {
    const program = programOf(HEAD + line)
    const source = program.getSourceFile(PLANTED)
    assert.ok(source)
    return [...roadsIn(program, source), ...cachesIn(source)]
}

test("every form of a road is refused", () => {
    for (const road of [
        "symbol.declarations",
        "symbol.valueDeclaration",
        "symbol.getDeclarations()",
        "symbol?.getDeclarations?.()",
        "signature.declaration",
        "signature.getDeclaration()",
        "node.getSourceFile()",
        "program.getSourceFiles()",
        'program.getSourceFile("a.ts")',
        'ts.resolveModuleName("a", "b", {}, ts.sys)',
        "const { declarations } = symbol",
        "const { valueDeclaration: value } = symbol",
        "let declarations; ({ declarations } = symbol)",
        'symbol["declarations"]',
        "const key = 'x' as keyof ts.Symbol; symbol[key]",
        "loose.declarations",
        "(hidden as { declarations: ts.Declaration[] }).declarations",
        "const kept = new WeakMap<object, number>()",
    ]) assert.notDeepEqual(planted(road), [], road)
})

test("the linted file's own AST and a written declaration list are no road", () => {
    for (const own of ["statement.declaration", "written.declarations", "list.declarations", "const { declaration } = statement"]) assert.deepEqual(planted(own), [], own)
})

const reads = (): ForeignReads => (globalThis as { [key: symbol]: unknown })[Symbol.for("starci.foreign-reads")] as ForeignReads

/** A symbol declared in each of `files`. */
const symbolIn = (...files: string[]): ts.Symbol => ({ getDeclarations: () => files.map((fileName) => ({ getSourceFile: () => ({ fileName }) })) }) as unknown as ts.Symbol

/** Runs `body` as the listener of a rule named `id` over `filename`. */
const linted = (rule: RuleModule, id: string, filename: string): void => {
    const listeners = rule.create({ id, filename } as never) as { Program: () => void }
    listeners.Program()
}

const ruleReading = (body: () => void): RuleModule => noted({ probe: { meta: { type: "problem" as const, schema: [], messages: {} }, defaultOptions: [], create: () => ({ Program: body }) } }).probe

test("what a rule is handed is noted under the linted file and its own name, installed packages aside", () => {
    linted(ruleReading(() => { declarationsOf(symbolIn("/a/one.ts", "/a/node_modules/x/index.d.ts", "/a/two.ts")) }), "starci-be/probe", "/a/linted.ts")
    assert.deepEqual([...reads().get("/a/linted.ts")?.get("starci-be/probe") ?? []], ["/a/one.ts", "/a/two.ts"])
})

test("a walk of every source is noted as *", () => {
    linted(ruleReading(() => { programSourcesOf({ getSourceFiles: () => [] } as unknown as ts.Program) }), "starci-be/walk", "/a/walker.ts")
    assert.deepEqual([...reads().get("/a/walker.ts")?.get("starci-be/walk") ?? []], ["*"])
})

/** The sources a walk for `query` is handed out of `files` (name to text), and what the door notes of it. */
const walked = (files: Record<string, string>, query: SourceQuery): { held: string[]; noted: string[] } => {
    const program = { getSourceFiles: () => Object.entries(files).map(([fileName, text]) => ({ fileName, text })) } as unknown as ts.Program
    let held: string[] = []
    const file = `/a/query-${String(queries += 1)}.ts`
    linted(ruleReading(() => { held = sourcesMatching(program, query).map((source) => source.fileName) }), "starci-be/query", file)
    return { held, noted: [...reads().get(file)?.get("starci-be/query") ?? []] }
}
let queries = 0

test("a walk that names its query is handed the matching sources alone, and notes the query beside them", () => {
    const files = { "/a/be/src/queues/a.job.ts": "defineJob()", "/a/be/src/queues/plain.ts": "1", "/a/be/src/other.ts": "defineJob()", "/a/be/node_modules/x/src/queues/x.ts": "defineJob()" }
    const query = { paths: ["**/src/queues/**/*.ts"], words: ["defineJob"] }
    assert.deepEqual(walked(files, query), { held: ["/a/be/src/queues/a.job.ts"], noted: [`?${JSON.stringify(query)}`, "/a/be/src/queues/a.job.ts"] })
    assert.deepEqual(walked(files, { paths: query.paths }).held, ["/a/be/src/queues/a.job.ts", "/a/be/src/queues/plain.ts"])
    // a source that takes the word under another name: a user of the new name does not spell it, so no word narrows the walk
    for (const renaming of ['export { defineJob as make } from "./a"', "import { defineJob as make } from \"./a\"", "export default defineJob", "import make = jobs.defineJob"]) {
        assert.deepEqual(walked({ ...files, "/a/be/src/door.ts": renaming }, query).held, ["/a/be/src/queues/a.job.ts", "/a/be/src/queues/plain.ts"], renaming)
    }
})

test("a memo writes down its reads again for every file that takes the value", () => {
    const outer = foreignMemo<number>()
    const inner = foreignMemo<number>()
    const owner = {}
    let computed = 0
    const value = () => outer(owner, () => inner(owner, () => { computed += 1; return declarationsOf(symbolIn("/a/deep.ts")).length }))
    const rule = ruleReading(() => { value() })
    for (const file of ["/a/first.ts", "/a/second.ts"]) linted(rule, "starci-be/memo", file)
    // a memo asked first from the inner one, then through a new outer one, still carries the reads
    linted(ruleReading(() => { foreignMemo<number>()(owner, () => inner(owner, () => 0)) }), "starci-be/memo", "/a/third.ts")
    assert.equal(computed, 1)
    for (const file of ["/a/first.ts", "/a/second.ts", "/a/third.ts"]) assert.deepEqual([...reads().get(file)?.get("starci-be/memo") ?? []], ["/a/deep.ts"], file)
})

test("every rule the plugin publishes runs under its own name, and stays the object its law declares", () => {
    assert.deepEqual(Object.entries(plugin.rules ?? {}).filter(([, rule]) => !isNoted(rule as object)).map(([name]) => name), [])
})
