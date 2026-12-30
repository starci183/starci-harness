import fs from 'node:fs';
import path from 'node:path';
import { isBuiltin } from 'node:module';
import type { Node, SourceFile } from 'typescript';
import type { ArchitectureConfig, TypeScriptApi } from './config.mjs';
import type { TypeContext } from './type-context.mjs';
import type { ArchitectureViolation, CheckInput } from './hfs-graph.mjs';
import { inTestWorld, isSpecPath, moldSources, sidePaths } from './mold-sources.mjs';
import { rootPackageNames } from './root-packages.mjs';
import { unpinnedManifestOr } from '../../lib/unpinned-manifest.mjs';
import { sourceLocation } from '../../lib/ts-ast.mjs';
import { byCodeUnit } from '../../lib/list.mjs';

/**
 * `be-third-party-owner` `third-party-import-owner` (BE_THIRD_PARTY_OWNER). The SDK inventory comes from the app-root package.json, not a list of
 * SDK names, so an unknown dependency is subject to ownership at once: a declared third-party SDK is imported only by one
 * `integrations/<provider>` capability. `be-infra-owner`'s infrastructure table stays authoritative for its own libraries.
 */
export const THIRD_PARTY_OWNER_RULE_IDS = ['BE_THIRD_PARTY_OWNER'];

const RULE = 'BE_THIRD_PARTY_OWNER';
const PURE = new Set([
  'class-transformer', 'class-validator', 'rxjs', 'reflect-metadata', 'tslib', 'zod', 'lodash', 'lodash-es',
  'ramda', 'decimal.js', 'big.js', 'bignumber.js', 'uuid', 'nanoid', 'graphql', 'graphql-scalars', 'graphql-tag',
  'dataloader', 'fast-json-stable-stringify', 'ajv', 'yaml', 'js-yaml', 'semver',
  '@starci/vendor-crypto', // bytes in, bytes out: each provider that owes a vendor's format imports it, and so does a domain module that simulates one
]);
const FRAMEWORK = new Set([
  '@nestjs/common', '@nestjs/core', '@nestjs/cqrs', '@nestjs/graphql', '@nestjs/apollo', '@nestjs/platform-express',
  '@nestjs/typeorm', '@nestjs/swagger', '@nestjs/mapped-types', '@nestjs/throttler', '@apollo/server',
  '@as-integrations/express5', 'express', 'nest-commander', 'typeorm', '@starci/nest-kit', '@starci/common', '@starci/monitor',
]);
const TEST_LIBRARIES = new Set(['@nestjs/testing', '@starci/jest-preset', '@starci/test-world', '@jest/globals', 'jest', 'jest-mock', 'socket.io-client']);
const SOURCE = /\.[cm]?[jt]sx?$/;
const GENERATED = /(?:^|\/)(?:node_modules|dist|coverage|\.git)\//;

/** The package root of a bare module specifier, including a scoped package's subpaths. */
const packageOf = (specifier: string): string | null => {
  if (specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('#') || isBuiltin(specifier)) return null;
  const parts = specifier.split('/');
  return (specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]) ?? null;
};

/** Every literal module reference of a source file, dynamic imports, require and re-exports included. */
function referencesOf(ts: TypeScriptApi, source: SourceFile): { value: string; node: Node }[] {
  const found: { value: string; node: Node }[] = [];
  const add = (node: Node | undefined): void => {
    if (node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))) found.push({ value: node.text, node });
  };
  const visit = (node: Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) add(node.moduleSpecifier);
    else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) add(node.moduleReference.expression);
    else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) add(node.arguments[0]);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The app's declared dependencies (name to package), from the app-root package.json; its own workspace packages are first-party. */
function dependenciesOf(config: ArchitectureConfig): Map<string, string> {
  const app = fs.existsSync(path.join(config.root, 'hfs.json')) ? config.root : path.dirname(config.root);
  const manifest = fs.existsSync(path.join(app, 'package.json')) ? path.join(app, 'package.json') : path.join(config.root, 'package.json');
  const dependencies = new Map<string, string>();
  if (!fs.existsSync(manifest)) return dependencies;
  // names and `workspace:`/`npm:` targets are read, never a version range, so a raise repeats nothing
  const declaration = unpinnedManifestOr(manifest) as Record<string, Record<string, string> | undefined> | null;
  const own = rootPackageNames(path.dirname(manifest));
  for (const section of ['dependencies', 'optionalDependencies', 'peerDependencies', 'devDependencies']) {
    for (const [name, version] of Object.entries(declaration?.[section] ?? {})) {
      if (/^(?:workspace:|file:|link:)/.test(String(version)) || own.has(name)) continue;
      dependencies.set(name, /^npm:((?:@[^/]+\/)?[^@]+)(?:@|$)/.exec(String(version))?.[1] ?? name);
    }
  }
  return dependencies;
}

/** A file the back-end slot view classifies as executable source or a test. */
const inSource = (config: ArchitectureConfig, rel: string): boolean => {
  const tier = config.hfs.tierOf(rel);
  return (tier !== null && tier !== 'none') || config.hfs.classifyPath(rel).slot?.startsWith('be.tests.') === true;
};

/** The declared SDK identity of an import, or null for an import that belongs to another concern. */
function sdkOf(config: ArchitectureConfig, infra: readonly string[], dependencies: Map<string, string>, rel: string, specifier: string): string | null {
  const name = packageOf(specifier);
  const dependency = name === null ? undefined : dependencies.get(name);
  if (!dependency || infra.some((key) => specifier === key || specifier.startsWith(`${key}/`)) || PURE.has(dependency) || FRAMEWORK.has(dependency)) return null;
  const isTest = isSpecPath(rel) || config.hfs.classifyPath(rel).slot?.startsWith('be.tests.') === true;
  if (isTest && TEST_LIBRARIES.has(dependency)) return null;
  if (inTestWorld(config, rel) && (dependency === 'testcontainers' || dependency.startsWith('@testcontainers/'))) return null;
  return dependency;
}

export function checkThirdPartyOwner({ config, context: checked }: CheckInput): { violations: ArchitectureViolation[]; coverage: { status: string; files: number } } {
  const context = checked as TypeContext;
  const { ts } = context;
  const dependencies = dependenciesOf(config);
  const infra = Object.keys((config.hfs.ruleParams() as { infraOwners?: Record<string, unknown> }).infraOwners ?? {});
  const violations: ArchitectureViolation[] = [];
  let integrations: Map<string, Set<string>> | null = null;
  // Which integration owners import which SDK, read only when an integration file imports one.
  const integrationImports = (): Map<string, Set<string>> => {
    if (integrations) return integrations;
    integrations = new Map();
    for (const rel of sidePaths(config, context)) {
      if (!SOURCE.test(rel) || GENERATED.test(rel) || config.hfs.tierOf(rel) !== 'integrations') continue;
      const file = path.join(config.root, ...rel.split('/'));
      if (!fs.existsSync(file)) continue;
      const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
      integrations.set(rel, new Set(referencesOf(ts, source).map((reference) => reference.value)));
    }
    return integrations;
  };
  let files = 0;
  for (const source of moldSources(config, context)) {
    const { rel } = source;
    if (!inSource(config, rel)) continue;
    files += 1;
    for (const { value, node } of referencesOf(ts, source.sourceFile)) {
      const sdk = sdkOf(config, infra, dependencies, rel, value);
      if (sdk === null) continue;
      const here = config.hfs.ownerOf(rel);
      const report = (message: string): void => { violations.push({ ruleId: RULE, path: rel, ...sourceLocation(source.sourceFile, node), message }); };
      if (config.hfs.tierOf(rel) !== 'integrations' || here === null) {
        report(`\`${value}\` is a third-party dependency from package.json. Import its SDK only inside one \`integrations/<provider>\` capability and inject that integration's public API here.`);
        continue;
      }
      const owners = new Set<string>([here.root]);
      for (const [other, references] of integrationImports()) {
        const owner = config.hfs.ownerOf(other);
        if (other !== rel && owner && [...references].some((reference) => sdkOf(config, infra, dependencies, other, reference) === sdk)) owners.add(owner.root);
      }
      if (owners.size > 1) report(`\`${sdk}\` is imported by multiple integrations: ${[...owners].sort(byCodeUnit).map((owner) => `\`${owner}\``).join(', ')}. Keep its SDK, credentials and protocol mapping in one \`integrations/<provider>\` owner.`);
    }
  }
  return { violations, coverage: { status: 'checked', files } };
}
