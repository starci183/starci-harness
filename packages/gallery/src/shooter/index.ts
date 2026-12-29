// Public entrypoint for `@starci/gallery/shooter`: declarative runner + reusable low-level Playwright helpers.
export {
    SHOOT_CONFIG_SCHEMA,
    discoverScreens,
    emptied,
    entryAt,
    entryIds,
    entryOf,
    expandFixtures,
    fixtureOf,
    loadShootConfig,
    pathOf,
    screenMetaOf,
    stateOf,
} from "./entries.ts"
export type {
    DiscoveredScreen,
    GraphqlPatchTuple,
    RestMock,
    ScreenStateEntry,
    ScreenStateFields,
    ShootAction,
    ShootConfig,
} from "./entries.ts"
export {
    DEFAULT_MAX_HEIGHT,
    DEFAULT_PLAYWRIGHT_VERSION,
    SHOT_HEIGHTS,
    fitViewportToScrollers,
    hideDevOverlays,
    loadPlaywright,
    scrollWakeLazyMedia,
    sha256File,
} from "./viewport.ts"
export { MAX_LOOSE_FIELDS, MAX_OPEN_REGIONS, MAX_PRIMARIES, collectFirstView, judgeChips, judgeFirstView } from "./first-view.ts"
export type { FirstViewExemptions, FirstViewFacts } from "./first-view.ts"
export { blockBox, discoverShapes, overlayAlone, pageBox, shapeJobs, withMargin } from "./shapes.ts"
export type { Box, Cut, ShapeJob } from "./shapes.ts"
export { applyJsonPatch, arrangeContext, resolveMockDirective } from "./arrange.ts"
export type { ArrangeOptions } from "./arrange.ts"
export {
    DEFAULT_REFRESH_COOKIE,
    createGuestSession,
    findSessionFiles,
    isLiveSessionState,
    isLockHeld,
    keepSession,
    mainCheckout,
    takeSession,
    tryLockSession,
} from "./session.ts"
export type { ActiveSession, TakeSessionOptions } from "./session.ts"
export { DEFAULT_WIDTHS, runGalleryShooter } from "./capture.ts"
export type { GalleryShootReport, GalleryShotResult, RunGalleryShooterOptions } from "./capture.ts"
export type {
    PlaywrightBrowser,
    PlaywrightContext,
    PlaywrightCookie,
    PlaywrightModule,
    PlaywrightOriginStorage,
    PlaywrightPage,
    PlaywrightRequest,
    PlaywrightResponse,
    PlaywrightRoute,
    PlaywrightStorageState,
    PlaywrightWebSocketRoute,
} from "./playwright-types.ts"
