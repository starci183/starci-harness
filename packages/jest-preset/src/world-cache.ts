/**
 * The result cache of the integration, e2e and contract projects: a spec file whose inputs are unchanged since its last green run is not run
 * again, it is reported "cached" with the date of that run; a new, changed or previously red spec runs. One mechanism serves the three kinds.
 *
 * The inputs of a spec (each one a digest, sha256 of the bytes with CRLF read as LF so a Windows checkout and a Linux one agree):
 *   spec      the spec file;
 *   closure   the spec's import closure: every local file its imports reach, resolved through the nearest `tsconfig.json` (path aliases,
 *             `extends`), static, type-only, dynamic-literal and `require` imports, JSON; a package in `node_modules` is the lockfile's;
 *   tree      the application source the spec can reach: every file of the jest root (`be/`) but the other specs (unit specs, the other
 *             integration, e2e and contract specs: each is its own record), the world folder (own part) and build output;
 *   world     the world declaration, `src/tests/world/**`;
 *   lock      the lockfiles of the jest root and of the app root. A record stands only on the install the lock file names (install-state.ts);
 *   stack     the stack definition: `.starcistacks/application-stacks.yaml` and every `.starcistacks/<env>/` but its `runtime/` (sealed);
 *   images    the image id behind every tag, not pinned by digest, of the images the world said it started for the spec (`@starci/test-world` names them in its
 *             state file and the record keeps the list); without such a list, of every `image:` of the stack definition;
 *   workspaces every file of each workspace package the lock file links, sources, data, manifest and built output: a package imported by name is no part of the
 *             closure, and what the app reads below it at run time is named by no import; a package under `fe/` only when the back end imports it;
 *   sandbox   for a spec of a live provider, the digest of the value of every environment key it names (the account and the address);
 *   versions  `@starci/test-world` by the content it ships, `@starci/jest-preset` (this one), Node and the kind.
 * The tree is wider than the closure on purpose: the world boots modules, migrations and seeds the static imports of a spec never name.
 *
 * Records live in the application repository, `.starcistacks/cache/test/<kind>/<area>.jsonl` (the area is the spec's first folder below
 * `src/tests/<kind>/`, `root` for a file directly in it): JSON Lines, one record per spec, sorted, keys sorted, LF, committed with the code, so a
 * warm cache survives across machines. A record holds the spec's app-relative path, its key, the digests behind the key (so a run says
 * what changed), the result (`passed`, the only one stored), the day and the duration of the green run. A red spec is never cached: its
 * record is removed; a file that passed only on a retry is red here.
 *
 * Nothing is recorded for: a run that selects tests by name; a tree whose install is stale or linked from another tree (no record is read
 * there either); a live spec that skipped a test or whose sandbox keys are not written in it; a run that was interrupted; a spec whose inputs
 * moved while it ran.
 *
 * Modes: `STARCI_TEST_CACHE=off` ignores the cache (`--fresh`); a run that names spec paths runs them regardless; both still write the record
 * of a green run, so a fresh run warms the cache. What no key can see is a change at a provider: the date beside `cached` says how old the
 * answer is, and `--fresh` asks again.
 */

import { createHash } from "node:crypto"
import { createRequire } from "node:module"
import fs from "node:fs"
import path from "node:path"
import type TypeScript from "typescript"
import { installTrouble } from "./install-state"
import { dockerImageId, movingImages, movingOf, sandboxKeys, type RunFacts } from "./run-facts"

type Ts = typeof TypeScript

/**
 * How one import specifier is resolved: the seam `SpecInputs` takes so a test can count the resolver's calls. The default is
 * `ts.resolveModuleName` with the run's module resolution cache for those options.
 */
export type ModuleResolver = (specifier: string, containingFile: string, options: TypeScript.CompilerOptions, cache: TypeScript.ModuleResolutionCache) => TypeScript.ResolvedModuleFull | undefined

/** The kinds the cache serves. */
export const CACHED_KINDS: readonly string[] = Object.freeze(["integration", "e2e", "contract"])
/** `off`: ignore the cache for this run (`starci test <kind> --fresh`). */
export const CACHE_ENV = "STARCI_TEST_CACHE"
/** The file a run writes its report (json) to, for the CLI verb that started it. */
export const REPORT_ENV = "STARCI_TEST_REPORT"
/** The folder of the records under the app root. */
export const CACHE_FOLDER = path.join(".starcistacks", "cache", "test")

/** The digests behind a key, each shortened to 16 hex characters. */
export interface Parts {
  readonly spec: string
  readonly closure: string
  readonly tree: string
  readonly world: string
  readonly lock: string
  readonly stack: string
  readonly images: string
  readonly workspaces: string
  readonly sandbox: string
  readonly versions: string
}

/** One record of the cache. */
export interface CacheRecord {
  readonly spec: string
  readonly key: string
  /** The digests behind the key, without the sandbox's: a record is committed, so the account and address of a sandbox stand in its combined key only. */
  readonly parts: Omit<Parts, "sandbox">
  readonly result: "passed"
  readonly ms: number
  /** The day of the green run (`YYYY-MM-DD`, UTC). */
  readonly at?: string
  /** The tags the world said it started when the spec ran green; absent when it named none. */
  readonly images?: readonly string[]
}

/** Whether a spec file declares itself exclusive: its `useTestWorld(...)` call carries `exclusive: true` (a latency budget, a soak, a load run), so it runs alone. */
export function isExclusive(spec: string): boolean {
  try {
    return /\buseTestWorld\s*(?:<[^>]*>)?\s*\([\s\S]{0,4000}?\bexclusive\s*:\s*true\b/.test(fs.readFileSync(spec, "utf8"))
  } catch {
    return false
  }
}

/** What the runner does with one spec file. */
export type Plan =
  | { readonly run: false; readonly spec: string; readonly kind: string; readonly record: CacheRecord }
  | { readonly run: true; readonly spec: string; readonly kind: string; readonly why: string; readonly key: string | undefined; readonly parts: Parts | undefined; readonly write: boolean }

/** The sha256 (hex) of bytes, CRLF read as LF when they are text (no NUL in the first 8000 bytes, git's own test). */
export function hashBytes(bytes: Buffer): string {
  const probe = bytes.subarray(0, 8000)
  const text = !probe.includes(0)
  return createHash("sha256").update(text ? Buffer.from(bytes.toString("latin1").replaceAll("\r\n", "\n"), "latin1") : bytes).digest("hex")
}

/** One digest over named parts: sorted by name, each `name NUL hash NUL`, so no two part sets share a digest. */
export function combine(parts: Readonly<Record<string, string>>): string {
  const h = createHash("sha256")
  for (const name of Object.keys(parts).sort()) h.update(`${name}\0${parts[name] ?? ""}\0`)
  return h.digest("hex")
}

const posix = (file: string): string => file.split(path.sep).join("/")
const short = (digest: string): string => digest.slice(0, 16)

/** A JSON value with its object keys sorted at every depth, so one record is one line of the same bytes everywhere. */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted)
  if (typeof value === "object" && value !== null) return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => [key, sorted(item)]))
  return value
}

/** The typescript of the app at `root`, or null when it has none (a spec then has no closure and always runs). */
export function loadTypescript(root: string): Ts | null {
  try {
    return createRequire(path.join(root, "package.json"))("typescript") as Ts
  } catch {
    return null
  }
}

/** Folders that hold no input: installs, build output, coverage; every dot-folder (`.git`, `.next`, a jest cache) is skipped too. */
const SKIPPED_DIRS = new Set(["node_modules", "dist", "coverage"])
/** What the tree digest reads: code, configuration, schemas and data the world boots from; logs and reports are not inputs. */
const INPUT_FILE = /\.(?:[cm]?[jt]sx?|json|ya?ml|sql|graphql|gql|proto|hbs|html|csv|txt|md)$/
const SPEC_FILE = /\.(?:spec|integration-spec|e2e-spec|contract-spec)\.[cm]?tsx?$/
const OTHER_SPEC_FOLDER = /(?:^|\/)src\/tests\/(?:integration|e2e|contract|world)\//
const LOCKFILES = ["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb"]
const SCRIPT = /\.(?:[cm]?[jt]sx?)$/

/** Every file below `dir` (absolute, sorted) that `keep` accepts, never descending into a folder `skip` names. */
function filesBelow(dir: string, keep: (relative: string) => boolean, skip: (name: string, relative: string) => boolean, base = dir): string[] {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const out: string[] = []
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const absolute = path.join(dir, entry.name)
    const relative = posix(path.relative(base, absolute))
    if (entry.isDirectory()) {
      if (!skip(entry.name, relative)) out.push(...filesBelow(absolute, keep, skip, base))
    } else if (entry.isFile() && keep(relative)) out.push(absolute)
  }
  return out
}

/** The nearest ancestor of `from` (itself included) that holds a `.starcistacks` folder: the app root; undefined when there is none. */
export function appRootOf(from: string): string | undefined {
  for (let at = path.resolve(from); ; at = path.dirname(at)) {
    if (fs.existsSync(path.join(at, ".starcistacks"))) return at
    if (path.dirname(at) === at) return undefined
  }
}

/** The folder of an installed package, found through the node_modules folders above `from`. */
function installedFolder(from: string, name: string): string | undefined {
  for (let at = path.resolve(from); ; at = path.dirname(at)) {
    const folder = path.join(at, "node_modules", name)
    if (fs.existsSync(path.join(folder, "package.json"))) return folder
    if (path.dirname(at) === at) return undefined
  }
}

/**
 * A package folder by what it ships, never by its number: the `starciContent` a packed harness package states about itself (the digest of its source without
 * version, changelog and tests, the field `@starci/hfs` keys on), else a digest of every file in it and of its manifest without the number.
 */
export function shippedId(folder: string): string {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf8")) as Record<string, unknown>
    const stated = manifest["starciContent"]
    if (typeof stated === "string" && stated !== "") return `content:${stated}`
    const files = filesBelow(folder, (relative) => relative !== "package.json" && !relative.endsWith(".md"), (entry) => entry === "node_modules")
    return combine({ manifest: JSON.stringify(sorted({ ...manifest, version: undefined })), ...Object.fromEntries(files.map((file) => [posix(path.relative(folder, file)), hashBytes(fs.readFileSync(file))])) })
  } catch {
    return "unreadable"
  }
}

/** An installed package by {@link shippedId}; `absent` when it is not installed. */
function installedContent(from: string, name: string): string {
  const folder = installedFolder(from, name)
  return folder === undefined ? "absent" : shippedId(folder)
}

/** This package by what it ships, the preset part of a key; dist/ sits one level below the package root. */
export const PRESET_ID: string = `@starci/jest-preset@${shippedId(path.join(__dirname, ".."))}`

/** The workspace packages the lock file of `app` links, by name: their folders, app-relative posix. */
function workspaceLinks(app: string): { readonly name: string; readonly folder: string }[] {
  try {
    const { packages = {} } = JSON.parse(fs.readFileSync(path.join(app, "package-lock.json"), "utf8")) as { packages?: Record<string, { link?: boolean; resolved?: string }> }
    return Object.entries(packages).flatMap(([place, entry]) => (entry.link === true && entry.resolved !== undefined && place.startsWith("node_modules/") ? [{ name: place.slice("node_modules/".length), folder: entry.resolved }] : []))
  } catch {
    return []
  }
}

/** Whether `text` imports the package `name` or a path below it. */
const imports = (text: string, name: string): boolean => [`"${name}"`, `'${name}'`, `"${name}/`, `'${name}/`, `\`${name}\``].some((form) => text.includes(form))

/** What a workspace package holds that is no input: installs, coverage, dot-folders, the compiler's own notes and logs. Its built output is one: a spec loads it. */
const workspaceFiles = (folder: string): string[] => filesBelow(folder, (relative) => !/\.(?:tsbuildinfo|log)$/.test(relative), (name) => name === "node_modules" || name === "coverage" || name.startsWith("."))

/** The inputs of the specs of one jest root, read once per run (the shared digests and every file hash are memoised). */
export class SpecInputs {
  readonly appRoot: string | undefined
  readonly #root: string
  readonly #ts: Ts | null
  readonly #preset: string
  readonly #hashes = new Map<string, string>()
  readonly #options = new Map<string, TypeScript.CompilerOptions>()
  readonly #resolution = new Map<TypeScript.CompilerOptions, TypeScript.ModuleResolutionCache>()
  readonly #resolver: ModuleResolver | undefined
  readonly #facts: RunFacts
  #trouble: { readonly why: string | null } | undefined
  /** The local files each file imports directly, resolved once per run: a shared import is read and resolved once, not once per spec. */
  readonly #imports = new Map<string, readonly string[]>()
  readonly #closures = new Map<string, readonly string[]>()
  #shared: Omit<Parts, "spec" | "closure" | "sandbox" | "images"> | undefined
  #stackFiles: readonly string[] = []
  /** The front-end packages no shared input imports: each counts for a spec whose own files import it. */
  #unimported: readonly { readonly name: string; readonly folder: string }[] = []
  readonly #imageIds = new Map<string, string>()
  /** Which of the unimported packages each file imports, and the digest of each set of them: the closures of the specs share most of their files. */
  readonly #mentions = new Map<string, readonly string[]>()
  readonly #extras = new Map<string, string>()

  constructor(root: string, preset: string = PRESET_ID, ts: Ts | null = loadTypescript(root), resolver?: ModuleResolver, facts: RunFacts = {}) {
    this.#resolver = resolver
    this.#facts = facts
    this.#root = path.resolve(root)
    this.#preset = preset
    this.#ts = ts
    this.appRoot = appRootOf(root)
  }

  /** The digest of a file, `absent` when it cannot be read. */
  hashOf(file: string): string {
    const known = this.#hashes.get(file)
    if (known !== undefined) return known
    let digest: string
    try {
      digest = hashBytes(fs.readFileSync(file))
    } catch {
      digest = "absent"
    }
    this.#hashes.set(file, digest)
    return digest
  }

  #digestOf(files: readonly string[], base: string): string {
    return combine(Object.fromEntries(files.map((file) => [posix(path.relative(base, file)), this.hashOf(file)])))
  }

  /** The digests every spec of the root shares. */
  shared(): Omit<Parts, "spec" | "closure" | "sandbox" | "images"> {
    if (this.#shared !== undefined) return this.#shared
    const root = this.#root
    const app = this.appRoot ?? root
    const tree = filesBelow(root, (relative) => INPUT_FILE.test(relative) && !SPEC_FILE.test(relative) && !OTHER_SPEC_FOLDER.test(`/${relative}`), (name, relative) => SKIPPED_DIRS.has(name) || name.startsWith(".") || OTHER_SPEC_FOLDER.test(`/${relative}/`))
    const world = filesBelow(path.join(root, "src", "tests", "world"), () => true, (name) => SKIPPED_DIRS.has(name))
    const locks = [...new Set([root, app])].flatMap((dir) => LOCKFILES.map((name) => path.join(dir, name)).filter((file) => fs.existsSync(file)))
    const stackRoot = path.join(app, ".starcistacks")
    const stackFiles = [
      path.join(stackRoot, "application-stacks.yaml"),
      ...(fs.existsSync(stackRoot) ? fs.readdirSync(stackRoot, { withFileTypes: true }).filter((entry) => entry.isDirectory() && entry.name !== "cache") : []).flatMap((entry) =>
        filesBelow(path.join(stackRoot, entry.name), () => true, (name, relative) => SKIPPED_DIRS.has(name) || /^[^/]+\/runtime$/.test(relative), stackRoot),
      ),
    ].filter((file) => fs.existsSync(file))
    this.#stackFiles = stackFiles
    // the workspace packages: the back end's all count, the front end's when something that counts imports them
    const linked = workspaceLinks(app).filter((link) => path.relative(root, path.join(app, link.folder)).startsWith(".."))
    const counted = linked.filter((link) => !link.folder.startsWith("fe/"))
    let waiting = linked.filter((link) => link.folder.startsWith("fe/"))
    const read = new Set<string>()
    let texts = [...tree, ...world, ...counted.flatMap((link) => workspaceFiles(path.join(app, link.folder)))].filter((file) => SCRIPT.test(file))
    while (texts.length > 0 && waiting.length > 0) {
      const found = new Set<(typeof waiting)[number]>()
      for (const file of texts.filter((candidate) => !read.has(candidate))) {
        read.add(file)
        const text = fs.readFileSync(file, "utf8")
        for (const link of waiting) if (imports(text, link.name)) found.add(link)
      }
      waiting = waiting.filter((link) => !found.has(link))
      counted.push(...found)
      texts = [...found].flatMap((link) => workspaceFiles(path.join(app, link.folder))).filter((file) => SCRIPT.test(file))
    }
    this.#unimported = waiting
    const versions = combine({
      node: this.#facts.node ?? process.versions.node,
      "@starci/test-world": installedContent(root, "@starci/test-world"),
      "@starci/jest-preset": this.#preset,
    })
    this.#shared = {
      tree: short(this.#digestOf(tree, root)),
      world: short(this.#digestOf(world, root)),
      lock: short(this.#digestOf(locks, app)),
      stack: short(this.#digestOf(stackFiles, stackRoot)),
      workspaces: short(this.#digestOf(counted.flatMap((link) => workspaceFiles(path.join(app, link.folder))), app)),
      versions: short(versions),
    }
    return this.#shared
  }

  #optionsFor(dir: string): TypeScript.CompilerOptions {
    const ts = this.#ts
    if (ts === null) return {}
    for (let at = dir; ; at = path.dirname(at)) {
      const config = path.join(at, "tsconfig.json")
      const known = this.#options.get(config)
      if (known !== undefined) return known
      if (fs.existsSync(config)) {
        const read = ts.readConfigFile(config, ts.sys.readFile)
        const options = { ...(read.config === undefined ? {} : ts.parseJsonConfigFileContent(read.config, ts.sys, at).options), resolveJsonModule: true, allowJs: true }
        this.#options.set(config, options)
        return options
      }
      if (path.dirname(at) === at || at === this.#root) return {}
    }
  }

  /** The module resolution cache of one set of compiler options, shared by every spec of the run. */
  #resolutionFor(options: TypeScript.CompilerOptions): TypeScript.ModuleResolutionCache {
    const known = this.#resolution.get(options)
    if (known !== undefined) return known
    const ts = this.#ts as Ts
    const created = ts.createModuleResolutionCache(this.#root, (name) => (ts.sys.useCaseSensitiveFileNames ? name : name.toLowerCase()), options)
    this.#resolution.set(options, created)
    return created
  }

  /** The local files `file` imports directly (never a package in `node_modules`), in import order; read and resolved once per run. */
  #importsOf(file: string): readonly string[] {
    const known = this.#imports.get(file)
    if (known !== undefined) return known
    const ts = this.#ts as Ts
    const found: string[] = []
    let text: string | undefined
    try {
      text = SCRIPT.test(file) ? fs.readFileSync(file, "utf8") : undefined
    } catch {
      text = undefined
    }
    if (text !== undefined) {
      const options = this.#optionsFor(path.dirname(file))
      const cache = this.#resolutionFor(options)
      for (const imported of ts.preProcessFile(text, true, true).importedFiles) {
        const resolved = this.#resolver === undefined ? ts.resolveModuleName(imported.fileName, file, options, ts.sys, cache).resolvedModule : this.#resolver(imported.fileName, file, options, cache)
        if (resolved === undefined || resolved.isExternalLibraryImport === true) continue
        const target = path.resolve(resolved.resolvedFileName)
        if (!target.split(path.sep).includes("node_modules")) found.push(target)
      }
    }
    this.#imports.set(file, found)
    return found
  }

  /** The local files a spec reaches through its imports, resolved through the nearest tsconfig, the spec itself not among them. */
  closureOf(spec: string): string[] {
    if (this.#ts === null) return []
    const known = this.#closures.get(spec)
    if (known !== undefined) return [...known]
    const seen = new Set<string>([spec])
    const queue = [spec]
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      for (const target of this.#importsOf(file)) {
        if (seen.has(target)) continue
        seen.add(target)
        queue.push(target)
      }
    }
    seen.delete(spec)
    const closure = [...seen].sort()
    this.#closures.set(spec, closure)
    return [...closure]
  }

  /** Why this run may neither read nor write a record: the install is another tree's or not what the lock file names; null when it may. */
  installTrouble(): string | null {
    this.#trouble ??= { why: installTrouble([...new Set([this.appRoot ?? this.#root, this.#root])]) }
    return this.#trouble.why
  }

  /**
   * The sandbox of a spec: undefined for a spec of no live provider; `keys` undefined when it talks to one and its keys cannot be read from it. A contract spec is
   * live by its kind. A value is only ever digested.
   */
  sandboxOf(spec: string, kind: string): { readonly keys: readonly string[] | undefined; readonly missing: readonly string[] } | undefined {
    let text = ""
    try {
      text = fs.readFileSync(spec, "utf8")
    } catch {
      return undefined
    }
    if (kind !== "contract" && !text.includes("useSandbox")) return undefined
    const keys = sandboxKeys(text)
    const env = this.#facts.env ?? process.env
    return { keys, missing: (keys ?? []).filter((name) => (env[name] ?? "") === "") }
  }

  /** The digest of the images behind the tags that count: of the ones the world said it started, else of every tag of the stack definition. */
  #images(started: readonly string[] | undefined): string {
    const imageId = this.#facts.imageId ?? dockerImageId
    const idOf = (reference: string): string => {
      const known = this.#imageIds.get(reference) ?? imageId(reference) ?? "absent"
      this.#imageIds.set(reference, known)
      return known
    }
    const tags = started === undefined ? movingImages(this.#stackFiles) : movingOf(started)
    // the override names another cluster image than the list of a green run holds
    const cluster = (this.#facts.env ?? process.env)["STARCI_TEST_K3S_IMAGE"] ?? ""
    return short(combine({ "env:STARCI_TEST_K3S_IMAGE": cluster, ...Object.fromEntries(tags.map((reference) => [reference, idOf(reference)])) }))
  }

  /** The names of the unimported packages a file imports; read once a run. */
  #mentionsOf(file: string): readonly string[] {
    let found = this.#mentions.get(file)
    if (found === undefined) {
      const text = SCRIPT.test(file) && fs.existsSync(file) ? fs.readFileSync(file, "utf8") : ""
      found = this.#unimported.filter((link) => imports(text, link.name)).map((link) => link.name)
      this.#mentions.set(file, found)
    }
    return found
  }

  /** The workspaces part of one spec: the shared one, and the packages only the spec's own files import. */
  #workspacesOf(spec: string, shared: string): string {
    if (this.#unimported.length === 0) return shared
    const names = new Set([spec, ...this.closureOf(spec)].flatMap((file) => this.#mentionsOf(file)))
    if (names.size === 0) return shared
    const id = [...names].sort().join(" ")
    let digest = this.#extras.get(id)
    if (digest === undefined) {
      const app = this.appRoot ?? this.#root
      digest = short(combine({ shared, own: this.#digestOf(this.#unimported.filter((link) => names.has(link.name)).flatMap((link) => workspaceFiles(path.join(app, link.folder))), app) }))
      this.#extras.set(id, digest)
    }
    return digest
  }

  /** The key of a spec and the digests behind it; `started` is what the world said it started for it. */
  of(spec: string, kind: string, started?: readonly string[]): { key: string; parts: Parts } {
    const shared = this.shared()
    const env = this.#facts.env ?? process.env
    const sandbox = combine(Object.fromEntries((this.sandboxOf(spec, kind)?.keys ?? []).map((name) => [name, hashBytes(Buffer.from(env[name] ?? ""))])))
    const extra = this.#workspacesOf(spec, shared.workspaces)
    const parts: Parts = { spec: short(this.hashOf(spec)), closure: short(this.#digestOf(this.closureOf(spec), this.#root)), sandbox: short(sandbox), ...shared, workspaces: extra, images: this.#images(started) }
    return { key: combine({ kind, ...parts }), parts }
  }
}

const areaOf = (kind: string, specRelative: string): string => {
  const below = specRelative.split(`/src/tests/${kind}/`)[1] ?? specRelative.split(`src/tests/${kind}/`)[1]
  const folders = below === undefined ? [] : below.split("/").slice(0, -1)
  return folders[0] ?? "root"
}

/** The file of the records of one spec's area. */
export const recordFile = (appRoot: string, kind: string, specRelative: string): string => path.join(appRoot, CACHE_FOLDER, kind, `${areaOf(kind, specRelative)}.jsonl`)

/** The records of a file, in order; a line that is not a record is dropped. */
export function readRecords(file: string): CacheRecord[] {
  let text: string
  try {
    text = fs.readFileSync(file, "utf8")
  } catch {
    return []
  }
  const records: CacheRecord[] = []
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue
    try {
      const value: unknown = JSON.parse(line)
      if (typeof value === "object" && value !== null && "spec" in value && typeof value.spec === "string" && "key" in value && typeof value.key === "string" && "parts" in value && "ms" in value && typeof value.ms === "number") {
        records.push(value as CacheRecord)
      }
    } catch {
      // a torn line is no record
    }
  }
  return records
}

function writeRecords(file: string, records: readonly CacheRecord[]): void {
  if (records.length === 0) {
    fs.rmSync(file, { force: true })
    return
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const text = `${[...records].sort((a, b) => (a.spec < b.spec ? -1 : 1)).map((record) => JSON.stringify(sorted(record))).join("\n")}\n`
  const temp = `${file}.tmp-${String(process.pid)}`
  fs.writeFileSync(temp, text)
  fs.renameSync(temp, file)
}

/** The parts that differ between two digests, named: what changed since the green run. */
export const changedParts = (before: CacheRecord["parts"], after: Parts): string[] => (Object.keys(after) as (keyof Parts)[]).filter((name) => name !== "sandbox" && before[name as keyof CacheRecord["parts"]] !== after[name])

/** How a run reads and writes the cache. */
export interface CacheMode {
  /** `--fresh`: the cache is not read. */
  readonly fresh: boolean
  /** Spec paths were named on the command line: they run regardless. */
  readonly named: boolean
  /** A test-name filter is on: a run that proves only part of a file writes no record. */
  readonly partial: boolean
}

/** The cache of one jest run: decides each spec, records the green ones, forgets the red ones. */
export class SpecCache {
  readonly #inputs: SpecInputs
  /** The records this run wrote, to be held against the inputs once more when it ends. */
  readonly #written: { readonly spec: string; readonly kind: string; readonly key: string; readonly images: readonly string[] | undefined }[] = []
  readonly #mode: CacheMode

  constructor(inputs: SpecInputs, mode: CacheMode) {
    this.#inputs = inputs
    this.#mode = mode
  }

  /** Whether this run can cache at all: the app root holds the cache folder's home. */
  get available(): boolean {
    return this.#inputs.appRoot !== undefined
  }

  /** The app-relative posix path of a spec. */
  relative(spec: string): string {
    return posix(path.relative(this.#inputs.appRoot ?? process.cwd(), spec))
  }

  plan(spec: string, kind: string): Plan {
    const appRoot = this.#inputs.appRoot
    const relative = this.relative(spec)
    if (appRoot === undefined) return { run: true, spec, kind, why: "no .starcistacks folder above the jest root, nothing is cached", key: undefined, parts: undefined, write: false }
    const trouble = this.#inputs.installTrouble()
    if (trouble !== null) return { run: true, spec, kind, why: `not cached: ${trouble}`, key: undefined, parts: undefined, write: false }
    const sandbox = this.#inputs.sandboxOf(spec, kind)
    if (sandbox !== undefined && sandbox.keys === undefined) return { run: true, spec, kind, why: "live provider (useSandbox): its keys cannot be read from the spec, never cached", key: undefined, parts: undefined, write: false }
    const record = readRecords(recordFile(appRoot, kind, relative)).find((candidate) => candidate.spec === relative)
    const { key, parts } = this.#inputs.of(spec, kind, record?.images)
    const write = !this.#mode.partial
    if (this.#mode.fresh) return { run: true, spec, kind, why: "fresh run", key, parts, write }
    if (this.#mode.named) return { run: true, spec, kind, why: "named on the command line", key, parts, write }
    if (record === undefined) return { run: true, spec, kind, why: "new or previously red", key, parts, write }
    if (record.key !== key) {
      const changed = changedParts(record.parts, parts)
      // no part of the record differs: what moved is the one that is not written, the sandbox
      return { run: true, spec, kind, why: `changed: ${changed.length > 0 ? changed.join(", ") : sandbox === undefined ? "kind" : "sandbox"}`, key, parts, write }
    }
    return { run: false, spec, kind, record }
  }

  /** Stores the green run of a planned spec; `started` is the images the world said it started, when it said. */
  green(plan: Plan, ms: number, started?: readonly string[], day: string = new Date().toISOString().slice(0, 10)): void {
    const appRoot = this.#inputs.appRoot
    if (plan.run === false || !plan.write || appRoot === undefined || plan.key === undefined || plan.parts === undefined) return
    const relative = this.relative(plan.spec)
    const file = recordFile(appRoot, plan.kind, relative)
    const others = readRecords(file).filter((record) => record.spec !== relative && fs.existsSync(path.join(appRoot, record.spec)))
    // the key of the record counts the images this run started, not the ones the plan could know
    const images = started === undefined ? undefined : movingOf(started)
    const { key, parts } = this.#inputs.of(plan.spec, plan.kind, images)
    const { sandbox: _inTheKeyOnly, ...written } = parts
    writeRecords(file, [...others, { spec: relative, key, parts: written, result: "passed", ms: Math.round(ms), at: day, ...(images === undefined ? {} : { images }) }])
    this.#written.push({ spec: plan.spec, kind: plan.kind, key, images })
  }

  /** Removes the record of a spec that ran red: a red spec is never cached. */
  red(plan: Plan): void {
    const appRoot = this.#inputs.appRoot
    if (appRoot === undefined || plan.run === false || !plan.write) return
    this.#forget(plan.spec, plan.kind)
  }

  /** Takes back every record of this run whose inputs are no longer what they were when the run planned it: a file edited under a running spec proves nothing. */
  settle(inputs: SpecInputs): void {
    for (const written of this.#written.splice(0)) if (inputs.of(written.spec, written.kind, written.images).key !== written.key) this.#forget(written.spec, written.kind)
  }

  #forget(spec: string, kind: string): void {
    const appRoot = this.#inputs.appRoot
    if (appRoot === undefined) return
    const relative = this.relative(spec)
    const file = recordFile(appRoot, kind, relative)
    const records = readRecords(file)
    if (records.some((record) => record.spec === relative)) writeRecords(file, records.filter((record) => record.spec !== relative))
  }
}

/** Specs planned at once before a run says it is planning: a short plan is quiet. */
const PLAN_NOTICE_FROM = 8

/**
 * The plans of exactly the given spec files, in order: the files jest will run in this invocation (its own filtering already applied), never every
 * spec of the kind. A long plan says so first, through `say`.
 */
export function planSpecs(cache: SpecCache, specs: readonly { readonly path: string; readonly kind: string }[], say: (line: string) => void = () => undefined): Map<string, Plan> {
  const cached = specs.filter((spec) => CACHED_KINDS.includes(spec.kind) && cache.available)
  if (cached.length >= PLAN_NOTICE_FROM) say(`planning ${cached.length} specs...`)
  return new Map(cached.map((spec) => [spec.path, cache.plan(spec.path, spec.kind)]))
}

/** The spec files of a kind below a jest root, absolute and sorted: every `<name>.<kind>-spec.ts` below `src/tests/<kind>/`, the files the project of that name matches. */
export function listSpecs(root: string, kind: string): string[] {
  return filesBelow(path.join(root, "src", "tests", kind), (relative) => relative.endsWith(`.${kind}-spec.ts`), (name) => SKIPPED_DIRS.has(name))
}

/** What a run of a whole kind would do before any jest process starts: one entry per spec file, and whether every one of them is cached. */
export interface Preflight {
  readonly specs: number
  readonly cached: number
  /** True when there is at least one spec and the cache holds each of them green: nothing needs to run, so no world needs to start. */
  readonly allCached: boolean
  readonly lines: readonly ReportLine[]
}

/**
 * The cache's answer for every spec of `kind` under the jest root `root`, with no jest and no world: `starci test <kind>` asks it first and, when every
 * spec is cached, reports and starts nothing (a world's globalSetup, its containers included, runs before any runner could skip a file). It reads the
 * cache as a plain run does; `--fresh` or a named spec never reach it.
 */
export function preflight(root: string, kind: string): Preflight {
  const cache = new SpecCache(new SpecInputs(root), { fresh: false, named: false, partial: false })
  const specs = CACHED_KINDS.includes(kind) && cache.available ? listSpecs(root, kind) : []
  const lines: ReportLine[] = []
  const plans = planSpecs(cache, specs.map((spec) => ({ path: spec, kind })), (line) => process.stderr.write(`${line}\n`))
  for (const spec of specs) {
    const plan = plans.get(spec)
    if (plan !== undefined && !plan.run) lines.push({ spec: cache.relative(spec), kind, outcome: "cached", ms: plan.record.ms, why: "inputs unchanged since the last green run", ...dayOf(plan.record) })
  }
  return { specs: specs.length, cached: lines.length, allCached: specs.length > 0 && lines.length === specs.length, lines }
}

/** The day of a record's green run, as a field of a report line. */
export const dayOf = (record: CacheRecord): { at?: string } => (record.at === undefined ? {} : { at: record.at })

/** What one finished spec file proves: only a file that ran whole and passed at once is green. */
export type Verdict = "green" | "red" | "skipped" | "cut"

/** What the runner reads of a jest file result. */
interface FileResult {
  readonly numFailingTests: number
  readonly numPassingTests: number
  readonly numPendingTests: number
  readonly testExecError?: unknown
  readonly testResults?: readonly { readonly invocations?: number }[]
}

/**
 * `cut`: the run was interrupted. `skipped`: a live spec left a test unrun (no sandbox), which proves no whole file. `red`: a failure, no result, nothing passed, or a
 * test that passed only after a retry.
 */
export function verdictOf(result: FileResult | undefined, { sandboxed, cut }: { readonly sandboxed: boolean; readonly cut: boolean }): Verdict {
  if (cut) return "cut"
  if (result === undefined || result.numFailingTests > 0 || result.testExecError !== undefined) return "red"
  if (sandboxed && result.numPendingTests > 0) return "skipped"
  if (result.numPassingTests === 0 || (result.testResults ?? []).some((test) => (test.invocations ?? 1) > 1)) return "red"
  return "green"
}

/** One line of a run's report. */
export interface ReportLine {
  readonly spec: string
  readonly kind: string
  readonly outcome: "ran" | "cached" | "failed" | "skipped"
  /** Duration of this run, or of the green run a cached spec stands for. */
  readonly ms: number
  readonly why: string
  /** The day of the green run a cached spec stands for. */
  readonly at?: string
}

/** A duration as `4.2s`, `850ms` or `2m03s`. */
export function duration(ms: number): string {
  if (ms < 1000) return `${String(Math.round(ms))}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  return `${String(Math.floor(ms / 60_000))}m${String(Math.round((ms % 60_000) / 1000)).padStart(2, "0")}s`
}

/** The text of one report line. */
export function reportLine(line: ReportLine): string {
  const mark = { cached: "cached", failed: "FAILED", skipped: "skipped", ran: "ran   " }[line.outcome]
  const green = line.at === undefined ? "green before" : `green on ${line.at}`
  const note = line.outcome === "cached" ? `${green} in ${duration(line.ms)}` : line.outcome === "skipped" ? line.why : `${duration(line.ms)}, ${line.why}`
  return `  ${mark}${mark === "skipped" ? " " : "  "}${line.spec}  (${note})`
}

/** The one-line summary of a run's lines: counts, the time spent and the time the cache saved. */
export function summary(lines: readonly ReportLine[]): string {
  const count = (outcome: ReportLine["outcome"]): number => lines.filter((line) => line.outcome === outcome).length
  const total = (outcome: ReportLine["outcome"]): number => lines.filter((line) => line.outcome === outcome).reduce((sum, line) => sum + line.ms, 0)
  const spent = total("ran") + total("failed")
  const skipped = count("skipped") === 0 ? "" : `, ${String(count("skipped"))} skipped`
  return `starci test: ${String(lines.length)} spec file(s), ${String(count("ran"))} ran, ${String(count("cached"))} cached, ${String(count("failed"))} failed${skipped}; ${duration(spent)} spent, ${duration(total("cached"))} saved by the cache`
}
