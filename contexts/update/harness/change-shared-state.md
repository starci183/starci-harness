---
paths: [".config.example/**", "cli/src/shared/state/**", "cli/src/shared/heavy/**", "cli/src/core/resources/**", "cli/src/core/config/**", "packages/hfs/cache/**"]
---
# Change shared state

Other copies of the CLI run beside yours, at the same time, and you cannot change them.

**When** you change a key of `.config/`, the state database, the heavy queue, a lock, a cache, or remove a worktree. The copies beside yours are the harness checkout, `<lanes>/_cli-current`, every lane's own build and the `starci-harness` each app installed. Where each file lies: [harness/state.md](../../harness/state.md).

**Do: a setting**

1. Change the schema, its default and its line in `.config.example/` together. The default keeps what the host does today.
2. Land the code first. Write the key into the real `.config/` with `starci config set`, and only when every copy above knows it. The schemas are strict: one unknown key makes an older copy refuse every command that reads the file.
3. A key that goes or gets a new name leaves the real file first, so that every copy runs on its default; then the code without it lands; then the new key follows step 2. If a copy requires the key, land a version with a default for it first.

**Do: the database, the queue or a lock**

Change the shape, get a new file; never write code that converts an old one. The file is named by a fingerprint of its table definitions, so a copy with another shape opens another file, which starts empty. Nothing in it is worth keeping: rows of runs that have ended, and locks whose holders are alive only as long as their command.

**Do: a cache.** Give one whose content changes a new key, so that no copy reads what another wrote.

**Do: a worktree.** Remove one only with `starci lane remove`, or by landing it: the removal refuses while another worktree links into it (`WORKTREE_BORROWED`, [authority/README.md](../../authority/README.md) "Worktrees").

**Never**

- a key written into the real `.config/` to try it out while other lanes run;
- another meaning, unit or set of values under an existing key: that is a new one;
- code that opens, reads, upgrades or copies a database of another shape;
- a cleanup that deletes a file another copy may still hold, a hand edit of the database, or a process killed to free its row.

**Held by** the strict schemas for an unknown or wrong key; `WORKTREE_BORROWED` for a removal others link into; review for the rest.
