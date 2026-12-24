---
paths: [".config.example/**", "cli/src/shared/state/**", "cli/src/shared/heavy/**", "cli/src/core/resources/**", "cli/src/core/config/**", "packages/hfs/cache/**"]
---
# Change shared state

Older copies of the CLI read and hold the same things as yours, at the same time, and you cannot change them.

**When** you change a key of `.config/`, the state database, the heavy queue, a lock, a cache, or remove a worktree. The copies beside yours are the harness checkout, `<lanes>/_cli-current`, every lane's own build and the `starci-harness` each app installed. Where each file lies: [harness/state.md](../../harness/state.md).

**Do: a setting**

1. Change the schema, its default and its line in `.config.example/` together. The default keeps what the host does today.
2. Land the code first. Write the key into the real `.config/` with `starci config set`, and only when every copy above knows it. The schemas are strict: one unknown key makes an older copy refuse every command that reads the file.
3. A key that goes or gets a new name leaves the real file first, so that every copy runs on its default; then the code without it lands; then the new key follows step 2. If a copy requires the key, land a version with a default for it first.

**Do: the database, the queue, a lock or a cache**

1. Add; do not alter. A new column is nullable, and its absence has a meaning. An addition leaves `LEDGER_VERSION` alone: raising it locks every older copy out.
2. Ask both ways: what does the older copy do with a row yours wrote, and yours with a row the older one wrote?
3. Let no copy wait for something only a copy of another version can do. A row of either version starts by itself when it fits.
4. Give a cache whose content changes a new key, so that no copy reads what another wrote.
5. Write the spec that runs both versions on one store, as `cli/src/shared/heavy/mixed-queue.test.ts` does for the queue.

**Do: a worktree.** Remove one only with `starci lane remove`, or by landing it: the removal refuses while another worktree links into it (`WORKTREE_BORROWED`, [authority/README.md](../../authority/README.md) "Worktrees").

**Never**

- a key written into the real `.config/` to try it out while other lanes run;
- another meaning, unit or set of values under an existing key or column: that is a new one;
- a cleanup that deletes a row or a file another copy may still hold, a hand edit of the database, or a process killed to free its row.

**Held by** the strict schemas for an unknown or wrong key; `LEDGER_NEWER` for a database newer than the copy; `mixed-queue.test.ts` for the queue; `WORKTREE_BORROWED` for a removal others link into; review for the rest.
