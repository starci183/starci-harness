import { Button, Form, Grid, Input, Page, RadioGroup, Select, Stack, Textarea } from '../../../common/index.js';

const noop = (): void => undefined;

export const FormPage = () => (
  <Page measure="narrow" header={{ breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'all', label: 'Khách hàng', href: '/customers' }, { id: 'new', label: 'Thêm khách' }] }, title: 'Thêm khách' }}>
    <Form label="Khách mới" onSubmit={noop}>
      <Stack gap="section">
        <Grid kind="form" columns={2}>
          <Input id="full-name" name="fullName" label="Họ và tên" isRequired span="full" />
          <Input id="phone" name="phone" kind="tel" label="Số điện thoại" isRequired />
          <Input id="birth-year" name="birthYear" label="Năm sinh" />
          <Select
            name="source"
            label="Biết phòng khám từ đâu"
            span="full"
            defaultValue="friend"
            options={[{ id: 'friend', label: 'Người quen giới thiệu' }, { id: 'facebook', label: 'Facebook' }, { id: 'zalo', label: 'Zalo' }, { id: 'maps', label: 'Google Maps' }, { id: 'walk', label: 'Đi ngang qua' }]}
          />
          <RadioGroup name="doctor" label="Muốn khám với" span="full" defaultValue="any" options={[{ value: 'any', label: 'Ai cũng được' }, { value: 'minh', label: 'BS. Minh' }, { value: 'vy', label: 'BS. Vy' }]} />
          <Textarea id="note" name="note" label="Da đang gặp chuyện gì" description="Ghi lời khách nói, bác sĩ đọc trước khi khám." rows={4} span="full" />
        </Grid>
        <Button type="submit" variant="primary">Thêm khách</Button>
      </Stack>
    </Form>
  </Page>
);
