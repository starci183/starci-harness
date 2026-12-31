// be-contracts-layers.mts - an app file is one its slot names, composes and holds no business role, and its environment file knows no feature; the application layer of a feature knows no transport, direct or through imports.
import path from 'node:path';
import { allowsFile, slotAdmitsFile } from '../../../../slot/allows.mjs';
import { lastName } from '../../../ask.mjs';
import { reachedFrom } from '../../../reach.mjs';
import type { Judging, TreeRule } from '../../../rule.mjs';
import type { Link } from '../../../leads.mjs';
import type { SideTree, TreeFile } from '../../../side-tree.mjs';
import { atOf, nameAtOf, type At, type Binding, type Class, type Decorator, type Skeleton, type Use } from '../../../skeleton.mjs';
import { below } from './be-contracts-shared.mjs';

const ROLE = 'BE_APP_BUSINESS_ROLE';
const COMPOSITION = 'BE_APP_COMPOSITION_ONLY';
const IMPORTS = 'BE_APPLICATION_IMPORTS_TRANSPORT';
const FRAMEWORK = 'BE_APPLICATION_TRANSPORT_FRAMEWORK';
const ROLE_FILE = /(?:^|\.)(?:service|provider|providers|resolver|controller|handler|repository|entity|use-case|command|query|listener|consumer|processor)\.[cm]?[jt]sx?$/iu;
const ROLE_NAME = /(?:Service|Provider|Resolver|Controller|Handler|Repository|Entity|UseCase|Command|Query|Listener|Consumer|Processor)$/u;
const ROLE_DECORATORS: ReadonlySet<string> = new Set(['Controller', 'Resolver', 'Injectable', 'Processor', 'WebSocketGateway']);
const TRANSPORT = new RegExp(`^(?:${[
  '@nestjs/(?:graphql|microservices|platform-[^/]+|websockets)(?:/|$)',
  '@apollo/',
  'apollo-server(?:/|$)',
  'express(?:/|$)',
  'fastify(?:/|$)',
  'graphql(?:/|$)',
  'class-validator(?:/|$)',
  'class-transformer(?:/|$)',
].join('|')})`, 'u');
const COMMON = '@nestjs/common';
const COMMON_TRANSPORT: ReadonlySet<string> = new Set(['Controller', 'Get', 'Post', 'Put', 'Patch', 'Delete', 'Options', 'Head', 'Body', 'Param', 'Query', 'Req', 'Request', 'Res', 'Response', 'Headers', 'Header', 'HttpCode', 'Redirect', 'Render', 'Sse', 'UploadedFile', 'UploadedFiles', 'UseGuards', 'UseInterceptors', 'UsePipes']);

/** The first decorator or declared name of a file that says a business role, in the order of the text. */
const roleIn = (skeleton: Skeleton): { at: At; detail: string } | null => {
  const marked = (decorators: readonly Decorator[] | undefined): { at: At; detail: string } | null => {
    const found = decorators?.find(item => ROLE_DECORATORS.has(lastName(item.name)));
    return found ? { at: found.at, detail: `@${lastName(found.name)}` } : null;
  };
  const inClass = (item: Class, name: string | null, at: At): { at: At; detail: string } | null => marked(item.decorators)
    ?? (name !== null && ROLE_NAME.test(name) ? { at, detail: name } : null)
    ?? item.members.map(member => marked(member.decorators) ?? marked((member.parameters ?? []).flatMap(parameter => parameter.decorators ?? []))).find(Boolean) ?? null;
  for (const item of skeleton.declarations) {
    let found: { at: At; detail: string } | null = null;
    if (item.is === 'class') found = inClass(item.class, item.class.name, nameAtOf(item));
    else if (item.is === 'function') found = ROLE_NAME.test(item.name) ? { at: nameAtOf(item), detail: item.name } : null;
    else if (item.is === 'variable' && item.value?.is === 'class') found = inClass(item.value.class, null, item.value.at);
    if (found) return found;
  }
  return null;
};

const judgeApp = (judging: Judging, { rel, skeleton }: TreeFile): void => {
  const inApp = below(rel, judging.tree.config.backend.apps)?.split('/') ?? [];
  if (!inApp.includes('src')) return;
  const role = roleIn(skeleton);
  if (role) {
    judging.report(ROLE, rel, role.at, `Application composition source contains measurable business/provider role ${role.detail}. Move that role under src/features or src/modules.`);
    return;
  }
  if (slotAdmitsFile(judging.tree.config.hfs, rel) !== true) {
    judging.report(ROLE_FILE.test(path.posix.basename(rel)) ? ROLE : COMPOSITION, rel, atOf(1, 1), `Application source ${inApp.slice(inApp.indexOf('src') + 1).join('/')} is not a file its app slot requires or allows (main.ts, app.module.ts, <app>.env.ts, <app>.options.ts, compose/<area>.ts).`);
  }
};

/** The environment file of an app reaches no feature, by a type or through another file either. */
const judgeEnvironment = ({ tree, ask, report }: Judging, rel: string): void => {
  const verdict = below(rel, tree.config.backend.apps) === null ? null : allowsFile(tree.config.hfs, rel);
  if (!verdict?.allowed || verdict.entry !== '<app>.env.ts') return;
  for (const link of tree.from.get(rel) ?? []) {
    if (![...reachedFrom(tree, [link.to])].some(file => ask.tierOf(file) === 'feature')) continue;
    report(COMPOSITION, rel, link.at, 'The app environment file holds typed, fail-fast environment parsing only; it cannot depend on features, including through a type import or an internal barrel.');
  }
};

/** Whether a path below a feature root stands in this layer. */
const isIn = (tree: SideTree, rel: string, layer: string): boolean => below(rel, tree.config.backend.features)?.split('/').some(part => part.toLowerCase() === layer) === true;

const judgeImports = (judging: Judging, { rel, skeleton }: TreeFile): void => {
  const say = (at: At, detail: string): void => {
    judging.report(FRAMEWORK, rel, at, `Feature application code imports transport framework surface ${detail}. Keep protocol decorators, request/response types, validation DTOs, and generated transport types under transport/.`);
  };
  for (const use of skeleton.uses) {
    if (use.form !== 'import' && use.form !== 'import-equals') continue;
    if (TRANSPORT.test(use.specifier)) say(use.at, use.specifier);
    else if (use.specifier === COMMON) for (const item of use.names ?? []) if (COMMON_TRANSPORT.has(item.name)) say(item.at, item.name);
  }
};

/** The names a chain of re-exports still asks of a module: null is every name. */
type Selected = ReadonlySet<string> | null;

const askedBy = (use: Use | undefined): Selected => {
  if (use?.form !== 'import' || !use.names || use.names.some(item => item.name === '*')) return null;
  return new Set(use.names.map(item => item.name));
};

const passedOn = (use: Use | undefined, selected: Selected): Selected | undefined => {
  if (use?.form !== 'export') return undefined;
  if (!use.names) return selected;
  const [first] = use.names;
  if (first?.name === '*') return selected === null || selected.has(first.as) ? null : undefined;
  const next = new Set(use.names.filter(item => selected === null || selected.has(item.as)).map(item => item.name));
  return next.size > 0 ? next : undefined;
};

const isTransportName = (specifier: string, name: string): boolean => (specifier === COMMON ? COMMON_TRANSPORT.has(name) : TRANSPORT.test(specifier));

/** What an `export … from` of a transport package hands on of what is asked. */
const directExport = (use: Use, selected: Selected): string | null => {
  const [first] = use.names ?? [];
  if (!use.names) {
    if (use.specifier === COMMON && selected !== null && ![...selected].some(name => COMMON_TRANSPORT.has(name))) return null;
    return selected === null ? `unbounded ${use.specifier} re-export` : `re-exported ${[...selected].join(', ')}`;
  }
  if (first?.name === '*') return selected === null || selected.has(first.as) ? `namespace re-export from ${use.specifier}` : null;
  const found = use.names.find(item => (selected === null || selected.has(item.as)) && (use.specifier !== COMMON || COMMON_TRANSPORT.has(item.name)));
  return found ? `${found.as} re-exported from ${use.specifier}` : null;
};

/** What a `export { … }` of an imported transport name hands on. */
const listedExport = (skeleton: Skeleton, item: Binding, selected: Selected): string | null => {
  if (item.as === 'default' || (selected !== null && !selected.has(item.as))) return null;
  for (const use of skeleton.uses) {
    if (use.form !== 'import') continue;
    const bound = use.names?.find(entry => entry.as === item.name && entry.name !== 'default');
    if (bound) return (bound.name === '*' ? use.specifier !== COMMON && TRANSPORT.test(use.specifier) : isTransportName(use.specifier, bound.name)) ? `${item.as} re-exported from ${use.specifier}` : null;
  }
  return null;
};

/** The first statement of a file that hands on transport surface among what is asked, in the order of the text. */
const exportsTransport = (skeleton: Skeleton, selected: Selected): string | null => {
  const statements = [
    ...skeleton.uses.filter(use => use.form === 'export').map(use => ({ at: use.at, detail: use.specifier === COMMON || TRANSPORT.test(use.specifier) ? directExport(use, selected) : null })),
    ...(skeleton.lists ?? []).map(item => ({ at: item.at, detail: listedExport(skeleton, item, selected) })),
  ].sort((a, b) => a.at - b.at);
  return statements.find(item => item.detail !== null)?.detail ?? null;
};

/** The transport surface an import reaches through the re-exports of the app. */
const reexported = (tree: SideTree, first: Link): string | null => {
  const queue: { file: string; selected: Selected }[] = [{ file: first.to, selected: askedBy(first.use) }];
  const seen = new Set<string>();
  for (const current of queue) {
    const key = `${current.file}\0${current.selected === null ? '*' : [...current.selected].sort().join(',')}`;
    const skeleton = tree.files.get(current.file)?.skeleton;
    if (seen.has(key) || !skeleton) continue;
    seen.add(key);
    const detail = exportsTransport(skeleton, current.selected);
    if (detail !== null) return detail;
    for (const link of tree.from.get(current.file) ?? []) {
      const selected = link.reexport ? passedOn(link.use, current.selected) : undefined;
      if (selected !== undefined) queue.push({ file: link.to, selected });
    }
  }
  return null;
};

const reachesTransport = (tree: SideTree, first: string): boolean => [...reachedFrom(tree, [first])].some(file => isIn(tree, file, 'transport'));

export const LAYER_RULES: readonly TreeRule[] = [{
  codes: [ROLE, COMPOSITION, IMPORTS, FRAMEWORK], sides: ['be'],
  judge(judging) {
    const { tree } = judging;
    for (const file of tree.files.values()) {
      judgeApp(judging, file);
      judgeEnvironment(judging, file.rel);
      if (!isIn(tree, file.rel, 'application')) continue;
      judgeImports(judging, file);
      for (const link of tree.from.get(file.rel) ?? []) {
        const detail = reexported(tree, link);
        if (detail !== null) judging.report(FRAMEWORK, file.rel, link.at, `Feature application code imports protocol surface ${detail} through an internal re-export. Keep protocol decorators and types under transport/.`);
        if (reachesTransport(tree, link.to)) judging.report(IMPORTS, file.rel, link.at, 'Feature application code cannot depend on transport adapters or DTOs, including through a type import or barrel.');
      }
    }
  },
}];
