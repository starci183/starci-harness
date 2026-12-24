---
paths: ["cli/**", "packages/**", "infra/**", "charts/**", "images/**", ".github/**"]
---
# Change harness code

The smallest change in the place that owns the behaviour, with its spec and its version.

**When** you edit the CLI, a package, a file of `infra/`, a chart, an image or a workflow, and no other row of the [table](../README.md) says it better.

**Do**

1. Work in a harness lane of your own ([authority/packages.md](../../authority/packages.md), [authority/lanes.md](../../authority/lanes.md)).
2. Change the function that owns the behaviour, not the caller that shows the symptom (CONTRIB-6). Code of the CLI goes where [harness/cli.md](../../harness/cli.md) says; what a second, unrelated app could use is a package (CONTRIB-22).
3. Write the spec that fails without the change, beside the code (CONTRIB-1, CONTRIB-2). The Grammar has none. A spec leaves no temporary folder: the package's `test` script loads `.github/scripts/spec-temp.mts` with `--import`, which gives the run one folder and removes it, green or red.
4. Ask who reads what you change: importers, the hooks and workflows that read an exit code or a json field, and older copies on this host ([change-shared-state](change-shared-state.md)). If an app can turn red, read [change-rule](change-rule.md) as well.
5. Raise each package you changed in the lane's last commit: `package.json`, its lockfile, a `## <version>` section in its CHANGELOG that ends with `App follow-up:`, and its rows in [stack/pins.yaml](../../stack/pins.yaml) and `packages/hfs/runtime/knowledge/hfs/canon-pins.yaml`.
6. A file of `infra/` or an image pin describes running machines. Landing it applies nothing: say in your report what still has to be applied, with `starci host up` on this machine or `starci vps up <id>` on a server. A chart follows [charts/README.md](../../../charts/README.md), an image [images/README.md](../../../images/README.md).
7. A workflow runs for the first time after the push. Watch that run and repair it in the next commit (CONTRIB-19).

**Never**

- a cleanup nobody asked for in the same change;
- a disabled rule, a skipped test or a wider allowlist ([harness/rules.md](../../harness/rules.md) rule 2);
- a CHANGELOG section of another lane moved, reordered or renumbered to settle a merge: keep both.

**Held by** `RELEASE_VERSION_NOT_BUMPED` at `starci lane gate` for a package that kept its version; that gate also runs the specs of the changed packages, and dev's CI those of the CLI; `starci check pins`, `starci check shape` and `starci check loosening`; review for the rest.
