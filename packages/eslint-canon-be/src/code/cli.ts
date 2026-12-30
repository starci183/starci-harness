
import { hfsOf } from "../lib/hfs.ts"
import { isImportedFrom, moduleReferences } from "../lib/import-source.ts"
import type { Recommended, RuleModule, Rules } from "../lib/rule.ts"
import type { HfsView } from "../lib/hfs.ts"

/** The slots of the client cli: its app and its feature root. */
const CLIENT_APP_SLOT = "be.app.client-cli"
/** The slots of a cli app (the ops cli, a client cli) and of a cli feature root (of the ops cli, of a client cli). */
const CLI_APP_SLOTS = new Set(["be.app.cli", CLIENT_APP_SLOT])
const COMMANDER = "nest-commander"
/** The entry file of an app (the slot's first requirement): where the cli app boots. */
const ENTRY = "main.ts"

const relativeIn = (hfs: HfsView, file: string) => hfs.allows(file)?.relative ?? null
const isCliApp = (hfs: HfsView, file: string) => CLI_APP_SLOTS.has(hfs.slotOf(file) ?? "")

/** A cli app boots with CommandFactory.run and never serves HTTP or a microservice. */
export const cliBootstrap: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A cli app boots with `CommandFactory.run` of nest-commander and never creates an HTTP application or a microservice." },
        schema: [],
        messages: {
            missing: "The cli app's `main.ts` never calls `CommandFactory.run(AppModule, ...)` of nest-commander. The cli app is the command line of the back end: boot it with CommandFactory.run, which parses the arguments and runs the command.",
            server: "`{{name}}` makes the cli app a server. The cli app runs one command and exits: boot it with `CommandFactory.run` of nest-commander; a server is an api app.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const filename = context.filename
        if (!isCliApp(hfs, filename)) return {}
        const entry = relativeIn(hfs, filename) === ENTRY
        let boots = false
        return {
            ...moduleReferences(({ source, value }) => {
                if (value === "@nestjs/microservices" || value.startsWith("@nestjs/platform-")) context.report({ node: source, messageId: "server", data: { name: value } })
            }),
            CallExpression(node) {
                const callee = node.callee
                if (callee.type !== "MemberExpression" || callee.computed || callee.property.type !== "Identifier") return
                const method = callee.property.name
                if (method === "run" && isImportedFrom(context, callee.object, COMMANDER, "CommandFactory")) boots = true
                if (isImportedFrom(context, callee.object, "@nestjs/core", "NestFactory")) context.report({ node, messageId: "server", data: { name: `NestFactory.${method}` } })
                else if (method === "listen" || method === "connectMicroservice" || method === "startAllMicroservices") context.report({ node, messageId: "server", data: { name: `.${method}()` } })
            },
            "Program:exit"(program) {
                if (entry && !boots) context.report({ node: program, messageId: "missing" })
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "cli-bootstrap": cliBootstrap,
} satisfies Rules

/** Every rule is an error from the start: HFS keeps no baseline. */
export const recommended: Recommended = {
    "starci-be/cli-bootstrap": "error",
}
