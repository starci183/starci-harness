import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState, type SVGProps } from 'react';
import { postgresqlLogo } from '../core/logos/techLogos.js';
import * as G from '../common/index.js';
import { noop } from './fixtures.js';

/**
 * The lists and the words of a talk, at their defaults and with long Vietnamese words: a choice of rows that hold two lines and a state, a message that holds a table,
 * a fold, a line of the system and rows under it, a tile with a maker's logo, a table with a chosen row, and a viewer over a set of pictures.
 * Each story is read at 390 and at 1440, light and dark.
 */
const meta: Meta = { title: 'Reviews/Lists and words', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const glyph = (d: string) => (props: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true" {...props}><path strokeLinecap="round" strokeLinejoin="round" d={d} /></svg>
);
const MailGlyph = glyph('M3 6h18v12H3zM3 7l9 7 9-7');
const BoxGlyph = glyph('M4 7l8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4M12 11v10');

const picture = (hue: number, words: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420"><rect width="640" height="420" fill="hsl(${hue} 60% 75%)"/><text x="320" y="220" font-size="44" text-anchor="middle">${words}</text></svg>`)}`;
const logo = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#14467a"/><rect x="6" y="6" width="28" height="28" fill="#fff"/><rect x="12" y="12" width="16" height="16" fill="#e2572b"/></svg>')}`;
const wordmark = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="30"><text x="0" y="23" font-family="sans-serif" font-weight="700" font-size="24" fill="#0a7d4f">cloudstay</text></svg>')}`;

export const Accordion: Story = {
  render: () => (
    <G.Accordion
      label="Việc cần quyết định"
      defaultExpandedIds={['a']}
      items={[
        { id: 'a', icon: MailGlyph, title: 'Trả lời khách hỏi giá phòng cuối tuần', description: 'Trợ lý đã soạn sẵn hai phương án, chờ anh chọn một trước mười hai giờ trưa hôm nay để gửi đi', summary: <G.InlineStatus state="needsYou" label="Chờ anh" />, content: <G.Section kind="list" ariaLabel="Phương án" items={[{ id: '1', title: 'Phương án ngắn gọn', description: 'Ba câu, kèm bảng giá' }]} empty={<G.EmptyNotice message="Trống" />} /> },
        { id: 'b', icon: BoxGlyph, title: 'Đặt thêm khăn tắm cho tầng ba', description: 'Kho còn mười hai chiếc', summary: <G.InlineStatus state="done" label="Đã duyệt" />, content: <G.Text>Đã đặt.</G.Text> },
        { id: 'c', title: 'Một mục chỉ có tiêu đề và tóm tắt như trước', summary: '3 việc', content: <G.Text>Nội dung.</G.Text> },
      ]}
    />
  ),
};

const TABLE = `Đây là bảng giá em vừa đối chiếu lại với sổ của lễ tân:

| Hạng phòng | Ngày thường | Cuối tuần | Ghi chú |
| --- | --- | --- | --- |
| Phòng đôi hướng vườn | 850.000 | 990.000 | Còn 3 |
| Phòng gia đình | 1.450.000 | 1.690.000 | Hết |
| Căn gác mái | 1.100.000 | 1.250.000 | Còn 1 |
| Phòng đơn | 550.000 | 620.000 | Còn 6 |

Anh muốn em gửi khách bảng nào?`;

export const Talk: Story = {
  render: () => (
    <div style={{ height: 1300, maxWidth: 560 }}>
      <G.ChatFrame label="Trao đổi" header={<G.PaneHeader title="Trợ lý lễ tân" />}>
        <G.MessageBubble side="outgoing" body="Cho anh xin bảng giá phòng cuối tuần này, khách đang hỏi gấp." />
        <G.MessageBubble
          side="incoming"
          author="Trợ lý lễ tân"
          avatar={<G.Avatar name="Trợ lý lễ tân" kind="agent" />}
          body={<G.Stack gap="inline"><G.Disclosure kind="quiet" title="Đã xem 3 nguồn" body={<G.Text>Sổ lễ tân, bảng giá, lịch đặt.</G.Text>} /><G.Markdown source={TABLE} /></G.Stack>}
          footer={<G.Section kind="list" ariaLabel="Tệp" items={[{ id: 'f', title: 'Bảng giá cuối tuần', description: 'Bản nháp, chưa gửi', onPress: noop }]} empty={<G.EmptyNotice message="Trống" />} />}
        />
        <G.InlineStatus state="done" label="Đã duyệt và đã làm xong: gửi bảng giá cuối tuần cho chị Nguyễn Thị Phương Thảo qua thư điện tử" meta="10:42" />
        <G.MessageBubble side="outgoing" body="Cảm ơn em." />
      </G.ChatFrame>
    </div>
  ),
};

type Order = G.DataTableRow & { readonly name: string; readonly who: string; readonly state: string; readonly time: string };
const ORDERS: ReadonlyArray<Order> = [
  { id: '1', name: 'Xác nhận lịch hẹn khách mới', who: 'Trần Văn Bình', state: 'Chờ duyệt', time: '09:40' },
  { id: '2', name: 'Hoàn tiền dịch vụ đã thanh toán', who: 'Lê Thị Hoa', state: 'Đã xong', time: 'Hôm qua' },
  { id: '3', name: 'Cảnh báo tồn kho vật tư', who: 'Phạm Quang Minh', state: 'Chờ duyệt', time: '12 thg 12' },
];
const ORDER_COLUMNS: ReadonlyArray<G.DataTableColumn<Order>> = [
  { id: 'name', label: 'Việc', isRowHeader: true },
  { id: 'who', label: 'Người phụ trách' },
  { id: 'state', label: 'Trạng thái' },
  { id: 'time', label: 'Lúc', isNumeric: true },
];
const cell = (row: Order, column: string) => column === 'state' ? <G.Badge tone={row.state === 'Đã xong' ? 'success' : 'warning'}>{row.state}</G.Badge> : row[column as keyof Order] as string;

export const Table: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.DataTable label="Việc hôm nay" columns={ORDER_COLUMNS} rows={ORDERS} renderCell={cell} selectionMode="single" selectedIds={['2']} onSelectionChange={noop} emptyContent="Trống" />
    </G.Stack>
  ),
};

export const Rows: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.Section kind="list" ariaLabel="Việc" items={[
        { id: 'a', title: 'Trả lời khách hỏi giá', description: 'Chờ anh chọn phương án', onPress: noop },
        { id: 'b', title: 'Đặt thêm khăn tắm', description: 'Kho còn mười hai chiếc', badges: [{ label: 'Mới', tone: 'accent' }], onPress: noop },
        { id: 'c', title: 'PostgreSQL', description: 'Kho dữ liệu của cửa hàng', leading: { logo: postgresqlLogo }, onPress: noop },
      ]} empty={<G.EmptyNotice message="Trống" />} />
      <G.Section kind="list" ariaLabel="Việc có giờ" trail="aligned" items={[
        { id: 'd', title: 'Gửi bảng giá', description: 'Chờ anh', value: '10:40', onPress: noop },
        { id: 'e', title: 'Đặt thêm khăn tắm cho tầng ba và phòng gia đình', badges: [{ label: 'Chờ duyệt', tone: 'warning' }], value: 'Hôm qua', onPress: noop },
        { id: 'f', title: 'Hoàn tiền', badges: [{ label: 'Đã xong', tone: 'success' }], onPress: noop },
      ]} empty={<G.EmptyNotice message="Trống" />} />
      <G.DescriptionList items={[
        { id: 'who', term: 'Người phụ trách', description: <G.Cluster gap="inline"><G.Avatar size="sm" name="Nguyễn Thị Phương Thảo" /><G.Text>Nguyễn Thị Phương Thảo</G.Text></G.Cluster> },
        { id: 'code', term: 'Mã', description: 'OR-2041' },
      ]} />
    </G.Stack>
  ),
};

export const Options: Story = {
  render: () => (
    <G.PaneGrid label="Hộp thư" areas={{ base: ['main'] }}>
      <G.Pane area="main" label="Nguồn">
        <G.PaneSection>
          <G.PaneHeader title="Nguồn đặt phòng" />
          <G.ListBox label="Nguồn" selectedIds={['b']} items={[
            { id: 'a', label: 'ezCloud', description: <G.InlineStatus state="done" label="Đang nối" />, leading: <G.Avatar kind="logo" hasPlate name="ezCloud" src={wordmark} /> },
            { id: 'b', label: 'Cổng đặt phòng nước ngoài', description: 'Lần cuối nhận đơn lúc chín giờ sáng', leading: <G.Avatar kind="logo" hasPlate name="Cổng" src={logo} /> },
          ]} />
        </G.PaneSection>
      </G.Pane>
    </G.PaneGrid>
  ),
};

export const Tiles: Story = {
  render: () => (
    <G.Grid kind="cards">
      <G.SurfaceCard kind="tile" {...{ name: 'Cổng đặt phòng nước ngoài', description: 'Nhận đơn và lịch trống', mark: { logo: { src: logo, alt: 'Cổng' } } }} />
      <G.SurfaceCard kind="tile" wholeAction={{ kind: 'button', label: 'Mở cuốn sổ giá phòng', press: noop }} {...{ name: 'Sổ giá phòng theo mùa của khu nghỉ ven biển', facts: ['12 trang', 'Sửa hôm qua'], badge: { label: 'Bản nháp', tone: 'warning' as const }, poster: { aspect: 'portrait' as const, image: { src: picture(30, 'Sổ giá'), alt: '' } } }} />
      <G.SurfaceCard kind="tile" {...{ name: 'Thanh toán', mark: { icon: MailGlyph }, description: 'Ví và thẻ' }} />
    </G.Grid>
  ),
};

export const Marks: Story = {
  render: () => (
    <G.SurfaceCard ariaLabel="Dấu">
      <G.Cluster gap="inline">
        <G.IconTile artwork={<G.BrandMark name={postgresqlLogo} />} />
        <G.Avatar kind="logo" hasPlate name="ezCloud" src={wordmark} />
        <G.Avatar kind="logo" hasPlate name="Cổng" src={logo} />
        <G.Avatar kind="logo" name="Cổng" src={logo} />
      </G.Cluster>
    </G.SurfaceCard>
  ),
};

const FullDialog = () => (
  <G.Dialog isOpen onOpenChange={noop} size="full" title="Sổ giá phòng theo mùa của khu nghỉ ven biển" badge={{ label: 'Bản nháp', tone: 'warning' }} tools={<G.Button variant="border" onPress={noop}>Hai trang</G.Button>} closeLabel="Đóng">
    <G.Text>Trang một của cuốn sổ.</G.Text>
  </G.Dialog>
);
export const WholeWindowDialog: Story = { render: () => <FullDialog /> };

const Viewer = () => {
  const [open, setOpen] = useState<string | null>('b');
  return (
    <>
      <G.Button variant="border" onPress={() => setOpen('a')}>Mở bộ ảnh</G.Button>
      <G.PictureViewer
        openId={open}
        onOpenChange={setOpen}
        labels={{ close: 'Đóng', previous: 'Ảnh trước', next: 'Ảnh sau', actualSize: 'Đúng cỡ', fit: 'Vừa khung' }}
        pictures={[
          { id: 'a', title: 'Bìa sổ giá', src: picture(30, 'Bìa'), alt: 'Bìa', caption: 'Bìa của cuốn sổ, in mùa hè.' },
          { id: 'b', title: 'Trang phòng đôi hướng vườn và phòng gia đình', src: picture(140, 'Trang 2'), alt: 'Trang hai', caption: 'Giá ngày thường và cuối tuần, kèm số phòng còn lại theo từng hạng.' },
          { id: 'c', title: 'Trang cuối', src: picture(220, 'Trang 3'), alt: 'Trang ba' },
        ]}
      />
    </>
  );
};
export const PicturesOfASet: Story = { render: () => <Viewer /> };
