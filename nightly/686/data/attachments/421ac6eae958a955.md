# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/owner/api-orders-authz.spec.ts >> Owner — Orders API auth & tenant isolation >> TC-226: the anonymous all-orders dump GET /api/order/now is gone @smoke
- Location: tests/dashboard/owner/api-orders-authz.spec.ts:115:7

# Error details

```
Error: API POST /api/order/new/restaurantId/5f12beef-c34c-4316-a601-d228eaa3b2ef → 400: {"success":false,"message":"One of the items in your cart is no longer available.","errorCode":"ORDER_VALIDATION_FAILED","errorId":"1f9a0280-4003-4f85-bf0c-3f9abd586619"}
```

# Test source

```ts
  3167 |  *      which reports, the owner Orders tab and the POS feed all exclude.
  3168 |  *   2. PUT the status to an included status (default CONFIRMED) with an
  3169 |  *      owner/admin token — the status endpoint validates only allowlist
  3170 |  *      membership (no source-state check), so INITIALIZED→CONFIRMED is accepted.
  3171 |  *      Pass `status: null` to skip this step.
  3172 |  *
  3173 |  * Money is SERVER-AUTHORITATIVE (pricing engine, verified 2026-08-15):
  3174 |  *   • subtotal = the item's real DB price (claimed subtotal only has to clear
  3175 |  *     the floor; a higher claim is ignored — TC-142 evidence 2026-07-11);
  3176 |  *   • tax is RECOMPUTED from the restaurant's tax config (opts.tax ignored);
  3177 |  *   • tip is honoured; deliveryFee is honoured only for DELIVERY and > 0;
  3178 |  *   • total may include a processing fee if the restaurant opted in.
  3179 |  * So the returned SeededOrder carries the recorded values — assert against
  3180 |  * those (e.g. `formatCurrency(order.total)`), never a hand-computed sum.
  3181 |  *
  3182 |  * A DELIVERY seed always carries a NON-ZERO delivery fee (default
  3183 |  * DEFAULT_SEED_DELIVERY_FEE): since RestauNax 2026-10-21
  3184 |  * (Service/pricing/deliveryFeeGuard.ts, UBER_DIRECT.md "A DELIVERY order must
  3185 |  * carry its quoted fee") order creation refuses a DELIVERY body with no fee
  3186 |  * (400 `delivery_fee_missing`) — Uber never quotes $0, so a $0 fee means the
  3187 |  * address was never priced. A fee with no quote id is still accepted (logged
  3188 |  * as order_delivery_without_quote). The old 400 → retry-with-$0 fallback for
  3189 |  * an unsupported delivery-tax state is gone too: delivery-fee tax is never
  3190 |  * refused any more (78fd8f7ff), and $0 is now the refused value.
  3191 |  *
  3192 |  * Contact fields (firstName/lastName/email/phone/specialInstructions) are
  3193 |  * persisted as an on-order snapshot AND on the Customer row, so search by any
  3194 |  * of them works. Phone must follow the NANP rule documented on SeedOrderOpts.
  3195 |  *
  3196 |  * The order's createdAt is "now", so it lands in the current business day.
  3197 |  * There is no order-delete API — seeded orders are permanent QA residue;
  3198 |  * tests must assert on their OWN rows / on DELTAS, never absolute totals.
  3199 |  */
  3200 | /** The delivery fee a DELIVERY seed carries when the caller names none. */
  3201 | export const DEFAULT_SEED_DELIVERY_FEE = 4.99;
  3202 | 
  3203 | export async function createSeededOrder(
  3204 |   ownerToken: string,
  3205 |   restaurantId: string,
  3206 |   item: SeedOrderItem,
  3207 |   opts: SeedOrderOpts = {}
  3208 | ): Promise<SeededOrder> {
  3209 |   const quantity = opts.quantity ?? 1;
  3210 |   const subtotal = opts.subtotal ?? item.price * quantity;
  3211 |   const tax = opts.tax ?? 0;
  3212 |   const tip = opts.tip ?? 0;
  3213 |   const orderType = opts.orderType ?? "PICKUP";
  3214 |   const status = opts.status === undefined ? "CONFIRMED" : opts.status;
  3215 |   const seed = opts.guest
  3216 |     ? {}
  3217 |     : {
  3218 |         email:
  3219 |           opts.customerEmail ??
  3220 |           `autoseed_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@restaunax-test.com`,
  3221 |         phone: opts.customerPhone ?? "5552000000",
  3222 |         firstName: opts.firstName ?? "Auto",
  3223 |         lastName: opts.lastName ?? "Seed",
  3224 |       };
  3225 | 
  3226 |   const buildBody = (deliveryFee: number) => ({
  3227 |     orderType,
  3228 |     subtotal,
  3229 |     tax,
  3230 |     deliveryFee,
  3231 |     tip,
  3232 |     total: opts.total ?? subtotal + tax + tip + deliveryFee,
  3233 |     ...(opts.guest
  3234 |       ? {}
  3235 |       : {
  3236 |           customerEmail: seed.email,
  3237 |           customerPhone: seed.phone,
  3238 |           firstName: seed.firstName,
  3239 |           lastName: seed.lastName,
  3240 |         }),
  3241 |     ...(opts.specialInstructions
  3242 |       ? { specialInstructions: opts.specialInstructions }
  3243 |       : {}),
  3244 |     ...(opts.deliveryAddress ? { deliveryAddress: opts.deliveryAddress } : {}),
  3245 |     orderItems: [
  3246 |       {
  3247 |         menuItemId: item.menuItemId,
  3248 |         menuItemName: item.name,
  3249 |         quantity,
  3250 |         price: item.price,
  3251 |       },
  3252 |     ],
  3253 |   });
  3254 | 
  3255 |   const requestedFee =
  3256 |     opts.deliveryFee ??
  3257 |     (orderType === "DELIVERY" ? DEFAULT_SEED_DELIVERY_FEE : 0);
  3258 |   const deliveryFeeApplied = orderType === "DELIVERY" && requestedFee > 0;
  3259 |   const res = await apiRequestRaw<{ order?: SeededOrder } & SeededOrder>(
  3260 |     "POST",
  3261 |     `/api/order/new/restaurantId/${restaurantId}`,
  3262 |     buildBody(requestedFee)
  3263 |   );
  3264 |   if (!res.ok) {
  3265 |     const detail =
  3266 |       typeof res.data === "string" ? res.data : JSON.stringify(res.data);
> 3267 |     throw new Error(
       |           ^ Error: API POST /api/order/new/restaurantId/5f12beef-c34c-4316-a601-d228eaa3b2ef → 400: {"success":false,"message":"One of the items in your cart is no longer available.","errorCode":"ORDER_VALIDATION_FAILED","errorId":"1f9a0280-4003-4f85-bf0c-3f9abd586619"}
  3268 |       `API POST /api/order/new/restaurantId/${restaurantId} → ${res.status}: ${detail || "(no body)"}`
  3269 |     );
  3270 |   }
  3271 |   const data = res.data;
  3272 |   const order = (data.order ?? (data as SeededOrder)) as SeededOrder;
  3273 |   if (status !== null) {
  3274 |     await updateOrderStatus(ownerToken, order.id, status);
  3275 |   }
  3276 |   return {
  3277 |     ...order,
  3278 |     status: status ?? order.status,
  3279 |     seed,
  3280 |     deliveryFeeApplied,
  3281 |   };
  3282 | }
  3283 | 
  3284 | // ── Owner order-management API (Layer-1 contract tests) ─────────────────────
  3285 | //
  3286 | // Raw (non-throwing) wrappers around /api/order/statistics/* so specs can
  3287 | // assert status codes + bodies directly. All need an owner/admin token.
  3288 | 
  3289 | export interface OrderListParams {
  3290 |   page?: number;
  3291 |   limit?: number;
  3292 |   sortBy?: string;
  3293 |   sortDirection?: "asc" | "desc";
  3294 |   startDate?: string;
  3295 |   endDate?: string;
  3296 |   status?: string;
  3297 |   orderType?: string;
  3298 |   search?: string;
  3299 | }
  3300 | 
  3301 | export interface OrderListResponse {
  3302 |   orders: Array<
  3303 |     ApiOrder & {
  3304 |       receiptNumber?: string;
  3305 |       orderNumber?: number | null;
  3306 |       phone?: string | null;
  3307 |       email?: string | null;
  3308 |       firstName?: string | null;
  3309 |       lastName?: string | null;
  3310 |       customer?: {
  3311 |         phone?: string | null;
  3312 |         email?: string | null;
  3313 |         firstName?: string | null;
  3314 |         lastName?: string | null;
  3315 |       } | null;
  3316 |     }
  3317 |   >;
  3318 |   totalCount: number;
  3319 |   page: number;
  3320 |   limit: number;
  3321 |   totalPages: number;
  3322 | }
  3323 | 
  3324 | function toQuery(params: object): string {
  3325 |   const q = new URLSearchParams();
  3326 |   for (const [k, v] of Object.entries(params) as Array<
  3327 |     [string, string | number | undefined]
  3328 |   >) {
  3329 |     if (v !== undefined) q.set(k, String(v));
  3330 |   }
  3331 |   const s = q.toString();
  3332 |   return s ? `?${s}` : "";
  3333 | }
  3334 | 
  3335 | /** GET /api/order/statistics/management/:restaurantId — the Orders-tab grid feed. */
  3336 | export function listOrdersRaw(
  3337 |   accessToken: string,
  3338 |   restaurantId: string,
  3339 |   params: OrderListParams = {}
  3340 | ): Promise<RawResponse<OrderListResponse>> {
  3341 |   return apiRequestRaw<OrderListResponse>(
  3342 |     "GET",
  3343 |     `/api/order/statistics/management/${restaurantId}${toQuery(params)}`,
  3344 |     undefined,
  3345 |     accessToken
  3346 |   );
  3347 | }
  3348 | 
  3349 | export async function listOrders(
  3350 |   accessToken: string,
  3351 |   restaurantId: string,
  3352 |   params: OrderListParams = {}
  3353 | ): Promise<OrderListResponse> {
  3354 |   return apiRequest<OrderListResponse>(
  3355 |     "GET",
  3356 |     `/api/order/statistics/management/${restaurantId}${toQuery(params)}`,
  3357 |     undefined,
  3358 |     accessToken
  3359 |   );
  3360 | }
  3361 | 
  3362 | export interface OrderStats {
  3363 |   totalOrders: number;
  3364 |   totalRevenue: number;
  3365 |   averageOrderValue: number;
  3366 |   ordersByStatus: Array<{ status: string; count: number }>;
  3367 |   ordersByType: Array<{ type: string; count: number; revenue: number }>;
```