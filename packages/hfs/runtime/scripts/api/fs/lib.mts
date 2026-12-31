// scripts/api/fs/lib.mts — what the fs call files beside it share: the error codes Windows returns while another
// process holds a path open, and the verified unlink of one link. The call files (safe-remove.mts, remove-links-under.mjs,
// zip-write.mjs, ...) each name one filesystem use.
import fs from 'node:fs';

/** The `code` of a caught value (a Node system error carries one), or undefined. */
export const errorCode = (error: unknown): string | undefined => {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' ? code : undefined;
};

/** The rename and unlink errors Windows returns while another process holds the target open: retried, never final. */
export const FS_BUSY: readonly string[] = Object.freeze(['EPERM', 'EBUSY', 'EACCES']);

/** Remove a link itself, never its target. True when nothing is left at `p`. */
export function unlinkOnly(p: string): boolean {
  try { fs.lstatSync(p); } catch (error) { return errorCode(error) === 'ENOENT'; }
  try { fs.unlinkSync(p); } catch { try { fs.rmdirSync(p); } catch { /* verified below */ } }
  try { fs.lstatSync(p); return false; } catch (error) { return errorCode(error) === 'ENOENT'; }
}
