// build-args.mts - `starci app stack build-args --image <name>`: the public build values of one published image (its `image` name, else its app) (literal values plus the declared keys
// of a sealed member). They are public by design (the browser receives them), so they are printed as KEY=VALUE; `data` carries key names only.
// In GitHub Actions each sealed value is masked first and the lines are appended to $GITHUB_OUTPUT as a multi-line `args` output.
// An image that declares `runtimePublicEnv: true` prints no NEXT_PUBLIC_* key: those reach the service at runtime (render.mts), so one image serves every environment.
import fs from 'node:fs';
import type { BuildArgsBlock, BuildArgsSealed, DeployConfig } from './config.mjs';
import type { StackContext } from './context.mjs';
import { refusal } from './errors.mjs';
import type { ActionResult } from './remote.mjs';
import { openMember } from './sealed.mjs';
import { buildTimeArgs, imageNameOf } from '../runtime/scripts/hfs/stack/stack-deploy-config.mjs';

const OUTPUT_DELIMITER = 'BUILD_ARGS_OUTPUT_END';
const ONE_LINE = /^[^\r\n]+$/u;

function imageOf(config: DeployConfig, image: string | undefined): { service: string; buildArgs: BuildArgsBlock } {
  // `stacks-deploy-config-invalid` holds that the services publishing one name build it the same way, so the first one speaks for all.
  const found = Object.entries(config.images).find(([, entry]) => imageNameOf(entry) === image);
  if (!found) throw refusal('STACK_IMAGE_UNKNOWN', `no image of the deploy block is published as ${image} (an entry's image, else its app)`);
  return { service: found[0], buildArgs: buildTimeArgs(found[1]) };
}

function checkedValue(key: string, value: unknown): string {
  if (typeof value !== 'string' || !ONE_LINE.test(value)) throw refusal('STACK_BUILD_ARG_INVALID', `${key} must be present and one line`);
  return value;
}

function sealedValues(ctx: StackContext, config: DeployConfig, sealed: BuildArgsSealed | null): Record<string, string> {
  if (sealed === null) return {};
  const map = openMember(ctx, config, sealed.member);
  return Object.fromEntries(sealed.keys.map((key) => [key, checkedValue(key, map[key])]));
}

function publish(ctx: StackContext, sealed: Record<string, string>, lines: string[]): string[] {
  if (ctx.env.GITHUB_ACTIONS !== 'true') return [];
  if (ctx.env.GITHUB_OUTPUT) fs.appendFileSync(ctx.env.GITHUB_OUTPUT, `args<<${OUTPUT_DELIMITER}\n${lines.join('\n')}\n${OUTPUT_DELIMITER}\n`);
  return Object.values(sealed).map((value) => `::add-mask::${value}`);
}

/** The build values of the image published as `options.image`. */
export async function buildArgs(ctx: StackContext, config: DeployConfig, options: { image: string | undefined }): Promise<ActionResult> {
  const { service, buildArgs: declared } = imageOf(config, options.image);
  const literal = Object.fromEntries(Object.entries(declared.values).map(([key, value]) => [key, checkedValue(key, value)]));
  const sealed = sealedValues(ctx, config, declared.sealed);
  const pairs = Object.entries({ ...literal, ...sealed }).map(([key, value]) => `${key}=${value}`);
  const masks = publish(ctx, sealed, pairs);
  return { ok: true, lines: [...masks, ...pairs], data: { image: options.image, service, keys: Object.keys({ ...literal, ...sealed }) } };
}
