# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/owner/06-orders.spec.ts >> Owner — Orders Tab >> TC-248: Export → Current View downloads a CSV of exactly the filtered orders
- Location: tests/dashboard/owner/06-orders.spec.ts:1188:7

# Error details

```
Error: management GET https://api.qa.restaunax.com/api/order/statistics/management/5f12beef-c34c-4316-a601-d228eaa3b2ef?page=1&limit=10&sortBy=createdAt&sortDirection=desc&search=Seed1c559d13&status=PENDING → 401: {"error":"ACCESS_TOKEN_EXPIRED","message":"Your access token has expired. Please log in again."}
```

# Test source

```ts
  352 |     detailSheet()
  353 |       .getByText(label, { exact: true })
  354 |       .locator("xpath=following-sibling::*[1]");
  355 |   const itemsHeading = () =>
  356 |     detailSheet().getByRole("heading", { name: /^Order Items \(\d+\)$/ });
  357 |   const itemRow = (itemName: string) =>
  358 |     detailSheet().locator("tbody tr").filter({ hasText: itemName }).first();
  359 |   const specialInstructionsValue = () =>
  360 |     orderInfoValue("Special Instructions:");
  361 | 
  362 |   // Customer Info tab: value <p> precedes its caption ("Customer Name" /
  363 |   // "Phone Number" / "Email Address").
  364 |   const customerInfoValue = (caption: string) =>
  365 |     detailSheet()
  366 |       .getByText(caption, { exact: true })
  367 |       .locator("xpath=preceding-sibling::p[1]");
  368 |   // Delivery Info tab: two <p> lines precede the "Delivery Address" caption.
  369 |   const deliveryAddressLines = () =>
  370 |     detailSheet()
  371 |       .getByText("Delivery Address", { exact: true })
  372 |       .locator("xpath=preceding-sibling::p");
  373 |   const deliveryNotesValue = () =>
  374 |     detailSheet()
  375 |       .getByText("Delivery Notes:", { exact: true })
  376 |       .locator("xpath=following-sibling::p[1]");
  377 |   const selfDeliveredNote = () =>
  378 |     detailSheet().getByText("Delivered by the restaurant", { exact: true });
  379 | 
  380 |   // Progress stepper (hidden for CANCELLED/REFUNDED).
  381 |   const orderProgressHeading = () =>
  382 |     detailSheet().getByRole("heading", { name: "Order Progress" });
  383 |   // MUI puts the state classes on the StepLabel's <span class="MuiStepLabel-label">.
  384 |   const completedSteps = () =>
  385 |     detailSheet().locator(".MuiStepLabel-label.Mui-completed");
  386 |   const activeStepLabel = () =>
  387 |     detailSheet().locator(".MuiStepLabel-label.Mui-active");
  388 | 
  389 |   // ── Cancel dialog extras ─────────────────────────────────────────────────
  390 |   const keepOrderButton = () =>
  391 |     cancelRefundDialog().getByRole("button", { name: "Keep Order" });
  392 |   // Unpaid orders: the confirm button reads "Cancel Order" (same text as the
  393 |   // sheet's trigger button) — MUST stay scoped to the nested dialog.
  394 |   const confirmCancelUnpaidButton = () =>
  395 |     cancelRefundDialog().getByRole("button", {
  396 |       name: "Cancel Order",
  397 |       exact: true,
  398 |     });
  399 |   const refundInfoAlert = () =>
  400 |     cancelRefundDialog().getByText(/will be refunded/i);
  401 |   const cancelSuccessAlert = () =>
  402 |     page.getByText("Order cancelled successfully", { exact: true });
  403 | 
  404 |   // ── Network helpers (assert on the request/response, not on virtualised
  405 |   // DataGrid cells) ────────────────────────────────────────────────────────
  406 |   interface OrderRow {
  407 |     id: string;
  408 |     status: string;
  409 |     paymentStatus?: string;
  410 |     orderType?: string;
  411 |     total?: number | string;
  412 |     receiptNumber?: string;
  413 |     orderNumber?: number | null;
  414 |     phone?: string | null;
  415 |     email?: string | null;
  416 |     firstName?: string | null;
  417 |     lastName?: string | null;
  418 |     customer?: {
  419 |       phone?: string | null;
  420 |       email?: string | null;
  421 |       firstName?: string | null;
  422 |       lastName?: string | null;
  423 |     } | null;
  424 |   }
  425 |   interface ManagementResponse {
  426 |     url: URL;
  427 |     query: URLSearchParams;
  428 |     json: {
  429 |       orders: OrderRow[];
  430 |       totalCount: number;
  431 |       page: number;
  432 |       limit: number;
  433 |       totalPages: number;
  434 |     };
  435 |   }
  436 |   const waitForManagementResponse = async (
  437 |     trigger: () => Promise<unknown>,
  438 |     predicate: (query: URLSearchParams) => boolean = () => true
  439 |   ): Promise<ManagementResponse> => {
  440 |     const [response] = await Promise.all([
  441 |       page.waitForResponse((r) => {
  442 |         if (
  443 |           !/\/api\/order\/statistics\/management\//.test(r.url()) ||
  444 |           r.request().method() !== "GET"
  445 |         )
  446 |           return false;
  447 |         return predicate(new URL(r.url()).searchParams);
  448 |       }),
  449 |       trigger(),
  450 |     ]);
  451 |     if (!response.ok()) {
> 452 |       throw new Error(
      |             ^ Error: management GET https://api.qa.restaunax.com/api/order/statistics/management/5f12beef-c34c-4316-a601-d228eaa3b2ef?page=1&limit=10&sortBy=createdAt&sortDirection=desc&search=Seed1c559d13&status=PENDING → 401: {"error":"ACCESS_TOKEN_EXPIRED","message":"Your access token has expired. Please log in again."}
  453 |         `management GET ${response.url()} → ${response.status()}: ${(await response.text()).slice(0, 300)}`
  454 |       );
  455 |     }
  456 |     const url = new URL(response.url());
  457 |     return { url, query: url.searchParams, json: await response.json() };
  458 |   };
  459 | 
  460 |   const waitForStatusPut = async (trigger: () => Promise<unknown>) => {
  461 |     const [response] = await Promise.all([
  462 |       page.waitForResponse(
  463 |         (r) =>
  464 |           /\/api\/order\/orderId\/.+\/status/.test(r.url()) &&
  465 |           r.request().method() === "PUT" &&
  466 |           // An expired access token answers 401; the dashboard refreshes it
  467 |           // and sends the PUT again. That second answer is the one to read
  468 |           // (TC-244 took the 401 in the 2026-12-03 nightly).
  469 |           r.status() !== 401
  470 |       ),
  471 |       trigger(),
  472 |     ]);
  473 |     expect(response.ok()).toBe(true);
  474 |     return response.json() as Promise<Record<string, unknown>>;
  475 |   };
  476 | 
  477 |   const waitForCancelPut = async (trigger: () => Promise<unknown>) => {
  478 |     const [response] = await Promise.all([
  479 |       page.waitForResponse(
  480 |         (r) =>
  481 |           /\/api\/order\/statistics\/cancel\//.test(r.url()) &&
  482 |           r.request().method() === "PUT"
  483 |       ),
  484 |       trigger(),
  485 |     ]);
  486 |     expect(response.ok()).toBe(true);
  487 |     return response.json() as Promise<Record<string, unknown>>;
  488 |   };
  489 | 
  490 |   // `startDate`: the answer for that range, not a refresh of the one on screen
  491 |   // landing first (the page refetches when orders arrive).
  492 |   const waitForStatsResponse = async (
  493 |     trigger: () => Promise<unknown>,
  494 |     startDate?: string
  495 |   ) => {
  496 |     const [response] = await Promise.all([
  497 |       page.waitForResponse(
  498 |         (r) =>
  499 |           /\/api\/order\/statistics\/restaurantId\//.test(r.url()) &&
  500 |           r.request().method() === "GET" &&
  501 |           (!startDate ||
  502 |             new URL(r.url()).searchParams.get("startDate") === startDate)
  503 |       ),
  504 |       trigger(),
  505 |     ]);
  506 |     expect(response.ok()).toBe(true);
  507 |     const url = new URL(response.url());
  508 |     return {
  509 |       query: url.searchParams,
  510 |       json: (await response.json()) as Record<string, unknown>,
  511 |     };
  512 |   };
  513 | 
  514 |   return {
  515 |     navigateToOrdersTab,
  516 |     searchInput,
  517 |     filtersButton,
  518 |     emptyStateMessage,
  519 |     assertOrdersTabLoaded,
  520 |     assertTableColumnVisible,
  521 |     columnHeaders,
  522 |     searchOrders,
  523 |     openFilters,
  524 |     assertFilterPanelVisible,
  525 |     filterPanel,
  526 |     statusFilter,
  527 |     selectStatusFilter,
  528 |     assertStatusFilterValue,
  529 |     applyFilters,
  530 |     resetFilters,
  531 |     exportButton,
  532 |     firstOrderRow,
  533 |     openFirstOrderDetail,
  534 |     assertOrderDetailVisible,
  535 |     assertOrderDetailHasItemsAndTotal,
  536 |     closeOrderDetail,
  537 |     gotoOrderDetail,
  538 |     markAsNextButton,
  539 |     clickMarkAsNext,
  540 |     cancelOrderButton,
  541 |     openCancelDialog,
  542 |     cancelRefundDialog,
  543 |     assertRefundCopyVisible,
  544 |     cancelReasonInput,
  545 |     confirmCancelAndRefundButton,
  546 |     confirmCancelAndRefund,
  547 |     toolbar,
  548 |     searchModeBanner,
  549 |     clearSearchButton,
  550 |     clearSearchIcon,
  551 |     filterCountChip,
  552 |     typeFilter,
```