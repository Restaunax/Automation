/**
 * socialConnectApi.ts — Social accounts "two doors" connect flow
 * (restaunax docs/superpowers/specs/2026-12-18-social-connect-two-doors-design.md).
 *
 * QA runs a FAKE Meta (META_SOCIAL_PROVIDER=fake): the login dialog is
 * `GET /api/social-media/fake-consent`, a page of links, one per scenario
 * (`code=fake:<scenario>`), so no real Facebook account is involved. The flow:
 *
 *   POST /api/social-media/connect/:method {restaurantId}  → { authUrl }
 *   GET  <authUrl> (fake consent)      → links to the callback with a code
 *   GET  /api/social-media/callback/:method?code=&state=   → 302 to the tab
 *        with ?connect=<sessionId> or ?connectError=<code>
 *   GET  /api/social-media/connect-sessions/:id            → what was found
 *   POST /api/social-media/connect-sessions/:id/confirm    → connects chosen
 *
 * Owner connecting is open only for restaurants in SOCIAL_CONNECT_EARLY_IDS
 * on QA (the seed restaurant); every other restaurant gets `connectNotOpen`.
 */
import { apiRequestRaw, type RawResponse } from "./apiHelper";

export type ConnectMethod = "facebook" | "instagram";

export type FoundAccount = {
  key: string;
  platform: "FACEBOOK_PAGE" | "INSTAGRAM_BUSINESS";
  platformAccountId: string;
  name: string;
  username?: string;
  linkedPageKey?: string;
  problem: string | null;
  elsewhereName?: string;
};

export type ConnectSession = {
  found: FoundAccount[];
  notes: Array<{ kind: string; pageKey?: string; permission?: string }>;
  declined?: string[];
  signedInAs?: string;
  [k: string]: unknown;
};

export type SocialAccount = {
  id: string;
  platform: "FACEBOOK_PAGE" | "INSTAGRAM_BUSINESS";
  platformAccountId: string;
  platformAccountName: string;
  connectedVia: string | null;
  facebookPageId: string | null;
  linkedPageName?: string | null;
  needsReconnect: boolean;
};

type Env<T> = { success?: boolean; data?: T; error?: string; code?: string };

export const FAKE_PAGE_PREFIX = "fake-";

/** POST /connect/:method — the URL the browser would be sent to. */
export async function startConnect(
  token: string,
  method: ConnectMethod,
  scope: { restaurantId: string } | { groupId: string }
): Promise<RawResponse<Env<{ authUrl: string }>>> {
  return apiRequestRaw(
    "POST",
    `/api/social-media/connect/${method}`,
    scope,
    token
  );
}

export const REAL_META_SKIP =
  "QA is on the real Meta login (META_SOCIAL_PROVIDER is not fake, as for Meta's App Review): set it back to fake on QA to run this";

/**
 * True when QA sends owners to the REAL Facebook / Instagram login, where no
 * test may sign in. Only Meta's own hosts count: any other address that is
 * not the fake dialog is a bug, and the tests go on to fail on it.
 */
export async function isRealMetaLogin(
  token: string,
  restaurantId: string
): Promise<boolean> {
  const start = await startConnect(token, "facebook", { restaurantId });
  const url = start.data.data?.authUrl;
  if (!url) return false;
  return /(^|\.)(facebook|instagram)\.com$/.test(new URL(url).hostname);
}

/** GET the fake Meta dialog (HTML). */
export async function fakeConsentPage(authUrl: string): Promise<string> {
  const res = await fetch(authUrl);
  return res.text();
}

/**
 * What picking `scenario` on the fake dialog does: the callback is a Meta
 * redirect (no auth), answered with a 302 to the owner's tab. Returns the
 * query of that redirect (`connect` = session id, or `connectError`).
 */
export async function pickScenario(
  authUrl: string,
  method: ConnectMethod,
  scenario: string | "cancel"
): Promise<{
  status: number;
  connect?: string;
  connectError?: string;
  location: string;
}> {
  const u = new URL(authUrl);
  const state = u.searchParams.get("state") ?? "";
  const q = new URLSearchParams(
    scenario === "cancel"
      ? { error: "access_denied", state }
      : { code: `fake:${scenario}`, state }
  );
  const res = await fetch(
    `${u.origin}/api/social-media/callback/${method}?${q.toString()}`,
    { redirect: "manual" }
  );
  const location = res.headers.get("location") ?? "";
  const params = location
    ? new URL(location).searchParams
    : new URLSearchParams();
  return {
    status: res.status,
    connect: params.get("connect") ?? undefined,
    connectError: params.get("connectError") ?? undefined,
    location,
  };
}

/** Start + consent + callback in one go; returns the callback outcome. */
export async function connectVia(
  token: string,
  method: ConnectMethod,
  restaurantId: string,
  scenario: string | "cancel"
) {
  const start = await startConnect(token, method, { restaurantId });
  if (start.status !== 200 || !start.data.data?.authUrl)
    throw new Error(
      `[socialConnect] start ${method} → ${start.status} ${JSON.stringify(start.data)}`
    );
  return pickScenario(start.data.data.authUrl, method, scenario);
}

export const getSession = (token: string, id: string) =>
  apiRequestRaw<Env<ConnectSession>>(
    "GET",
    `/api/social-media/connect-sessions/${id}`,
    undefined,
    token
  );

export const confirmSession = (
  token: string,
  id: string,
  body: { keys: unknown; move?: unknown }
) =>
  apiRequestRaw<Env<{ connected?: number }>>(
    "POST",
    `/api/social-media/connect-sessions/${id}/confirm`,
    body,
    token
  );

export const listAccounts = (token: string, restaurantId: string) =>
  apiRequestRaw<Env<SocialAccount[]> & { connectOpen?: boolean }>(
    "GET",
    `/api/social-media/accounts/${restaurantId}`,
    undefined,
    token
  );

export const disconnect = (token: string, accountId: string) =>
  apiRequestRaw<Env<unknown>>(
    "DELETE",
    `/api/social-media/accounts/${accountId}`,
    undefined,
    token
  );

/** Disconnect every FAKE account on the restaurant (a leftover of this suite). */
export async function disconnectFakeAccounts(
  token: string,
  restaurantId: string
): Promise<number> {
  const list = await listAccounts(token, restaurantId);
  const mine = (list.data.data ?? []).filter((a) =>
    a.platformAccountId.startsWith(FAKE_PAGE_PREFIX)
  );
  for (const a of mine) await disconnect(token, a.id);
  return mine.length;
}
