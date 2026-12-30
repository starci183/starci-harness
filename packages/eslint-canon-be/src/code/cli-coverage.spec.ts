// proves: BE_CLI_BOOTSTRAP
// proves: BE_CLI_BOOTSTRAP
// proves: BE_CLI_COMMAND_SHAPE
// proves: BE_CLI_COMMAND_SHAPE
// proves: BE_CLI_OWNER
// proves: BE_CLI_OWNER
// proves: BE_CLI_CLIENT_BOUNDARY
// proves: BE_CLI_CLIENT_BOUNDARY
import test from 'node:test';
import { cliBootstrap } from './cli.ts';
import { hfsFromDeclaration } from '../lib/hfs.ts';
import { appDeclaration } from '../../fixtures/app.ts';
import { at, BE_DECLARATION, ruleTester, TYPED_ROOT } from '../../fixtures/typed/tester.ts';

const BOOT = 'import { CommandFactory } from "nest-commander"; import { AppModule } from "./app.module"; void CommandFactory.run(AppModule);';

const declaration = { ...appDeclaration('be', { ...BE_DECLARATION, apps: [...(BE_DECLARATION.apps ?? []), { name: 'relay-cli', kind: 'client-cli', package: '@acme/relay', bin: 'relay' }] }) };
  const hfs = hfsFromDeclaration(declaration, TYPED_ROOT);
  const tester = ruleTester({ root: TYPED_ROOT, hfs });

  test(`valid CLI bootstrap passes and missing bootstrap or a server is invalid`, () => {
      tester.run('cli-bootstrap', cliBootstrap, {
          valid: [{ filename: at('apps/cli/src/main.ts'), code: BOOT }],
          invalid: [
              { filename: at('apps/cli/src/main.ts'), code: 'export {};', errors: [{ messageId: 'missing' }] },
              { filename: at('apps/cli/src/main.ts'), code: BOOT + ' const app = { listen() {} }; app.listen();', errors: [{ messageId: 'server' }] },
          ],
      });
  });
