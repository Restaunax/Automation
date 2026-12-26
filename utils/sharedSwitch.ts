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
 *  - Unless the file no longer speaks for the setting: somebody changed it
 *    after the run's last write (its `stamp` moved), or the file is older
 *    than RECOVERY_MS. Then what is live now is the value to keep.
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

export interface SwitchState {
  on: boolean;
  /** Changes on every write, by anyone (the row's last-changed time). */
  stamp: string;
}

interface Recovery {
  /** The value before the run. */
  on: boolean;
  /** The setting's stamp after the run's last write; null while it writes. */
  stamp: string | null;
  /** When that was, by this machine's clock. */
  at: number;
}

/** Longer than a run holds a switch, too short to outlive the day's decision. */
export const RECOVERY_MS = 2 * 60 * 60_000;

/** The value to put back in the end: live, or what a dead run left unrestored. */
function earlierValue(name: string, live: SwitchState): boolean {
  const file = earlierValueFile(name);
  if (!fs.existsSync(file)) return live.on;
  let left: Partial<Recovery> = {};
  try {
    left = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<Recovery>;
  } catch {
    // Killed while writing it.
  }
  const reason =
    typeof left.on !== "boolean"
      ? "its note is unreadable"
      : left.stamp !== null && left.stamp !== live.stamp
        ? "someone changed it since"
        : Date.now() - (left.at ?? 0) > RECOVERY_MS
          ? "that was too long ago"
          : null;
  console.warn(
    reason
      ? `[sharedSwitch] "${name}": an earlier run did not restore it, but ${reason}; keeping ${live.on}`
      : `[sharedSwitch] "${name}": an earlier run did not restore it; will put back ${left.on}`
  );
  return reason ? live.on : left.on!;
}

export const earlierValueFile = (name: string): string =>
  path.join(os.tmpdir(), `restaunax-e2e-switch-${name}.json`);

export async function holdSharedSwitch(opts: {
  /** Letters, digits, `-` and `_` only. */
  name: string;
  read: () => Promise<SwitchState>;
  write: (on: boolean) => Promise<void>;
  waitMs: number;
}): Promise<HeldSwitch> {
  const unlock = await acquireSuiteLock(opts.name, opts.waitMs);
  const file = earlierValueFile(opts.name);
  try {
    const found = await opts.read();
    const earlier = earlierValue(opts.name, found);
    let ours: string | null = found.stamp;
    const remember = (stamp: string | null) => {
      ours = stamp;
      const left: Recovery = { on: earlier, stamp, at: Date.now() };
      fs.writeFileSync(file, JSON.stringify(left));
    };
    remember(found.stamp);

    const set = async (on: boolean): Promise<void> => {
      remember(null);
      await opts.write(on);
      const now = await opts.read();
      if (now.on !== on)
        throw new Error(`switch "${opts.name}" did not change to ${on}`);
      remember(now.stamp);
    };
    let released = false;
    return {
      set,
      release: async () => {
        if (released) return;
        released = true;
        try {
          // Somebody else's change during the run stays.
          if (ours === null || (await opts.read()).stamp === ours)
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
