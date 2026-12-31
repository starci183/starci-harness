/**
 * Types for the untyped JavaScript this package imports: this package's bundled `runtime/` scripts, and the sibling canon fixtures its specs read.
 * Each block declares exactly what is imported, read from the JavaScript implementation.
 */

declare module "*/runtime/engine/yaml.mjs" {
  /** Parse one YAML document (core schema, strict). */
  export function parseYaml(source: string): unknown
}

/** The selected-export source graph shared with the universal boundary proof. */
