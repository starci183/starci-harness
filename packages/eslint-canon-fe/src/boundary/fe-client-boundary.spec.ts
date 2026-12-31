// proves: FE_DANGEROUS_HTML
import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { noDangerousHtml } from "./client-boundary.ts"

test("html is set raw in the leaf of structured data and nowhere else", () => {
  plainTester().run("no-dangerous-html", noDangerousHtml, {
    valid: [
      { filename: at("apps/web/src/components/leaves/StructuredData/index.tsx"), code: "export const StructuredData = () => <script dangerouslySetInnerHTML={{ __html: JSON_LD }} />;" },
    ],
    invalid: [
      { filename: at("apps/web/src/components/leaves/Article/index.tsx"), code: "export const Article = () => <article dangerouslySetInnerHTML={{ __html: text }} />;", errors: [{ messageId: "html" }] },
    ],
  })
})
