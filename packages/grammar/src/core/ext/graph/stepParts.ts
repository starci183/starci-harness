// The parts a step's drawer may show: plain values, which a server component can read too.

/**
 * The five parts a step's drawer can show, always in this order: what came `in`, the `code` that ran, the `mutation` it wrote into the run's state, what
 * went `out`, and the `state` the whole run shares. The titles are the app's words ("Data in", "Code chạy", "Mutation: ghi vào state", "Data out",
 * "State chung của run").
 */
export const FLOW_STEP_PARTS = ["in", "code", "mutation", "out", "state"] as const
