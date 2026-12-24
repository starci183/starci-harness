// db-new-contract.spec.mts - `starci app db new --contract <kebab-name>` writes the one file name the check accepts for a
// migration that drops or changes in place (`<ts14>_contract_<kebab-name>.sql`), and every refusal of `db new` names that form.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dbNewMain } from '../db/new.mjs';
import { isMigrationName } from '../runtime/scripts/hfs/rules/database-migrations.mjs';

const FORM = 'starci app db new --contract <kebab-name>';

async function run(argv: string[]): Promise<{ code: number; err: string; files: string[] }> {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'db-new-'));
  try {
    fs.writeFileSync(path.join(cwd, 'hfs.json'), JSON.stringify({ databases: { core: { schema: 'public', apps: ['api'] } } }));
    let err = '';
    const code = await dbNewMain(argv, { cwd, stdout: () => true, stderr: (text: string) => { err += text; return true; } });
    const dir = path.join(cwd, 'db', 'migrations', 'core');
    return { code, err, files: fs.existsSync(dir) ? fs.readdirSync(dir) : [] };
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}

test('--contract writes <ts14>_contract_<kebab-name>.sql, a name the check accepts', async () => {
  const made = await run(['--contract', 'drop-legacy-orders']);
  assert.equal(made.code, 0, made.err);
  assert.equal(made.files.length, 1);
  assert.match(made.files[0] as string, /^\d{14}_contract_drop-legacy-orders\.sql$/);
  assert.ok(isMigrationName(made.files[0] as string));
});

test('a name that spells contract by hand is refused with the form that writes the marker', async () => {
  for (const name of ['contract-drop-legacy-orders', 'contract_drop_legacy_orders', 'contract']) {
    const refused = await run([name]);
    assert.notEqual(refused.code, 0, name);
    assert.ok(refused.err.includes(FORM), refused.err);
    assert.deepEqual(refused.files, []);
  }
});

test('--contract takes the name without the marker, and a plain name stays as it was', async () => {
  const twice = await run(['--contract', 'contract-drop']);
  assert.notEqual(twice.code, 0);
  assert.ok(twice.err.includes(FORM), twice.err);
  const plain = await run(['add-orders']);
  assert.match(plain.files[0] as string, /^\d{14}_add-orders\.sql$/);
});
