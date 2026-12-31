import { useState } from 'react';
import { HeroDocumentText } from '../../../core/leaf/Icon/heroicons.js';
import { HeroPencilSquare, HeroRobot } from '../../heroicons.js';
import { Alert, Cluster, IconButton, Link, Page, Pane, PaneGrid, PaneHeader, PaneSection, Progress, Section, Tabs } from '../../../common/index.js';

const noop = (): void => undefined;
const care = { soft: 'var(--grammar-pink-soft)', ink: 'var(--grammar-pink-soft-foreground)' } as const;

export const OverviewPage = () => {
  const [view, setView] = useState('today');
  return (
    <Page chrome="panes">
      <PaneGrid label="Tổng quan" areas={{ base: ['main', 'aside'], wide: ['main aside'] }} columns={{ base: ['fill'], wide: ['fill', 'standard'] }} rows={{ base: ['auto', 'auto'], wide: ['fill'] }}>
        <Pane area="main" content="full" scroll label="Tổng quan">
          <PaneSection gap="section">
            <PaneHeader
              headingLevel={1}
              title="Chào buổi sáng, An"
              description="Thứ Tư, 23/12, số liệu lúc 10:40"
              actions={<Cluster gap="inline" wrap={false}><Tabs kind="views" label="Xem" selectedKey={view} onSelect={setView} items={[{ id: 'today', label: 'Hôm nay' }, { id: 'figures', label: 'Số liệu' }]} /><IconButton variant="link" glyph="more" label="Thêm lệnh" onPress={noop} /></Cluster>}
            />
            <Alert tone="negative" title="Kế toán không đọc được sao kê" description="3 lần chạy đối soát thanh toán đang dừng, chờ bạn xem." action={{ label: 'Xem lần chạy', onAction: noop }} />
            <Section
              kind="list"
              title="Chờ bạn"
              count={6}
              isAttention
              headingLevel={2}
              action={<Link variant="head" href="/approvals">Xem tất cả</Link>}
              empty={null}
              items={[
                { id: 'off', title: 'Giảm 15% cho đơn LH00043?', description: 'Bán hàng · Gửi báo giá, 8.640.000 đ', leading: { icon: HeroRobot, tone: 'success' }, badges: [{ label: 'Hạn 17:00', tone: 'warning' }], action: { label: 'Xem và duyệt', press: noop } },
                { id: 'due', title: 'Gửi tin nhắc cho 4 đơn quá hạn?', description: 'Kế toán · Nhắc thanh toán, từ hôm qua 16:05', leading: { icon: HeroRobot, tone: 'warning' }, action: { label: 'Xem và duyệt', press: noop } },
                { id: 'ask', title: 'Khách hỏi lịch giao trong tuần, trả lời theo lịch nào?', description: 'Chăm sóc · Từ 08:40', leading: { icon: HeroRobot, tone: care }, action: { label: 'Trả lời', press: noop } },
              ]}
            />
            <Section
              kind="list"
              title="Kết quả mới nhất"
              headingLevel={2}
              action={<Link variant="head" href="/flows">Mở Luồng việc</Link>}
              empty={null}
              items={[
                { id: 'a', title: 'Gửi báo giá', titleNote: 'Anh Quốc Bảo', description: '10:02', meta: { text: 'Xong' } },
                { id: 'b', title: 'Xác nhận đơn hàng', titleNote: 'Chị Mai Phương', description: '09:02', meta: { text: 'Xong' } },
                { id: 'c', title: 'Báo đơn mới vào nhóm nội bộ', description: '08:02', meta: { text: 'Xong' } },
                { id: 'd', title: 'Hẹn lịch với khách', titleNote: 'Chị Thanh Vy', description: '07:02, Zalo không trả lời', badges: [{ label: 'Đã dừng', tone: 'danger' }] },
              ]}
            />
          </PaneSection>
        </Pane>
        <Pane area="aside" content="full" scroll label="Đang chạy và số liệu">
          <PaneSection gap="section">
            <Section
              kind="list"
              title="Đang chạy"
              count={2}
              headingLevel={2}
              empty={null}
              items={[
                { id: 'quote', title: 'Báo giá cho khách', description: 'Bán hàng · bước 2/4, soạn báo giá', leading: { icon: HeroDocumentText }, detail: <Progress label="Báo giá cho khách" steps={{ total: 4, completed: 1 }} /> },
                { id: 'daily', title: 'Báo cáo ngày', description: 'Vận hành · từ 10:30', leading: { icon: HeroPencilSquare } },
              ]}
            />
            <Section kind="figures" title="Hôm nay" headingLevel={2} items={[{ id: 'taken', term: 'Doanh thu', value: '4.770.000', unit: 'đ', meta: 'Kỳ trước 4.040.000 đ' }, { id: 'leads', term: 'Lead mới tuần này', value: 23, meta: 'Kỳ trước 17' }]} />
            <Section
              kind="list"
              title="Agent"
              count={4}
              headingLevel={2}
              empty={null}
              items={[
                { id: 'books', title: 'Kế toán', description: 'Dừng ở Đối soát', leading: { icon: HeroRobot, tone: 'warning' }, meta: { text: '4 việc xong' } },
                { id: 'sales', title: 'Bán hàng', description: 'Đang soạn báo giá', leading: { icon: HeroRobot, tone: 'success' }, meta: { text: '9 việc xong' } },
                { id: 'care', title: 'Chăm sóc', description: 'Chờ bạn trả lời', leading: { icon: HeroRobot, tone: care }, meta: { text: '5 việc xong' } },
                { id: 'ops', title: 'Vận hành', description: 'Đang làm báo cáo ngày', leading: { icon: HeroRobot, tone: 'info' } },
              ]}
            />
          </PaneSection>
        </Pane>
      </PaneGrid>
    </Page>
  );
};
