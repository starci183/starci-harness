// A plain Nest application context over the live module: it is run as a process of its own, which must end by itself.
import { Module } from "@nestjs/common"
import { NestFactory } from "@nestjs/core"
import { AiRouterModule, AiRouterService } from "../../src/index.ts"
import { createFakeProvider } from "../../src/fake.ts"
import { keyed } from "./live-helpers.ts"

const fake = createFakeProvider()

class Root {
    readonly role = "root"
}
Module({
    imports: [
        AiRouterModule.register({
            fetch: fake.fetch,
            source: {
                read: () => ({ providers: [keyed("a", { k1: "s1" })] }),
                // The subscription holds a timer, as a poll or a socket would: only unsubscribing lets the process end.
                subscribe: (changed) => {
                    const timer = setInterval(changed, 60_000)
                    return () => {
                        clearInterval(timer)
                    }
                },
            },
        }),
    ],
})(Root)

const app = await NestFactory.createApplicationContext(Root, { logger: false, abortOnError: false })
await app.get(AiRouterService).chat({ model: "m1", messages: [{ role: "user", content: "hi" }] })
await app.close()
process.stdout.write("closed")
