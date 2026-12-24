/**
 * The reaches from one component into another that the sheets still hold. Each goes when its child reads a context or a fact prop
 * and styles itself; the counts only go down, and nothing is added here.
 */
export const KNOWN_REACHES = {
    "common/styles.css": { "ListRow>Skeleton": 1, "Section>ListRow": 1 },
    "core/look-choices.css": { "FileDropzone>Button": 1, "FileDropzone>Text": 1 },
    "core/look-controls.css": { "AlertDialog>Avatar": 1, "MessageBubble>Button": 2 },
    "core/look-conversation.css": { "MessageBubble>Badge": 1, "MessageBubble>CardKeyboard": 2, "MessageBubble>Quote": 1, "MessageBubble>ReplyStrip": 1, "MessageBubble>Skeleton": 1, "Page>ChatFrame": 1, "Pane>ListRow": 1, "Pane>PaneSection": 2 },
    "core/look-navigation.css": { "BottomNav>Badge": 2, "Sidebar>Badge": 1, "Stepper>IconTile": 5, "Tabs>Badge": 1 },
    "core/look-surfaces.css": { "Alert>Button": 6, "Alert>IconButton": 1, "Dialog>SurfaceCard": 2, "Section>ListRow": 1, "SurfaceCard>Avatar": 1, "SurfaceCard>Badge": 1 },
    "offset-pop/components-navigation.css": { "BottomNav>Icon": 1 },
    "offset-pop/toon-keys.css": { "Badge>InlineStatus": 1 },
    "offset-pop/toon-objects.css": { "EmptyNotice>IconTile": 2 },
} as const
