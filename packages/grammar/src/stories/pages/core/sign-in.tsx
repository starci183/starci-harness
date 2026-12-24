import { useState } from 'react';
import { Button, EntryFrame, Form, Heading, IdentityLockup, Input, Link, NavLandmark, SocialSignIn, Stack, SurfaceCard, Text } from '../../../common/index.js';

const noop = (): void => undefined;

export const SignInPage = () => {
  const [provider, setProvider] = useState<string | undefined>(undefined);
  return (
    <EntryFrame
      layout="centred"
      label="Đăng nhập"
      identity={<IdentityLockup title="Mở Cửa" markShape="rounded" markTone="solid" />}
      tools={<Link href="/en/sign-in">English</Link>}
      footer={<NavLandmark label="Hỗ trợ" layout="bar"><Link href="/help">Trợ giúp</Link><Link href="/privacy">Quyền riêng tư</Link><Link href="/terms">Điều khoản</Link></NavLandmark>}
    >
      <Stack gap="section">
        <SurfaceCard ariaLabel="Đăng nhập" measure="formCompact">
          <Stack gap="section">
            <Heading level={1}>Đăng nhập</Heading>
            <SocialSignIn providers={[{ id: 'google', label: 'Tiếp tục với Google' }]} dividerLabel="hoặc" pendingId={provider} pendingLabel="Đang chuyển sang Google…" onChoose={setProvider} />
            <Form label="Đăng nhập bằng email" onSubmit={noop}>
              <Stack gap="row">
                <Input id="email" name="email" kind="email" label="Email" placeholder="ten@phongkham.vn" isRequired />
                <Input id="password" name="password" kind="password" label="Mật khẩu" revealLabel="Hiện mật khẩu" hideLabel="Ẩn mật khẩu" isRequired />
                <Button type="submit" variant="primary" width="fill">Đăng nhập</Button>
              </Stack>
            </Form>
            <Link href="/forgot">Quên mật khẩu?</Link>
          </Stack>
        </SurfaceCard>
        <Text tone="muted">Chưa dùng Mở Cửa? <Link href="/sign-up">Dùng thử 14 ngày</Link></Text>
      </Stack>
    </EntryFrame>
  );
};
