/**
 * The failure code of each rule the HFS catalogue assigns to this canon (the key in `modules/kernel/failure-codes.yaml`). What a finding says, and how to
 * mend it, is the rule's own `messages`: the one text.
 */

/** @typedef {{ code: string }} Why */

/** @type {Record<string, Why>} */
export const why = {
  "no-validating-as-loading": { code: "FE_VALIDATING_AS_LOADING" },
  "renderer-presentation-only": { code: "FE_RENDERER_LOGIC" },
  "explicit-export-surface": { code: "HFS_EXPLICIT_EXPORT_SURFACE" },
  "no-hand-typed-wire": { code: "FE_WIRE_GENERATED" },
  "no-hardcoded-copy": { code: "FE_I18N_LITERAL" },
  "no-inline-object-type": { code: "FE_TYPE_ESCAPE" },
  "no-null-suspense-fallback": { code: "FE_SUSPENSE_NULL_FALLBACK" },
  "no-hardcoded-route": { code: "FE_ROUTE_HARDCODED" },
  "no-server-action": { code: "FE_SERVER_ACTION_FORBIDDEN" },
  "no-dangerous-html": { code: "FE_DANGEROUS_HTML" },
  "props-fields-readonly": { code: "FE_PROPS_MUTABLE" },
  "no-app-relative-clock": { code: "FE_SIZE_AND_STATE_BUDGET" },
  "subscription-refetches-snapshot": { code: "FE_SUBSCRIPTION_NO_SNAPSHOT" },
}
