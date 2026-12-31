// The zoom a flow is read at: plain values, which a server component can read too.

/**
 * The least zoom a flow opens and fits at: a card of the spine layout stays at least 210px wide and its words readable; a longer or wider flow is panned,
 * never shrunk past it (but see `FLOW_WHOLE_ZOOM`). The first view fits the frame's width, and a tall flow runs on below its focus.
 */
export const FLOW_READABLE_ZOOM = 0.75

/** The least zoom a placed flow wider than its frame at the readable one still opens whole in width at, on a computer: its shape is seen first, then zoomed into. */
export const FLOW_WHOLE_ZOOM = 0.5

/** The least zoom a placed flow that is a little too tall for the readable one still opens whole at, clear of the zoom buttons: under it the flow is panned. */
export const FLOW_NEAR_ZOOM = 0.65
