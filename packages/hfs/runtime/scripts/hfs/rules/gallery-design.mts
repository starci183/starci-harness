// gallery-design.mts - `app-gallery-invalid`, the drawings made earlier (contexts/media/canvas/manifest.yaml): `.starcistacks/canvas/design.json` records, per gallery screen id
// `<area>/<screen>`, how far its design has come (drafted, approved, built, matched against the frame). Nothing new is drawn on the canvas, and no page, shot or critique is owed.
//   HFS_APP_GALLERY_DESIGN_MANIFEST      the manifest is not JSON or not its shape (an error).
import { isPlainObject as plain } from '../../../engine/plain-object.mjs';
import { found, readText } from './read.mjs';

/** The lifecycle of one page's design, in order. */
export const DESIGN_STATUSES = ['drafted', 'approved', 'built', 'matches'] as const;
export type DesignStatus = (typeof DESIGN_STATUSES)[number];
/** The widths the design draws and the shots it records; the gallery has no other width. */
export const DESIGN_WIDTHS = ['1440', '390'] as const;
/** The manifest, app-root relative: the canvas of the drawings made earlier lives in the app's .starcistacks/canvas/ (slot app.starcistacks.canvas). */
export const DESIGN_FILE = '.starcistacks/canvas/design.json';

export interface DesignPage {
  status: DesignStatus;
  approvedAt?: string;
  matchedAt?: string;
  board: string;
  shots?: Partial<Record<(typeof DESIGN_WIDTHS)[number], string>>;
  /** Approved (or drafted) but not buildable yet, e.g. it waits on data or an API, with the reason (contexts/media/canvas/pending.yaml). */
  pending?: { reason: string };
}
export interface DesignManifest {
  areas: string[];
  pages: Record<string, DesignPage>;
}

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const SHA256 = /^[0-9a-f]{64}$/u;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/u;
const PAGE_KEYS = new Set(['status', 'approvedAt', 'matchedAt', 'board', 'shots', 'pending']);
/** True from `approved` on: the page's frames are settled (an `approvedAt` is then recorded). */
export const isApproved = (status: DesignStatus): boolean => DESIGN_STATUSES.indexOf(status) >= DESIGN_STATUSES.indexOf('approved');

/** The problems of one page entry. */
function pageProblems(id: string, value: unknown, areas: ReadonlySet<string>): string[] {
  const [area = '', screen = '', ...rest] = id.split('/');
  const problems: string[] = [];
  if (rest.length > 0 || !KEBAB.test(area) || !KEBAB.test(screen)) problems.push(`the page id "${id}" is not "<area>/<screen>" in kebab case`);
  else if (!areas.has(area)) problems.push(`the page "${id}" is in the area "${area}", which "areas" does not list`);
  if (!plain(value)) return [...problems, `the page "${id}" is not an object`];
  const page = value as Record<string, unknown>;
  const unknown = Object.keys(page).filter((key) => !PAGE_KEYS.has(key));
  if (unknown.length > 0) problems.push(`the page "${id}" has the unknown key${unknown.length === 1 ? '' : 's'} ${unknown.map((key) => `"${key}"`).join(', ')}`);
  const status = page['status'];
  if (typeof status !== 'string' || !(DESIGN_STATUSES as readonly string[]).includes(status)) problems.push(`the page "${id}" has the status ${JSON.stringify(status)}, not one of ${DESIGN_STATUSES.join(', ')}`);
  const approvedAt = page['approvedAt'];
  const approved = typeof status === 'string' && (DESIGN_STATUSES as readonly string[]).includes(status) && isApproved(status as DesignStatus);
  if (approved && (typeof approvedAt !== 'string' || !ISO.test(approvedAt) || Number.isNaN(Date.parse(approvedAt)))) problems.push(`the page "${id}" is ${status} without an ISO "approvedAt" timestamp with its zone (e.g. 2026-11-17T09:30:00+07:00; a bare date such as 2026-11-17 is refused)`);
  const matchedAt = page['matchedAt'];
  if (matchedAt !== undefined && (status !== 'matches' || typeof matchedAt !== 'string' || !ISO.test(matchedAt) || Number.isNaN(Date.parse(matchedAt)))) problems.push(`the page "${id}" carries "matchedAt" ${JSON.stringify(matchedAt)}: only a matches page has it, as an ISO timestamp with its zone, set by the reviewer when the final critique is done`);
  if (!approved && approvedAt !== undefined) problems.push(`the page "${id}" is ${String(status)} and carries "approvedAt": only an approved page has it, a redraw drops it`);
  if (typeof page['board'] !== 'string' || !/^https:\/\/\S+$/u.test(page['board'])) problems.push(`the page "${id}" has no "board" (the https link of the published board)`);
  const pending = page['pending'];
  if (pending !== undefined) {
    if (!plain(pending) || Object.keys(pending).some((key) => key !== 'reason')) problems.push(`the page "${id}" has a "pending" that is not exactly { "reason": "<why it cannot be built yet>" }`);
    else if (typeof pending['reason'] !== 'string' || pending['reason'].trim() === '') problems.push(`the page "${id}" is pending with no reason: say what it waits on (data, an API)`);
    if (status === 'built' || status === 'matches') problems.push(`the page "${id}" is ${String(status)} and still pending: a built page is not pending, drop "pending"`);
  }
  const shots = page['shots'];
  if (shots !== undefined) {
    if (!plain(shots)) problems.push(`the page "${id}" has a "shots" that is not an object`);
    else for (const [width, sha] of Object.entries(shots as Record<string, unknown>)) {
      if (!(DESIGN_WIDTHS as readonly string[]).includes(width)) problems.push(`the page "${id}" records a shot of width "${width}": the design records ${DESIGN_WIDTHS.join(' and ')} only`);
      else if (typeof sha !== 'string' || !SHA256.test(sha)) problems.push(`the page "${id}" records the ${width} shot as ${JSON.stringify(sha)}, not a lowercase sha256`);
    }
  }
  return problems;
}

/** The manifest of a text, or the problems that make it invalid. */
export function parseDesign(text: string): { manifest: DesignManifest | null; problems: string[] } {
  let value: unknown;
  try { value = JSON.parse(text); } catch { return { manifest: null, problems: ['is not JSON'] }; }
  if (!plain(value)) return { manifest: null, problems: ['is not an object { "areas": [...], "pages": { "<area>/<screen>": {...} } }'] };
  const doc = value as Record<string, unknown>;
  const problems: string[] = [];
  const unknown = Object.keys(doc).filter((key) => key !== 'areas' && key !== 'pages');
  if (unknown.length > 0) problems.push(`has the unknown key${unknown.length === 1 ? '' : 's'} ${unknown.map((key) => `"${key}"`).join(', ')}`);
  const areas = Array.isArray(doc['areas']) ? (doc['areas'] as unknown[]) : null;
  if (areas === null) problems.push('has no "areas" list');
  else if (areas.some((area) => typeof area !== 'string' || !KEBAB.test(area))) problems.push('lists an area that is not a kebab-case name');
  if (!plain(doc['pages'])) problems.push('has no "pages" object');
  if (problems.length > 0) return { manifest: null, problems };
  const listed = new Set(areas as string[]);
  const pages = doc['pages'] as Record<string, unknown>;
  for (const [id, page] of Object.entries(pages)) problems.push(...pageProblems(id, page, listed));
  return problems.length > 0 ? { manifest: null, problems } : { manifest: { areas: areas as string[], pages: pages as Record<string, DesignPage> }, problems: [] };
}

/** Findings of the design manifest (contexts/media/canvas/severity.yaml); none when the app keeps no `.starcistacks/canvas/design.json`. */
export function designFindings(repoRoot: string) {
  const file = DESIGN_FILE;
  const text = readText(repoRoot, file);
  if (text === null) return [];
  const { manifest, problems } = parseDesign(text);
  if (manifest !== null) return [];
  return [found('HFS_APP_GALLERY_DESIGN_MANIFEST', file, `${file} ${problems.slice(0, 6).join('; ')}${problems.length > 6 ? `; and ${problems.length - 6} more` : ''} (contexts/media/canvas/severity.yaml)`)];
}
