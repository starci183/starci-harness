// gallery.mts - `app-gallery-invalid`: what an app wrote for its gallery is true to itself (contexts/app/brand.md). No gallery or record is ever owed by this pass:
// the shape records are judged in gallery-shapes.mts, the parts a changed record loses in gallery-coupling.mts.
import { galleryParams } from '../../gallery/gallery.mjs';
import { shapeFindings } from './gallery-shapes.mjs';
import type { Parsed, Repo } from '../rule-types.mjs';

/** Findings of `app-gallery-invalid` at the app root. */
export function appGalleryFindings({ repoRoot, repo, isRoot, manifest }: { repoRoot: string; repo: Repo; isRoot: boolean; all?: string[]; inScope?: (file: string) => boolean; manifest?: Parsed }) {
  return repo?.kind !== 'app' || isRoot === false ? [] : shapeFindings(repoRoot, galleryParams(manifest));
}
