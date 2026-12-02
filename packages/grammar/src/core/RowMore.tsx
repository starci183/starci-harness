"use client"

import { IconButton } from "./leaf/IconButton/index.js"
import { TablerDots } from "./leaf/Icon/tabler.js"

export type RowMoreProps = {
    /** The accessible name ("Thêm thao tác: Bảng giá dịch vụ"). */
    readonly label: string
}

/**
 * The "..." of a row's menu (0.64.46, owner 2026-12-02: "3 chấm cuối phải là icon as link"): since 0.64.51 it is `IconButton variant="link"`, the
 * Button's fourth look (no plate, muted ink, the hover tint and the focus ring, accent ink while pressed), its glyph 16. A row shows it on hover and on
 * focus inside the row, keeps it shown while its menu is open, and always shows it where nothing can hover (`(hover: none)`); hidden, it keeps its box
 * and its place in the tab order, so Tab reaches it and the focus shows it. It is a React Aria pressable: a `DropdownMenu` trigger as given. It is the
 * one control size, 40, in a list row and inside a nav item alike (0.64.49, DNA-COMMON-ONE-CONTROL-SIZE).
 * Contract: A11Y-2 (named by the app's label).
 */
export const RowMore = ({ label }: RowMoreProps) => <IconButton variant="link" part="row-more" source={TablerDots} label={label} />
