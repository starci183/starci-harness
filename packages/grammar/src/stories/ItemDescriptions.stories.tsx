import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { BookGlyph, HomeGlyph, Matrix, State } from "./fixtures.js"
import { waitFor } from 'storybook/test';
import { expect } from 'storybook/test';

/** The toolbar applies the selected family's root and packaged stylesheet to every description slot. */
const meta: Meta = { title: "Navigation & Data/Item descriptions" }
export default meta
type Story = StoryObj

const description = "Review the project conversations, shared files and recent decisions before choosing the next step. This longer description keeps its complete accessible text while the visible preview ends with an ellipsis at the selected line count."

const menuEntries: ReadonlyArray<G.DropdownMenuItem> = [
    { id: "default", label: "Default: one line", description, iconSource: HomeGlyph },
    { id: "one", label: "Explicit one line", description, descriptionLines: 1, iconSource: BookGlyph },
    { id: "two", label: "Two lines", description, descriptionLines: 2, iconSource: BookGlyph },
    { id: "three", label: "Three lines", description, descriptionLines: 3, iconSource: BookGlyph },
]

export const Menu: Story = {
    parameters: { grammar: { minHeight: "38rem" } },
    render: () => (
        <Matrix maxWidth={300}>
            <State label="Vendor menu description slots: default, one, two and three lines" direction="column">
                <G.DropdownMenu trigger={<G.Button>Project actions</G.Button>} entries={menuEntries} defaultOpen />
            </State>
        </Matrix>
    ),
}

export const Sidebar: Story = {
    render: () => (
        <Matrix maxWidth={300}>
            <State label="Expanded item descriptions; counts retain their announcements" direction="column">
                <G.Sidebar label="Project navigation" groups={[{ id: "project", items: [
                    { id: "default", label: "Default: one line", description, source: HomeGlyph, badge: 3, badgeLabel: "3 unread conversations" },
                    { id: "one", label: "Explicit one line", description, descriptionLines: 1, source: BookGlyph },
                    { id: "two", label: "Two lines", description, descriptionLines: 2, source: BookGlyph },
                    { id: "three", label: "Three lines", description, descriptionLines: 3, source: BookGlyph },
                    { id: "plain", label: "Label without a description", source: BookGlyph },
                ] }]} />
            </State>
            <State label="Collapsed items retain labels and count tooltips" direction="column">
                <G.Sidebar label="Collapsed project navigation" isCollapsed groups={[{ id: "project", items: [
                    { id: "default", label: "Project conversations", description, source: HomeGlyph, badge: 3, badgeLabel: "3 unread conversations" },
                    { id: "three", label: "Shared files", description, descriptionLines: 3, source: BookGlyph },
                ] }]} />
            </State>
        </Matrix>
    ),
}

export const Select: Story = {
    render: () => (
        <Matrix maxWidth={300}>
            <State label="Open the list to compare option descriptions" direction="column">
                <G.Select label="Project destination" placeholder="Choose a destination" options={[
                    { id: "default", label: "Default: one line", description },
                    { id: "one", label: "Explicit one line", description, descriptionLines: 1 },
                    { id: "two", label: "Two lines", description, descriptionLines: 2 },
                    { id: "three", label: "Three lines", description, descriptionLines: 3 },
                ]} />
            </State>
        </Matrix>
    ),
}

const NOTHING = () => undefined;

const COPY_ROWS = [
  { id: 'queue', title: 'Trong hàng đợi ôn', description: 'Bỏ ra thì thẻ của bộ này ngừng đến mỗi ngày. Lịch ôn đã có vẫn được giữ, thêm lại sau là nối tiếp.', action: { label: 'Bỏ khỏi hàng đợi', press: NOTHING } },
  { id: 'claim', title: 'Khoá phân tán với Redis', description: '5 bài Accepted, chưa nhận kinh nghiệm', action: { label: 'Nhận kinh nghiệm', press: NOTHING } },
  { id: 'near', title: 'Lịch ôn', description: 'Mỗi sáng lúc 7 giờ', action: { label: 'Đổi giờ', press: NOTHING } },
  { id: 'short', title: 'Tài khoản chính', description: 'Khách nhắn vào đây thì agent trả lời thay bạn', action: { label: 'Sửa', press: NOTHING } },
  { id: 'bare', title: 'Tên hiển thị', action: { label: 'Đổi tên', press: NOTHING } },
];

/** The rows of `COPY_ROWS` whose button has room beside its words. */
const NEAR_ROWS = COPY_ROWS.filter((row) => !['queue', 'claim'].includes(row.id));

/**
 * The description counts: a button stands beside a title and a description of three lines in all, and under the text when its room would make them longer. One list, one place:
 * when one row's button goes under its words, every row's does (0.64.119); a list whose buttons all have room keeps them beside.
 */
export const LongDescriptionBesideAction: Story = {
  render: () => (
    <div data-host style={{ inlineSize: 366, display: 'grid', gap: 24 }}>
      <G.Section kind="list" layout="settings" title="Settings" items={COPY_ROWS} empty={null} />
      <G.Section kind="list" title="Rows" items={COPY_ROWS} empty={null} />
      <div data-near style={{ display: 'grid', gap: 24 }}>
        <G.Section kind="list" layout="settings" title="Settings, short" items={NEAR_ROWS} empty={null} />
        <G.Section kind="list" title="Rows, short" items={NEAR_ROWS} empty={null} />
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const rows = await waitFor(() => {
      const found = [...canvasElement.querySelectorAll<HTMLElement>('[data-grammar-row-id]')];
      if (found.length !== (COPY_ROWS.length + NEAR_ROWS.length) * 2) throw new Error('The rows have not drawn');
      return found;
    });
    for (const row of rows) {
      const copy = row.querySelector('.starci-core-list-row-copy');
      const button = row.querySelector('.starci-core-button');
      if (copy === null || button === null) throw new Error('A row without its parts');
      const isUnder = button.getBoundingClientRect().top >= copy.getBoundingClientRect().bottom;
      await expect(`${row.dataset.grammarRowId ?? ''}: ${isUnder ? 'under' : 'beside'}`).toBe(`${row.dataset.grammarRowId ?? ''}: ${row.closest('[data-near]') === null ? 'under' : 'beside'}`);
      if (!isUnder) await expect(copy.getBoundingClientRect().height).toBeLessThanOrEqual(72);
    }
  },
};

LongDescriptionBesideAction.parameters = { ...{ grammar: { bleed: false } }, ...LongDescriptionBesideAction.parameters };
