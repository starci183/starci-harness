import type { KnowledgeState } from "./types.js"
import type { MarkState } from "../../../index.js"
import type { GraphTone } from "../types.js"
import { type GroupTone, GROUP_TONES } from "../../../groupTones.js"

// The tones and state marks of a knowledge map: plain values, which a server component can read too.

/** The tones the clusters take in turn when the app names none: the group tones, never a state's. A cluster past them is muted. */
export const CLUSTER_TONES: readonly GroupTone[] = GROUP_TONES

/** The core mark state of an item's state (the core's status map draws its glyph) and its tone: ready done, pending running (the info soft tone, owner 2026-11-30), stale not run, error error. */
export const STATE_GLYPH: Readonly<Record<KnowledgeState, { readonly state: MarkState; readonly tone: GraphTone }>> = {
    ready: { state: "done", tone: "success" },
    pending: { state: "running", tone: "info" },
    stale: { state: "notRun", tone: "muted" },
    error: { state: "error", tone: "danger" },
}
