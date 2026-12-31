/**
 * The failure code of each rule. What a finding says, and how to mend it, is the rule's own `messages`: the one text.
 */
/** One rule's failure code. */
export interface WhyEntry {
  readonly code: string
}

export const why: Record<string, WhyEntry> = {
  "no-inline-svg-outside-brand-mark-leaf": { code: "FE_ICON_INLINE_SVG" },
  "no-spacing-utility": { code: "FE_SPACING_UTILITY" },
  "no-hand-skeleton": { code: "FE_HAND_SKELETON" },
  "no-raw-brand-value": { code: "FE_STYLE_TOKEN_ONLY" },
  "tabs-switch-zone": { code: "FE_TABS_SWITCH_ZONE" },
  "tabs-depth": { code: "FE_TABS_DEPTH" },
  "tabs-in-well": { code: "FE_TABS_IN_WELL" },
  "rows-in-card": { code: "FE_ROWS_IN_CARD" },
  "no-card-lead-description": { code: "FE_NO_CARD_LEAD_DESCRIPTION" },
  "avatar-row-uses-group": { code: "FE_AVATAR_ROW_USES_GROUP" },
  "no-nested-label": { code: "FE_NO_NESTED_LABEL" },
  "fold-shape": { code: "FE_FOLD_SHAPE" },
  "section-head-action": { code: "FE_SECTION_HEAD_ACTION" },
  "link-placement": { code: "FE_LINK_PLACEMENT" },
  "one-control-size": { code: "FE_ONE_CONTROL_SIZE" },
  "no-button-view-switch": { code: "FE_GROUPED_CHOICE_CONTROL" },
  "field-label": { code: "FE_FIELD_LABEL" },
  "gap-proximity": { code: "FE_GAP_PROXIMITY" },
  "no-raw-structural-element": { code: "FE_NATIVE_FORM_CONTROL" },
  "pane-grid-page": { code: "FE_PANE_GRID_FRAME" },
  "no-text-heading": { code: "FE_TEXT_HEADING" },
  "one-highlight-per-render": { code: "FE_ONE_HIGHLIGHT" },
  "surface-in-surface": { code: "FE_SURFACE_IN_SURFACE" },
  "card-is-object": { code: "FE_CARD_IS_OBJECT" },
  "no-typed-arrow": { code: "FE_NO_TYPED_ARROW" },
  "button-arrow": { code: "FE_BUTTON_ARROW" },
  "no-raw-scroll": { code: "FE_NO_RAW_SCROLL" },
  "no-raw-type-size": { code: "FE_RAW_TYPE_SIZE" },
  "type-nesting": { code: "FE_TYPE_NESTING" },
  "site-type-role": { code: "FE_SITE_TYPE_ROLE" },
  "table-cell-type": { code: "FE_TABLE_CELL_TYPE" },
  "same-line-size": { code: "FE_SAME_LINE_SIZE" },
}
