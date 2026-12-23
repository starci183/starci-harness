/**
 * The one categorical set of Grammar: what tells groups apart (the topics of a map, the parts of a donut, the further series of a chart) when the group
 * itself says nothing good or bad. Five hues (`--group-1` to `--group-5`, common/tones-group.css), none of them a state colour, every pair of them apart
 * for a reader with or without colour blindness. A chart draws the five and folds the rest into Other; a map takes ten, the second five being the same hues
 * with a second mark (stripes and a dashed region), so two groups never differ by a hue nobody can name.
 */
export const GROUP_HUES = ["group-1", "group-2", "group-3", "group-4", "group-5"] as const
/** The five hues again, striped: a map's groups 6 to 10. */
export const GROUP_STRIPED = ["group-6", "group-7", "group-8", "group-9", "group-10"] as const
/** The tones a map's groups take in turn. */
export const GROUP_TONES = [...GROUP_HUES, ...GROUP_STRIPED] as const
export type GroupHue = (typeof GROUP_HUES)[number]
export type GroupTone = (typeof GROUP_TONES)[number]

/** The tone of the n-th group (0-based); past the set, `muted`, the quiet tone of the rest ("Other"). Never cycled. */
export const groupToneAt = (index: number): GroupTone | "muted" => GROUP_TONES[index] ?? "muted"
