/**
 * Questions a rule asks about WHERE a value's type or a file comes from, answered by the TypeScript checker and the HFS
 * slot view - never by a receiver name, a class name or a path pattern.
 *
 * A platform port (`Logger`, `Clock`, `Inbox`) is an interface a `platform/<capability>` owner declares; a rule that
 * needs to know "is this receiver the Logger" asks whether the receiver's type is declared by that owner
 * (`isOwnedType`), so a renamed receiver, a property injection and a lookalike class in another owner all get the
 * right answer. Everything here refuses to run without typed linting (see `types.mjs`).
 */
import type { HfsView } from "./hfs.ts"

/** The last segment of a forward-slash path. */
export const baseName = (file: string): string => String(file).replace(/\\/g, "/").split("/").pop() ?? ""

/**
 * The capability or feature an HFS slot binds a file to (`logging` for `src/modules/platform/logging/x.ts`), or null.
 *
 * @param {object} hfs - The HFS view.
 * @param {string} file - A file path.
 * @returns {string | null} The owner name the slot binds.
 */
export const ownerNameOf = (hfs: HfsView, file: string): string | null | undefined => {
    const bindings: Readonly<Record<string, string | undefined>> = hfs.classify(file).bindings ?? {}
    if (bindings.capability ?? bindings.feature) return bindings.capability ?? bindings.feature
    // A pattern slot names its capability literally (`src/modules/platform/event-bus/`), so no variable binds it: the owner folder is its name.
    const root = hfs.ownerOf(file)
    return root === null || root === undefined ? null : root.split("/").pop()
}

/** True when the file belongs to the named capability of the named tier (`platform`, `clock`). */
export const isOwnedBy = (hfs: HfsView, file: string, tier: string | null, capability: string | null | undefined): boolean => hfs.tierOf(file) === tier && ownerNameOf(hfs, file) === capability

