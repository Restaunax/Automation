/**
 * api-addon-trials.spec.ts — free trials HQ starts (RestauNax branch
 * docs/addon-trials-design, docs/superpowers/specs/2026-12-09-addon-trials-design.md,
 * ADDON_BILLING.md G4). TC-2340..2346. No browser; the screens are
 * addon-trials-ui.spec.ts (TC-2347, TC-2348).
 *
 * HQ turns an add-on on with `trial: { lengthDays | lengthMonths, endMode }`
 * (only a `tryable` add-on: Reservations), from the restaurant's add-ons or by
 * fulfilling the owner's request. END = it turns off at the end unless the
 * owner keeps it; CONTINUE = it bills unless they say Don't keep it. The owner
 * answers on their add-ons row (`trial` block, `trial-decision`); HQ lists
 * running and ended trials and can extend a running one. Owners can't start a
 * trial any more (no trial fields on their offer).
 *
 * A trial needs a live subscription and is once per feature per restaurant,
 * ever, so each trial gets its own throwaway restaurant on a Stripe TEST-mode
 * plan (utils/addonTrialsApi.ts `liveSubscriptionTenant`):
 *   A: END, 14 days, from HQ's add-ons → extended → Keep it → ended: still on.
 *   B: CONTINUE, 1 month, by fulfilling the owner's request, no answer →
 *      ended: still on.
 *   C: END, 30 days, online booking open → reminder → Don't keep it → ended:
 *      Reservations off for the owner and the booking page closed.
 * "Ended" is the e2e support action `addon-trial-end` (the real sweep for that
 * one trial), never a wait.
 *
 * Deploy gate: `RELEASED_ON_QA.addonTrials` (probe: GET
 * /api/admin/addons/trials answers 200). Off until the RestauNax PR is merged
 * and on QA; flip it once this file is green there. Serial. `@addon-trials`.
 */
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { requireEnv } from "../../../utils/envGate";
import { generateRunId } from "../../../utils/testData";
import {
  apiLogin,
  apiRequestRaw,
  createSecondOwner,
  deleteTestRestaurant,
  ownerAddonRequestRaw,
} from "../../../utils/apiHelper";
import {
  RESERVATIONS,
  FREE_TRIAL,
  closeTenant,
  isTrialRemainder,
  netUsd,
  reservationsItem,
  upcomingInvoiceLines,
  dayFromNow,
  extendTrialRaw,
  featuresOf,
  hqAttachRaw,
  hqReservationsRow,
  hqTrialOf,
  liveSubscriptionTenant,
  openOnlineBooking,
  ownerAddonsPage,
  ownerRow,
  publicAvailabilityRaw,
  trialDecisionRaw,
  type LiveTenant,
} from "../../../utils/addonTrialsApi";
import { addonTrialEndsIn, endAddonTrial } from "../../../utils/e2eSupport";
import { waitForEmail } from "../../../utils/emailHelper";
import { probeAddonTrials, requireRelease } from "../../../utils/releaseGate";

type Rec = Record<string, any>;

const DAY = 86_400_000;
const MAILPIT = !!process.env.MAILPIT_BASE_URL;
/** The owner offer fields the old owner-started trial had. */
const OLD_OFFER_TRIAL_FIELDS = ["trialDays", "trialKind", "trialEligible"];
const TRIAL_FIELDS = [
  "instanceId",
  "endsAt",
  "endMode",
  "decision",
  "priceAfterUsd",
  "canDecide",
  "summary",
];

test.describe.configure({ mode: "serial" });

test.describe("Add-on trials HQ starts: start, extend, keep, don't keep, the end (API) @addon-trials", () => {
  requireEnv(
    ["ADMIN_EMAIL", "ADMIN_PASSWORD"],
    "the file mints its own restaurants and plans"
  );

  const runId = generateRunId();
  let adminToken = "";
  let present = false;
  let a: LiveTenant | null = null;
  let b: LiveTenant | null = null;
  let c: LiveTenant | null = null;
  let strangerToken = "";
  let strangerRestaurant = "";
  let addonId = "";
  /** Each tenant's trial: HQ's trial id and the add-on instance it is on. */
  const trialOf: Record<
    "a" | "b" | "c",
    { trialId: string; instanceId: string }
  > = {
    a: { trialId: "", instanceId: "" },
    b: { trialId: "", instanceId: "" },
    c: { trialId: "", instanceId: "" },
  };

  const need = (t: LiveTenant | null, name: string): LiveTenant => {
    expect(t, `tenant ${name} was set up`).toBeTruthy();
    return t!;
  };
  const trialRow = async (t: LiveTenant): Promise<Rec | null> =>
    (ownerRow(await ownerAddonsPage(t.ownerToken, t.restaurantId), RESERVATIONS)
      ?.trial as Rec | null) ?? null;

  // ── What Stripe will bill (the owner's upcoming invoice, line by line) ──
  /** In the trial: Reservations is on the invoice at $0 under "Free trial". */
  const expectFreeDuringTrial = async (t: LiveTenant) => {
    const lines = await upcomingInvoiceLines(t.ownerToken, t.restaurantId);
    const item = reservationsItem(lines);
    expect(item, "Reservations is on the subscription").toBeTruthy();
    expect(item!.discountNames).toContain(FREE_TRIAL);
    for (const l of lines.filter((x) => x.feature === RESERVATIONS))
      expect(netUsd(l), JSON.stringify(l)).toBe(0);
    expect(lines.filter(isTrialRemainder)).toEqual([]);
  };
  /** Kept: the line bills without the trial coupon, and the rest of this
   *  period is a pending "(after the free trial)" line. */
  const expectBillingStarted = async (t: LiveTenant) => {
    const lines = await upcomingInvoiceLines(t.ownerToken, t.restaurantId);
    const item = reservationsItem(lines);
    expect(item, "Reservations is still on the subscription").toBeTruthy();
    expect(item!.discountNames).not.toContain(FREE_TRIAL);
    expect(netUsd(item!)).toBeGreaterThan(0);
    const remainder = lines.filter(isTrialRemainder);
    expect(remainder, JSON.stringify(lines)).toHaveLength(1);
    expect(remainder[0]!.amountUsd).toBeGreaterThan(0);
  };
  /** Not kept: Reservations is off the subscription and nothing is charged
   *  for it (no remainder, no line that nets above $0). */
  const expectNothingBilled = async (t: LiveTenant) => {
    const lines = await upcomingInvoiceLines(t.ownerToken, t.restaurantId);
    expect(reservationsItem(lines), JSON.stringify(lines)).toBeUndefined();
    expect(lines.filter(isTrialRemainder)).toEqual([]);
    for (const l of lines.filter((x) => x.feature === RESERVATIONS))
      expect(netUsd(l), JSON.stringify(l)).toBeLessThanOrEqual(0);
  };

  test.beforeAll(async () => {
    test.setTimeout(300_000);
    adminToken = (
      await apiLogin(process.env.ADMIN_EMAIL!, process.env.ADMIN_PASSWORD!)
    ).accessToken;
    present = await probeAddonTrials(adminToken);
    if (!present) return;
    // allSettled: a tenant that did go live is kept for afterAll's cleanup
    // even when another one failed (a failed one cleans itself up).
    const made = await Promise.allSettled(
      ["a", "b", "c"].map((k) =>
        liveSubscriptionTenant(adminToken, `${runId}${k}`)
      )
    );
    const ok = (r: PromiseSettledResult<LiveTenant>) =>
      r.status === "fulfilled" ? r.value : null;
    a = ok(made[0]!);
    b = ok(made[1]!);
    c = ok(made[2]!);
    const failed = made.find(
      (r): r is PromiseRejectedResult => r.status === "rejected"
    );
    if (failed) throw failed.reason;
    if (!a) throw new Error("[api-addon-trials] no tenant A");
    const stranger = await createSecondOwner(adminToken, `${runId}s`, {
      alwaysFresh: true,
    });
    strangerToken = stranger.accessToken;
    strangerRestaurant = stranger.restaurantId ?? "";
    addonId = String(
      (await hqReservationsRow(adminToken, a.restaurantId)).addon.id
    );
  });

  test.afterAll(async () => {
    test.setTimeout(180_000);
    for (const t of [a, b, c]) if (t) await closeTenant(adminToken, t);
    if (strangerRestaurant)
      await deleteTestRestaurant(adminToken, strangerRestaurant).catch(
        () => {}
      );
  });

  test.beforeEach(async () => {
    requireRelease("addonTrials", present);
    await allure.label("feature", "Add-on trials");
    await allure.label("severity", "critical");
  });

  test("TC-2340: HQ starts an END trial of Reservations: only Reservations can be tried, bad terms are refused, the owner sees the trial with its price after and no trial of their own", async () => {
    const t = need(a, "A");
    // Only Reservations is tryable in the catalog.
    const catalog = await apiRequestRaw<Rec[]>(
      "GET",
      "/api/admin/addons/catalog",
      undefined,
      adminToken
    );
    expect(catalog.status).toBe(200);
    for (const row of catalog.data as Rec[])
      expect(row.tryable, String(row.feature)).toBe(
        row.feature === RESERVATIONS
      );

    const before = await hqReservationsRow(adminToken, t.restaurantId);
    expect(before).toMatchObject({ isActive: false, trialed: false });

    // Bad terms: refused in words before anything is attached.
    for (const bad of [
      { lengthDays: 0, endMode: "END" },
      { lengthDays: 91, endMode: "END" },
      { lengthMonths: 4, endMode: "END" },
      { lengthDays: 14, lengthMonths: 1, endMode: "END" },
      { lengthDays: 14, endMode: "SOMETIMES" },
      { endMode: "END" },
    ]) {
      const res = await hqAttachRaw(adminToken, t.restaurantId, addonId, bad);
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect(String(res.data?.message ?? res.data?.error)).not.toMatch(
        /^error:|addon\.trial/
      );
    }
    expect(await featuresOf(t.ownerToken, t.restaurantId)).not.toContain(
      RESERVATIONS
    );

    // Reservations is on offer, and the owner's row carries no trial of its
    // own any more.
    const offer = ownerRow(
      await ownerAddonsPage(t.ownerToken, t.restaurantId),
      RESERVATIONS
    );
    expect(offer, "Reservations is on offer").toMatchObject({
      status: "AVAILABLE",
      canRequestAdd: true,
      trial: null,
    });
    for (const gone of OLD_OFFER_TRIAL_FIELDS)
      expect(offer).not.toHaveProperty(gone);

    const started = Date.now();
    const res = await hqAttachRaw(adminToken, t.restaurantId, addonId, {
      lengthDays: 14,
      endMode: "END",
    });
    expect(res.status, JSON.stringify(res.data)).toBe(201);
    const instance = res.data as Rec;
    const endsAt = Date.parse(String(instance.trialEndsAt));
    // Local midnight of the 14th day in the restaurant's zone.
    expect(endsAt).toBeGreaterThan(started + 13 * DAY);
    expect(endsAt).toBeLessThan(started + 15 * DAY + DAY / 24);

    expect(await featuresOf(t.ownerToken, t.restaurantId)).toContain(
      RESERVATIONS
    );
    const row = ownerRow(
      await ownerAddonsPage(t.ownerToken, t.restaurantId),
      RESERVATIONS
    )!;
    expect(row).toMatchObject({
      status: "ACTIVE",
      activeInstanceId: instance.id,
    });
    const trial = row.trial as Rec;
    expect(Object.keys(trial).sort()).toEqual([...TRIAL_FIELDS].sort());
    expect(trial).toMatchObject({
      instanceId: instance.id,
      endMode: "END",
      decision: null,
      canDecide: true,
    });
    expect(Date.parse(trial.endsAt)).toBe(endsAt);
    expect(trial.priceAfterUsd).toBeGreaterThan(0);

    await expectFreeDuringTrial(t);

    // HQ: the row says it was tried, the trial is in Running.
    expect(await hqReservationsRow(adminToken, t.restaurantId)).toMatchObject({
      isActive: true,
      trialed: true,
    });
    const hq = await hqTrialOf(adminToken, "running", t.restaurantId);
    expect(hq).toMatchObject({
      feature: RESERVATIONS,
      endMode: "END",
      decision: null,
      endedAt: null,
      outcome: null,
    });
    trialOf.a = {
      trialId: String(hq!.trialId),
      instanceId: String(instance.id),
    };
  });

  test("TC-2341: HQ extends a running trial: an earlier or past end is refused, a later one moves the owner's date too", async () => {
    const t = need(a, "A");
    const { trialId } = trialOf.a;
    expect(trialId, "TC-2340 started A's trial").not.toBe("");
    const current = Date.parse(String((await trialRow(t))!.endsAt));

    for (const endsAt of [
      new Date(current - DAY).toISOString(),
      new Date(current).toISOString(),
      new Date(Date.now() - DAY).toISOString(),
      "not a date",
    ]) {
      const res = await extendTrialRaw(adminToken, trialId, endsAt);
      expect(res.status, endsAt).toBe(400);
    }
    const unknown = await extendTrialRaw(
      adminToken,
      "00000000-0000-4000-8000-000000000000",
      new Date(current + 7 * DAY).toISOString()
    );
    expect(unknown.status).toBe(404);
    const owner = await extendTrialRaw(
      t.ownerToken,
      trialId,
      new Date(current + 7 * DAY).toISOString()
    );
    expect(owner.status).toBe(403);

    const later = new Date(current + 7 * DAY).toISOString();
    const res = await extendTrialRaw(adminToken, trialId, later);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data?.message).toBe("Trial extended.");
    expect(Date.parse(String(res.data?.data?.endsAt))).toBe(Date.parse(later));
    expect(Date.parse(String((await trialRow(t))!.endsAt))).toBe(
      Date.parse(later)
    );
  });

  test("TC-2342: the owner keeps it: a stranger and a bad answer are refused; Keep is saved; at the end it stays on and the answer can't change", async () => {
    const t = need(a, "A");
    const { trialId, instanceId } = trialOf.a;
    expect(instanceId, "TC-2340 started A's trial").not.toBe("");

    const stranger = await trialDecisionRaw(
      strangerToken,
      t.restaurantId,
      instanceId,
      "KEEP"
    );
    expect(stranger.status).toBe(403);
    const bad = await trialDecisionRaw(
      t.ownerToken,
      t.restaurantId,
      instanceId,
      "MAYBE"
    );
    expect(bad.status).toBe(400);
    const unknown = await trialDecisionRaw(
      t.ownerToken,
      t.restaurantId,
      "00000000-0000-4000-8000-000000000000",
      "KEEP"
    );
    expect(unknown.status).toBe(404);

    const kept = await trialDecisionRaw(
      t.ownerToken,
      t.restaurantId,
      instanceId,
      "KEEP"
    );
    expect(kept.status, JSON.stringify(kept.data)).toBe(200);
    expect(kept.data?.data?.decision).toBe("KEEP");
    // Resolved text naming the product and the price after.
    expect(String(kept.data?.message)).toMatch(/\$\d/);
    expect(String(kept.data?.message)).not.toMatch(/addonBilling\./);
    expect(await trialRow(t)).toMatchObject({ decision: "KEEP" });
    expect(
      await hqTrialOf(adminToken, "running", t.restaurantId)
    ).toMatchObject({ decision: "KEEP" });

    const ended = await endAddonTrial(trialId);
    expect(ended).toMatchObject({
      decision: "KEEP",
      endMode: "END",
      canceledAt: null,
    });
    expect(ended.endedAt).toBeTruthy();

    // Kept: still on, now billing; no trial left to answer.
    expect(await featuresOf(t.ownerToken, t.restaurantId)).toContain(
      RESERVATIONS
    );
    const row = ownerRow(
      await ownerAddonsPage(t.ownerToken, t.restaurantId),
      RESERVATIONS
    )!;
    expect(row).toMatchObject({ status: "ACTIVE", trial: null });
    await expectBillingStarted(t);
    expect(await hqTrialOf(adminToken, "ended", t.restaurantId)).toMatchObject({
      outcome: "KEPT",
      decision: "KEEP",
    });
    expect(
      await hqTrialOf(adminToken, "running", t.restaurantId)
    ).toBeUndefined();

    const late = await trialDecisionRaw(
      t.ownerToken,
      t.restaurantId,
      instanceId,
      "DONT_KEEP"
    );
    expect(late.status).toBe(409);
    expect(late.data?.code).toBe("TRIAL_OVER");
    const extend = await extendTrialRaw(
      adminToken,
      trialId,
      new Date(Date.now() + 30 * DAY).toISOString()
    );
    expect(extend.status).toBe(409);
  });

  test("TC-2343: HQ fulfils the owner's request with a CONTINUE trial; with no answer it keeps going and bills at the end", async () => {
    const t = need(b, "B");
    const asked = await ownerAddonRequestRaw(t.ownerToken, t.restaurantId, {
      addonId,
      kind: "ADD",
    });
    expect([200, 201], JSON.stringify(asked.data)).toContain(asked.status);
    const requestId = String((asked.data?.data as Rec).id);

    const bad = await apiRequestRaw<Rec>(
      "POST",
      `/api/admin/addons/requests/${requestId}/fulfil`,
      { trial: { lengthMonths: 0, endMode: "CONTINUE" } },
      adminToken
    );
    expect(bad.status).toBe(400);

    const started = Date.now();
    const res = await apiRequestRaw<{ data?: Rec }>(
      "POST",
      `/api/admin/addons/requests/${requestId}/fulfil`,
      {
        billingInterval: "monthly",
        trial: { lengthMonths: 1, endMode: "CONTINUE" },
      },
      adminToken
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const result = res.data?.data as Rec;
    expect(result).toMatchObject({ status: "DONE", outcome: "added" });
    const endsAt = Date.parse(String(result.trialEndsAt));
    expect(endsAt).toBeGreaterThan(started + 27 * DAY);
    expect(endsAt).toBeLessThan(started + 32 * DAY);

    const trial = (await trialRow(t))!;
    expect(trial).toMatchObject({
      endMode: "CONTINUE",
      decision: null,
      canDecide: true,
    });
    const hq = await hqTrialOf(adminToken, "running", t.restaurantId);
    expect(hq).toMatchObject({ endMode: "CONTINUE", decision: null });
    trialOf.b = {
      trialId: String(hq!.trialId),
      instanceId: String(trial.instanceId),
    };

    await expectFreeDuringTrial(t);
    const ended = await endAddonTrial(trialOf.b.trialId);
    expect(ended).toMatchObject({
      endMode: "CONTINUE",
      decision: null,
      canceledAt: null,
    });
    expect(ended.endedAt).toBeTruthy();
    expect(await featuresOf(t.ownerToken, t.restaurantId)).toContain(
      RESERVATIONS
    );
    expect(
      ownerRow(
        await ownerAddonsPage(t.ownerToken, t.restaurantId),
        RESERVATIONS
      )
    ).toMatchObject({ status: "ACTIVE", trial: null });
    expect(await hqTrialOf(adminToken, "ended", t.restaurantId)).toMatchObject({
      outcome: "KEPT",
    });
    await expectBillingStarted(t);
  });

  test("TC-2344: a trial ending soon emails the owner the reminder, with Keep it and Don't keep it links to their add-ons page @email", async () => {
    const t = need(c, "C");
    const started = Date.now();
    const res = await hqAttachRaw(adminToken, t.restaurantId, addonId, {
      lengthDays: 30,
      endMode: "END",
    });
    expect(res.status, JSON.stringify(res.data)).toBe(201);
    const instanceId = String((res.data as Rec).id);
    expect(Date.parse(String((res.data as Rec).trialEndsAt))).toBeGreaterThan(
      started + 29 * DAY
    );
    const hq = await hqTrialOf(adminToken, "running", t.restaurantId);
    expect(hq, "C's trial is in HQ's Running list").toBeTruthy();
    trialOf.c = { trialId: String(hq!.trialId), instanceId };

    const asked = new Date();
    const reminded = await addonTrialEndsIn(trialOf.c.trialId, 12 * 60);
    expect(
      reminded.oneDayReminderSentAt ?? reminded.reminderSentAt,
      "a reminder went out"
    ).toBeTruthy();

    test.skip(!MAILPIT, "MAILPIT_BASE_URL is not set");
    const mail = await waitForEmail(t.email, {
      subjectPattern: /free trial of .+ ends on|prueba gratis/i,
      notBefore: asked,
      timeoutMs: 60_000,
    });
    const body = `${mail.html_body}\n${mail.text_body}`;
    for (const choice of ["keep", "dontKeep"])
      expect(body).toMatch(
        new RegExp(
          `section=addons(&|&amp;)trial=${instanceId}(&|&amp;)choice=${choice}`
        )
      );
  });

  test("TC-2345: the owner doesn't keep it: at the end Reservations turns off, the booking page closes and nothing more can be answered", async () => {
    const t = need(c, "C");
    const { trialId, instanceId } = trialOf.c;
    expect(trialId, "TC-2344 started C's trial").not.toBe("");

    // During the trial the booking page is open.
    await openOnlineBooking(t.ownerToken, t.restaurantId, runId);
    const open = await publicAvailabilityRaw(t.restaurantId, dayFromNow(2));
    expect(open.status, JSON.stringify(open.data)).toBe(200);

    const answer = await trialDecisionRaw(
      t.ownerToken,
      t.restaurantId,
      instanceId,
      "DONT_KEEP"
    );
    expect(answer.status, JSON.stringify(answer.data)).toBe(200);
    expect(answer.data?.data?.decision).toBe("DONT_KEEP");
    // Answered, not applied: still on until the end.
    expect(await featuresOf(t.ownerToken, t.restaurantId)).toContain(
      RESERVATIONS
    );

    await expectFreeDuringTrial(t);

    const asked = new Date();
    const ended = await endAddonTrial(trialId);
    expect(ended).toMatchObject({ decision: "DONT_KEEP", endMode: "END" });
    expect(ended.endedAt).toBeTruthy();
    expect(ended.canceledAt).toBeTruthy();

    expect(await featuresOf(t.ownerToken, t.restaurantId)).not.toContain(
      RESERVATIONS
    );
    const row = ownerRow(
      await ownerAddonsPage(t.ownerToken, t.restaurantId),
      RESERVATIONS
    )!;
    expect(row).toMatchObject({ status: "AVAILABLE", trial: null });
    await expectNothingBilled(t);
    // It can be asked for again (Reservations stays on offer).
    expect(row.canRequestAdd).toBe(true);

    const closed = await publicAvailabilityRaw(t.restaurantId, dayFromNow(2));
    expect(closed.status).toBe(403);
    expect(closed.data?.errorCode).toBe("RESERVATIONS_NOT_ENABLED");

    expect(await hqTrialOf(adminToken, "ended", t.restaurantId)).toMatchObject({
      outcome: "ENDED",
      decision: "DONT_KEEP",
    });
    expect(await hqReservationsRow(adminToken, t.restaurantId)).toMatchObject({
      isActive: false,
      trialed: true,
    });

    const late = await trialDecisionRaw(
      t.ownerToken,
      t.restaurantId,
      instanceId,
      "KEEP"
    );
    expect([404, 409]).toContain(late.status);

    if (MAILPIT) {
      const mail = await waitForEmail(t.email, {
        subjectPattern: /trial of .+ has ended|prueba/i,
        notBefore: asked,
        timeoutMs: 60_000,
      });
      expect(mail.subject).toMatch(/Reservations|Reservas/);
    }
  });

  test("TC-2346: a restaurant gets one trial of a feature: HQ sees it was tried, and turning it on again starts no trial", async () => {
    const t = need(c, "C");
    expect(trialOf.c.trialId, "TC-2345 ended C's trial").not.toBe("");
    const res = await hqAttachRaw(adminToken, t.restaurantId, addonId, {
      lengthDays: 14,
      endMode: "END",
    });
    expect(res.status, JSON.stringify(res.data)).toBe(201);
    expect((res.data as Rec).trialEndsAt ?? null).toBeNull();
    expect(await trialRow(t)).toBeNull();
    expect(
      await hqTrialOf(adminToken, "running", t.restaurantId)
    ).toBeUndefined();
  });
});
