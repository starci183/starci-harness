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
  "explicit-export-surface": {
    code: "HFS_EXPLICIT_EXPORT_SURFACE",
    en: "`<file>` exports `<what>` with a type left to inference.",
    fix: "Write the type where it is exported: the return type after the parameter list, the type of the exported variable, or the type of the parameter.",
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
  "no-hand-typed-wire": {
    code: "FE_WIRE_GENERATED",
    en: "`<file>` hand-types a wire type, casts a response, or writes a GraphQL document outside the API layer. Use the types generated from `be/contracts/`.",
    fix: "Run codegen from the be contract snapshot (`be/contracts/`) and import the generated types; write each GraphQL document in its operation file under `modules/api/graphql/queries` or `modules/api/graphql/mutations`.",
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
  "no-app-relative-clock": {
    code: "FE_SIZE_AND_STATE_BUDGET",
    en: "`<file>` starts a recurring timer that reads the wall clock for live time labels.",
    fix: "Render Grammar RelativeTime with the target dateTime, locale and mode; its shared ticker owns live relative time and countdown updates.",
  },
}
