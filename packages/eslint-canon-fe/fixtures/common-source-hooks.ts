import type { ResolveHook } from "node:module"

/** The resolve hook behind `common-source.ts`: `@starci/eslint-grammar` and its `lib/*.mjs` subpaths load from `../eslint-grammar/src`. */
const SIBLING = new URL("../../eslint-grammar/src/", import.meta.url)
const PREFIX = "@starci/eslint-grammar"

export const resolve: ResolveHook = (specifier, context, nextResolve) => {
  if (specifier === PREFIX) return { url: new URL("index.ts", SIBLING).href, shortCircuit: true }
  const lib = /^@starci\/eslint-grammar\/lib\/([\w-]+)\.(?:mjs|js)$/.exec(specifier)
  if (lib) return { url: new URL(`shared/${lib[1]}.ts`, SIBLING).href, shortCircuit: true }
  return nextResolve(specifier, context)
}
