import { Button, Form, Input, Page, Stack, Textarea } from '../../../common/index.js';

const noop = (): void => undefined;

export const FormPage = () => (
  <Page measure="narrow" header={{ breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'all', label: 'Khách hàng', href: '/customers' }, { id: 'new', label: 'Thêm' }] }, title: 'Thêm khách hàng' }}>
    <Form label="Khách hàng mới" onSubmit={noop}>
      <Stack gap="row">
        <Input id="full-name" name="fullName" label="Họ và tên" isRequired />
        <Input id="phone" name="phone" kind="tel" label="Số điện thoại" isRequired />
        <Textarea id="note" name="note" label="Ghi chú" />
        <Button type="submit" variant="primary">Thêm khách hàng</Button>
      </Stack>
    </Form>
  </Page>
);
