import type { Meta, StoryObj } from '@storybook/react-vite';
import { Accordion, Alert, CopyField, Stack } from '../core/index.js';

const meta: Meta = { title: 'Forms/Copy field on a surface' };
export default meta;

export const InANoticeAndAFold: StoryObj = {
  render: () => (
    <Stack gap="section">
      <Alert tone="cautionary" title="Mã mới, chỉ hiện một lần" form={<CopyField label="Mã đơn" isLabelHidden copyLabel="Sao chép" copiedLabel="Đã chép" copyErrorLabel="Không chép được" value="DH0123-trai-tan-dung" />} />
      <Accordion label="Lệnh" items={[{ id: 'a', title: 'Chạy lệnh cho anh Bảy', content: <CopyField label="Lệnh" isLabelHidden copyLabel="Sao chép" copiedLabel="Đã chép" copyErrorLabel="Không chép được" value="starci-relay case run h1" /> }]} defaultExpandedIds={['a']} />
    </Stack>
  ),
};
