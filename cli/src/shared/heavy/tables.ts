/** The rows of the pool (pool.ts), in the host store: one per heavy command that waits or runs. */
const poolTable = `CREATE TABLE IF NOT EXISTS heavy_slots (
  id TEXT PRIMARY KEY, project_id TEXT, pid INTEGER NOT NULL, pid_start TEXT NOT NULL, child_pid INTEGER, child_start TEXT,
  kind TEXT NOT NULL, label TEXT NOT NULL, cwd TEXT NOT NULL, state TEXT NOT NULL, at TEXT NOT NULL,
  -- The running command that started this one and waits for it; the run the whole family hangs from; its rank among its own family; and when the family was
  -- last served while this row waited behind the one that was.
  parent_id TEXT, root_id TEXT NOT NULL, priority INTEGER NOT NULL, turn_at TEXT,
  -- What it books, in MiB, and the part of it beyond free RAM.
  weight INTEGER NOT NULL, page_mb INTEGER NOT NULL,
  -- What its process tree really took at the last reading (index.ts), which is what comes back once it ends.
  taken_mb INTEGER,
  -- 1 on the row of a smoke: until its own reading shows, it counts as the free memory it asked for.
  probe INTEGER NOT NULL DEFAULT 0,
  -- When a followed server last did any work (server.ts).
  worked_at TEXT)`

/** The figure learned of each command (figure.ts). `partial` is 1 on that of a smoke stopped part way: a first estimate only, never a sample. */
const figureTable = `CREATE TABLE IF NOT EXISTS heavy_history (
  project TEXT NOT NULL, job TEXT NOT NULL, peaks TEXT NOT NULL, mb INTEGER NOT NULL, heap INTEGER NOT NULL, family TEXT NOT NULL,
  partial INTEGER, PRIMARY KEY (project, job))`

/** The tables of the pool and of its figures, by name. */
export const heavyTables: Readonly<Record<string, string>> = { heavy_slots: poolTable, heavy_history: figureTable }
