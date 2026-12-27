/**
 * api-social-connect.spec.ts — Social accounts, the "two doors" connect flow
 * (restaunax docs/superpowers/specs/2026-12-18-social-connect-two-doors-design.md).
 *
 * No browser. QA runs a FAKE Meta (META_SOCIAL_PROVIDER=fake): the Meta login
 * dialog is /api/social-media/fake-consent, a page of one link per scenario,
 * so no real Facebook account is involved (utils/socialConnectApi.ts walks it).
 *
 * Owner connecting is open on QA only for the seed restaurant
 * (SOCIAL_CONNECT_EARLY_IDS); every other restaurant gets `connectNotOpen`.
 * So the happy paths run as the seed owner on the seed restaurant, and the
 * closed state + "someone else's session" run as a throwaway second owner.
 *
 * What the seed restaurant is left with: the fake accounts are disconnected in
 * afterAll (only rows whose platformAccountId starts with "fake-"). Published
 * or failed posts cannot be deleted through the owner API (only DRAFT and
 * SCHEDULED can), so the two posts the publishing test sends stay in Post
 * History, content tagged "[AUTO <runId>]".
 *
 * Not covered: "Move it here?" (an account connected to ANOTHER restaurant the
 * owner controls). QA opens connecting for the seed restaurant alone, so no
 * other restaurant can ever hold a connected account to move; it is covered by
 * the backend unit tests (connectSessionService).
 *
 * While QA is on the real Meta login (Meta's App Review needs it), the tests
 * that sign in through the fake skip and say so; the rest still run.
 *
 * The UI spec (social-connect-ui.spec.ts) uses the same fake ids on the same
 * restaurant, so both files take the "social-connect-seed" suite lock.
 *
 * Serial: every test shares the fake page ids (fake-page-1, fake-ig-1).
 */
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { requireEnv } from "../../../utils/envGate";
import { acquireSuiteLock } from "../../../utils/suiteLock";
import { generateRunId, readSharedState } from "../../../utils/testData";
import {
  apiLogin,
  apiRequestRaw,
  createSecondOwner,
  deleteTestRestaurant,
  setFeatureOverrideAdminRaw,
  ownerAddonRequestRaw,
  ownerAddonRequestCancelRaw,
  adminAddonsRaw,
  type LooseJson,
} from "../../../utils/apiHelper";
import { addonRequestsLive } from "../../../utils/addonRequestGate";
import {
  startConnect,
  isRealMetaLogin,
  REAL_META_SKIP,
  fakeConsentPage,
  pickScenario,
  connectVia,
  getSession,
  confirmSession,
  listAccounts,
  disconnect,
  disconnectFakeAccounts,
  type SocialAccount,
} from "../../../utils/socialConnectApi";

const OWNER_EMAIL = process.env.OWNER_EMAIL ?? "";
const OWNER_PASSWORD = process.env.OWNER_PASSWORD ?? "";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

type Rec = Record<string, LooseJson>;

test.describe.configure({ mode: "serial" });

test.describe("Owner — Social accounts connect, two doors, fake Meta (API)", () => {
  requireEnv(
    ["OWNER_EMAIL", "OWNER_PASSWORD", "ADMIN_EMAIL", "ADMIN_PASSWORD"],
    "the seed owner connects, an admin mints the second owner"
  );

  const runId = generateRunId();
  let ownerToken = "";
  let adminToken = "";
  let rid = "";
  // second owner (other tenant)
  let otherToken = "";
  let otherRid = "";
  let realMeta = false;
  let releaseLock: (() => void) | undefined;

  const tag = `[AUTO ${runId}]`;
  const accountsByPlatformId = async () => {
    const list = await listAccounts(ownerToken, rid);
    expect(list.status).toBe(200);
    return new Map((list.data.data ?? []).map((a) => [a.platformAccountId, a]));
  };
  const fakeAccounts = async () =>
    [...(await accountsByPlatformId()).values()].filter((a) =>
      a.platformAccountId.startsWith("fake-")
    );
  /** Door → scenario → session id (fails loudly on an error redirect). */
  const sessionVia = async (
    method: "facebook" | "instagram",
    scenario: string
  ) => {
    const out = await connectVia(ownerToken, method, rid, scenario);
    expect(out.status).toBe(302);
    expect(out.connectError, out.location).toBeUndefined();
    expect(out.connect, out.location).toBeTruthy();
    return out.connect as string;
  };

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    if (!OWNER_EMAIL || !ADMIN_EMAIL) return;
    // The seed restaurant's fake accounts are shared with the UI spec.
    releaseLock = await acquireSuiteLock("social-connect-seed");
    ownerToken = (await apiLogin(OWNER_EMAIL, OWNER_PASSWORD)).accessToken;
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    rid = readSharedState().restaurantId;
    realMeta = await isRealMetaLogin(ownerToken, rid);
    // Start clean: fake rows left by an interrupted earlier run of this suite.
    await disconnectFakeAccounts(ownerToken, rid);
    const other = await createSecondOwner(adminToken, runId, {
      alwaysFresh: true,
    });
    if (!other.restaurantId) throw new Error("[social-connect] no 2nd tenant");
    otherToken = other.accessToken;
    otherRid = other.restaurantId;
  });

  test.afterAll(async () => {
    if (ownerToken && rid)
      await disconnectFakeAccounts(ownerToken, rid).catch(() => {});
    if (adminToken && otherRid)
      await deleteTestRestaurant(adminToken, otherRid).catch(() => {});
    releaseLock?.();
  });

  test.beforeEach(async () => {
    await allure.label("feature", "Social accounts connect (two doors)");
    await allure.label("severity", "critical");
  });

  test("TC-2383: the seed restaurant has Social, connecting is open for it, and it starts with no fake accounts", async () => {
    const list = await listAccounts(ownerToken, rid);
    // 403 here would mean the seed restaurant lacks the SOCIAL_MEDIA add-on.
    expect(list.status).toBe(200);
    expect(list.data.connectOpen).toBe(true);
    expect(await fakeAccounts()).toHaveLength(0);
  });

  test("TC-2384: both doors start a login and the fake Meta dialog offers its scenarios", async () => {
    test.skip(realMeta, REAL_META_SKIP);
    for (const [method, expected] of [
      ["facebook", ["severalPages", "pageNoPostTask", "noPages", "metaError"]],
      ["instagram", ["pageWithInstagram", "instagramPersonal", "metaError"]],
    ] as const) {
      const start = await startConnect(ownerToken, method, {
        restaurantId: rid,
      });
      expect(start.status).toBe(200);
      const url = start.data.data?.authUrl ?? "";
      expect(url).toContain("/api/social-media/fake-consent");
      expect(url).toContain(`method=${method}`);
      const html = await fakeConsentPage(url);
      for (const s of expected) expect(html).toContain(s);
      expect(html).toContain("cancel");
    }
    // Bad requests: unknown door, no scope, both scopes.
    expect(
      (
        await startConnect(ownerToken, "myspace" as never, {
          restaurantId: rid,
        })
      ).status
    ).toBe(400);
    const none = await apiRequestRaw(
      "POST",
      "/api/social-media/connect/facebook",
      {},
      ownerToken
    );
    expect(none.status).toBe(400);
    const both = await apiRequestRaw(
      "POST",
      "/api/social-media/connect/facebook",
      { restaurantId: rid, groupId: rid },
      ownerToken
    );
    expect(both.status).toBe(400);
  });

  test("TC-2385: Instagram door — consent, session lists the account (no tokens), confirm connects it", async () => {
    test.skip(realMeta, REAL_META_SKIP);
    const id = await sessionVia("instagram", "pageWithInstagram");

    const session = await getSession(ownerToken, id);
    expect(session.status).toBe(200);
    const body = session.data.data;
    expect(body?.found).toHaveLength(1);
    expect(body?.found[0]).toMatchObject({
      key: "ig:fake-ig-1",
      platform: "INSTAGRAM_BUSINESS",
      platformAccountId: "fake-ig-1",
      problem: null,
    });
    expect(body?.signedInAs).toBe("@fake_ig_1");
    // A session never carries a token.
    expect(JSON.stringify(session.data)).not.toMatch(/token/i);
    // Reading it connects nothing yet.
    expect(await fakeAccounts()).toHaveLength(0);

    const confirm = await confirmSession(ownerToken, id, {
      keys: ["ig:fake-ig-1"],
    });
    expect(confirm.status).toBe(200);
    expect(confirm.data.data?.connected).toBe(1);

    const accounts = await fakeAccounts();
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({
      platform: "INSTAGRAM_BUSINESS",
      platformAccountId: "fake-ig-1",
      platformAccountName: "Fake IG 1",
      connectedVia: "INSTAGRAM",
      needsReconnect: false,
    });
    // The list never leaks the stored token.
    expect(JSON.stringify(accounts)).not.toMatch(/accessToken|fake-token/);

    // A session is single-use.
    const again = await confirmSession(ownerToken, id, {
      keys: ["ig:fake-ig-1"],
    });
    expect(again.status).toBe(410);
    expect(again.data.error).toBe("expired");

    // Disconnect it: the row leaves the list.
    const gone = await disconnect(
      ownerToken,
      (accounts[0] as SocialAccount).id
    );
    expect(gone.status).toBe(200);
    expect(await fakeAccounts()).toHaveLength(0);
  });

  test("TC-2386: Instagram door — a personal Instagram, a Meta error and a cancel each land on an error redirect and connect nothing", async () => {
    test.skip(realMeta, REAL_META_SKIP);
    const cases: Array<[string, string]> = [
      ["instagramPersonal", "personalInstagram"],
      ["metaError", "metaError"],
      ["cancel", "cancelled"],
    ];
    for (const [scenario, code] of cases) {
      const out = await connectVia(ownerToken, "instagram", rid, scenario);
      expect({ scenario, status: out.status }).toEqual({
        scenario,
        status: 302,
      });
      expect(out.connectError, `${scenario}: ${out.location}`).toBe(code);
      expect(out.connect).toBeUndefined();
      // The owner lands back on the restaurant's Social accounts tab.
      expect(out.location).toContain(`/restaurant/restaurantId/${rid}/`);
      expect(out.location).toContain("tab=social-accounts");
    }
    expect(await fakeAccounts()).toHaveLength(0);
  });

  test("TC-2387: Facebook door with several Pages — the session lists the Pages and the linked Instagram, a subset connects, only that subset", async () => {
    test.skip(realMeta, REAL_META_SKIP);
    const id = await sessionVia("facebook", "severalPages");
    const session = (await getSession(ownerToken, id)).data.data;
    expect(session?.signedInAs).toBe("Fake Owner");
    expect(session?.found.map((f) => f.key).sort()).toEqual([
      "ig:fake-ig-1",
      "page:fake-page-1",
      "page:fake-page-2",
      "page:fake-page-3",
    ]);
    const ig = session?.found.find((f) => f.key === "ig:fake-ig-1");
    expect(ig).toMatchObject({
      platform: "INSTAGRAM_BUSINESS",
      linkedPageKey: "page:fake-page-1",
      problem: null,
    });
    // Pages 2 and 3 have no Instagram: the owner is told.
    expect(
      (session?.notes ?? [])
        .filter((n) => n.kind === "pageWithoutInstagram")
        .map((n) => n.pageKey)
        .sort()
    ).toEqual(["page:fake-page-2", "page:fake-page-3"]);

    // Guards on confirm that do not consume the session.
    const nothing = await confirmSession(ownerToken, id, { keys: [] });
    expect([nothing.status, nothing.data.error]).toEqual([
      400,
      "nothingSelected",
    ]);
    const bad = await confirmSession(ownerToken, id, {
      keys: "page:fake-page-1",
    });
    expect([bad.status, bad.data.error]).toEqual([400, "invalidRequest"]);
    const unknown = await confirmSession(ownerToken, id, {
      keys: ["page:not-in-the-list"],
    });
    expect([unknown.status, unknown.data.error]).toEqual([403, "notAllowed"]);
    expect(await fakeAccounts()).toHaveLength(0);

    // Page 1 + its Instagram + Page 3; NOT Page 2.
    const confirm = await confirmSession(ownerToken, id, {
      keys: ["page:fake-page-1", "ig:fake-ig-1", "page:fake-page-3"],
    });
    expect(confirm.status).toBe(200);
    expect(confirm.data.data?.connected).toBe(3);

    const byId = await accountsByPlatformId();
    expect(
      [...byId.keys()].filter((k) => k.startsWith("fake-")).sort()
    ).toEqual(["fake-ig-1", "fake-page-1", "fake-page-3"]);
    expect(byId.has("fake-page-2")).toBe(false);
    expect(byId.get("fake-ig-1")).toMatchObject({
      connectedVia: "FACEBOOK",
      facebookPageId: "fake-page-1",
      linkedPageName: "Fake Page 1",
    });
    expect(byId.get("fake-page-1")).toMatchObject({
      platform: "FACEBOOK_PAGE",
      connectedVia: "FACEBOOK",
    });
  });

  test("TC-2388: disconnecting a Page also disconnects the Instagram that came with it; another owner cannot disconnect it", async () => {
    test.skip(realMeta, REAL_META_SKIP);
    // Someone else's account answers like a missing one.
    const byId = await accountsByPlatformId();
    const page1 = byId.get("fake-page-1") as SocialAccount;
    const probe = await disconnect(otherToken, page1.id);
    expect([403, 404]).toContain(probe.status);
    expect((await accountsByPlatformId()).has("fake-page-1")).toBe(true);

    const res = await disconnect(ownerToken, page1.id);
    expect(res.status).toBe(200);
    const left = await accountsByPlatformId();
    expect(left.has("fake-page-1")).toBe(false);
    expect(left.has("fake-ig-1")).toBe(false); // linked, goes with its Page
    expect(left.has("fake-page-3")).toBe(true); // unrelated Page stays

    const rest = await disconnect(
      ownerToken,
      (left.get("fake-page-3") as SocialAccount).id
    );
    expect(rest.status).toBe(200);
    expect(await fakeAccounts()).toHaveLength(0);
  });

  test("TC-2389: Facebook door error scenarios — no Pages, declined posting, a login that cannot post", async () => {
    test.skip(realMeta, REAL_META_SKIP);
    // metaError / cancel / noPages end on the error redirect.
    for (const [scenario, code] of [
      ["metaError", "metaError"],
      ["noPages", "noPages"],
      ["cancel", "cancelled"],
    ] as const) {
      const out = await connectVia(ownerToken, "facebook", rid, scenario);
      expect(out.connectError, `${scenario}: ${out.location}`).toBe(code);
    }
    expect(await fakeAccounts()).toHaveLength(0);

    // A Page whose tasks cannot post: listed, flagged, and refused on confirm.
    const noPost = await sessionVia("facebook", "pageNoPostTask");
    const found = (await getSession(ownerToken, noPost)).data.data?.found ?? [];
    expect(found.find((f) => f.key === "page:fake-page-1")?.problem).toBe(
      "cannotPost"
    );
    const refused = await confirmSession(ownerToken, noPost, {
      keys: ["page:fake-page-1"],
    });
    expect([refused.status, refused.data.error]).toEqual([403, "notAllowed"]);

    // Posting permission declined: the session carries the note.
    const declined = await sessionVia("facebook", "declinedPosting");
    const s = (await getSession(ownerToken, declined)).data.data;
    expect(s?.notes).toContainEqual({
      kind: "permissionDeclined",
      permission: "pages_manage_posts",
    });
    expect(await fakeAccounts()).toHaveLength(0);
  });

  test("TC-2390: a connect session cannot be read or confirmed by another user", async () => {
    test.skip(realMeta, REAL_META_SKIP);
    const id = await sessionVia("facebook", "pageOnly");

    const read = await getSession(otherToken, id);
    expect([read.status, read.data.error]).toEqual([404, "notFound"]);
    const confirm = await confirmSession(otherToken, id, {
      keys: ["page:fake-page-1"],
    });
    expect([confirm.status, confirm.data.error]).toEqual([404, "notFound"]);
    const anon = await apiRequestRaw(
      "GET",
      `/api/social-media/connect-sessions/${id}`
    );
    expect(anon.status).toBe(401);

    // Nothing was connected by the failed attempts; the owner's session works.
    expect(await fakeAccounts()).toHaveLength(0);
    const ok = await confirmSession(ownerToken, id, {
      keys: ["page:fake-page-1"],
    });
    expect(ok.status).toBe(200);
    for (const a of await fakeAccounts()) await disconnect(ownerToken, a.id);

    // And another owner cannot even start a connect on the seed restaurant.
    const start = await startConnect(otherToken, "facebook", {
      restaurantId: rid,
    });
    expect([start.status, start.data.error]).toEqual([404, "notAllowed"]);
  });

  test("TC-2391: publishing — a failed post ends Failed, retry re-sends it, and a photo post publishes to a Page and its Instagram", async () => {
    test.skip(realMeta, REAL_META_SKIP);
    // publishFails connects like a normal Page + Instagram, but marks the token.
    const bad = await sessionVia("facebook", "publishFails");
    expect(
      (
        await confirmSession(ownerToken, bad, {
          keys: ["page:fake-page-1", "ig:fake-ig-1"],
        })
      ).status
    ).toBe(200);
    let byId = await accountsByPlatformId();
    const page = byId.get("fake-page-1") as SocialAccount;
    const ig = byId.get("fake-ig-1") as SocialAccount;

    const post = async (body: Record<string, unknown>) => {
      const r = await apiRequestRaw<{ data?: Rec }>(
        "POST",
        "/api/social-media/posts",
        { restaurantId: rid, publishNow: true, ...body },
        ownerToken
      );
      expect(r.status).toBe(201);
      return r.data.data as Rec;
    };
    /** Poll the post until no publication is pending/publishing any more. */
    const settled = async (postId: string) => {
      let latest: Rec | undefined;
      await expect
        .poll(
          async () => {
            const r = await apiRequestRaw<{ data?: { posts?: Rec[] } }>(
              "GET",
              `/api/social-media/posts/${rid}?limit=50`,
              undefined,
              ownerToken
            );
            latest = r.data.data?.posts?.find((p) => p.id === postId);
            return latest?.status;
          },
          { timeout: 20_000, message: "post never left PUBLISHING" }
        )
        .not.toMatch(/^(PUBLISHING|SCHEDULED|DRAFT)$/);
      return latest as Rec;
    };
    const pubs = (p: Rec) => (p.publications as Rec[]) ?? [];
    const first = (p: Rec): Rec => pubs(p)[0] ?? {};
    const retry = (postId: string) =>
      apiRequestRaw(
        "POST",
        `/api/social-media/posts/${postId}/retry`,
        undefined,
        ownerToken
      );

    // 1. The Page's publish fails.
    const created = await post({
      content: `${tag} text post`,
      accountIds: [page.id],
    });
    const failed = await settled(created.id as string);
    expect(failed.status).toBe("FAILED");
    expect(first(failed)).toMatchObject({ status: "FAILED" });
    expect(first(failed).errorMessage).toBeTruthy();
    expect(first(failed).platformPostId).toBeNull();

    // 2. Retry re-sends: still the same bad token, so it fails again, but the
    //    publication was attempted anew (updatedAt moves).
    const before = first(failed).updatedAt as string;
    expect((await retry(created.id as string)).status).toBe(200);
    const failedAgain = await settled(created.id as string);
    expect(failedAgain.status).toBe("FAILED");
    expect(
      new Date(first(failedAgain).updatedAt as string).getTime()
    ).toBeGreaterThan(new Date(before).getTime());

    // 3. The owner reconnects with a healthy login; retry now goes out.
    const good = await sessionVia("facebook", "pageWithInstagram");
    await confirmSession(ownerToken, good, {
      keys: ["page:fake-page-1", "ig:fake-ig-1"],
    });
    expect((await retry(created.id as string)).status).toBe(200);
    const published = await settled(created.id as string);
    expect(published.status).toBe("PUBLISHED");
    expect(first(published)).toMatchObject({ status: "PUBLISHED" });
    expect(first(published).platformPostId).toMatch(/^fake-page-1_/);
    // Nothing left to retry.
    expect((await retry(created.id as string)).status).toBe(400);

    // 4. A photo post goes to the Page and to its Instagram.
    byId = await accountsByPlatformId();
    const photo = await post({
      content: `${tag} photo post`,
      mediaUrls: ["https://picsum.photos/seed/automation/600/600.jpg"],
      accountIds: [(byId.get("fake-page-1") as SocialAccount).id, ig.id],
    });
    const done = await settled(photo.id as string);
    expect(done.status).toBe("PUBLISHED");
    expect(pubs(done).map((p) => p.status)).toEqual(["PUBLISHED", "PUBLISHED"]);
    expect(
      pubs(done)
        .map((p) => (p.account as Rec).platform)
        .sort()
    ).toEqual(["FACEBOOK_PAGE", "INSTAGRAM_BUSINESS"]);

    // 5. Instagram needs media: a text-only post to it is refused.
    const textOnly = await apiRequestRaw(
      "POST",
      "/api/social-media/posts",
      { restaurantId: rid, content: `${tag} no media`, accountIds: [ig.id] },
      ownerToken
    );
    expect(textOnly.status).toBe(400);

    for (const a of await fakeAccounts()) await disconnect(ownerToken, a.id);
    expect(await fakeAccounts()).toHaveLength(0);
  });

  test("TC-2392: closed state — a restaurant outside early access cannot start a connect; asking us creates a CONNECT request", async () => {
    // No Social add-on at all: refused, and not as "closed".
    const noAddon = await startConnect(otherToken, "facebook", {
      restaurantId: otherRid,
    });
    expect([noAddon.status, noAddon.data.error]).toEqual([403, "notAllowed"]);

    // With the add-on (HQ grant) but outside SOCIAL_CONNECT_EARLY_IDS.
    const grant = await setFeatureOverrideAdminRaw(
      adminToken,
      otherRid,
      "SOCIAL_MEDIA",
      true,
      "social-connect automation"
    );
    expect(grant.status).toBeLessThan(300);
    for (const method of ["facebook", "instagram"] as const) {
      const start = await startConnect(otherToken, method, {
        restaurantId: otherRid,
      });
      expect({ method, status: start.status, code: start.data.error }).toEqual({
        method,
        status: 403,
        code: "connectNotOpen",
      });
    }
    const list = await listAccounts(otherToken, otherRid);
    expect(list.status).toBe(200);
    expect(list.data.connectOpen).toBe(false);
    expect(list.data.data).toEqual([]);

    // A forged state is not a way round the switch: the callback bounces it.
    const forged = await pickScenario(
      `${process.env.BACKEND_URL ?? "https://api.qa.restaunax.com"}/api/social-media/fake-consent?state=forged`,
      "facebook",
      "pageWithInstagram"
    );
    expect(forged.connectError).toBe("expired");

    // "Ask us to connect" is an add-on request of kind CONNECT.
    if (!(await addonRequestsLive(adminToken))) {
      test.info().annotations.push({
        type: "partial",
        description: "add-on requests not on QA: ask-to-connect not checked",
      });
      return;
    }
    const ask = await ownerAddonRequestRaw(otherToken, otherRid, {
      feature: "SOCIAL_MEDIA",
      kind: "CONNECT",
      note: `${tag} Joe's Page`,
    });
    expect(ask.status).toBe(201);
    const data = ask.data.data as Rec;
    expect(data).toMatchObject({ feature: "SOCIAL_MEDIA", kind: "CONNECT" });
    // Asking again answers the open one.
    const again = await ownerAddonRequestRaw(otherToken, otherRid, {
      feature: "SOCIAL_MEDIA",
      kind: "CONNECT",
    });
    expect(again.status).toBe(200);
    expect((again.data.data as Rec).id).toBe(data.id);
    // HQ sees it.
    const hq = await adminAddonsRaw(adminToken, "GET", "/requests?status=OPEN");
    if (hq.status === 200 && data.status === "OPEN") {
      expect(JSON.stringify(hq.data)).toContain(data.id as string);
    }
    const cancel = await ownerAddonRequestCancelRaw(
      otherToken,
      otherRid,
      data.id as string
    );
    expect(cancel.status).toBe(200);
  });
});
