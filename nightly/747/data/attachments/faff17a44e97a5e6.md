# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: pos/20-online-waitlist.spec.ts >> POS — Online waitlist (phase 4) @reservations-phase4 >> TC-1159: place in line — the manage view counts only those ahead and moves up when someone leaves; a booking row carries nulls
- Location: tests/pos/20-online-waitlist.spec.ts:378:7

# Error details

```
Error: An unexpected error occurred. Please try again later.

expect(received).toBe(expected) // Object.is equality

Expected: 201
Received: 500
```

# Test source

```ts
  1   | /**
  2   |  * 20-online-waitlist.spec.ts — "join the line from your phone" (reservations
  3   |  * phase 4, Contract A), real HTTP. Spec: restaunax/docs/features/
  4   |  * TABLE_RESERVATIONS.md → online waitlist.
  5   |  *
  6   |  * What it pins (TC-1155 → TC-1167, TC-1235 → TC-1238): off by default, the add-on gate, the table
  7   |  * guard, settings validation, the public status order (disabled → paused →
  8   |  * closed → party_too_large → wait_too_long → open), join + replay + refusals,
  9   |  * the join text, duplicate phone (no link in the body), place in line and quote
  10  |  * on the manage view, leaving the line, and the host's pause from POS + owner.
  11  |  *
  12  |  * Own tenants, gated on `probeReservationsPhase4` → RELEASED_ON_QA.reservationsPhase4.
  13  |  */
  14  | import * as allure from "allure-js-commons";
  15  | import { test, expect } from "../../fixtures/base";
  16  | import { generateGuestPhone, generateRunId } from "../../utils/testData";
  17  | import { localDateKey } from "../../utils/dealSchedule";
  18  | import {
  19  |   BACKEND_URL,
  20  |   createPublicReservationRaw,
  21  |   getPublicAvailabilityRaw,
  22  |   cancelManagedReservationRaw,
  23  |   createPinStaffTabletRaw,
  24  |   deactivateTabletDevice,
  25  |   deleteTestRestaurant,
  26  |   getHostRaw,
  27  |   getManagedReservationRaw,
  28  |   getReservationSettingsOwnerRaw,
  29  |   notifyReservationTabletRaw,
  30  |   putReservationSettingsOwnerRaw,
  31  |   setBusinessHoursApi,
  32  |   tabletStaffSignIn,
  33  | } from "../../utils/apiHelper";
  34  | import {
  35  |   probeReservationsPhase4,
  36  |   RELEASED_ON_QA,
  37  |   requireRelease,
  38  | } from "../../utils/releaseGate";
  39  | import {
  40  |   errorCode,
  41  |   getPublicWaitlistRaw,
  42  |   joinPublicWaitlistRaw,
  43  |   mintPhase4Tenant,
  44  |   msg,
  45  |   onlinePauseOwnerRaw,
  46  |   onlinePauseTabletRaw,
  47  |   unwrap,
  48  |   type Phase4Tenant,
  49  | } from "../../utils/reservationPhase4Api";
  50  | import { e2eSupportOn, smsTypesOf } from "../../utils/e2eSupport";
  51  | 
  52  | const CREDS_OK = !!process.env.ADMIN_EMAIL && !!process.env.ADMIN_PASSWORD;
  53  | 
  54  | test.describe("POS — Online waitlist (phase 4) @reservations-phase4", () => {
  55  |   test.skip(!CREDS_OK, "ADMIN creds needed (the file mints its own tenants)");
  56  | 
  57  |   const runId = generateRunId();
  58  |   let t: Phase4Tenant;
  59  |   let bare: Phase4Tenant;
  60  |   let onStack = false;
  61  |   let seq = 100;
  62  |   const phone = () => generateGuestPhone(runId, ++seq);
  63  |   /** Everyone this file put in line, so each test starts on an empty line. */
  64  |   const inLine: string[] = [];
  65  | 
  66  |   const settings = (patch: Record<string, unknown>) =>
  67  |     putReservationSettingsOwnerRaw(t.token, t.restaurantId, patch);
  68  | 
  69  |   const joinBody = (extra: Record<string, unknown> = {}) => ({
  70  |     partySize: 2,
  71  |     guestName: `Online Guest ${runId}`,
  72  |     guestPhone: phone(),
  73  |     clientRequestId: `req-${runId}-${++seq}`,
  74  |     ...extra,
  75  |   });
  76  | 
  77  |   const tokenOf = (manageUrl: string) => manageUrl.split("/").pop() as string;
  78  | 
  79  |   const join = async (extra: Record<string, unknown> = {}) => {
  80  |     const res = await joinPublicWaitlistRaw(t.restaurantId, joinBody(extra));
> 81  |     expect(res.status, msg(res.data)).toBe(201);
      |                                       ^ Error: An unexpected error occurred. Please try again later.
  82  |     const data = unwrap(res);
  83  |     inLine.push(tokenOf(data.manageUrl));
  84  |     return data;
  85  |   };
  86  | 
  87  |   const emptyTheLine = async () => {
  88  |     for (const token of inLine.splice(0))
  89  |       await cancelManagedReservationRaw(token).catch(() => {});
  90  |   };
  91  | 
  92  |   test.beforeAll(async () => {
  93  |     if (!CREDS_OK) return;
  94  |     t = await mintPhase4Tenant(runId, { label: "wl" });
  95  |     bare = await mintPhase4Tenant(runId, { label: "wlbare", addOn: false });
  96  |     onStack = await probeReservationsPhase4(t.token, t.restaurantId);
  97  |   });
  98  | 
  99  |   test.afterAll(async () => {
  100 |     for (const tenant of [t, bare]) {
  101 |       if (!tenant) continue;
  102 |       await deactivateTabletDevice(
  103 |         tenant.adminToken,
  104 |         tenant.restaurantId,
  105 |         tenant.deviceId
  106 |       ).catch(() => {});
  107 |       await deleteTestRestaurant(tenant.adminToken, tenant.restaurantId).catch(
  108 |         () => {}
  109 |       );
  110 |     }
  111 |   });
  112 | 
  113 |   test.beforeEach(async () => {
  114 |     await allure.label("feature", "Reservations — online waitlist");
  115 |     requireRelease("reservationsPhase4", onStack);
  116 |     // A failed test restarts the worker and beforeAll mints a fresh tenant, so
  117 |     // everything past the switch's own tests turns it on again.
  118 |     if (!/TC-123[567]\b/.test(test.info().title))
  119 |       await settings({ onlineWaitlistEnabled: true });
  120 |   });
  121 | 
  122 |   test("TC-1235: off by default — settings read off, the public status is disabled and a join is refused", async () => {
  123 |     const read = await getReservationSettingsOwnerRaw(t.token, t.restaurantId);
  124 |     const s = unwrap(read);
  125 |     expect(s.onlineWaitlistEnabled).toBe(false);
  126 |     expect(s.onlineWaitlistMaxWaitMinutes).toBeNull();
  127 |     expect(s.onlineWaitlistMaxPartySize).toBeNull();
  128 |     expect(s.onlineWaitlistPausedAt).toBeNull();
  129 |     expect(s.onlineWaitlistPausedUntil).toBeNull();
  130 | 
  131 |     const status = await getPublicWaitlistRaw(t.restaurantId, 2);
  132 |     expect(status.status).toBe(200);
  133 |     expect(unwrap(status).status).toBe("disabled");
  134 |     expect(unwrap(status).quoteMinutes).toBeNull();
  135 | 
  136 |     const refused = await joinPublicWaitlistRaw(t.restaurantId, joinBody());
  137 |     expect(refused.status).toBe(403);
  138 |     expect(errorCode(refused.data)).toBe("WAITLIST_DISABLED");
  139 | 
  140 |     // The host board says the control stays hidden.
  141 |     const host = await getHostRaw(t.tabletToken, t.managerSession);
  142 |     expect((host.data as any).onlineWaitlist.enabled).toBe(false);
  143 |   });
  144 | 
  145 |   test("TC-1236: without the add-on, the public status reads disabled (not an error) and a join or a pause answers 403 RESERVATIONS_NOT_ENABLED", async () => {
  146 |     // Apps read the status on launch: a restaurant that doesn't offer a
  147 |     // waitlist is not an error (RestauNax b09705706). Before that change the
  148 |     // read answered 403 like the writes; that answer is accepted only until
  149 |     // RELEASED_ON_QA.waitlistStatusWithoutAddon is flipped.
  150 |     const status = await getPublicWaitlistRaw(bare.restaurantId, 2);
  151 |     if (status.status === 403 && !RELEASED_ON_QA.waitlistStatusWithoutAddon) {
  152 |       expect(errorCode(status.data)).toBe("RESERVATIONS_NOT_ENABLED");
  153 |     } else {
  154 |       expect(status.status, JSON.stringify(status.data)).toBe(200);
  155 |       expect(status.data).toMatchObject({
  156 |         success: true,
  157 |         data: {
  158 |           status: "disabled",
  159 |           quoteMinutes: null,
  160 |           partiesAhead: 0,
  161 |           maxPartySize: null,
  162 |           restaurantPhone: null,
  163 |         },
  164 |       });
  165 |     }
  166 | 
  167 |     const refused = await joinPublicWaitlistRaw(bare.restaurantId, joinBody());
  168 |     expect(refused.status).toBe(403);
  169 |     expect(errorCode(refused.data)).toBe("RESERVATIONS_NOT_ENABLED");
  170 | 
  171 |     const pause = await onlinePauseTabletRaw(
  172 |       bare.tabletToken,
  173 |       bare.managerSession,
  174 |       { minutes: 30 }
  175 |     );
  176 |     expect(pause.status).toBe(403);
  177 |     expect(errorCode(pause.data)).toBe("RESERVATIONS_NOT_ENABLED");
  178 |     const ownerPause = await onlinePauseOwnerRaw(
  179 |       bare.token,
  180 |       bare.restaurantId,
  181 |       { minutes: 30 }
```