---
paths: [packages/grammar/package.json, packages/grammar/CHANGELOG.md, packages/eslint-grammar/package.json, packages/eslint-grammar/CHANGELOG.md]
---
# Release a Grammar change

A Grammar change is a patch, written once for the app that will take it.

**When** a lane that changed a Grammar package is ready for its gate.

**Do**

1. Raise the patch of each package whose content you changed, in the lane's last commit. The two packages (`@starci/grammar`, `@starci/eslint-grammar`) share the minor line; each keeps its own patch.
2. Write one section for that number, for a reader who has only the app in front of them:
   - `Look:` the component, what moved, at which width, family and mode, and every component that draws it;
   - `Added:` and `Fixed:` in one sentence each;
   - `App follow-up:` last: for each name gone, the old form, the new form and the edit, or `none`.
3. Raise a minor only when the lint package and the Grammar must not be mixed with the line before. It moves the family's peers and the pinned range, so `@starci/hfs`, the canons and the CLI go with it.
4. On a new `@starci/hfs` minor, release `@starci/eslint-grammar` as a patch whose peer names the new line, in the commit that raises hfs ([CONTRIB-20](../../../CONTRIBUTING.md#contrib-20-publishing-is-cis)). A change cut on an older hfs line serves that line only.

**Never**

- hold a removal back for a minor, or hide one in a `Fixed:` line. An app pins one exact version, so nothing reaches it until its own lane reads the entry;
- win a place at the top for your section: the lane batch folds the sections of its lanes into one version ([change-code](../harness/change-code.md));
- edit the section of a version that is out.

**Held by** `RELEASE_VERSION_NOT_BUMPED` (changed content under a taken number); the specs of the lint package for the shared minor line and the peers; R15 for an app's pins; `PUBLISH_LOCAL_PEER_LINE` and `PUBLISH_LOCAL_PEER_ORPHAN` for a local build on another hfs line. Patch or minor, and what the entry says, is review: no check reads them.
