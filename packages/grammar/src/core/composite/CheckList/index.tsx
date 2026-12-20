"use client"

import type { ReactNode } from "react"
import { Icon, type IconSource } from "../../leaf/Icon/index.js"
import { HeroCheck, HeroMinus } from "../../leaf/Icon/heroicons.js"
import { Skeleton, SkeletonPlaceholder } from "../../leaf/Skeleton/index.js"
import { useRegionOwnsBusy, withRegionLoading } from "../../regionScope.js"
import { useSurfaceHost } from "../../surfaceContext.js"
import { useInBento } from "../../bentoContext.js"
import type { NoChildren } from "../../tier.js"

/** Meaning or brand tone for a checklist's check-mark discs. */
export type CheckListTone = "accent" | "success" | "info" | "warning" | "danger" | "neutral"

/**
 * Semantic state of one item: `"included"` draws the Heroicons check mark on a toned disc;
 * `"excluded"` draws the Heroicons minus mark on a neutral disc (e.g. a "not included" or "not for" list).
 */
export type CheckListItemKind = "included" | "excluded"

type CheckListItemBase = {
    /** Stable key for the list item. */
    readonly id: string
    /** The statement of the item (plain text or inline emphasis such as `<strong>` or `<Code>`): a short bullet's strong lead and the words after it. */
    readonly label: ReactNode
    /** Optional secondary explanation under the label. */
    readonly description?: ReactNode
    /** Optional per-item tone override; defaults to the list's `tone` (or `"neutral"` when `kind="excluded"`). */
    readonly tone?: CheckListTone
}

/** An included statement: the check mark, or the item's own glyph (an icon bullet list, A21) on the same toned disc. */
type CheckListIncludedItem = CheckListItemBase & {
    /** Whether this item is included (check mark, default) or excluded (minus mark). */
    readonly kind?: "included"
    /**
     * The glyph of what this point is about (a shield for a security point, a clock for a time point), from the app's icon map, drawn in place of the
     * check mark on the same round toned disc (A21: the icon bullet list). Omit it and the item is checked.
     */
    readonly icon?: IconSource
}

/** An excluded statement always draws the minus mark: a point that is not included carries no glyph of its own. */
type CheckListExcludedItem = CheckListItemBase & {
    readonly kind: "excluded"
    readonly icon?: never
}

export type CheckListItem = CheckListIncludedItem | CheckListExcludedItem

export type CheckListProps = NoChildren & {
    /** Names the list for assistive technology when no visible heading already labels it. */
    readonly label?: string
    /** Items rendered as a semantic `<ul>` with a required round check-mark disc per item. */
    readonly items: ReadonlyArray<CheckListItem>
    /**
     * Default tone of the check-mark discs for included items.
     * `"accent"` (default) for brand/plan/feature checklists; meaning tones for status/outcome lists.
     */
    readonly tone?: CheckListTone
    /**
     * Skeleton parity (STATE-8): preserves known item boxes unseen under a shimmer and draws matching shimmer discs;
     * with no items yet, renders three placeholder rows. Marks the list `aria-busy`.
     */
    readonly isLoading?: boolean
}

/** How many rows a bento tile shows at once: a longer list slides through them as a track. */
const BENTO_VISIBLE_ROWS = 3

const LOADING_PLACEHOLDER_IDS = ["loading-1", "loading-2", "loading-3"] as const

/**
 * COMPOSITE - `CheckList`: a semantic `<ul>`/`<li>` check-bullet list with a required round mark disc per item.
 * Uses Heroicons outline `HeroCheck` (for `included`) and `HeroMinus` (for `excluded`) through `Icon` — never Unicode glyphs; an included item
 * may state its own glyph (`icon`, A21: the icon bullet list), drawn on the same toned disc in place of the check.
 * Reads `SurfaceHostContext` (`useSurfaceHost`): tightens its item gap automatically when seated inside a `SurfaceCard`.
 * Contract: A11Y-2 (decorative mark disc), TRUTH-1 (tone paints the disc via `--<tone>-soft` / `--<tone>-soft-foreground`).
 * Reads `BentoContext`: inside a `BentoCell` a list of more than three rows shows three at a time and slides through the rest as a track
 * (motion allowed only; the static base shows every row).
 */
const CheckListInner = ({ label, items, tone = "accent", isLoading = false }: CheckListProps) => {
    const ownsBusy = useRegionOwnsBusy()
    const surfaceHost = useSurfaceHost()
    const slides = useInBento() && !isLoading && items.length > BENTO_VISIBLE_ROWS
    if (!isLoading && items.length === 0) return null

    const list = (
        <ul
            className="starci-core-checklist"
            aria-label={label}
            data-component="CheckList"
            data-tier="composite"
            data-contract="A11Y-2 TRUTH-1"
            data-grammar-in-surface={surfaceHost === "card" ? "" : undefined}
            data-grammar-in-bento={slides ? "" : undefined}
            {...(isLoading ? { "data-loading": "true", ...(ownsBusy ? {} : { "aria-busy": true }) } : {})}
        >
            {isLoading && items.length === 0
                ? LOADING_PLACEHOLDER_IDS.map((id) => (
                      <li key={id} className="starci-core-checklist-item">
                          <span className="starci-core-checklist-lead" aria-hidden="true">
                              <span className="starci-core-checklist-mark" data-grammar-skeleton="true" />
                          </span>
                          <span className="starci-core-checklist-body">
                              <span className="starci-core-checklist-label">
                                  <Skeleton shape="text" />
                              </span>
                          </span>
                      </li>
                  ))
                : items.map((item) => {
                      const kind: CheckListItemKind = item.kind ?? "included"
                      const itemTone: CheckListTone = item.tone ?? (kind === "excluded" ? "neutral" : tone)
                      const ownGlyph = item.kind === "excluded" ? undefined : item.icon
                      const Glyph = kind === "excluded" ? HeroMinus : ownGlyph ?? HeroCheck
                      return (
                          <li
                              key={item.id}
                              className="starci-core-checklist-item"
                              data-grammar-checklist-kind={kind}
                              data-grammar-checklist-icon={ownGlyph === undefined ? undefined : "true"}
                          >
                              <span className="starci-core-checklist-lead" aria-hidden="true">
                                  <span
                                      className="starci-core-checklist-mark"
                                      data-grammar-tone={isLoading ? undefined : itemTone}
                                      data-grammar-skeleton={isLoading ? "true" : undefined}
                                  >
                                      {isLoading ? null : <Icon source={Glyph} usage="text" />}
                                  </span>
                              </span>
                              <span className="starci-core-checklist-body">
                                  <span className="starci-core-checklist-label">
                                      {isLoading ? <SkeletonPlaceholder>{item.label}</SkeletonPlaceholder> : item.label}
                                  </span>
                                  {item.description === undefined ? null : (
                                      <span className="starci-core-checklist-description">
                                          {isLoading ? <SkeletonPlaceholder>{item.description}</SkeletonPlaceholder> : item.description}
                                      </span>
                                  )}
                              </span>
                          </li>
                      )
                  })}
        </ul>
    )
    return slides ? <div className="starci-core-checklist-view" data-grammar-in-bento="">{list}</div> : list
}

export const CheckList = withRegionLoading(CheckListInner)
