# Project anatomy

The tree of an app, one per place (the app root, `be/`, `fe/`), stands in two generated slices: [anatomy-be.md](anatomy-be.md)
and [anatomy-fe.md](anatomy-fe.md), the app root and one side each. Every line of a slice is generated from
[hfs/slots.yaml](../hfs/slots.yaml): the path, the slot that owns it, its presence, the pattern topics that teach it (their front
matter) and the ids of the rules of [hfs/rules.yaml](../hfs/rules.yaml) that judge it; what enforces a rule is in rules.yaml.
This page says why the tree has this shape.

## Why the tree is shaped this way

- **One repository, one app root.** Everything the declared sides share sits at the root: the one manifest and lockfile,
  `hfs.json`, CI, hooks, the stacks and the Work (`.starcistacks`) of every side; a side the project does not declare
  ([README.md](README.md) PROJECT-1) has no folder and no slot of its own is required. A side holds its own code and its own
  tool configuration only; a root file inside a side is refused (`repo.side-root-forbidden`, Work in a side is
  `HFS_WORK_IN_FE` of R01). One root means one place to declare, install, gate and record a feature that spans both sides.
- **Owners before files.** A back end is apps that compose, features that receive a trigger, and modules (domain,
  platform, integrations, events, queues, projections) that features use, in the direction of the tier matrix
  (`tiers` in slots.yaml; why: [BE-ARCHITECTURE-1](../code/be/architecture.md)). A front end is a Next app whose
  `src/` splits routes, features, components, hooks and modules for the same reason
  ([fe/architecture](../code/fe/architecture.md), [fe/folder](../code/fe/folder.md)). A path names its owner,
  so a lint rule can judge an import by where its two ends live.
- **One edition, one tree.** Every app shares one code structure; a slot's presence says whether a path is required, optional,
  opt-in or refused.
- **Refused paths are part of the anatomy.** A slot that is `forbidden` or `external` names a mistake the gates refuse
  (a second tool config, an agent's scratch output, a plaintext secret); its `goesTo` in slots.yaml, where present, says where the
  thing belongs instead.

A rule shown as `CODE (no rule)` is a finding code a slot cites that rules.yaml does not define: a defect of hfs,
repaired in those two files, never here.

## Regenerating and the drift check

`starci contexts anatomy --execute` writes the slices; `starci contexts anatomy` (its dry run) exits 1 when one differs from what
the generator would write (`cli/src/core/contexts/anatomy.ts`, a runtime-only verb). Change a slot, a rule or a pattern's front
matter, then regenerate in the same commit.

## Read with

- [hfs/README.md](../hfs/README.md): the slot fields and what presence and tracked mean.
- [hfs/slots.yaml](../hfs/slots.yaml) and [hfs/rules.yaml](../hfs/rules.yaml): the data the slices are generated from.
- [code/be/README.md](../code/be/README.md) and [code/fe/README.md](../code/fe/README.md): the topics
  linked from each line and their reading order.
