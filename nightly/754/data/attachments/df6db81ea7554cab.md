# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/owner/api-addon-billing.spec.ts >> Add-on billing — Add-ons page, requests, refusals, RestauNax Team, payroll headcount (API) >> TC-781: every per-location service is a row with its terms in fields; each one can be requested or says 'talk to us'
- Location: tests/dashboard/owner/api-addon-billing.spec.ts:309:7

# Error details

```
Error: MENU_TVS

expect(received).toEqual(expected) // deep equality

- Expected  - 0
+ Received  + 1

@@ -19,8 +19,9 @@
    "pendingAdd",
    "pendingRemove",
    "replaces",
    "requestAddonId",
    "source",
+   "trial",
    "trialEndsAt",
    "trialKind",
  ]
```

# Test source

```ts
  228 |   };
  229 |   const fulfil = async (requestId: string, body: Rec = {}) => {
  230 |     const r = await adminAddonsRaw(
  231 |       adminToken,
  232 |       "POST",
  233 |       `/requests/${requestId}/fulfil`,
  234 |       body
  235 |     );
  236 |     expect(r.status, JSON.stringify(r.data)).toBe(200);
  237 |     return r.data.data as Rec;
  238 |   };
  239 | 
  240 |   /** Take every SEED_FEATURES add-on off the seed now, and drop its open requests. */
  241 |   const resetSeed = async () => {
  242 |     if (!seedId || !adminToken) return;
  243 |     const listed = await adminAddonsRaw<Rec[]>(
  244 |       adminToken,
  245 |       "GET",
  246 |       `/restaurants/${seedId}`
  247 |     );
  248 |     for (const a of list(listed.data)) {
  249 |       const feature = String((a.addon as Rec | null)?.feature ?? "");
  250 |       if (a.isActive && a.activeInstanceId && SEED_FEATURES.includes(feature))
  251 |         await adminAddonsRaw(
  252 |           adminToken,
  253 |           "DELETE",
  254 |           `/restaurants/instances/${String(a.activeInstanceId)}`
  255 |         );
  256 |     }
  257 |     if (!live || !seedToken) return;
  258 |     for (const r of await hqList("OPEN")) {
  259 |       const feature = String((r.addon as Rec | null)?.feature ?? "");
  260 |       if (
  261 |         (r.restaurant as Rec | null)?.id === seedId &&
  262 |         SEED_FEATURES.includes(feature)
  263 |       )
  264 |         await ownerAddonRequestCancelRaw(seedToken, seedId, String(r.id));
  265 |     }
  266 |   };
  267 | 
  268 |   test.beforeAll(async () => {
  269 |     test.setTimeout(180_000);
  270 |     if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
  271 |     adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
  272 |     const tenant = await createSecondOwner(adminToken, `${runId}a`, {
  273 |       alwaysFresh: true,
  274 |     });
  275 |     const other = await createSecondOwner(adminToken, `${runId}b`, {
  276 |       alwaysFresh: true,
  277 |     });
  278 |     if (!tenant.restaurantId || !other.restaurantId)
  279 |       throw new Error("[api-addon-billing] no tenant");
  280 |     restaurantId = tenant.restaurantId;
  281 |     ownerToken = tenant.accessToken;
  282 |     ownerEmail = tenant.email;
  283 |     otherId = other.restaurantId;
  284 |     otherOwner = other.accessToken;
  285 |     live = await addonRequestsLive(adminToken);
  286 |     stage6 = live && (await probeRequestFlowStage6(adminToken));
  287 |     if (OWNER_EMAIL && OWNER_PASSWORD) {
  288 |       seedToken = (await apiLogin(OWNER_EMAIL, OWNER_PASSWORD)).accessToken;
  289 |       seedId = readSharedState().restaurantId;
  290 |     }
  291 |     if (live) await resetSeed();
  292 |     if (seedId) tvPricing = await probeMenuTvPricingTerms(adminToken, seedId);
  293 |   });
  294 | 
  295 |   test.afterAll(async () => {
  296 |     test.setTimeout(120_000);
  297 |     if (live) await resetSeed().catch(() => {});
  298 |     for (const id of [restaurantId, otherId]) {
  299 |       if (adminToken && id)
  300 |         await deleteTestRestaurant(adminToken, id).catch(() => {});
  301 |     }
  302 |   });
  303 | 
  304 |   test.beforeEach(async () => {
  305 |     await allure.label("feature", "Add-on billing");
  306 |     await allure.label("severity", "critical");
  307 |   });
  308 | 
  309 |   test("TC-781: every per-location service is a row with its terms in fields; each one can be requested or says 'talk to us'", async () => {
  310 |     requireAddonRequests(live);
  311 |     const data = await rows();
  312 |     expect(data).toMatchObject({
  313 |       canRequest: true,
  314 |       subscriptionStatus: null,
  315 |       payrollBilling: null,
  316 |     });
  317 |     expect(data).not.toHaveProperty("canPurchase");
  318 |     const features = list(data.features);
  319 |     expect(features.map((f) => f.feature)).toEqual(
  320 |       expect.arrayContaining(["TEAM_BUNDLE", "PAYROLL", "ACCOUNTING_SYNC"])
  321 |     );
  322 |     // Packaging v3: Team's parts are not products of their own.
  323 |     for (const part of ["SCHEDULING", "TIP_MANAGEMENT", "TIMECARDS"])
  324 |       expect(features.map((f) => f.feature)).not.toContain(part);
  325 |     const offers: string[] = [];
  326 |     for (const f of features) {
  327 |       const at = String(f.feature);
> 328 |       expect(Object.keys(f).sort(), at).toEqual([...ROW_FIELDS].sort());
      |                                         ^ Error: MENU_TVS
  329 |       expect(f.source, at).toBeNull();
  330 |       expect(f, at).toMatchObject({
  331 |         canRequestRemove: false,
  332 |         activeAddonId: null,
  333 |         pendingAdd: null,
  334 |         pendingRemove: null,
  335 |         replaces: [],
  336 |       });
  337 |       if (f.offer) {
  338 |         offers.push(at);
  339 |         expect(Object.keys(f.offer as Rec)).toEqual(
  340 |           expect.arrayContaining(OFFER_FIELDS)
  341 |         );
  342 |         // One trial per feature, ever: a fresh restaurant is still eligible.
  343 |         if ((f.offer as Rec).trialDays)
  344 |           expect((f.offer as Rec).trialEligible).toBe(true);
  345 |         expect(f, at).toMatchObject({
  346 |           canRequestAdd: true,
  347 |           requestAddonId: (f.offer as Rec).addonId,
  348 |           contactUs: false,
  349 |         });
  350 |       } else {
  351 |         // No price in the catalog: "talk to us", never a disabled button.
  352 |         expect(f, at).toMatchObject({
  353 |           canRequestAdd: false,
  354 |           requestAddonId: null,
  355 |           contactUs: true,
  356 |         });
  357 |       }
  358 |     }
  359 |     // The selfServe switch is gone: every active flat add-on in the catalog
  360 |     // is offered (QA's catalog has one for each back-office service).
  361 |     expect(offers).toEqual(expect.arrayContaining(["TEAM_BUNDLE", "PAYROLL"]));
  362 |     for (const a of list(data.addons)) {
  363 |       for (const gone of GONE_FIELDS) expect(a).not.toHaveProperty(gone);
  364 |       expect(a).toMatchObject({ pendingAdd: null, pendingRemove: null });
  365 |       expect(typeof a.canRequestAdd).toBe("boolean");
  366 |       expect(typeof a.canRequestRemove).toBe("boolean");
  367 |     }
  368 |     test.info().annotations.push({
  369 |       type: "catalogue",
  370 |       description: `requestable on QA: ${offers.join(", ") || "none"}`,
  371 |     });
  372 |   });
  373 | 
  374 |   test("TC-782: the old buy/remove routes are gone (404); a request is refused in words; another owner can't look or ask", async () => {
  375 |     requireAddonRequests(live);
  376 |     const offer = (row(await rows(), "TEAM_BUNDLE")?.offer as Rec).addonId;
  377 |     expect(offer, "QA's catalog offers RestauNax Team").toBeTruthy();
  378 | 
  379 |     // The old owner purchase and removal no longer exist.
  380 |     expect(
  381 |       (
  382 |         await ownerAddonsRaw(ownerToken, restaurantId, "POST", {
  383 |           addonId: offer,
  384 |         })
  385 |       ).status
  386 |     ).toBe(404);
  387 |     expect(
  388 |       (await ownerAddonRemoveRaw(ownerToken, restaurantId, ZERO_ID)).status
  389 |     ).toBe(404);
  390 | 
  391 |     const refused = async (body: Rec, status: number, message: string) => {
  392 |       const r = await ownerAddonRequestRaw(ownerToken, restaurantId, body);
  393 |       expect(r.status, JSON.stringify(r.data)).toBe(status);
  394 |       expect(r.data.message).toBe(message);
  395 |     };
  396 |     await refused({}, 400, MSG.invalid);
  397 |     await refused({ addonId: offer, kind: "BUY" }, 400, MSG.invalid);
  398 |     await refused({ addonId: ZERO_ID, kind: "ADD" }, 404, MSG.addonNotFound);
  399 |     await refused({ addonId: offer, kind: "REMOVE" }, 400, MSG.notOn);
  400 |     const unknown = await ownerAddonRequestCancelRaw(
  401 |       ownerToken,
  402 |       restaurantId,
  403 |       ZERO_ID
  404 |     );
  405 |     expect(unknown.status).toBe(404);
  406 |     expect(unknown.data.message).toBe(MSG.requestNotFound);
  407 | 
  408 |     // Another restaurant's owner can neither look nor ask; HQ's list is HQ's.
  409 |     expect((await ownerAddonsRaw(otherOwner, restaurantId, "GET")).status).toBe(
  410 |       403
  411 |     );
  412 |     expect(
  413 |       (
  414 |         await ownerAddonRequestRaw(otherOwner, restaurantId, {
  415 |           addonId: offer,
  416 |           kind: "ADD",
  417 |         })
  418 |       ).status
  419 |     ).toBe(403);
  420 |     expect(
  421 |       (await ownerAddonRequestCancelRaw(otherOwner, restaurantId, ZERO_ID))
  422 |         .status
  423 |     ).toBe(403);
  424 |     expect(
  425 |       (await adminAddonsRaw(ownerToken, "GET", "/requests?status=OPEN")).status
  426 |     ).toBe(403);
  427 |   });
  428 | 
```