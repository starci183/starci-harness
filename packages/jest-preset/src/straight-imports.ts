// straight-imports.ts - straight imports at test time: `import { X } from "@modules/domain/workspaces"` names a barrel, an index.ts that only hands on what other
// files define, and loading it loads every service of the module and of the modules those use. The unit transform (unit-metadata.ts) turns such an import into one of
// the file that defines X, so a spec loads what it uses; the app's code stays as it is, and so does the import when any name on the way cannot be followed for certain.
// The check cache (@starci/hfs, `cache/test-family.mts`) follows the same imports through `straightImportsOf`, so the key of a spec and what the spec loads are one answer.
import fs from "node:fs"
import path from "node:path"
import type TS from "typescript"

type TypeScript = typeof TS

/** What of a resolved Jest project config decides where a specifier leads. */
export interface StraightConfig {
  readonly moduleNameMapper?: ReadonlyArray<readonly [string, string | string[]]>
  readonly moduleFileExtensions?: readonly string[]
}

/**
 * Between the file a straight import names and the specifier the source has: `./errors/x.error.ts#@modules/x`. The runtime (shared-runtime.ts) loads the one or the
 * other. An import of types alone names no file (`./#@modules/x`): TypeScript drops it, and where it keeps one for decorator metadata the source's specifier is loaded.
 */
export const VIA = "#"

/** The two sides of a specifier the transform wrote, undefined for any other (a subpath import starts with the mark). */
export function straightSpecifier(specifier: string): { readonly file: string; readonly source: string } | undefined {
  const at = specifier.indexOf(VIA)
  if (at <= 0 || !specifier.startsWith(".")) return undefined
  const source = specifier.slice(at + 1)
  return { file: at === "./".length ? source : specifier.slice(0, at), source }
}

/** A name a file hands on from another: the specifier it takes it from and the name it has there. */
interface HandedOn {
  readonly from: string
  readonly name: string
  readonly typeOnly: boolean
}

/** What a file exports and whether it is a barrel. */
interface Shape {
  /** Only imports, re-exports and types: loading it does nothing but load the files it names. */
  readonly barrel: boolean
  /** A statement at the top does something besides declaring: a bare import, a call, an assignment. Whoever loads the barrel relies on it. */
  readonly acts: boolean
  readonly values: ReadonlySet<string>
  readonly types: ReadonlySet<string>
  readonly handedOn: ReadonlyMap<string, HandedOn>
  readonly stars: readonly string[]
  /** The specifiers it hands names on from, in the order it loads them. */
  readonly loads: readonly string[]
}

interface Definition {
  readonly file: string
  readonly name: string
  readonly typeOnly: boolean
}

/** One file with its imports made straight. */
export interface Straightened {
  readonly text: string
  /** The import statements that were made straight, as they stand in the text: where the names lead. */
  readonly imports: string
  /** The files its rewritten imports load, sorted; a file it only takes types from is not loaded. */
  readonly targets: readonly string[]
  /** The files it names and does not load, barrels and files it only takes types from: no other statement of the file names them. */
  readonly passed: readonly string[]
}

/** How long a file read once is taken as it is, in ms: a watch run sees an edit, one pass over an app asks the disk once per file. */
const FRESH_MS = 1000
const SOURCE = /\.[cm]?tsx?$/u
const DECLARATION = /\.d\.[cm]?ts$/u

const isFile = (file: string): boolean => fs.statSync(file, { throwIfNoEntry: false })?.isFile() === true
const posix = (file: string): string => file.split(path.sep).join("/")

export class StraightImports {
  private readonly ts: TypeScript
  private readonly mapper: ReadonlyArray<readonly [RegExp, readonly string[]]>
  private readonly extensions: readonly string[]
  private readonly shapes = new Map<string, { readonly stamp: string; readonly shape: Shape | undefined; at: number }>()
  private readonly places = new Map<string, string | null>()

  constructor(ts: TypeScript, config: StraightConfig) {
    this.ts = ts
    this.mapper = (config.moduleNameMapper ?? []).map(([pattern, target]) => [new RegExp(pattern), [target].flat()] as const)
    this.extensions = config.moduleFileExtensions ?? ["js", "mjs", "cjs", "jsx", "ts", "tsx", "json", "node"]
  }

  /** The text of `file` with every import of a barrel that can be followed made straight. A line keeps its number; only the import statement itself changes. */
  straighten(file: string, source: string): Straightened {
    const untouched: Straightened = { text: source, imports: "", targets: [], passed: [] }
    if (!SOURCE.test(file) || DECLARATION.test(file) || !/\bimport\b/u.test(source)) return untouched
    const { ts } = this
    const parsed = this.parse(file, source)
    const targets = new Set<string>()
    const passed = new Set<string>()
    const written: string[] = []
    let text = ""
    let end = 0
    for (const statement of parsed.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
      const specifier = statement.moduleSpecifier.text
      const barrel = this.resolve(file, specifier)
      const straight = barrel === undefined ? undefined : this.straightImport(file, specifier, barrel, statement)
      if (barrel === undefined || straight === undefined) continue
      const start = statement.getStart(parsed)
      const lines = source.slice(start, statement.end).split("\n").length - 1
      text += source.slice(end, start) + straight.text + "\n".repeat(lines)
      end = statement.end
      written.push(straight.text)
      for (const target of straight.targets) targets.add(target)
      passed.add(barrel)
    }
    if (passed.size === 0) return untouched
    text += source.slice(end)
    for (const barrel of this.namedIn(file, text)) passed.delete(barrel)
    return { text, imports: written.join("\n"), targets: [...targets].sort(), passed: [...passed].sort() }
  }

  /** The files `specifier` leads to from `file` the way Jest resolves it, when that is a TypeScript source of the app; undefined for a package, a core module or nothing. */
  resolve(file: string, specifier: string): string | undefined {
    const key = specifier.startsWith(".") ? `${path.dirname(file)}\0${specifier}` : specifier
    const known = this.places.get(key)
    if (known !== undefined && (known === null || isFile(known))) return known ?? undefined
    const found = this.basesOf(file, specifier).map((base) => this.fileAt(base)).find((place) => place !== undefined)
    const source = found !== undefined && SOURCE.test(found) && !DECLARATION.test(found) && !/[\\/]node_modules[\\/]/u.test(found) ? found : undefined
    // A place that is not there yet may come while a watch run lasts, so only what is found is kept.
    if (source !== undefined) this.places.set(key, source)
    return source
  }

  private basesOf(file: string, specifier: string): string[] {
    if (specifier.startsWith(".")) return [path.resolve(path.dirname(file), specifier)]
    for (const [pattern, targets] of this.mapper) {
      const match = pattern.exec(specifier)
      if (match) return targets.map((target) => path.resolve(target.replace(/\$(\d+)/gu, (_all, index: string) => match[Number(index)] ?? "")))
    }
    return []
  }

  private fileAt(base: string): string | undefined {
    if (isFile(base)) return base
    const beside = this.extensions.map((extension) => `${base}.${extension}`).find(isFile)
    if (beside !== undefined) return beside
    // A package source names its own files `.js` or `.ts` (ts-extension-resolver.ts).
    const stem = /\.[cm]?js$/u.test(base) ? base.replace(/js$/u, "ts") : undefined
    if (stem !== undefined && isFile(stem)) return stem
    if (isFile(path.join(base, "package.json"))) return undefined
    return this.extensions.map((extension) => path.join(base, `index.${extension}`)).find(isFile)
  }

  /** The text that stands for one import statement and the files it loads, undefined when the statement stays as written. */
  private straightImport(file: string, specifier: string, barrel: string, statement: TS.ImportDeclaration): { text: string; targets: string[] } | undefined {
    const { ts } = this
    const clause = statement.importClause
    if (clause === undefined || clause.isTypeOnly || clause.name !== undefined || statement.attributes !== undefined || specifier.includes(VIA)) return undefined
    const bindings = clause.namedBindings
    if (bindings === undefined || !ts.isNamedImports(bindings) || bindings.elements.length === 0) return undefined
    const hands = this.shapeOf(barrel)?.barrel === true
    const types: string[] = []
    const names = new Map<string, { readonly words: string[]; loaded: boolean }>()
    const unloaded = `./${VIA}${specifier}`
    for (const element of bindings.elements) {
      if (element.propertyName !== undefined && !ts.isIdentifier(element.propertyName)) return undefined
      const name = (element.propertyName ?? element.name).text
      const words = element.propertyName === undefined ? name : `${name} as ${element.name.text}`
      if (element.isTypeOnly) {
        types.push(`type ${words}`)
        continue
      }
      const definition = this.definitionOf(barrel, name)
      if (definition?.typeOnly === true && !hands) {
        types.push(words)
        continue
      }
      // Under another name there the import would miss a mock of the barrel, and a place outside the reach of a relative path has none to write.
      if (!hands || definition === undefined || definition.name !== name || definition.file.includes(VIA)) return undefined
      const group = names.get(definition.file) ?? { words: [], loaded: false }
      group.words.push(words)
      group.loaded ||= !definition.typeOnly
      names.set(definition.file, group)
    }
    const written = (target: string): string => {
      const relative = posix(path.relative(path.dirname(file), target))
      return JSON.stringify(`${relative.startsWith(".") ? relative : `./${relative}`}${VIA}${specifier}`)
    }
    const parts: string[] = []
    const targets: string[] = []
    // In the order the barrel loads them, with those of its files that act when loaded.
    for (const target of names.size === 0 ? [] : this.loadedBy(barrel)) {
      const group = names.get(target)
      if (group !== undefined) parts.push(`import { ${group.words.join(", ")} } from ${written(target)}`)
      else if (this.shapeOf(target)?.acts === true) parts.push(`import ${written(target)}`)
      else continue
      if (group === undefined || group.loaded) targets.push(target)
    }
    if (types.length > 0) parts.push(`import { ${types.join(", ")} } from ${JSON.stringify(unloaded)}`)
    return { text: `${parts.join("; ")};`, targets }
  }

  /** Every file a barrel loads through its re-exports, in their order, the barrels on the way left out. */
  private loadedBy(barrel: string, seen: Set<string> = new Set()): string[] {
    if (seen.has(barrel)) return []
    seen.add(barrel)
    const shape = this.shapeOf(barrel)
    if (shape?.barrel !== true) return [barrel]
    return shape.loads.flatMap((specifier) => {
      const target = this.resolve(barrel, specifier)
      return target === undefined ? [] : this.loadedBy(target, seen)
    })
  }

  /** Where a name a file exports is defined, undefined when that is not certain: a package, a file that does more than hand on, two stars that both know the name. */
  private definitionOf(file: string, name: string, seen: ReadonlySet<string> = new Set()): Definition | undefined {
    const shape = this.shapeOf(file)
    if (shape === undefined || seen.has(file)) return undefined
    if (shape.values.has(name)) return { file, name, typeOnly: false }
    if (shape.types.has(name)) return { file, name, typeOnly: true }
    if (!shape.barrel) return undefined
    const way = new Set([...seen, file])
    const handed = shape.handedOn.get(name)
    if (handed !== undefined) {
      const target = this.resolve(file, handed.from)
      const definition = target === undefined ? undefined : this.definitionOf(target, handed.name, way)
      return definition === undefined ? undefined : { ...definition, typeOnly: definition.typeOnly || handed.typeOnly }
    }
    if (name === "default") return undefined
    const found = new Map<string, Definition>()
    for (const star of shape.stars) {
      const target = this.resolve(file, star)
      if (target === undefined) return undefined
      const definition = this.definitionOf(target, name, way)
      if (definition !== undefined) found.set(`${definition.file}\0${definition.name}`, definition)
    }
    return found.size === 1 ? [...found.values()][0] : undefined
  }

  /** The barrels and files the text still names by an unchanged specifier, in a statement or any string (a mock, a require, a dynamic import). */
  private namedIn(file: string, text: string): Set<string> {
    const named = new Set<string>()
    for (const [, , specifier = ""] of text.matchAll(/(["'`])([^"'`\n]+)\1/gu)) {
      if (specifier.includes(VIA)) continue
      const target = this.resolve(file, specifier)
      if (target !== undefined) named.add(target)
    }
    return named
  }

  private parse(file: string, source: string): TS.SourceFile {
    const { ts } = this
    return ts.createSourceFile(file, source, { languageVersion: ts.ScriptTarget.Latest, jsDocParsingMode: ts.JSDocParsingMode.ParseNone }, false)
  }

  private shapeOf(file: string): Shape | undefined {
    const now = Date.now()
    const known = this.shapes.get(file)
    if (known !== undefined && now - known.at < FRESH_MS) return known.shape
    const stat = fs.statSync(file, { throwIfNoEntry: false })
    const stamp = stat === undefined ? "none" : `${String(stat.mtimeMs)}:${String(stat.size)}`
    if (known?.stamp === stamp) {
      known.at = now
      return known.shape
    }
    const shape = stat === undefined ? undefined : this.read(file, fs.readFileSync(file, "utf8"))
    this.shapes.set(file, { stamp, shape, at: now })
    return shape
  }

  private read(file: string, source: string): Shape {
    const { ts } = this
    const parsed = this.parse(file, source)
    const values = new Set<string>()
    const types = new Set<string>()
    const handedOn = new Map<string, HandedOn>()
    const stars: string[] = []
    const loads: string[] = []
    const taken = new Map<string, HandedOn>()
    const local: Array<{ readonly name: string; readonly exported: string; readonly typeOnly: boolean }> = []
    let barrel = true
    let acts = false
    for (const statement of parsed.statements) {
      if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
        const from = statement.moduleSpecifier.text
        const clause = statement.importClause
        if (clause === undefined) {
          barrel = false
          acts = true
          continue
        }
        if (clause.isTypeOnly !== true) loads.push(from)
        const bindings = clause.namedBindings
        if (clause.name !== undefined) taken.set(clause.name.text, { from, name: "default", typeOnly: clause.isTypeOnly })
        if (bindings !== undefined && ts.isNamedImports(bindings)) {
          for (const element of bindings.elements) taken.set(element.name.text, { from, name: (element.propertyName ?? element.name).text, typeOnly: clause.isTypeOnly || element.isTypeOnly })
        }
      } else if (ts.isExportDeclaration(statement)) {
        const from = statement.moduleSpecifier !== undefined && ts.isStringLiteral(statement.moduleSpecifier) ? statement.moduleSpecifier.text : undefined
        if (from !== undefined && !statement.isTypeOnly) loads.push(from)
        const clause = statement.exportClause
        if (clause === undefined) {
          if (from !== undefined && !statement.isTypeOnly) stars.push(from)
          // `export type *`: the names are types, which no value import can take.
        } else if (ts.isNamedExports(clause)) {
          for (const element of clause.elements) {
            const name = (element.propertyName ?? element.name).text
            const typeOnly = statement.isTypeOnly || element.isTypeOnly
            if (from === undefined) local.push({ name, exported: element.name.text, typeOnly })
            else handedOn.set(element.name.text, { from, name, typeOnly })
          }
        }
      } else if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) {
        if (this.isExported(statement)) types.add(statement.name.text)
        else taken.delete(statement.name.text)
      } else {
        // A directive ("use strict") is a string alone and does nothing.
        if (ts.isExpressionStatement(statement) && ts.isStringLiteral(statement.expression)) continue
        barrel = false
        const declares = ts.isVariableStatement(statement) || ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement) || ts.isModuleDeclaration(statement) || ts.isExportAssignment(statement) || ts.isImportEqualsDeclaration(statement) || ts.isEmptyStatement(statement)
        acts ||= !declares
        if (this.isExported(statement)) for (const name of this.declared(statement)) values.add(name)
      }
    }
    for (const { name, exported, typeOnly } of local) {
      const from = taken.get(name)
      if (from !== undefined) handedOn.set(exported, { ...from, typeOnly: typeOnly || from.typeOnly })
      else if (types.has(name) || typeOnly) types.add(exported)
      else if (name === exported) values.add(exported)
      // a renamed local export is left out: whoever asks for it keeps the import as written
    }
    return { barrel, acts, values, types, handedOn, stars, loads }
  }

  private isExported(statement: TS.Statement): boolean {
    const { ts } = this
    const modifiers = ts.canHaveModifiers(statement) ? (ts.getModifiers(statement) ?? []) : []
    return modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) && !modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword)
  }

  private declared(statement: TS.Statement): string[] {
    const { ts } = this
    const names = (name: TS.BindingName): string[] => (ts.isIdentifier(name) ? [name.text] : name.elements.flatMap((element) => (ts.isOmittedExpression(element) ? [] : names(element.name))))
    if (ts.isVariableStatement(statement)) return statement.declarationList.declarations.flatMap((declaration) => names(declaration.name))
    if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) return statement.name === undefined ? [] : [statement.name.text]
    return ts.isModuleDeclaration(statement) && ts.isIdentifier(statement.name) ? [statement.name.text] : []
  }
}

/** The straight imports of the files of one project, for whoever follows them without running a spec; `ts` is the TypeScript the app compiles with. */
export function straightImportsOf(ts: TypeScript, config: StraightConfig): (file: string) => Straightened {
  const straight = new StraightImports(ts, config)
  return (file) => {
    try {
      return straight.straighten(file, fs.readFileSync(file, "utf8"))
    } catch {
      return { text: "", imports: "", targets: [], passed: [] }
    }
  }
}
