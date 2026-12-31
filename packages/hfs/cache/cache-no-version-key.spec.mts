// The owner's finish line for the check cache: no version number stands in a key, for a raise that changes no judging code repeats nothing. Every place of cache/ that takes the
// `version` of something is named here with why it may; a new one is refused until it is, and one that is gone leaves the list.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

const FOLDER = new URL('./', import.meta.url);

/** A schema marker such as a hand-numbered key field would evade the property-read check. */
function numberedField(node: ts.Node): boolean {
  if (!ts.isPropertyAssignment(node) || !(ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))) return false;
  const { initializer } = node;
  return /^#?(?:v|version|schema|format|journal|local)$/iu.test(node.name.text)
    && (ts.isStringLiteral(initializer) || ts.isNumericLiteral(initializer)) && /^v?\d+$/iu.test(initializer.text);
}

/** The top-level declarations of `text` that take a `version` out of something, as `name xcount`. */
function takers(text: string): string[] {
  const source = ts.createSourceFile('x.mts', text, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  for (const statement of source.statements) {
    let count = 0;
    const visit = (node: ts.Node): void => {
      if (numberedField(node)) count += 1;
      if (ts.isPropertyAccessExpression(node) && node.name.text === 'version') count += 1;
      if (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression) && node.argumentExpression.text === 'version') count += 1;
      if (ts.isBindingElement(node) && (node.propertyName ?? node.name).getText(source) === 'version') count += 1;
      ts.forEachChild(node, visit);
    };
    visit(statement);
    const name = ts.isVariableStatement(statement) ? statement.declarationList.declarations[0]?.name.getText(source) : (statement as Partial<ts.FunctionDeclaration>).name?.getText(source);
    if (count > 0) found.push(`${name ?? '?'} x${String(count)}`);
  }
  return found;
}

const ALLOWED: Readonly<Record<string, string>> = {
  'build-info.mts globalFiles x1': 'the hash tsc wrote per file of a build info, which it names version: compared, in no key',
  'build-info.mts usable x1': 'the same per-file hash of tsc',
  'built-store.mts installedState x1': 'what npm installed of the packages a build loads',
  'declared-packages.mts DeclaredPackages x1': 'two installs of one version are one package to the compiler: it stands in no key of a raise of ours but for a nested install',
  'fingerprint.mts computeFingerprint x2': 'only for a package of ours that carries no digest of its content; every published one does',
  'fingerprint.mts packageDigests x1': 'a package from elsewhere, whose version npm never changes the content of; one of ours stands by its content digest',
  'image-inputs.mts versionlessId x2': 'it takes the version OUT of a manifest',
  'install-record.mts installedManifest x2': 'holds the installed version for comparison with the lockfile. The in-memory lookup key is the path and file stamp',
  'install-record.mts same x2': 'compares installs with the lockfile and groups duplicate installs by equality, keeping the numbers out of keys',
  'install-record.mts versionOf x1': 'a message',
  'installed-state.mts said x1': 'what npm installed, beside its integrity',
  'mold-selection.mts moldRunner x1': 'the compiler a run of the checks names in its context, as the whole gate does: it stands in no key',
  'nivoos-package-check.mts workbenchInstalled x2': 'compares the install with the lockfile, a key of nothing',
  'package-closure.mts readsContext x1': 'an install the lockfile does not name and that carries no digest of its content',
  'recorded-reads.mts Tree x3': 'the packages from elsewhere the harness runs on (the compiler), and how many installs of one version the compiler takes for one',
  'recorded-reads.mts printerOf x1': 'the compiler that prints a module without its comments, in the machine-local record of what it printed: another one prints again and judges nothing',
  'rule-digest.mts outsideDigest x1': 'a package from elsewhere a rule reaches',
  'rule-digest.mts portable x1': 'a plugin object of the lint config, by the name and version it gives itself',
  'sonar-scan-family.mts runSonarScan x1': 'the version of the Sonar server that judges',
  'structure-memo.mts createStructureMemo x1': 'the installed TypeScript',
};

test('no key of the cache holds a version number: whoever takes one is named with the reason', () => {
  const files = fs.readdirSync(FOLDER).filter((file) => file.endsWith('.mts') && !file.endsWith('.d.mts') && !file.endsWith('.spec.mts')).sort();
  const found = files.flatMap((file) => takers(fs.readFileSync(new URL(file, FOLDER), 'utf8')).map((one) => `${file} ${one}`));
  assert.deepEqual([...found].sort(), Object.keys(ALLOWED));
});

test('the reader of this spec sees every way to take a version', () => {
  assert.deepEqual(takers("const parts = { '#v': '1', schema: 2, format: 'v3', count: 4, version: undefined };"), ['parts x3']);
  assert.deepEqual(takers("const V = JSON.parse(x).version;\nfunction f(p) { const { version } = p; return p['version']; }\nconst { version: w } = q;\nconst none = 'version';\n"), ['V x1', 'f x2', '{ version: w } x1']);
});
