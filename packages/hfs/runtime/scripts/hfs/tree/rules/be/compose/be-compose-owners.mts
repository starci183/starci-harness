// be-compose-owners.mts - a third-party SDK has one `integrations/<provider>` owner (BE_THIRD_PARTY_OWNER), and the one token
// verifier is @starci/auth, composed by the passport integration (BE_AUTH_JWT_OWN_JWKS). Both are read from the imports.
import fs from 'node:fs';
import path from 'node:path';
import { isBuiltin } from 'node:module';
import { rootPackageNames } from '../../../../architecture/root-packages.mjs';
import { unpinnedManifestOr } from '../../../../../lib/unpinned-manifest.mjs';
import { byCodeUnit } from '../../../../../lib/list.mjs';
import type { Judging, TreeRule } from '../../../rule.mjs';
import { isRecord, paramOf } from './be-compose-shared.mjs';
import type { TreeFile } from '../../../side-tree.mjs';
import type { Use } from '../../../skeleton.mjs';

const recordOf = (value: unknown): Readonly<Record<string, unknown>> => (isRecord(value) ? value : {});

const THIRD_PARTY = 'BE_THIRD_PARTY_OWNER';
const PURE: ReadonlySet<string> = new Set([
  'class-transformer', 'class-validator', 'rxjs', 'reflect-metadata', 'tslib', 'zod', 'lodash', 'lodash-es',
  'ramda', 'decimal.js', 'big.js', 'bignumber.js', 'uuid', 'nanoid', 'graphql', 'graphql-scalars', 'graphql-tag',
  'dataloader', 'fast-json-stable-stringify', 'ajv', 'yaml', 'js-yaml', 'semver',
  '@starci/vendor-crypto', // bytes in, bytes out: each provider that owes a vendor's format imports it, and so does a domain module that simulates one
]);
const FRAMEWORK: ReadonlySet<string> = new Set([
  '@nestjs/common', '@nestjs/core', '@nestjs/cqrs', '@nestjs/graphql', '@nestjs/apollo', '@nestjs/platform-express',
  '@nestjs/typeorm', '@nestjs/swagger', '@nestjs/mapped-types', '@nestjs/throttler', '@apollo/server',
  '@as-integrations/express5', 'express', 'nest-commander', 'typeorm', '@starci/nest-kit', '@starci/common', '@starci/monitor',
]);
const TEST_LIBRARIES: ReadonlySet<string> = new Set(['@nestjs/testing', '@starci/jest-preset', '@starci/test-world', '@jest/globals', 'jest', 'jest-mock', 'socket.io-client']);
const isSpec = (rel: string): boolean => /\.(?:spec|test)\.[cm]?[jt]sx?$|-spec\.[cm]?[jt]sx?$/u.test(rel);
const isTestWorld = ({ ask }: Judging, rel: string): boolean => {
  const slot = ask.slotOf(rel);
  return slot === 'be.tests.world' || Boolean(slot?.startsWith('be.tests.world.'));
};

/** The package root of a bare specifier, a scoped package's subpaths included. */
const bareOf = (specifier: string): string | null => {
  if (specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('#') || isBuiltin(specifier)) return null;
  const parts = specifier.split('/');
  return (specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]) ?? null;
};

/** The declared dependencies of the app (name to package) from its root package.json; its own workspace packages are first-party. */
const dependenciesOf = ({ tree }: Judging): ReadonlyMap<string, string> => {
  const { root } = tree.config;
  const app = fs.existsSync(path.join(root, 'hfs.json')) ? root : path.dirname(root);
  const manifest = [app, root].map(folder => path.join(folder, 'package.json')).find(file => fs.existsSync(file));
  const dependencies = new Map<string, string>();
  if (manifest === undefined) return dependencies;
  const declaration = unpinnedManifestOr(manifest) as Record<string, Record<string, string> | undefined> | null;
  const own = rootPackageNames(path.dirname(manifest));
  for (const section of ['dependencies', 'optionalDependencies', 'peerDependencies', 'devDependencies']) {
    for (const [name, version] of Object.entries(declaration?.[section] ?? {})) {
      if (/^(?:workspace:|file:|link:)/u.test(String(version)) || own.has(name)) continue;
      dependencies.set(name, /^npm:((?:@[^/]+\/)?[^@]+)(?:@|$)/u.exec(String(version))?.[1] ?? name);
    }
  }
  return dependencies;
};

/** Every module a file loads; a type written as `import('m')` loads none. */
const loads = (file: TreeFile): readonly Use[] => file.skeleton.uses.filter(use => use.form !== 'import-type');

const THIRD_PARTY_OWNER: TreeRule = {
  codes: [THIRD_PARTY], sides: ['be'],
  judge(judging) {
    const { tree, ask, report } = judging;
    const { hfs } = tree.config;
    const dependencies = dependenciesOf(judging);
    const infra = Object.keys(recordOf(paramOf(judging, 'infraOwners')));
    /** The declared SDK an import names, or null for an import that belongs to another concern. */
    const sdkOf = (rel: string, specifier: string): string | null => {
      const name = bareOf(specifier);
      const dependency = name === null ? undefined : dependencies.get(name);
      if (!dependency || infra.some(key => specifier === key || specifier.startsWith(`${key}/`)) || PURE.has(dependency) || FRAMEWORK.has(dependency)) return null;
      if ((isSpec(rel) || Boolean(ask.slotOf(rel)?.startsWith('be.tests.'))) && TEST_LIBRARIES.has(dependency)) return null;
      return isTestWorld(judging, rel) && (dependency === 'testcontainers' || dependency.startsWith('@testcontainers/')) ? null : dependency;
    };
    const sources = [...tree.sources.values()].filter(file => !file.package);
    const integrations = sources.filter(file => ask.tierOf(file.rel) === 'integrations');
    for (const file of sources) {
      const { rel } = file;
      const tier = ask.tierOf(rel);
      if ((tier === null || tier === 'none') && !ask.slotOf(rel)?.startsWith('be.tests.')) continue;
      for (const { specifier, at } of loads(file)) {
        const sdk = sdkOf(rel, specifier);
        if (sdk === null) continue;
        const here = hfs.ownerOf(rel);
        if (tier !== 'integrations' || here === null) {
          report(THIRD_PARTY, rel, at, `\`${specifier}\` is a third-party dependency from package.json. Import its SDK only inside one \`integrations/<provider>\` capability and inject that integration's public API here.`);
          continue;
        }
        const owners = new Set<string>([here.root]);
        for (const other of integrations) {
          const owner = ask.ownerOf(other.rel);
          if (other.rel !== rel && owner && loads(other).some(use => sdkOf(other.rel, use.specifier) === sdk)) owners.add(owner);
        }
        if (owners.size > 1) report(THIRD_PARTY, rel, at, `\`${sdk}\` is imported by multiple integrations: ${[...owners].sort(byCodeUnit).map(owner => `\`${owner}\``).join(', ')}. Keep its SDK, credentials and protocol mapping in one \`integrations/<provider>\` owner.`);
      }
    }
  },
};

const OWN_JWKS = 'BE_AUTH_JWT_OWN_JWKS';
const PASSPORT = 'be.integrations.passport';
const ENTRY = '@starci/auth/server';
const DECODERS: ReadonlySet<string> = new Set(['decode', 'decodeJwt', 'jwtDecode']);
const JWT_MODULES: ReadonlySet<string> = new Set(['jose', 'jsonwebtoken', 'jwt-decode']);

const IDENTITY: TreeRule = {
  codes: [OWN_JWKS], sides: ['be'],
  judge({ tree, report }) {
    const slot = tree.config.hfs.slot(PASSPORT);
    const integrations = [...tree.files.values()].filter(file => file.slot === PASSPORT);
    if (!slot || !tree.config.hfs.slotEnabled(slot) || integrations.length === 0) return;
    for (const file of tree.files.values()) {
      for (const use of file.skeleton.uses) {
        if (!JWT_MODULES.has(use.specifier) || !use.runtime) continue;
        for (const binding of use.names ?? []) {
          if (binding.typeOnly) continue;
          const names = binding.name === '*' ? use.members ?? [] : [use.specifier === 'jwt-decode' && binding.name === 'default' ? 'jwtDecode' : binding.name];
          for (const name of names) {
            if (DECODERS.has(name)) report(OWN_JWKS, file.rel, binding.at, `${use.specifier}.${name} decodes a token without proving its signature; verify it through integrations/passport.`);
            if (use.specifier === 'jose' && name === 'jwtVerify') report(OWN_JWKS, file.rel, binding.at, `jwtVerify is called in the app; @starci/auth verifies the own access tokens, reached through ${PASSPORT}.`);
          }
        }
      }
    }
    const isComposed = integrations.some(file => file.skeleton.uses.some(use => use.form === 'import' && use.specifier === ENTRY));
    const anchor = integrations.find(file => path.posix.basename(file.rel) === 'index.ts') ?? integrations[0];
    if (!isComposed && anchor) report(OWN_JWKS, anchor.rel, anchor.skeleton.start, `${PASSPORT} does not import ${ENTRY}, the one verifier of the own access tokens.`);
  },
};

export const COMPOSE_OWNER_RULES: readonly TreeRule[] = [THIRD_PARTY_OWNER, IDENTITY];
