import { useState } from 'react';
import { Avatar, Button, Cluster, EntryFrame, EntryHead, Form, Input, LanguageChoice, Link, SocialSignIn, Stack } from '../../../common/index.js';

const noop = (): void => undefined;
const LANGUAGES = [{ id: 'vi', label: 'Tiếng Việt' }, { id: 'en', label: 'English' }] as const;

export const SignInPage = () => {
  const [provider, setProvider] = useState<string | undefined>(undefined);
  const [language, setLanguage] = useState('vi');
  return (
    <EntryFrame
      layout="centred"
      label="Đăng nhập"
      footer={<LanguageChoice label="Ngôn ngữ" options={LANGUAGES} selectedId={language} onChoose={setLanguage} />}
    >
      <EntryHead identity={<Avatar name="Mở Cửa" shape="rounded" tone="solid" isDecorative />} title="Đăng nhập" description="Mở Cửa" />
      <Form label="Đăng nhập bằng email" onSubmit={noop}>
        <Stack gap="row">
          <Input id="email" name="email" kind="email" label="Email" placeholder="ten@phongkham.vn" isRequired />
          <Input id="password" name="password" kind="password" label="Mật khẩu" revealLabel="Hiện mật khẩu" hideLabel="Ẩn mật khẩu" isRequired />
          <Button type="submit" variant="primary" width="fill">Đăng nhập</Button>
        </Stack>
      </Form>
      <SocialSignIn providers={[{ id: 'google', label: 'Tiếp tục với Google' }]} dividerLabel="hoặc" pendingId={provider} pendingLabel="Đang chuyển sang Google…" onChoose={setProvider} />
      <Cluster gap="row" justify="between">
        <Link href="/forgot">Quên mật khẩu?</Link>
        <Link href="/sign-up">Dùng thử 14 ngày</Link>
      </Cluster>
    </EntryFrame>
  );
};
