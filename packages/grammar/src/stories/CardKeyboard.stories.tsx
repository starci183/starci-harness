import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';
import { noop } from './fixtures.js';
import { CardKeyboard } from '../core/composite/CardKeyboard/index.js';

/**
 * THE CARD KEYBOARD (0.64.16, `CardKeyboard`, drawn by `MessageBubble content="card"` from its `keyboard` and `replyKeyboard` data).
 * A message card in the Telegram shape: a one-line title, a muted line under it, the body, then ONE bottom area: rows of 1 to 3 keys edge to edge of the
 * card (a seam above, between rows and between the keys of a row; each key 44 tall at least; the primary filled, a danger key the danger look, a plain key
 * the neutral ink), a pick list (label start, price end), an input row (the field and the send key), the settled line once answered, or nothing; and a reply
 * keyboard attached under the card (one shared edge, its corners rounded). Read in both families (the Family toolbar: Offset Pop's seams are its 2px ink)
 * and both modes; the narrow story is a phone's 390 column.
 */
const meta: Meta = { title: 'Navigation & Data/Card keyboard', parameters: { layout: 'fullscreen' } };
export default meta;
type Story = StoryObj;

const Thread = ({ width = 720, children }: { readonly width?: number; readonly children: React.ReactNode }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16, maxInlineSize: width, background: 'var(--background)' }}>{children}</div>
);

const agent = { author: 'Agent Nội dung', isAgent: true, avatar: <G.Avatar name="Agent Nội dung" kind="agent" size="md" /> } as const;

/** The head every card of these stories shares: the one-line title, the muted line under it. */
const Head = ({ title, subtitle }: { readonly title: string; readonly subtitle?: string }) => (
  <G.Stack gap="identity">
    <G.Text role="label.item" overflow="truncate">{title}</G.Text>
    {subtitle === undefined ? null : <G.Text role="caption">{subtitle}</G.Text>}
  </G.Stack>
);

const body = (title: string, subtitle: string, words: string) => (
  <G.Stack gap="row">
    <Head title={title} subtitle={subtitle} />
    <G.Text role="body">{words}</G.Text>
  </G.Stack>
);

/** Rows of one, two and three keys: one key takes the row, two split it, three stand as equal cells; the primary is filled, the danger key loses something, an open key ends in the arrow. */
export const KeyboardRows: Story = {
  render: () => (
    <Thread>
      <G.MessageBubble
        {...agent}
        content="card"
        measure="wide"
        body={body('Duyệt bài đăng Facebook: Ưu đãi gội đầu dưỡng sinh tháng 12', 'Duyệt bài · Agent Nội dung · 10:32', 'Bài viết đã sẵn sàng, đăng lúc 19:00 hôm nay nếu bạn duyệt.')}
        keyboard={{
          kind: 'rows',
          label: 'Duyệt bài đăng',
          rows: [
            [{ id: 'approve', label: 'Duyệt và đăng', kind: 'primary', onPress: noop }],
            [{ id: 'edit', label: 'Sửa', onPress: noop }, { id: 'decline', label: 'Từ chối', kind: 'danger', onPress: noop }],
            [{ id: 'now', label: 'Đăng ngay', onPress: noop }, { id: 'tomorrow', label: 'Sáng mai', onPress: noop }, { id: 'open', label: 'Xem bài', opens: true, href: '#post' }],
          ],
        }}
      />
      <G.MessageBubble
        {...agent}
        content="card"
        body={body('Một hàng bốn nút', 'Hàng dài hơn ba nút được chia thành hàng ba', 'Không nút nào bị mất.')}
        keyboard={{ kind: 'rows', label: 'Bốn lựa chọn', rows: [[{ id: 'a', label: 'Một', onPress: noop }, { id: 'b', label: 'Hai', onPress: noop }, { id: 'c', label: 'Ba', onPress: noop }, { id: 'd', label: 'Bốn', onPress: noop }]] }}
      />
    </Thread>
  ),
};

/** A pick list: one key per row, the service at the start and its price at the end; the longest label wraps inside its key, the price keeps its line. */
export const PickList: Story = {
  render: () => (
    <Thread>
      <G.MessageBubble
        {...agent}
        content="card"
        body={body('Chọn dịch vụ cho lịch hẹn thứ Bảy', 'Đặt lịch · Lễ tân', 'Khách Mai Phương hỏi giá, chọn một dịch vụ để gửi báo giá.')}
        keyboard={{
          kind: 'list',
          label: 'Dịch vụ',
          keys: [
            { id: 'wash', label: 'Gội đầu dưỡng sinh', meta: '120.000 ₫', onPress: noop },
            { id: 'massage', label: 'Massage cổ vai gáy kết hợp xông hơi thảo dược 60 phút', meta: '350.000 ₫', onPress: noop },
            { id: 'combo', label: 'Combo chăm sóc da mặt', meta: '590.000 ₫', kind: 'primary', onPress: noop },
            { id: 'full', label: 'Hết chỗ', meta: '0 chỗ', isDisabled: true },
          ],
        }}
      />
    </Thread>
  ),
};

const CardWithInput = () => {
  const [value, setValue] = useState('');
  return (
    <G.MessageBubble
      {...agent}
      content="card"
      body={body('Khách hẹn lại lúc nào?', 'Chăm sóc khách · chờ bạn trả lời', 'Nhập ngày giờ khách muốn hẹn, agent sẽ ghi lịch.')}
      keyboard={{
        kind: 'input',
        field: <G.Input id="card-input-when" name="when" label="Ngày giờ hẹn" isLabelHidden placeholder="Ví dụ: thứ Bảy 10:00" value={value} onValueChange={setValue} />,
        send: { id: 'send', label: 'Gửi', isDisabled: value.trim() === '', onPress: noop },
      }}
    />
  );
};

/** The input row inside the card: the field fills the row, the send key is the primary beside it, both at the card's inset under the full-bleed seam. */
export const InputRow: Story = { render: () => <Thread><CardWithInput /></Thread> };

/** The reply keyboard attached under the card: the face's bottom corners squared, the keyboard continues its edge and rounds its own corners; with an inline keyboard too. */
export const ReplyKeyboard: Story = {
  render: () => (
    <Thread>
      <G.MessageBubble
        {...agent}
        content="card"
        body={body('Lượt chạy chờ bạn: gửi báo giá cho Quốc Bảo', 'Bán hàng · bước 3/5', 'Báo giá 2 dịch vụ, tổng 470.000 ₫.')}
        replyKeyboard={{ kind: 'rows', label: 'Trả lời nhanh', rows: [[{ id: 'yes', label: 'Gửi luôn', kind: 'primary', onPress: noop }, { id: 'no', label: 'Để sau', onPress: noop }], [{ id: 'stop', label: 'Dừng lượt chạy', kind: 'danger', onPress: noop }]] }}
      />
      <G.MessageBubble
        {...agent}
        content="card"
        body={body('Hai vùng bàn phím', 'Bàn phím trong thẻ và bàn phím trả lời', 'Hàng trên là của thẻ, hàng dưới gắn liền dưới thẻ.')}
        keyboard={{ kind: 'rows', label: 'Hành động', rows: [[{ id: 'open', label: 'Mở hồ sơ', opens: true, href: '#lead' }]] }}
        replyKeyboard={{ kind: 'rows', label: 'Trả lời nhanh', rows: [[{ id: 'a', label: 'Đã gọi', onPress: noop }, { id: 'b', label: 'Không nghe máy', onPress: noop }]] }}
      />
    </Thread>
  ),
};

/** The plain card (no bottom area), the answered card (the keyboard folded to one muted line) and a pending answer (the pressed key keeps its label, busy). */
export const PlainSettledPending: Story = {
  render: () => (
    <Thread>
      <G.MessageBubble {...agent} content="card" body={body('Đã đăng bài lên Facebook', 'Đăng bài · 19:00', 'Bài viết đã lên trang, 0 bình luận.')} />
      <G.MessageBubble {...agent} content="card" body={body('Duyệt bài đăng Facebook', 'Duyệt bài · 10:32', 'Bài viết đã sẵn sàng.')} keyboard={{ kind: 'settled', line: 'Đã duyệt bởi Hiền Mai · 10:35' }} />
      <G.MessageBubble
        {...agent}
        content="card"
        body={body('Duyệt bài đăng Facebook', 'Duyệt bài · 10:32', 'Bài viết đã sẵn sàng.')}
        keyboard={{ kind: 'rows', label: 'Duyệt bài đăng', rows: [[{ id: 'approve', label: 'Duyệt và đăng', kind: 'primary', isPending: true, onPress: noop }, { id: 'decline', label: 'Từ chối', kind: 'danger', isDisabled: true, onPress: noop }]] }}
      />
    </Thread>
  ),
};

/** A structured card message with a DescriptionList and CardKeyboard rows (primary first, open action last). */
export const StructuredCardActions: Story = {
  render: () => (
    <Thread>
      <G.MessageBubble
        {...agent}
        content="card"
        body={
          <G.Stack gap="row">
            <Head title="Khách mới: Mai Phương" subtitle="Tin Zalo · 14:16" />
            <G.DescriptionList items={[{ id: 'k', term: 'Dịch vụ', description: 'Gội đầu dưỡng sinh' }, { id: 'h', term: 'Hẹn', description: 'Thứ Bảy, 10:00' }]} />
          </G.Stack>
        }
        keyboard={{
          kind: 'rows',
          label: 'Khách mới',
          rows: [[
            { id: 'take', label: 'Nhận khách', kind: 'primary', onPress: noop },
            { id: 'later', label: 'Để sau', onPress: noop },
            { id: 'open', label: 'Mở hồ sơ', opens: true, href: '#lead' },
          ]],
        }}
      />
      <G.MessageBubble
        author="NIVO"
        avatar={<G.Avatar name="NIVO" size="md" />}
        content="card"
        body={
          <G.Stack gap="row">
            <G.Cluster gap="inline" align="center">
              <G.StatusDot tone="danger" aria-label="Quá hạn" />
              <G.Text role="label.item">Quá hạn liên hệ: Quốc Bảo</G.Text>
            </G.Cluster>
            <G.DescriptionList items={[{ id: 'late', term: 'Trễ', description: '2 ngày' }]} />
          </G.Stack>
        }
        keyboard={{
          kind: 'rows',
          label: 'Quá hạn liên hệ',
          rows: [[
            { id: 'call', label: 'Gọi lại', onPress: noop },
            { id: 'snooze', label: 'Hoãn 1 ngày', onPress: noop },
            { id: 'drop', label: 'Bỏ qua', onPress: noop },
          ]],
        }}
      />
    </Thread>
  ),
};

/** A phone's column (390): long labels wrap inside their keys, the keys keep their equal share and the 44 floor, the input row keeps the send key whole. */
export const Narrow: Story = {
  render: () => (
    <Thread width={390}>
      <G.MessageBubble
        {...agent}
        content="card"
        body={body('Duyệt bài đăng Facebook: Ưu đãi gội đầu dưỡng sinh tháng 12', 'Duyệt bài · Agent Nội dung', 'Bài viết đã sẵn sàng.')}
        keyboard={{ kind: 'rows', label: 'Duyệt bài đăng', rows: [[{ id: 'approve', label: 'Duyệt và đăng ngay bây giờ', kind: 'primary', onPress: noop }, { id: 'edit', label: 'Sửa nội dung', onPress: noop }, { id: 'decline', label: 'Từ chối', kind: 'danger', onPress: noop }]] }}
      />
      <CardWithInput />
    </Thread>
  ),
};

export const CardKeyboardHostGround: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.SurfaceCard>
        <G.Stack gap="row">
          <G.Heading level={3}>Approval request</G.Heading>
          <G.Text tone="muted">Send revised quotation to customer?</G.Text>
        </G.Stack>
        <CardKeyboard
          kind="rows"
          label="Approval actions"
          rows={[
            [
              { id: 'approve', label: 'Approve', kind: 'primary', onPress: () => undefined },
              { id: 'reject', label: 'Reject', kind: 'danger', onPress: () => undefined },
            ],
            [{ id: 'later', label: 'Review later', kind: 'plain', onPress: () => undefined }],
          ]}
        />
      </G.SurfaceCard>
      <G.SurfaceCard>
        <G.Stack gap="row">
          <G.Heading level={3}>Pick a channel</G.Heading>
        </G.Stack>
        <CardKeyboard
          kind="list"
          label="Channel choices"
          keys={[
            { id: 'zalo', label: 'Zalo OA', meta: 'Connected', onPress: () => undefined },
            { id: 'email', label: 'Support email', meta: '2 pending', onPress: () => undefined },
          ]}
        />
      </G.SurfaceCard>
    </G.Stack>
  ),
};
