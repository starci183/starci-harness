// A small app with a Jest and a preset of its own, as `npm ci` leaves one, for the specs that run the real tools. The preset is the built one beside this package: without it
// those specs have nothing to run (`jestAppMissing`).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';

const preset = path.resolve(import.meta.dirname, '..', '..', '..', 'jest-preset');
const built = ['dist/merge.js', 'dist/straight-imports.js', 'node_modules/jest/package.json'].every((file) => fs.existsSync(path.join(preset, file)));

/** Why the real Jest cannot run here, or false. */
export const jestAppMissing: string | false = built ? false : 'jest-preset is not built or installed';

const SERVICES: Record<string, string> = {
  'be/src/modules/domain/alpha/alpha.service.ts': 'export class AlphaService {\n  pick(value: number): string {\n    if (value > 0) return "positive";\n    return value < 0 ? "negative" : "zero";\n  }\n}\n',
  'be/src/modules/domain/alpha/alpha.service.spec.ts': 'import { AlphaService } from "./alpha.service";\ntest("pick", () => {\n  const alpha = new AlphaService();\n  expect([alpha.pick(1), alpha.pick(0)]).toEqual(["positive", "zero"]);\n});\n',
  'be/src/modules/domain/beta/beta.service.ts': 'import { AlphaService } from "@modules/domain/alpha/alpha.service";\nexport class BetaService {\n  private readonly alpha = new AlphaService();\n  run(flag: boolean): string {\n    return flag ? this.alpha.pick(-1) : "off";\n  }\n}\n',
  'be/src/modules/domain/beta/beta.service.spec.ts': 'import { BetaService } from "./beta.service";\ntest("run", () => expect(new BetaService().run(true)).toBe("negative"));\n',
  'be/src/modules/domain/gamma/gamma.service.ts': 'export class GammaService {\n  id(): string {\n    return "gamma";\n  }\n  unused(): string {\n    return "never";\n  }\n}\n',
  'be/src/modules/domain/gamma/gamma.service.spec.ts': 'import { GammaService } from "./gamma.service";\ntest("id", () => expect(new GammaService().id()).toBe("gamma"));\n',
  'be/src/tests/tsconfig.json': JSON.stringify({ compilerOptions: { module: 'commonjs', target: 'es2022', isolatedModules: true } }),
  'packages/sdk/package.json': JSON.stringify({ name: '@demo/sdk', private: true }),
  'packages/sdk/src/index.ts': 'export { pick } from "./pick";\n',
  'packages/sdk/src/pick.ts': 'export const pick = (flag: boolean): string => (flag ? "yes" : "no");\n',
  'packages/sdk/src/pick.spec.ts': 'import { pick } from "./pick";\ntest("pick", () => expect(pick(true)).toBe("yes"));\n',
};
const SCOPE = {
  coverage: { roots: ['src/modules/domain/*/'], roles: ['service'], excludes: [], perFile: { lines: 50, branches: 50, functions: 50, statements: 50 } },
  packages: { folders: ['packages/sdk'], files: ['packages/sdk/src/**/*.ts'], excludes: ['packages/sdk/src/**/index.ts'] },
};

/** The root of a back end with three services, a root package and the files of `extra`, each with a unit spec. Removed after the test. */
export function jestApp(t: TestContext, extra: Readonly<Record<string, string>> = {}): string {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'jest-app-'));
  t.after(() => fs.rmSync(app, { recursive: true, force: true }));
  for (const [file, text] of Object.entries({ ...SERVICES, ...extra })) {
    fs.mkdirSync(path.dirname(path.join(app, file)), { recursive: true });
    fs.writeFileSync(path.join(app, file), text);
  }
  fs.mkdirSync(path.join(app, 'be', 'apps'), { recursive: true });
  // The build of the preset sits outside node_modules, so that its setup files stand in the closure of each spec; its exports lead there.
  fs.cpSync(path.join(preset, 'node_modules'), path.join(app, 'node_modules'), { recursive: true });
  fs.cpSync(path.join(preset, 'dist'), path.join(app, 'preset', 'dist'), { recursive: true });
  fs.copyFileSync(path.join(preset, 'package.json'), path.join(app, 'preset', 'package.json'));
  const installed = path.join(app, 'node_modules', '@starci', 'jest-preset');
  fs.mkdirSync(installed, { recursive: true });
  for (const entry of ['merge', 'straight-imports']) fs.writeFileSync(path.join(installed, `${entry}.js`), `module.exports = require("../../../preset/dist/${entry}.js")\n`);
  fs.writeFileSync(path.join(app, 'package.json'), '{}');
  fs.writeFileSync(path.join(app, 'hfs.json'), '{}');
  fs.writeFileSync(path.join(app, 'be', 'jest.config.js'), `const config = require("../preset/dist/index.js").starciJestConfig(${JSON.stringify(SCOPE)})
for (const project of config.projects) {
  delete project.preset
  for (const entry of Object.values(project.transform)) entry[0] = require.resolve(entry[0], { paths: [${JSON.stringify(path.join(app, 'node_modules'))}] })
}
module.exports = config
`);
  return app;
}
