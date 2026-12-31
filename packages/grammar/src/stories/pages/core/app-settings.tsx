import { useState } from 'react';
import { Accordion, Button, Form, Grid, IconTile, Input, Page, Pane, PaneGrid, PaneHeader, PaneSection, Section, Tabs, Text } from '../../../common/index.js';
import { VendorLogo } from './marks.js';

const noop = (): void => undefined;
const copy = { isCopyable: true, copyLabel: 'Chép', copiedLabel: 'Đã chép' } as const;

const stayline = { name: 'Stayline', logo: <VendorLogo vendor="stayline" /> };
const app = { name: 'Sample Shop' };

export const AppSettingsPage = () => {
  const [view, setView] = useState('setup');
  const [answer, setAnswer] = useState('normal');
  const [hook, setHook] = useState('127.0.0.1:3999/webhook');
  return (
    <Page chrome="panes">
      <PaneGrid label="Stayline" areas={{ base: ['main'], wide: ['main side'] }} columns={{ base: ['fill'], wide: ['fill', 'standard'] }}>
        <Pane area="main" content="full" scroll label="Stayline">
          <PaneSection gap="section">
            <PaneHeader headingLevel={1} mark={<IconTile artwork={<VendorLogo vendor="stayline" />} />} title="Stayline" description="Chưa nối webhook" actions={<Tabs kind="views" label="Phần" selectedKey={view} onSelect={setView} items={[{ id: 'preview', label: 'Preview' }, { id: 'setup', label: 'Cấu hình' }]} />} />
            <Section title="Stayline báo về app" connection={{ from: stayline, to: app, isOpen: false, label: 'chưa nối' }} headingLevel={2}>
              <Form layout="inline" label="Địa chỉ webhook của app" validationBehavior="aria" onSubmit={noop}>
                <Input id="hook" name="hook" label="Địa chỉ webhook của app" value={hook} onValueChange={setHook} isInvalid errorMessage="Địa chỉ phải bắt đầu bằng http:// hoặc https://" />
                <Button type="submit" variant="primary">Nối webhook</Button>
              </Form>
            </Section>
            <Section title="App gọi Stayline" connection={{ from: app, to: stayline, isOpen: true, label: 'đã nối' }} description="Chép vào phần cài đặt của app. Muốn giá trị khác thì sửa ngay trong ô." headingLevel={2}>
              <Grid kind="form" labels="beside">
                <Input id="address" name="address" label="Địa chỉ app gọi" defaultValue="http://127.0.0.1:59663" {...copy} />
                <Input id="stay" name="stay" label="Mã chỗ nghỉ" defaultValue="1656980" {...copy} />
                <Input id="client" name="client" label="Client ID" defaultValue="sim_sl_sample" {...copy} />
                <Input id="secret" name="secret" label="Client secret" kind="password" autoComplete="off" revealLabel="Hiện" hideLabel="Ẩn" defaultValue="sample-secret-01" {...copy} />
              </Grid>
            </Section>
            <Section title="Cách Stayline trả lời" headingLevel={2}>
              <Tabs label="Cách trả lời" kind="filter" shape="pill" selectedKey={answer} onSelect={setAnswer} items={[{ id: 'normal', label: 'Bình thường' }, { id: 'twice', label: 'Gửi trùng' }, { id: 'slow', label: 'Chậm 10 giây' }, { id: 'error', label: 'Lỗi 500' }, { id: 'expired', label: 'Hết hạn token' }]} />
            </Section>
            <Accordion label="Phần ít đổi" items={[{ id: 'shown', title: 'Thông tin hiển thị', summary: 'Tên, logo', content: <Text>Tên và logo khách thấy.</Text> }, { id: 'more', title: 'Tuỳ chọn thêm', summary: 'Cách xác thực, Token URL', content: <Text>Cách xác thực và địa chỉ lấy token.</Text> }, { id: 'time', title: 'Giờ và dữ liệu', summary: '10:24, gửi lại như thật', content: <Text>Giờ của bến thử và cách gửi lại.</Text> }]} />
          </PaneSection>
        </Pane>
        <Pane area="side" content="full" scroll label="Đang thấy ở Stayline"><PaneSection><Section title="Đang thấy ở Stayline" headingLevel={2}><Text role="caption" tone="muted">Màn hình điện thoại của khách.</Text></Section></PaneSection></Pane>
      </PaneGrid>
    </Page>
  );
};
