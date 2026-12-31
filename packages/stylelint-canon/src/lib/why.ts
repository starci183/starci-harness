/**
 * The finding code of each rule. What a finding says, and how to mend it, is the rule's own message: the one text. Each rule names one fact and has
 * one code; `raw-brand-value` shares its code with `starci-grammar/no-raw-brand-value`, which says the same of TypeScript.
 */

/** The finding code of a rule. */
export interface Why {
  code: string
}

export const why: Record<string, Why> = {
  "raw-brand-value": { code: "FE_STYLE_TOKEN_ONLY" },
  "no-apply-raw": { code: "FE_STYLE_NO_APPLY_RAW" },
  "radius-role": { code: "FE_STYLE_RADIUS_ROLE" },
  "globals-shape": { code: "FE_STYLE_GLOBALS_SHAPE" },
  "no-token-redefinition": { code: "FE_STYLE_NO_TOKEN_REDEFINITION" },
  "no-grammar-private-token": { code: "FE_STYLE_NO_GRAMMAR_PRIVATE_TOKEN" },
  "theme-layer-shape": { code: "FE_STYLE_THEME_LAYER_SHAPE" },
  "palette-owner": { code: "FE_STYLE_PALETTE_OWNER" },
  "no-class-selector": { code: "FE_STYLE_NO_CLASS_SELECTOR" },
  "fragment-scope": { code: "FE_STYLE_FRAGMENT_SCOPE" },
  "no-hand-built-lookalike": { code: "FE_STYLE_NO_HAND_BUILT_LOOKALIKE" },
  "breakpoint-scale": { code: "FE_STYLE_BREAKPOINT_SCALE" },
  "spacing-scale": { code: "FE_SPACING_OFF_SCALE" },
}
