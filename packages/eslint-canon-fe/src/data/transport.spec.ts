/**
 * Twin tests for the transport rules (HFS `fe-transport-owner`, `fe-http-status-collapse`, `fe-wire-generated`).
 *
 *   node --test src/data/transport.spec.ts
 *
 * The cases that earn their place are the collapse shapes: `null`, an empty array and a bare throw
 * all say "something failed" and nothing else, and each looks like defensive code when read alone.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { RuleTester } from "eslint"
import tsParser from "@typescript-eslint/parser"
import {
  clientFetchHasSignal,
  clientMapsAuthToRefused,
  noHandTypedWire,
  noFailureCollapse,
  noSharedTransportState,
  oneOutcomeUnion,
  outcomeKindsExhaustive,
  rules,
} from "./transport.ts"
import { WEB_FE_DECLARATION, at, slotTester, typedTester, canonTester } from "../../fixtures/typed/tester.ts"

// Rules that read the slot of the file (fetch-only-in-api-client, ...) run under the fixture repository: two apps and the
// shared packages, so `at("apps/web/...")` is an app file and `at("packages/shop-api/...")` the shared api package.
const slots = slotTester()
const typed = typedTester()
const typedWeb = typedTester({ declaration: WEB_FE_DECLARATION })

const tester = canonTester(new RuleTester({
  languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module" },
}))

// The transport owner: the Apollo clients folder (fe.transport.client / fe.package.api.client).
const CLIENT = at("apps/web/src/modules/api/graphql/clients/links/http.ts")
const PKG_CLIENT = at("packages/shop-api/src/graphql/clients/links/http.ts")
// Other files of the API layer: an operation, a REST call, and a file of the shared api package.
const OPERATION = at("apps/web/src/modules/api/graphql/queries/query-project.ts")
const REST = at("apps/web/src/modules/api/rest/upload/presign.ts")
const PKG_TRANSPORT = at("packages/shop-api/src/transport.ts")
const GENERATED = at("apps/web/src/modules/api/graphql/__generated__/types.ts")
// Outside the API layer.
const HOOK = at("apps/web/src/hooks/project/useProject.ts")
const SWR_HOOK = at("apps/web/src/hooks/swr/api/graphql/queries/useQueryProjectSwr.ts")

test("every rule this law declares is a rule", () => {
  for (const [name, rule] of Object.entries(rules)) assert.ok(rule?.meta && rule.create, `${name} is not a rule`)
})

test("contexts/code/fe/transport/graphql-operation.yaml: every fetch of the API layer carries an abort signal", () => {
  assert.doesNotThrow(() => slots.run("client-fetch-has-signal", clientFetchHasSignal, {
    valid: [
      { filename: CLIENT, code: "fetch(url, { method: \"GET\", signal: AbortSignal.timeout(8000) })" },
      { filename: PKG_CLIENT, code: "fetch(url, { method: \"GET\", signal: AbortSignal.timeout(8000) })" },
      { filename: CLIENT, code: "globalThis.fetch(url, { signal })" },
      { filename: CLIENT, code: "const init = { signal: controller.signal }; fetch(url, { ...init, ...{ method: 'GET' } })" },
      { filename: CLIENT, code: "fetch(url, { ...{ signal: undefined }, ['signal']: controller.signal })" },
      // the custom fetch handed to the Apollo http link forwards the init it receives
      { filename: CLIENT, code: "export const http = new HttpLink({ uri, fetch: (input, init) => fetch(input, { ...init }) })" },
      { filename: CLIENT, code: "fetch(url, init)" },
      // outside the API layer the transport rule judges the fetch itself
      { filename: HOOK, code: "fetch(url)" },
      // a binding of the file's own is not the global
      { filename: CLIENT, code: "import { fetch } from \"./transport\"\nfetch(url)" },
    ],
    invalid: [
      { filename: CLIENT, code: "fetch(url)", errors: [{ messageId: "signal" }] },
      { filename: CLIENT, code: "fetch(url, { signal: undefined })", errors: [{ messageId: "signal" }] },
      { filename: CLIENT, code: "const signal = void 0; fetch(url, { ...init, signal })", errors: [{ messageId: "signal" }] },
      { filename: CLIENT, code: "const init = { signal: null }; globalThis.fetch(url, init)", errors: [{ messageId: "signal" }] },
      { filename: CLIENT, code: "fetch(url, { signal, ...{ signal: undefined } })", errors: [{ messageId: "signal" }] },
      { filename: CLIENT, code: "fetch(url, { method: \"POST\" })", errors: [{ messageId: "signal" }] },
      { filename: CLIENT, code: "globalThis.fetch(url, { method: \"POST\" })", errors: [{ messageId: "signal" }] },
      { filename: PKG_CLIENT, code: "fetch(url, { method: \"POST\" })", errors: [{ messageId: "signal" }] },
      { filename: PKG_CLIENT, code: "window.fetch(url)", errors: [{ messageId: "signal" }] },
      // every file of the API layer, not only the clients folder
      { filename: OPERATION, code: "fetch(url)", errors: [{ messageId: "signal" }] },
      { filename: REST, code: "fetch(url, { method: \"PUT\", body })", errors: [{ messageId: "signal" }] },
      { filename: PKG_TRANSPORT, code: "fetch(url)", errors: [{ messageId: "signal" }] },
    ],
  }))
})

test("no module-level mutable state in the API layer", () => {
  assert.doesNotThrow(() => slots.run("no-shared-transport-state", noSharedTransportState, {
    valid: [
      { filename: CLIENT, code: "const TIMEOUT = 8000\nexport const t = TIMEOUT" },
      { filename: CLIENT, code: "export const f = () => { let n = 0; return n }" },
      { filename: PKG_CLIENT, code: "export const f = () => { let n = 0; return n }" },
      { filename: HOOK, code: "let token = null" },
      { filename: at("packages/shop-ui/src/leaves/Menu/component.tsx"), code: "let count = 0" },
      // the generated wire types are data
      { filename: GENERATED, code: "let x = 1" },
      { filename: at("apps/web/src/modules/api/graphql/__generated__/graphql.ts"), code: "let x = 1" },
      // a folder named api below another module is not the API layer
      { filename: at("apps/web/src/modules/config/api/state.ts"), code: "let x = 1" },
    ],
    invalid: [
      { filename: at("apps/web/src/modules/api/graphql/queries/types/state.ts"), code: "let x = 1", errors: [{ messageId: "shared" }] },
      { filename: CLIENT, code: "let token = null", errors: [{ messageId: "shared" }] },
      { filename: at("apps/web/src/modules/api/graphql/clients/links/refresh-token/client.ts"), code: "let refreshing = null", errors: [{ messageId: "shared" }] },
      { filename: OPERATION, code: "export let locale = \"vi\"", errors: [{ messageId: "shared" }] },
      { filename: REST, code: "let token = null", errors: [{ messageId: "shared" }] },
      { filename: CLIENT, code: "var cache = {}", errors: [{ messageId: "shared" }] },
      { filename: PKG_CLIENT, code: "let token = null", errors: [{ messageId: "shared" }] },
      { filename: PKG_TRANSPORT, code: "let token = null", errors: [{ messageId: "shared" }] },
      { filename: at("packages/shop-api/src/graphql/types.ts"), code: "export let last = null", errors: [{ messageId: "shared" }] },
    ],
  }))
})

const REFUSED_BRANCH = (test: string): string => `export const get = async (u: string) => {\n  const res = await fetch(u, { signal })\n  if (${test}) return { ok: false, kind: "refused" }\n  return { ok: true }\n}`

test("contexts/code/fe/error/kept.yaml: the client maps a 401 and a 403 status to refused", () => {
  assert.doesNotThrow(() => typed.run("client-maps-auth-to-refused", clientMapsAuthToRefused, {
    valid: [
      { filename: CLIENT, code: REFUSED_BRANCH("res.status === 401 || res.status === 403") },
      { filename: CLIENT, code: REFUSED_BRANCH("res.status == 403 || res.status == 401") },
      { filename: PKG_CLIENT, code: REFUSED_BRANCH("res.status === 401 || res.status === 403") },
      { filename: CLIENT, code: REFUSED_BRANCH("[401, 403].includes(res.status)") },
      { filename: CLIENT, code: "const AUTH = [401, 403] as const\n" + REFUSED_BRANCH("AUTH.includes(res.status)") },
      { filename: CLIENT, code: REFUSED_BRANCH("new Set([401, 403]).has(res.status)") },
      // two branches, one status each
      {
        filename: CLIENT,
        code: "export const get = async (u: string) => {\n  const res = await fetch(u, { signal })\n  if (res.status === 401) return { ok: false, kind: \"refused\" as const }\n  if (res.status === 403) return { ok: false, kind: \"refused\" as const }\n  return { ok: true }\n}",
      },
      // a switch with both cases
      {
        filename: CLIENT,
        code: "export const get = async (u: string) => {\n  const res = await fetch(u, { signal })\n  switch (res.status) {\n    case 401:\n    case 403:\n      return { ok: false, kind: \"refused\" }\n    default:\n      return { ok: true }\n  }\n}",
      },
      // a conditional expression, and a status read into a local
      { filename: CLIENT, code: "export const get = async (u: string) => {\n  const res = await fetch(u, { signal })\n  return res.status === 401 || res.status === 403 ? { ok: false, kind: \"refused\" } : { ok: true }\n}" },
      { filename: CLIENT, code: "export const get = async (u: string) => {\n  const res = await fetch(u, { signal })\n  const { status } = res\n  if (status === 401 || status === 403) return { ok: false, kind: \"refused\" }\n  return { ok: true }\n}" },
      { filename: CLIENT, code: "export const get = async (u: string) => {\n  const res = await fetch(u, { signal })\n  const code = res.status\n  if (code === 401 || code === 403) return { ok: false, kind: \"refused\" }\n  return { ok: true }\n}" },
      // the Outcome constructor named by its kind: `failed("refused", { status, code })`
      { filename: CLIENT, code: "export const get = async (u: string) => {\n  const res = await fetch(u, { signal })\n  if (res.status === 401 || res.status === 403) return failed(\"refused\", { status: res.status })\n  return { ok: true }\n}" },
      // the branch sits in a helper whose parameter every call fills with the response status (a failureForResponse helper)
      { filename: CLIENT, code: "const failureFor = (status: number) => {\n  if (status === 401 || status === 403) return failed(\"refused\", { status })\n  return failed(\"unavailable\", { status })\n}\nexport const get = async (u: string) => {\n  const res = await fetch(u, { signal })\n  if (!res.ok) return failureFor(res.status)\n  return { ok: true }\n}" },
      // a module with no fetch owes no mapping, and a file outside the clients folder is not judged
      { filename: CLIENT, code: "export const x = 1" },
      { filename: HOOK, code: "fetch(u)" },
      { filename: PKG_TRANSPORT, code: "fetch(u)" },
    ],
    invalid: [
      { filename: CLIENT, code: "const r = await fetch(u, { signal })", errors: [{ messageId: "refused" }] },
      { filename: PKG_CLIENT, code: "const r = await fetch(u, { signal })", errors: [{ messageId: "refused" }] },
      // a helper whose parameter is never filled with the response status is not the status branch
      { filename: CLIENT, code: "const failureFor = (status: number) => {\n  if (status === 401 || status === 403) return failed(\"refused\", { status })\n  return failed(\"unavailable\", { status })\n}\nexport const get = async (u: string) => {\n  const res = await fetch(u, { signal })\n  if (!res.ok) return failureFor(500)\n  return { ok: true }\n}", errors: [{ messageId: "refused" }] },
      // the three literals lying in the file are not a branch
      { filename: CLIENT, code: "const r = await fetch(u, { signal })\nexport const AUTH = [401, 403]\nexport const KIND = \"refused\"", errors: [{ messageId: "refused" }] },
      { filename: CLIENT, code: REFUSED_BRANCH("res.status === 401"), errors: [{ messageId: "refused" }] },
      { filename: CLIENT, code: REFUSED_BRANCH("res.status === 403"), errors: [{ messageId: "refused" }] },
      // a status branch that leads somewhere else
      {
        filename: CLIENT,
        code: "export const get = async (u: string) => {\n  const res = await fetch(u, { signal })\n  if (res.status === 401 || res.status === 403) return { ok: false, kind: \"unavailable\" }\n  return { ok: true }\n}",
        errors: [{ messageId: "refused" }],
      },
      {
        filename: CLIENT,
        code: "export const get = async (u: string) => {\n  const res = await fetch(u, { signal })\n  if (res.status === 401) return { ok: false, kind: \"refused\" }\n  if (res.status === 403) return { ok: false, kind: \"forbidden\" }\n  return { ok: true }\n}",
        errors: [{ messageId: "refused" }],
      },
      // the comparison is not of the response's status
      {
        filename: CLIENT,
        code: "export const get = async (u: string) => {\n  const res = await fetch(u, { signal })\n  const job = { status: 401 }\n  if (job.status === 401 || job.status === 403) return { ok: false, kind: \"refused\" }\n  return res\n}",
        errors: [{ messageId: "refused" }],
      },
      // a switch that gives the two cases different outcomes
      {
        filename: CLIENT,
        code: "export const get = async (u: string) => {\n  const res = await fetch(u, { signal })\n  switch (res.status) {\n    case 401:\n      return { ok: false, kind: \"refused\" }\n    case 403:\n      return { ok: false, kind: \"invalid\" }\n    default:\n      return { ok: true }\n  }\n}",
        errors: [{ messageId: "refused" }],
      },
      // a mapping delegated to another file is invisible here
      {
        filename: CLIENT,
        code: "import { failureKindOfStatus } from \"./outcome\"\nexport const get = async (u: string) => {\n  const res = await fetch(u, { signal })\n  return { ok: false, kind: failureKindOfStatus(res.status) }\n}",
        errors: [{ messageId: "refused" }],
      },
    ],
  }))
})

test("contexts/code/fe/error/kept.yaml: a failure (HTTP response or Outcome) is not one branch and not null", () => {
  assert.doesNotThrow(() => tester.run("no-failure-collapse", noFailureCollapse, {
    valid: [
      { filename: CLIENT, code: "if (!res.ok) return toOutcome(res)" },
      { filename: CLIENT, code: "if (!res.ok) { return { kind: mapStatus(res.status) } }" },
      { filename: CLIENT, code: "if (res.status === 401) return { kind: \"refused\" }" },
      { filename: CLIENT, code: "if (!res.ok) throw new HttpError(res.status)" },
      { filename: CLIENT, code: "const x = res.ok ? await res.json() : toOutcome(res)" },
      // an unrelated null return is not a status collapse
      { filename: HOOK, code: "if (!user) return null" },
      // UI code consuming an Outcome keeps the reason: it branches on the reason code it read
      { filename: HOOK, code: "if (!result.ok) return messageFor(result.reason)" },
    ],
    invalid: [
      { filename: CLIENT, code: "if (!res.ok) return null", errors: [{ messageId: "empty" }] },
      { filename: CLIENT, code: "if (!response.ok) { return undefined }", errors: [{ messageId: "empty" }] },
      { filename: CLIENT, code: "if (!res.ok) { return [] }", errors: [{ messageId: "empty" }] },
      { filename: CLIENT, code: "if (res.ok === false) return", errors: [{ messageId: "empty" }] },
      { filename: CLIENT, code: "if (res.status !== 200) return null", errors: [{ messageId: "empty" }] },
      { filename: CLIENT, code: "if (res.status === 404) return null", errors: [{ messageId: "empty" }] },
      { filename: CLIENT, code: "const x = res.ok ? await res.json() : null", errors: [{ messageId: "empty" }] },
      { filename: CLIENT, code: "if (!res.ok) throw new Error(\"failed\")", errors: [{ messageId: "collapse" }] },
      { filename: CLIENT, code: "if (!res.ok) return { kind: \"unavailable\" }", errors: [{ messageId: "collapse" }] },
      { filename: CLIENT, code: "const o = { reason: res.statusText }", errors: [{ messageId: "raw" }] },
      { filename: CLIENT, code: "const o = { message: await res.text() }", errors: [{ messageId: "raw" }] },
      // UI code consuming an Outcome: the failure collapses into null and the reason is lost
      { filename: HOOK, code: "if (!result.ok) return null", errors: [{ messageId: "empty" }] },
    ],
  }))
})

test("contexts/code/fe/transport/wire-types.yaml: a response body is narrowed from unknown or typed by a generated type, and a GraphQL document lives in the API layer", () => {
  assert.doesNotThrow(() => slots.run("no-hand-typed-wire", noHandTypedWire, {
    valid: [
      { filename: OPERATION, code: "import type { ProjectQuery } from \"../__generated__/graphql\"\nconst x: ProjectQuery = y" },
      { filename: OPERATION, code: "const q = loadDocument(\"project.graphql\")" },
      // hand-declared shapes are not the rule's business: only a value read from a response and typed by hand is
      { filename: GENERATED, code: "export interface ProjectResponse { id: string }" },
      { filename: HOOK, code: "export interface ProjectResponse { id: string }" },
      { filename: OPERATION, code: "export interface ProjectResponse { id: string }" },
      { filename: CLIENT, code: "export type LoginPayload = { email: string }" },
      { filename: OPERATION, code: "const n = value as number" },
      { filename: OPERATION, code: "const label = \"select the query text\"" },
      // seen live: `as unknown` is the sanctioned narrowing entry
      { filename: OPERATION, code: "const body = (await response.json()) as unknown" },
      { filename: OPERATION, code: "const body: unknown = await response.json()" },
      { filename: OPERATION, code: "const body = await res.json()\nconst safe = body as unknown" },
      // a type imported from the generated wire module is not hand-typed
      { filename: OPERATION, code: "import type { ProjectQuery } from \"../__generated__/graphql\"\nconst x = (await res.json()) as ProjectQuery" },
      { filename: OPERATION, code: "import type { ProjectQuery } from \"../__generated__/graphql\"\nconst x: ProjectQuery = await res.json()" },
      { filename: OPERATION, code: "import type * as Wire from \"../__generated__/graphql\"\nconst x = (await res.json()) as Wire.ProjectQuery" },
      { filename: OPERATION, code: "const x = (await res.json()) as const" },
      // one file per operation: its document is written in the operation file (and the refresh-token mutation of the clients folder)
      { filename: OPERATION, code: "export const QUERY_PROJECT = gql`query Project($request: ProjectRequest!) { project(request: $request) { success message data { id } } }`" },
      { filename: at("apps/web/src/modules/api/graphql/mutations/mutation-enroll.ts"), code: "const document = `mutation Enroll { enroll { success } }`" },
      { filename: at("apps/web/src/modules/api/graphql/clients/links/refresh-token/mutation.ts"), code: "export const REFRESH = gql`mutation Refresh { refresh { success } }`" },
      { filename: at("packages/shop-api/src/graphql/queries/query-project.ts"), code: "export const QUERY_PROJECT = \"query Project { project { id } }\"" },
      // a cast of something that is not a response read is `no-type-assertion`'s business
      { filename: OPERATION, code: "const x = y as GraphqlResult<Project>" },
      { filename: OPERATION, code: "const body = JSON.parse(text)\nconst x = body as Project" },
    ],
    invalid: [
      { filename: OPERATION, code: "const x = (await res.json()) as Project", errors: [{ messageId: "cast" }] },
      { filename: OPERATION, code: "const x = <Project>await res.json()", errors: [{ messageId: "cast" }] },
      { filename: OPERATION, code: "const x = (await response.json()) as Record<string, string>", errors: [{ messageId: "cast" }] },
      { filename: OPERATION, code: "const x: Project = await res.json()", errors: [{ messageId: "cast" }] },
      { filename: OPERATION, code: "const body = await res.json()\nconst x = body as Project", errors: [{ messageId: "cast" }] },
      // a type of the same name imported from anywhere but the generated module is a hand-typed wire
      { filename: OPERATION, code: "import type { Project } from \"./types\"\nconst x = (await res.json()) as Project", errors: [{ messageId: "cast" }] },
      // a GraphQL document outside the API layer: in a hook, a component, the auth client
      { filename: HOOK, code: "const q = gql`query Project { project { id } }`", errors: [{ messageId: "document" }] },
      { filename: SWR_HOOK, code: "const q = `query Project { project { id } }`", errors: [{ messageId: "document" }] },
      { filename: at("apps/web/src/components/blocks/project/ProjectCard/index.tsx"), code: "const q = \"mutation Save { save { id } }\"", errors: [{ messageId: "document" }] },
      { filename: at("apps/web/src/modules/auth/index.ts"), code: "const q = graphql`mutation SignIn { signIn { token } }`", errors: [{ messageId: "document" }] },
    ],
  }))
})

test("contexts/code/fe/error/kept.yaml: a switch over an Outcome names every kind", () => {
  assert.doesNotThrow(() => tester.run("outcome-kinds-exhaustive", outcomeKindsExhaustive, {
    valid: [
      {
        filename: HOOK,
        code: "switch (outcome.kind) { case 'ok': return a; case 'refused': return b; case 'invalid': return c; case 'not-found': return d; case 'unavailable': return e }",
      },
      // a switch over some other discriminant is not an Outcome
      { filename: HOOK, code: "switch (shape.kind) { case 'circle': return 1; case 'square': return 2 }" },
      { filename: HOOK, code: "switch (state) { case 'ok': return 1 }" },
    ],
    invalid: [
      {
        filename: HOOK,
        code: "switch (outcome.kind) { case 'ok': return a; default: return b }",
        errors: [{ messageId: "missing" }],
      },
      {
        filename: HOOK,
        code: "switch (outcome.kind) { case 'ok': return a; case 'unavailable': return e }",
        errors: [{ messageId: "missing" }],
      },
      {
        filename: HOOK,
        code: "switch (result.outcome.kind) { case 'ok': return a; case 'refused': return b; case 'invalid': return c; case 'not-found': return d }",
        errors: [{ messageId: "missing" }],
      },
    ],
  }))
})

test("contexts/code/fe/error/outcome.yaml: a result union is declared once, in the outcome slot", () => {
  const API_OUTCOME = at("apps/web/src/modules/api/graphql/types.ts")
  const PKG_OUTCOME = at("packages/shop-api/src/graphql/types.ts")
  const UNION = "export type Result<T> = { success: true; data: T } | { success: false; error: string }"
  assert.doesNotThrow(() => typed.run("one-outcome-union", oneOutcomeUnion, {
    valid: [
      // the one vocabulary, in its slot (one-app repository and shared package)
      { filename: API_OUTCOME, code: UNION },
      { filename: PKG_OUTCOME, code: UNION },
      { filename: API_OUTCOME, code: "export interface GraphQLResponse<TData = undefined> { success: boolean; message: string; error?: string; data?: TData }" },
      // composing the one vocabulary is not declaring another
      { filename: HOOK, code: "import type { GraphQLResponse } from \"../../modules/api/graphql/types\"\nexport type ProjectRead = GraphQLResponse<{ id: string }>" },
      { filename: HOOK, code: "import type { GraphQLResponse } from \"../../modules/api/graphql/types\"\nexport type Project = NonNullable<GraphQLResponse<{ id: string }>[\"data\"]>" },
      // UI state unions are not result vocabulary: their discriminant is `status`, `state`, `type`
      { filename: HOOK, code: "export type Saving = { status: \"idle\" } | { status: \"saving\" } | { status: \"saved\"; at: number }" },
      { filename: HOOK, code: "export type Step = { state: \"open\" } | { state: \"done\" }" },
      { filename: HOOK, code: "export type Field = { type: \"text\"; value: string } | { type: \"number\"; value: number }" },
      // a `kind` union whose values are not result kinds (tree nodes, menu items)
      { filename: HOOK, code: "export type Node = { kind: \"folder\"; children: string[] } | { kind: \"file\"; size: number }" },
      // a view derived from a response (no `ok` arm) is a screen state
      { filename: HOOK, code: "export type StudyStepView = { kind: \"saved\" } | { kind: \"refused\"; code: string } | { kind: \"not-found\" }" },
      // a `success` or `ok` that is a plain boolean flag on each member is not a true/false discriminant
      { filename: HOOK, code: "export type Flagged = { ok: boolean; a: 1 } | { ok: boolean; b: 2 }" },
      { filename: HOOK, code: "export type Sent = { success: boolean; a: 1 } | { success: boolean; b: 2 }" },
      // not a union of objects, or not a union at all
      { filename: HOOK, code: "export type Mode = \"a\" | \"b\"" },
      { filename: HOOK, code: "export type Maybe = { ok: true } | null" },
      { filename: HOOK, code: "export type Row = { ok: true; a: 1 }" },
      { filename: HOOK, code: "export interface Reply { ok: boolean }" },
    ],
    invalid: [
      { filename: HOOK, code: "export type SignOutOutcome = { ok: true } | { ok: false; kind: \"refused\" }", errors: [{ messageId: "second" }] },
      // the GraphQLResponse vocabulary redeclared as a union outside its home
      { filename: HOOK, code: UNION, errors: [{ messageId: "second" }] },
      { filename: HOOK, code: "type Sent = { success: true } | { success: false; message: string }", errors: [{ messageId: "second" }] },
      // named nothing like a result: the structure decides
      { filename: HOOK, code: "export type Thing<T> = { ok: true; value: T } | { ok: false; reason: string }", errors: [{ messageId: "second" }] },
      { filename: HOOK, code: "type Reply = { ok: true } | { ok: false }", errors: [{ messageId: "second" }] },
      // the discriminant is `kind` in the result vocabulary
      { filename: HOOK, code: "export type Save = { kind: \"ok\"; id: string } | { kind: \"refused\" } | { kind: \"invalid\"; field: string }", errors: [{ messageId: "second" }] },
      { filename: HOOK, code: "export type Read = { kind: \"ok\"; value: string } | { kind: \"unavailable\" } | { kind: \"not-found\" }", errors: [{ messageId: "second" }] },
      // members declared apart and joined: the checker resolves them
      { filename: HOOK, code: "type Won = { ok: true; id: string }\ntype Lost = { ok: false; kind: \"invalid\" }\nexport type Attempt = Won | Lost", errors: [{ messageId: "second" }] },
      // an intersection member is still an object type
      { filename: HOOK, code: "type Base = { at: number }\nexport type Stamped = (Base & { success: true }) | (Base & { success: false })", errors: [{ messageId: "second" }] },
      // in another app and in a package that is not the api package
      { filename: at("apps/admin/src/hooks/project/useProject.ts"), code: "export type Save = { ok: true } | { ok: false }", errors: [{ messageId: "second" }] },
      { filename: at("packages/shop-ui/src/leaves/Menu/index.tsx"), code: "export type Save = { ok: true } | { ok: false }", errors: [{ messageId: "second" }] },
      // another file of the API layer is not the outcome file
      { filename: CLIENT, code: UNION, errors: [{ messageId: "second" }] },
      { filename: PKG_CLIENT, code: UNION, errors: [{ messageId: "second" }] },
      { filename: OPERATION, code: UNION, errors: [{ messageId: "second" }] },
      { filename: at("apps/web/src/modules/api/types.ts"), code: UNION, errors: [{ messageId: "second" }] },
    ],
  }))
})

test("contexts/code/fe/error/outcome.yaml: modules/api/graphql/types.ts is the one home, and modules/db holds no union", () => {
  const UNION = "export type Result<T> = { success: true; data: T } | { success: false; error: string }"
  assert.doesNotThrow(() => typedWeb.run("one-outcome-union", oneOutcomeUnion, {
    valid: [
      { filename: at("apps/web/src/modules/api/graphql/types.ts"), code: UNION },
      { filename: HOOK, code: "import type { GraphQLResponse } from \"../../modules/api/graphql/types\"\nexport type OrdersRead = GraphQLResponse<{ id: string }>" },
    ],
    invalid: [
      { filename: HOOK, code: "export type Save = { ok: true } | { ok: false }", errors: [{ messageId: "second" }] },
      // the removed db owner is no outcome home
      { filename: at("apps/web/src/modules/db/outcome.ts"), code: UNION, errors: [{ messageId: "second" }] },
      // nor is the auth client
      { filename: at("apps/web/src/modules/auth/index.ts"), code: UNION, errors: [{ messageId: "second" }] },
      // a second union beside the home, in another module of the app
      { filename: at("apps/web/src/modules/config/index.ts"), code: UNION, errors: [{ messageId: "second" }] },
    ],
  }))
})
