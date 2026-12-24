import { hfsOf } from "../shared/hfs.ts"
import type { ReaderContext } from "./types.ts"

/**
 * THE PUBLIC SITE. No hfs slot marks an app's public marketing site yet; the proposed one is `fe.site`, and a file it owns is
 * the site at once. Until it exists the site is read from the slots the manifest already has, through `classify`, never a raw path test:
 *   - an owner of `fe.components` or `fe.feature` named `Site…` or `Marketing…` (its `<name>` binding: `SiteHead`, `SiteBrandPage`);
 *   - an owner of the app's UI package `fe.package.ui` named `Site…` or `Marketing…`: the folder under its layer folder
 *     (`packages/app-ui/src/leaves/SiteCompanyForm/index.tsx`), the site's renderers shared by its apps;
 *   - a route file of `fe.route` under the `(site)` or `(marketing)` route group (contexts/code/fe/ui/one-stylesheet.yaml names the marketing `(site)` group);
 *   - a capability of `fe.modules` named `site…` or `marketing…` (`modules/site-home`).
 */
export const SITE_SLOT = "fe.site"

const SITE_OWNER = /^(?:Site|Marketing)[A-Z0-9]/
const SITE_CAPABILITY = /^(?:site|marketing)(?:$|[-_A-Z])/
const SITE_GROUP = /^\((?:site|marketing)\)$/

/** True for a file of the app's public marketing site. */
export const isSiteFile = (context: ReaderContext, file: string): boolean => {
  const found = hfsOf(context).classify(file)
  if (found.slot === SITE_SLOT) return true
  const name = found.bindings?.["name"]
  if ((found.slot === "fe.components" || found.slot === "fe.feature") && name !== undefined) return SITE_OWNER.test(name)
  if (found.slot === "fe.package.ui" && found.kind !== undefined) {
    const segments = found.path.split("/")
    const layer = segments.lastIndexOf(found.kind)
    const owner = layer >= 0 ? segments[layer + 1] : undefined
    return owner !== undefined && layer + 1 < segments.length - 1 && SITE_OWNER.test(owner)
  }
  if (found.slot === "fe.modules") return SITE_CAPABILITY.test(found.bindings?.["capability"] ?? "")
  if (found.slot === "fe.route" && found.root !== undefined) return found.path.slice(found.root.length + 1).split("/").some((segment) => SITE_GROUP.test(segment))
  return false
}
