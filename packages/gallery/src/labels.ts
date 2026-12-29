// The words the gallery shows, by locale (contexts/media/gallery/language.yaml): `vi` and `en` have a table, any other locale reads `en`. The field names of a screen's note
// (`Vì sao`, `Luật`, `Grammar`) are the owner's and stay as written in both.
import type { ShapeStatus } from "./shape.ts"

export interface Labels {
    readonly title: string
    readonly counts: string
    readonly countsMatches: string
    readonly countsNotCoded: string
    readonly countsUnrecorded: string
    readonly countsDiffers: string
    readonly countsStale: string
    readonly hidden: string
    readonly width: string
    readonly view: string
    readonly viewSide: string
    readonly viewSlider: string
    readonly viewShot: string
    readonly viewDesign: string
    readonly viewCompare: string
    readonly viewOnion: string
    readonly viewDiff: string
    readonly onionOpacity: string
    readonly reasonNoDesign: string
    readonly reasonNoShot: string
    readonly statusDrafted: string
    readonly statusApproved: string
    readonly screens: string
    readonly flows: string
    readonly search: string
    readonly noScreens: string
    readonly empty: string
    readonly statusMatches: string
    readonly statusDiffers: string
    readonly statusStale: string
    readonly statusNotBuilt: string
    /** The chip of a pending screen; `{reason}` is the reason design.json records. */
    readonly statusPending: string
    readonly statusUnrecorded: string
    readonly statusCodedOnly: string
    readonly unrecordedHint: string
    readonly designApproved: string
    readonly legend: string
    readonly statusNone: string
    readonly design: string
    readonly shot: string
    readonly noDesign: string
    readonly noShot: string
    readonly noShotAtWidth: string
    readonly slider: string
    readonly states: string
    readonly stateBase: string
    readonly stateDetail: string
    readonly stateEmpty: string
    readonly stateFirstVisit: string
    readonly stateLoading: string
    readonly stateError: string
    readonly stateNoMatch: string
    readonly stateEditing: string
    readonly explain: string
    readonly hideExplain: string
    readonly paneDesign: string
    readonly paneShot: string
    readonly regions: string
    readonly problems: string
    readonly close: string
    readonly zoomIn: string
    readonly zoomOut: string
    readonly zoomFit: string
    readonly openFrame: string
    readonly pane: string
    readonly showExplain: string
    readonly summary: string
    readonly codeFiles: string
    readonly sectionShows: string
    readonly sectionWhy: string
    readonly sectionActions: string
    readonly sectionPlace: string
    readonly sectionAnswer: string
    readonly sectionTo: string
    readonly urgent: string
    readonly workspace: string
    readonly form: string
    readonly placeFrame: string
    readonly placeOpen: string
    readonly placeSetting: string
    readonly placeAccordion: string
    readonly placeDialog: string
    readonly placeDrawer: string
    readonly placePage: string
    readonly placeOmitted: string
    readonly sectionStates: string
    readonly needsApi: string
    readonly considered: string
    readonly chosen: string
    readonly rejected: string
    readonly audit: string
    readonly auditBuilder: string
    readonly auditAuditor: string
    readonly auditRound: string
    readonly auditLens: string
    readonly auditNotes: string
    readonly auditNone: string
    readonly needsOwner: string
    readonly verdictPass: string
    readonly verdictFixed: string
    readonly verdictOpen: string
    readonly lensOrder: string
    readonly lensLayout: string
    readonly lensActionable: string
    readonly lensLive: string
    readonly lensWords: string
    readonly lensStates: string
    readonly lensTruth: string
    readonly flagNone: string
    readonly flagFew: string
    readonly flagOpen: string
    readonly flagOwner: string
    readonly flaggedOnly: string
    readonly flaggedCount: string
    readonly noExplain: string
    readonly noRegions: string
    readonly problemMissing: string
    readonly problemUnclear: string
    readonly intro: string
    readonly openDev: string
    readonly board: string
    readonly route: string
    readonly galleryId: string
    readonly noFlows: string
    readonly linksHeading: string
    readonly openScreen: string
    readonly clear: string
    readonly back: string
    readonly shapesView: string
    readonly shapeKinds: Readonly<Record<"block" | "page" | "layout" | "overlay", string>>
    /** "24 blocks, 71 shapes" under the name of a kind: how many of that kind. */
    readonly shapeKindCount: Readonly<Record<"block" | "page" | "layout" | "overlay", string>>
    readonly shapeThingCount: string
    readonly shapeParts: string
    readonly shapeCovers: string
    readonly shapeNoShot: string
    readonly shapeWidthOnly: string
    readonly shapeCount: string
    readonly shapeReviewBy: string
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
    readonly shapeEnlarge: string
    readonly shapeShrink: string
    readonly shapeDesktop: string
    readonly shapePhone: string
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
    readonly bookAlso: string
    readonly bookSearch: string
    readonly bookResults: string
    readonly bookTakenAt: string
    readonly bookBack: string
    readonly bookMore: string
    readonly bookClose: string
    readonly bookPictures: string
    readonly bookNotes: string
    readonly bookRounds: string
    readonly bookRoundsLast: string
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
        counts: "{total} screens",
        countsMatches: "{n} match",
        countsNotCoded: "{n} not coded",
        countsUnrecorded: "{n} not recorded",
        countsDiffers: "{n} differ",
        countsStale: "{n} stale",
        hidden: "{n} screens hidden (no screen.yaml)",
        width: "Width",
        view: "View",
        viewSide: "Side by side",
        viewSlider: "Slider",
        viewShot: "Shot",
        viewDesign: "Design",
        viewCompare: "Compare",
        viewOnion: "Onion skin",
        viewDiff: "Difference",
        onionOpacity: "Shot opacity",
        reasonNoDesign: "No design frame at this width, so there is nothing to compare with.",
        reasonNoShot: "No shot at this width yet, so there is nothing to compare with.",
        statusDrafted: "Drawn, awaiting approval",
        statusApproved: "Approved, not coded",
        screens: "Screens",
        flows: "Flow map",
        search: "Search screens",
        noScreens: "No screens match.",
        empty: "No screens yet. Put the shots and screen.yaml in gallery/pages/<area>/<screen>/",
        statusMatches: "Matches the design",
        statusDiffers: "Built, differs",
        statusStale: "Stale shot",
        statusNotBuilt: "Drawn, not coded",
        statusPending: "Pending: {reason}",
        statusUnrecorded: "Coded, not recorded",
        statusCodedOnly: "Coded, no design drawn",
        unrecordedHint: "Drawn and coded, but design.json has no entry for this page: record it (contexts/media/canvas/manifest.yaml, contexts/media/ui-change/order.yaml).",
        designApproved: "Approved design",
        legend: "Legend",
        statusNone: "No design yet",
        design: "Design",
        shot: "Real shot",
        noDesign: "No design frame for this screen.",
        noShot: "No shot yet.",
        noShotAtWidth: "No shot at this width.",
        slider: "Compare design and shot",
        states: "States",
        stateBase: "list",
        stateDetail: "detail",
        stateEmpty: "empty",
        stateFirstVisit: "first visit",
        stateLoading: "loading",
        stateError: "error",
        stateNoMatch: "no match",
        stateEditing: "editing",
        explain: "Explanation",
        hideExplain: "Hide explanation",
        paneDesign: "Design",
        paneShot: "Shot",
        regions: "Regions",
        problems: "{n} to fix",
        close: "Close",
        zoomIn: "Zoom in",
        zoomOut: "Zoom out",
        zoomFit: "Fit",
        openFrame: "Open full size",
        pane: "Show",
        showExplain: "Show explanation",
        summary: "What it is for",
        codeFiles: "Built in",
        sectionShows: "Shows",
        sectionWhy: "Why",
        sectionActions: "Actions",
        sectionPlace: "Place",
        sectionAnswer: "Closed row shows",
        sectionTo: "Now at",
        urgent: "urgent",
        workspace: "Working surface",
        form: "A page to fill in",
        placeFrame: "page frame",
        placeOpen: "open",
        placeSetting: "setting row",
        placeAccordion: "accordion",
        placeDialog: "dialog",
        placeDrawer: "drawer",
        placePage: "own page",
        placeOmitted: "not drawn",
        sectionStates: "States",
        needsApi: "needs API",
        considered: "Options considered",
        chosen: "chosen",
        rejected: "rejected",
        audit: "Audit",
        auditBuilder: "Builder",
        auditAuditor: "Auditor",
        auditRound: "Round {n}",
        auditLens: "Lens",
        auditNotes: "Notes",
        auditNone: "not audited yet (grandfathered)",
        needsOwner: "Needs owner",
        verdictPass: "pass",
        verdictFixed: "fixed",
        verdictOpen: "open",
        lensOrder: "Order",
        lensLayout: "Layout",
        lensActionable: "Actionable",
        lensLive: "Live",
        lensWords: "Words",
        lensStates: "States",
        lensTruth: "Truth",
        flagNone: "no audit",
        flagFew: "fewer than 2 audit rounds",
        flagOpen: "open lens in the latest round",
        flagOwner: "needs owner",
        flaggedOnly: "Flagged only",
        flaggedCount: "{n} flagged",
        noExplain: "This screen has no explanation yet.",
        noRegions: "BUG: no region yet",
        problemMissing: "missing {field}",
        problemUnclear: "{field} is unclear or wrong",
        intro: "Overview",
        openDev: "Open on dev",
        board: "Design canvas",
        route: "Route",
        galleryId: "Gallery id",
        noFlows: "No flow yet. Name flows in gallery/flows.json and mark hotspots in a screen links.json.",
        linksHeading: "Links between screens",
        openScreen: "Open {to}",
        clear: "Clear",
        back: "Back to screens",
        shapesView: "Shapes",
        shapeKinds: { block: "Blocks", page: "Pages", layout: "Layouts", overlay: "Overlays" },
        shapeKindCount: { block: "{n} blocks", page: "{n} pages", layout: "{n} layouts", overlay: "{n} overlays" },
        shapeThingCount: "{n} things",
        shapeParts: "Made of: {parts}",
        shapeCovers: "Also: {cases}",
        shapeNoShot: "Not shot yet at {width}",
        shapeWidthOnly: "Stands at {width} only",
        shapeCount: "{n} shapes",
        shapeReviewBy: "{reviewer} reviewed what {builder} built",
        shapeReviewWaits: "The last round waits for its reviewer",
        shapeNoReview: "Not reviewed yet",
        shapeNoFinding: "Nothing found",
        shapeVerdicts: { open: "Open", fixed: "Fixed", kept: "Kept" },
        shapeChosen: "Chosen",
        shapeNotChosen: "Not chosen",
        shapeStatuses: { none: "Not reviewed", waiting: "Waiting for its reviewer", owner: "Waiting for the owner", open: "Faults open", stale: "To be reviewed again", reviewed: "Reviewed" },
        shapeOpenCount: "{n} faults open",
        shapeNoMatch: "Nothing matches",
        shapeClear: "Clear the search",
        shapeEnlarge: "Enlarge the picture",
        shapeShrink: "Close",
        shapeDesktop: "Desktop, 1440",
        shapePhone: "Phone, 390",
        shapePrevious: "Previous",
        shapeNext: "Next",
        shapeRecord: "Why it is drawn so",
        shapePlaces: { frame: "Frame", open: "Open", setting: "A row with its value", accordion: "Folded", dialog: "In a dialog", drawer: "In a drawer", page: "Its own page", omitted: "Left out" },
        bookMenu: "Contents",
        bookCollapse: "Narrow the menu",
        bookExpand: "Widen the menu",
        bookReview: "Review",
        bookAreas: "Area",
        bookAlso: "More views",
        bookSearch: "Search",
        bookResults: "Search results",
        bookTakenAt: "Shot at {at}",
        bookBack: "Back",
        bookMore: "More",
        bookClose: "Close",
        bookPictures: "Pictures",
        bookNotes: "Notes",
        bookRounds: "{n} rounds",
        bookRoundsLast: "{n} rounds, last on {date}",
        bookSettled: "Settled",
        bookWidths: "Screen width",
        bookWide: "Desktop",
        bookNarrow: "Phone",
        bookTiles: "{n} shapes, press a picture to enlarge it",
        bookNth: "Shape {n} of {total}",
        bookPreviousShape: "Previous shape",
        bookNextShape: "Next shape",
        bookOpenFault: "Open: {says}",
    },
    vi: {
        title: "Thư viện ảnh {app}",
        counts: "{total} màn",
        countsMatches: "{n} khớp",
        countsNotCoded: "{n} chưa code",
        countsUnrecorded: "{n} chưa ghi duyệt",
        countsDiffers: "{n} lệch",
        countsStale: "{n} ảnh cũ",
        hidden: "{n} màn bị ẩn (thiếu screen.yaml)",
        width: "Độ rộng",
        view: "Xem",
        viewSide: "Cạnh nhau",
        viewSlider: "Trượt so",
        viewShot: "Ảnh thật",
        viewDesign: "Bản vẽ",
        viewCompare: "Đối chiếu",
        viewOnion: "Phủ mờ",
        viewDiff: "Chênh lệch",
        onionOpacity: "Độ mờ của ảnh thật",
        reasonNoDesign: "Chưa có khung bản vẽ ở độ rộng này nên chưa đối chiếu được.",
        reasonNoShot: "Chưa có ảnh ở độ rộng này nên chưa đối chiếu được.",
        statusDrafted: "Bản vẽ, chờ duyệt",
        statusApproved: "Đã duyệt, chưa code",
        screens: "Màn hình",
        flows: "Bản đồ luồng",
        search: "Tìm màn hình",
        noScreens: "Không có màn hình nào khớp.",
        empty: "Chưa có màn hình nào. Đặt ảnh và screen.yaml vào gallery/pages/<area>/<screen>/",
        statusMatches: "Khớp bản vẽ",
        statusDiffers: "Đã code, còn lệch",
        statusStale: "Ảnh đã cũ",
        statusNotBuilt: "Có bản vẽ, chưa code",
        statusPending: "Chờ: {reason}",
        statusUnrecorded: "Đã code, chưa ghi duyệt",
        statusCodedOnly: "Đã code, chưa có bản vẽ",
        unrecordedHint: "Đã có bản vẽ và đã code, nhưng design.json chưa có mục cho trang này: hãy ghi lại (contexts/media/canvas/manifest.yaml, contexts/media/ui-change/order.yaml).",
        designApproved: "Bản vẽ đã duyệt",
        legend: "Chú giải",
        statusNone: "Chưa có bản vẽ",
        design: "Bản vẽ",
        shot: "Ảnh thật",
        noDesign: "Màn này chưa có khung vẽ.",
        noShot: "Chưa có ảnh.",
        noShotAtWidth: "Không có ảnh ở độ rộng này.",
        slider: "So bản vẽ và ảnh",
        states: "Trạng thái",
        stateBase: "danh sách",
        stateDetail: "chi tiết",
        stateEmpty: "trống",
        stateFirstVisit: "lần đầu",
        stateLoading: "đang tải",
        stateError: "lỗi",
        stateNoMatch: "không khớp",
        stateEditing: "đang soạn",
        explain: "Giải thích",
        hideExplain: "Ẩn giải thích",
        paneDesign: "Bản vẽ",
        paneShot: "Ảnh thật",
        regions: "Các vùng",
        problems: "{n} chỗ cần sửa",
        close: "Đóng",
        zoomIn: "Phóng to",
        zoomOut: "Thu nhỏ",
        zoomFit: "Vừa khung",
        openFrame: "Mở cỡ đầy đủ",
        pane: "Hiện",
        showExplain: "Hiện giải thích",
        summary: "Dùng để làm gì",
        codeFiles: "Code",
        sectionShows: "Hiển thị",
        sectionWhy: "Vì sao",
        sectionActions: "Thao tác",
        sectionPlace: "Chỗ đứng",
        sectionAnswer: "Dòng đóng ghi",
        sectionTo: "Nay ở",
        urgent: "cần xử lý ngay",
        workspace: "Trang làm việc",
        form: "Trang để điền",
        placeFrame: "khung trang",
        placeOpen: "mở sẵn",
        placeSetting: "dòng cài đặt",
        placeAccordion: "mục gập",
        placeDialog: "hộp thoại",
        placeDrawer: "ngăn kéo",
        placePage: "trang riêng",
        placeOmitted: "không vẽ",
        sectionStates: "Trạng thái",
        needsApi: "cần API",
        considered: "Phương án đã cân nhắc",
        chosen: "chọn",
        rejected: "bỏ",
        audit: "Audit",
        auditBuilder: "Người làm",
        auditAuditor: "Người audit",
        auditRound: "Vòng {n}",
        auditLens: "Góc nhìn",
        auditNotes: "Ghi chú",
        auditNone: "chưa audit (grandfathered)",
        needsOwner: "Cần chủ dự án quyết",
        verdictPass: "đạt",
        verdictFixed: "đã sửa",
        verdictOpen: "còn mở",
        lensOrder: "Thứ tự",
        lensLayout: "Bố cục",
        lensActionable: "Thao tác được",
        lensLive: "Trạng thái sống",
        lensWords: "Từ ngữ",
        lensStates: "Các trạng thái",
        lensTruth: "Dữ liệu thật",
        flagNone: "chưa audit",
        flagFew: "dưới 2 vòng audit",
        flagOpen: "vòng mới nhất còn góc nhìn mở",
        flagOwner: "cần chủ dự án quyết",
        flaggedOnly: "Chỉ màn cần xem",
        flaggedCount: "{n} cần xem",
        noExplain: "Màn này chưa có giải thích.",
        noRegions: "LỖI: chưa có vùng nào",
        problemMissing: "thiếu {field}",
        problemUnclear: "{field} chưa rõ hoặc sai",
        intro: "Tổng quan",
        openDev: "Mở trên dev",
        board: "Canvas thiết kế",
        route: "Route",
        galleryId: "Mã gallery",
        noFlows: "Chưa có luồng. Đặt tên luồng trong gallery/flows.json và đánh dấu vùng bấm trong links.json của màn hình.",
        linksHeading: "Liên kết giữa các màn hình",
        openScreen: "Mở {to}",
        clear: "Xóa",
        back: "Về danh sách màn",
        shapesView: "Shape",
        shapeKinds: { block: "Khối", page: "Trang", layout: "Khung", overlay: "Hộp thoại" },
        shapeKindCount: { block: "{n} khối", page: "{n} trang", layout: "{n} khung", overlay: "{n} hộp thoại" },
        shapeThingCount: "{n} mục",
        shapeParts: "Gồm: {parts}",
        shapeCovers: "Dùng chung cho: {cases}",
        shapeNoShot: "Chưa chụp ở {width}",
        shapeWidthOnly: "Chỉ có ở {width}",
        shapeCount: "{n} trạng thái",
        shapeReviewBy: "{reviewer} soi bản {builder} làm",
        shapeReviewWaits: "Vòng cuối đang chờ người soi",
        shapeNoReview: "Chưa soi",
        shapeNoFinding: "Không thấy lỗi nào",
        shapeVerdicts: { open: "Còn lỗi", fixed: "Đã sửa", kept: "Giữ lại" },
        shapeChosen: "Chọn",
        shapeNotChosen: "Không chọn",
        shapeStatuses: { none: "Chưa soi", waiting: "Đang chờ soi", owner: "Chờ bạn quyết", open: "Còn lỗi", stale: "Cần soi lại", reviewed: "Đã đạt" },
        shapeOpenCount: "Còn {n} lỗi",
        shapeNoMatch: "Không có mục nào khớp",
        shapeClear: "Bỏ tìm",
        shapeEnlarge: "Phóng to ảnh",
        shapeShrink: "Đóng",
        shapeDesktop: "Máy tính, 1440",
        shapePhone: "Điện thoại, 390",
        shapePrevious: "Trước",
        shapeNext: "Sau",
        shapeRecord: "Vì sao vẽ thế",
        shapePlaces: { frame: "Khung trang", open: "Mở sẵn", setting: "Một dòng kèm giá trị", accordion: "Gấp lại", dialog: "Trong hộp thoại", drawer: "Trong ngăn kéo", page: "Trang riêng", omitted: "Đã bỏ" },
        bookMenu: "Mục lục",
        bookCollapse: "Thu nhỏ menu",
        bookExpand: "Mở rộng menu",
        bookReview: "Nhận xét",
        bookAreas: "Khu",
        bookAlso: "Xem thêm",
        bookSearch: "Tìm kiếm",
        bookResults: "Kết quả tìm",
        bookTakenAt: "Chụp lúc {at}",
        bookBack: "Quay lại",
        bookMore: "Thêm",
        bookClose: "Đóng",
        bookPictures: "Hình",
        bookNotes: "Nhận xét",
        bookRounds: "Soi {n} vòng",
        bookRoundsLast: "Soi {n} vòng, lần cuối {date}",
        bookSettled: "Đã xử lý",
        bookWidths: "Cỡ màn",
        bookWide: "Máy tính",
        bookNarrow: "Điện thoại",
        bookTiles: "{n} trạng thái, bấm hình để phóng to",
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
