import { useState } from 'react';
import { Button, DescriptionList, Form, Grid, Page, RadioGroup, Stack, SurfaceCard, Text } from '../../../common/index.js';

const noop = (): void => undefined;
const money = (amount: number) => `${amount.toLocaleString('vi')} đ`;

const plans = {
  desk: { name: 'Một quầy', price: 290_000, holds: 'Lịch hẹn, hồ sơ khách và tin nhắn cho 2 người dùng.' },
  clinic: { name: 'Cả phòng khám', price: 690_000, holds: 'Thêm báo giá, kho thuốc và nhắc hẹn tự động, 10 người dùng.' },
  branches: { name: 'Nhiều chi nhánh', price: 1_490_000, holds: 'Thêm báo cáo gộp và chuyển khách giữa các nơi, không giới hạn người dùng.' },
} as const;
type Plan = keyof typeof plans;
const isPlan = (value: string): value is Plan => value in plans;

export const CheckoutPage = () => {
  const [plan, setPlan] = useState<Plan>('clinic');
  const [period, setPeriod] = useState('year');
  const [method, setMethod] = useState('transfer');
  const isYear = period === 'year';
  const { name, price } = plans[plan];
  const total = isYear ? price * 10 : price;
  return (
    <Page header={{ breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'settings', label: 'Cài đặt', href: '/settings' }, { id: 'plan', label: 'Gói' }] }, title: 'Chọn gói cho Mộc An' }}>
      <Form label="Chọn gói và trả tiền" onSubmit={noop}>
        <Grid
          kind="main-rail"
          isRailSticky
          railLabel="Đơn của bạn"
          primary={(
            <Stack gap="region">
              <RadioGroup label="Trả theo" value={period} onValueChange={setPeriod} options={[{ value: 'month', label: 'Tháng' }, { value: 'year', label: 'Năm, bớt 2 tháng' }]} />
              <RadioGroup
                label="Gói"
                value={plan}
                onValueChange={(next) => { if (isPlan(next)) setPlan(next); }}
                options={Object.entries(plans).map(([id, item]) => ({ value: id, label: `${item.name}, ${money(item.price)} một tháng`, description: item.holds }))}
              />
              <RadioGroup
                label="Cách trả"
                value={method}
                onValueChange={setMethod}
                options={[
                  { value: 'transfer', label: 'Chuyển khoản', description: 'Quét mã QR bằng ứng dụng ngân hàng, gói mở ngay khi tiền tới.' },
                  { value: 'card', label: 'Thẻ', description: 'Visa, Mastercard hoặc Napas. Tự gia hạn, tắt lúc nào cũng được.' },
                ]}
              />
            </Stack>
          )}
          rail={(
            <SurfaceCard ariaLabel="Đơn của bạn">
              <Stack gap="section">
                <Stack gap="identity">
                  <Text tone="muted">Trả hôm nay</Text>
                  <Text role="figure" unit="đ">{total.toLocaleString('vi')}</Text>
                </Stack>
                <DescriptionList
                  items={[
                    { id: 'plan', term: 'Gói', description: name },
                    { id: 'until', term: 'Dùng đến', description: isYear ? '23/12/2027' : '23/01/2027' },
                    ...(isYear ? [{ id: 'saved', term: 'Đã bớt', description: money(price * 2) }] : []),
                    { id: 'tax', term: 'Thuế', description: 'Đã gồm VAT' },
                  ]}
                />
                <Button type="submit" variant="primary" width="fill">{method === 'card' ? 'Tiếp tục nhập thẻ' : 'Lấy mã chuyển khoản'}</Button>
                <Text role="caption" tone="muted">Đổi ý trong 7 ngày thì nhận lại đủ tiền.</Text>
              </Stack>
            </SurfaceCard>
          )}
        />
      </Form>
    </Page>
  );
};
