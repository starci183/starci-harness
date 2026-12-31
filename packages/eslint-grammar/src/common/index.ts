/** The rules every Grammar family is held to. A rule two families would hold stands here; a family only adds to it. */
import type { Law } from "../lib/part.ts"
import { rules as drawingRules } from "./art/drawing.ts"
import { rules as iconRules } from "./art/icon.ts"
import { rules as illustrationAssetSlotRules } from "./art/illustration-asset-slot.ts"
import { rules as mediaRules } from "./art/media.ts"
import { rules as cssPropsRules } from "./boundary/css-props.ts"
import { rules as fragmentRules } from "./boundary/fragment.ts"
import { rules as fragmentReasonFormRules } from "./boundary/fragment-reason-form.ts"
import { rules as grammarBoundaryRules } from "./boundary/grammar-boundary.ts"
import { rules as noGrammarInternalsRules } from "./boundary/no-grammar-internals.ts"
import { rules as noHandBuiltLookalikeRules } from "./boundary/no-hand-built-lookalike.ts"
import { rules as buttonArrowRules } from "./control/button-arrow.ts"
import { rules as choiceControlsRules } from "./control/choice-controls.ts"
import { rules as controlHeightRules } from "./control/control-height.ts"
import { rules as fieldLabelRules } from "./control/field-label.ts"
import { rules as linkLookRules } from "./control/link-look.ts"
import { rules as linkPlacementRules } from "./control/link-placement.ts"
import { rules as nativeAnchorRules } from "./control/native-anchor.ts"
import { rules as nativeControlsRules } from "./control/native-controls.ts"
import { rules as noNestedLabelRules } from "./control/no-nested-label.ts"
import { rules as oneControlSizeRules } from "./control/one-control-size.ts"
import { rules as appShellRules } from "./layout/app-shell.ts"
import { rules as gapProximityRules } from "./layout/gap-proximity.ts"
import { rules as noRawScrollRules } from "./layout/no-raw-scroll.ts"
import { rules as noRawSpacingStyleRules } from "./layout/no-raw-spacing-style.ts"
import { rules as pageRules } from "./layout/page.ts"
import { rules as sectionHeadActionRules } from "./layout/section-head-action.ts"
import { rules as spacingRules } from "./layout/spacing.ts"
import { rules as tabsRules } from "./layout/tabs.ts"
import { rules as avatarRowUsesGroupRules } from "./row/avatar-row-uses-group.ts"
import { rules as menuEntriesRules } from "./row/menu-entries.ts"
import { rules as rowsInCardRules } from "./row/rows-in-card.ts"
import { rules as sameLineSizeRules } from "./row/same-line-size.ts"
import { rules as arbitraryValueRules } from "./surface/arbitrary-value.ts"
import { rules as brandThemePropsRules } from "./surface/brand-theme-props.ts"
import { rules as brandValuesRules } from "./surface/brand-values.ts"
import { rules as cardContentRules } from "./surface/card-content.ts"
import { rules as cardIsObjectRules } from "./surface/card-is-object.ts"
import { rules as classNamesRules } from "./surface/class-names.ts"
import { rules as foldShapeRules } from "./surface/fold-shape.ts"
import { rules as handSkeletonRules } from "./surface/hand-skeleton.ts"
import { rules as noAppInlineStyleRules } from "./surface/no-app-inline-style.ts"
import { rules as noCardLeadDescriptionRules } from "./surface/no-card-lead-description.ts"
import { rules as paneRules } from "./surface/pane.ts"
import { rules as surfaceDepthRules } from "./surface/surface-depth.ts"
import { rules as surfaceInSurfaceRules } from "./surface/surface-in-surface.ts"
import { rules as tokensRules } from "./surface/tokens.ts"
import { rules as noRawTypeSizeRules } from "./type/no-raw-type-size.ts"
import { rules as siteTypeRoleRules } from "./type/site-type-role.ts"
import { rules as tableCellTypeRules } from "./type/table-cell-type.ts"
import { rules as textRulesRules } from "./type/text-rules.ts"
import { rules as typeNestingRules } from "./type/type-nesting.ts"
import { rules as typeScaleRules } from "./type/type-scale.ts"

/** The laws of the common part. */
export const common: readonly Law[] = [
  { law: "drawing", rules: drawingRules },
  { law: "icon", rules: iconRules },
  { law: "illustration-asset-slot", rules: illustrationAssetSlotRules },
  { law: "media", rules: mediaRules },
  { law: "css-props", rules: cssPropsRules },
  { law: "fragment", rules: fragmentRules },
  { law: "fragment-reason-form", rules: fragmentReasonFormRules },
  { law: "grammar-boundary", rules: grammarBoundaryRules },
  { law: "no-grammar-internals", rules: noGrammarInternalsRules },
  { law: "no-hand-built-lookalike", rules: noHandBuiltLookalikeRules },
  { law: "button-arrow", rules: buttonArrowRules },
  { law: "choice-controls", rules: choiceControlsRules },
  { law: "control-height", rules: controlHeightRules },
  { law: "field-label", rules: fieldLabelRules },
  { law: "link-look", rules: linkLookRules },
  { law: "link-placement", rules: linkPlacementRules },
  { law: "native-anchor", rules: nativeAnchorRules },
  { law: "native-controls", rules: nativeControlsRules },
  { law: "no-nested-label", rules: noNestedLabelRules },
  { law: "one-control-size", rules: oneControlSizeRules },
  { law: "app-shell", rules: appShellRules },
  { law: "gap-proximity", rules: gapProximityRules },
  { law: "no-raw-scroll", rules: noRawScrollRules },
  { law: "no-raw-spacing-style", rules: noRawSpacingStyleRules },
  { law: "page", rules: pageRules },
  { law: "section-head-action", rules: sectionHeadActionRules },
  { law: "spacing", rules: spacingRules },
  { law: "tabs", rules: tabsRules },
  { law: "avatar-row-uses-group", rules: avatarRowUsesGroupRules },
  { law: "menu-entries", rules: menuEntriesRules },
  { law: "rows-in-card", rules: rowsInCardRules },
  { law: "same-line-size", rules: sameLineSizeRules },
  { law: "arbitrary-value", rules: arbitraryValueRules },
  { law: "brand-theme-props", rules: brandThemePropsRules },
  { law: "brand-values", rules: brandValuesRules },
  { law: "card-content", rules: cardContentRules },
  { law: "card-is-object", rules: cardIsObjectRules },
  { law: "class-names", rules: classNamesRules },
  { law: "fold-shape", rules: foldShapeRules },
  { law: "hand-skeleton", rules: handSkeletonRules },
  { law: "no-app-inline-style", rules: noAppInlineStyleRules },
  { law: "no-card-lead-description", rules: noCardLeadDescriptionRules },
  { law: "pane", rules: paneRules },
  { law: "surface-depth", rules: surfaceDepthRules },
  { law: "surface-in-surface", rules: surfaceInSurfaceRules },
  { law: "tokens", rules: tokensRules },
  { law: "no-raw-type-size", rules: noRawTypeSizeRules },
  { law: "site-type-role", rules: siteTypeRoleRules },
  { law: "table-cell-type", rules: tableCellTypeRules },
  { law: "text-rules", rules: textRulesRules },
  { law: "type-nesting", rules: typeNestingRules },
  { law: "type-scale", rules: typeScaleRules },
]
