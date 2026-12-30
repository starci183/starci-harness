// gallery-site.mts - an app that asked for the gallery site: the config it writes by hand (no template renders it) and its managed package.json as the check shows it.
import fs from 'node:fs';
import path from 'node:path';
import { bundledPresets, renderRepo } from '../../managed/index.mjs';
import { writeTargets } from '../../scaffold/write-targets.mjs';
import { specPins } from './spec-pins.mjs';

const CONFIG = 'import { defineGallery } from "@starci/gallery";\n\nexport default defineGallery({ title: "demo", locale: "vi" });\n';

/** Writes the site fe/gallery/ of the app at `root`, at the pins of the specs, or at those the command itself carries (`bundled`). */
export async function addGallerySite(root: string, pins: 'spec' | 'bundled' = 'spec'): Promise<void> {
  fs.mkdirSync(path.join(root, 'fe', 'gallery'), { recursive: true });
  fs.writeFileSync(path.join(root, 'fe', 'gallery', 'gallery.config.ts'), CONFIG);
  const { targets } = await renderRepo(root, { presets: bundledPresets(), ...(pins === 'spec' ? { pins: specPins() } : {}) });
  writeTargets(root, targets.filter((target) => target.path === 'fe/gallery/package.json'));
}
