// The measures of a step graph's wire: plain values, which a server component can read too.

/**
 * THE WIRE of a workflow step graph (owner, "Bổ sung 3: đường nối" and the approved canvas, 2026-11-27). One look for every app, drawn once here:
 *
 * - **Ends.** A wire leaves and enters a card only at the middle of one of its four sides (a control step's row: the middle of that row on the right edge).
 *   It starts with a hollow dot (`WIRE.dot` radius, on the surface, ringed in the wire's colour) whose centre is ON the source's border, and ends with an
 *   open V (`WIRE.arrow` long, stroke only, the wire's colour and width) whose point touches the target's border: never inside it, never short of it.
 * - **Words only on a case or a branch, ON the line** (owner 2026-12-02, decision 3). A wire out of a card's row carries none (the row names it). A wire
 *   that leaves a split or fork bar, or a shape's side (an if's no, a wait's timeout), carries its words (`label`) as a small bordered pill CENTRED on the
 *   line (`WIRE.pill`: the surface fill and a 1px border, so the pill hides the line behind it), never floating beside it: on the middle of the first
 *   segment long enough to hold it, else of the longest segment. The way the run took says them bold after the check icon inside the pill.
 * - **One look: a solid 2px line in the secondary text colour** (owner 2026-12-02, final: "every edge solid, the kind on a pill on the line"). Every
 *   wire is the graph's line colour (`--muted`) with a clear open V, whatever its row's `tone` or its `road`: what a road means is said by its words on the
 *   line, never by dashes or a colour. Dashes mean ONE thing: in a run, a road the run did not take (`run: "untaken"`, dashed `STEP_CARD_DASH` and faded);
 *   the road it took is solid in the success tone. The stroke is never set inline, so the run's colour always wins.
 * - **Insert, only when editable** (owner 2026-12-02, decision 5). An `editable` wire with an `id` draws a round bordered "+" button (`WIRE.insert`, the
 *   Heroicons plus) at the middle of its line (the middle of its longest segment the pill leaves free); a press, Enter or Space fires `onInsert(id)` and
 *   the app inserts a step there. Its words for assistive technology are the app's (`insertLabel`). A read-only wire draws no button.
 */
export const WIRE = { dot: 4, arrow: 10, corner: 10, width: 2, pill: { height: 20, pad: 8, check: 12, gap: 4 }, insert: 20, room: 8 } as const
