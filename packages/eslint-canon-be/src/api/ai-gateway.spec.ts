import test from "node:test"
import { at, typedTester } from "../../fixtures/typed/tester.ts"
import { aiClientThroughGateway } from "./ai-gateway.ts"
const typed = typedTester()
const AI = at("src/modules/integrations/ai/ai.client.ts")
const DOMAIN = at("src/modules/domain/order/order.service.ts")

const IMPORTS = [
    'import { ChatOpenAI, OpenAIEmbeddings, AzureChatOpenAI } from "@langchain/openai"',
    'import * as lc from "@langchain/openai"',
    'import type { AiOptions } from "@modules/integrations/ai/ai.options"',
    'import { Secret } from "@modules/platform/config/env-source.config"',
].join("\n")

/** A client file of the fixture integration with `body` inside a class that holds the injected options. */
const client = (body: string) => `${IMPORTS}\nexport class AiClient {\n    constructor(private readonly options: AiOptions) {}\n    ${body}\n}\n`

test("ai-client-through-gateway: the LangChain clients point at the gateway with the virtual key", () => {
    typed.run("ai-client-through-gateway", aiClientThroughGateway, {
        valid: [
            { filename: AI, code: client("chat = new ChatOpenAI({ model: this.options.chatModel, apiKey: this.options.virtualKey.reveal(), configuration: { baseURL: this.options.gatewayUrl } })") },
            { filename: AI, code: client('embeddings = new OpenAIEmbeddings({ model: "text-embedding-3-small", apiKey: this.options.virtualKey.reveal(), configuration: { baseURL: this.options.gatewayUrl } })') },
            { filename: AI, code: client("chat = new lc.ChatOpenAI({ model: this.options.chatModel, apiKey: this.options.virtualKey.reveal(), configuration: { baseURL: this.options.gatewayUrl } })") },
            // a local class that happens to be called ChatOpenAI is not the library's
            { filename: DOMAIN, code: "class ChatOpenAI { constructor(readonly x: number) {} }\nexport const chat = new ChatOpenAI(1)" },
        ],
        invalid: [
            {
                filename: AI,
                code: client('chat = new ChatOpenAI({ model: this.options.chatModel, apiKey: this.options.virtualKey.reveal(), configuration: { baseURL: "https://openrouter.ai/api/v1" } })'),
                errors: [{ messageId: "baseUrl" }],
            },
            {
                filename: AI,
                code: client("chat = new ChatOpenAI({ model: this.options.chatModel, apiKey: this.options.virtualKey.reveal() })"),
                errors: [{ messageId: "baseUrl" }],
            },
            {
                filename: AI,
                code: client("chat = new ChatOpenAI({ model: this.options.chatModel, configuration: { baseURL: this.options.gatewayUrl } })"),
                errors: [{ messageId: "apiKey" }],
            },
            {
                filename: AI,
                code: client('chat = new ChatOpenAI({ model: this.options.chatModel, apiKey: "sk-starci-app-0000", configuration: { baseURL: this.options.gatewayUrl } })'),
                errors: [{ messageId: "apiKey" }],
            },
            {
                filename: AI,
                code: client("url = `http://127.0.0.1:3002/v1`\n    chat = new ChatOpenAI({ model: this.options.chatModel, apiKey: this.options.virtualKey.reveal(), configuration: { baseURL: this.url } })"),
                errors: [{ messageId: "baseUrl" }],
            },
            {
                filename: AI,
                code: client("chat = new ChatOpenAI({ ...{ model: this.options.chatModel }, apiKey: this.options.virtualKey.reveal(), configuration: { baseURL: this.options.gatewayUrl } })"),
                errors: [{ messageId: "inline" }],
            },
            { filename: AI, code: client("chat = new ChatOpenAI()"), errors: [{ messageId: "inline" }] },
            {
                filename: AI,
                code: client('embeddings = new lc.OpenAIEmbeddings({ apiKey: this.options.virtualKey.reveal(), configuration: { baseURL: "https://api.openai.com/v1" } })'),
                errors: [{ messageId: "baseUrl" }],
            },
        ],
    })
})
