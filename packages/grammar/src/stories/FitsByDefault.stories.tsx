import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';
import * as G from '../common/index.js';
import { BellGlyph, BookGlyph, HomeGlyph, noop } from './fixtures.js';

/**
 * Parts with long words, in the narrow places a page puts them: a side column, a row of a list, the foot of a phone, an open row, a drawer. Nothing here sets a space or a
 * width of a part. Read it at 390 and at 1440, in both families and both modes.
 */
const meta: Meta = { title: 'Reviews/Fits by default', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Column = ({ width, children }: { readonly width: number; readonly children: ReactNode }) => <div data-column={width} style={{ maxInlineSize: width }}>{children}</div>;
const pane = (children: ReactNode) => <G.PaneGrid label="Phiếu" areas={['main']}><G.Pane area="main" label="Phiếu"><G.PaneSection>{children}</G.PaneSection></G.Pane></G.PaneGrid>;

const SENTENCE = 'Đợi thủ thư ở quầy lưu trữ xác nhận còn đủ hai quyển trước khi báo cho bạn đọc';

/** A status that is a sentence breaks its words under themselves; its mark stands on the first line and its time goes on after the last word. A short one stays one line in a cell. */
export const StatusSentence: Story = {
  render: () => (
    <G.Stack gap="section">
      <Column width={280}><G.InlineStatus state="waiting" label={SENTENCE} meta="2 phút trước" /></Column>
      <Column width={280}><G.InlineStatus state="done" label="Đã trả" meta="2 phút trước" /></Column>
      <Column width={280}>
        <G.DescriptionList items={[
          { id: 'last', term: 'Lần gần nhất', description: <G.InlineStatus state="error" label="Không gửi được vì thẻ đã hết hạn" meta="hôm qua, 17:20" /> },
          { id: 'next', term: 'Lần tới', description: 'Thứ Hai, 08:00' },
        ]} />
      </Column>
      <Column width={320}>
        <G.ListBox label="Lịch nhắc" selectionMode="none" onAction={noop} items={[
          { id: 'a', label: 'Nhắc trả sách', description: <G.InlineStatus state="waiting" label={SENTENCE} />, trailing: <G.Badge tone="warning">Cần xem</G.Badge> },
          { id: 'b', label: 'Báo sách mới', description: <G.InlineStatus state="done" label="Đã gửi" meta="08:00" /> },
        ]} />
      </Column>
      <G.DataTable
        label="Phiếu mượn"
        emptyContent={null}
        columns={[{ id: 'name', label: 'Phiếu', isRowHeader: true }, { id: 'state', label: 'Tình trạng' }, { id: 'sum', label: 'Số sách', isNumeric: true }]}
        rows={[{ id: '1' }, { id: '2' }]}
        renderCell={(row, id) => id === 'name' ? `Phiếu mượn số ${row.id}, giữ ở quầy chính đến cuối tuần` : id === 'state' ? <G.InlineStatus state="waiting" label="Đang chờ lấy" meta="09:10" /> : '4'}
      />
      <G.PinnedActionBar label="Duyệt" visibility="always" summary={<G.InlineStatus state="waiting" label={SENTENCE} />} dismiss={<G.Button variant="border" onPress={noop}>Bỏ qua</G.Button>} commit={<G.Button variant="primary" onPress={noop}>Xác nhận</G.Button>} />
    </G.Stack>
  ),
};

/** A block of facts: every value stands right under its term, whatever the longest pair beside it takes. */
export const FactsInGrid: Story = {
  render: () => (
    <G.DescriptionList layout="grid" items={[
      { id: 'who', term: 'Bạn đọc', description: 'Phương Uyên' },
      { id: 'where', term: 'Nơi nhận', description: 'Quầy lưu trữ, tầng hai, chi nhánh trung tâm, vào bằng cửa phía đường sau và hỏi người trực ca' },
      { id: 'when', term: 'Hẹn trả', description: '14/01/2027' },
      { id: 'more', term: 'Liên hệ', description: <G.Link href="#one">Gọi lại</G.Link> },
    ]} />
  ),
};

const LONG = 'Bạn đọc hỏi mượn thêm hai quyển cùng bộ, xin giữ ở quầy chính đến hết ngày thứ Bảy vì tuần này đi công tác; thủ thư ca chiều đã gọi lại một lần nhưng chưa ai nghe máy, nên cần gọi lại vào sáng mai.';
const badge = [{ label: 'Mới', tone: 'info' }] as const;

/** Rows that open: the mark at the end keeps a column of its own at one place in every row, and the words wrap before it. */
export const RowsThatOpen: Story = {
  render: () => pane(
    <G.Section kind="list" title="Yêu cầu" empty={null} items={[
      { id: 'a', title: 'Giữ sách', description: LONG, onPress: noop },
      { id: 'b', title: 'Gia hạn', description: LONG, badges: badge, onPress: noop },
      { id: 'c', title: 'Tìm bản in cũ', description: 'Kệ 3', detail: <G.Text role="caption">{LONG}</G.Text>, onPress: noop },
      { id: 'd', title: 'Báo khi về', leading: { icon: BellGlyph }, description: LONG, descriptionLines: 'wrap', onPress: noop },
      { id: 'e', title: 'Hỏi giờ mở cửa', onPress: noop },
    ]} />,
  ),
};

/** Two columns that fill share what the others leave. */
export const TwoFillingColumns: Story = {
  render: () => (
    <G.DataTable
      label="Sách"
      emptyContent={null}
      columns={[{ id: 'name', label: 'Tên sách', isRowHeader: true, width: 'fill' }, { id: 'note', label: 'Ghi chú', width: 'fill' }, { id: 'state', label: 'Tình trạng' }, { id: 'sum', label: 'Số bản', isNumeric: true }]}
      rows={[{ id: '1' }, { id: '2' }]}
      renderCell={(_, id) => id === 'name' ? 'Lịch sử vùng đất phương Nam qua bản đồ cổ' : id === 'note' ? 'Bìa quyển thứ hai hơi rách, đã ghi lúc cho mượn' : id === 'state' ? 'Đang mượn' : '4'}
    />
  ),
};

/** A written note, then a section: 32 between them; 32 over a heading of the note and 12 under it. */
export const NoteThenSection: Story = {
  render: () => pane(<><G.Markdown source={'Đoạn mở đầu của ghi chú.\n\n## Giờ mở cửa\n\nTừ 8 giờ đến 20 giờ, trừ ngày lễ.\n\n## Nơi nhận\n\n- Quầy chính\n- [Kho lưu trữ](/kho) tầng hai'} /><G.Section title="Tài liệu kèm theo"><G.Text>Hai tập tin.</G.Text></G.Section></>),
};

const OPTIONS = [{ id: 'a', label: 'Quầy chính', description: 'Mở đến 20 giờ' }, { id: 'b', label: 'Kho lưu trữ', description: 'Hẹn trước một ngày' }];
const chosen = <G.ListBox label="Nơi nhận" items={OPTIONS} selectionMode="single" defaultSelectedIds={['a']} />;

/** A list in an open row has the ground and the ends of the same list on the page. */
export const ListInOpenRow: Story = {
  render: () => pane(<><G.Accordion label="Phần của phiếu" defaultExpandedIds={['w']} items={[{ id: 'w', title: 'Nơi nhận', content: chosen }, { id: 'x', title: 'Lịch sử', content: <G.Text>Chưa có gì.</G.Text> }]} />{chosen}</>),
};

const SECONDARY = { label: 'Việc khác', items: [{ id: 'copy', label: 'Nhân bản', onPress: noop }, { id: 'drop', label: 'Xoá phiếu', tone: 'danger', onPress: noop }] } as const;

const head = (header: ReactNode) => <div style={{ minBlockSize: 132 }}>{pane(<>{header}<G.Text>Bốn quyển, hẹn trả ngày 14 tháng 1.</G.Text></>)}</div>;

/** An act that destroys something waits behind the dots, however wide the head is. */
export const HeadWithDanger: Story = {
  render: () => (
    <G.Stack gap="section">
      {head(<G.PaneHeader title="Phiếu mượn 2041" secondary={SECONDARY} actions={<G.Button variant="primary" onPress={noop}>Gia hạn</G.Button>} />)}
      {head(<G.PaneHeader title="Chỉ một việc xoá" secondary={{ label: 'Việc khác', items: [SECONDARY.items[1]] }} />)}
      <Column width={340}>{head(<G.PaneHeader title="Phiếu mượn 2041" secondary={SECONDARY} />)}</Column>
    </G.Stack>
  ),
};

/** A choice that is off is still read: the person has to know which one it is. */
export const SegmentOff: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.RadioGroup label="Lặp lại" options={[{ value: 'h', label: 'Mỗi giờ', isDisabled: true }, { value: 'd', label: 'Mỗi ngày' }, { value: 'w', label: 'Mỗi tuần' }]} defaultValue="d" />
      <G.RadioGroup label="Tất cả tắt" isDisabled options={[{ value: 'd', label: 'Mỗi ngày' }, { value: 'w', label: 'Mỗi tuần' }]} defaultValue="d" />
    </G.Stack>
  ),
};

const ROWS: readonly G.ListRowData[] = [{ id: 'a', title: 'Giữ sách', description: 'Kệ 3', onPress: noop }, { id: 'b', title: 'Gia hạn', description: 'Kệ 4' }];

/** A row in a drawer is the row of a pane: its name has the same weight. */
export const RowsInDrawer: Story = {
  render: () => (
    <>
      {pane(<G.Section kind="list" title="Trong trang" empty={null} items={ROWS} />)}
      <G.Drawer title="Trong ngăn kéo" closeLabel="Đóng" isOpen onOpenChange={noop}><G.Section kind="list" title="Yêu cầu" empty={null} items={ROWS} /></G.Drawer>
    </>
  ),
};

/** The keys of a shortcut are the names printed on the reader's keyboard: signs on a Mac, words elsewhere. */
export const ShortcutWords: Story = {
  render: () => (
    <G.Cluster gap="row">
      <G.Kbd keys={['alt', 'right']} /><G.Kbd keys={['ctrl', 'shift', 'K']} /><G.Kbd keys={['command', 'K']} /><G.Kbd keys={['escape']} />
      <G.DropdownMenu isOpen onOpenChange={noop} trigger={<G.Button variant="border">Chuyển</G.Button>} entries={[{ id: 'n', label: 'Sang bước sau', shortcut: ['alt', 'right'] }, { id: 'p', label: 'Về bước trước', shortcut: ['alt', 'left'] }]} />
    </G.Cluster>
  ),
};

const start = <G.Stack gap="row"><G.Heading level={2}>Hỏi thủ thư</G.Heading><G.Section kind="list" title="Bắt đầu bằng" empty={null} items={[{ id: 'a', title: 'Sách nào hợp cho trẻ sáu tuổi?', leading: { icon: BookGlyph }, onPress: noop }, { id: 'b', title: 'Hôm nay thư viện mở đến mấy giờ?', leading: { icon: HomeGlyph }, onPress: noop }]} /></G.Stack>;

/** A talk not begun yet that shows more than a notice gives it the width of the talk. */
export const TalkNotBegun: Story = {
  render: () => (
    <G.Grid kind="pair"
      leading={<div style={{ blockSize: 420 }}><G.ChatFrame label="Trò chuyện" header={<G.PaneHeader title="Trợ lý" />} empty={start} footer={<G.Text>Viết tin nhắn</G.Text>} /></div>}
      trailing={<div style={{ blockSize: 420 }}><G.ChatFrame label="Trống" header={<G.PaneHeader title="Trợ lý" />} empty={<G.EmptyNotice message="Chưa có tin nhắn" media={{ icon: BookGlyph }} />} footer={<G.Text>Viết tin nhắn</G.Text>} /></div>}
    />
  ),
};

/** A toolbar that is open when the page is first drawn stands over the words it is for. */
export const ToolbarOpenAtFirst: Story = {
  render: () => <G.SelectionToolbar label="Định dạng" isOpen anchor={{ left: 200, top: 240, bottom: 264, width: 80, height: 24 } as G.EditorAnchorRect} actions={[{ id: 'l', label: 'Liên kết', glyph: 'send', onPress: noop }, { id: 'x', label: 'Bỏ', glyph: 'close', onPress: noop }]} />,
};

/** Choices as rows and as boxes, plain and with a sentence. */
export const ChoicesApart: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.CheckboxGroup label="Báo khi nào" options={[{ value: 'a', label: 'Sách về', description: 'Gửi ngay trong ngày' }, { value: 'b', label: 'Sắp hết hạn' }, { value: 'c', label: 'Quá hạn' }]} defaultValue={['a']} />
      <G.RadioGroup label="Gửi qua" appearance="rows" options={[{ value: 'a', label: 'Tin nhắn' }, { value: 'b', label: 'Gọi điện' }]} defaultValue="a" />
    </G.Stack>
  ),
};

/** A recording that is played: the bar spends no accent beside the page's one main act, and says the time instead of a number. */
export const QuietSlider: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.Slider label="Bản ghi cuộc gọi" defaultValue={134} maxValue={402} valueText="02:14 / 06:42" tone="foreground" />
      <G.Slider label="Âm lượng" defaultValue={40} />
      <G.Cluster gap="row"><G.Button variant="primary" onPress={noop}>Lưu lại</G.Button></G.Cluster>
    </G.Stack>
  ),
};

/** A sample of a page: drawn by the real parts, it takes no press and no focus, and a screen reader reads its caption. */
export const SampleOfPage: Story = {
  render: () => pane(
    <G.Section title="Xem trước">
      <G.FigureFrame isSample caption="Nút chính, mục đang chọn và công tắc theo màu vừa chọn.">
        <G.Stack gap="row">
          <G.Tabs label="Mẫu" items={[{ id: 'a', label: 'Sách mượn' }, { id: 'b', label: 'Ghi chú' }]} selectedKey="a" onSelect={noop} />
          <G.Cluster gap="inline"><G.Button variant="primary" onPress={noop}>Mượn sách</G.Button><G.Button variant="border" onPress={noop}>Xem kệ</G.Button></G.Cluster>
          <G.Switch label="Nhắc trước một ngày" description="Qua tin nhắn" defaultSelected />
        </G.Stack>
      </G.FigureFrame>
    </G.Section>,
  ),
};

const MANY: readonly G.ListRowData[] = Array.from({ length: 40 }, (_, index) => ({ id: `m${String(index)}`, title: `Phiếu mượn ${String(2041 + index)}`, onPress: noop }));

/** A list and a board that keep their place: scroll them, draw the story again, and they stand where they were. */
export const PlaceKept: Story = {
  render: () => (
    <div style={{ blockSize: 480 }}>
      <G.PaneGrid label="Phiếu" areas={['main']}><G.Pane area="main" label="Phiếu mượn" scroll keepPlace="story-loans"><G.PaneSection>
        <G.Board label="Tình trạng" keepPlace="story-stages" columns={['Mới hỏi', 'Đã gọi lại', 'Đang giữ', 'Đã nhận', 'Đã trả', 'Đã đóng'].map((title, index) => ({ id: String(index), title, items: [{ id: `c${String(index)}`, title: 'Phiếu mượn' }], empty: null }))} />
        <G.Section kind="list" title="Phiếu mượn" empty={null} items={MANY} />
      </G.PaneSection></G.Pane></G.PaneGrid>
    </div>
  ),
};
