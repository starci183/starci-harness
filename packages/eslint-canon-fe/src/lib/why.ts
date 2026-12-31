/**
 * The "why" of each rule the HFS catalogue assigns to this canon.
 *
 * WHERE IT IS SURFACED. An ESLint message is written for the developer at the terminal, in English,
 * and says what is wrong in the vocabulary of the rule. The agent that reads a failed land gate needs
 * the catalogue's sentence instead: the finding code (the key in `modules/kernel/failure-codes.yaml`)
 * and a headline and next step it can quote to the owner. This map is the canon's half of that
 * contract: `code` is the finding code, `en` the English source of the headline with `<file>` /
 * `<what>` placeholders the reader fills from the ESLint location, `fix` the one sentence "what do I
 * do now". The owner reads both in Vietnamese through the declared message catalog: the `en` and
 * `fix` strings are the keys of `modules/i18n/messages/canon.yaml`, so `translator('vi')(entry.en)` and
 * `translator('vi')(entry.fix)` hand back the Vietnamese of the same sentence.
 *
 * Every rule that carries a catalogue id (`inline-suppression`, `ts-strict`, `fe-env-owner`, `fe-transport-owner`, `fe-http-status-collapse`, `fe-wire-generated`, `fe-error-boundary-missing`, `fe-route-files-thin`, `fe-client-boundary`, `fe-hooks-are-hooks`, `fe-owner-reachable`, `fe-i18n-literal`, `fe-i18n-placement`, `fe-i18n-catalog`, `fe-style-token-only`, `fe-native-form-control`, `fe-size-and-state-budget`, the fe-stack catalog) has an entry;
 * the twin test refuses a rule of those laws with no entry and an entry for a rule that does not exist.
 */

/** @typedef {{ code: string, en: string, fix: string }} Why */

/** @type {Record<string, Why>} */
export const why = {
  "no-grammar-internal-selector": {
    code: "FE_GRAMMAR_LAYOUT_ONLY",
    en: "`<file>` targets a Grammar internal class from application styles.",
    fix: "Use the Grammar public props and slots; keep internal selectors inside Grammar.",
  },
  "no-spacing-utility": {
    code: "FE_SPACING_UTILITY",
    en: "`<file>` writes a padding, margin, gap or space utility (`<what>`): a distance the Grammar owns.",
    fix: "Name the relation instead: a Stack or Cluster gap role, a Grid kind, or the inset of the Grammar box that holds the content.",
  },
  "control-height": {
    code: "FE_CONTROL_HEIGHT",
    en: "`<file>` picks a larger control size or mixes control sizes in one row.",
    fix: "Omit size so Grammar draws the one control height, 40 on a desk and 44 on a phone; use lg only for a landing hero call to action.",
  },
  "no-grammar-shim": {
    code: "FE_GRAMMAR_SHIM",
    en: "`<file>` re-exports a Grammar component under the app's own name.",
    fix: "Delete the shim and import the component from the Grammar where it is rendered; report the Grammar defect the shim worked around (the op files blocked) so the Grammar fixes it.",
  },
  "no-swr-default-array": {
    code: "FE_SWR_DEFAULT_ARRAY",
    en: "`<file>` folds a read to an empty array and never returns whether that read is loading.",
    fix: "Return the read's isLoading and error with the list, so the view draws a skeleton while loading and an error when it fails, never an empty state.",
  },
  "no-foreign-slot-status": {
    code: "FE_FOREIGN_SLOT_STATUS",
    en: "`<file>` builds a slot from another slot's loading or error.",
    fix: "Build the slot from every read it draws with the one slotOfReads helper, so a key change reloads only the region keyed by it.",
  },
  "no-validating-as-loading": {
    code: "FE_VALIDATING_AS_LOADING",
    en: "`<file>` lets a background refresh (isValidating) drive a loading flag or a status.",
    fix: "Drive the skeleton from isLoading alone; a refresh keeps the content on screen.",
  },
  "no-placeholder-object": {
    code: "FE_PLACEHOLDER_OBJECT",
    en: "`<file>` holds a placeholder object that is the ready data with its lists emptied.",
    fix: "Delete the placeholder; pass a loading flag and let the Grammar component derive the skeleton from the structure it draws.",
  },
  "no-hand-skeleton": {
    code: "FE_HAND_SKELETON",
    en: "`<file>` draws a skeleton by hand.",
    fix: "Pass isLoading to the Grammar component and let it draw its loading structure; the block hands it the same-shape placeholder (contexts/code/fe.md).",
  },
  "no-placeholder-as-data": {
    code: "FE_PLACEHOLDER_AS_DATA",
    en: "`<file>` prints a placeholder as if it were data while its region loads.",
    fix: "Pass the region's isLoading to that Text or Heading, or give the value to a component that hides it (DescriptionList, a list row, a figure).",
  },
  "renderer-presentation-only": {
    code: "FE_RENDERER_LOGIC",
    en: "`<file>` is a client renderer of a root package that holds `<what>`.",
    fix: "Move the data computation, aggregation, date math, domain comparison or mutation into a measured .ts module (rules/ or a hook beside it) that the renderer calls; the renderer maps, chooses what to show and formats, and runs only declared actions.",
  },
  "directive-first": {
    code: "FE_DIRECTIVE_FIRST",
    en: "`<file>` has a `<what>` directive below another statement.",
    fix: "Put the directive on the first line of the module, above every import; Next.js reads it only there.",
  },
  "explicit-export-surface": {
    code: "HFS_EXPLICIT_EXPORT_SURFACE",
    en: "`<file>` exports `<what>` with a type left to inference.",
    fix: "Write the type where it is exported: the return type after the parameter list, the type of the exported variable, or the type of the parameter.",
  },
  "single-commit-per-render": {
    code: "FE_SINGLE_COMMIT_PER_RENDER",
    en: "`<file>` renders more than one variant=\"primary\" Button in the same active view.",
    fix: "Keep the main action of each view primary. A modal trigger counts in the view that opens it.",
  },
  "no-commit-in-collection-item": {
    code: "FE_NO_COMMIT_IN_COLLECTION_ITEM",
    en: "`<file>` repeats a variant=\"primary\" Button inside a collection item render.",
    fix: "An item's command is border (the default); keep the enclosing view's one primary unique. One lead item of a .map may hold it when its guard picks one item: the item's key or the callback index equal to a value chosen outside the items (`path.number === lead`, `index === 1`), never a flag every item may carry.",
  },
  "no-app-surface-paint": {
    code: "FE_GRAMMAR_LAYOUT_ONLY",
    en: "`<file>` sets paint or typography in app CSS instead of composing Grammar's published components and props.",
    fix: "Keep app CSS layout-only and compose a painted Grammar surface such as SurfaceCard.",
  },
  "no-hardcoded-endpoint-fallback": {
    code: "FE_ENV_OWNER",
    en: "`<file>` carries a hardcoded fallback for an address or a secret (`?? \"http://localhost…\"`). A variable missing in production must throw at config load, not silently point at a dev machine.",
    fix: "Delete the fallback; let `modules/config` throw when a variable is missing in production.",
  },
  "client-fetch-has-signal": {
    code: "FE_TRANSPORT_OWNER",
    en: "`fetch` in `<file>` has no `signal`. Every request of the API layer must carry a timeout and an `AbortSignal`.",
    fix: "Pass `signal` (`AbortSignal.timeout(...)` combined with the caller's signal).",
  },
  "no-shared-transport-state": {
    code: "FE_TRANSPORT_OWNER",
    en: "`<file>` holds shared state as `let`/`var` in the API layer. Token and locale must not sit in a singleton.",
    fix: "Pass credential and locale as parameters or through context.",
  },
  "client-maps-auth-to-refused": {
    code: "FE_HTTP_STATUS_COLLAPSE",
    en: "The client in `<file>` has no branch comparing `response.status` with 401 and 403 and returning `{ kind: \"refused\" }`, so the \"sign-in required\" state is never reached.",
    fix: "Add a `response.status === 401 || response.status === 403` branch returning `{ ok: false, kind: \"refused\" }` right inside the client.",
  },
  "no-failure-collapse": {
    code: "FE_HTTP_STATUS_COLLAPSE",
    en: "`<file>` merges every failure (an error HTTP response or a failed `Outcome`) into one branch or one empty value, so the reason is lost.",
    fix: "Keep the reason: for an `Outcome` branch on the reason code; for an HTTP response turn the status code into an `Outcome` (`refused` for 401/403, `not-found`, `invalid`, `unavailable`). Do not use the server's raw error as the reason.",
  },
  "no-hand-typed-wire": {
    code: "FE_WIRE_GENERATED",
    en: "`<file>` hand-types a wire type, casts a response, or writes a GraphQL document outside the API layer. Use the types generated from `be/contracts/`.",
    fix: "Run codegen from the be contract snapshot (`be/contracts/`) and import the generated types; write each GraphQL document in its operation file under `modules/api/graphql/queries` or `modules/api/graphql/mutations`.",
  },
  "html-lang-from-locale": {
    code: "FE_I18N_LITERAL",
    en: "`<html lang>` in `<file>` is a hardcoded string. The `lang` attribute must come from the `[locale]` segment.",
    fix: "Use `lang={locale}` from the parameter of the `[locale]` layout.",
  },
  "no-hardcoded-copy": {
    code: "FE_I18N_LITERAL",
    en: "The text `\"<text>\"` in `<file>:<line>` does not go through `t()`.",
    fix: "Move the sentence into `modules/i18n/messages/<locale>.json` and read it with `t(\"key\")`; no exceptions.",
  },
  "no-raw-brand-value": {
    code: "FE_STYLE_TOKEN_ONLY",
    en: "`<file>` uses a raw colour/length value (`<what>`). Colour and spacing come only from grammar tokens; brand colour lives only in `brand.css`.",
    fix: "Use a grammar token class or variable; a colour value is declared only in `modules/brand/brand.css`.",
  },
  "no-native-form-control": {
    code: "FE_NATIVE_FORM_CONTROL",
    en: "Raw `<tag>` in `<file>`. Use the grammar renderer.",
    fix: "Replace it with the grammar component; if none exists yet, add it to grammar instead of drawing it in place.",
  },
  "component-line-budget": {
    code: "FE_SIZE_AND_STATE_BUDGET",
    en: "`<file>` is `<n>` lines long, over the 300-line budget of a component.",
    fix: "Split the drawing part from the data part and each area into its own unit.",
  },
  "unit-hook-budget": {
    code: "FE_SIZE_AND_STATE_BUDGET",
    en: "`<unit>` has `<n>` data hooks / `<m>` useState, over the budget of 6.",
    fix: "Fold state that changes together into a reducer or a dedicated hook; split each data area into its own connection block.",
  },
  "no-hand-rolled-polling": {
    code: "FE_SIZE_AND_STATE_BUDGET",
    en: "`<unit>` hand-writes a poll loop (`setInterval` or a self-rescheduling `setTimeout`).",
    fix: "Refresh through a data hook (`refreshInterval`) or a socket, one mechanism per resource.",
  },
  "no-inline-lint-config": {
    code: "HFS_INLINE_SUPPRESSION",
    en: "A comment disabling a rule sits at `<file>:<line>`. HFS does not allow in-place suppression - fix the code, or propose a rule change.",
    fix: "Remove `eslint-disable`, `@ts-ignore` or `@ts-expect-error` and fix the cause.",
  },
  "no-inline-object-type": {
    code: "FE_TYPE_ESCAPE",
    en: "`<file>` writes an inline object type instead of a named type.",
    fix: "Move the object shape into a named `interface` or top-level `type` alias and reference that name.",
  },
  "no-inline-literal-prop-in-list": {
    code: "FE_LIST_KEY",
    en: "A component in a `.map` in `<file>` receives an object or array literal as a prop: every row gets a new value every render, so memo never hits.",
    fix: "Hoist the constant outside the component or build it once before `.map`.",
  },
  "effect-subscription-needs-cleanup": {
    code: "FE_EFFECT_CLEANUP",
    en: "`<what>` in `<file>` (timer, frame, listener, observer, socket or subscription) is started by an effect or `subscribe` but the returned cleanup does not release that same handle/target/listener.",
    fix: "Keep the handle and return a cleanup calling `clearTimeout(id)`, `cancelAnimationFrame(id)`, `removeEventListener` with the same type and listener, `.disconnect()`, `.close()` or `.unsubscribe()` on the right object.",
  },
  "no-data-fetch-in-effect": {
    code: "FE_EFFECT_FETCH",
    en: "`useEffect` in `<file>` starts a promise (`await`, `fetch`, `.then`, `void load()`, `mutate()`/`refresh()` called directly): no cache, no request merging, no loading/error state, no abort. Freshness of data comes from the SWR key, not from an effect.",
    fix: "Read with an SWR hook of `hooks/swr` over an operation of `modules/api`, keyed by what changes; call `mutate()` from the event that changes the data (handler, socket message).",
  },
  "no-null-suspense-fallback": {
    code: "FE_SUSPENSE_NULL_FALLBACK",
    en: "`<Suspense>` in `<file>` has an empty `fallback`: the user sees a blank instead of a loading state.",
    fix: "Pass the skeleton (loading state) of the very thing loading as the `fallback`.",
  },
  "no-native-anchor": {
    code: "FE_I18N_NAVIGATION",
    en: "`<a>` in `<file>` points at an internal route (reloads the whole page, loses the locale, loses prefetch) or opens a new tab without `rel`.",
    fix: "Use the locale-aware Link with an href built by modules/routes; a _blank link adds rel=\"noopener noreferrer\".",
  },
  "use-intl-formatter": {
    code: "FE_I18N_FORMATTER",
    en: "`<file>` formats a number, money or a date with `toLocale*String`, `new Intl.*`, `toFixed`, a currency sign pasted into a template or a date library, instead of the next-intl formatter.",
    fix: "Use `useFormatter()` (or `getFormatter()` on the server): `number(...)`, `dateTime(...)`, `relativeTime(...)`.",
  },
  "no-hardcoded-route": {
    code: "FE_ROUTE_HARDCODED",
    en: "`<file>` writes a route path inline at the call site; when the route moves, the copy points at a 404.",
    fix: "Build the href with a function of `modules/routes` and use that same function everywhere.",
  },
  "no-server-action": {
    code: "FE_SERVER_ACTION_FORBIDDEN",
    en: "`<file>` carries a `\"use server\"` directive: a Server Action, an endpoint the front end serves. The front end serves no API.",
    fix: "Write it as a GraphQL mutation of the back end and call it through its operation in `modules/api` and its SWR hook in `hooks/swr`.",
  },
  "no-dangerous-html": {
    code: "FE_DANGEROUS_HTML",
    en: "`dangerouslySetInnerHTML` on `<tag>` in `<file>`: any string becomes runnable HTML.",
    fix: "Render content as elements; only a `<script>` carrying JSON-LD or theme code from an app constant may use it.",
  },
  "response-cookie-attributes": {
    code: "FE_COOKIE_ATTRIBUTES",
    en: "`<file>` writes a cookie through the Next response cookie without stating fixed `httpOnly`, missing `secure` or a `sameSite` that is not `lax`/`strict`.",
    fix: "Pass one `as const` options constant of the module owning the cookie: `httpOnly: true` (`false` only for a cookie an optional script must read), `secure` from `modules/config`, `sameSite: \"lax\"` or `\"strict\"`.",
  },
  "props-fields-readonly": {
    code: "FE_PROPS_MUTABLE",
    en: "A props type of a component in `<file>` has a field or collection that is not `readonly`, so the component could write into what it is passed.",
    fix: "Mark every field and index signature `readonly`, and write collections as `readonly T[]`, `readonly [A, B]` or `ReadonlyArray<T>`.",
  },
  "image-has-size": {
    code: "FE_NATIVE_IMAGE",
    en: "`Image` in `<file>` lacks `width` and `height` (or has `fill` without `sizes`): the browser cannot hold the space.",
    fix: "Give both `width` and `height`, or `fill` inside a sized frame with `sizes`.",
  },
  "outcome-kinds-exhaustive": {
    code: "FE_OUTCOME_KIND_UNHANDLED",
    en: "A `switch` on `kind` in `<file>` has an `ok` branch but misses one of refused, invalid, not-found, unavailable.",
    fix: "Write all five branches of `Outcome<T>`, one screen each; do not lean on `default`.",
  },
  "one-outcome-union": {
    code: "FE_HTTP_STATUS_COLLAPSE",
    en: "`<file>` declares another result union (`success`, `ok` or `kind`) outside `modules/api/graphql/types.ts`. A repo has only one result vocabulary, `GraphQLResponse<T>`.",
    fix: "Use `GraphQLResponse<T>` of `modules/api/graphql/types.ts` (or the shared api package); put the business detail in its `data` instead of declaring a new union.",
  },
  "no-app-relative-clock": {
    code: "FE_SIZE_AND_STATE_BUDGET",
    en: "`<file>` starts a recurring timer that reads the wall clock for live time labels.",
    fix: "Render Grammar RelativeTime with the target dateTime, locale and mode; its shared ticker owns live relative time and countdown updates.",
  },
}
