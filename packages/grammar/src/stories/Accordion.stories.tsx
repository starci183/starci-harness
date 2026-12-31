import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { Matrix } from './fixtures.js';
import { State } from './fixtures.js';

const meta: Meta = { title: 'Catalog/Accordion', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Accordion
    label="Câu hỏi thường gặp"
    defaultExpandedIds={['billing']}
    items={[
      {
        id: 'billing',
        title: 'Thanh toán theo tháng hay theo năm?',
        content: <G.Text>Bạn có thể chọn chu kỳ tháng hoặc năm và đổi bất cứ lúc nào trong phần cài đặt.</G.Text>,
      },
      {
        id: 'seats',
        title: 'Có giới hạn số thành viên không?',
        content: <G.Text>Gói Business bao gồm 10 thành viên và có thể mở rộng thêm theo nhu cầu.</G.Text>,
      },
      {
        id: 'security',
        title: 'Dữ liệu khách hàng được lưu ở đâu?',
        content: <G.Text>Toàn bộ dữ liệu được mã hoá khi lưu trữ và sao lưu tự động mỗi ngày.</G.Text>,
      },
    ]}
  />
);

/** The steps of one run: on a phone each step's state line is under its name, the short one too. */
export const StepSummaries: Story = {
  render: () => (
    <G.Accordion label="Các bước" items={[
      { id: 'a', title: 'Nhận yêu cầu báo giá', summary: 'Xong · Hệ thống · 08:00 22/12', leading: { state: 'done', position: 1 }, content: <G.Text>Đầu vào</G.Text> },
      { id: 'b', title: 'Gửi báo giá', summary: 'Dừng', leading: { state: 'problem', position: 2 }, content: <G.Text>Đầu vào</G.Text> },
    ]} />
  ),
  play: async ({ canvasElement }) => {
    const isPhone = window.matchMedia('(max-width: 30rem)').matches;
    for (const head of canvasElement.querySelectorAll('[data-grammar-accordion-trigger]')) {
      const title = head.querySelector('.starci-core-generic-accordion-title')?.getBoundingClientRect();
      const summary = head.querySelector('.starci-core-generic-accordion-summary')?.getBoundingClientRect();
      if (title === undefined || summary === undefined) throw new Error('a step without its state line');
      if (isPhone) await expect(summary.top).toBeGreaterThanOrEqual(title.bottom - 1);
      else await expect(summary.top).toBeLessThan(title.bottom);
    }
  },
};

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };

export const DisclosureAccordionExpandable: Story = {
  render: () => (
    <Matrix maxWidth={720}>
      <State label="Accordion — ready" direction="column">
        <G.Accordion
          label="Câu hỏi vận hành"
          items={[
            { id: 'q1', title: 'Thời gian lưu trữ nhật ký kiểm toán', content: <G.Text>Mọi thao tác phê duyệt được lưu giữ 365 ngày theo không gian làm việc.</G.Text> },
            { id: 'q2', title: 'Phân quyền phê duyệt đơn hàng', content: <G.Text>Quản lý trực tiếp có thể duyệt đơn vượt hạn mức trong cùng một màn hình.</G.Text> },
          ]}
        />
      </State>
      <State label="Accordion — region loading" direction="column">
        <G.SurfaceCard isLoading>
          <G.Accordion
            label="Câu hỏi vận hành"
            items={[
              { id: 'q1', title: 'Thời gian lưu trữ nhật ký kiểm toán', content: <G.Text>Mọi thao tác phê duyệt được lưu giữ 365 ngày theo không gian làm việc.</G.Text> },
              { id: 'q2', title: 'Phân quyền phê duyệt đơn hàng', content: <G.Text>Quản lý trực tiếp có thể duyệt đơn vượt hạn mức trong cùng một màn hình.</G.Text> },
            ]}
          />
        </G.SurfaceCard>
      </State>
      <State label="Disclosure & Expandable — ready" direction="column">
        <G.Stack gap="row">
          <G.Disclosure title="Chi tiết kết nối kênh Zalo OA" summary="Đã đồng bộ 5 phút trước" body={<G.Text>Trạng thái webhook đang hoạt động ổn định.</G.Text>} />
          <G.Expandable content="Bản tóm tắt ca trực tối thứ Sáu: 42 hội thoại đã được phân loại tự động, 4 yêu cầu hoàn tiền chuyển trưởng ca duyệt và 100% khách hàng nhận phản hồi dưới 2 phút." moreLabel="Xem thêm" lessLabel="Thu gọn" />
        </G.Stack>
      </State>
      <State label="Disclosure & Expandable — region loading" direction="column">
        <G.SurfaceCard isLoading>
          <G.Stack gap="row">
            <G.Disclosure title="Chi tiết kết nối kênh Zalo OA" summary="Đã đồng bộ 5 phút trước" body={<G.Text>Trạng thái webhook đang hoạt động ổn định.</G.Text>} />
            <G.Expandable content="Bản tóm tắt ca trực tối thứ Sáu: 42 hội thoại đã được phân loại tự động, 4 yêu cầu hoàn tiền chuyển trưởng ca duyệt và 100% khách hàng nhận phản hồi dưới 2 phút." moreLabel="Xem thêm" lessLabel="Thu gọn" />
          </G.Stack>
        </G.SurfaceCard>
      </State>
    </Matrix>
  ),
};

DisclosureAccordionExpandable.parameters = { ...{ layout: 'padded' }, ...DisclosureAccordionExpandable.parameters };

const VIEWPORTS = {
  phone360: { name: 'Phone 360 x 740', styles: { width: '360px', height: '740px' }, type: 'mobile' },
  phone375: { name: 'Phone 375 x 812', styles: { width: '375px', height: '812px' }, type: 'mobile' },
  phone390: { name: 'Phone 390 x 844', styles: { width: '390px', height: '844px' }, type: 'mobile' },
} as const;

const at = (value: keyof typeof VIEWPORTS) => ({
  parameters: { viewport: { options: VIEWPORTS }, grammar: { bleed: true } },
  globals: { viewport: { value, isRotated: false } },
});

/* ---------------------------------------------------------------- 3. Accordion head is 40 */

const FAQ: ReadonlyArray<G.AccordionItem> = [
  { id: 'install', title: 'Cài đặt mất bao lâu?', content: <G.Text>Chưa đầy một tiếng là có đội ngũ nhân viên AI làm việc.</G.Text> },
  { id: 'data', title: 'Dữ liệu của cửa hàng nằm ở đâu, và ai được phép xem lịch sử trò chuyện với khách?', content: <G.Text>Trên máy chủ của bạn; chỉ người bạn cho phép mới xem được.</G.Text> },
  { id: 'price', title: 'Giá bao nhiêu?', content: <G.Text>Xem trang bảng giá.</G.Text> },
];

/** The first and third heads are one line (one control height each); the second wraps on a phone and grows by its line, 8 above and below. The caret ends each head. */
export const Accordion375: Story = {
  name: 'Accordion: a one-line head is one control height (375)',
  ...at('phone375'),
  render: () => <div style={{ padding: 16 }}><G.Accordion label="Câu hỏi thường gặp" items={FAQ} defaultExpandedIds={['price']} /></div>,
};

/** A list in an open fold: the accordion is the one surface, so its rows are flat on the body's words, never a card in the card. */
export const ListInOpenFold: Story = {
  render: () => (
    <G.Accordion
      label="Documents"
      defaultExpandedIds={['docs']}
      items={[{
        id: 'docs',
        title: 'Documents',
        summary: '2 documents',
        content: <G.Section kind="list" ariaLabel="Documents" items={[{ id: 'a', title: 'Price list 2026', description: 'Public, 14 passages', href: '#a' }, { id: 'b', title: 'Opening hours', description: 'Internal, 3 passages', href: '#b' }]} empty={null} />,
      }]}
    />
  ),
};

ListInOpenFold.parameters = { ...{ grammar: { bleed: false } }, ...ListInOpenFold.parameters };

/** On a phone the summary of a row with a mark stands under its title, in the text column. */
export const MarkedSummaries: Story = {
  render: () => (
    <div style={{ maxWidth: '22rem' }}>
      <G.Accordion
        label="Setup"
        items={[
          { id: 'mail', title: 'Connect the mailbox', summary: 'Connected as team@example.com', leading: { state: 'done', position: 1 }, content: <G.Text>Mailbox</G.Text> },
          { id: 'people', title: 'Choose who answers', summary: 'Two people', leading: { state: 'todo', position: 2 }, content: <G.Text>People</G.Text> },
        ]}
      />
    </div>
  ),
};
