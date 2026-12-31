/**
 * Which slot a module specifier leads to, told from the specifier and the path of the file that writes it: no file is opened. The aliases are the
 * ones the harness writes into the tsconfig of every back end (`templates/be/tool-config/tsconfig.json`); a package name leads to no slot.
 */
import { posix } from "node:path"
import type { HfsView } from "./hfs.ts"

const ALIASES: Readonly<Record<string, string>> = { "@features/": "src/features/", "@modules/": "src/modules/", "@tests/": "src/tests/" }

/**
 * The side-relative path a specifier names, as written (no extension is added).
 *
 * @param hfs - The HFS view of the repository.
 * @param filename - The file that writes the specifier.
 * @param specifier - The module specifier.
 * @returns The path; null for a package.
 */
export const pathOfModule = (hfs: HfsView, filename: string, specifier: string): string | null => {
    if (specifier.startsWith(".")) return posix.join(posix.dirname(hfs.relative(filename)), specifier)
    const alias = Object.keys(ALIASES).find((prefix) => specifier.startsWith(prefix))
    return alias === undefined ? null : `${ALIASES[alias] ?? ""}${specifier.slice(alias.length)}`
}

/** The tier a specifier leads to (`integrations`, `platform`, `domain`); null for a package. A folder counts as its index. */
export const tierOfModule = (hfs: HfsView, filename: string, specifier: string): string | null => {
    const path = pathOfModule(hfs, filename, specifier)
    return path === null ? null : hfs.tierOf(`${path}.ts`) ?? hfs.tierOf(`${path}/index.ts`)
}

/** The owner a specifier leads to (the module folder: `src/modules/domain/order`); null for a package. */
export const ownerOfModule = (hfs: HfsView, filename: string, specifier: string): string | null => {
    const path = pathOfModule(hfs, filename, specifier)
    return path === null ? null : hfs.ownerOf(`${path}/index.ts`) ?? hfs.ownerOf(`${path}.ts`)
}
