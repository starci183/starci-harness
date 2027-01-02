import { createRouter } from "../../src/router.ts"
import type { ChatCompletionRequest } from "../../src/types.ts"

/** A process of its own that sends one chat request and prints the answer's text: it remembers nothing of an earlier one. */
const [baseUrl = "", mode, request = "{}"] = process.argv.slice(2)
const router = createRouter({ providers: [{ id: "openai", kind: "openai", baseUrl, keys: [{ alias: "k1", resolve: () => "sk-test" }], models: [{ id: "gpt-tools-1", aliases: ["tools"], api: "responses" }] }] })
const body = JSON.parse(request) as ChatCompletionRequest
if (mode === "stream") {
    for await (const chunk of router.stream(body)) process.stdout.write(chunk.choices[0]?.delta.content ?? "")
} else {
    process.stdout.write((await router.chat(body)).choices[0]?.message.content ?? "")
}
