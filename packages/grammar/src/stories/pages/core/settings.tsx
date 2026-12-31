import { useState } from 'react';
import { HeroArrowsRightLeft, HeroClock, HeroInbox, HeroSparkles } from '../../../core/leaf/Icon/heroicons.js';
import { HeroBuildingOffice, HeroCog6Tooth, HeroPuzzlePiece, HeroUsers } from '../../heroicons.js';
import { Icon, ListBox, Page, Pane, PaneGrid, PaneHeader, PaneSection, Section, Switch, type IconSource, type ListBoxItem } from '../../../common/index.js';

const noop = (): void => undefined;
const place = (id: string, label: string, source: IconSource): ListBoxItem => ({ id, label, leading: <Icon source={source} usage="control" /> });
const change = { label: 'Đổi', press: noop };

export const SettingsPage = () => {
  const [open, setOpen] = useState('general');
  return (
    <Page chrome="panes">
      <PaneGrid label="Cài đặt" areas={{ base: ['main'], medium: ['list main'] }} columns={{ base: ['fill'], medium: ['compact', 'fill'] }}>
        <Pane area="list" content="full" scroll label="Các mục cài đặt">
          <PaneSection>
            <ListBox
              label="Các mục cài đặt"
              selectionMode="single"
              selectionIndicator="none"
              selectedIds={[open]}
              onSelectionChange={(ids) => { setOpen(ids[0] ?? open); }}
              sections={[
                { id: 'workspace', label: 'Workspace', items: [place('general', 'Chung', HeroCog6Tooth), place('brand', 'Thương hiệu', HeroSparkles), place('rooms', 'Phòng ban', HeroBuildingOffice)] },
                { id: 'people', label: 'Người', items: [place('team', 'Đội ngũ và quyền', HeroUsers), place('activity', 'Hoạt động', HeroClock), place('requests', 'Yêu cầu', HeroInbox)] },
                { id: 'agents', label: 'Agent và kết nối', items: [place('models', 'Định tuyến AI', HeroArrowsRightLeft), place('tools', 'Công cụ ngoài cho agent', HeroPuzzlePiece)] },
              ]}
            />
          </PaneSection>
        </Pane>
        <Pane area="main" content="narrow" scroll label="Chung">
          <PaneSection gap="section">
            <PaneHeader headingLevel={1} title="Chung" description="Thông tin workspace và ngôn ngữ giao diện của bạn" />
            <Section
              kind="list"
              layout="settings"
              ariaLabel="Workspace"
              empty={null}
              items={[
                { id: 'name', title: 'Tên workspace', description: 'Nhà Mây', action: change },
                { id: 'zone', title: 'Múi giờ', description: 'Hồ Chí Minh (GMT+7)', action: change },
                { id: 'language', title: 'Ngôn ngữ mặc định', description: 'Tiếng Việt, dùng cho thư gửi đi như thư mời', action: change },
                { id: 'quiet', title: 'Giờ nghỉ', description: '21:00 đến 07:00', action: change },
              ]}
            />
            <Section
              kind="list"
              layout="settings"
              title="Báo cho bạn"
              headingLevel={2}
              empty={null}
              items={[
                { id: 'approve', title: 'Có việc chờ duyệt', description: 'Trong app và qua email', control: <Switch label="Có việc chờ duyệt" isLabelHidden kind="compact" defaultSelected /> },
                { id: 'stopped', title: 'Lần chạy bị dừng', description: 'Trong app, báo ngay', control: <Switch label="Lần chạy bị dừng" isLabelHidden kind="compact" defaultSelected /> },
                { id: 'digest', title: 'Tóm tắt cuối ngày', description: 'Email lúc 18:00', control: <Switch label="Tóm tắt cuối ngày" isLabelHidden kind="compact" /> },
              ]}
            />
            <Section
              kind="list"
              layout="settings"
              title="Bạn ở đây"
              headingLevel={2}
              empty={null}
              items={[
                { id: 'role', title: 'Vai trò của bạn', description: 'Chủ sở hữu' },
                { id: 'leave', title: 'Rời workspace', description: 'Chuyển quyền chủ cho người khác trước khi rời', action: { label: 'Chuyển quyền', press: noop } },
              ]}
            />
          </PaneSection>
        </Pane>
      </PaneGrid>
    </Page>
  );
};
