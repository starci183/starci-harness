"use client"

/**
 * `@starci/grammar/core/ext/remotion`: the composition player extension of the core grammar (A21). An app plays EVERY Remotion composition with its
 * `CompositionPlayer`, never with `@remotion/player` imported directly (DNA-COMMON-NO-GRAPH-OR-MOTION-LIBRARY). It imports core's types; core never
 * imports it. `@remotion/player` and `remotion` are optional peer dependencies: install them only in an app that plays a composition (its compositions import `remotion` themselves). Import
 * `@starci/grammar/core/ext/remotion.css` after the Grammar's styles.
 */
export { CompositionPlayer, type CompositionPlayerProps, type CompositionPlayerRef } from "./CompositionPlayer.js"
