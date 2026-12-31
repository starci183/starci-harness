// `be-cli-client`, server delivery. APP CHECK reads sources only. The image build verifies the actual archive before it is copied into the runtime.
import { readFileSync } from 'node:fs';
import { parseDockerfile, words } from '../../../lib/dockerfile.mjs';
import { NAME, PACKAGE_NAME } from '../../slot/manifest-shape.mjs';
import { readText } from '../read.mjs';
import type { Parsed } from '../rule-types.mjs';

interface Problem { path: string; message: string }

/** The one reviewed packer. Never run a repository script to check the source tree. */
function packer(app: Parsed): string {
  return readFileSync(new URL('../../../../../templates/app/pack-client.mts', import.meta.url), 'utf8')
    .replaceAll('{{client}}', app.name).replaceAll('{{bin}}', app.bin).replaceAll('{{package}}', app.package)
    .replaceAll('\r\n', '\n');
}

/** The pack step must consume this checkout and the final stage must take the verified directory from that very build. */
function imageProblem(source: string, client: string): string | null {
  const { stages } = parseDockerfile(source);
  const build = stages.find(stage => stage.name === 'build');
  const last = stages.at(-1);
  const script = `scripts/pack-${client}.mts`;
  const copy = `be/apps/${client}`;
  const run = `node ${script}`;
  const download = `be/${client}-download`;
  const transfer = `--from=build /app/${download} ${download}`;
  const step = build?.instructions.find(i => i.keyword === 'RUN' && i.text === run);
  if (!build || !step || !last || build === last) return `the build stage needs RUN ${run} before a separate runtime stage`;
  const inputs = build.instructions.filter(i => i.keyword === 'COPY' && i.line < step.line);
  if (!inputs.some(i => i.text === `${copy} ${copy}`)) return `before packing, COPY ${copy} ${copy}`;
  const scripts = inputs.map(i => words(i.text)).filter(parts => parts.at(-1) === 'scripts/').flat();
  const compile = `scripts/build-${client}.mts`;
  if (!scripts.includes(script) || !scripts.includes(compile)) return `before packing, COPY ${compile} ${script} scripts/`;
  if (!last.instructions.some(i => i.keyword === 'COPY' && i.text === transfer)) return `the final stage needs COPY ${transfer}`;
  return null;
}

/** Only the selected HTTP server can attest delivery of the client's package. */
export function archiveProblems(app: Parsed, apps: Parsed[], files: ReadonlySet<string>, root: string | undefined): Problem[] {
  if (app.kind !== 'client-cli' || app.bundle !== undefined ||
      ![app.name, app.bin, app.archiveServer].every(part => typeof part === 'string' && NAME.test(part)) ||
      typeof app.package !== 'string' || app.package.length > 214 || !PACKAGE_NAME.test(app.package)) {
    return [{ path: 'hfs.json', message: 'archiveServer needs a client-cli with valid name, bin, package and server names and no bundle' }];
  }
  const server = apps.find(entry => entry.name === app.archiveServer);
  if (!server || !(server.kind === 'api' || (server.kind === 'server' && server.transports?.includes('http')))) {
    return [{ path: 'hfs.json', message: `${app.name}.archiveServer must name a declared api or server with http transport` }];
  }
  const result: Problem[] = [];
  const pack = `scripts/pack-${app.name}.mts`;
  const expected = packer(app);
  if (!files.has(pack) || (root !== undefined && readText(root, pack)?.replaceAll('\r\n', '\n') !== expected)) {
    result.push({ path: pack, message: `track the version and checksum verifier at ${pack} with exactly this content:\n${expected}` });
  }
  const build = `scripts/build-${app.name}.mts`;
  if (!files.has(build) || (root !== undefined && !readText(root, build)?.trim())) result.push({ path: build, message: `track ${build} to compile the client entry before packing` });
  const image = `be/apps/${server.name}/Dockerfile`;
  if (!files.has(image)) result.push({ path: image, message: `track ${image} to build and deliver the client archive` });
  else if (root !== undefined) {
    const message = imageProblem(readText(root, image) ?? '', app.name);
    if (message) result.push({ path: image, message: `${image}: ${message}` });
  }
  return result;
}
