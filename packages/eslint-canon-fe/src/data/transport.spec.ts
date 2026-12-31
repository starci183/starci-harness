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
import { clientFetchHasSignal, noHandTypedWire, rules } from "./transport.ts"
import { at, plainTester } from "../../fixtures/tester.ts"

// Rules that read the slot of the file (fetch-only-in-api-client, ...) run under the fixture repository: two apps and the
// shared packages, so `at("apps/web/...")` is an app file and `at("packages/shop-api/...")` the shared api package.
const slots = plainTester()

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

test("contexts/code/fe.md: every fetch of the API layer carries an abort signal", () => {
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

test("contexts/code/fe.md: a response body is narrowed from unknown or typed by a generated type, and a GraphQL document lives in the API layer", () => {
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
