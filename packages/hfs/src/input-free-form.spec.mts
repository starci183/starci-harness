// What `input-bounded` (`be-input-bounded`) asks of a free-form object, run through the real `class-validator` with the options of the app's validation pipe: the nested
// pair on `Object` refuses a filled object, and the byte bound of the platform/graphql template lets it through.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as validator from 'class-validator';
import ts from 'typescript';

const template = (file: string): string => fs.readFileSync(new URL(`../templates/be/${file}`, import.meta.url), 'utf8');

/** The pipe's `whitelist` and `forbidNonWhitelisted`, read from the service every app carries. */
const pipe = template('skeleton/src/modules/platform/http-security/request-validation.service.ts');
/** And Nest's own default of the pipe (@nestjs/common ValidationPipe): a nested value of no known class is not refused for that alone. */
const NEST = createRequire(import.meta.url).resolve('@nestjs/common/pipes/validation.pipe.js');
const forbidUnknownValues = !/forbidUnknownValues: false/u.test(fs.readFileSync(NEST, 'utf8'));
const OPTIONS = { whitelist: /\bwhitelist: true\b/u.test(pipe), forbidNonWhitelisted: /\bforbidNonWhitelisted: true\b/u.test(pipe) };

/** The shipped `MaxJsonBytes`, transpiled from its template. */
function maxJsonBytes(): (bytes: number) => PropertyDecorator {
  const code = ts.transpileModule(template('platform/graphql/graphql.decorators.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} as { MaxJsonBytes: (bytes: number) => PropertyDecorator } };
  new Function('require', 'module', 'exports', code)(createRequire(import.meta.url), module, module.exports);
  return module.exports.MaxJsonBytes;
}

/** A class whose `data` carries the decorators, holding a filled object, judged as the pipe judges it. */
async function errorsOf(decorators: PropertyDecorator[], data: unknown): Promise<string> {
  class Input { data: unknown = undefined; }
  for (const decorate of decorators) decorate(Input.prototype, 'data');
  const input = new Input();
  input.data = data;
  return JSON.stringify(await validator.validate(input, { ...OPTIONS, forbidUnknownValues }));
}

test('the pipe refuses unknown properties', () => {
  assert.deepEqual({ ...OPTIONS, forbidUnknownValues }, { whitelist: true, forbidNonWhitelisted: true, forbidUnknownValues: false });
});

test('ValidateNested on a free-form object refuses every filled one; IsObject with the byte bound lets it through', async () => {
  // `@Type(() => Object)` leaves a plain object, as here: class-validator knows no property of it.
  assert.match(await errorsOf([validator.ValidateNested()], { name: 'x' }), /property name should not exist/u);
  assert.equal(await errorsOf([validator.ValidateNested()], {}), '[]');
  const held = [validator.IsObject(), maxJsonBytes()(64)];
  assert.equal(await errorsOf(held, { name: 'x', nested: { any: [1] } }), '[]');
  assert.match(await errorsOf(held, { name: 'x'.repeat(100) }), /at most 64 bytes/u);
  assert.match(await errorsOf(held, 'text'), /must be an object/u);
});
