/**
 * The jest transformer of the ESM-only dependencies compiled to CommonJS. ts-jest compiles the file; then each `import.meta` of the CommonJS output (a syntax error
 * there) is replaced by the object it would be in Node, built from the file's own `__filename` and `__dirname`:
 * `{ url: pathToFileURL(__filename).href, filename: __filename, dirname: __dirname }`. A package that reads its own location (`createRequire(import.meta.url)`,
 * `import.meta.dirname`) then loads under jest like any other. The replacement is on the output, not an AST pass: ts-jest keeps one config set per project, made from the options of the
 * first file it compiles, so an AST transformer given to this entry alone would be ignored.
 */
const IMPORT_META = "({ url: require('node:url').pathToFileURL(__filename).href, filename: __filename, dirname: __dirname })"

type CodeResult = { code: string }

/** `import.meta` as a whole word, outside a string or comment is not told apart: the compiled output of a package has `import.meta` only as the meta property. */
function rewrite<R extends CodeResult>(result: R): R {
  return result.code.includes("import.meta") ? { ...result, code: result.code.replaceAll(/\bimport\.meta\b/g, IMPORT_META) } : result
}

function createTransformer(options?: Parameters<typeof import("ts-jest").default.createTransformer>[0]) {
  const tsJest: typeof import("ts-jest") = require("ts-jest")
  const delegate = tsJest.default.createTransformer(options)
  return {
    getCacheKey: (...args: Parameters<typeof delegate.getCacheKey>) => delegate.getCacheKey(...args) + ":starci-import-meta-1",
    process: (...args: Parameters<typeof delegate.process>) => rewrite(delegate.process(...args)),
    processAsync: async (...args: Parameters<typeof delegate.processAsync>) => rewrite(await delegate.processAsync(...args)),
  }
}

const importMeta = { createTransformer }

export = importMeta
