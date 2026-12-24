// picture-frame.mts - what `starci app brand draw` does to a picture after Codex drew it (contexts/project/brand.md PROJECT-BRAND-6). Words do not give a drawing model a margin: asked for 10 %, it leaves
// 0 to 3 %. So the margin of the brand sheet is measured in the pixels: a subject that stands too close to an edge is cut out, made to fit and set in the middle, on the picture's own ground. A copy
// in WebP under the size limit of a static follows. The image library is the app's own `sharp` (Next brings it); hfs ships none.
import { createRequire } from 'node:module';
import path from 'node:path';

/** How far a channel may stand from the ground's and still be ground: paper grain and compression, not a pale shadow's edge. */
const TOLERANCE = 12;
/** The side of the patch a corner is read from, and the band, in parts of the shorter side, over which the picture's own grain fades into the added ground. */
const PATCH = 9;
const FADE = 0.06;
const QUALITIES: readonly number[] = [90, 80, 70, 60, 50];

/** Interleaved pixels, `channels` bytes each. */
export interface Pixels { data: Uint8Array; width: number; height: number; channels: number }
export interface Box { left: number; top: number; width: number; height: number }
export type Colour = readonly [number, number, number, number];
/** What a margin asks of a picture: nothing (`kept`, and why), or the subject cut out and set again. */
export type Frame = { kept: 'wide-enough' | 'no-plain-ground' | 'empty' } | { kept: null; subject: Box; at: Box; ground: Colour };

const pixel = ({ data, width, channels }: Pixels, x: number, y: number): Colour => {
  const from = (y * width + x) * channels;
  const grey = data[from] as number;
  return channels < 3 ? [grey, grey, grey, channels === 2 ? data[from + 1] as number : 255] : [grey, data[from + 1] as number, data[from + 2] as number, channels === 4 ? data[from + 3] as number : 255];
};
/** The same ground: both clear, or every channel near. */
const near = (one: Colour, other: Colour): boolean => (one[3] <= TOLERANCE && other[3] <= TOLERANCE) || one.every((value, at) => Math.abs(value - (other[at] as number)) <= TOLERANCE);

/** The middle value of each channel: paper grain has no one colour, and a single pixel of it is a wrong one. */
const middle = (colours: readonly Colour[]): Colour => [0, 1, 2, 3].map((at) => colours.map((colour) => colour[at] as number).sort((one, other) => one - other)[colours.length >> 1] as number) as unknown as Colour;

/** The colour of the square patch in a corner. */
function corner(pixels: Pixels, right: boolean, bottom: boolean): Colour {
  const [wide, high] = [Math.min(PATCH, pixels.width), Math.min(PATCH, pixels.height)];
  const [fromX, fromY] = [right ? pixels.width - wide : 0, bottom ? pixels.height - high : 0];
  return middle(Array.from({ length: wide * high }, (_, at) => pixel(pixels, fromX + at % wide, fromY + Math.floor(at / wide))));
}

/** The ground right around a subject, which the added margin has to meet without a seam: light falls off over a picture, so its corners may be darker. */
function groundAround(pixels: Pixels, { left, top, width, height }: Box, ground: Colour): Colour {
  const rim: Colour[] = [];
  for (let x = left; x < left + width; x += 1) rim.push(pixel(pixels, x, top), pixel(pixels, x, top + height - 1));
  for (let y = top; y < top + height; y += 1) rim.push(pixel(pixels, left, y), pixel(pixels, left + width - 1, y));
  const own = rim.filter((colour) => near(ground, colour));
  return own.length > 0 ? middle(own) : ground;
}

/** Fades the ground of a cut-out (RGBA, in place) into `ground` towards its edges; the subject itself stays whole. */
export function fadeGround({ data, width, height }: Pixels, ground: Colour): void {
  const band = Math.max(1, Math.round(Math.min(width, height) * FADE));
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const edge = Math.min(x, y, width - 1 - x, height - 1 - y);
    if (edge >= band) continue;
    const at = (y * width + x) * 4;
    if ([0, 1, 2].every((channel) => Math.abs((data[at + channel] as number) - (ground[channel] as number)) <= 2 * TOLERANCE)) data[at + 3] = Math.round((data[at + 3] as number) * edge / band);
  }
}

/** The frame of a picture for a margin of `percent` of its shorter side, on each side. */
export function frameOf(pixels: Pixels, percent: number): Frame {
  const { width, height } = pixels;
  // Three corners of one colour are the ground, and the fourth may hold the subject. A scene that fills the frame has no ground to take a margin from: its corners differ.
  const corners = [corner(pixels, false, false), corner(pixels, true, false), corner(pixels, false, true), corner(pixels, true, true)];
  const ground = corners.find((one) => corners.filter((other) => near(one, other)).length >= 3);
  if (ground === undefined) return { kept: 'no-plain-ground' };
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    if (near(ground, pixel(pixels, x, y))) continue;
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    bottom = y;
  }
  if (right < 0) return { kept: 'empty' };
  const margin = Math.round(Math.min(width, height) * percent / 100);
  if (Math.min(left, top, width - 1 - right, height - 1 - bottom) >= margin) return { kept: 'wide-enough' };
  const subject = { left, top, width: right - left + 1, height: bottom - top + 1 };
  const scale = Math.min(1, (width - 2 * margin) / subject.width, (height - 2 * margin) / subject.height);
  const [wide, high] = [Math.max(1, Math.floor(subject.width * scale)), Math.max(1, Math.floor(subject.height * scale))];
  return { kept: null, subject, at: { left: Math.floor((width - wide) / 2), top: Math.floor((height - high) / 2), width: wide, height: high }, ground: ground[3] <= TOLERANCE ? [0, 0, 0, 0] : groundAround(pixels, subject, ground) };
}

// reason: sharp is the app's package, resolved at run time; hfs has no types of it to import.
export type Sharp = any;

/** The app's `sharp`, or null when it installs none. */
export function sharpOf(cwd: string): Sharp | null {
  for (const from of [path.join(cwd, 'package.json'), import.meta.url]) {
    try { return createRequire(from)('sharp'); } catch { /* not installed there, or not for this machine */ }
  }
  return null;
}

/** The picture with its margin: the bytes Codex gave when nothing had to move, and in every case why. */
export async function withMargin(sharp: Sharp, bytes: Buffer, extension: string, percent: number): Promise<{ bytes: Buffer; frame: Frame }> {
  const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
  const frame = frameOf({ data, width: info.width, height: info.height, channels: info.channels }, percent);
  if (frame.kept !== null) return { bytes, frame };
  const { subject, at, ground: [r, g, b, alpha] } = frame;
  const cut: { data: Buffer } = await sharp(bytes).extract(subject).resize(at.width, at.height).toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (alpha > 0) fadeGround({ data: cut.data, width: at.width, height: at.height, channels: 4 }, frame.ground);
  const canvas = sharp({ create: { width: info.width, height: info.height, channels: 4, background: { r, g, b, alpha: alpha / 255 } } }).composite([{ input: cut.data, raw: { width: at.width, height: at.height, channels: 4 }, left: at.left, top: at.top }]);
  return { bytes: await (extension === 'png' ? canvas.png() : extension === 'webp' ? canvas.webp({ quality: 95 }) : canvas.jpeg({ quality: 95 })).toBuffer(), frame };
}

/** A WebP copy no wider than `width` (null: as wide as it is) and at most `limit` bytes; the smallest one tried when none is. */
export async function webpUnder(sharp: Sharp, bytes: Buffer, width: number | null, limit: number): Promise<Buffer> {
  let copy: Buffer = Buffer.alloc(0);
  for (const quality of QUALITIES) {
    const picture = width === null ? sharp(bytes) : sharp(bytes).resize({ width, withoutEnlargement: true });
    copy = await picture.webp({ quality }).toBuffer();
    if (copy.length <= limit) break;
  }
  return copy;
}
