import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';
import * as G from '../common/index.js';
import { BellGlyph, BookGlyph, HomeGlyph, UserGlyph, familyScope, noop } from './fixtures.js';

/**
 * Panes, their heads and feet, and the notices in them, put together from the parts at their defaults, with long words: nothing here sets a space. Read it at 390 and at 1440,
 * in both families and both modes.
 */
const meta: Meta = { title: 'Reviews/Panes by default', parameters: { layout: 'fullscreen', grammar: { bleed: true } } };
export default meta;
type Story = StoryObj;

const PLACES: ReadonlyArray<G.BottomNavItem> = [
  { id: 'home', label: 'Tổng quan', source: HomeGlyph },
  { id: 'loans', label: 'Phiếu mượn', source: BookGlyph },
  { id: 'readers', label: 'Bạn đọc', source: UserGlyph },
  { id: 'news', label: 'Thông báo', source: BellGlyph },
];

const inShell = (page: G.WorkspaceShellProps['primary']): Story => ({
  render: (_, { globals }) => (
    <G.GrammarRoot {...familyScope(globals)}>
      <G.WorkspaceShell
        viewport="fixed"
        header={<G.TopBar position="static" brand={<G.IdentityLockup title="Thư viện Bến Nghé" />} actions={<G.Avatar name="Lê Thu" size="md" onPress={noop} />} />}
        navigation={<G.Sidebar label="Nơi làm việc" groups={[{ id: 'main', items: PLACES.map(({ id, label, source }) => ({ id, label, source })) }]} selectedKey="loans" />}
        navigationLabel="Nơi làm việc"
        navigationTrack="intrinsic"
        navigationVisibility="wide"
        primaryLabel="Phiếu mượn"
        primary={page}
        compactNavigation={<G.BottomNav items={PLACES} selectedKey="loans" onAction={noop} />}
        compactNavigationLabel="Nơi làm việc"
      />
    </G.GrammarRoot>
  ),
});

const TRAIL = { breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'loans', label: 'Phiếu mượn', href: '#loans' }, { id: 'one', label: 'Phiếu 2041' }] } } as const;
const LONG = 'Mượn từ sáng thứ Hai, hẹn trả trước 17 giờ ngày 14 tháng 1; bạn đọc đã xin gia hạn một lần qua điện thoại';

const facts = (id: string) => (
  <G.DescriptionList
    items={[
      { id: `${id}-reader`, term: 'Bạn đọc', description: 'Nguyễn Hoàng Phương Uyên' },
      { id: `${id}-books`, term: 'Số sách', description: '4 quyển' },
      { id: `${id}-back`, term: 'Hẹn trả', description: '14/01/2027' },
    ]}
  />
);

const BOOKS: readonly G.ListRowData[] = ['Lịch sử vùng đất phương Nam qua bản đồ cổ', 'Kỹ thuật đóng và phục chế sách', 'Tuyển tập truyện ngắn thiếu nhi'].map((title, index) => ({ id: `b${String(index)}`, title, description: `Kệ ${String(index + 3)} · còn 2 bản`, href: `#b${String(index)}` }));

const sideColumn = (
  <G.Pane area="side" content="full" label="Thông tin phiếu">
    <G.PaneSection>
      <G.Section title="Thông tin phiếu">{facts('s')}</G.Section>
      <G.Section title="Lịch sử gia hạn"><G.Text>Gia hạn một lần, thêm bảy ngày.</G.Text></G.Section>
    </G.PaneSection>
  </G.Pane>
);

const AREAS = { base: ['main', 'side'], medium: ['main side'] } as const;
const COLUMNS = { base: ['fill'], medium: ['fill', 'standard'] } as const;

/** The head of the white pane stands on the pane's own inset and what follows it a section lower; the title of the column beside it, a `Section`, stands level with it. */
export const HeadAndSide: Story = inShell(
  <G.Page chrome="panes" header={TRAIL}>
    <G.PaneGrid label="Phiếu" areas={AREAS} columns={COLUMNS}>
      <G.Pane area="main" label="Phiếu mượn">
        <G.PaneSection align="center"><G.PaneHeader headingLevel={1} title="Phiếu mượn 2041" description={LONG} status={<G.Badge tone="warning">Sắp đến hạn</G.Badge>} actions={<G.Button variant="primary" onPress={noop}>Gia hạn</G.Button>} /></G.PaneSection>
        <G.PaneSection>
          <G.Section title="Sách đang mượn" kind="list" items={BOOKS} empty={null} />
          <G.Section title="Ghi chú"><G.Text>Bìa quyển thứ hai hơi rách, đã ghi lúc cho mượn.</G.Text></G.Section>
        </G.PaneSection>
      </G.Pane>
      {sideColumn}
    </G.PaneGrid>
  </G.Page>,
);

const VIEWS = [{ id: 'books', label: 'Sách mượn' }, { id: 'notes', label: 'Ghi chú' }, { id: 'log', label: 'Nhật ký' }];
const tabs = <G.Tabs label="Phần của phiếu" items={VIEWS} selectedKey="books" onSelect={noop} />;

/** Tabs that follow the head belong to it: 16 under it. */
export const HeadThenTabs: Story = inShell(
  <G.Page chrome="panes" header={TRAIL}>
    <G.PaneGrid label="Phiếu" areas={AREAS} columns={COLUMNS}>
      <G.Pane area="main" label="Phiếu mượn">
        <G.PaneSection align="center"><G.PaneHeader headingLevel={1} title="Phiếu mượn 2041" /></G.PaneSection>
        <G.PaneSection>{tabs}<G.Section title="Sách đang mượn" kind="list" items={BOOKS} empty={null} /></G.PaneSection>
      </G.Pane>
      {sideColumn}
    </G.PaneGrid>
  </G.Page>,
);

/** A pane that stands alone has the inset it has beside another. */
export const LonePane: Story = inShell(
  <G.Page chrome="panes" header={TRAIL}>
    <G.PaneGrid label="Phiếu" areas={['main']}>
      <G.Pane area="main" label="Phiếu mượn">
        <G.PaneSection align="center"><G.PaneHeader headingLevel={1} title="Phiếu mượn 2041" description="4 quyển, hẹn trả ngày 14 tháng 1" /></G.PaneSection>
        <G.PaneSection>{facts('l')}</G.PaneSection>
      </G.Pane>
    </G.PaneGrid>
  </G.Page>,
);

const head = (width: number, header: ReactNode) => (
  <div key={width} style={{ maxInlineSize: width, blockSize: 220, border: '1px dashed var(--separator)' }} data-width={width}>
    <G.PaneGrid label={`Rộng ${String(width)}`} areas={['main']}><G.Pane area="main" label="Phiếu"><G.PaneSection align="center">{header}</G.PaneSection><G.PaneSection><G.Text>Nội dung của phiếu.</G.Text></G.PaneSection></G.Pane></G.PaneGrid>
  </div>
);

/** One head at several widths: the act stays beside the title while there is room for both, the supporting line wraps, and the words of a quiet act end on the pane's edge. */
export const HeadWidths: Story = {
  parameters: { grammar: { bleed: false } },
  render: () => (
    <G.Stack gap="row">
      {head(463, <G.PaneHeader title="Phiếu mượn 2041" description={LONG} actions={<G.Button variant="primary" onPress={noop}>Gia hạn phiếu</G.Button>} />)}
      {head(464, <G.PaneHeader title="Nguyễn Hoàng Phương Uyên" mark={<G.Avatar name="Phương Uyên" size="md" />} description="Bạn đọc từ năm 2019" actions={<G.Button variant="primary" onPress={noop}>Gia hạn</G.Button>} />)}
      {head(462, <G.PaneHeader title="Lịch sử vùng đất phương Nam qua bản đồ cổ" back={{ label: 'Về danh sách', placement: 'always', href: '#list' }} actions={<G.Button variant="primary" onPress={noop}>Cho mượn ngay hôm nay</G.Button>} />)}
      {head(461, <G.PaneHeader title="Sách mới về" actions={<G.Button variant="link" onPress={noop}>Xem tất cả</G.Button>} />)}
      <G.Section title="Sách mới về" action={<G.Button variant="link" onPress={noop}>Xem tất cả</G.Button>}><G.Text>Ba quyển về hôm qua.</G.Text></G.Section>
    </G.Stack>
  ),
};

const LINES = Array.from({ length: 24 }, (_, index) => <G.Text key={index}>{`Dòng ${String(index + 1)} của biên bản kiểm kê, ghi ngày 28 tháng 12, có chữ ký của người giữ kho và người nhận bàn giao.`}</G.Text>);
const footed = (bar: ReactNode): Story => inShell(
  <G.Page chrome="panes" header={TRAIL}>
    <G.PaneGrid label="Biên bản" areas={['main']}>
      <G.Pane area="main" label="Biên bản" footer={bar}>
        <G.PaneSection gap="row">{LINES}</G.PaneSection>
      </G.Pane>
    </G.PaneGrid>
  </G.Page>,
);

/** The foot of a pane: its inset, no line, what scrolls under it fades, and no strip of ground left free under the pane. On a phone the two acts stand at the end, the main one last. */
export const FootOfPane: Story = footed(
  <G.PinnedActionBar label="Thay đổi chưa lưu" visibility="always" summary="Bạn có 3 thay đổi chưa lưu trong biên bản này" dismiss={<G.Button variant="border" onPress={noop}>Bỏ thay đổi</G.Button>} commit={<G.Button variant="primary" onPress={noop}>Lưu lại</G.Button>} />,
);

/** Two quiet acts and the main one: on a phone the summary has its line and the three share the next one, the main one taking what is left. */
export const FootOfThree: Story = footed(
  <G.PinnedActionBar label="Duyệt biên bản" visibility="always" summary="Biên bản kiểm kê tháng 12 chờ bạn duyệt" dismiss={<><G.Button variant="border" onPress={noop}>Trả lại</G.Button><G.Button variant="border" onPress={noop}>Sửa</G.Button></>} commit={<G.Button variant="primary" onPress={noop}>Duyệt</G.Button>} />,
);

const nothing = <G.EmptyNotice message="Chưa có quyển nào trong phiếu này" description="Quét mã trên bìa sách hoặc tìm theo tên để thêm quyển đầu tiên." media={{ icon: BookGlyph }} actionLabel="Thêm sách" onAction={noop} />;
const readPane = (children: ReactNode): Story => inShell(
  <G.Page chrome="panes" header={TRAIL}>
    <G.PaneGrid label="Phiếu" areas={{ base: ['main'], medium: ['main side'] }} columns={COLUMNS}>
      <G.Pane area="main" label="Phiếu mượn" scroll>{children}</G.Pane>
      {sideColumn}
    </G.PaneGrid>
  </G.Page>,
);
const headBand = <G.PaneSection align="center"><G.PaneHeader headingLevel={1} title="Phiếu mượn 2041" description="Mở lúc 9 giờ 10" /></G.PaneSection>;

/** A notice that is the last thing of a pane stands in the middle of the room that is left under the head. */
export const NoticeUnderHead: Story = readPane(<>{headBand}<G.PaneSection>{nothing}</G.PaneSection></>);

/** The same in one band with the head. */
export const NoticeInHeadBand: Story = readPane(<G.PaneSection><G.PaneHeader headingLevel={1} title="Phiếu mượn 2041" />{nothing}</G.PaneSection>);

/** The same under tabs. */
export const NoticeUnderTabs: Story = readPane(<G.PaneSection>{tabs}{nothing}</G.PaneSection>);

/** The plain line alone in a pane stands where a notice with an icon does. */
export const LineAlone: Story = readPane(<G.PaneSection grow><G.EmptyNotice mark="none" message="Chọn một phiếu bên trái để đọc" description="Phiếu mở sau cùng đứng đầu danh sách." /></G.PaneSection>);

/** Two short acts share one line on a phone; in a narrow column they wrap and stay in the box. */
export const NoticeActs: Story = {
  parameters: { grammar: { bleed: false, catalog: true } },
  render: () => (
    <G.Stack gap="row">
      <G.Alert tone="negative" title="Máy quét mã không trả lời" description="Kiểm tra dây cắm rồi thử lại, hoặc nhập mã bằng tay." action={{ label: 'Thử lại', onAction: noop }} secondaryAction={{ label: 'Nhập tay', onAction: noop }} />
      <G.Alert tone="cautionary" title="Ba phiếu sắp quá hạn" description="Nhắc bạn đọc trước ngày mai." action={{ label: 'Nhắc cả ba bạn đọc ngay bây giờ', onAction: noop }} secondaryAction={{ label: 'Xem từng phiếu trước khi nhắc', onAction: noop }} />
      <G.Alert tone="informative" title="Thư viện nghỉ ngày 1 tháng 1" action={{ label: 'Đổi lịch', onAction: noop }} dismissLabel="Đóng" />
      <div style={{ maxInlineSize: 281 }}><G.Alert tone="informative" title="Chọn nơi nhận sách" description="Mỗi nơi có giờ mở cửa riêng." actions={[{ label: 'Quầy chính', onAction: noop }, { label: 'Kho lưu trữ', onAction: noop }, { label: 'Chi nhánh quận 3', onAction: noop }]} /></div>
      <div style={{ maxInlineSize: 281 }}><G.Alert tone="cautionary" title="Hai bản cùng một mã" description="Giữ bản nào?" action={{ label: 'Giữ bản mới', onAction: noop }} secondaryAction={{ label: 'Giữ bản cũ', onAction: noop }} /></div>
    </G.Stack>
  ),
};

const TALK = (
  <>
    <G.MessageBubble author="Phương Uyên" meta="09:10" avatar={<G.Avatar name="Phương Uyên" size="md" />} body="Em muốn mượn thêm một tuần được không ạ? Em đang đọc dở quyển thứ ba." />
    <G.MessageBubble side="outgoing" meta="09:12" avatar={<G.Avatar name="Lê Thu" size="md" />} body="Được em nhé, thư viện gia hạn đến ngày 21 tháng 1." />
  </>
);

/** A talk that waits for a decision, not for words: its foot has a ground of its own from edge to edge, and the quiet acts on it are white. */
export const TalkToDecide: Story = inShell(
  <G.Page chrome="panes" header={TRAIL}>
    <G.PaneGrid label="Trò chuyện" areas={{ base: ['thread'], medium: ['thread side'] }} columns={COLUMNS}>
      <G.Pane area="thread" content="chat" label="Trò chuyện">
        <G.ChatFrame
          label="Tin nhắn"
          header={<G.PaneHeader title="Phương Uyên" mark={<G.Avatar name="Phương Uyên" size="md" />} description="Bạn đọc từ năm 2019" />}
          decision={<G.Stack gap="row"><G.Text>Gia hạn phiếu 2041 thêm bảy ngày?</G.Text><G.Cluster gap="inline"><G.Button variant="border" onPress={noop}>Từ chối</G.Button><G.Button variant="border" onPress={noop}>Sửa</G.Button><G.Button variant="primary" onPress={noop}>Đồng ý</G.Button></G.Cluster></G.Stack>}
        >
          {TALK}
        </G.ChatFrame>
      </G.Pane>
      {sideColumn}
    </G.PaneGrid>
  </G.Page>,
);

/** Cards in a pane: the width of a column and the gap drawn are one number, so three stand in a row wherever three fit. */
export const CardsInPane: Story = inShell(
  <G.Page chrome="panes" header={TRAIL}>
    <G.PaneGrid label="Tủ sách" areas={AREAS} columns={COLUMNS}>
      <G.Pane area="main" label="Tủ sách">
        {headBand}
        <G.PaneSection>
          <G.Grid kind="cards" columns={3}>{BOOKS.map((book) => <G.SurfaceCard key={book.id} label={String(book.title)}><G.Text>Kệ số 3</G.Text></G.SurfaceCard>)}</G.Grid>
        </G.PaneSection>
      </G.Pane>
      {sideColumn}
    </G.PaneGrid>
  </G.Page>,
);

const Mark = ({ name }: { readonly name: string }) => <div data-mark={name} style={{ blockSize: 16, background: 'var(--default)' }} />;

/** The steps of the scale as the frames draw them, in a root of its own inside another: identity 4, inline 8, row 16, section 32, region 48. */
export const GapSteps: Story = {
  parameters: { grammar: { bleed: false } },
  render: (_, { globals }) => (
    <G.GrammarRoot {...familyScope(globals)}>
      <G.Stack gap="region">
        {(['identity', 'inline', 'row', 'section', 'region'] as const).map((gap) => <div key={gap} data-gap={gap}><G.Stack gap={gap}><Mark name="a" /><Mark name="b" /></G.Stack></div>)}
        <div data-gap="Section"><G.Section title="Tên phần"><Mark name="body" /></G.Section></div>
        <div data-gap="Grid"><G.Grid kind="sections"><Mark name="a" /><Mark name="b" /></G.Grid></div>
      </G.Stack>
    </G.GrammarRoot>
  ),
};

/** A talk whose name stands in the bar of the app already gives no header: the thread begins at the top. */
export const TalkWithoutHead: Story = inShell(
  <G.Page chrome="panes">
    <G.PaneGrid label="Trò chuyện" areas={['thread']}>
      <G.Pane area="thread" content="chat" label="Trò chuyện"><G.ChatFrame label="Tin nhắn" header={null} footer={<G.Text>Viết tin nhắn</G.Text>}>{TALK}</G.ChatFrame></G.Pane>
    </G.PaneGrid>
  </G.Page>,
);

const LONG_TITLE = 'Những quyển sách bạn đọc hỏi nhiều nhất trong tháng mười hai mà thư viện chưa kịp mua thêm';
const oneAct = <G.Button variant="border" onPress={noop}>Thêm sách</G.Button>;

/** Two sections side by side begin on one line, with an act or without one, with a title or without one; a long title is read whole and its act stays at the end of the first line. */
export const SectionHeads: Story = {
  parameters: { grammar: { bleed: false } },
  render: () => (
    <G.Page><G.Stack gap="region">
      <div data-pair="act"><G.Grid kind="pair" leading={<G.Section title="Sách đang mượn" action={oneAct} kind="list" items={BOOKS} empty={null} />} trailing={<G.Section title="Sách đã trả" kind="list" items={BOOKS} empty={null} />} /></div>
      <div data-pair="link"><G.Grid kind="pair" leading={<G.Section title="Sách đang mượn" action={<G.Button variant="link" onPress={noop}>Xem tất cả</G.Button>}><G.Text>Ba quyển.</G.Text></G.Section>} trailing={<G.Section title="Sách đã trả"><G.Text>Bảy quyển.</G.Text></G.Section>} /></div>
      <div data-pair="untitled"><G.Grid kind="pair" leading={<G.Text>Ba quyển dưới đây đến hạn trong tuần này.</G.Text>} trailing={<G.Section ariaLabel="Sách đến hạn" kind="list" items={BOOKS} empty={null} />} /></div>
      <G.Section title={LONG_TITLE} count={12} action={oneAct}><G.Text>Danh sách do ba thủ thư cùng ghi.</G.Text></G.Section>
    </G.Stack></G.Page>
  ),
};

const field = (id: string, help?: string) => <G.Input id={id} name={id} label="Tên bạn đọc" kind="text" {...(help === undefined ? {} : { description: help })} />;
const note = (title: string) => <G.Section title={title}><G.Text>Ghi lúc cho mượn.</G.Text></G.Section>;

/** Titled sections of a pane stand 32 apart, in one band or in bands of their own, after a field with a line of help or without one. */
export const SectionsApart: Story = inShell(
  <G.Page chrome="panes" header={TRAIL}>
    <G.PaneGrid label="Phiếu" areas={AREAS} columns={COLUMNS}>
      <G.Pane area="main" scroll label="Phiếu mượn">
        <G.PaneSection gap="section">{note('Trong một dải')}{note('Phần thứ hai')}</G.PaneSection>
        <G.PaneSection>{note('Dải riêng')}</G.PaneSection>
        <G.PaneSection gap="row">{field('plain')}{note('Sau ô trống')}{field('help', 'Ghi đúng như trên thẻ')}{note('Sau ô có lời giúp')}</G.PaneSection>
      </G.Pane>
      {sideColumn}
    </G.PaneGrid>
  </G.Page>,
);

const saveBar = <G.PinnedActionBar visibility="always" label="Lưu phiếu" summary="Có thay đổi chưa lưu" dismiss={<G.Button variant="border" onPress={noop}>Bỏ</G.Button>} commit={<G.Button variant="primary" onPress={noop}>Lưu lại</G.Button>} />;

/** The foot of the main pane while the side pane stands under it on a phone. */
export const FootOverSide: Story = inShell(
  <G.Page chrome="panes" header={TRAIL}>
    <G.PaneGrid label="Phiếu" areas={AREAS} columns={COLUMNS}>
      <G.Pane area="main" label="Phiếu mượn" footer={saveBar}><G.PaneSection gap="row">{LINES}</G.PaneSection></G.Pane>
      {sideColumn}
    </G.PaneGrid>
  </G.Page>,
);

/** Tabs in the page's head and a foot in its pane: both are in the window, the pane takes what is left. */
export const TabsAndFoot: Story = inShell(
  <G.Page chrome="panes" headerCollapse="narrow" header={{ title: 'Phiếu mượn 2041', actions: <G.Button variant="primary" onPress={noop}>Gia hạn</G.Button>, tabs: { label: 'Phần của phiếu', items: VIEWS, selectedKey: 'books', onSelect: noop } }}>
    <G.PaneGrid label="Phiếu" areas={['main']}>
      <G.Pane area="main" label="Phiếu mượn" footer={saveBar}><G.PaneSection gap="row">{LINES}</G.PaneSection></G.Pane>
    </G.PaneGrid>
  </G.Page>,
);

const SIX_LINES = <G.PaneSection gap="row">{LINES.slice(0, 6)}</G.PaneSection>;
const lone = (scroll: boolean): Story => inShell(
  <G.Page chrome="panes" header={TRAIL}>
    <G.PaneGrid label="Phiếu" areas={['main']}>
      {scroll ? <G.Pane area="main" scroll label="Phiếu mượn">{SIX_LINES}</G.Pane> : <G.Pane area="main" label="Phiếu mượn">{SIX_LINES}</G.Pane>}
    </G.PaneGrid>
  </G.Page>,
);
/** The rows of a list without a title start on the line of the words beside it, and a long title is read whole beside its act. */
export const PairInPane: Story = inShell(
  <G.Page chrome="panes" header={TRAIL}>
    <G.PaneGrid label="Phiếu" areas={AREAS} columns={COLUMNS}>
      <G.Pane area="main" label="Phiếu mượn"><G.PaneSection gap="row"><G.Grid kind="pair" leading={<G.Text>Ba quyển dưới đây đến hạn trong tuần này.</G.Text>} trailing={<G.Section ariaLabel="Sách đến hạn" kind="list" items={BOOKS} empty={null} />} /></G.PaneSection></G.Pane>
      <G.Pane area="side" label="Bạn đọc hỏi"><G.PaneSection gap="row"><G.Section title={LONG_TITLE} count={12} action={<G.Button variant="link" onPress={noop}>Sửa</G.Button>}><G.Text>Danh sách do ba thủ thư cùng ghi.</G.Text></G.Section></G.PaneSection></G.Pane>
    </G.PaneGrid>
  </G.Page>,
);

/** The inset of a pane is one, whether it scrolls or not. */
export const PaneAtRest: Story = lone(false);
export const PaneThatScrolls: Story = lone(true);

const STAGES = [{ id: 'asked', label: 'Mới hỏi', count: 128 }, { id: 'called', label: 'Đã gọi lại', count: 36 }, { id: 'reserved', label: 'Đang giữ sách', count: 104 }, { id: 'done', label: 'Đã nhận', count: 912 }];
/** Four stages with their counts on a phone: what is out of sight is hinted at, never cut by the arrow. */
export const FourStages: Story = inShell(
  <G.Page chrome="panes" header={TRAIL}>
    <G.PaneGrid label="Yêu cầu" areas={['main']}>
      <G.Pane area="main" label="Yêu cầu"><G.PaneSection gap="row"><G.Tabs kind="filter" label="Giai đoạn" items={STAGES} selectedKey="asked" onSelect={noop} /><G.Section ariaLabel="Yêu cầu" kind="list" items={BOOKS} empty={null} /></G.PaneSection></G.Pane>
    </G.PaneGrid>
  </G.Page>,
);

const LONG_BRAND = 'Thư viện Khoa học Tổng hợp Thành phố Hồ Chí Minh';
/** A long name in the bar ends in "…", as words, as a lockup, beside a mark. */
export const LongBrand: Story = {
  render: () => (
    <G.Stack gap="row">
      <G.TopBar position="static" brand={LONG_BRAND} actions={<G.Avatar name="Lê Thu" size="md" onPress={noop} />} />
      <G.TopBar position="static" brand={<G.Text isStrong>{LONG_BRAND}</G.Text>} actions={<G.Avatar name="Lê Thu" size="md" onPress={noop} />} />
      <G.TopBar position="static" brand={<G.Cluster gap="inline"><G.Avatar name="Thư viện" size="md" /><G.Text isStrong>{LONG_BRAND}</G.Text></G.Cluster>} actions={<G.Avatar name="Lê Thu" size="md" onPress={noop} />} />
      <G.TopBar position="static" brand={<G.IdentityLockup title={LONG_BRAND} subtitle="Quầy cho mượn" onPress={noop} />} actions={<G.Avatar name="Lê Thu" size="md" onPress={noop} />} />
    </G.Stack>
  ),
};
