/**
 * Whether the install a run reads is the one its lock file names, and the app's own. A record is keyed on the lock file while jest reads node_modules: taken on an
 * install that is behind, or that is another tree's, it would stand after `npm ci` put the other package in. The same two questions `starci app check` asks
 * (`@starci/hfs`, cache/install-record.mts), asked here because the preset does not depend on hfs.
 */
import fs from "node:fs"
import path from "node:path"

interface Place {
  readonly version?: string
  readonly integrity?: string
  readonly resolved?: string
  readonly link?: boolean
  readonly optional?: boolean
  readonly devOptional?: boolean
}

/** The installed places (below a node_modules) of a lock file or of npm's record; undefined when the file cannot be read. */
function places(file: string): ReadonlyMap<string, Place> | undefined {
  try {
    const { packages = {} } = JSON.parse(fs.readFileSync(file, "utf8")) as { packages?: Record<string, Place> }
    return new Map(Object.entries(packages).filter(([place]) => /(?:^|\/)node_modules\//u.test(place)))
  } catch {
    return undefined
  }
}

const same = (wanted: Place, held: Place): boolean =>
  wanted.link === true || held.link === true ? wanted.link === held.link && wanted.resolved === held.resolved : wanted.version === held.version && (wanted.integrity === undefined || held.integrity === undefined || wanted.integrity === held.integrity)

const versionOf = (place: Place): string => place.version ?? place.resolved ?? "another source"

/** The first package on which node_modules and package-lock.json of `dir` differ; an optional package the platform leaves out is no difference. */
function difference(dir: string): string | null {
  const lock = path.join(dir, "package-lock.json")
  if (!fs.existsSync(lock)) return null
  const wanted = places(lock)
  if (wanted === undefined) return "package-lock.json cannot be read"
  if (wanted.size === 0) return null
  const held = places(path.join(dir, "node_modules", ".package-lock.json"))
  if (held === undefined) return "node_modules holds no record of an install"
  for (const [place, entry] of wanted) {
    const found = held.get(place)
    if (found === undefined) {
      if (entry.optional !== true && entry.devOptional !== true) return `${place} ${versionOf(entry)} is not installed`
    } else if (!same(entry, found)) return `${place} is installed at ${versionOf(found)}, the lock file names ${versionOf(entry)}`
  }
  for (const [place, entry] of held) if (!wanted.has(place)) return `${place} ${versionOf(entry)} is installed and the lock file no longer names it`
  return null
}

/** Where a path really lies, undefined when nothing is there. */
const real = (file: string): string | undefined => {
  try {
    return fs.realpathSync(file)
  } catch {
    return undefined
  }
}

/** Why the install of `dir` is another tree's: node_modules leads outside it, or a workspace link leads anywhere but to the app's own folder. */
function elsewhere(dir: string): string | null {
  const home = real(dir)
  const modules = real(path.join(dir, "node_modules"))
  if (home === undefined || modules === undefined) return null
  const within = path.relative(home, modules)
  if (within.startsWith("..") || path.isAbsolute(within)) return `node_modules is a link to ${modules}`
  for (const [place, entry] of places(path.join(dir, "package-lock.json")) ?? []) {
    if (entry.link !== true || entry.resolved === undefined) continue
    const led = real(path.join(dir, place))
    const own = real(path.join(dir, entry.resolved))
    if (led !== undefined && own !== undefined && path.relative(own, led) !== "") return `${place} leads to ${led}, not to ${entry.resolved} of this app`
  }
  return null
}

/** Why no record may be read or written for the installs of these folders, with what to do; null when each is the app's own and is what its lock file names. */
export function installTrouble(dirs: readonly string[]): string | null {
  for (const dir of dirs) {
    const linked = elsewhere(dir)
    if (linked !== null) return `${linked}; remove the link (the link only), then run npm ci`
    const differs = difference(dir)
    if (differs !== null) return `${differs}; run npm ci`
  }
  return null
}
