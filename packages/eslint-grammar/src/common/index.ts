/** The rules every Grammar family is held to. A rule two families would hold stands here; a family only adds to it. */
import type { Law } from "../lib/part.ts"
import { rules as iconRules } from "./art/icon.ts"
import { rules as cssPropsRules } from "./boundary/css-props.ts"
import { rules as fragmentRules } from "./boundary/fragment.ts"
import { rules as fragmentReasonFormRules } from "./boundary/fragment-reason-form.ts"
import { rules as grammarBoundaryRules } from "./boundary/grammar-boundary.ts"
import { rules as noGrammarInternalsRules } from "./boundary/no-grammar-internals.ts"
import { rules as noHandBuiltLookalikeRules } from "./boundary/no-hand-built-lookalike.ts"
import { rules as buttonArrowRules } from "./control/button-arrow.ts"
import { rules as choiceControlsRules } from "./control/choice-controls.ts"
import { rules as fieldLabelRules } from "./control/field-label.ts"
import { rules as linkPlacementRules } from "./control/link-placement.ts"
import { rules as noNestedLabelRules } from "./control/no-nested-label.ts"
import { rules as oneControlSizeRules } from "./control/one-control-size.ts"
import { rules as gapProximityRules } from "./layout/gap-proximity.ts"
import { rules as noRawScrollRules } from "./layout/no-raw-scroll.ts"
import { rules as sectionHeadActionRules } from "./layout/section-head-action.ts"
import { rules as spacingRules } from "./layout/spacing.ts"
import { rules as tabsRules } from "./layout/tabs.ts"
import { rules as avatarRowUsesGroupRules } from "./row/avatar-row-uses-group.ts"
import { rules as menuEntriesRules } from "./row/menu-entries.ts"
import { rules as rowsInCardRules } from "./row/rows-in-card.ts"
import { rules as sameLineSizeRules } from "./row/same-line-size.ts"
import { rules as arbitraryValueRules } from "./surface/arbitrary-value.ts"
import { rules as brandValuesRules } from "./surface/brand-values.ts"
import { rules as cardIsObjectRules } from "./surface/card-is-object.ts"
import { rules as classNamesRules } from "./surface/class-names.ts"
import { rules as foldShapeRules } from "./surface/fold-shape.ts"
import { rules as handSkeletonRules } from "./surface/hand-skeleton.ts"
import { rules as noCardLeadDescriptionRules } from "./surface/no-card-lead-description.ts"
import { rules as paneRules } from "./surface/pane.ts"
import { rules as surfaceDepthRules } from "./surface/surface-depth.ts"
import { rules as surfaceInSurfaceRules } from "./surface/surface-in-surface.ts"
import { rules as noRawTypeSizeRules } from "./type/no-raw-type-size.ts"
import { rules as siteTypeRoleRules } from "./type/site-type-role.ts"
import { rules as tableCellTypeRules } from "./type/table-cell-type.ts"
import { rules as textRulesRules } from "./type/text-rules.ts"
import { rules as typeNestingRules } from "./type/type-nesting.ts"

/** The laws of the common part. */
export const common: readonly Law[] = [
  { law: "icon", rules: iconRules },
  { law: "css-props", rules: cssPropsRules },
  { law: "fragment", rules: fragmentRules },
  { law: "fragment-reason-form", rules: fragmentReasonFormRules },
  { law: "grammar-boundary", rules: grammarBoundaryRules },
  { law: "no-grammar-internals", rules: noGrammarInternalsRules },
  { law: "no-hand-built-lookalike", rules: noHandBuiltLookalikeRules },
  { law: "button-arrow", rules: buttonArrowRules },
  { law: "choice-controls", rules: choiceControlsRules },
  { law: "field-label", rules: fieldLabelRules },
  { law: "link-placement", rules: linkPlacementRules },
  { law: "no-nested-label", rules: noNestedLabelRules },
  { law: "one-control-size", rules: oneControlSizeRules },
  { law: "gap-proximity", rules: gapProximityRules },
  { law: "no-raw-scroll", rules: noRawScrollRules },
  { law: "section-head-action", rules: sectionHeadActionRules },
  { law: "spacing", rules: spacingRules },
  { law: "tabs", rules: tabsRules },
  { law: "avatar-row-uses-group", rules: avatarRowUsesGroupRules },
  { law: "menu-entries", rules: menuEntriesRules },
  { law: "rows-in-card", rules: rowsInCardRules },
  { law: "same-line-size", rules: sameLineSizeRules },
  { law: "arbitrary-value", rules: arbitraryValueRules },
  { law: "brand-values", rules: brandValuesRules },
  { law: "card-is-object", rules: cardIsObjectRules },
  { law: "class-names", rules: classNamesRules },
  { law: "fold-shape", rules: foldShapeRules },
  { law: "hand-skeleton", rules: handSkeletonRules },
  { law: "no-card-lead-description", rules: noCardLeadDescriptionRules },
  { law: "pane", rules: paneRules },
  { law: "surface-depth", rules: surfaceDepthRules },
  { law: "surface-in-surface", rules: surfaceInSurfaceRules },
  { law: "no-raw-type-size", rules: noRawTypeSizeRules },
  { law: "site-type-role", rules: siteTypeRoleRules },
  { law: "table-cell-type", rules: tableCellTypeRules },
  { law: "text-rules", rules: textRulesRules },
  { law: "type-nesting", rules: typeNestingRules },
]
