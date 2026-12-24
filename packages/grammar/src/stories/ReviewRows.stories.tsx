import type { Meta, StoryObj } from '@storybook/react-vite';
import { BrandMark, Progress, RadioGroup, Section, Stack, Switch } from '../core/index.js';

const meta: Meta = { title: 'Navigation & Data/Review rows' };
export default meta;

export const SwitchToolAndProgress: StoryObj = {
  render: () => (
    <Stack gap="section">
      <RadioGroup label="Công cụ bạn dùng" value="a" options={[{ value: 'a', label: 'Sổ kho', logo: <BrandMark name="google" /> }, { value: 'b', label: 'Sổ nợ', logo: <BrandMark name="github" /> }]} />
      <Switch label="Chỉ đơn chưa giao" description="Ẩn các đơn anh Bảy đã nhận." />
      <Section
        kind="list"
        title="Trại Tấn Dũng"
        empty="Chưa có ao nào"
        items={[
          { id: 'ao-1', title: 'Ao số 1', detail: <Progress label="Đã cho ăn" value={0} />, onPress: () => undefined },
          { id: 'ao-2', title: 'Ao số 2', detail: <Progress label="Đã cho ăn" value={40} />, onPress: () => undefined },
        ]}
      />
    </Stack>
  ),
};
