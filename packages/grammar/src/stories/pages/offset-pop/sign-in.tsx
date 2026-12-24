import { Button, EntryFrame, Heading, Journey, Link, Stack, Text } from '../../../offset-pop/index.js';

const noop = (): void => undefined;

export const SignInPage = () => (
  <EntryFrame
    layout="centred"
    label="Đăng nhập"
    identity={<Text isStrong>Mia Mia</Text>}
    tools={null}
    footer={<Link href="/dieu-khoan">Điều khoản</Link>}
  >
    <Stack gap="section">
      <Heading level={1} scale="display">Bát phở đầu tiên bằng tiếng Anh</Heading>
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
    </Stack>
  </EntryFrame>
);
