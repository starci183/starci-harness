import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { judgeChips, judgeFirstView, type FirstViewFacts } from "./first-view.ts"

const view = (facts: Partial<FirstViewFacts>): FirstViewFacts => ({ regions: [], primaries: [], fields: [], silentRows: [], blanks: [], ...facts })

describe("judgeFirstView: the three pages the owner rejected, and what replaced them", () => {
    test("a lead with every section open breaks the budget", () => {
        const before = view({ regions: ["Việc tiếp theo", "Vì sao là việc này", "Khách quan tâm", "Khách hàng", "Hội thoại", "Hoạt động"], primaries: ["Đổi giai đoạn"] })
        const problems = judgeFirstView(before)
        assert.equal(problems.length, 1)
        assert.match(problems[0] ?? "", /^6 regions stand open/u)
    })
    test("a lead with the waiting quote and the next step open, the rest folded, stands", () => {
        assert.deepEqual(judgeFirstView(view({ regions: ["Chờ bạn duyệt báo giá", "Việc tiếp theo", "Khách hàng", "Lịch sử và nguồn"], primaries: ["Duyệt báo giá"] })), [])
    })
    test("workflow settings with their form standing open break the rule of fields", () => {
        const problems = judgeFirstView(view({ regions: ["Chính sách"], fields: ["Số lần thử lại", "Thời hạn", "Giới hạn credit", "Người duyệt"], primaries: ["Lưu"] }))
        assert.equal(problems.length, 1)
        assert.match(problems[0] ?? "", /^4 fields stand open/u)
    })
    test("the same settings as rows with their values stand", () => {
        assert.deepEqual(judgeFirstView(view({ regions: ["Chính sách", "Kích hoạt"], primaries: ["Chạy ngay"] })), [])
    })
    test("a broken connection with silent rows and two primaries names both", () => {
        const problems = judgeFirstView(view({ regions: ["Kết nối đã mất", "Chi tiết"], primaries: ["Kết nối lại", "Kiểm tra ngay"], silentRows: ["Webhook", "Quyền"] }))
        assert.equal(problems.length, 2)
        assert.match(problems[0] ?? "", /^2 primary commands/u)
        assert.match(problems[1] ?? "", /"Webhook", "Quyền"/u)
    })
    test("the broken connection with one way out and rows that answer stands", () => {
        assert.deepEqual(judgeFirstView(view({ regions: ["Kết nối đã mất", "Kết nối", "Chi tiết"], primaries: ["Kết nối lại"] })), [])
    })
})

describe("judgeFirstView: its limits and exemptions", () => {
    test("the limits themselves stand: four regions, one primary, two loose fields", () => {
        assert.deepEqual(judgeFirstView(view({ regions: ["1", "2", "3", "4"], primaries: ["Lưu"], fields: ["Ghi chú", "Nhãn"] })), [])
    })
    test("a form page is not asked about its fields, only about the rest", () => {
        const facts = view({ regions: ["1", "2", "3", "4", "5"], fields: ["Email", "Tên", "Mật khẩu"] })
        assert.equal(judgeFirstView(facts, { form: "Đăng ký là điền" }).length, 1)
        assert.equal(judgeFirstView(facts, { workspace: "Bảng kéo thả" }).length, 1)
        assert.equal(judgeFirstView(facts, { form: "a", workspace: "b" }).length, 0)
    })
    test("no exemption lifts the one primary", () => {
        assert.equal(judgeFirstView(view({ primaries: ["Lưu", "Gửi"] }), { form: "a", workspace: "b" }).length, 1)
    })
    test("seven settings rows in a pane as tall as the window are an empty slab; the same rows in a surface that hugs them stand", () => {
        const problems = judgeFirstView(view({ blanks: [{ name: "Cài đặt", px: 330 }] }))
        assert.equal(problems.length, 1)
        assert.match(problems[0] ?? "", /"Cài đặt" ends 330px/u)
        assert.deepEqual(judgeFirstView(view({ blanks: [{ name: "Cài đặt", px: 16 }] })), [])
    })
    test("a working area may be empty under its content: a new thread, a bare canvas", () => {
        assert.deepEqual(judgeFirstView(view({ blanks: [{ name: "Chat", px: 500 }] }), { workspace: "Chat với agent" }), [])
    })
})

describe("judgeChips: a chip says how far the work is, and nothing else", () => {
    const row = (name: string, ...chips: readonly (readonly [string, string])[]) => ({ name, chips: chips.map(([words, tone]) => ({ words, tone })) })
    test("runs in different states keep their chips", () => {
        assert.deepEqual(judgeChips([row("Báo giá", ["Đang chạy", "state"]), row("Đối soát", ["Chờ bạn", "state"]), row("Chăm sóc", ["Xong", "state"])]), [])
    })
    test("a level beside the result is a second chip on the row", () => {
        const problems = judgeChips([row("Hai số", ["Dễ", "success"], ["Accepted", "state"]), row("Gửi lại")])
        assert.equal(problems.length, 1)
        assert.match(problems[0] ?? "", /Dễ \+ Accepted/u)
    })
    test("one word on every row says nothing, only from three rows on", () => {
        assert.match(judgeChips([row("a", ["Lỗi", "danger"]), row("b", ["Lỗi", "danger"]), row("c", ["Lỗi", "danger"])])[0] ?? "", /every row wears "Lỗi"/u)
        assert.deepEqual(judgeChips([row("a", ["Lỗi", "danger"]), row("b", ["Lỗi", "danger"])]), [])
    })
    test("a kind in a grey chip is a trait, a paused state is not", () => {
        assert.match(judgeChips([row("booking-api", ["Ứng dụng", "neutral"])])[0] ?? "", /states no progress: "Ứng dụng"/u)
        assert.deepEqual(judgeChips([row("Nhắc lịch", ["Tạm dừng", "state"])]), [])
    })
})
