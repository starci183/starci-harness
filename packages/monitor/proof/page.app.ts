/** A small Next app as an app of ours is laid out, by file. It holds what the proof needs and nothing else. */
export const PAGE_APP: Readonly<Record<string, string>> = {
    "next.config.mjs": "export default { devIndicators: false }\n",
    "instrumentation-client.js": `import { startBrowserMonitor } from "@starci/monitor/browser"
startBrowserMonitor(() => ({
    app: "shop", web: "web", env: "proof", version: "1.2.3", commit: "abc1234",
    dsn: process.env.NEXT_PUBLIC_DSN,
    vitals: { url: process.env.NEXT_PUBLIC_VITALS, pages: ["/", "/orders/[id]"] },
}))
`,
    "instrumentation.js": `import { reportRequestError, startNextMonitor } from "@starci/monitor/next"
export const register = () => { startNextMonitor({ app: "shop", web: "web", env: "proof", version: "1.2.3", commit: "abc1234", dsn: process.env.NEXT_PUBLIC_DSN }) }
export const onRequestError = reportRequestError
`,
    "app/layout.js": "export default function Layout({ children }) { return <html lang=\"en\"><body>{children}</body></html> }\n",
    "app/page.js": "export default function Home() { return <h1>Shop</h1> }\n",
    "app/orders/[id]/page.js": `"use client"
import { useState } from "react"
export default function Order() {
    const [broken, setBroken] = useState(false)
    if (broken) throw new RangeError("the order did not render for render.person@example.com")
    return <main><h1>Order</h1>
        <button id="throw" onClick={() => { throw new TypeError("the button failed for click.person@example.com") }}>throw</button>
        <button id="break" onClick={() => { setBroken(true) }}>break</button></main>
}
`,
    "app/orders/[id]/error.js": `"use client"
import { useEffect } from "react"
import { reportBrowserError } from "@starci/monitor/browser"
export default function Failed({ error }) {
    useEffect(() => { reportBrowserError(error, { event: "orders.page-failed" }) }, [error])
    return <p id="failed">failed</p>
}
`,
    "app/server/[id]/page.js": `export const dynamic = "force-dynamic"
export default async function Broken() { throw new URIError("the server page failed for server.person@example.com") }
`,
}
