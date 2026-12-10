# ops/host-config

The addon catalog of host files: `catalog/<category>.yaml`, one file per category (schema `starci/host-catalog@1`), read by
`cli/src/harness/host-config/catalog.ts`. A host file (`.starcistacks/hosts/<host>.yaml` of an app) picks an entry with
`use: <id>`; contexts/harness/host-config.md "The addon catalog" is the rule book. Every image is a key of
`contexts/stack/pins.yaml` images (digest pinned), every chart an exact version, every manifest a sha256.
