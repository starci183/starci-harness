// The zoom a flow is read at: plain values, which a server component can read too.

/**
 * The least zoom a flow opens and fits at: a card of the spine layout stays at least 210px wide and its words readable; a longer or wider flow is panned,
 * never shrunk past it. The first view fits the frame's width, and a tall flow runs on below its focus.
 */
export const FLOW_READABLE_ZOOM = 0.75
