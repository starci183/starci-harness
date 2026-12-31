import { useState } from 'react';
import { HeroAdjustmentsHorizontal } from '../../../core/leaf/Icon/heroicons.js';
import { Alert, Button, Cluster, CodeBlock, DescriptionList, Grid, IconButton, IconTile, ListBox, Page, Pane, PaneGrid, PaneHeader, PaneSection, SearchField, Section, Stack, Tabs, Text, Timeline, type ListBoxItem } from '../../../common/index.js';

import { VendorLogo, type VendorName } from './marks.js';

const noop = (): void => undefined;
const event = (id: string, label: string, description: ListBoxItem['description'], meta: string, vendor: VendorName): ListBoxItem => ({ id, label, description, descriptionLines: 1, meta, leading: <IconTile artwork={<VendorLogo vendor={vendor} />} /> });
const SENT = `{
  "app_id": "sim_pl_sample",
  "user_id_by_app": "5121916129617077511",
  "sender": {
    "id": "3465906121058194236"
  },
  "recipient": {
    "id": "4000000000000000001"
  },
  "message": {
    "msg_id": "5de9b8e9201941869428",
    "text": "How late are you open?"
  },
  "event_name": "user_send_text",
  "timestamp": "1798686683295"
}`;
const HEADERS = `content-type: application/json
x-parley-signature: sample-signature
num_retry: 2`;

export const LogPage = () => {
  const [open, setOpen] = useState('a');
  const [part, setPart] = useState('sent');
  return (
    <Page chrome="panes">
      <PaneGrid label="Nhật ký" areas={{ base: ['main', 'list'], medium: ['list main'] }} columns={{ base: ['fill'], medium: ['list', 'fill'] }}>
        <Pane area="list" content="full" scroll label="Các sự kiện">
          <PaneSection gap="row">
            <Cluster gap="inline" wrap={false}><SearchField label="Tìm theo địa chỉ" isLabelHidden placeholder="Tìm theo địa chỉ" /><IconButton label="Lọc" source={HeroAdjustmentsHorizontal} onPress={noop} /></Cluster>
            <ListBox
              label="Các sự kiện"
              selectionMode="single"
              selectionIndicator="none"
              selectedIds={[open]}
              onSelectionChange={(ids) => { setOpen(ids[0] ?? open); }}
              sections={[
                { id: 'look', label: 'Cần xem', items: [event('a', 'Khách nhắn tin', <Text as="span" role="caption" tone="danger">Không kết nối được, gửi lại 10:31</Text>, '10:16', 'parley')] },
                { id: 'done', label: 'Đã xong', items: [event('b', 'Khách nhắn tin', 'Bạn làm ở Parley', '10:11', 'parley'), event('c', 'Đổi cấu hình app', 'Bạn làm ở Parley', '10:10', 'parley'), event('d', 'Trả lời thay app', 'Bến Thử làm ở Stayline', '10:05', 'stayline'), event('e', 'Nhắn tin', 'Bạn làm ở Tillbox', '09:40', 'tillbox')] },
              ]}
            />
          </PaneSection>
        </Pane>
        <Pane area="main" content="full" scroll label="Khách nhắn tin">
          <PaneSection gap="section">
            <PaneHeader headingLevel={1} mark={<IconTile artwork={<VendorLogo vendor="parley" />} />} title="Không kết nối được tới app" description="Parley, khách nhắn: How late are you open?" actions={<Button variant="primary" onPress={noop}>Gửi lại ngay</Button>} />
            <Alert tone="cautionary" title="Có lẽ app chưa chạy ở 127.0.0.1:3999" description="Bật app lên rồi gửi lại." />
            <Grid
              kind="pair"
              relation="narrative-media"
              leading={(
                <Stack gap="section">
                  <Section title="Các lần gửi" count={3} headingLevel={2}>
                    <Timeline
                      label="Các lần gửi"
                      items={[
                        { id: '1', title: 'Lần 1', description: '10:11:23, 5 ms', status: 'error', onPress: noop },
                        { id: '2', title: 'Lần 2', description: '10:11:53, 1 ms', status: 'error', onPress: noop },
                        { id: '3', title: 'Lần 3', description: '10:16:53, 2 ms', status: 'error', onPress: noop },
                        { id: '4', title: 'Sẽ tự gửi lại', description: '10:31:53, còn 3 lần theo lịch của Parley', status: 'waiting' },
                      ]}
                    />
                  </Section>
                  <DescriptionList layout="stacked" isDivided={false} items={[{ id: 'to', term: 'Gửi tới', description: 'POST http://127.0.0.1:3999/webhooks/parley' }, { id: 'how', term: 'Cách Parley trả lời', description: 'Bình thường' }]} />
                </Stack>
              )}
              trailing={(
                <Section title="Nội dung" headingLevel={2} filter={<Tabs kind="filter" shape="pill" label="Phần" selectedKey={part} onSelect={setPart} items={[{ id: 'sent', label: 'Đã gửi' }, { id: 'sign', label: 'Chữ ký' }]} />}>
                  <Stack gap="inline">
                    <CodeBlock title="Nội dung gửi đi" code={SENT} lineNumbers={false} labels={{ copy: 'Chép', copied: 'Đã chép' }} />
                    <CodeBlock title="Header gửi đi" code={HEADERS} lineNumbers={false} labels={{ copy: 'Chép', copied: 'Đã chép' }} />
                  </Stack>
                </Section>
              )}
            />
          </PaneSection>
        </Pane>
      </PaneGrid>
    </Page>
  );
};
