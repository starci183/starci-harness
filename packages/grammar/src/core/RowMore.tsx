"use client"

import { Button as HeroButton } from "@heroui/react"
import { Icon } from "./leaf/Icon/index.js"
import { TablerDots } from "./leaf/Icon/tabler.js"

export type RowMoreProps = {
    /** The accessible name ("Thêm thao tác: Bảng giá dịch vụ"). */
    readonly label: string
    /** `nav`: inside a nav item (a FileTree row, a SidePanel list row), the nav item's action box (28); `control` (default): the control size (40). */
    readonly size?: "nav" | "control"
}

/**
 * The "..." of a row's menu (0.64.45, owner 2026-12-02: "3 chấm cuối phải là icon as link"): HeroUI's own ghost icon-only Button, a bare
 * 16 glyph with no border and no fill until the vendor's hover tint, never one of the Button's three plates (it is a row's quiet affordance,
 * not an action of the view; `Button` and `IconButton` keep exactly primary, border and danger). A row shows it on hover and on focus inside
 * the row, keeps it shown while its menu is open, and always shows it where nothing can hover (`(hover: none)`); hidden, it keeps its box and
 * its place in the tab order, so Tab reaches it and the focus shows it. It is a React Aria pressable: a `DropdownMenu` trigger as given.
 * Contract: A11Y-2 (named by the app's label).
 */
export const RowMore = ({ label, size = "control" }: RowMoreProps) => (
    <HeroButton variant="ghost" size="sm" isIconOnly aria-label={label} className="starci-core-row-more" data-component="RowMore" data-size={size} data-contract="A11Y-2">
        <Icon source={TablerDots} usage="control" />
    </HeroButton>
)
