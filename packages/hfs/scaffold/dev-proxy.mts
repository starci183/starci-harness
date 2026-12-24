import fs from 'node:fs';
import path from 'node:path';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { render, TEMPLATES_DIR } from '../managed/index.mjs';
import { ScaffoldError } from './service.mjs';

const invalid = (file: string): never => {
  throw new ScaffoldError('HFS_ADD_PROXY', 'Invalid x-starci-dev-proxy in ' + file + '. Use distinct port variables of the ingress service and explicit API paths.');
};

/** Only declared development Compose units can own a local Caddyfile. Never follow links out of the unit. */
export function devProxyFiles(root: string): Array<{ path: string; content: string }> {
  const stacks = path.join(root, '.starcistacks');
  const manifest = path.join(stacks, 'application-stacks.yaml');
  if (!fs.existsSync(manifest)) return [];
  const units = parseYaml(fs.readFileSync(manifest, 'utf8'))?.environments ?? {};
  const files: Array<{ path: string; content: string }> = [];
  for (const unit of Object.keys(units)) {
    if (!/^dev\/[a-z][a-z0-9-]*$/u.test(unit) || !units[unit]?.composeFiles?.includes('infra/compose/compose.yaml')) continue;
    const relative = '.starcistacks/' + unit + '/infra/compose';
    const directory = path.resolve(root, relative);
    const file = path.join(directory, 'compose.yaml');
    if (!fs.existsSync(file) || fs.existsSync(path.join(directory, 'Caddyfile'))) continue;
    if (fs.realpathSync(file) !== path.resolve(fs.realpathSync(root), relative, 'compose.yaml')) invalid(relative);
    const compose = parseYaml(fs.readFileSync(file, 'utf8'));
    const ingress = compose?.services?.ingress;
    const spec = ingress?.['x-starci-dev-proxy'];
    if (spec === undefined) continue;
    const { listen, paths, apiPort, appPort } = spec ?? {};
    const ports = [apiPort, appPort];
    if (!Number.isInteger(listen) || listen < 1 || listen > 65535 || apiPort === appPort ||
      ports.some(key => typeof key !== 'string' || !/^[A-Z][A-Z0-9_]*_PORT$/u.test(key) || !Object.hasOwn(ingress.environment ?? {}, key)) ||
      !Array.isArray(paths) || !paths.length || paths.some(p => typeof p !== 'string' || !/^\/[a-zA-Z0-9_-][a-zA-Z0-9._/-]*(?:\/\*)?$/u.test(p) || p.includes('..')) ||
      !Array.isArray(ingress.configs) || !ingress.configs.some((entry: { source?: string; target?: string }) =>
        entry?.target === '/etc/caddy/Caddyfile' && entry.source && compose.configs?.[entry.source]?.file === './Caddyfile')) invalid(relative);
    const template = fs.readFileSync(path.join(TEMPLATES_DIR, 'app', 'dev-proxy', 'Caddyfile.tpl'), 'utf8');
    files.push({ path: relative + '/Caddyfile', content: render(template, { listen: String(listen), paths: paths.join(' '), apiPort, appPort }) });
  }
  return files;
}
