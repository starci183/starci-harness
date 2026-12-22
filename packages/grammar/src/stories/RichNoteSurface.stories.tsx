import type { Meta, StoryObj } from "@storybook/react-vite"
import { RICH_NOTE_CLASS as N } from "../core/ext/markdown/index.js"
import { RichNoteSurface } from "../core/ext/markdown/react/index.js"
import "../core/ext/markdown/styles.css"

/**
 * RichNoteSurface: a note being edited. The editor is the app's; this story stands in for one with the nodes it would draw, named with
 * `RICH_NOTE_CLASS`.
 */
const meta: Meta = { title: "Surfaces/RichNoteSurface" }
export default meta
type Story = StoryObj

const Note = () => (
    <div>
        <div className={N.content}>
            <div className={N.properties} contentEditable={false}>
                <span className={N.propertyKey}>Thời lượng</span>
                <span className={N.propertyValue}>45 phút</span>
                <span className={N.propertyKey}>Giá</span>
                <span className={N.propertyValue}>320.000đ</span>
            </div>
            <h1>Quy trình chăm sóc da</h1>
            <p>
                Đọc <span className={N.chip}><span className={N.chipLabel}>Bảng giá</span></span>, hồ sơ{" "}
                <span className={N.chip} data-kind="record"><span className={N.chipLabel}>Chị Lan</span></span> và{" "}
                <span className={N.chip} data-missing="true"><span className={N.chipLabel}>Ghi chú chưa có</span></span>{" "}
                <span className={N.tag}>#da-nhạy-cảm</span>
            </p>
            <h2>Các bước</h2>
            <ul><li><p>Tẩy trang bằng <code>micellar</code></p></li><li><p>Rửa mặt</p></li></ul>
            <ul data-type="taskList">
                <li data-checked="true"><label><input type="checkbox" defaultChecked aria-label="Khử khuẩn dụng cụ" /></label><div><p>Khử khuẩn dụng cụ</p></div></li>
                <li data-checked="false"><label><input type="checkbox" aria-label="Hỏi dị ứng" /></label><div><p>Hỏi dị ứng</p></div></li>
            </ul>
            <blockquote data-callout="warning" data-tone="warning">
                <p><span className={N.calloutMark}>[!warning]</span><span className={N.calloutTitle}> Dị ứng</span></p>
                <p>Thử trên cổ tay trước 10 phút.</p>
            </blockquote>
            <div className="tableWrapper">
                <table><tbody>
                    <tr><th><p>Gói</p></th><th><p>Giá</p></th></tr>
                    <tr><td><p>Cơ bản</p></td><td><p>320.000đ</p></td></tr>
                    <tr><td><p>Chuyên sâu</p></td><td><p>550.000đ</p></td></tr>
                </tbody></table>
            </div>
            <blockquote><p>Khách quay lại sau 3 tuần.</p></blockquote>
            <hr />
            <pre><code>ghi_chu: theo ca</code></pre>
        </div>
    </div>
)

/** Every part of a note, as an editor draws it. */
export const Parts: Story = {
    render: () => <RichNoteSurface><Note /></RichNoteSurface>,
    play: async ({ canvasElement }) => {
        if (canvasElement.querySelector('[data-component="RichNoteSurface"] [data-rich-note-scroller]') === null) throw new Error("RichNoteSurface must draw its scroller")
    },
}
