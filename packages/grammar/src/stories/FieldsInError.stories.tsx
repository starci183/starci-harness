import type { Meta, StoryObj } from '@storybook/react-vite';
import { Checkbox, CheckboxGroup, ComboBox, DateField, DatePicker, DateRangePicker, Field, FileDropzone, Input, NumberField, OtpInput, RadioGroup, SearchField, Select, Stack, Textarea, TimeField } from '../core/index.js';

const meta: Meta = { title: 'Forms/Fields in error' };
export default meta;

const PONDS = [{ id: 'a', label: 'Ao số 1' }, { id: 'b', label: 'Ao số 2' }];
const CHOICES = [{ value: 'a', label: 'Giao sáng' }, { value: 'b', label: 'Giao chiều' }];
const bad = { isInvalid: true, errorMessage: 'Chưa đúng.' } as const;

export const EveryKind: StoryObj = {
  render: () => (
    <Stack gap="row">
      <Input id="ten" name="ten" label="Tên trại" defaultValue="x" {...bad} />
      <Input id="mk" name="mk" label="Mật khẩu" kind="password" defaultValue="x" revealLabel="Hiện" hideLabel="Ẩn" {...bad} />
      <Input id="lk" name="lk" label="Đường dẫn" defaultValue="x" isCopyable copyLabel="Sao chép" copiedLabel="Đã chép" {...bad} />
      <Textarea label="Ghi chú" defaultValue="x" {...bad} />
      <Select label="Ao" options={PONDS} defaultValue="a" {...bad} />
      <Select label="Lọc" appearance="compact" options={PONDS} defaultValue="a" {...bad} />
      <ComboBox label="Tìm ao" options={PONDS} {...bad} />
      <NumberField label="Số bao" defaultValue={0} {...bad} />
      <SearchField label="Tìm đơn" defaultValue="DH" clearLabel="Xoá" {...bad} />
      <DateField label="Ngày giao" {...bad} />
      <TimeField label="Giờ giao" {...bad} />
      <DatePicker label="Ngày thu" {...bad} />
      <DateRangePicker label="Đợt thu" {...bad} />
      <OtpInput id="ma" name="ma" label="Mã đơn" {...bad} />
      <FileDropzone label="Ảnh ao" prompt="Chọn ảnh" {...bad} />
      <Field label="Số điện thoại" name="sdt" {...bad} control={(control) => <input {...control} defaultValue="09" />} />
      <Checkbox label="Đã nhận tiền" {...bad} />
      <Checkbox label="Đã giao đủ" defaultSelected {...bad} />
      <CheckboxGroup label="Buổi" options={CHOICES} {...bad} />
      <RadioGroup label="Giờ giao" appearance="plain" options={CHOICES} {...bad} />
    </Stack>
  ),
};
