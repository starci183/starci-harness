"use client"

import { Button as HeroButton } from "@heroui/react"
import { Icon } from "./leaf/Icon/index.js"
import { TablerDots } from "./leaf/Icon/tabler.js"

export type RowMoreProps = {
    /** The accessible name ("Thêm thao tác: Bảng giá dịch vụ"). */
    readonly label: string
}

/**
 * The "..." of a row's menu (0.64.46, owner 2026-12-02: "3 chấm cuối phải là icon as link"): HeroUI's own ghost icon-only Button, a bare
 * 16 glyph with no border and no fill until the vendor's hover tint, never one of the Button's three plates (it is a row's quiet affordance,
 * not an action of the view; `Button` and `IconButton` keep exactly primary, border and danger). A row shows it on hover and on focus inside
 * the row, keeps it shown while its menu is open, and always shows it where nothing can hover (`(hover: none)`); hidden, it keeps its box and
 * its place in the tab order, so Tab reaches it and the focus shows it. It is a React Aria pressable: a `DropdownMenu` trigger as given.
 * It is the one control size, 40, in a list row and inside a nav item alike (0.64.49, DNA-COMMON-ONE-CONTROL-SIZE: the `size="nav"` 28 box is gone, the
 * nav item is 40 tall). Contract: A11Y-2 (named by the app's label).
 */
export const RowMore = ({ label }: RowMoreProps) => (
    <HeroButton variant="ghost" size="md" isIconOnly aria-label={label} className="starci-core-row-more" data-component="RowMore" data-size="control" data-contract="A11Y-2">
        <Icon source={TablerDots} usage="control" />
    </HeroButton>
)
