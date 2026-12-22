import { useState } from 'react';
import { Page, Section, Switch } from '../../../common/index.js';

export const SettingsPage = () => {
  const [isReminding, setIsReminding] = useState(true);
  return (
    <Page measure="reading" header={{ title: 'Cài đặt' }}>
      <Section
        kind="list"
        ariaLabel="Cài đặt"
        empty={null}
        items={[
          { id: 'goal', title: 'Mục tiêu mỗi ngày', description: '10 phút', href: '/settings/goal' },
          { id: 'remind', title: 'Nhắc học', description: '20:00 mỗi tối', actionPlacement: 'end', control: <Switch kind="compact" label="Nhắc học" isLabelHidden isSelected={isReminding} onSelectedChange={setIsReminding} /> },
          { id: 'account', title: 'Tài khoản', description: 'Minh Trần', href: '/settings/account' },
        ]}
      />
    </Page>
  );
};
