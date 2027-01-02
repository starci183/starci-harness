import { presetOf } from "../providers.ts"
import type { ModelConfig, ProviderConfig } from "../types.ts"
import { anthropicWire } from "./anthropic.ts"
import { responsesWire } from "./responses.ts"
import { localWire, openAiWire } from "./wire.ts"
import type { Wire } from "./wire.ts"

export type { Wire, WireEvent, WireRequest } from "./wire.ts"

/** The protocol adapter a model is called through: by its provider's kind, and by its own `api` where OpenAI has two. */
export function wireOf(provider: ProviderConfig, model: ModelConfig): Wire {
    const preset = presetOf(provider)
    if (preset.protocol === "anthropic") return anthropicWire
    if (model.api === "responses") return responsesWire
    return preset.local ? localWire : openAiWire
}
