import type { Rule } from "eslint"
import { defineFamilyRules, defineRule } from "../../lib/rule-contract.ts"
import type { ReaderContext } from "../../lib/types.ts"
/**
 * The boundary between product code and `@starci/grammar`.
 *
 * Grammar is a business-neutral HeroUI-backed component package. Product code composes its components with ordinary React
 * children and typed props. A page's structure and text are made of those components, not of raw HTML: a raw `<section>`, `<p>`
 * or `<ul>` carries no density, no focus or landmark contract and no dark value from the design system, and the class names
 * written by hand to compensate are where a second visual language starts.
 *
 * Which tags are refused is decided by the package: a tag is in the list only when `@starci/grammar` exports a component that
 * renders it (`GRAMMAR_OWNERS` below, each entry verified against the package source by the twin test). A tag the grammar has no
 * component for (`div`, `br`, `aside`, `article`) is not refused: there is nothing to compose instead, and refusing it would
 * demand a workaround. When the grammar gains a component for one, the tag joins the list. An `<a>` is refused for a route of the app alone.
 *
 * WHERE IT APPLIES. App source that composes the grammar (slots `fe.feature`, `fe.components`, `fe.route`, `fe.hooks`) and any
 * workspace package except the `<family>-ui` package (`fe.package.ui`), whose components are the renderers and are the one place
 * a raw tag belongs. Spec files render raw HTML as a harness and are not judged. A file no slot owns is not judged either: the
 * rule refuses to guess a scope.
 */

import { attribute, attributeValue, stringOf } from "../../shared/ast.ts"
import { hfsOf } from "../../shared/hfs.ts"
import { leavesFragments } from "../../lib/leaves-fragments.ts"

/**
 * The intrinsic elements of page structure and text, each with the grammar components that render it.
 * Read against packages/grammar/src (`export const <Component>`); `grammar-boundary.spec.ts` fails when one is not exported.
 */
export const GRAMMAR_OWNERS: Readonly<Record<string, string>> = Object.freeze({
  h1: "Heading", h2: "Heading", h3: "Heading", h4: "Heading", h5: "Heading", h6: "Heading",
  p: "Text", span: "Text",
  hr: "Divider",
  label: "Input, Select or Textarea",
  form: "Form",
  fieldset: "Fieldset",
  dl: "DescriptionList", dt: "DescriptionList", dd: "DescriptionList",
  table: "DataTable", thead: "DataTable", tbody: "DataTable", tr: "DataTable", td: "DataTable", th: "DataTable",
  ul: "Section or SurfaceCard", ol: "Section or SurfaceCard", li: "Section or SurfaceCard",
  header: "Section or TopBar",
  footer: "Footer",
  nav: "NavLandmark, Page or TopBar",
  section: "Section or SurfaceCard",
  main: "WorkspaceShell",
  figure: "Image, Illustration or Video", figcaption: "Image, Illustration or Video",
  img: "Image or Illustration", picture: "Image or Illustration", video: "Video",
  button: "Button or IconButton", input: "Input, Switch or Checkbox", select: "Select", textarea: "Textarea",
})

/** An address that leaves the app or the page: a scheme, a protocol-relative URL, or an anchor of this page. */
const LEAVES_THE_APP = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i

/** The slots of app source that compose the grammar: features, components, routes and hooks. */
const APP_SLOTS = new Set(["fe.feature", "fe.components", "fe.route", "fe.hooks"])

/** The slot of the package whose leaves ARE the renderers: the only place raw structural tags belong. */
const RENDERER_SLOT = "fe.package.ui"

/**
 * True for a file that composes the grammar: app source (`fe.feature`, `fe.components`, `fe.route`, `fe.hooks`) and any
 * workspace package but the `<family>-ui` package, whose components are the renderers.
 */
export const composesGrammar = (context: ReaderContext, file: string): boolean => {
  const hfs = hfsOf(context)
  const slot = hfs.slotOf(file)
  if (slot === null || slot === RENDERER_SLOT) return false
  return APP_SLOTS.has(slot) || hfs.tierOf(file) === "package"
}

/** No raw structural or text element in app source or in a package that composes the grammar. */
export const noRawStructuralElement: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Structure, text, media and controls are grammar components, not raw HTML; only `fe.package.ui` renderers draw raw tags." },
    schema: [],
    messages: {
      raw:
        "A raw `<{{tag}}>`. Structure, text, media and controls are composed from the grammar (`@starci/grammar`, or the repository's `<family>-ui` package): use {{owner}}. A raw tag brings none of the design system's density, landmark, focus and state contract, and the class names written to make up for it start a second visual language. If the grammar cannot express this structure, add the component to the grammar or the ui package rather than drawing it here.",
      internal:
        "`<a href=\"{{href}}\">` for a route of this app reloads the page, skips prefetch and drops the locale. Use the locale-aware `Link`, with an address built by `modules/routes`.",
    },
  },
  create(context) {
    const file = context.filename
    if (!composesGrammar(context, file)) return {}
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier") return
        if (node.name.name === "a") {
          const href = stringOf(attributeValue(attribute(node, "href")))
          if (href !== null && href !== "" && !LEAVES_THE_APP.test(href)) context.report({ node, messageId: "internal", data: { href } })
          return
        }
        const owner = Object.hasOwn(GRAMMAR_OWNERS, node.name.name) ? GRAMMAR_OWNERS[node.name.name] ?? null : null
        if (owner !== null) context.report({ node, messageId: "raw", data: { tag: node.name.name, owner: `\`${owner}\`` } })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "no-raw-structural-element": noRawStructuralElement,
})

defineFamilyRules(rules, "contexts/ui/screen.md")

