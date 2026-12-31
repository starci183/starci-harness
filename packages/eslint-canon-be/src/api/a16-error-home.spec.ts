// proves: BE_ERROR_HOME
// proves: BE_ERROR_HOME
import test from 'node:test';
import { BE_DECLARATION, TYPED_ROOT, at, ruleTester } from '../../fixtures/typed/tester.ts';
import { appDeclaration } from '../../fixtures/app.ts';
import { hfsFromDeclaration } from '../lib/hfs.ts';
import { throwDomainError } from './error-handling.ts';

const service = at('src/modules/domain/plan/plan.service.ts');
const head = 'import { DomainError } from "@modules/platform/errors";\nenum PlanErrorCode { Missing = "PLAN_MISSING" }\n';

test(`valid owner error family and invalid placement, thrown value and family shape`, () => {
      const hfs = hfsFromDeclaration({ ...appDeclaration('be', BE_DECLARATION) }, TYPED_ROOT);
      const tester = ruleTester({ root: TYPED_ROOT, hfs });
      tester.run('throw-domain-error', throwDomainError, {
          valid: [{ filename: service, code: `${head}class PlanError extends DomainError<PlanErrorCode> {}\nfunction run() { throw new PlanError({ code: PlanErrorCode.Missing }); }` }],
          invalid: [{ filename: service, code: 'function run() { throw new Error("internal details"); }', errors: [{ messageId: 'bareError' }] }],
      });
  });
