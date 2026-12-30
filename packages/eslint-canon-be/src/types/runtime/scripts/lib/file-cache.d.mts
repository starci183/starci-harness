// The types of runtime/scripts/lib/file-cache.mjs.

/** The state of a file: it moves when the file is written, replaced, made or removed. */
export declare function fileState(file: string): string

/** Values derived from files. */
export interface FileCache<V> {
    /** The value of `key`, made again when a file `files` names moved. */
    read(key: string, files: () => readonly string[], make: () => V): V
    /** Forgets every value. */
    clear(): void
}

/** A new, empty cache. */
export declare function fileCache<V>(): FileCache<V>
