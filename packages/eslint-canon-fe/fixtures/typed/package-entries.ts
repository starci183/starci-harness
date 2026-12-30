/**
 * The tree of a front-end UI package that declares extra entries (contexts/code/fe/folder/second-entry.yaml), shared by the specs that judge them: the layout of
 * `src/entries/<name>.ts` (`fe-source-form` `frontend-source-layout`) and the server-safe entry check (`fe-client-boundary` `server-safe-entry`).
 *
 * The package is `packages/app-ui` beside one app. Its root barrel re-exports a hook-using composite and a `"use client"` leaf; its
 * entries re-export the safe subset (`isomorphic`) or reach what a Server Component must not receive. A `"use client"` module is a legal
 * boundary: its components may be re-exported and the walk never looks inside it (it imports the hook-using composite), but a plain value
 * it exports (`markSource`) is not.
 */

/** The `exports` map of the package: the root barrel and the declared entries, each `./<name>` built from `src/entries/<name>.ts`. */
const entryKey = (name: string): [string, { readonly types: string; readonly default: string }] => [
  `./${name}`,
  { types: `./dist/entries/${name}.d.ts`, default: `./dist/entries/${name}.js` },
]

/** The declared entry names of the fixture package. */
export const DECLARED_ENTRIES = ["isomorphic", "type-only", "with-hook", "with-client", "with-context", "via-root", "hook-export", "jsx", "client-leaf", "client-chain", "client-value", "client-star"] as const

/** The files of the fixture, relative to the side folder, by path. */
export const PACKAGE_ENTRY_FILES: Readonly<Record<string, string>> = {
  "../package.json": JSON.stringify({ name: "fixture", private: true, workspaces: ["fe/apps/*", "fe/packages/*"] }),
  "tsconfig.json": JSON.stringify({
    compilerOptions: {
      target: "ES2022", module: "ESNext", moduleResolution: "Bundler", jsx: "preserve", skipLibCheck: true, noEmit: true, baseUrl: ".",
      paths: { "@fixture/app-ui": ["packages/app-ui/src/index.ts"], "@fixture/app-ui/*": ["packages/app-ui/src/entries/*.ts"] },
    },
    include: ["apps/**/*", "packages/**/*"],
  }),
  "packages/app-ui/package.json": JSON.stringify({
    name: "@fixture/app-ui",
    private: true,
    exports: { ".": { types: "./dist/index.d.ts", default: "./dist/index.js" }, ...Object.fromEntries(DECLARED_ENTRIES.map(entryKey)) },
  }),
  "packages/app-ui/src/index.ts": 'export { Tone } from "./leaves/Tone"\nexport { Hooked } from "./composites/Hooked"\nexport { Marked } from "./leaves/Marked"\n',
  "packages/app-ui/src/leaves/Tone/index.tsx": 'import { toneClass } from "./classNames"\nexport const Tone = () => <span className={toneClass("calm")} />\n',
  "packages/app-ui/src/leaves/Marked/index.tsx":
    '"use client"\nimport { Hooked } from "../../composites/Hooked"\nexport type MarkedProps = { readonly start: number }\nexport const Marked = ({ start }: MarkedProps) => <Hooked start={start} />\nexport const markSource = (start: number) => `mark-${start}`\n',
  "packages/app-ui/src/leaves/Frame/index.tsx": 'import { Marked } from "../Marked"\nexport const Frame = () => <Marked start={1} />\n',
  "packages/app-ui/src/leaves/Ctx/index.tsx": 'import { createContext } from "react"\nexport const Ctx = createContext(1)\n',
  "packages/app-ui/src/composites/Hooked/index.tsx":
    'import { useState } from "react"\nexport type HookedProps = { readonly start: number }\nexport const Hooked = ({ start }: HookedProps) => {\n  const [value] = useState(start)\n  return <b>{value}</b>\n}\n',
  "packages/app-ui/src/leaves/Tone/classNames.ts": 'export const toneClass = (tone: string) => `tone-${tone}`\n',
  "packages/app-ui/src/entries/isomorphic.ts": 'export { Tone } from "../leaves/Tone"\nexport { toneClass } from "../leaves/Tone/classNames"\n',
  "packages/app-ui/src/entries/type-only.ts": 'export type { HookedProps } from "../composites/Hooked"\nexport { toneClass } from "../leaves/Tone/classNames"\n',
  "packages/app-ui/src/entries/with-hook.ts": 'export { Hooked } from "../composites/Hooked"\n',
  "packages/app-ui/src/entries/with-client.ts": 'export { Marked } from "../leaves/Marked"\n',
  "packages/app-ui/src/entries/client-leaf.ts": 'export { Marked } from "../leaves/Marked"\nexport type { MarkedProps } from "../leaves/Marked"\n',
  "packages/app-ui/src/entries/client-chain.ts": 'export { Frame } from "../leaves/Frame"\n',
  "packages/app-ui/src/entries/client-value.ts": 'export { Marked, markSource } from "../leaves/Marked"\n',
  "packages/app-ui/src/entries/client-star.ts": 'export * from "../leaves/Marked"\n',
  "packages/app-ui/src/entries/with-context.ts": 'export { Ctx } from "../leaves/Ctx"\n',
  "packages/app-ui/src/entries/via-root.ts": 'export { Tone } from "../index"\n',
  "packages/app-ui/src/entries/hook-export.ts": 'export { useRouter } from "next/navigation"\n',
  "packages/app-ui/src/entries/undeclared.ts": 'export { Tone } from "../leaves/Tone"\n',
  "packages/app-ui/src/entries/jsx.tsx": 'export { Tone } from "../leaves/Tone"\n',
  "packages/app-ui/src/entries/nested/isomorphic.ts": 'export { Tone } from "../../leaves/Tone"\n',
  "packages/app-ui/src/helpers.ts": "export const helper = 1\n",
  "apps/web/src/app/page.tsx": 'import { Tone } from "@fixture/app-ui/isomorphic"\nexport default function Route() { return <Tone /> }\n',
}

/** The declaration the fixture app needs: the shared UI package slot is opt-in. */
export const PACKAGE_ENTRY_DECLARATION = { optionalSlots: ["repo.packages", "fe.package.ui"] } as const
