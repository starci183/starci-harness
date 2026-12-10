/** The logical names of the databases the app opens, as declared in `hfs.json` `databases`; `starci app add database` adds a name. A capability never hard-codes one: the app root names the databases it opens. */
export type DatabaseName = "core"
