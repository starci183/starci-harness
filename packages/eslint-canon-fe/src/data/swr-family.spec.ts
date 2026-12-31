// proves: FE_SWR_OUTSIDE_FAMILY
// proves: FE_OP_OUTSIDE_SWR_HOOK
// proves: FE_SUBSCRIPTION_NO_SNAPSHOT
import assert from "node:assert/strict"
import test from "node:test"
import { RuleTester } from "eslint"
import tsParser from "@typescript-eslint/parser"
import { at, canonTester, fixtureHfs, WEB_FE_DECLARATION, type CanonRuleTester } from "../../fixtures/tester.ts"
import { subscriptionRefetchesSnapshot } from "./swr-family.ts"
const WRAPPER = at("apps/web/src/hooks/swr/api/graphql/queries/useQueryOrdersSwr.ts")
const SUBSCRIPTION = at("apps/web/src/hooks/swr/api/sse/subscriptions/useSubscribeOrderStatusSwr.ts")
const OP = "@/modules/api/graphql/queries/query-orders"
const STREAM_OP = "@/modules/api/sse/order-status/stream-order-status"
const tester: CanonRuleTester = canonTester(new RuleTester({
  languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } },
  settings: { starci: { hfs: fixtureHfs(WEB_FE_DECLARATION) } },
}))

const GRAPHQL_STREAM_OP = "@/modules/api/graphql/subscriptions/subscription-order-status"
const subscribeHook = (operation: string, name: string, call: string): string =>
  `import useSWRSubscription from "swr/subscription"; import { ${name} } from "${operation}"; export const useSubscribeOrderStatusSwr = () => useSWRSubscription("order", (key, { next }) => { ${call}; return () => undefined })`

test(`\`fe-swr-outside-family\` FE_SUBSCRIPTION_NO_SNAPSHOT: a subscription hook revalidates its snapshot when the stream opens`, () => {
  assert.doesNotThrow(() => tester.run("subscription-refetches-snapshot", subscriptionRefetchesSnapshot, {
    valid: [
      { filename: SUBSCRIPTION, code: subscribeHook(STREAM_OP, "streamOrderStatus", "void streamOrderStatus({ onOpen: () => void mutate(\"order\"), onPush: (push) => next(null, push) })") },
      { filename: SUBSCRIPTION, code: subscribeHook(GRAPHQL_STREAM_OP, "subscribeOrderStatus", "void subscribeOrderStatus({ onOpen() { void mutate(\"order\") } })") },
      // only the subscription hooks of the SWR family are judged
      { filename: WRAPPER, code: `import { streamOrderStatus } from "${STREAM_OP}"; export const useQueryOrdersSwr = () => streamOrderStatus({})` },
    ],
    invalid: [
      { filename: SUBSCRIPTION, code: subscribeHook(STREAM_OP, "streamOrderStatus", "void streamOrderStatus({ onPush: (push) => next(null, push) })"), errors: [{ messageId: "missing" }] },
      { filename: SUBSCRIPTION, code: subscribeHook(GRAPHQL_STREAM_OP, "subscribeOrderStatus", "void subscribeOrderStatus({ onOpen: () => {} })"), errors: [{ messageId: "missing" }] },
      { filename: SUBSCRIPTION, code: subscribeHook(STREAM_OP, "streamOrderStatus", "void streamOrderStatus(options)"), errors: [{ messageId: "missing" }] },
      { filename: SUBSCRIPTION, code: subscribeHook(STREAM_OP, "streamOrderStatus", "void streamOrderStatus({ onOpen: undefined })"), errors: [{ messageId: "missing" }] },
    ],
  }))
})

const ns = (call: string): string =>
  `import useSWRSubscription from "swr/subscription"; import * as ops from "${STREAM_OP}"; export const useSubscribeOrderStatusSwr = () => useSWRSubscription("order", (key, { next }) => { ${call}; return () => undefined })`
const READER = "@/modules/api/sse/clients/read-event-stream"

test(`\`fe-swr-outside-family\` FE_SUBSCRIPTION_NO_SNAPSHOT: namespaces, aliases, a mutate in onOpen and the stream reader`, () => {
  assert.doesNotThrow(() => tester.run("subscription-refetches-snapshot", subscriptionRefetchesSnapshot, {
    valid: [
      { filename: SUBSCRIPTION, code: ns('void ops.streamOrderStatus({ onOpen: () => void mutate("order") })') },
      { filename: SUBSCRIPTION, code: subscribeHook(STREAM_OP, "streamOrderStatus", 'const open = streamOrderStatus; void open({ onOpen: () => void mutate("order") })') },
      { filename: SUBSCRIPTION, code: subscribeHook(STREAM_OP, "streamOrderStatus", 'const refresh = () => void mutate("order"); void streamOrderStatus({ onOpen: refresh })') },
    ],
    invalid: [
      { filename: SUBSCRIPTION, code: subscribeHook(STREAM_OP, "streamOrderStatus", "void streamOrderStatus({ onOpen: () => undefined })"), errors: [{ messageId: "missing" }] },
      { filename: SUBSCRIPTION, code: subscribeHook(STREAM_OP, "streamOrderStatus", "void streamOrderStatus({ onOpen: () => console.info(1) })"), errors: [{ messageId: "missing" }] },
      { filename: SUBSCRIPTION, code: ns("void ops.streamOrderStatus({})"), errors: [{ messageId: "missing" }] },
      { filename: SUBSCRIPTION, code: subscribeHook(STREAM_OP, "streamOrderStatus", "const open = streamOrderStatus; void open({})"), errors: [{ messageId: "missing" }] },
      // a subscription hook that follows no stream operation is not one
      { filename: SUBSCRIPTION, code: subscribeHook(OP, "queryOrders", "void queryOrders({ request: {} })"), errors: [{ messageId: "noStream" }] },
      // the reader is not a stream operation: a hook that calls it directly has no operation to judge
      { filename: SUBSCRIPTION, code: `import useSWRSubscription from "swr/subscription"; import { followEventStream } from "${READER}"; export const useSubscribeOrderStatusSwr = () => useSWRSubscription("order", () => { void followEventStream({ onOpen: () => {} }); return () => undefined })`, errors: [{ messageId: "noStream" }] },
    ],
  }))
})
