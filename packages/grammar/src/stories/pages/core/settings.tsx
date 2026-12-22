import { useState } from 'react';
import { Button, Dialog, Input, Page, Section } from '../../../common/index.js';

const noop = (): void => undefined;

export const SettingsPage = () => {
  const [name, setName] = useState('Hoa Mộc Spa');
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Page measure="reading" header={{ title: 'Cài đặt chung' }}>
      <Section
        kind="list"
        layout="settings"
        title="Doanh nghiệp"
        headingLevel={2}
        empty={null}
        items={[
          { id: 'name', title: 'Tên', description: name, action: { label: 'Đổi', press: () => { setDraft(name); } } },
          { id: 'zone', title: 'Múi giờ', description: 'TP. Hồ Chí Minh (GMT+7)', action: { label: 'Đổi', press: noop } },
          { id: 'members', title: 'Thành viên', description: '4 người', action: { label: 'Mở', href: '/settings/members' } },
        ]}
      />
      <Dialog
        isOpen={draft !== null}
        onOpenChange={(isOpen) => { if (!isOpen) setDraft(null); }}
        title="Đổi tên doanh nghiệp"
        closeLabel="Đóng"
        footer={<><Button onPress={() => { setDraft(null); }}>Huỷ</Button><Button variant="primary" onPress={() => { setName(draft ?? name); setDraft(null); }}>Lưu tên</Button></>}
      >
        <Input id="workspace-name" name="name" label="Tên" value={draft ?? ''} onValueChange={setDraft} />
      </Dialog>
    </Page>
  );
};
