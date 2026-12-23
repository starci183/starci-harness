import { useState } from 'react';
import { Button, Dialog, Input, Page, Section, Switch } from '../../../common/index.js';

const noop = (): void => undefined;

export const SettingsPage = () => {
  const [name, setName] = useState('Phòng khám da liễu Mộc An');
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Page measure="reading" header={{ title: 'Cài đặt' }}>
      <Section
        kind="list"
        layout="settings"
        title="Phòng khám"
        headingLevel={2}
        empty={null}
        items={[
          { id: 'name', title: 'Tên', description: name, action: { label: 'Đổi', press: () => { setDraft(name); } } },
          { id: 'address', title: 'Địa chỉ', description: 'Tầng 2, 18 Nguyễn Văn Mẫu, Quận 3, TP. Hồ Chí Minh', action: { label: 'Đổi', press: noop } },
          { id: 'hours', title: 'Giờ mở cửa', description: 'Thứ Hai đến thứ Sáu 8:00 - 18:00, thứ Bảy 8:00 - 12:00', action: { label: 'Đổi', press: noop } },
          { id: 'members', title: 'Người dùng', description: '6 người, 2 bác sĩ', action: { label: 'Mở', href: '/settings/members' } },
        ]}
      />
      <Section
        kind="list"
        layout="settings"
        title="Nhắn cho khách"
        headingLevel={2}
        empty={null}
        items={[
          { id: 'remind', title: 'Nhắc trước giờ hẹn', description: 'Một ngày trước, lúc 16:00, qua Zalo', control: <Switch label="Nhắc trước giờ hẹn" isLabelHidden kind="compact" defaultSelected /> },
          { id: 'after', title: 'Hỏi thăm sau buổi đầu', description: 'Ba ngày sau, kèm cách chăm da', control: <Switch label="Hỏi thăm sau buổi đầu" isLabelHidden kind="compact" defaultSelected /> },
          { id: 'birthday', title: 'Chúc sinh nhật', description: 'Lúc 9:00, tặng một lần soi da', control: <Switch label="Chúc sinh nhật" isLabelHidden kind="compact" /> },
        ]}
      />
      <Dialog
        isOpen={draft !== null}
        onOpenChange={(isOpen) => { if (!isOpen) setDraft(null); }}
        title="Đổi tên phòng khám"
        closeLabel="Đóng"
        footer={<><Button onPress={() => { setDraft(null); }}>Huỷ</Button><Button variant="primary" onPress={() => { setName(draft ?? name); setDraft(null); }}>Lưu tên</Button></>}
      >
        <Input id="clinic-name" name="name" label="Tên" description="Khách thấy tên này trong mọi tin nhắn." value={draft ?? ''} onValueChange={setDraft} />
      </Dialog>
    </Page>
  );
};
