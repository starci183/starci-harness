import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as G from '../common/index.js';
import { noop } from './fixtures.js';

/**
 * A TOAST OVER AN OPEN OVERLAY. While a `Dialog`, an `AlertDialog` or a `Drawer` is open the page behind it is inert, the toaster is not: a toast is announced, its close button
 * and its action answer the mouse, a finger and the keyboard (F6 moves into the toasts), and no press or Escape on it closes the overlay below. When it goes, the
 * focus is back where it was in the form. A drawer's footer keeps its corner: from 64rem the toasts stand beside a side drawer, below that, and over a bottom sheet, at the top.
 */
const meta: Meta = { title: 'Overlays/Toast over an open overlay', parameters: { grammar: { minHeight: '40rem' } } };
export default meta;
type Story = StoryObj;

type Send = (kind: 'saved' | 'refused') => void;

/** One queue and its toaster beside a page that says what is open and how often a toast's action ran, so the effect of a press can be seen. */
const Scene = ({ placement, children }: { readonly placement?: G.ToasterPlacement; readonly children: (send: Send) => ReactNode }) => {
  const [queue] = useState(() => G.createToastQueue());
  const [undone, setUndone] = useState(0);
  const sent = useRef(0);
  /** Each press is an act of its own here, told apart by its number: the queue renews a toast that says the same again. */
  const send: Send = (kind) => {
    sent.current += 1;
    const meta = `lần ${String(sent.current)}`;
    queue.add(
      kind === 'saved'
        ? { title: 'Đã lưu khách hàng', description: 'Danh sách đã được cập nhật.', tone: 'affirmative', meta, timeout: 0, action: { label: 'Hoàn tác', onAction: () => setUndone((count) => count + 1) } }
        : { title: 'Nhà cung cấp từ chối thao tác này', description: 'Kiểm tra lại quyền truy cập rồi thử lại.', meta, tone: 'negative' },
    );
  };
  return (
    <>
      <G.Stack gap="row">
        <G.Text role="lead">Khách hàng</G.Text>
        <G.Text role="body" tone="muted">{`Đã hoàn tác: ${String(undone)}`}</G.Text>
      </G.Stack>
      {children(send)}
      <G.Toaster label="Thông báo hệ thống" dismissLabel="Bỏ thông báo" moreLabel={(count) => `+${String(count)} thông báo`} queue={queue} {...(placement === undefined ? {} : { placement })} />
    </>
  );
};

const Fields = ({ send }: { readonly send: Send }) => (
  <G.Stack gap="row">
    <G.Input id="customer-name" name="name" label="Tên khách hàng" />
    <G.Input id="customer-phone" name="phone" label="Số điện thoại" />
    <G.Button variant="border" onPress={() => send('refused')}>Kiểm tra số</G.Button>
  </G.Stack>
);

const save = (send: Send) => <G.Button variant="primary" onPress={() => send('saved')}>Lưu khách hàng</G.Button>;

const InDialog = ({ footer, tall = false }: { readonly footer: boolean; readonly tall?: boolean }) => {
  const [isOpen, setOpen] = useState(true);
  return (
    <Scene>
      {(send) => (
        <G.Dialog title="Thêm khách hàng" description="Tên và số điện thoại hiện trên hoá đơn." closeLabel="Đóng" isOpen={isOpen} onOpenChange={setOpen} {...(tall ? { size: 'lg' as const } : {})} {...(footer ? { footer: save(send) } : {})}>
          <Fields send={send} />
          {tall ? <G.Stack gap="row">{Array.from({ length: 30 }, (_, index) => <G.Text key={index} role="body">{`Điều khoản ${String(index + 1)}: cửa hàng giữ thông tin khách theo quy định.`}</G.Text>)}</G.Stack> : null}
        </G.Dialog>
      )}
    </Scene>
  );
};

type InDrawerProps = {
  readonly footer: boolean;
  readonly side?: G.DrawerPlacement;
  readonly width?: 'standard' | 'wide';
  readonly toasts?: G.ToasterPlacement;
};

const InDrawer = ({ footer, side = 'right', width = 'standard', toasts }: InDrawerProps) => {
  const [isOpen, setOpen] = useState(true);
  return (
    <Scene {...(toasts === undefined ? {} : { placement: toasts })}>
      {(send) => (
        <G.Drawer title="Khách hàng" description="Đơn DH-0006" closeLabel="Đóng" placement={side} width={width} isOpen={isOpen} onOpenChange={setOpen} {...(footer ? { footer: save(send) } : {})}>
          <Fields send={send} />
        </G.Drawer>
      )}
    </Scene>
  );
};

/** The question keeps open while its answer is refused: the toast says so over it. */
const InAlertDialog = () => {
  const [isOpen, setOpen] = useState(true);
  return (
    <Scene>
      {(send) => (
        <G.AlertDialog
          tone="negative"
          title="Xoá khách hàng Minh Anh?"
          description="Lịch sử đơn hàng vẫn được giữ."
          confirmLabel="Xoá"
          cancelLabel="Giữ lại"
          isOpen={isOpen}
          onOpenChange={setOpen}
          onConfirm={async () => {
            send('refused');
            return 'refused';
          }}
        />
      )}
    </Scene>
  );
};

/** An alert dialog opened from a drawer: two modals, one toaster. */
const Nested = () => {
  const [isOpen, setOpen] = useState(true);
  const [isAsking, setAsking] = useState(true);
  return (
    <Scene>
      {(send) => (
        <>
          <G.Drawer title="Khách hàng" description="Đơn DH-0006" closeLabel="Đóng" isOpen={isOpen} onOpenChange={setOpen} footer={save(send)}>
            <Fields send={send} />
            <G.Dialog title="Đổi số điện thoại" closeLabel="Đóng hộp thoại" isOpen={isAsking} onOpenChange={setAsking} footer={<G.Button variant="primary" onPress={() => send('saved')}>Lưu số</G.Button>}>
              <G.Input id="new-phone" name="new-phone" label="Số mới" />
            </G.Dialog>
          </G.Drawer>
        </>
      )}
    </Scene>
  );
};

/** The toaster comes into the page after the drawer has opened (a part of the app that loads later). */
const LateToaster = () => {
  const [queue] = useState(() => G.createToastQueue());
  const [isLoaded, setLoaded] = useState(false);
  return (
    <>
      <G.Drawer title="Khách hàng" closeLabel="Đóng" isOpen onOpenChange={noop} footer={<G.Button variant="primary" onPress={() => { setLoaded(true); queue.add({ title: 'Đã lưu khách hàng', meta: `lần ${String(queue.getSnapshot().length + 1)}`, tone: 'affirmative', timeout: 0 }); }}>Lưu khách hàng</G.Button>}>
        <G.Input id="late-name" name="name" label="Tên khách hàng" />
      </G.Drawer>
      <div>{isLoaded ? <G.Toaster label="Thông báo hệ thống" dismissLabel="Bỏ thông báo" queue={queue} /> : null}</div>
    </>
  );
};

/** Three refusals stand before the dialog opens: on a narrow window the newest is drawn and the two others are counted, so its head and its button stay free. */
const ThreeRefusals = ({ tall = false }: { readonly tall?: boolean }) => {
  const [queue] = useState(() => G.createToastQueue());
  const [isOpen, setOpen] = useState(false);
  useEffect(() => {
    for (const [title, description] of [
      ['Chưa thu hồi được mã', 'Chưa kết nối được máy chủ. Hãy thử lại.'],
      ['Chưa đổi được mật khẩu', 'Vai trò của bạn không làm được việc này.'],
      ['Chưa tải được tệp', 'Chưa kết nối được máy chủ. Hãy thử lại.'],
    ] as const) queue.add({ title, description, tone: 'negative' });
  }, [queue]);
  return (
    <>
      <G.Button variant="primary" onPress={() => setOpen(true)}>Gia hạn</G.Button>
      <G.Dialog title="Gia hạn gói" description="Gói được ký lại với hạn mới, tính từ hôm nay." closeLabel="Đóng" isOpen={isOpen} onOpenChange={setOpen} footer={<G.Button variant="primary" onPress={noop}>Xác nhận gia hạn</G.Button>}>
        <G.Stack gap="row">
          <G.Input id="term" name="term" label="Thời hạn mới (ngày)" />
          {tall ? Array.from({ length: 30 }, (_, index) => <G.Text key={index} role="body">{`Điều khoản ${String(index + 1)}: hạn mới thay hạn cũ.`}</G.Text>) : null}
        </G.Stack>
      </G.Dialog>
      <G.Toaster label="Thông báo hệ thống" dismissLabel="Bỏ thông báo" moreLabel={(count) => `+${String(count)} thông báo`} queue={queue} />
    </>
  );
};

export const DialogOpenedAfterThreeToasts: Story = { render: () => <ThreeRefusals /> };
export const TallDialogOpenedAfterThreeToasts: Story = { render: () => <ThreeRefusals tall /> };
export const DialogWithFooter: Story = { render: () => <InDialog footer /> };
export const TallDialogWithFooter: Story = { render: () => <InDialog footer tall /> };
export const DialogWithoutFooter: Story = { render: () => <InDialog footer={false} /> };
/** The toasts stand beside the drawer, its footer stays free. */
export const DrawerWithFooter: Story = { render: () => <InDrawer footer /> };
export const DrawerWithoutFooter: Story = { render: () => <InDrawer footer={false} /> };
export const WideDrawerWithFooter: Story = { render: () => <InDrawer footer width="wide" /> };
export const LeftDrawerWithFooter: Story = { render: () => <InDrawer footer side="left" toasts="bottom-start" /> };
/** A sheet's footer runs along the whole bottom edge: the toasts stand at the top, at every width. */
export const BottomSheetWithFooter: Story = { render: () => <InDrawer footer side="bottom" /> };
export const AlertDialogRefused: Story = { render: () => <InAlertDialog /> };
export const DialogOverDrawer: Story = { render: () => <Nested /> };
export const ToasterMountedLater: Story = { render: () => <LateToaster /> };
