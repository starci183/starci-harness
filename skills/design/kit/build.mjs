// build.mjs - the assembler of the design canvas (skills/design, contexts/app/brand.md). Run it from the app's
// .starcistacks/canvas/: it joins HeroUI's variables, the Grammar's theme, tokens.css, canvas.css and every pages/<NN>-<slug>.html in NN order into <app>-design.html,
// with an index of the screens. It refuses a fragment that holds a <script> or a section without id, data-pid and data-title, and an app whose
// Grammar is not installed (exit 1, naming the file).
// usage: node <harness>/skills/design/kit/build.mjs <app> "<Title>"
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const [app, title = 'Design'] = process.argv.slice(2);
if (!app) {
  console.error('usage: node build.mjs <app> "<Title>" (run in the app\'s .starcistacks/canvas/)');
  process.exit(2);
}
const files = fs.readdirSync('pages').filter((name) => name.endsWith('.html')).sort();
const problems = [];
const sections = [];
const fragments = files.map((name) => {
  const html = fs.readFileSync(path.join('pages', name), 'utf8');
  if (/<script\b/iu.test(html)) problems.push(`pages/${name} holds a <script>`);
  for (const [tag] of html.matchAll(/<section\b[^>]*class="page"[^>]*>/gu)) {
    const attr = (key) => new RegExp(`\\s${key}="([^"]+)"`, 'u').exec(tag)?.[1];
    const [id, pid, screen] = [attr('id'), attr('data-pid'), attr('data-title')];
    if (!id || !pid || !screen) problems.push(`pages/${name}: a section lacks id, data-pid or data-title: ${tag}`);
    else sections.push({ id, pid, screen });
  }
  return html;
});

// A brand file sets only what differs from the theme, so tokens.css alone leaves the neutrals undefined. They are HeroUI's variables, read from the app's
// own install of @heroui/styles, then what the Grammar theme the app imports sets over them. The canvas is always light, whatever its viewer sets, so the
// rules for the dark mode stay out.
const APP = path.resolve('../..');
const read = new Set();
const theme = [];
const HEROUI = '@heroui/styles/themes/default/variables.css';
const lightOf = (sheet) => sheet.replace(/([^{};]*)\{[^{}]*\}/gu, (rule, selectors) => (selectors.split(',').every((one) => /\.dark\b|\[data-theme="?dark"?\]/u.test(one)) ? '' : rule));
const bare = (file) => fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//gu, '');
const readTheme = (file, followed) => {
  if (read.has(file)) return;
  read.add(file);
  const sheet = bare(file);
  for (const [, name] of sheet.matchAll(/@import\s+["']([^"']+)["']/gu)) {
    if (!name.startsWith(followed)) continue;
    let target;
    try { target = createRequire(file).resolve(name); } catch {
      problems.push(`${path.relative(APP, file).replaceAll('\\', '/')} imports ${name}, which is not there: install the app (npm ci at its root)`);
      continue;
    }
    readTheme(target, '.');
  }
  if (!sheet.includes('@layer starci-grammar-theme {')) return;
  if (path.basename(file) === 'theme.css' && !read.has(HEROUI)) {
    read.add(HEROUI);
    try { theme.unshift(lightOf(bare(createRequire(file).resolve(HEROUI)))); } catch {
      problems.push(`${HEROUI} is not there: install the app (npm ci at its root)`);
    }
  }
  theme.push(lightOf(sheet));
};
const webApps = path.join(APP, 'fe/apps');
for (const name of fs.existsSync(webApps) ? fs.readdirSync(webApps).sort() : []) {
  const sheet = path.join(webApps, name, 'src/app/globals.css');
  if (fs.existsSync(sheet)) readTheme(sheet, '@starci/grammar/');
}
if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
const css = [...theme, fs.readFileSync('tokens.css', 'utf8'), fs.readFileSync('canvas.css', 'utf8')].join('\n');
const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>${css}
:root{color-scheme:light}html,body{margin:0;background:#fff;font-family:Inter,system-ui,sans-serif}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){color-scheme:light}}:root[data-theme="dark"]{color-scheme:light}
</style></head><body><nav class="index">${sections.map(({ id, screen }) => `<a href="#${id}">${screen}</a>`).join('')}</nav><main class="board">${fragments.join('\n')}</main></body></html>`;
const out = `${app}-design.html`;
fs.writeFileSync(out, html);
console.log(out, fs.statSync(out).size, 'bytes,', sections.length, 'screens from', files.length, 'pages');
