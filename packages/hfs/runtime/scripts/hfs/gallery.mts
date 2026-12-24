// gallery.mts - the screenshot gallery every app carries (R395, contexts/media/gallery/app.yaml and contexts/media/gallery/explain-regions.yaml): the parameters the rule, the sync
// templates and the dev stack read from `ruleParams.gallery` of the slot manifest, and the one place the gallery port is derived from the project
// base port (`environments.<env>/<stack>.local.basePort`, stack-base-port.mts): base + `portOffset`. Pure functions; nothing here touches the disk.
import { isPlainObject as plain } from '../../engine/plain-object.mjs';
import { loadSlotManifest } from './slots.mjs';
import { GALLERY_ROUTE } from './stack-local-config.mjs';
import { declaredUnits, ENVIRONMENT_LEVELS, levelOf } from '../lib/stack-units.mjs';

/** The `ruleParams.gallery` block of the slot manifest. */
export interface GalleryParams {
  /** The folder of the gallery app at the app root. */
  dir: string;
  /** The package script that serves it. */
  devScript: string;
  /** The gallery port is the project base port plus this. */
  portOffset: number;
  /** The exact Vite version the managed package.json pins. */
  vite: string;
  /** The folder of the pages (shots and explain.md per page), app-root relative. */
  pages: string;
  /** The gitignore pattern, relative to the gallery folder, that keeps the PNGs out of git. */
  ignoredShots: string;
}

type Manifest = { ruleParams?: Record<string, unknown> };

/** The gallery parameters of the manifest (the bundled one by default). */
export function galleryParams(manifest: Manifest = loadSlotManifest() as Manifest): GalleryParams {
  const block = manifest.ruleParams?.['gallery'];
  if (!plain(block)) throw new Error('the slot manifest has no ruleParams.gallery');
  return block as unknown as GalleryParams;
}

/** The port the gallery of an app serves on, or null when the app declares no base port. */
export const galleryPort = (basePort: number | null | undefined, params: GalleryParams): number | null =>
  typeof basePort === 'number' && Number.isInteger(basePort) ? basePort + params.portOffset : null;

/** The `local.basePort` of a parsed stack declaration: the first docker-compose unit's that declares one, the dev units first (then staging, prod; declared order within a level); null when none. */
export function declaredBasePort(doc: unknown): number | null {
  const environments = plain(doc) && plain((doc as Record<string, unknown>)['environments']) ? (doc as { environments: Record<string, unknown> }).environments : {};
  const units = declaredUnits(doc);
  const order = ENVIRONMENT_LEVELS.flatMap((level) => units.filter((unit) => levelOf(unit) === level));
  for (const name of order) {
    const spec = environments[name];
    if (!plain(spec) || (spec as Record<string, unknown>)['runtime'] !== 'docker-compose') continue;
    const local = (spec as Record<string, unknown>)['local'];
    const base = plain(local) ? (local as Record<string, unknown>)['basePort'] : undefined;
    if (Number.isInteger(base)) return base as number;
  }
  return null;
}

/** The public hosts the dev tunnel declares for the gallery (`local.tunnel.routes[]` named `gallery`) in the environments `declaredBasePort` reads, sorted, without duplicates; empty when none. */
export function declaredGalleryHosts(doc: unknown): string[] {
  const environments = plain(doc) && plain((doc as Record<string, unknown>)['environments']) ? (doc as { environments: Record<string, unknown> }).environments : {};
  const hosts = new Set<string>();
  for (const unit of declaredUnits(doc)) {
    const spec = environments[unit];
    if (!plain(spec) || (spec as Record<string, unknown>)['runtime'] !== 'docker-compose') continue;
    const local = (spec as Record<string, unknown>)['local'];
    const tunnel = plain(local) ? (local as Record<string, unknown>)['tunnel'] : undefined;
    const routes = plain(tunnel) && Array.isArray((tunnel as Record<string, unknown>)['routes']) ? ((tunnel as Record<string, unknown>)['routes'] as unknown[]) : [];
    for (const route of routes) if (plain(route) && (route as Record<string, unknown>)['name'] === GALLERY_ROUTE && typeof (route as Record<string, unknown>)['host'] === 'string') hosts.add((route as Record<string, unknown>)['host'] as string);
  }
  return [...hosts].sort();
}

/** The JSON array literal of `server.allowedHosts` the managed vite.config.js carries: the declared gallery hosts, `[]` when none (Vite always admits localhost and addresses). */
export const galleryAllowedHosts = (hosts: readonly string[]): string => JSON.stringify([...hosts]);

/** The words the managed files carry: the document title and the README. The gallery app's own words (search box, tabs, status names) live in @starci/gallery, which reads the same locale from vite.config.js. */
export interface GalleryLabels {
  /** The document title, with `{project}`. */
  title: string;
  /** The README body, with `{project}` and `{port}`. */
  readme: readonly string[];
}

/** The language of the managed gallery files by locale; `en` is the fallback of every locale this table does not hold. The explain.md field names (`Vì sao`, `Luật`, `Grammar`) are the owner's and stay as written in both. */
export const GALLERY_LABELS: Readonly<Record<string, GalleryLabels>> = Object.freeze({
  en: {
    title: '{project} gallery',
    readme: [
      'One folder per screen: its shots at each width and the explanation of every region (contexts/media/gallery/app.yaml, contexts/media/gallery/explain-regions.yaml). The gallery app is a thin config over @starci/gallery: vite.config.js is the whole of it.',
      '',
      '- `shapes/<kind>s/<Name>/` is one block, page, layout or overlay: its shape.yaml holds the parts, the shapes and the review (contexts/media/shape/record.yaml, contexts/media/shape/review-record.yaml), beside its pictures; the samples are in the folder data. The lines below about screens hold only while the gallery still has some.',
      '- `pages/<area>/<screen>/` is one screen (one agent, one state). It holds only the shots `<width>.png` (1440 and 390), the explanation file explain.md and the optional links.json, nothing else. A state or an agent variant is its own folder (`<screen>-empty`, `<screen>-loading`, `<screen>-error`); before and after comparisons belong in fix reports.',
      '- explain.md has a front matter (`title`, `route`, `area`) and one `## <region name>` per region, each with the lines `Vì sao:`, `Luật:` (the path of a truth in contexts/ or the name of a decision file) and `Grammar:`. A region that cannot be explained with a law and a Grammar reference is a bug: fix it before reporting; CHƯA RÕ or SAI is a warning locally and an error in `starci app check --env prod`.',
      '- links.json lists hotspots of the screen, `{ "to": "<area>/<screen>", "x", "y", "w", "h" }` (fractions of the shot); flows.json names ordered screen ids, `{ "<flow name>": ["<area>/<screen>"] }`. The Flow map view draws them.',
      '- The design canvas (the canvas folder of .starcistacks, contexts/media/canvas/gallery-view.yaml) gives each screen its approved frame beside the real shot and its status dot (design.json): matches green, built but differs amber, stale red, not built grey.',
      '- `npm install && npm run dev` serves it on http://localhost:{port} (the app base port + 50); `starci app stack up --env dev` starts it with the app. New files appear on reload. The gallery shows only the screens that have an explain.md or a design entry; `starci app check` fails on the others.',
      '- The PNGs are git-ignored; explain.md, links.json, flows.json and vite.config.js are source, the config managed by its template.',
    ],
  },
  vi: {
    title: 'Thư viện ảnh {project}',
    readme: [
      'Mỗi màn hình một thư mục: ảnh ở từng độ rộng và lời giải thích của mọi vùng (contexts/media/gallery/app.yaml, contexts/media/gallery/explain-regions.yaml). Ứng dụng thư viện là một cấu hình mỏng trên @starci/gallery: vite.config.js là toàn bộ.',
      '',
      '- `shapes/<kind>s/<Name>/` là một khối, trang, khung hoặc lớp phủ: shape.yaml ghi các phần, các shape và phần duyệt (contexts/media/shape/record.yaml, contexts/media/shape/review-record.yaml), bên cạnh là ảnh; dữ liệu mẫu nằm ở thư mục data. Các dòng dưới về màn hình chỉ còn dùng khi thư viện còn màn hình.',
      '- `pages/<area>/<screen>/` là một màn hình (một agent, một trạng thái). Thư mục chỉ chứa các ảnh `<width>.png` (1440 và 390), tệp giải thích explain.md và links.json tùy chọn, không gì khác. Bản trạng thái hoặc bản của agent khác là thư mục riêng (`<screen>-empty`, `<screen>-loading`, `<screen>-error`); so sánh trước/sau nằm trong báo cáo sửa.',
      '- explain.md có front matter (`title`, `route`, `area`) và mỗi vùng một mục `## <tên vùng>` với các dòng `Vì sao:`, `Luật:` (đường dẫn của một luật trong contexts/ hoặc tên tệp quyết định) và `Grammar:`. Vùng không giải thích được bằng một luật và một tham chiếu Grammar là lỗi: sửa trước khi báo cáo; CHƯA RÕ hoặc SAI là cảnh báo khi chạy local và là lỗi ở `starci app check --env prod`.',
      '- links.json liệt kê các vùng bấm của màn hình, `{ "to": "<area>/<screen>", "x", "y", "w", "h" }` (tỉ lệ của ảnh); flows.json đặt tên các luồng gồm mã màn hình có thứ tự, `{ "<tên luồng>": ["<area>/<screen>"] }`. Chế độ Bản đồ luồng vẽ chúng.',
      '- Canvas thiết kế (thư mục canvas của .starcistacks, contexts/media/canvas/gallery-view.yaml) cho mỗi màn khung đã duyệt cạnh ảnh thật và chấm trạng thái (design.json): khớp xanh lá, đã code còn lệch vàng, ảnh cũ đỏ, chưa code xám.',
      '- `npm install && npm run dev` chạy thư viện tại http://localhost:{port} (cổng gốc của app + 50); `starci app stack up --env dev` khởi động cùng app. Tệp mới hiện sau khi tải lại. Thư viện chỉ hiện màn hình có explain.md hoặc có mục trong design; `starci app check` fail ở các màn hình còn lại.',
      '- Các tệp PNG bị git bỏ qua; explain.md, links.json, flows.json và vite.config.js là mã nguồn, cấu hình do template quản lý.',
    ],
  },
});

/** The supported gallery language for a declared default locale (`vi-VN` reads as `vi`); `en` when the locale is undeclared or not in the table. */
export function galleryLocale(declared: string | null | undefined): string {
  const primary = (declared ?? '').trim().toLowerCase().split(/[-_]/u)[0] ?? '';
  return Object.hasOwn(GALLERY_LABELS, primary) ? primary : 'en';
}

/** The managed gallery's template variables for a default locale: the language (also the `locale` of vite.config.js), the document title and the README body. */
export function galleryTexts(declared: string | null | undefined, project: string, port: number | string): Record<string, string> {
  const lang = galleryLocale(declared);
  const labels = GALLERY_LABELS[lang] as GalleryLabels;
  const fill = (text: string): string => text.replaceAll('{project}', project).replaceAll('{port}', String(port));
  const { readme, title } = labels;
  return {
    galleryLang: lang,
    galleryTitle: fill(title),
    galleryReadme: readme.map(fill).join('\n'),
  };
}

const DEFAULT_LOCALE_DECLARATION = /\bDEFAULT_LOCALE\b[^=\n]*=\s*["']([A-Za-z]{2,3}(?:[-_][A-Za-z0-9]+)?)["']/u;
const DEFAULT_LOCALE_OPTION = /\bdefaultLocale\s*:\s*["']([A-Za-z]{2,3}(?:[-_][A-Za-z0-9]+)?)["']/u;

/**
 * The default locale an app declares in its i18n routing source (`export const DEFAULT_LOCALE = "vi"`, or a literal `defaultLocale:` of `defineI18n`),
 * or null when the text declares none. The routing file is the app's one declaration of its languages (contexts/code/fe/i18n/stack-owner.yaml); hfs.json holds none.
 */
export function declaredDefaultLocale(routingText: string | null | undefined): string | null {
  if (routingText === null || routingText === undefined) return null;
  return DEFAULT_LOCALE_DECLARATION.exec(routingText)?.[1] ?? DEFAULT_LOCALE_OPTION.exec(routingText)?.[1] ?? null;
}
