import type { Meta, StoryObj } from '@storybook/react-vite';
import { HeroPaperClip } from '../core/leaf/Icon/heroicons.js';
import { Checkbox, CheckboxGroup, ComboBox, DateField, DatePicker, DateRangePicker, Field, FileDropzone, Input, NumberField, OtpInput, RadioGroup, SearchField, Select, Stack, SurfaceCard, Textarea, TimeField } from '../core/index.js';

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

const noop = (): void => undefined;
const LONG = 'Nước ao đục từ hôm qua, tôm nổi đầu lúc sáng sớm. Đã chạy thêm quạt và giảm nửa lượng thức ăn, nhờ kỹ thuật ghé xem giúp trong hôm nay.';

const Commands = ({ id }: { readonly id: string }) => (
  <Stack gap="row">
    <Textarea label="Kể thêm cho trại" description="Càng rõ càng dễ giúp." maxLength={400} defaultValue={LONG} startAction={{ source: HeroPaperClip, label: 'Đính kèm', onPress: noop }} {...bad} />
    <Textarea label="Ghi chú" description="Một hai câu." maxLength={200} {...bad} />
    <SearchField label="Tìm đơn" defaultValue="DH" clearLabel="Xoá" {...bad} />
    <Input id={id} name={id} label="Đường dẫn" defaultValue="x" isCopyable copyLabel="Sao chép" copiedLabel="Đã chép" {...bad} />
  </Stack>
);

/** One line round each field, on the grey and on white: a text area with commands in its box, a field that grows, a search, a field with a copy button joined to it. */
export const OneEdge: StoryObj = {
  render: () => (
    <Stack gap="section" measure="form">
      <Commands id="tren-xam" />
      <SurfaceCard label="Trên nền trắng"><Commands id="tren-trang" /></SurfaceCard>
    </Stack>
  ),
};
