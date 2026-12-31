// The words the gallery shows, by locale (contexts/app/brand.md): `vi` and `en` have a table, any other locale reads `en`.
import type { ShapeStatus } from "./shape.ts"

export interface Labels {
    readonly title: string
    readonly clear: string
    readonly shapeKinds: Readonly<Record<"block" | "page" | "layout" | "overlay", string>>
    /** "24 blocks, 71 shapes" under the name of a kind: how many of that kind. */
    readonly shapeKindCount: Readonly<Record<"block" | "page" | "layout" | "overlay", string>>
    readonly shapeThingCount: string
    readonly shapeParts: string
    readonly shapeCovers: string
    readonly shapeNotDrawn: string
    readonly shapeDrawing: string
    readonly bookSheet: string
    readonly shapeWidthOnly: string
    readonly shapeCount: string
    readonly shapeReviewBy: string
    readonly shapeAsks: string
    readonly bookLooked: string
    readonly shapeReviewWaits: string
    readonly shapeNoReview: string
    readonly shapeNoFinding: string
    readonly shapeVerdicts: Readonly<Record<"open" | "fixed" | "kept", string>>
    readonly shapeChosen: string
    readonly shapeNotChosen: string
    readonly shapeStatuses: Readonly<Record<ShapeStatus, string>>
    readonly shapeOpenCount: string
    readonly shapeNoMatch: string
    readonly shapeClear: string
    readonly shapeShrink: string
    readonly shapePrevious: string
    readonly shapeNext: string
    readonly shapeRecord: string
    readonly shapePlaces: Readonly<Record<string, string>>
    /** The frame of the book: its menu, search and notes. */
    readonly bookMenu: string
    readonly bookCollapse: string
    readonly bookExpand: string
    readonly bookReview: string
    readonly bookAreas: string
    readonly bookSearch: string
    readonly bookResults: string
    readonly bookBack: string
    readonly bookMore: string
    readonly bookClose: string
    readonly bookPictures: string
    readonly bookNotes: string
    readonly bookSettled: string
    readonly bookWidths: string
    readonly bookWide: string
    readonly bookNarrow: string
    readonly bookTiles: string
    readonly bookNth: string
    readonly bookPreviousShape: string
    readonly bookNextShape: string
    readonly bookOpenFault: string
}

export const LABELS = Object.freeze({
    en: {
        title: "{app} gallery",
        clear: "Clear",
        shapeKinds: { block: "Blocks", page: "Pages", layout: "Layouts", overlay: "Overlays" },
        shapeKindCount: { block: "{n} blocks", page: "{n} pages", layout: "{n} layouts", overlay: "{n} overlays" },
        shapeThingCount: "{n} things",
        shapeParts: "Made of: {parts}",
        shapeCovers: "Also: {cases}",
        shapeNotDrawn: "Cannot be drawn: {why}",
        shapeDrawing: "Drawing from the code…",
        bookSheet: "All shapes side by side",
        shapeAsks: "A question for the owner",
        bookLooked: "Looked at on {date}",
        shapeWidthOnly: "Stands at {width} only",
        shapeCount: "{n} shapes",
        shapeReviewBy: "Reviewed by {reviewer}",
        shapeReviewWaits: "Handed out for review, not written yet",
        shapeNoReview: "Not reviewed yet",
        shapeNoFinding: "Nothing found",
        shapeVerdicts: { open: "Open", fixed: "Fixed", kept: "Kept" },
        shapeChosen: "Chosen",
        shapeNotChosen: "Not chosen",
        shapeStatuses: { none: "Not reviewed", waiting: "Waiting for its reviewer", owner: "Waiting for the owner", open: "Faults open", stale: "To be reviewed again", reviewed: "Reviewed" },
        shapeOpenCount: "{n} faults open",
        shapeNoMatch: "Nothing matches",
        shapeClear: "Clear the search",
        shapeShrink: "Close",
        shapePrevious: "Previous",
        shapeNext: "Next",
        shapeRecord: "Why it is drawn so",
        shapePlaces: { frame: "Frame", open: "Open", setting: "A row with its value", accordion: "Folded", dialog: "In a dialog", drawer: "In a drawer", page: "Its own page", omitted: "Left out" },
        bookMenu: "Contents",
        bookCollapse: "Narrow the menu",
        bookExpand: "Widen the menu",
        bookReview: "Review",
        bookAreas: "Area",
        bookSearch: "Search",
        bookResults: "Search results",
        bookBack: "Back",
        bookMore: "More",
        bookClose: "Close",
        bookPictures: "Shapes",
        bookNotes: "Notes",
        bookSettled: "Settled",
        bookWidths: "Screen width",
        bookWide: "Desktop",
        bookNarrow: "Phone",
        bookTiles: "{n} shapes, press one to enlarge it",
        bookNth: "Shape {n} of {total}",
        bookPreviousShape: "Previous shape",
        bookNextShape: "Next shape",
        bookOpenFault: "Open: {says}",
    },
    vi: {
        title: "Thư viện giao diện {app}",
        clear: "Xóa",
        shapeKinds: { block: "Khối", page: "Trang", layout: "Khung", overlay: "Hộp thoại" },
        shapeKindCount: { block: "{n} khối", page: "{n} trang", layout: "{n} khung", overlay: "{n} hộp thoại" },
        shapeThingCount: "{n} mục",
        shapeParts: "Gồm: {parts}",
        shapeCovers: "Dùng chung cho: {cases}",
        shapeNotDrawn: "Không vẽ được: {why}",
        shapeDrawing: "Đang vẽ từ code…",
        bookSheet: "Xem mọi trạng thái cạnh nhau",
        shapeAsks: "Câu hỏi cho chủ",
        bookLooked: "Soi ngày {date}",
        shapeWidthOnly: "Chỉ có ở {width}",
        shapeCount: "{n} trạng thái",
        shapeReviewBy: "{reviewer} soi",
        shapeReviewWaits: "Đã giao soi, chưa ghi kết quả",
        shapeNoReview: "Chưa soi",
        shapeNoFinding: "Không thấy lỗi nào",
        shapeVerdicts: { open: "Còn lỗi", fixed: "Đã sửa", kept: "Giữ lại" },
        shapeChosen: "Chọn",
        shapeNotChosen: "Không chọn",
        shapeStatuses: { none: "Chưa soi", waiting: "Đang chờ soi", owner: "Chờ bạn quyết", open: "Còn lỗi", stale: "Cần soi lại", reviewed: "Đã đạt" },
        shapeOpenCount: "Còn {n} lỗi",
        shapeNoMatch: "Không có mục nào khớp",
        shapeClear: "Bỏ tìm",
        shapeShrink: "Đóng",
        shapePrevious: "Trước",
        shapeNext: "Sau",
        shapeRecord: "Vì sao vẽ thế",
        shapePlaces: { frame: "Khung trang", open: "Mở sẵn", setting: "Một dòng kèm giá trị", accordion: "Gấp lại", dialog: "Trong hộp thoại", drawer: "Trong ngăn kéo", page: "Trang riêng", omitted: "Đã bỏ" },
        bookMenu: "Mục lục",
        bookCollapse: "Thu nhỏ menu",
        bookExpand: "Mở rộng menu",
        bookReview: "Nhận xét",
        bookAreas: "Khu",
        bookSearch: "Tìm kiếm",
        bookResults: "Kết quả tìm",
        bookBack: "Quay lại",
        bookMore: "Thêm",
        bookClose: "Đóng",
        bookPictures: "Trạng thái",
        bookNotes: "Nhận xét",
        bookSettled: "Đã xử lý",
        bookWidths: "Cỡ màn",
        bookWide: "Máy tính",
        bookNarrow: "Điện thoại",
        bookTiles: "{n} trạng thái, bấm để phóng to",
        bookNth: "Trạng thái {n} trên {total}",
        bookPreviousShape: "Trạng thái trước",
        bookNextShape: "Trạng thái sau",
        bookOpenFault: "Còn lỗi: {says}",
    },
} satisfies Record<string, Labels>)

/** The words of a locale (`en` when it has no table). */
export const labelsFor = (locale: string): Labels => (locale === "vi" ? LABELS.vi : LABELS.en)

/** The supported gallery language for a declared default locale (`vi-VN` reads as `vi`); `en` when the locale is undeclared or not in the table. */
export function galleryLocale(declared: string | null | undefined): string {
    const primary = (declared ?? "").trim().toLowerCase().split(/[-_]/u)[0] ?? ""
    return Object.hasOwn(LABELS, primary) ? primary : "en"
}

export const fill = (text: string, values: Readonly<Record<string, string | number>>): string => text.replace(/\{(\w+)\}/gu, (_all, key: string) => String(values[key] ?? ""))

/** A label for display with its first letter in capitals, by the locale's own rules (`đăng nhập` reads `Đăng nhập`); the folder name or id it came from is never changed. */
export function capitalize(text: string, locale: string): string {
    const [first = ""] = text
    return first === "" ? text : first.toLocaleUpperCase(locale) + text.slice(first.length)
}
