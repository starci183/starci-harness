export { PRESENTATION_STATES, assertPresentationState, isPresentationState, type PresentationState } from "./state.js"
export { overlayRootOf } from "./overlayRoot.js"
export { COMMON_GAP_ROLES, COMMON_SPACING_SCALE, COMMON_SPACING_TOKENS, type CommonGapRole, type CommonSpacingStep, type CommonSpacingValue, type GapRole } from "./spacing.js"
export { COMMON_UI_RULE_IDS, defineGrammarRuleConformance, type GrammarRuleConformance } from "./conformance.js"
export * from "./renderers.js"
export {
    COMMON_GRAMMAR_COMPONENTS,
    defineGrammarFamily,
    type CommonGrammarComponentName,
    type GrammarComponentRenderer,
    type GrammarFamilyContract,
    type GrammarFamilyStyles,
} from "./registry.js"
export type { LabelChild, NoChildren } from "../core/tier.js"
export { FeaturedSurface, FeaturedSurfaceContext, useIsFeaturedSurface } from "../core/surfaceContext.js"
export { assertToneDeclared, checkToneContrast, customToneProps, isCustomTone, MEANING_TONES, METER_ACCENT_TONES, parseCssColorToHex, TONE_TOKEN_SUFFIXES, TONE_VARIABLES, type CustomTone, type MeaningTone, type ToneContrastResult } from "./tones.js"

// The tones an app adds (tone-registry.ts): an app merges into it from here, `declare module "@starci/grammar/common" { interface GrammarToneRegistry { info: true } }`.
export type { GrammarToneRegistry } from "./tone-registry.js"

// The brand accent (0.64.56) and typed brand surface hooks (A12): one tenant pick in, every accent token out, light and dark (brand.ts, BrandTheme.tsx, brand.css).
export {
    BrandTheme,
    brandSurfaceVariables,
    type BrandControlPlate,
    type BrandFieldRingTone,
    type BrandFieldRingWeight,
    type BrandQuoteEdge,
    type BrandQuoteSurface,
    type BrandScheduleToday,
    type BrandSectionDividers,
    type BrandSurfaceOptions,
    type BrandThemeProps,
    type BrandThemeScope,
} from "./BrandTheme.js"
export {
    BRAND_LINE_CONTRAST,
    BRAND_TEXT_CONTRAST,
    accentContrastOf,
    brandThemeVariables,
    contrastRatio,
    deriveBrandAccent,
    isAccentReadable,
    isBrandHex,
    mixOklab,
    parseBrandHex,
    relativeLuminance,
    type AccentContrast,
    type BrandAccentTokens,
    type BrandModeTokens,
} from "./brand.js"
