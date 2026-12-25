/**
 * sharedSwitch.ts — change an on/off setting that the WHOLE environment
 * shares, without leaving it changed or surprising another spec.
 *
 *  - One holder at a time (suiteLock): a second file waits its turn.
 *  - The value it had is read before the first change and put back on release;
 *    call `release` from afterAll, which Playwright runs after a failure or a
 *    timeout too.
 *  - That value is also written to a file before the first change. If a run is
 *    killed before it restores, the next holder on the same machine finds the
 *    file and puts back THAT value, not the one the dead run left behind.
 *
 * Limit: lock and file are on one machine. A CI run and a run from a laptop
 * against the same environment do not see each other.
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { acquireSuiteLock } from "./suiteLock";

export interface HeldSwitch {
  set(on: boolean): Promise<void>;
  /** Put the earlier value back and let the next file in. Safe to call twice. */
  release(): Promise<void>;
}

export const earlierValueFile = (name: string): string =>
  path.join(os.tmpdir(), `restaunax-e2e-switch-${name}.json`);

export async function holdSharedSwitch(opts: {
  /** Letters, digits, `-` and `_` only. */
  name: string;
  read: () => Promise<boolean>;
  write: (on: boolean) => Promise<void>;
  waitMs: number;
}): Promise<HeldSwitch> {
  const unlock = await acquireSuiteLock(opts.name, opts.waitMs);
  const file = earlierValueFile(opts.name);
  try {
    const earlier = fs.existsSync(file)
      ? (JSON.parse(fs.readFileSync(file, "utf8")) as { on: boolean }).on
      : await opts.read();
    fs.writeFileSync(file, JSON.stringify({ on: earlier }));

    const set = async (on: boolean): Promise<void> => {
      await opts.write(on);
      if ((await opts.read()) !== on)
        throw new Error(`switch "${opts.name}" did not change to ${on}`);
    };
    let released = false;
    return {
      set,
      release: async () => {
        if (released) return;
        released = true;
        try {
          await set(earlier);
          fs.rmSync(file, { force: true });
        } finally {
          unlock();
        }
      },
    };
  } catch (e) {
    unlock();
    throw e;
  }
}
