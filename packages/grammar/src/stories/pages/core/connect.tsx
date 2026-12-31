import { useState } from 'react';
import { HeroDocumentDuplicate } from '../../../core/leaf/Icon/heroicons.js';
import { Button, CodeBlock, IconButton, Link, Page, Pane, PaneGrid, PaneHeader, PaneSection, Section, Stack, Tabs, Text } from '../../../common/index.js';

const noop = (): void => undefined;
const COMMAND = 'claude mcp add --scope user --transport http bench https://api.bench.example.test/mcp --header "Authorization: Bearer benthu_..."';
const keys = [
  ['code', 'Claude Code trên máy của Hà', 'Dùng 12 phút trước, không hết hạn'],
  ['night', 'Codex chạy kiểm thử mỗi đêm', 'Dùng 8 giờ trước, hết hạn 02/03/2027'],
  ['sales', 'Cursor của nhóm bán hàng', 'Dùng 17 giờ trước, không hết hạn'],
  ['khoa', 'Máy thử của anh Khoa', 'Dùng 3 tuần trước, không hết hạn'],
  ['desk', 'Laptop dự phòng ở quầy lễ tân', 'Chưa dùng, hết hạn 19/02/2027'],
] as const;
const prompts = ['Giả lập khách chuyển 250.000 đ, nội dung DH1042', 'Cho Tillbox gửi trùng webhook một lần', 'Vì sao webhook vừa rồi không tới app của tôi?', 'Chạy tình huống khách mua hàng ở Parley, rồi cho biết app của tôi trả lời thế nào'];

export const ConnectPage = () => {
  const [client, setClient] = useState('claude');
  return (
    <Page chrome="panes">
      <PaneGrid label="Kết nối AI" areas={{ base: ['main', 'side'], wide: ['main side'] }} columns={{ base: ['fill'], wide: ['fill', 'standard'] }}>
        <Pane area="main" content="full" scroll label="Kết nối AI">
          <PaneSection gap="section">
            <PaneHeader headingLevel={1} title="Kết nối AI" description="Claude Code, Cursor hay Codex thử API giúp bạn" actions={<Button variant="primary" onPress={noop}>Tạo khoá</Button>} />
            <Section title="Cách nối" description="Chạy lệnh này trong cửa sổ lệnh, thay benthu_... bằng khoá của bạn." headingLevel={2}>
              <Stack gap="row">
                <Tabs label="App AI" kind="filter" shape="pill" selectedKey={client} onSelect={setClient} items={[{ id: 'claude', label: 'Claude Code' }, { id: 'cursor', label: 'Cursor' }, { id: 'codex', label: 'Codex' }, { id: 'other', label: 'Khác' }]} />
                <CodeBlock code={COMMAND} label="Lệnh nối" lineNumbers={false} labels={{ copy: 'Chép', copied: 'Đã chép' }} />
              </Stack>
            </Section>
            <Section kind="list" title="Khoá của bạn" count={5} headingLevel={2} empty={null} items={keys.map(([id, title, description]) => ({ id, title, description, action: { label: 'Thu hồi', press: noop } }))} />
          </PaneSection>
        </Pane>
        <Pane area="side" content="full" scroll label="Thử nói với AI">
          <PaneSection gap="section">
            <Section kind="list" title="Thử nói với AI" headingLevel={2} layout="suggestions" empty={null} items={prompts.map((title) => ({ id: title, title, control: <IconButton variant="link" source={HeroDocumentDuplicate} label="Chép" onPress={noop} /> }))} />
            <Section title="AI làm được gì" headingLevel={2} action={<Link variant="head" href="/tools">Xem cả 25</Link>}><Text role="caption" tone="muted">25 công cụ: đóng vai, đọc nhật ký, đổi cấu hình thử.</Text></Section>
            <Section title="Nên biết" headingLevel={2}><Text role="caption" tone="muted">Dữ liệu giả lập dùng chung: AI của bạn cũng đụng vào dữ liệu người khác đang thử.</Text></Section>
          </PaneSection>
        </Pane>
      </PaneGrid>
    </Page>
  );
};
