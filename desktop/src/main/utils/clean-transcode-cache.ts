import { readdir, rm, stat } from "fs/promises";
import path from "path";

const MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000;

/**
 * Deletes the converted video of episodes watched days ago.
 *
 * Every episode leaves hundreds of megabytes in the temporary folder, and Windows
 * does not empty that folder by itself. Recent ones stay, because reopening an
 * episode reuses them. `versionDir` is the folder this version of the app writes to;
 * its siblings belong to versions that can no longer read them.
 */
export async function cleanTranscodeCache(versionDir: string): Promise<void> {
  const cacheRoot = path.dirname(versionDir);
  const removeWhere = async (
    dir: string,
    isStale: (fullPath: string) => boolean | Promise<boolean>
  ) => {
    for (const name of await readdir(dir).catch((): string[] => [])) {
      const fullPath = path.join(dir, name);
      try {
        if (await isStale(fullPath)) await rm(fullPath, { recursive: true, force: true });
      } catch {
        // In use or already gone; the next start tries again.
      }
    }
  };
  await removeWhere(cacheRoot, (fullPath) => fullPath !== versionDir);
  await removeWhere(
    versionDir,
    async (fullPath) => Date.now() - (await stat(fullPath)).mtimeMs > MAX_AGE_MS
  );
}
