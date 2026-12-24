---
paths: ["packages/grammar/src/core/**/*.tsx", packages/grammar/src/common/region-loading.ts, contexts/grammar/wrappers.yaml]
---
# Change behaviour, access, loading or server use

The vendor owns roles, keyboard and focus; the Grammar keeps them, names every part, and stays importable from a server.

**When** you touch state, focus, ARIA, motion, a loading form, a hook, a context or an export.

**Do: access**

- Give every region, icon-only control and overlay an accessible name the app supplies.
- Keep the vendor's roles, keyboard and focus. Show every state by more than colour. Meet the target floor without redrawing the box.
- Stop motion under reduced motion. Say what a live region announces, and when.

**Do: loading**

- Give a component that shows content `isLoading`; a frame or list component also an `error` slot beside `empty`.
- Make the loading box equal the ready box: known text stays real, unknown values lie unseen under the shimmer, nothing stays focusable, and the owner of the data carries `aria-busy` ([loading](../../ui/loading.md)). The `SkeletonParity` stories draw both; look for the jump there.

**Do: server**

- Begin a module that calls a React hook, `createContext` or a region wrapper (`withRegionLoading`, `withRegionInert`, `withRegionGeometry`) with `"use client"`, as its first statement.
- In a module without it, only render, hold or compare what a `"use client"` module exports. Calling it or reading a property of it fails at request time, with a green build.
- Put a helper or constant both sides need in its own module without the directive (`core/frame/PageHeader/tabTuple.ts`, `core/ext/graph/stepCardSize.ts`).

**Never**

- put the directive in an entry file, or twice in the built one;
- import a graph or markdown library outside its `core/ext`, or an animation, rich text or PDF library anywhere: the app owns those;
- read data in the Grammar.

**Held by** `check:client`, `check:directives` and `check:directives:dist`; `check:loading` (a component without a loading form); `check:parity`, which allows only the departures of [wrappers.yaml](../../grammar/wrappers.yaml); `check:page-document`; `check:libraries`, `starci-grammar/no-graph-or-animation-library` and `ext-boundary`. Names, live regions, motion and equal boxes are review.
