// The shared Helm charts of the harness charts/ folder (charts/README.md): the folder and charts/charts.json name the same charts, each is
// built on the Bitnami `common` library with the Bitnami file set, a backing or addon chart runs one replica, and no chart template can
// generate a credential (credentials come from an existing Secret only).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseYaml } from '../runtime/engine/yaml.mjs';

const CHARTS = path.resolve(import.meta.dirname, '..', '..', '..', 'charts');
/** The generic charts an app runs many releases of; their replica count is the release's, every other chart runs one. */
const GENERIC = new Set(['service', 'job']);
const GENERATORS = /\b(?:randAlphaNum|randAlpha|randAscii|randNumeric|randBytes|genPrivateKey|genCA|genSelfSignedCert|genSignedCert|derivePassword|uuidv4)\b/u;
type Published = { version: string; digest: string; run: string };
const manifest = JSON.parse(fs.readFileSync(path.join(CHARTS, 'charts.json'), 'utf8')) as Record<string, { reference: string; published: Published[] }>;
const charts = fs.readdirSync(CHARTS, { withFileTypes: true }).filter((entry) => entry.isDirectory() && fs.existsSync(path.join(CHARTS, entry.name, 'Chart.yaml'))).map((entry) => entry.name).sort();
const templatesOf = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? templatesOf(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));

/** Every replicaCount of a chart's values, with the keys that lead to it. */
const replicaCounts = (node: unknown, at: string[] = []): { at: string[]; value: unknown }[] =>
  node === null || typeof node !== 'object' || Array.isArray(node)
    ? []
    : Object.entries(node).flatMap(([key, value]) => (key === 'replicaCount' ? [{ at: [...at, key], value }] : replicaCounts(value, [...at, key])));

test('charts/charts.json records every chart of the folder at its public OCI reference, and each published version by digest', () => {
  assert.deepEqual(Object.keys(manifest).sort(), charts);
  for (const [name, entry] of Object.entries(manifest)) {
    assert.equal(entry.reference, `oci://ghcr.io/starci183/charts/${name}`, name);
    for (const published of entry.published) {
      assert.match(published.version, /^\d+\.\d+\.\d+$/u, name);
      assert.match(published.digest, /^sha256:[0-9a-f]{64}$/u, name);
      assert.match(published.run, /^https:\/\/github\.com\/starci183\/starci-harness\/actions\/runs\/\d+$/u, name);
    }
  }
});

for (const name of charts) {
  test(`${name}: a Bitnami-style chart on common 2.x that runs ${GENERIC.has(name) ? 'the replicas its release sets' : 'one replica'} and generates no credential`, () => {
    const dir = path.join(CHARTS, name);
    const chart = parseYaml(fs.readFileSync(path.join(dir, 'Chart.yaml'), 'utf8'));
    assert.equal(chart.name, name);
    assert.match(String(chart.version), /^\d+\.\d+\.\d+$/u);
    assert.ok((chart.dependencies ?? []).some((dep: { name: string; version: string; repository: string }) => dep.name === 'common' && dep.version === '2.x.x' && dep.repository === 'oci://registry-1.docker.io/bitnamicharts'), 'depends on Bitnami common 2.x');
    for (const file of ['Chart.lock', 'values.yaml', 'values.schema.json', 'README.md', path.join('ci', 'default-values.yaml'), path.join('templates', 'NOTES.txt'), path.join('templates', '_helpers.tpl'), path.join('templates', 'extra-list.yaml')]) {
      assert.ok(fs.existsSync(path.join(dir, file)), `${name}/${file}`);
    }
    assert.ok(fs.readdirSync(path.join(dir, 'tests')).some((file) => file.endsWith('_test.yaml')), `${name}/tests holds helm-unittest suites`);
    for (const file of templatesOf(path.join(dir, 'templates'))) assert.doesNotMatch(fs.readFileSync(file, 'utf8'), GENERATORS, `${path.relative(CHARTS, file)} generates a value`);
    if (!GENERIC.has(name)) {
      const values = parseYaml(fs.readFileSync(path.join(dir, 'values.yaml'), 'utf8'));
      const schema = JSON.parse(fs.readFileSync(path.join(dir, 'values.schema.json'), 'utf8'));
      // A chart of one component says it at the top (or under primary); a chart of several says it at each component that has a replica count.
      const counts = replicaCounts(values);
      assert.ok(counts.length > 0, 'the chart has a replicaCount');
      for (const { at, value } of counts) {
        assert.equal(value, 1, `${at.join('.')} defaults to 1`);
        const replicas = at.reduce((node, key) => node?.properties?.[key], schema);
        assert.ok(replicas && (replicas.maximum === 1 || JSON.stringify(replicas.enum ?? []) === '[0,1]'), `the schema allows at most one replica of ${at.join('.')}`);
      }
    }
  });
}
