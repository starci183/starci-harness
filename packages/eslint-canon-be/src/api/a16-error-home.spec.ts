// proves: BE_ERROR_HOME
// proves: BE_ERROR_HOME
import assert from 'node:assert/strict';
import test from 'node:test';
import { BE_DECLARATION, TYPED_ROOT, at, ruleTester } from '../../fixtures/typed/tester.ts';
import { projectFixture } from '../../fixtures/project/tester.ts';
import { appDeclaration } from '../../fixtures/app.ts';
import { hfsFromDeclaration } from '../lib/hfs.ts';
import { throwDomainError } from './error-handling.ts';
import { rules } from '../architecture/project-graph/project-graph.ts';
import { ruleNamed } from '../../fixtures/rule-tester.ts';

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

  test(`valid unique capability error codes and invalid duplicated code`, (t) => {
    assert.doesNotThrow(() => {
        const files = {
            'src/modules/domain/purchase/index.ts': 'export const purchase = 1;\n',
            'src/modules/domain/purchase/errors/purchase.error.ts': 'export enum PurchaseErrorCode { Missing = "PURCHASE_MISSING" }\n',
            'src/modules/domain/plan/index.ts': 'export const plan = 1;\n',
            'src/modules/domain/plan/errors/plan.error.ts': 'export enum PlanErrorCode { Missing = "PLAN_MISSING", Again = "PLAN_MISSING" }\n',
        };
        const f = projectFixture({ files });
        t.after(f.cleanup);
        f.tester.run('error-code-unique', ruleNamed(rules, 'error-code-unique'), {
            valid: [{ filename: f.at('src/modules/domain/purchase/errors/purchase.error.ts'), code: files['src/modules/domain/purchase/errors/purchase.error.ts'] }],
            invalid: [{ filename: f.at('src/modules/domain/plan/errors/plan.error.ts'), code: files['src/modules/domain/plan/errors/plan.error.ts'], errors: [{ messageId: 'finding' }] }],
        });
    })
  });
