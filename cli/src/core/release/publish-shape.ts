/**
 * The shape a publishable package ships in: what an installer reads from the tarball's `dependencies` and `peerDependencies`.
 *
 * Two defects the in-repo install hides and the registry exposes (the first publish of `@starci/eslint-grammar-common`):
 * - a local specifier (`file:`, `link:`, `workspace:`) in `dependencies` or `peerDependencies` names a folder of this repository, which the installer of an app does not have;
 *   a link between siblings belongs in `devDependencies` (the repository's own installs) with a real semver range beside it in `peerDependencies` or `dependencies`;
 * - a requirement on a sibling the installer cannot get: a private package, or a package that is neither on npm nor published in the same run (a partial train that names the
 *   dependent and leaves its new dependency out installs against a 404).
 */

/** One workspace package, as far as the shape judgement reads it. */
export interface ShapePackage {
    readonly name: string
    readonly version: string
    readonly private: boolean
    /** Its `dependencies` and `peerDependencies`, name to spec (what an installer of the tarball reads). */
    readonly requires: Readonly<Record<string, string>>
}

/** One plan row, as far as the train judgement reads it. */
export interface ShapeRow {
    readonly package: string
    readonly action: string
}

/** The specifiers that only mean something inside this repository. */
const LOCAL = /^(?:file|link|workspace):/u

/** Whether a dependency spec names a folder of the repository rather than a registry version. */
export const isLocalSpecifier = (spec: string): boolean => LOCAL.test(spec.trim())

/**
 * The publishable packages whose installed requirements are not what a registry install can follow: a local specifier in `dependencies`/`peerDependencies`, or a requirement on a
 * private sibling. Pure; one line per defect.
 */
export const shapeFindings = (packages: readonly ShapePackage[]): string[] => {
    const lines: string[] = []
    for (const pkg of packages) {
        if (pkg.private) continue
        for (const [name, spec] of Object.entries(pkg.requires)) {
            if (isLocalSpecifier(spec)) {
                lines.push(`${pkg.name}@${pkg.version} requires ${name} ${spec}: a ${spec.split(":")[0] ?? "local"} specifier does not exist in the tarball's installer; keep the link in devDependencies and declare a semver range (\`~x.y.z\`) in dependencies or peerDependencies`)
                continue
            }
            const sibling = packages.find((candidate) => candidate.name === name)
            if (sibling?.private === true) lines.push(`${pkg.name}@${pkg.version} requires ${name} ${spec}, which is private: it is never on npm`)
        }
    }
    return lines
}

/**
 * The due packages whose requirement on a sibling that is neither on npm nor in the same run: the sibling's row is `publish` (its version is not on npm) yet it is not among the
 * `due` rows, as a run that names only the dependent would leave it. `rows` holds every package's row, `due` the rows this run publishes. Pure; one line per gap.
 */
export const trainGaps = (due: readonly ShapeRow[], rows: readonly ShapeRow[], packages: readonly ShapePackage[]): string[] => {
    const lines: string[] = []
    for (const row of due) {
        const requires = packages.find((pkg) => pkg.name === row.package)?.requires ?? {}
        for (const name of Object.keys(requires)) {
            const sibling = rows.find((candidate) => candidate.package === name)
            if (sibling?.action === "publish" && !due.some((candidate) => candidate.package === name)) lines.push(`${row.package} requires ${name}, whose version is not on npm and is not in this run`)
        }
    }
    return lines
}
