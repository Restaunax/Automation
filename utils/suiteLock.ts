/**
 * suiteLock.ts — let only ONE spec file at a time use a shared QA resource.
 *
 * Spec files run in parallel across workers (TEST_PLAN → "Parallel
 * execution"), and almost every file isolates itself with its own data. A few
 * cannot: the two Google review suites sign in as the same owner, connect the
 * same restaurant and hold the backend's one fake Google listing, so one
 * file's disconnect removes the other's reviews mid-test. Those files take a
 * named lock in beforeAll and give it back in afterAll.
 *
 * The lock is a directory (mkdir is atomic) under the OS temp folder, so it
 * works across worker processes on one machine, which is all a run is. The
 * holder touches it every minute, so a lock not touched for STALE_MS belongs
 * to a run that died and is taken over, however long a live file takes.
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const ROOT = path.join(os.tmpdir(), "restaunax-e2e-locks");
const STALE_MS = 15 * 60_000;
const BEAT_MS = 60_000;

const dirOf = (name: string) => path.join(ROOT, name.replace(/[^\w-]/g, "_"));

/** Wait for the lock (up to `timeoutMs`), then hold it. Returns the release. */
export async function acquireSuiteLock(
  name: string,
  timeoutMs = 10 * 60_000,
  beatMs = BEAT_MS
): Promise<() => void> {
  fs.mkdirSync(ROOT, { recursive: true });
  const dir = dirOf(name);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      fs.mkdirSync(dir);
      const beat = setInterval(() => {
        try {
          const now = new Date();
          fs.utimesSync(dir, now, now);
        } catch {
          // Already released.
        }
      }, beatMs);
      beat.unref();
      return () => {
        clearInterval(beat);
        fs.rmSync(dir, { recursive: true, force: true });
      };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
    try {
      if (Date.now() - fs.statSync(dir).mtimeMs > STALE_MS)
        fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Released between the two calls: try again at once.
    }
    if (Date.now() > deadline)
      throw new Error(
        `suite lock "${name}" was not released within ${timeoutMs / 1000}s`
      );
    await new Promise((r) => setTimeout(r, 1_000));
  }
}
