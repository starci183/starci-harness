import { Page, Section } from '../../../common/index.js';
import { BarChart } from '../../../core/ext/recharts/index.js';

const noop = (): void => undefined;

const takings = [
  { day: 'T5 10/12', amount: 8.2 }, { day: 'T6 11/12', amount: 11.4 }, { day: 'T7 12/12', amount: 17.8 }, { day: 'CN 13/12', amount: 0 },
  { day: 'T2 14/12', amount: 6.9 }, { day: 'T3 15/12', amount: 9.3 }, { day: 'T4 16/12', amount: 10.1 }, { day: 'T5 17/12', amount: 9.8 },
  { day: 'T6 18/12', amount: 13.6 }, { day: 'T7 19/12', amount: 21.5 }, { day: 'CN 20/12', amount: 0 }, { day: 'T2 21/12', amount: 8.7 },
  { day: 'T3 22/12', amount: 12.2 }, { day: 'T4 23/12', amount: 7.4 },
];

export const OverviewPage = () => (
  <Page header={{ title: 'Thứ Tư, 23 tháng 12' }}>
    <Section
      kind="list"
      title="Chờ bạn"
      headingLevel={2}
      empty={null}
      items={[
        { id: 'quote', title: 'Báo giá trẻ hoá da cho Trần Thu Hà, 9.600.000 đ', description: 'Chị Hà đến lúc 14:00, báo giá cần gửi trước', action: { label: 'Xem và duyệt', variant: 'primary', href: '/customers/ha' }, actionPlacement: 'end' },
        { id: 'missed', title: 'Đặng Quỳnh Trang lỡ hẹn sáng nay', description: 'Mụn viêm, buổi 2 trên 6', action: { label: 'Đặt lại', press: noop }, actionPlacement: 'end' },
        { id: 'stock', title: 'Kem chống nắng còn 3 tuýp', description: 'Mỗi tuần bán khoảng 9 tuýp', action: { label: 'Đặt thêm', press: noop }, actionPlacement: 'end' },
      ]}
    />
    <Section
      kind="figures"
      title="Tới giờ này"
      headingLevel={2}
      items={[
        { id: 'visits', term: 'Khách đã khám', value: 7, unit: 'trên 12' },
        { id: 'takings', term: 'Đã thu', value: '7.400.000', unit: 'đ' },
        { id: 'free', term: 'Giờ còn trống', value: '16:45', meta: 'BS. Vy, 45 phút' },
      ]}
    />
    <Section
      kind="list"
      title="Chiều nay"
      count={5}
      headingLevel={2}
      empty={null}
      items={[
        { id: 'ha', title: '14:00 Trần Thu Hà', description: 'Trị nám, BS. Minh, phòng 2', leading: { avatar: { name: 'Trần Thu Hà' } }, href: '/customers/ha' },
        { id: 'long', title: '14:45 Ngô Thành Long', description: 'Cắt chỉ, điều dưỡng Thảo, phòng 1', leading: { avatar: { name: 'Ngô Thành Long' } }, href: '/customers/long' },
        { id: 'phuc', title: '15:30 Lê Hoàng Phúc', description: 'Mụn viêm, tái khám, BS. Minh, phòng 2', leading: { avatar: { name: 'Lê Hoàng Phúc' } }, href: '/customers/phuc' },
        { id: 'ngoc', title: '16:15 Nguyễn Bảo Ngọc', description: 'Soi da lần đầu, BS. Vy, phòng 3', leading: { avatar: { name: 'Nguyễn Bảo Ngọc' } }, href: '/customers/ngoc' },
        { id: 'an', title: '17:30 Mai Thiên An', description: 'Lấy thuốc, quầy', leading: { avatar: { name: 'Mai Thiên An' } }, href: '/customers/an' },
      ]}
    />
    <Section title="Tiền thu 14 ngày qua" fact="136,9 triệu đồng" headingLevel={2}>
      <BarChart data={takings} xKey="day" yKey="amount" height={220} highlightLast seriesLabel="Đã thu" ariaLabel="Tiền thu mỗi ngày, triệu đồng" emptyLabel="Chưa thu khoản nào" formatX={(day) => String(day).slice(3)} formatY={(value) => `${value.toLocaleString('vi')} tr`} />
    </Section>
  </Page>
);
