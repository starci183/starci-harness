/** One module reaches each global of the browser and the process. */
import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { browserGlobalOwner } from "./browser-globals.ts"

const BLOCK = at("apps/web/src/components/blocks/Feed/index.tsx")
const inApp = (file: string) => at(`apps/web/src/${file}`)

test("browser-global-owner", () => {
  plainTester().run("browser-global-owner", browserGlobalOwner, {
    valid: [
      { filename: inApp("modules/storage/index.ts"), code: "export const read = (key) => window.localStorage.getItem(key) ?? sessionStorage.getItem(key) ?? document.cookie" },
      { filename: inApp("modules/config/index.ts"), code: "export const site = read(process.env.NEXT_PUBLIC_SITE_URL)" },
      { filename: inApp("modules/api/rest/upload.ts"), code: "export const upload = (url, signal) => fetch(url, { signal })" },
      { filename: BLOCK, code: "const isDev = process.env.NODE_ENV === 'development'" },
      { filename: BLOCK, code: "const title = document.title; const width = window.innerWidth; const at = process.uptime()" },
      { filename: BLOCK, code: "import { fetch, localStorage } from '@/modules/x'; fetch(localStorage)" },
      { filename: BLOCK, code: "type Fetch = typeof fetch; const o = { fetch: 1, localStorage: 2 }; read(o.fetch, o.localStorage)" },
      { filename: inApp("components/blocks/Feed/index.spec.tsx"), code: "localStorage.clear()" },
      { filename: at("apps/web/next.config.ts"), code: "export default { basePath: process.env.BASE_PATH }" },
    ],
    invalid: [
      { filename: BLOCK, code: "localStorage.getItem('a')", errors: [{ messageId: "storage" }] },
      { filename: BLOCK, code: "window.sessionStorage.setItem('a', 'b')", errors: [{ messageId: "storage" }] },
      { filename: BLOCK, code: "document.cookie = 'a=b'; window.document.cookie", errors: [{ messageId: "storage" }, { messageId: "storage" }] },
      { filename: BLOCK, code: "const url = process.env.NEXT_PUBLIC_API_URL; const { A } = process.env", errors: [{ messageId: "config" }, { messageId: "config" }] },
      { filename: inApp("hooks/orders/useOrders.ts"), code: "const answer = await fetch(url); const other = globalThis.fetch", errors: [{ messageId: "api" }, { messageId: "api" }] },
    ],
  })
})
