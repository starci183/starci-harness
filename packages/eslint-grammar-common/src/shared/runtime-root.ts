/**
 * The runtime of the installed @starci/hfs (its peer, a same-minor range): the slot manifest, the architecture machine and its catalogs are read from it
 * at run time, never from a copy bundled here, so an hfs data change releases hfs alone. The shared readers and the canon both read it here.
 */
import { createRequire } from "node:module"
import { dirname, join } from "node:path"

export const RUNTIME_ROOT = join(dirname(createRequire(import.meta.url).resolve("@starci/hfs/package.json")), "runtime")
