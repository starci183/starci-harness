/**
 * Twin tests for the error rules (`be-error-home`, `be-logger-required`).
 *
 *   node --test src/api/error-handling.spec.ts
 *
 * Type-aware cases run over the fixture repository in `fixtures/typed`: `DomainError` is declared by its
 * `src/modules/platform/errors`, `Logger` by `platform/logging`, so the owner of a type is judged by the slot view.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { appDeclaration } from "../../fixtures/app.ts"
import { BE_DECLARATION, at, ruleTester, typedTester } from "../../fixtures/typed/tester.ts"
import { catchMustAccount, replacementThrowCarriesCause, throwDomainError } from "./error-handling.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"

const tester = typedTester()
const SERVICE = at("src/modules/domain/plan/plan.service.ts")

const LOGGER_IMPORT = 'import type { Logger } from "@modules/platform/logging"\n'
const HEAD = `${LOGGER_IMPORT}declare const logger: Logger\ndeclare const renamed: Logger\ndeclare const other: { error(e: string): void }\ndeclare function a(): void\ndeclare function fail(k: string, e: unknown): unknown\ndeclare const p: Promise<void>\ndeclare function handle(e: unknown): void\n`

test("a catch rethrows, calls a method on a Logger receiver, or returns an outcome carrying its cause", () => {
    tester.run("catch-must-account", catchMustAccount, {
        valid: [
            { filename: SERVICE, code: `${HEAD}try { a() } catch (error) { throw new Error("x", { cause: error }) }` },
            { filename: SERVICE, code: `${HEAD}try { a() } catch (error) { logger.error("E", error) }` },
            // a renamed receiver is still a Logger by type
            { filename: SERVICE, code: `${HEAD}try { a() } catch (error) { renamed.error("E", error) }` },
            { filename: SERVICE, code: `${HEAD}try { a() } catch { logger.info("E") }` },
            { filename: SERVICE, code: `${HEAD}try { a() } catch (error) { return { kind: "refused", cause: error } }` },
            { filename: SERVICE, code: `${HEAD}try { a() } catch (e) { return fail("plan", e) }` },
            { filename: SERVICE, code: `${HEAD}p.catch((error) => logger.error("E", error))` },
            { filename: SERVICE, code: `${HEAD}p.catch(handle)` },
            { filename: SERVICE, code: `${HEAD}p.catch((error) => { throw error })` },
        ],
        invalid: [
            { filename: SERVICE, code: `${HEAD}try { a() } catch {}`, errors: [{ messageId: "empty" }] },
            { filename: SERVICE, code: `${HEAD}try { a() } catch (error) {}`, errors: [{ messageId: "empty" }] },
            { filename: SERVICE, code: `${HEAD}try { a() } catch (error) { return null }`, errors: [{ messageId: "swallowed" }] },
            // reading only `error.message` drops the cause
            { filename: SERVICE, code: `${HEAD}try { a() } catch (error) { return { message: (error as Error).message } }`, errors: [{ messageId: "swallowed" }] },
            // console is not a Logger
            { filename: SERVICE, code: `${HEAD}try { a() } catch (error) { console.error(error) }`, errors: [{ messageId: "swallowed" }] },
            // a receiver NAMED logger that is not the Logger port does not count: the type decides
            { filename: SERVICE, code: `${HEAD}const log = other\ntry { a() } catch (error) { log.error("x") }`, errors: [{ messageId: "swallowed" }] },
            // a throw inside a nested function does not account for the outer failure
            { filename: SERVICE, code: `${HEAD}try { a() } catch (error) { const f = () => { throw error }; return false }`, errors: [{ messageId: "swallowed" }] },
            { filename: SERVICE, code: `${HEAD}p.catch(() => {})`, errors: [{ messageId: "empty" }] },
            { filename: SERVICE, code: `${HEAD}p.catch(() => null)`, errors: [{ messageId: "swallowed" }] },
            // a spec is not exempt
            { filename: at("src/modules/domain/plan/plan.service.spec.ts"), code: `${HEAD}try { a() } catch {}`, errors: [{ messageId: "empty" }] },
        ],
    })
})

const ERR_HEAD = 'import { DomainError } from "@modules/platform/errors"\nenum PlanErrorCode { X = "PLAN_X" }\n'

const THROW_HEAD = `${ERR_HEAD}class PlanError extends DomainError<PlanErrorCode> {}\n`

test("a thrown value's type derives from DomainError", () => {
    tester.run("throw-domain-error", throwDomainError, {
        valid: [
            { filename: SERVICE, code: `${THROW_HEAD}function f() { throw new PlanError({ code: PlanErrorCode.X }) }` },
            // a rethrow of the caught value
            { filename: SERVICE, code: "declare function a(): void\ntry { a() } catch (error) { throw error }" },
            { filename: SERVICE, code: "declare const p: Promise<void>\np.catch((error) => { throw error })" },
            // the rejection handler of .then(onFulfilled, onRejected) rethrows what it caught, as a .catch handler does
            { filename: SERVICE, code: "declare const p: Promise<void>\np.then(() => undefined, (cause: unknown) => { throw cause })" },
            // a union of domain errors
            { filename: SERVICE, code: `${THROW_HEAD}class Other extends DomainError<PlanErrorCode> {}\nfunction f(x: boolean) { throw x ? new PlanError({ code: PlanErrorCode.X }) : new Other({ code: PlanErrorCode.X }) }` },
            // the closed list of framework control-flow signals, which BullMQ reads with instanceof and so cannot be domain errors
            { filename: SERVICE, code: 'import { UnrecoverableError } from "bullmq"\nfunction f() { throw new UnrecoverableError("gone") }' },
            { filename: SERVICE, code: 'import { DelayedError } from "bullmq"\nfunction f() { throw new DelayedError() }' },
            { filename: SERVICE, code: 'import { WaitingChildrenError } from "bullmq"\nfunction f() { throw new WaitingChildrenError() }' },
            // the option replaces the list
            { filename: SERVICE, options: [{ controlFlowSignals: [{ name: "RateLimitError", module: "bullmq" }] }], code: 'import { RateLimitError } from "bullmq"\nfunction f() { throw new RateLimitError() }' },
            // an error of a @starci package derives from the same base, so it passes wherever it is thrown or rejected
            { filename: SERVICE, code: 'import { AuthError } from "@starci/auth"\nfunction f(error: AuthError) { throw error }' },
            { filename: SERVICE, code: 'import { TestWorldError } from "@starci/test-world"\nfunction f(error: TestWorldError) { return Promise.reject(error) }' },
            // a rejection is judged as a throw: only a DomainError rejects
            { filename: SERVICE, code: `${THROW_HEAD}function f() { return Promise.reject(new PlanError({ code: PlanErrorCode.X })) }` },
            { filename: SERVICE, code: `${THROW_HEAD}const g = new Promise<void>((_, reject) => { reject(new PlanError({ code: PlanErrorCode.X })) })` },
            { filename: SERVICE, code: "declare const p: Promise<void>\np.catch((error) => Promise.reject(error))" },
            { filename: SERVICE, code: 'declare function reject(value: unknown): void\nreject("x")' },
        ],
        invalid: [
            { filename: SERVICE, code: 'function f() { throw new Error("x") }', errors: [{ messageId: "bareError" }] },
            { filename: SERVICE, code: 'function f() { throw new TypeError("x") }', errors: [{ messageId: "bareError" }] },
            {
                filename: SERVICE,
                code: 'import { NotFoundException } from "@nestjs/common"\nfunction f() { throw new NotFoundException("x", 404) }',
                errors: [{ messageId: "framework" }],
            },
            { filename: SERVICE, code: 'function f() { throw "boom" }', errors: [{ messageId: "notDomainError" }] },
            // an Error that merely has a code and a params field is not the shared base
            { filename: SERVICE, code: "class Lookalike extends Error { readonly code = 'X'; readonly params = {} }\nfunction f() { throw new Lookalike() }", errors: [{ messageId: "bareError" }] },
            { filename: SERVICE, code: "function f() { throw { code: 1 } }", errors: [{ messageId: "notDomainError" }] },
            { filename: SERVICE, code: 'function f() { return Promise.reject(new Error("x")) }', errors: [{ messageId: "rejectNotDomainError" }] },
            { filename: SERVICE, code: 'function f() { return Promise.reject("x") }', errors: [{ messageId: "rejectNotDomainError" }] },
            { filename: SERVICE, code: "function f() { return Promise.reject() }", errors: [{ messageId: "rejectNotDomainError" }] },
            { filename: SERVICE, code: "declare const rest: unknown[]\nfunction f() { return Promise.reject(...rest) }", errors: [{ messageId: "rejectNotDomainError" }] },
            { filename: SERVICE, code: "declare const e: unknown\nfunction f() { return Promise.reject(e) }", errors: [{ messageId: "rejectNotDomainError" }] },
            { filename: SERVICE, code: 'const g = new Promise<void>((_, reject) => { reject(new Error("x")) })', errors: [{ messageId: "rejectNotDomainError" }] },
            { filename: SERVICE, code: 'const g = new Promise<void>((resolve, fail) => { fail("x") })', errors: [{ messageId: "rejectNotDomainError" }] },
            // a signal off the list, and a listed one under the other list
            { filename: SERVICE, code: 'import { RateLimitError } from "bullmq"\nfunction f() { throw new RateLimitError() }', errors: [{ messageId: "bareError" }] },
            { filename: SERVICE, options: [{ controlFlowSignals: [{ name: "RateLimitError", module: "bullmq" }] }], code: 'import { UnrecoverableError } from "bullmq"\nfunction f() { throw new UnrecoverableError("x") }', errors: [{ messageId: "bareError" }] },
            // a signal is thrown, never rejected, and a helper that rejects its parameter is the dodge of both rules
            { filename: SERVICE, code: 'import { UnrecoverableError } from "bullmq"\nasync function f() { return Promise.reject(new UnrecoverableError("x")) }', errors: [{ messageId: "rejectNotDomainError" }] },
            { filename: SERVICE, code: "function rejectionOf(reason: unknown): Promise<never> { return Promise.reject(reason) }", errors: [{ messageId: "rejectNotDomainError" }] },
            { filename: SERVICE, code: "const rejectionOf = (reason: unknown): Promise<never> => Promise.reject(reason)", errors: [{ messageId: "rejectNotDomainError" }] },
            // the fulfilment handler of .then caught nothing: what it throws is judged
            { filename: SERVICE, code: "declare const p: Promise<unknown>\np.then((value: unknown) => { throw value }, () => undefined)", errors: [{ messageId: "notDomainError" }] },
            // a thrown local value not caught here
            { filename: SERVICE, code: "declare const e: unknown\nfunction f() { throw e }", errors: [{ messageId: "notDomainError" }] },
            // a spec is not exempt
            { filename: at("src/modules/domain/plan/plan.service.spec.ts"), code: 'function f() { throw new Error("x") }', errors: [{ messageId: "bareError" }] },
            // a domain owner throwing a platform error outward
            {
                filename: SERVICE,
                code: 'import { ConfigError, ConfigErrorCode } from "@modules/platform/config/errors/config.error"\nfunction f() { throw new ConfigError({ code: ConfigErrorCode.KeyMissing }) }',
                errors: [{ messageId: "platformThrown" }],
            },
        ],
    })
})

test("the refusal in an answer of the nivoos SDK is thrown on as it is; any other `error` is judged", () => {
    const head = 'import type { Reach, ReadState } from "@starci/nivoos-sdk"\ndeclare const reach: Reach\ndeclare const state: ReadState\nclass Room { readonly name = "" }\n'
    const own = "interface Reach { call(key: string): { readonly result: unknown; readonly error: null } | { readonly result: null; readonly error: { readonly code: string } } }\ndeclare const reach: Reach\n"
    const bare = [{ messageId: "bareError" }]
    const other = [{ messageId: "notDomainError" }]
    tester.run("throw-domain-error", throwDomainError, {
        valid: [
            { filename: SERVICE, code: `${head}function f() { const { result, error } = reach.call("room.hold", {}); if (error) throw error; return result }` },
            { filename: SERVICE, code: `${head}function f() { const { error: refused } = reach.call("room.hold", {}); if (refused) throw refused }` },
            { filename: SERVICE, code: `${head}function f() { const written = reach.objects(Room).create({ name: "a" }); if (written.error) throw written.error }` },
            // the SDK's own cell: the answer is declared by the package the file stands in
            { filename: at("packages/nivoos-sdk/src/round/hold-room.cell.ts"), code: `${own}export const f = () => { const { error } = reach.call("room.hold"); if (error) throw error }` },
        ],
        invalid: [
            // the same shape declared by nobody's SDK
            { filename: at("packages/shop-sdk/src/round/hold-room.cell.ts"), code: `${own}export const f = () => { const { error } = reach.call("room.hold"); if (error) throw error }`, errors: other },
            // an `error` of the SDK that is no answer
            { filename: SERVICE, code: `${head}function f() { if (state.error) throw state.error }`, errors: bare },
            { filename: SERVICE, code: `${head}function f() { const { result } = reach.call("room.hold", {}); throw result }`, errors: other },
            { filename: SERVICE, code: `${head}function f() { const { error } = reach.call("room.hold", {}); if (error) throw new Error(error.code) }`, errors: bare },
            { filename: SERVICE, code: `${head}function f() { let { error } = reach.call("room.hold", {}); if (error) throw error }`, errors: other },
            { filename: SERVICE, code: `${head}async function f() { const { error } = reach.call("room.hold", {}); return Promise.reject(error) }`, errors: [{ messageId: "rejectNotDomainError" }] },
        ],
    })
})

test("a throw that escapes a catch rethrows the caught value or carries it as cause (`be-error-cause-dropped`, contexts/code/be.md)", () => {
    const DECLS = `declare class PlanError extends Error { constructor(input: { code: string; cause?: unknown }) }
declare function a(): void
declare function wrap(e: unknown): Error
declare const p: Promise<void>
declare const READY: Error
`
    tester.run("replacement-throw-carries-cause", replacementThrowCarriesCause, {
        valid: [
            // a rethrow of the same caught value
            { filename: SERVICE, code: `${DECLS}try { a() } catch (error) { throw error }` },
            // the replacement carries the exact caught value as cause
            { filename: SERVICE, code: `${DECLS}try { a() } catch (error) { throw new PlanError({ code: "PLAN_FAILED", cause: error }) }` },
            { filename: SERVICE, code: `${DECLS}try { a() } catch (cause) { throw new PlanError({ code: "PLAN_FAILED", cause }) }` },
            // a const alias built from the caught value carries it
            { filename: SERVICE, code: `${DECLS}try { a() } catch (error) { const failure = new PlanError({ code: "PLAN_FAILED", cause: error }); throw failure }` },
            // a call handed the caught value may keep it; the rule never guesses it does not
            { filename: SERVICE, code: `${DECLS}try { a() } catch (error) { throw wrap(error) }` },
            // a branch maps a known failure and rethrows the rest
            { filename: SERVICE, code: `${DECLS}try { a() } catch (error) { if (error instanceof PlanError) throw new PlanError({ code: "PLAN_AGAIN", cause: error }); throw error }` },
            // a throw inside a nested function belongs to that function, a nested handler judges its own throws
            { filename: SERVICE, code: `${DECLS}try { a() } catch (error) { const f = () => { throw READY }; throw error }` },
            { filename: SERVICE, code: `${DECLS}try { a() } catch (error) { try { a() } catch (again) { throw again } throw error }` },
            // a catch with no throw is catch-must-account's question, not this rule's
            { filename: SERVICE, code: `${DECLS}try { a() } catch (error) { return null }` },
            { filename: SERVICE, code: `${DECLS}p.catch((error) => { throw new PlanError({ code: "PLAN_FAILED", cause: error }) })` },
        ],
        invalid: [
            { filename: SERVICE, code: `${DECLS}try { a() } catch (error) { throw new PlanError({ code: "PLAN_FAILED" }) }`, errors: [{ messageId: "dropped" }] },
            // reading only the message drops the cause
            { filename: SERVICE, code: `${DECLS}try { a() } catch (error) { throw new PlanError({ code: (error as Error).message }) }`, errors: [{ messageId: "dropped" }] },
            { filename: SERVICE, code: `${DECLS}try { a() } catch (error) { throw READY }`, errors: [{ messageId: "dropped" }] },
            { filename: SERVICE, code: `${DECLS}try { a() } catch { throw new PlanError({ code: "PLAN_FAILED" }) }`, errors: [{ messageId: "unbound" }] },
            // a throw in the finalizer of a nested try still escapes the outer catch
            { filename: SERVICE, code: `${DECLS}try { a() } catch (error) { try { a() } finally { throw new PlanError({ code: "PLAN_FAILED" }) } }`, errors: [{ messageId: "dropped" }] },
            { filename: SERVICE, code: `${DECLS}p.catch((error) => { throw new PlanError({ code: "PLAN_FAILED" }) })`, errors: [{ messageId: "dropped" }] },
            { filename: SERVICE, code: `${DECLS}p.catch(() => { throw new PlanError({ code: "PLAN_FAILED" }) })`, errors: [{ messageId: "unbound" }] },
        ],
    })
})

test("a catch that logs the failure and then throws is a double log, outside the owners that answer failures", () => {
    const ERRORS_FILTER = at("src/modules/platform/errors/errors.service.ts")
    const CQRS_BASE = at("src/modules/platform/cqrs/cqrs.handler.ts")
    const JOBS_BASE = at("src/modules/platform/jobs/jobs.processor.ts")
    tester.run("catch-must-account", catchMustAccount, {
        valid: [
            // throwing alone, carrying the cause, is the business form: the base or the filter logs it once
            { filename: SERVICE, code: `${HEAD}try { a() } catch (error) { throw new Error("x", { cause: error }) }` },
            // logging without throwing handles the failure where it is caught
            { filename: SERVICE, code: `${HEAD}try { a() } catch (error) { logger.warn("E", { error }) }` },
            // a throw in a nested function is not one the catch lets escape
            { filename: SERVICE, code: `${HEAD}try { a() } catch (error) { logger.error("E", error); const f = () => { throw error }; f }` },
            // the handler bases and the global filter log once and rethrow
            { filename: CQRS_BASE, code: `${HEAD}try { a() } catch (error) { logger.error("E", error); throw error }` },
            { filename: JOBS_BASE, code: `${HEAD}try { a() } catch (error) { logger.error("E", error); throw error }` },
            { filename: ERRORS_FILTER, code: `${HEAD}try { a() } catch (error) { logger.error("E", error); throw error }` },
        ],
        invalid: [
            { filename: SERVICE, code: `${HEAD}try { a() } catch (error) { logger.error("E", error); throw error }`, errors: [{ messageId: "loggedAndThrown" }] },
            { filename: SERVICE, code: `${HEAD}try { a() } catch (error) { renamed.warn("E"); throw new Error("x", { cause: error }) }`, errors: [{ messageId: "loggedAndThrown" }] },
            { filename: SERVICE, code: `${HEAD}p.catch((error) => { logger.error("E", error); throw error })`, errors: [{ messageId: "loggedAndThrown" }] },
        ],
    })
})

test("the rejection handler of an axios interceptor hands on what it caught, by the declaration of `use` and not by its name", (t) => {
    // a repository of its own: `axios` as the package declares its interceptors, and a library that hands its own axios out
    const root = realpathSync(mkdtempSync(join(tmpdir(), "starci-axios-handler-")))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    const files = {
        "tsconfig.json": JSON.stringify({ compilerOptions: { target: "ES2022", module: "esnext", moduleResolution: "bundler", strict: true, noEmit: true, types: [] }, include: ["anchor.ts"] }),
        "anchor.ts": "export {}\n",
        "node_modules/axios/package.json": JSON.stringify({ name: "axios", version: "0.0.0-fixture", types: "index.d.ts" }),
        "node_modules/axios/index.d.ts": `type Use<V> = (onFulfilled?: ((value: V) => V | Promise<V>) | null, onRejected?: ((error: any) => any) | null) => number
export interface AxiosInterceptorManager<V> { use: Use<V>; eject(id: number): void }
export interface AxiosStatic { interceptors: { request: AxiosInterceptorManager<object>; response: AxiosInterceptorManager<object> } }
declare const axios: AxiosStatic
export default axios
`,
        "node_modules/letters-client/package.json": JSON.stringify({ name: "letters-client", version: "0.0.0-fixture", types: "index.d.ts" }),
        "node_modules/letters-client/index.d.ts": 'import letters from "axios"\nexport declare const axios: typeof letters\n',
    }
    for (const [file, text] of Object.entries(files)) {
        mkdirSync(dirname(join(root, file)), { recursive: true })
        writeFileSync(join(root, file), text)
    }
    const CLIENT = join(root, "src/modules/integrations/letters/letters.client.ts")
    const AXIOS = 'import axios from "axios"\n'
    // the hooks of a library's own client, as a port of the app declares them
    const PORT = 'import type { axios } from "letters-client"\ndeclare const responses: Pick<typeof axios.interceptors.response, "use" | "eject">\n'
    const handedOn = [{ messageId: "rejectNotDomainError" }]
    ruleTester({ root, hfs: hfsFromDeclaration(appDeclaration("be", BE_DECLARATION), root) }).run("throw-domain-error", throwDomainError, {
        valid: [
            { filename: CLIENT, code: `${AXIOS}axios.interceptors.response.use((answer) => answer, (error: unknown) => Promise.reject(error))` },
            { filename: CLIENT, code: `${AXIOS}axios.interceptors.request.use(null, (error: unknown) => { throw error })` },
            { filename: CLIENT, code: `${PORT}export const hook = responses.use((answer) => answer, (error: unknown) => { return Promise.reject(error) })` },
        ],
        invalid: [
            // what the handler makes itself is judged as anywhere
            { filename: CLIENT, code: `${AXIOS}axios.interceptors.response.use((answer) => answer, () => Promise.reject(new Error("x")))`, errors: handedOn },
            { filename: CLIENT, code: `${AXIOS}axios.interceptors.response.use((answer) => answer, (error: { response: unknown }) => Promise.reject(error.response))`, errors: handedOn },
            // the fulfilment handler caught nothing
            { filename: CLIENT, code: `${AXIOS}axios.interceptors.response.use((answer) => { throw answer }, null)`, errors: [{ messageId: "notDomainError" }] },
            // a `use` of the app's own, and a handler outside the call, are no handler of axios
            { filename: CLIENT, code: "declare const chain: { use(done: unknown, failed: (error: unknown) => unknown): void }\nchain.use(null, (error: unknown) => Promise.reject(error))", errors: handedOn },
            { filename: CLIENT, code: `${AXIOS}const failed = (error: unknown) => Promise.reject(error)\naxios.interceptors.response.use(null, failed)`, errors: handedOn },
        ],
    })
})
