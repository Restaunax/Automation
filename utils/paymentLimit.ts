/**
 * paymentLimit.ts — stay inside the backend's payment limit: 10 calls a minute
 * to payment-intent and confirm-payment together, per signed-in person, and
 * per IP for guests (RestauNax src/config/rateLimiter.ts, paymentLimiter). All
 * guest checkouts of a run share that one count, whichever spec makes them. A
 * backend run with SKIP_RATE_LIMIT=true has no limit.
 *
 * Two tools, both driven by what the backend itself says is left:
 *  - `roomForPayments` before a browser pays. The websites give up on a call
 *    after 10 seconds, so a refused call can't be held back for them.
 *  - `pastPaymentLimit` around an API call. Only the limiter's own refusal is
 *    waited out; it runs before the route, so nothing happened yet. Every other
 *    answer is returned as it came, and so is a refusal that does not end.
 */
import { test } from "@playwright/test";
import { BACKEND_URL, type RawResponse } from "./apiHelper";

/** What the limiter says; null = no limit on this backend. */
export interface PaymentRoom {
  left: number;
  resetSeconds: number;
}

/** Ask the limiter. Costs one of the calls: the request names no order. */
export async function readPaymentRoom(
  token?: string
): Promise<PaymentRoom | null> {
  const res = await fetch(`${BACKEND_URL}/api/stripe/payment-intent`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: "{}",
    signal: AbortSignal.timeout(20_000),
  });
  await res.arrayBuffer();
  const left = res.headers.get("ratelimit-remaining");
  if (left === null) return null;
  return {
    left: Number(left),
    resetSeconds: Number(res.headers.get("ratelimit-reset") ?? 60),
  };
}

/**
 * Wait, and give what is running that much more time. `info.timeout` is always
 * the TEST's budget, while `setTimeout` changes the one that is running: in a
 * beforeAll / afterAll that is the hook's own, which can't be read. So a hook
 * goes on without a limit (0) rather than with a guess that could be less than
 * it had; its requests keep their own timeouts.
 */
export async function waitInTest(ms: number): Promise<void> {
  const info = test.info();
  const budget = info.timeout;
  info.setTimeout(0);
  const testIsRunning = info.timeout !== budget;
  if (testIsRunning) info.setTimeout(budget + ms);
  await new Promise((r) => setTimeout(r, ms));
}

interface Waiting {
  /** The caller's session, when the payments are a signed-in customer's. */
  token?: string;
  /** For the unit tests. */
  read?: () => Promise<PaymentRoom | null>;
  wait?: (ms: number) => Promise<void>;
}

/** Windows to wait for before giving up (one is at most a minute). */
const MAX_WINDOWS = 3;

/** Return once the limiter has room for `calls` more payment calls. */
export async function roomForPayments(
  calls: number,
  {
    token,
    read = () => readPaymentRoom(token),
    wait = waitInTest,
  }: Waiting = {}
): Promise<void> {
  for (let waited = 0; ; waited++) {
    const room = await read();
    if (!room || room.left >= calls) return;
    if (waited === MAX_WINDOWS)
      throw new Error(
        `the payment limit left no room for ${calls} calls in ${MAX_WINDOWS} windows (${room.left} left)`
      );
    console.log(
      `[paymentLimit] ${room.left} payment calls left, ${calls} needed: waiting ${room.resetSeconds}s for the next window`
    );
    await wait((room.resetSeconds + 1) * 1000);
  }
}

/** Make a payment call; when the limiter refuses it, wait and make it again. */
export async function pastPaymentLimit<T>(
  call: () => Promise<RawResponse<T>>,
  opts: Waiting = {}
): Promise<RawResponse<T>> {
  for (let refused = 0; ; refused++) {
    const res = await call();
    const code = (res.data as { error?: unknown } | null)?.error;
    if (
      res.status !== 429 ||
      code !== "PAYMENT_RATE_LIMIT" ||
      refused === MAX_WINDOWS
    )
      return res;
    await roomForPayments(1, opts);
  }
}
