# ops/host-config

The addon catalog: `catalog/<category>.yaml`, one file per category (schema `starci/host-catalog`), read by
`cli/src/core/host-config/catalog.ts`. contexts/harness/host-config.md is the rule book. Every image is a key of
`contexts/stack/pins.yaml` images (digest pinned), every chart an exact version, every manifest a sha256.
