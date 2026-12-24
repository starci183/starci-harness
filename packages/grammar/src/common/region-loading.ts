/**
 * The components of the Grammar that do NOT draw a loading state from the region around them, each with its reason. Every other
 * component of `core/leaf`, `core/branch` and `core/composite` honours the region (`withRegionLoading`, `withRegionInert`,
 * `withRegionGeometry`, `useIsLoading` or a `FieldSkeletonScope`); `scripts/check-region-loading.mts` fails when a component is
 * neither, so a new component cannot ship without an answer (`contexts/ui/state/loading-reach.yaml`).
 */
export const REGION_LOADING_EXEMPT: Readonly<Record<string, string>> = {
    "leaf/AgentName": "the name slot that renders it (a row title, a card head, a sender line, a members row) draws its own skeleton while loading, with no Chip",
    "leaf/CalendarDay": "a cell the Calendar draws; the Calendar carries the loading state",
    "leaf/BrandMark": "a provider's logo, decorative: the Button that draws it reads the region",
    "leaf/Code": "static copy: real text stays real",
    "leaf/GlossaryTerm": "static copy: a term and its definition stay real text",
    "leaf/Divider": "a line, no data",
    "leaf/Heading": "static chrome: a heading stays real text",
    "leaf/Icon": "a glyph, no data",
    "leaf/IconTile": "a decorative mark; geometry only when its owner says so",
    "leaf/Kbd": "a key name, static",
    "leaf/Label": "static chrome: a field label stays real text",
    "leaf/Skeleton": "is the loading geometry",
    "leaf/Sublabel": "static chrome: a group label stays real text",
    "leaf/Spinner": "is a pending cue, never a skeleton",
    "leaf/TypingDots": "is a pending cue (someone is writing), never a skeleton",
    "leaf/Text": "static chrome: copy stays real text",
    "leaf/VisuallyHidden": "screen-reader-only text, draws no visual box",
    "branch/CountUp": "a figure whose value the page gives; the final value is real text from the first byte",
    "branch/StickyStory": "marketing scenery around content the page already holds; it waits for no read",
    "branch/DragItem": "a drag frame around content the app draws",
    "branch/DropdownMenu": "its entries are an overlay, a fresh region",
    "branch/Tooltip": "an overlay, a fresh region",
    "composite/EmptyNotice": "an answer that is never drawn while a region loads",
    "composite/CardKeyboard": "drawn only by a loaded MessageBubble card face; its keys are Buttons, which read the region",
    "composite/ReplyStrip": "drawn only in a loaded MessageBubble body; a loading bubble draws its skeleton in its place",
    "composite/ChoiceCard": "drawn only in a loaded MessageBubble body; a loading bubble draws its skeleton in its place",
    "composite/SocialSignIn": "draws nothing itself: every Button it holds reads the region",
    "composite/Footer": "app chrome",
    "composite/Sidebar": "app chrome",
    "composite/Toast": "a transient overlay",
    "composite/TopBar": "app chrome",
}
