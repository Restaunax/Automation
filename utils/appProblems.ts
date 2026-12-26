/**
 * appProblems.ts — app problem reporting (RestauNax
 * docs/superpowers/specs/2026-12-26-app-problem-reporting-design.md and
 * docs/features/APP_PROBLEM_REPORTING.md).
 *
 * Every app sends what went wrong to `POST /api/public/app-problems` (JSON as
 * text/plain, always answered 204 with no body); the backend scrubs and
 * groups it, and HQ > System > App problems lists it. These helpers:
 *
 *   - watch the reports a page sends (`watchProblemReports`), parsed from the
 *     request body the browser actually sent, so a test sees exactly what left
 *     the customer's device;
 *   - break ONLY this page's requests (`page.route`): the reporting endpoint
 *     blocked or hanging (`breakProblemReports`), the order create answering
 *     500 or never answering (`breakOrderCreate`);
 *   - prove nothing personal left the device (`expectNothingPersonal`);
 *   - read and change HQ's view (`/api/admin/app-problems`, ADMIN only) and
 *     send reports the way a mobile app does (no Origin) for the HQ spec;
 *   - mint a throwaway ordering tenant (`mintProblemTenant`).
 *
 * Reports are kept 90 days and have no delete endpoint, so a spec makes its
 * rows easy to tell apart instead: a run-unique server code for a broken
 * order (`e2eCode`) and `e2e_<run>` screen names for the HQ spec. One session
 * each for the website reports, so none of them ever reaches the 3-session
 * alert threshold.
 */
import { expect, type Page, type Request, type Route } from "@playwright/test";

import {
  BACKEND_URL,
  apiRequestRaw,
  createMenuGroupNamed,
  createMenuItemFull,
  createSecondOwner,
  ensureOrderingSlug,
  setOpenAllDayHours,
  setRestaurantPublishedApi,
  updateRestaurantSettingsApi,
  type ApiMenuItem,
  type RawResponse,
} from "./apiHelper";
import { linkStripeAccount } from "./e2eSupport";
import { createChargeableTestAccount } from "./stripeTestMode";

export const APP_PROBLEMS_PATH = "/api/public/app-problems";
const ADMIN_PATH = "/api/admin/app-problems";

/** A local backend (a developer's stack), never QA. */
export const BACKEND_IS_LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(
  BACKEND_URL
);

// ── The payload (version 1 contract) ────────────────────────────────────────

export type ProblemKind = "ERROR_SHOWN" | "REQUEST_FAILED" | "CRASH" | "STUCK";

export interface ReportedProblem {
  id: string;
  at: string;
  kind: ProblemKind;
  screen: string;
  action?: string | null;
  code?: string | null;
  status?: number | null;
  method?: string | null;
  route?: string | null;
  requestId?: string | null;
  message?: string | null;
  stack?: string | null;
  steps?: { s: string; a: string; ago: number }[];
}

export interface ReportedBatch {
  v: number;
  app: string;
  appVersion: string;
  sessionKey: string | null;
  siteSlug: string | null;
  restaurantId: string | null;
  device: { class?: string; os?: string; browser?: string };
  problems: ReportedProblem[];
}

/** Every key a batch / problem may carry (the backend parser's contract). */
export const BATCH_KEYS = [
  "v",
  "app",
  "appVersion",
  "sessionKey",
  "siteSlug",
  "restaurantId",
  "device",
  "problems",
] as const;
export const PROBLEM_KEYS = [
  "id",
  "at",
  "kind",
  "screen",
  "action",
  "code",
  "status",
  "method",
  "route",
  "requestId",
  "message",
  "stack",
  "steps",
] as const;

// ── Watching what a page sends ──────────────────────────────────────────────

const isReportUrl = (url: string): boolean => {
  try {
    return new URL(url).pathname === APP_PROBLEMS_PATH;
  } catch {
    return false;
  }
};

export interface ReportWatch {
  /** Raw request bodies, as sent (each a JSON batch). */
  bodies: () => string[];
  /** Parsed batches; a body that is not JSON is skipped (and kept in bodies). */
  batches: () => ReportedBatch[];
  /** Every problem across every batch, de-duplicated by id (a resend). */
  problems: () => ReportedProblem[];
  /** Requests to the reporting endpoint seen, even blocked or hanging ones. */
  attempts: () => number;
  /** Wait until a problem matching `match` has been sent, and return it. */
  waitFor: (
    match: (p: ReportedProblem) => boolean,
    timeoutMs?: number
  ) => Promise<ReportedProblem>;
  stop: () => void;
}

/**
 * Start recording the reports this page sends. Sees fetch, keepalive fetch
 * and sendBeacon alike, and requests a route then blocks or holds open.
 */
export function watchProblemReports(page: Page): ReportWatch {
  const bodies: string[] = [];
  const onRequest = (req: Request) => {
    if (req.method() !== "POST" || !isReportUrl(req.url())) return;
    bodies.push(req.postData() ?? "");
  };
  page.on("request", onRequest);

  const batches = (): ReportedBatch[] =>
    bodies.flatMap((b) => {
      try {
        return [JSON.parse(b) as ReportedBatch];
      } catch {
        return [];
      }
    });
  const problems = (): ReportedProblem[] => {
    const seen = new Map<string, ReportedProblem>();
    for (const b of batches())
      for (const p of b.problems ?? []) if (!seen.has(p.id)) seen.set(p.id, p);
    return [...seen.values()];
  };

  return {
    bodies: () => [...bodies],
    batches,
    problems,
    attempts: () => bodies.length,
    async waitFor(match, timeoutMs = 15_000) {
      let found: ReportedProblem | undefined;
      await expect
        .poll(
          () => {
            found = problems().find(match);
            return !!found;
          },
          {
            timeout: timeoutMs,
            message: `a problem report like that was sent (sent: ${JSON.stringify(
              problems().map((p) => [p.kind, p.screen, p.action, p.code])
            )})`,
          }
        )
        .toBe(true);
      return found!;
    },
    stop: () => page.off("request", onRequest),
  };
}

// ── Breaking this page's requests ───────────────────────────────────────────

export type BreakMode = "blocked" | "hanging";

/**
 * The reporting endpoint, for this page only: `blocked` fails the request at
 * the network (what an ad blocker does), `hanging` never answers. Returns a
 * release that answers every held request (call it before the page closes).
 */
export async function breakProblemReports(
  page: Page,
  mode: BreakMode
): Promise<() => Promise<void>> {
  const held: Route[] = [];
  await page.route(
    (url) => isReportUrl(url.toString()),
    async (route) => {
      if (mode === "blocked") return route.abort("blockedbyclient");
      held.push(route);
    }
  );
  return async () => {
    for (const r of held.splice(0)) await r.abort("timedout").catch(() => {});
  };
}

const ORDER_CREATE_RE = /\/api\/order\/new\/restaurantId\/[^/?]+/;

export interface OrderCreateBreak {
  /** How many order-create requests this route has seen. */
  calls: () => number;
  /** Answer the held requests (the `hanging` mode) so the page can close. */
  release: () => Promise<void>;
}

/**
 * The order create (`POST /api/order/new/restaurantId/:id`), for this page
 * only. `500` answers a server error with `body`; `hanging` never answers.
 * `times` breaks only the first N calls; later ones reach the real backend.
 */
export async function breakOrderCreate(
  page: Page,
  mode: "500" | "hanging",
  {
    times = Infinity,
    body = {},
  }: { times?: number; body?: Record<string, unknown> } = {}
): Promise<OrderCreateBreak> {
  let calls = 0;
  const held: Route[] = [];
  await page.route(ORDER_CREATE_RE, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    calls += 1;
    if (calls > times) return route.continue();
    if (mode === "hanging") {
      held.push(route);
      return;
    }
    return route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
  return {
    calls: () => calls,
    release: async () => {
      for (const r of held.splice(0)) await r.abort("timedout").catch(() => {});
    },
  };
}

// ── Privacy ─────────────────────────────────────────────────────────────────

export interface TypedIdentity {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
}

/**
 * Nothing the customer typed left the device: no name, email (or its local
 * part) or phone (nor its last 7 digits) in any report body, compared
 * case-insensitively on the raw text sent.
 */
export function expectNothingPersonal(
  bodies: string[],
  who: TypedIdentity
): void {
  const digits = who.phone.replace(/\D/g, "");
  const needles = [
    who.firstName,
    who.lastName,
    who.email,
    who.email.split("@")[0] ?? "",
    digits,
    digits.slice(-7),
  ]
    .filter((n) => n.length >= 3)
    .map((n) => n.toLowerCase());
  expect(bodies.length, "at least one report was sent").toBeGreaterThan(0);
  for (const raw of bodies) {
    const text = raw.toLowerCase();
    const plain = text.replace(/\D/g, "");
    for (const n of needles) {
      const hit = /^\d+$/.test(n) ? plain.includes(n) : text.includes(n);
      expect(hit, `a report carried "${n}": ${raw}`).toBe(false);
    }
  }
}

/** A batch carries only the contract's keys, a problem too. */
export function expectContractKeysOnly(batch: ReportedBatch): void {
  expect(
    Object.keys(batch).filter(
      (k) => !(BATCH_KEYS as readonly string[]).includes(k)
    ),
    "keys beyond the contract on the batch"
  ).toEqual([]);
  for (const p of batch.problems)
    expect(
      Object.keys(p).filter(
        (k) => !(PROBLEM_KEYS as readonly string[]).includes(k)
      ),
      "keys beyond the contract on a problem"
    ).toEqual([]);
}

/**
 * A run-unique server code for a broken order. The mocked 500 carries it as
 * `errorCode`, the site reports it as the problem's code, and HQ groups by
 * it, so this run's row never joins a real problem.
 */
export const e2eCode = (runId: string, what: string): string =>
  `E2E_${what}_${runId}`.toUpperCase().replace(/[^A-Z0-9_]/g, "_");

// ── Sending reports the way an app does (HQ spec) ───────────────────────────

/**
 * POST a batch like a mobile app: text/plain JSON, no Origin, no auth.
 * Returns the HTTP status (204 when the endpoint exists, 404 before it).
 */
export async function sendProblemBatchRaw(batch: unknown): Promise<number> {
  const res = await fetch(`${BACKEND_URL}${APP_PROBLEMS_PATH}`, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=UTF-8" },
    body: JSON.stringify(batch),
  });
  await res.text().catch(() => "");
  return res.status;
}

/** A one-problem batch for the HQ spec (a fresh session per call). */
export function problemBatch(opts: {
  app?: string;
  sessionKey?: string;
  restaurantId?: string | null;
  screen: string;
  action: string;
  code: string;
  message?: string;
  appVersion?: string;
}): ReportedBatch {
  return {
    v: 1,
    app: opts.app ?? "ordering-app",
    appVersion: opts.appVersion ?? "9.9.9-e2e",
    sessionKey: opts.sessionKey ?? crypto.randomUUID(),
    siteSlug: null,
    restaurantId: opts.restaurantId ?? null,
    device: { class: "mobile", os: "Android API 34", browser: "app" },
    problems: [
      {
        id: crypto.randomUUID(),
        at: new Date().toISOString(),
        kind: "ERROR_SHOWN",
        screen: opts.screen,
        action: opts.action,
        code: opts.code,
        status: 500,
        method: "POST",
        route: "/api/order/new/restaurantId/:id",
        requestId: null,
        message: opts.message ?? "We could not place your order",
        steps: [{ s: "menu", a: "add_to_cart", ago: 12 }],
      },
    ],
  };
}

// ── HQ's view (ADMIN only) ──────────────────────────────────────────────────

export interface HqProblemRow {
  id: string;
  app: string;
  kind: ProblemKind;
  screen: string;
  action: string | null;
  code: string | null;
  httpStatus: number | null;
  route: string | null;
  sampleMessage: string | null;
  expected: boolean;
  status: "OPEN" | "FIXED" | "IGNORED";
  reportCount: number;
  statusNote: string | null;
  fixedAt: string | null;
  people: number;
  restaurants: number;
  times: number;
}

export interface HqProblemReport {
  id: string;
  sessionKey?: string | null;
  restaurantId: string | null;
  appVersion: string;
  message: string | null;
  route: string | null;
  steps: unknown;
  [k: string]: unknown;
}

export interface HqProblemDetail {
  problem: HqProblemRow;
  reports: HqProblemReport[];
  restaurants: { id: string; name: string | null; reports: number }[];
  [k: string]: unknown;
}

type Envelope<T> = { success?: boolean; data?: T; message?: string };

export const listAppProblemsRaw = (
  token: string,
  query: Record<string, string | number | boolean> = {}
): Promise<
  RawResponse<
    Envelope<{
      problems: HqProblemRow[];
      total: number;
      page: number;
      pageSize: number;
    }>
  >
> => {
  const qs = new URLSearchParams(
    Object.entries(query).map(([k, v]) => [k, String(v)])
  ).toString();
  return apiRequestRaw(
    "GET",
    `${ADMIN_PATH}${qs ? `?${qs}` : ""}`,
    undefined,
    token
  );
};

export const getAppProblemRaw = (
  token: string,
  id: string
): Promise<RawResponse<Envelope<HqProblemDetail>>> =>
  apiRequestRaw("GET", `${ADMIN_PATH}/${id}`, undefined, token);

export const patchAppProblemRaw = (
  token: string,
  id: string,
  body: { status: "OPEN" | "FIXED" | "IGNORED"; note?: string }
): Promise<RawResponse<Envelope<unknown>>> =>
  apiRequestRaw("PATCH", `${ADMIN_PATH}/${id}`, body, token);

/**
 * Wait for HQ to list the problem `match` picks (the ingest answers 204 first
 * and saves after), looking through every page of the last 24 hours.
 */
export async function waitForHqProblem(
  token: string,
  match: (row: HqProblemRow) => boolean,
  {
    app,
    status = "OPEN",
    timeoutMs = 20_000,
    until = () => true,
  }: {
    app?: string;
    status?: "OPEN" | "FIXED" | "IGNORED";
    timeoutMs?: number;
    /** Keep polling until the found row also satisfies this. */
    until?: (row: HqProblemRow) => boolean;
  } = {}
): Promise<HqProblemRow> {
  let found: HqProblemRow | undefined;
  await expect
    .poll(
      async () => {
        found = undefined;
        for (let page = 1; page <= 20; page++) {
          const res = await listAppProblemsRaw(token, {
            status,
            days: 1,
            pageSize: 100,
            page,
            ...(app ? { app } : {}),
          });
          if (res.status !== 200) return `list answered ${res.status}`;
          const rows = res.data.data?.problems ?? [];
          found = rows.find(match);
          if (found || rows.length < 100) break;
        }
        return found ? until(found) : false;
      },
      { timeout: timeoutMs, message: "HQ lists the reported problem" }
    )
    .toBe(true);
  return found!;
}

// ── A throwaway tenant to order from ────────────────────────────────────────

export interface ProblemTenant {
  adminToken: string;
  ownerToken: string;
  restaurantId: string;
  item: ApiMenuItem;
  /** The ordering slug (lima), when one was asked for. */
  slug: string;
  /** The Stripe test account linked, or "" (no card payments). */
  stripeAccountId: string;
}

/**
 * A fresh owner's published restaurant, open all day, tax 0, one $10 item.
 * `slug` sets the lima ordering slug. Card payments: `linkStripeOrExplain`.
 */
export async function mintProblemTenant(
  adminToken: string,
  runId: string,
  { label, slug }: { label: string; slug?: string }
): Promise<ProblemTenant> {
  const owner = await createSecondOwner(
    adminToken,
    `${runId}${label}`.toLowerCase(),
    { alwaysFresh: true }
  );
  if (!owner.restaurantId) throw new Error("could not mint a tenant");
  const restaurantId = owner.restaurantId;
  await updateRestaurantSettingsApi(owner.accessToken, restaurantId, {
    acceptingOrders: true,
    tax: 0,
  });
  await setOpenAllDayHours(owner.accessToken, restaurantId);
  await setRestaurantPublishedApi(adminToken, restaurantId, true);
  let savedSlug = "";
  if (slug) {
    savedSlug = await ensureOrderingSlug(
      adminToken,
      "restaurant",
      restaurantId,
      slug
    );
    if (savedSlug !== slug)
      throw new Error(`ordering slug: wanted ${slug}, got "${savedSlug}"`);
  }
  const groupId = (
    await createMenuGroupNamed(
      owner.accessToken,
      `AUTO Problems ${label} ${runId}`,
      { restaurantId }
    )
  ).id;
  const item = await createMenuItemFull(
    owner.accessToken,
    groupId,
    `AUTO Problem Burger ${runId}`,
    10
  );
  return {
    adminToken,
    ownerToken: owner.accessToken,
    restaurantId,
    item,
    slug: savedSlug,
    stripeAccountId: "",
  };
}

/**
 * Can this backend take a real Stripe TEST card for a fresh tenant? On QA it
 * always can (a failure there fails the paid cases). A local stack without
 * the backend's Stripe test key cannot, and says why.
 */
export async function linkStripeOrExplain(
  tenant: ProblemTenant
): Promise<{ ok: true } | { ok: false; why: string }> {
  try {
    tenant.stripeAccountId = await createChargeableTestAccount();
    await linkStripeAccount(tenant.restaurantId, tenant.stripeAccountId);
    return { ok: true };
  } catch (err) {
    if (!BACKEND_IS_LOCAL) throw err;
    return {
      ok: false,
      why: `this local backend cannot make a Stripe test charge (${String(err).slice(0, 160)})`,
    };
  }
}
