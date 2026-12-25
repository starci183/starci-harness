import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../offset-pop/index.js';

/** How Offset Pop draws the Common parts that answer the reader or say nothing is there: the tape, the bubble, the tilted panel, the tabbed
 *  sheet, the dashed outline, the list row's mark and the two system states. */
const meta: Meta = { title: 'Offset Pop/Surfaces and feedback', globals: { grammarFamily: 'offset-pop' }, parameters: { grammar: { bleed: false } } };
export default meta;
type Story = StoryObj;

const noop = () => undefined;

export const Alerts: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.Alert tone="cautionary" title="Chuỗi 12 ngày sắp mất" description="Học một bài trước 24:00." action={{ label: 'Đã rõ', onAction: noop }} />
      <G.Alert tone="negative" title="Mất mạng, chưa nộp được" description="Câu trả lời vẫn còn trên máy." action={{ label: 'Nộp lại', onAction: noop }} />
      <G.Alert tone="informative" title="Bài mới mở vào thứ Hai" description="Chương 3 có 6 bài." />
      <G.Alert tone="affirmative" title="Đã lưu tiến độ" dismissLabel="Đóng" />
      <G.Alert title="Đang tải" description="Đang tải" isLoading />
    </G.Stack>
  ),
};

const ToastDemo = () => {
  const [queue] = useState(G.createToastQueue);
  return (
    <>
      <G.Button variant="primary" onPress={() => { queue.add({ title: 'Đã lưu khoá này', tone: 'affirmative', action: { label: 'Hoàn tác', onAction: noop } }); }}>Lưu khoá học</G.Button>
      <G.Toaster queue={queue} label="Thông báo" dismissLabel="Đóng" placement="bottom" />
    </>
  );
};
export const Bubble: Story = { render: () => <ToastDemo /> };

export const TiltedPanel: Story = {
  render: () => (
    <G.Dialog trigger={<G.Button variant="border">Thoát bài</G.Button>} title="Dừng bài giữa chừng?" description="3 câu bạn vừa làm sẽ không được lưu."
      footer={(close) => (<><G.Button variant="border" onPress={close}>Thoát, bỏ 3 câu</G.Button><G.Button variant="primary" onPress={close}>Ở lại làm tiếp</G.Button></>)} />
  ),
};

export const DestructiveQuestion: Story = {
  render: () => <G.AlertDialog trigger={<G.Button variant="danger">Xoá khoá đã lưu</G.Button>} title="Xoá khoá đã lưu?" description="Tiến độ 2 bài sẽ mất." confirmLabel="Xoá khoá" cancelLabel="Giữ lại" onConfirm={async () => 'done'} />,
};

export const TabbedSheet: Story = {
  render: () => (
    <G.Drawer placement="bottom" trigger={<G.Button variant="border">Xem bài 3</G.Button>} title="Vòng lặp for" description="4 câu nữa, khoảng 5 phút" closeLabel="Đóng">
      <G.Text>range(5) đếm từ 0 đến 4.</G.Text>
    </G.Drawer>
  ),
};

export const RowMarks: Story = {
  render: () => (
    <G.Section kind="list" ariaLabel="Bài học" empty={null} items={[
      { id: 'if', title: 'Câu lệnh if', description: 'Đã xong', state: 'affirmative', href: '#if' },
      { id: 'for', title: 'Vòng lặp for', description: 'Đang học', edgeTone: 'accent', href: '#for' },
      { id: 'while', title: 'Vòng lặp while', description: 'Mở khi xong bài 3', state: 'unavailable' },
    ]} />
  ),
};

export const Outlines: Story = {
  render: () => (
    <G.Stack gap="row">
      <G.Skeleton shape="text" lines={2} />
      <G.Skeleton shape="rect" />
      <G.Skeleton shape="circle" />
      <G.Skeleton shape="field" />
      <G.Skeleton shape="button" />
    </G.Stack>
  ),
};

export const NothingAndFailed: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.EmptyNotice message="Không có bài nào tên đó" description="Chương 2 chỉ nói về vòng lặp và hàm." actionLabel="Xoá ô tìm" actionVariant="border" onAction={noop} />
      <G.EmptyNotice isError message="Chưa tải được chương 2" description="Mạng bị ngắt. Bài đã dán vẫn còn nguyên." actionLabel="Tải lại" onAction={noop} />
    </G.Stack>
  ),
};

/** The 404 wears the family's broken road sign; the picture the app passes is not shown. */
export const PageNotFound: Story = {
  render: () => (
    <G.EmptyNotice scope="page" media={{ systemPage: 'not-found', illustration: { src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' } }}
      message="Đường này không còn" description="Trang bạn mở đã bị gỡ hoặc đổi địa chỉ. Tiến độ học vẫn nguyên." actionLabel="Về đường học" onAction={noop} />
  ),
};
