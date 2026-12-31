import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { networkThroughHttpClient } from "./network.ts"

const CLIENT = at("src/modules/integrations/mail/mail.client.ts")

test("network-through-http-client: only platform/http calls the global fetch", () => {
    plainTester().run("network-through-http-client", networkThroughHttpClient, {
        valid: [
            { filename: CLIENT, code: "class MailClient { constructor(private readonly http: HttpClient) {} send() { return this.http.send({ url, deadlineMs: 5000 }) } }" },
            { filename: CLIENT, code: 'import { fetch } from "./mail.gateway"\nfetch("inbox")' },
            { filename: at("src/modules/platform/http/fetch-http-client.client.ts"), code: "fetch(url)" },
            { filename: at("src/tests/world/event-stream.client.ts"), code: "fetch(url)" },
        ],
        invalid: [
            { filename: CLIENT, code: "fetch(url)", errors: [{ messageId: "fetch" }] },
            { filename: CLIENT, code: "globalThis.fetch(url)", errors: [{ messageId: "fetch" }] },
            { filename: at("src/modules/platform/health/ready.service.ts"), code: "const send = fetch\nsend(url)", errors: [{ messageId: "fetch" }] },
        ],
    })
})
