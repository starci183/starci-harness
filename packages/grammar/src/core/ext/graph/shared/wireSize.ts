// The measures of a step graph's wire: plain values, which a server component can read too.

/**
 * THE WIRE of a step graph, one look for every app: a solid 2px line in the graph's soft grey with rounded corners, from border to border, with no head and no
 * dot. What a road means is said by its words, which stand ON the line (`WIRE.pill`: the surface behind them breaks it), never by a dash or a colour; in a run
 * the road it took wears the state's tone and one it did not take is dashed and faded. The edit view alone adds the dot of its port (`dot`) and a round "+"
 * (`insert`) at the middle of the longest run its words leave free. Roads that leave one step together share its first `trunk`, which they leave squarely.
 */
export const WIRE = { dot: 4, corner: 14, trunk: 10, width: 2, pill: { height: 18, pad: 8, check: 12, gap: 4 }, insert: 20, room: 8 } as const
