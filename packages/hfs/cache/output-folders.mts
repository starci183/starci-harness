// output-folders.mts - the folder names git ignores that hold installs, builds and caches. A leaf, so that a cache family can leave them out of a walk
// without loading what else reads them.

/** Ignored folders that hold installs, builds and caches, never the source a generator wrote. */
export const OUTPUTS: ReadonlySet<string> = new Set(['node_modules', 'dist', 'coverage', '.next', '.turbo', '.terraform', '.starci']);
