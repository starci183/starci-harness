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

// The brand accent (0.64.56): one tenant pick in, every accent token out, light and dark (brand.ts, BrandTheme.tsx, brand.css).
export {
    BrandTheme,
    type BrandThemeProps,
    type BrandThemeScope,
} from "./BrandTheme.js"
// Public theme token contract for app `theme.css` overrides (M20).
export {
    GRAMMAR_THEME_CONTRACT,
    GRAMMAR_THEME_CONTRACT_NAMES,
    isGrammarThemeContractToken,
    type GrammarThemeToken,
    type GrammarThemeTokenKind,
} from "./themeContract.js"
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
