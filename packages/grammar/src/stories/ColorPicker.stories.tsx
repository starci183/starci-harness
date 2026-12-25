import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';

/**
 * ColorPicker: single-line field at the one control height combining a colour swatch popover trigger and editable hex input,
 * with curated presets, disabled/invalid states, and skeleton loading.
 */
const meta: Meta = {
  title: 'Forms/ColorPicker',
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj;

const PRESETS: ReadonlyArray<G.ColorPickerPreset> = [
  { value: '#E11D74', label: 'Hồng NIVO' },
  { value: '#2563EB', label: 'Xanh dương' },
  { value: '#0F766E', label: 'Xanh ngọc' },
  { value: '#15803D', label: 'Xanh lá' },
  { value: '#DC2626', label: 'Đỏ thương hiệu' },
  { value: '#3F3F46', label: 'Xám than' },
];

export const InteractiveWithPresets: Story = {
  render: () => {
    const [value, setValue] = useState('#E11D74');
    return (
      <div style={{ maxInlineSize: '20rem' }}>
        <G.Stack gap="row">
          <G.ColorPicker
            label="Màu thương hiệu chính"
            description="Dùng cho nút chính, thẻ đang chọn và chỉ báo tiến độ."
            value={value}
            onValueChange={setValue}
            presets={PRESETS}
            openLabel="Chọn màu thương hiệu"
            presetsLabel="Bảng màu gợi ý"
          />
          <G.Text role="caption" tone="muted">Mã màu đang chọn: {value}</G.Text>
        </G.Stack>
      </div>
    );
  },
};

export const StatesAndValidation: Story = {
  render: () => (
    <div style={{ maxInlineSize: '20rem' }}>
      <G.Stack gap="section">
        <G.ColorPicker
          label="Màu bị khoá"
          defaultValue="#2563EB"
          isDisabled
        />
        <G.ColorPicker
          label="Màu chỉ đọc"
          defaultValue="#0F766E"
          isReadOnly
        />
        <G.ColorPicker
          label="Màu nhấn không hợp lệ"
          defaultValue="#DC2626"
          isInvalid
          errorMessage="Vui lòng nhập mã hex 6 ký tự hợp lệ."
        />
      </G.Stack>
    </div>
  ),
};

export const Loading: Story = {
  render: () => (
    <div style={{ maxInlineSize: '20rem' }}>
      <G.ColorPicker
        label="Màu thương hiệu chính"
        description="Đang tải cấu hình giao diện chi nhánh..."
        defaultValue="#E11D74"
        isLoading
      />
    </div>
  ),
};
