import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';

const meta: Meta = {
  title: 'Forms/Textarea',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.Textarea
        label="Ghi chú bàn giao ca"
        description="Tóm tắt các đầu việc cần ca sau tiếp nhận."
        placeholder="Nhập ghi chú chi tiết cho ca chiều"
      />
      <G.Textarea
        label="Tin nhắn phản hồi khách hàng"
        defaultValue="Đơn hàng của anh đã được xác nhận và bàn giao cho đơn vị vận chuyển."
        send={{ label: 'Gửi', onPress: () => undefined }}
      />
    </G.Stack>
  ),
};

export const States: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.Textarea
        label="Lý do từ chối duyệt"
        errorMessage="Vui lòng nêu rõ lý do tối thiểu 10 ký tự."
        isRequired
      />
      <G.Textarea
        label="Biên bản đã chốt"
        defaultValue="Toàn bộ chứng từ quý IV đã được đối soát xong."
        isDisabled
      />
      <G.SurfaceCard label="Ghi chú trong thẻ">
        <G.Textarea label="Mô tả yêu cầu" placeholder="Mô tả ngữ cảnh và kết quả mong muốn" />
      </G.SurfaceCard>
    </G.Stack>
  ),
};

export const Loading: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.Textarea label="Ghi chú bàn giao ca" description="Đang tải bản nháp gần nhất." isLoading />
    </G.Stack>
  ),
};

const EDGE = '-----';
const SAMPLE = [`${EDGE}BEGIN SAMPLE${EDGE}`, ...Array.from({ length: 6 }, (_, row) => `mau${row}`.repeat(17)), `${EDGE}END SAMPLE${EDGE}`].join('\n');

const Secret = ({ start = '', errorMessage, isDisabled, isLoading }: { readonly start?: string; readonly errorMessage?: string; readonly isDisabled?: boolean; readonly isLoading?: boolean }) => {
  const [value, setValue] = useState(start);
  return (
    <G.Textarea
      kind="secret"
      label="Khoá SSH riêng của khách"
      description="Dán khoá khách cấp cho lần này. Khoá bị xoá khi xong."
      placeholder="Dán khoá riêng vào đây"
      rows={6}
      value={value}
      onValueChange={setValue}
      revealLabel="Hiện khoá"
      hideLabel="Ẩn khoá"
      isRequired
      {...(errorMessage === undefined ? {} : { errorMessage })}
      {...(isDisabled === undefined ? {} : { isDisabled })}
      {...(isLoading === undefined ? {} : { isLoading })}
    />
  );
};

/** A secret of several lines: empty, hidden after the paste, and refused; the eye shows it. While it is hidden the page holds the dots and never the value. */
export const SecretEmpty: Story = { render: () => <G.Stack gap="section" measure="form"><Secret /></G.Stack> };
export const SecretHidden: Story = { render: () => <G.Stack gap="section" measure="form"><Secret start={SAMPLE} /></G.Stack> };
/** Shown: the story presses the eye, as the reader does. */
export const SecretShown: Story = {
  render: () => <G.Stack gap="section" measure="form"><Secret start={SAMPLE} /></G.Stack>,
  play: ({ canvasElement }) => { canvasElement.querySelector<HTMLButtonElement>('.starci-core-textarea-reveal button')?.click(); },
};
export const SecretRefused: Story = { render: () => <G.Stack gap="section" measure="form"><Secret start={SAMPLE} errorMessage="Khoá chưa đúng định dạng, hoặc có mật khẩu." /></G.Stack> };
export const SecretDisabledAndLoading: Story = { render: () => <G.Stack gap="section" measure="form"><Secret start={SAMPLE} isDisabled /><Secret isLoading /></G.Stack> };
