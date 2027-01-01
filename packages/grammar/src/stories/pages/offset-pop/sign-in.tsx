import { Button, EntryFrame, EntryHead, Journey, Link, Stack } from '../../../offset-pop/index.js';

const noop = (): void => undefined;

export const SignInPage = () => (
  <EntryFrame
    layout="centred"
    label="Đăng nhập"
    tools={null}
    footer={<Link href="/dieu-khoan">Điều khoản</Link>}
  >
    <EntryHead title="Bát phở đầu tiên bằng tiếng Anh" description="Ba chặng, chừng mười phút" />
    <Journey
      label="Ba chặng đầu tiên"
      labels={{ current: 'bạn ở đây', upcoming: 'chưa tới' }}
      currentStepId="in"
      steps={[
        {
          id: 'in',
          label: 'Vào học nào!',
          description: 'Đăng nhập để mình nhớ bạn đi tới đâu.',
          action: (
            <Stack gap="row">
              <Button variant="border" size="lg" width="fill" startBrand="google" onPress={noop}>Tiếp tục với Google</Button>
              <Button variant="link" width="fill" href="/dang-nhap/email">Dùng email</Button>
            </Stack>
          ),
        },
        { id: 'hello', label: 'Chào cô bán phở' },
        { id: 'order', label: 'Gọi một bát phở' },
      ]}
    />
  </EntryFrame>
);
