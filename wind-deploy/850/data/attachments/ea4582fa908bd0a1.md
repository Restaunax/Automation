# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: customer/24-app-problems-wind.spec.ts >> Website (wind) — app problem reporting @app-problems >> TC-2515: a card step that never answers sends NO_RESPONSE for pay
- Location: tests/customer/24-app-problems-wind.spec.ts:325:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 1
Received: 0

Call Log:
- Timeout 20000ms exceeded while waiting on the predicate
```

# Test source

```ts
  246 |         .find((b) => b.problems.some((p) => p.id === report.id))!;
  247 |       expect(batch).toMatchObject({ v: 1, app: "wind" });
  248 |       expect(batch.sessionKey, "the browsing session's key").toMatch(
  249 |         /^[0-9a-f-]{36}$/
  250 |       );
  251 |       expectContractKeysOnly(batch);
  252 |     });
  253 | 
  254 |     await allure.step(
  255 |       "Nothing the customer typed left the device",
  256 |       async () => {
  257 |         expectNothingPersonal(watch.bodies(), who);
  258 |       }
  259 |     );
  260 | 
  261 |     await allure.step("HQ lists it: one person, nothing personal", async () => {
  262 |       const row = await waitForHqProblem(
  263 |         tenant.adminToken,
  264 |         (r) => r.code === code,
  265 |         { app: "wind" }
  266 |       );
  267 |       expect(row).toMatchObject({
  268 |         kind: "ERROR_SHOWN",
  269 |         screen: "checkout",
  270 |         action: "place_order",
  271 |         people: 1,
  272 |       });
  273 |       const detail = await getAppProblemRaw(tenant.adminToken, row.id);
  274 |       expect(detail.status).toBe(200);
  275 |       expectNothingPersonal([JSON.stringify(detail.data)], who);
  276 |     });
  277 |   });
  278 | 
  279 |   test("TC-2514: an order create that never answers: the site gives up, says so, and reports it once", async ({
  280 |     page,
  281 |   }) => {
  282 |     test.setTimeout(120_000);
  283 |     const who = person();
  284 |     const watch = watchProblemReports(page);
  285 |     const broken = await breakOrderCreate(page, "hanging");
  286 | 
  287 |     try {
  288 |       const checkout = await reachCheckout(page, who);
  289 |       await checkout.clickProceedToPayment();
  290 |       await expect.poll(() => broken.calls()).toBe(1);
  291 | 
  292 |       // wind's HTTP client gives up after 10 seconds: that is an outcome, so
  293 |       // the customer sees a message and the report is that message, not a
  294 |       // NO_RESPONSE (the 30-second attempt ended at the 10-second answer).
  295 |       await expect(page.getByText(GIVE_UP_MESSAGE).first()).toBeVisible({
  296 |         timeout: 20_000,
  297 |       });
  298 |       const sent = await watch
  299 |         .waitFor((p) => p.action === "place_order", 15_000)
  300 |         .catch(() => null);
  301 |       requireReporting(!!sent);
  302 |       expect(sent).toMatchObject({
  303 |         kind: "ERROR_SHOWN",
  304 |         screen: "checkout",
  305 |         action: "place_order",
  306 |         method: "POST",
  307 |         route: ORDER_ROUTE,
  308 |         message: GIVE_UP_MESSAGE,
  309 |       });
  310 |       expect(sent!.status ?? null, "no answer, so no HTTP status").toBeNull();
  311 | 
  312 |       // Past the 30-second attempt: no STUCK follows an answered attempt.
  313 |       // eslint-disable-next-line playwright/no-wait-for-timeout -- proving that nothing MORE is sent takes waiting out the window
  314 |       await page.waitForTimeout(25_000);
  315 |       expect(
  316 |         watch.problems().map((p) => `${p.kind}/${p.action}/${p.code}`),
  317 |         "one report, and no NO_RESPONSE after the message"
  318 |       ).toEqual([`ERROR_SHOWN/place_order/${sent!.code ?? null}`]);
  319 |       expectNothingPersonal(watch.bodies(), who);
  320 |     } finally {
  321 |       await broken.release();
  322 |     }
  323 |   });
  324 | 
  325 |   test("TC-2515: a card step that never answers sends NO_RESPONSE for pay", async ({
  326 |     page,
  327 |   }) => {
  328 |     test.setTimeout(150_000);
  329 |     await needStripe();
  330 |     const who = person();
  331 |     const watch = watchProblemReports(page);
  332 |     // Stripe's payment-method call, for this page only: the first thing
  333 |     // Complete Order sends once the 30-second `pay` attempt has started.
  334 |     const held: Route[] = [];
  335 |     await page.route(/api\.stripe\.com\/v1\/payment_methods/, (route) => {
  336 |       if (route.request().method() !== "POST") return route.continue();
  337 |       held.push(route);
  338 |     });
  339 | 
  340 |     try {
  341 |       const checkout = await reachCheckout(page, who);
  342 |       await checkout.clickProceedToPayment();
  343 |       await checkout.assertPaymentSectionVisible();
  344 |       await checkout.fillStripeCard(STRIPE_CARDS.VISA_SUCCESS);
  345 |       await checkout.completeOrder();
> 346 |       await expect.poll(() => held.length, { timeout: 20_000 }).toBe(1);
      |                                                                 ^ Error: expect(received).toBe(expected) // Object.is equality
  347 | 
  348 |       const sent = await watch
  349 |         .waitFor((p) => p.kind === "STUCK", 50_000)
  350 |         .catch(() => null);
  351 |       requireReporting(!!sent);
  352 |       expect(sent).toMatchObject({
  353 |         kind: "STUCK",
  354 |         screen: "checkout",
  355 |         action: "pay",
  356 |         code: "NO_RESPONSE",
  357 |       });
  358 |       expectNothingPersonal(watch.bodies(), who);
  359 |     } finally {
  360 |       for (const r of held.splice(0)) await r.abort("timedout").catch(() => {});
  361 |     }
  362 |   });
  363 | 
  364 |   /**
  365 |    * The reporting endpoint broken for this page, the first order create
  366 |    * answering 500 (so the site has a report to send, and tries), then the
  367 |    * customer presses again and pays with a real Stripe test card.
  368 |    */
  369 |   const payWithReportingBroken = async (page: Page, mode: BreakMode) => {
  370 |     await needStripe();
  371 | 
  372 |     const who = person();
  373 |     const watch = watchProblemReports(page);
  374 |     const release = await breakProblemReports(page, mode);
  375 |     const broken = await breakOrderCreate(page, "500", {
  376 |       times: 1,
  377 |       body: {
  378 |         success: false,
  379 |         message: SERVER_MESSAGE,
  380 |         errorCode: e2eCode(runId, `wind_${mode}`),
  381 |       },
  382 |     });
  383 |     const confirmation = createCustomerOrderConfirmationPage(page);
  384 | 
  385 |     try {
  386 |       const checkout = await reachCheckout(page, who);
  387 | 
  388 |       await allure.step("The first try fails and is reported", async () => {
  389 |         await checkout.clickProceedToPayment();
  390 |         await expect(page.getByText(SERVER_MESSAGE).first()).toBeVisible({
  391 |           timeout: 20_000,
  392 |         });
  393 |         const tried = await expect
  394 |           .poll(() => watch.attempts(), { timeout: 15_000 })
  395 |           .toBeGreaterThan(0)
  396 |           .then(() => true)
  397 |           .catch(() => false);
  398 |         // The paid order below is asserted whether or not the site reports.
  399 |         if (releasePresent("appProblemsWind", tried))
  400 |           await allure.parameter("report attempts", String(watch.attempts()));
  401 |       });
  402 | 
  403 |       await allure.step(
  404 |         `With the reporting endpoint ${mode}, the order is paid`,
  405 |         async () => {
  406 |           await checkout.clickProceedToPayment();
  407 |           await checkout.assertPaymentSectionVisible();
  408 |           expect(broken.calls()).toBe(2);
  409 |           await checkout.fillStripeCard(STRIPE_CARDS.VISA_SUCCESS);
  410 |           await checkout.completeOrder();
  411 |           await confirmation.assertConfirmed();
  412 |           await confirmation.assertCustomerName(who.firstName);
  413 |         }
  414 |       );
  415 |     } finally {
  416 |       await release();
  417 |     }
  418 |   };
  419 | 
  420 |   test("TC-2516: with the reporting endpoint blocked, a paid order still completes", async ({
  421 |     page,
  422 |   }) => {
  423 |     test.setTimeout(150_000);
  424 |     await payWithReportingBroken(page, "blocked");
  425 |   });
  426 | 
  427 |   test("TC-2517: with the reporting endpoint hanging, a paid order still completes", async ({
  428 |     page,
  429 |   }) => {
  430 |     test.setTimeout(150_000);
  431 |     await payWithReportingBroken(page, "hanging");
  432 |   });
  433 | });
  434 | 
```