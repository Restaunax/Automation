/**
 * apiHelper.ts
 *
 * Direct HTTP calls to the RestauNax backend for test data setup and teardown.
 * Uses Bearer token auth — no browser required.
 * All functions throw on non-2xx responses with a clear error message.
 *
 * TOKEN LIFETIME: apiLogin() returns a raw access token that expires after
 * 15 MINUTES with no refresh path (unlike browser sessions, which carry the
 * 30-day refresh token — see utils/auth.ts). Caching a token in beforeAll is
 * fine for a normal-length spec file; never reuse one across more than ~10
 * minutes of test execution — re-login instead.
 */

import { createHmac } from "crypto";
import type { ApiBreakdown } from "./orderBreakdown";
import { oldEnoughToSweep, SWEEP_MIN_AGE_MS } from "./sweepAge";
import {
  readUsersForCleanup,
  clearUsersForCleanup,
  recordUserForCleanup,
} from "./testData";

/**
 * The affiliate agreement version a signup must accept. The backend refuses
 * POST /api/affiliates/apply without a version it knows. Keep in sync with
 * AFFILIATE_AGREEMENT_VERSION in restaunax-frontend/src/constants/affiliateAgreement.ts
 * and restaunax-backend/src/constant/affiliateAgreement.ts.
 */
const AFFILIATE_AGREEMENT_VERSION = "2026-11";

export const BACKEND_URL =
  process.env.BACKEND_URL ?? "https://api.qa.restaunax.com";

// ── Types ────────────────────────────────────────────────────────────────────

export interface ApiLoginResult {
  accessToken: string;
  userId: string;
  role: string;
  firstName: string;
  lastName: string;
}

export interface ApiRestaurant {
  id: string;
  name: string;
  /** Server-resolved IANA zone (column, then geo lookup, then default). */
  resolvedTimezone?: string | null;
  /** Hour the business day starts, restaurant-local (null = 4). */
  businessDayCutoffHour?: number | null;
}

/**
 * The restaurant's current BUSINESS day as YYYY-MM-DD — the day owner
 * reports (Analytics, Orders, Customer analytics) mean by "Today": the
 * restaurant's zone, and before its cutoff hour (default 4 AM) still the
 * previous day. Mirrors the backend's getBusinessDayBounds.
 */
export function currentBusinessDay(
  timeZone: string,
  cutoffHour?: number | null,
  now: Date = new Date()
): string {
  const cutoff =
    cutoffHour != null &&
    Number.isInteger(cutoffHour) &&
    cutoffHour >= 0 &&
    cutoffHour <= 23
      ? cutoffHour
      : 4;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  const day = new Date(`${parts.year}-${parts.month}-${parts.day}T00:00:00Z`);
  if (Number(parts.hour) % 24 < cutoff) day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

// ── Internal helpers ─────────────────────────────────────────────────────────

const REQUEST_TIMEOUT_MS = 30_000;

/**
 * Throwing wrapper around apiRequestRaw — the single fetch implementation
 * lives there; this variant turns any non-2xx into a descriptive Error.
 * Use apiRequest for setup/teardown (failures should abort loudly) and
 * apiRequestRaw-based helpers for negative tests (status is the assertion).
 */
async function apiRequest<T>(
  method: string,
  path: string,
  body?: unknown,
  accessToken?: string
): Promise<T> {
  const res = await apiRequestRaw<T>(method, path, body, accessToken);
  if (!res.ok) {
    const detail =
      typeof res.data === "string" ? res.data : JSON.stringify(res.data);
    throw new Error(
      `API ${method} ${path} → ${res.status}: ${detail || "(no body)"}`
    );
  }
  return res.data;
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Logs in via the backend API and returns the access token + basic user info.
 * Used by globalSetup and globalTeardown for data seeding / cleanup.
 */
export async function apiLogin(
  email: string,
  password: string
): Promise<ApiLoginResult> {
  const data = await apiRequest<{
    accessToken: string;
    userId: string;
    id: string;
    role: string;
    firstName: string;
    lastName: string;
    // Backend mounts auth at /login (no /api prefix); /api/login 404s on QA.
  }>("POST", "/login", { email, password });

  return {
    accessToken: data.accessToken,
    userId: data.userId ?? data.id,
    role: data.role,
    firstName: data.firstName,
    lastName: data.lastName,
  };
}

/**
 * Returns all restaurants owned by the authenticated user.
 * Uses GET /restaurant/owned — no special permissions required beyond auth.
 */
export async function getOwnerRestaurants(
  accessToken: string
): Promise<ApiRestaurant[]> {
  const data = await apiRequest<
    | ApiRestaurant[]
    | { restaurant: ApiRestaurant[] }
    | { restaurants: ApiRestaurant[] }
  >("GET", "/restaurant/owned", undefined, accessToken);
  if (Array.isArray(data)) return data;
  if ("restaurant" in data && Array.isArray(data.restaurant))
    return data.restaurant;
  if ("restaurants" in data && Array.isArray(data.restaurants))
    return data.restaurants;
  return [];
}

/**
 * Toggle a restaurant's "pass processing fee to customer" setting via the
 * settings endpoint (PUT /api/restaurantId/:id/settings). Used by the
 * processing-fee E2E to flip the fee ON/OFF around the customer-facing
 * assertion. Switching it ON needs a company-ADMIN token: since backend
 * ecd99c9d2 (2026-08-28) the key is stripped from any non-admin payload (we
 * are the merchant of record, so a surcharge is the company's call), and the
 * owner's PUT still answers 200 with nothing changed. Turning it OFF works
 * with either token.
 */
export async function setPassProcessingFee(
  accessToken: string,
  restaurantId: string,
  enabled: boolean
): Promise<void> {
  await apiRequest<unknown>(
    "PUT",
    `/api/restaurantId/${restaurantId}/settings`,
    { passProcessingFeeToCustomer: enabled },
    accessToken
  );
}

/**
 * Deletes a restaurant by ID using an admin-role token.
 * Requires ADMIN role — pass the admin access token.
 *
 * The backend decides how (RestaurantStatusService.removeRestaurant): a
 * restaurant with no orders, menus, coupons, deals, reward program, invoices
 * or payments is PURGED (hard cascade delete); anything else is only
 * ARCHIVED (soft delete, still in the database). Returns which one happened,
 * so a test that must leave nothing behind can assert "purged".
 */
/**
 * KEEP_TEST_DATA=true turns the post-run cleanup deletes below into no-ops —
 * for runs against a developer's LOCAL stack, whose database must never lose
 * rows (throwaway tenants stay behind there). QA/CI never set it.
 */
export const keepTestData = (): boolean =>
  process.env.KEEP_TEST_DATA === "true";

export async function deleteTestRestaurant(
  adminAccessToken: string,
  restaurantId: string
): Promise<"purged" | "archived" | undefined> {
  if (keepTestData()) return undefined;
  const data = await apiRequest<{ action?: "purged" | "archived" }>(
    "DELETE",
    `/api/admin/restaurants/${restaurantId}`,
    undefined,
    adminAccessToken
  );
  return data?.action;
}

/**
 * Deletes a menu item by ID. Requires auth (owner token is sufficient).
 * NOTE: this is a SOFT delete (backend sets isActive=false) — and the
 * category-delete endpoint counts soft-deleted items, so a group containing
 * one can never be deleted afterwards. Prefer permanentlyDeleteMenuItemApi
 * (admin token) when the item's category must be deletable.
 */
export async function deleteTestMenuItem(
  accessToken: string,
  menuItemId: string
): Promise<void> {
  await apiRequest<unknown>(
    "DELETE",
    `/menu/menuItemId/${menuItemId}`,
    undefined,
    accessToken
  );
}

/**
 * HARD-deletes a menu item — DELETE /menu/menuItemId/:id/permanent.
 * ADMIN role required. Unlike the soft delete, this removes the row, so the
 * item's category can subsequently be deleted.
 */
export async function permanentlyDeleteMenuItemApi(
  adminToken: string,
  menuItemId: string
): Promise<void> {
  if (keepTestData()) return;
  await apiRequest<unknown>(
    "DELETE",
    `/menu/menuItemId/${menuItemId}/permanent`,
    undefined,
    adminToken
  );
}

/**
 * Deletes a menu group by ID. Requires auth (owner token is sufficient).
 */
export async function deleteTestMenuGroup(
  accessToken: string,
  menuGroupId: string
): Promise<void> {
  if (keepTestData()) return;
  await apiRequest<unknown>(
    "DELETE",
    `/menu/group/${menuGroupId}`,
    undefined,
    accessToken
  );
}

export interface ApiMenuGroup {
  id: string;
  name?: string;
  menuItems?: ApiMenuItem[];
  /** Set by the owner menus read; the teardown sweep reads it (sweepAge.ts). */
  createdAt?: string;
}

export interface ApiMenuItem {
  id: string;
  name: string;
  price: number;
}

/**
 * GET /menu/restaurants/:restaurantId/menus — returns all menu groups with
 * their items. Used by teardown to drain a group before deleting it.
 *
 * Response shape (backend getRestaurantMenus → getMergedMenuForRestaurant):
 * { success, menus: [{ groups: [{ id, name, items: [...] }] }], chain }.
 * NOTE: an earlier version of this helper read a top-level `groups` key that
 * the endpoint never returns — it always yielded [] and the drain-before-
 * delete silently no-opped. Parse the real nested shape.
 */
export async function getRestaurantMenuGroups(
  accessToken: string,
  restaurantId: string
): Promise<ApiMenuGroup[]> {
  const data = await apiRequest<{
    menus?: {
      groups?: {
        id: string;
        name?: string;
        items?: ApiMenuItem[];
        createdAt?: string;
      }[];
    }[];
  }>("GET", `/menu/restaurants/${restaurantId}/menus`, undefined, accessToken);
  return (data.menus ?? []).flatMap((menu) =>
    (menu.groups ?? []).map((g) => ({
      id: g.id,
      name: g.name,
      menuItems: g.items ?? [],
      createdAt: g.createdAt,
    }))
  );
}

/**
 * Delete every menu item in a group, then delete the group.
 *
 * When `adminToken` is provided the items are HARD-deleted — necessary
 * because the plain item delete only soft-deletes (isActive=false), and the
 * category-delete endpoint counts soft-deleted items too, so a soft-drained
 * group still 400s with "Cannot Delete Category With Items". Without an
 * admin token the soft-delete drain is attempted, but the group delete will
 * fail if the group ever contained a (now soft-deleted) item.
 */
export async function deleteTestMenuGroupWithItems(
  accessToken: string,
  restaurantId: string,
  menuGroupId: string,
  adminToken?: string
): Promise<void> {
  const groups = await getRestaurantMenuGroups(accessToken, restaurantId);
  const group = groups.find((g) => g.id === menuGroupId);
  if (group?.menuItems?.length) {
    for (const item of group.menuItems) {
      if (adminToken) {
        await permanentlyDeleteMenuItemApi(adminToken, item.id);
      } else {
        await deleteTestMenuItem(accessToken, item.id);
      }
    }
  }
  await apiRequest<unknown>(
    "DELETE",
    `/menu/group/${menuGroupId}`,
    undefined,
    accessToken
  );
}

export async function createTestMenuGroup(
  accessToken: string,
  restaurantId: string
): Promise<ApiMenuGroup> {
  const data = await apiRequest<{ group: ApiMenuGroup }>(
    "POST",
    "/menu/group/new",
    { restaurantId, menuGroup: "Automation Items" },
    accessToken
  );
  return data.group;
}

export async function createTestMenuItem(
  accessToken: string,
  groupId: string
): Promise<ApiMenuItem> {
  const data = await apiRequest<{ menuItem: ApiMenuItem }>(
    "POST",
    "/menu/item/new",
    { name: "Automation Burger", price: 12.99, groupId },
    accessToken
  );
  return data.menuItem;
}

/**
 * Delete every automation-created menu group (name matches the UI-test naming
 * patterns) older than the sweep window (sweepAge.ts: a younger one may
 * belong to a run that is still going) — leftovers from interrupted
 * runs. Best-effort per group; never throws.
 */
export async function deleteAutomationMenuGroups(
  accessToken: string,
  restaurantId: string,
  adminToken?: string,
  namePattern = /^(Test Starters|TC45 Delete|Automation Items|Automation Menu) ?/,
  /** 0 when the pattern names only the caller's own groups (its run id). */
  minAgeMs: number = SWEEP_MIN_AGE_MS
): Promise<number> {
  const groups = await getRestaurantMenuGroups(accessToken, restaurantId);
  let deleted = 0;
  const stranded: string[] = [];
  for (const group of groups) {
    if (!group.name || !namePattern.test(group.name)) continue;
    // Another run may be using it right now (sweepAge.ts).
    if (!oldEnoughToSweep(group.createdAt, Date.now(), minAgeMs)) continue;
    try {
      await deleteTestMenuGroupWithItems(
        accessToken,
        restaurantId,
        group.id,
        adminToken
      );
      deleted++;
    } catch {
      // Almost always a pre-existing orphan: a prior run soft-deleted its item
      // (isActive=false), which the merged-menu endpoint hides, so the drain
      // can't hard-delete it and the group-delete 400s ("Cannot Delete Category
      // With Items"). We deliberately do NOT weaken the backend guard for tests,
      // so these clear only via a one-time manual admin/DB pass. Collect them and
      // log ONE summary below instead of 80+ identical warnings per run.
      stranded.push(group.id);
    }
  }
  if (stranded.length) {
    console.warn(
      `[apiHelper] ${stranded.length} legacy orphan menu group(s) could not be ` +
        `auto-deleted — pre-existing residue whose items are soft-deleted and ` +
        `invisible to the API. Not a run failure; clear once with a manual admin cleanup.`
    );
  }
  return deleted;
}

// ── Menu: deep helpers (item detail, modifiers, availability, featured,
//    chain overrides, images) ────────────────────────────────────────────────
//
// Backing routes: src/routes/menu/menu.ts + src/routes/upload/upload.ts in the
// backend; the rules each one enforces are catalogued in
// docs/MENU_TAB_TEST_STRATEGY.md §3.5. Raw variants return {status, data} for
// contract tests; throwing variants are for seeding/cleanup.

export type ModifierPricingMode =
  | "INCLUDED"
  | "ADJUSTS_PRICE"
  | "REPLACES_PRICE";

/** Body shape of a modifier as POST /menu/item/new and the `added` branch of PUT …/changes accept it. */
export interface ModifierInput {
  name: string;
  price?: number;
  isDefault?: boolean;
  allowsDuplicates?: boolean;
  outOfStock?: boolean;
  /** One level only — the backend forces child groups to INCLUDED/0 and drops grandchildren. */
  childModifierGroups?: ModifierGroupInput[];
}

export interface ModifierGroupInput {
  name: string;
  pricingMode: ModifierPricingMode;
  minSelections?: number;
  /** null/undefined = unlimited */
  maxSelections?: number | null;
  modifiers: ModifierInput[];
}

export interface CreateMenuItemOpts {
  description?: string;
  modifierGroups?: ModifierGroupInput[];
  /** Chain: stamp the item as location-only (see CHAIN_RESTAURANTS.md). */
  ownerRestaurantId?: string;
  weightOz?: number;
}

/** Full menu item as GET /menu/itemId/:id returns it (fields the suite asserts on). */
export interface ApiMenuItemDetail {
  id: string;
  name: string;
  description?: string | null;
  price: number;
  outOfStock: boolean;
  isActive: boolean;
  featured: boolean;
  ownerRestaurantId?: string | null;
  groupId: string;
  imageUrls?: Record<string, string | null> | null;
  group?: { menu?: { restaurantGroupId?: string | null } };
  modifierGroups?: ApiModifierGroup[];
}

export interface ApiModifierGroup {
  id: string;
  name: string;
  pricingMode: ModifierPricingMode;
  minSelections: number;
  maxSelections: number | null;
  sortOrder: number;
  modifiers: ApiModifier[];
}

export interface ApiModifier {
  id: string;
  name: string;
  price: number;
  isDefault: boolean;
  allowsDuplicates: boolean;
  outOfStock: boolean;
  /** Where it is off; empty = everywhere. */
  unavailableChannels?: string[];
  sortOrder: number;
  childModifierGroups?: ApiModifierGroup[];
}

/** One item as the merged-menu resolver (GET /menu/restaurants/:id/menus, customer menu) emits it. */
export interface ApiMergedMenuItem {
  id: string;
  name: string;
  price: number;
  outOfStock: boolean;
  featured?: boolean;
  isActive?: boolean;
  ownerRestaurantId?: string | null;
  source?: "CHAIN" | "RESTAURANT";
  masterPrice?: number;
  priceOverride?: number | null;
  effectivePrice?: number;
  isCarried?: boolean;
  modifierGroups?: ApiModifierGroup[];
}

export interface ApiMergedMenuGroup {
  id: string;
  name: string;
  items: ApiMergedMenuItem[];
}

export interface ApiMergedMenu {
  id: string;
  groups: ApiMergedMenuGroup[];
  source?: "CHAIN" | "RESTAURANT";
}

export interface ApiChainContext {
  groupId: string;
  ownerId: string;
  name: string;
  locationCount: number;
}

/**
 * Owner-path menu read — GET /menu/restaurants/:id/menus (public route; the
 * owner UI calls it with a token). Always `includeUncarried:true` server-side,
 * so uncarried chain items are still listed with `isCarried:false`. Pass
 * `sharedItemsOnly` for the chain-shell "all locations" view.
 */
export async function getRestaurantMenusApi(
  restaurantId: string,
  opts: { accessToken?: string; sharedItemsOnly?: boolean } = {}
): Promise<{ menus: ApiMergedMenu[]; chain: ApiChainContext | null }> {
  const qs = opts.sharedItemsOnly ? "?sharedItemsOnly=true" : "";
  const data = await apiRequest<{
    menus?: ApiMergedMenu[];
    chain?: ApiChainContext | null;
  }>(
    "GET",
    `/menu/restaurants/${restaurantId}/menus${qs}`,
    undefined,
    opts.accessToken
  );
  return { menus: data.menus ?? [], chain: data.chain ?? null };
}

export function getRestaurantMenusRaw(
  restaurantId: string
): Promise<RawResponse> {
  return apiRequestRaw("GET", `/menu/restaurants/${restaurantId}/menus`);
}

/** Flatten every item across menus/groups (owner path). */
export function flattenMenuItems(menus: ApiMergedMenu[]): ApiMergedMenuItem[] {
  return menus.flatMap((m) => (m.groups ?? []).flatMap((g) => g.items ?? []));
}

/**
 * CUSTOMER-path menu read — GET /api/order/restaurantId/:id (what template-wind
 * / the ordering app render). Uncarried chain items are DROPPED here (vs kept +
 * flagged on the owner path) and prices are the location-effective ones.
 */
export async function getPublicMenuItems(
  restaurantId: string
): Promise<ApiMergedMenuItem[]> {
  const data = await apiRequest<{ restaurant?: { menus?: ApiMergedMenu[] } }>(
    "GET",
    `/api/order/restaurantId/${restaurantId}`
  );
  return flattenMenuItems(data.restaurant?.menus ?? []);
}

/** GET /menu/itemId/:id — item + image + full modifier tree (still 200 for soft-deleted items). */
export async function getMenuItemApi(
  accessToken: string,
  menuItemId: string
): Promise<ApiMenuItemDetail> {
  const data = await apiRequest<{ item: ApiMenuItemDetail }>(
    "GET",
    `/menu/itemId/${menuItemId}`,
    undefined,
    accessToken
  );
  return data.item;
}

export function getMenuItemRaw(
  accessToken: string | undefined,
  menuItemId: string
): Promise<RawResponse<{ item?: ApiMenuItemDetail }>> {
  return apiRequestRaw(
    "GET",
    `/menu/itemId/${menuItemId}`,
    undefined,
    accessToken
  );
}

/**
 * Create a menu group with an explicit name. Chain: pass `groupId` (the
 * RestaurantGroup id) INSTEAD of restaurantId to create a shared category on
 * the chain's master menu.
 */
export async function createMenuGroupNamed(
  accessToken: string,
  name: string,
  scope: { restaurantId: string } | { groupId: string }
): Promise<ApiMenuGroup> {
  const data = await apiRequest<{ group: ApiMenuGroup }>(
    "POST",
    "/menu/group/new",
    { menuGroup: name, ...scope },
    accessToken
  );
  return data.group;
}

export function createMenuGroupRaw(
  accessToken: string | undefined,
  body: Record<string, unknown>
): Promise<RawResponse> {
  return apiRequestRaw("POST", "/menu/group/new", body, accessToken);
}

/** Create a menu item with a name/price and optional modifiers/owner stamp. */
export async function createMenuItemFull(
  accessToken: string,
  groupId: string,
  name: string,
  price: number,
  opts: CreateMenuItemOpts = {}
): Promise<ApiMenuItem> {
  const data = await apiRequest<{ menuItem: ApiMenuItem }>(
    "POST",
    "/menu/item/new",
    { name, price, groupId, ...opts },
    accessToken
  );
  return data.menuItem;
}

export function deleteMenuItemRaw(
  accessToken: string | undefined,
  menuItemId: string
): Promise<
  RawResponse<{ blockers?: { coupons: unknown[]; deals: unknown[] } }>
> {
  return apiRequestRaw(
    "DELETE",
    `/menu/menuItemId/${menuItemId}`,
    undefined,
    accessToken
  );
}

export function permanentlyDeleteMenuItemRaw(
  accessToken: string | undefined,
  menuItemId: string
): Promise<RawResponse> {
  return apiRequestRaw(
    "DELETE",
    `/menu/menuItemId/${menuItemId}/permanent`,
    undefined,
    accessToken
  );
}

export function deleteMenuGroupRaw(
  accessToken: string | undefined,
  groupId: string
): Promise<RawResponse> {
  return apiRequestRaw(
    "DELETE",
    `/menu/group/${groupId}`,
    undefined,
    accessToken
  );
}

/**
 * PUT /menu/menu-items/:id/changes — the deep editor's diff payload. Top-level
 * name/description/price plus modifierGroups {deleted:[ids], added:[groups],
 * modified:[{id,name,minSelections,maxSelections,pricingMode}]}. `menuItemId`
 * in the body must equal the param (400 otherwise).
 */
export interface MenuItemChanges {
  menuItemId: string;
  name?: string;
  description?: string;
  price?: number;
  weightOz?: number | null;
  modifierGroups?: {
    deleted?: string[];
    added?: ModifierGroupInput[];
    modified?: {
      id: string;
      name?: string;
      minSelections?: number;
      maxSelections?: number | null;
      pricingMode?: ModifierPricingMode;
    }[];
  };
}

export function applyMenuItemChangesRaw(
  accessToken: string | undefined,
  menuItemId: string,
  changes: MenuItemChanges | Record<string, unknown>
): Promise<RawResponse> {
  return apiRequestRaw(
    "PUT",
    `/menu/menu-items/${menuItemId}/changes`,
    changes,
    accessToken
  );
}

export async function applyMenuItemChanges(
  accessToken: string,
  menuItemId: string,
  changes: Omit<MenuItemChanges, "menuItemId">
): Promise<void> {
  const res = await applyMenuItemChangesRaw(accessToken, menuItemId, {
    menuItemId,
    ...changes,
  });
  if (!res.ok) {
    throw new Error(
      `PUT /menu/menu-items/${menuItemId}/changes → ${res.status}: ${JSON.stringify(res.data)}`
    );
  }
}

/** PUT /menu/menu-items/:id/modifier-order — nested id order; index becomes sortOrder. */
export function reorderModifiersRaw(
  accessToken: string | undefined,
  menuItemId: string,
  groups: {
    id: string;
    modifiers?: {
      id: string;
      childGroups?: { id: string; modifiers?: { id: string }[] }[];
    }[];
  }[]
): Promise<RawResponse> {
  return apiRequestRaw(
    "PUT",
    `/menu/menu-items/${menuItemId}/modifier-order`,
    { groups },
    accessToken
  );
}

/**
 * PATCH /menu/menu-items/:id/availability. Standalone / location-owned item →
 * writes MenuItem.outOfStock. Shared chain item → `restaurantId` REQUIRED and
 * only that location's MenuItemLocationOverride.isOutOfStock is written.
 */
export function setAvailabilityRaw(
  accessToken: string | undefined,
  menuItemId: string,
  body: { outOfStock?: boolean; restaurantId?: string }
): Promise<RawResponse> {
  return apiRequestRaw(
    "PATCH",
    `/menu/menu-items/${menuItemId}/availability`,
    body,
    accessToken
  );
}

export async function setAvailability(
  accessToken: string,
  menuItemId: string,
  outOfStock: boolean,
  restaurantId?: string
): Promise<void> {
  const res = await setAvailabilityRaw(accessToken, menuItemId, {
    outOfStock,
    ...(restaurantId ? { restaurantId } : {}),
  });
  if (!res.ok) {
    throw new Error(
      `PATCH availability ${menuItemId} → ${res.status}: ${JSON.stringify(res.data)}`
    );
  }
}

/**
 * POST /menu/menu-groups/:groupId/reset-availability. Without `restaurantId`
 * it clears the MASTER outOfStock flag for the group; with `restaurantId` (a
 * chain member's Menu tab) it clears ONLY that location's
 * MenuItemLocationOverride.isOutOfStock rows + the location's own items —
 * RestauNax #602 (2026-08-17).
 */
export function resetGroupAvailabilityRaw(
  accessToken: string | undefined,
  groupId: string,
  restaurantId?: string
): Promise<RawResponse> {
  return apiRequestRaw(
    "POST",
    `/menu/menu-groups/${groupId}/reset-availability`,
    restaurantId ? { restaurantId } : {},
    accessToken
  );
}

/** PATCH /menu/menu-items/:id/featured {featured} — standalone cap 5; chain master items chain-wide. */
export function setFeaturedRaw(
  accessToken: string | undefined,
  menuItemId: string,
  featured: boolean
): Promise<RawResponse> {
  return apiRequestRaw(
    "PATCH",
    `/menu/menu-items/${menuItemId}/featured`,
    { featured },
    accessToken
  );
}

/** PATCH /menu/menu-items/:id/price-override {restaurantId, priceOverride|null} — SHARED chain items only. */
export function setPriceOverrideRaw(
  accessToken: string | undefined,
  menuItemId: string,
  body: { restaurantId?: string; priceOverride?: number | null }
): Promise<RawResponse> {
  return apiRequestRaw(
    "PATCH",
    `/menu/menu-items/${menuItemId}/price-override`,
    body,
    accessToken
  );
}

/**
 * PATCH /menu/menu-items/:id/location-pricing — base + per-modifier overrides
 * in one transaction. `basePriceOverride` undefined = untouched, null = clear;
 * modifier `priceOverride:null` deletes that row.
 */
export function setLocationPricingRaw(
  accessToken: string | undefined,
  menuItemId: string,
  body: {
    restaurantId?: string;
    basePriceOverride?: number | null;
    modifierOverrides?: { modifierId: string; priceOverride: number | null }[];
  }
): Promise<RawResponse> {
  return apiRequestRaw(
    "PATCH",
    `/menu/menu-items/${menuItemId}/location-pricing`,
    body,
    accessToken
  );
}

/** PATCH /menu/menu-items/:id/carried {restaurantId, isCarried} — SHARED chain items only. */
export function setCarriedRaw(
  accessToken: string | undefined,
  menuItemId: string,
  body: { restaurantId?: string; isCarried?: boolean }
): Promise<RawResponse> {
  return apiRequestRaw(
    "PATCH",
    `/menu/menu-items/${menuItemId}/carried`,
    body,
    accessToken
  );
}

/** POST /menu/restaurant/clone — {sourceRestaurantId, targetRestaurantId, cloneType, …}. */
export function cloneMenuRaw(
  accessToken: string | undefined,
  body: Record<string, unknown>
): Promise<RawResponse> {
  return apiRequestRaw("POST", "/menu/restaurant/clone", body, accessToken);
}

/**
 * Multipart upload of a menu item picture — POST /upload/menu/item/picture/:id
 * (multer field `item`, applied at mount level). Uses Node's global FormData /
 * Blob; bypasses apiRequestRaw's JSON body handling on purpose.
 */
export async function uploadMenuItemImageRaw(
  accessToken: string | undefined,
  menuItemId: string,
  file: { buffer: Buffer; filename: string; mimeType: string }
): Promise<RawResponse> {
  const form = new FormData();
  form.append(
    "item",
    new Blob([new Uint8Array(file.buffer)], { type: file.mimeType }),
    file.filename
  );
  const headers: Record<string, string> = {};
  if (accessToken) headers["Authorization"] = `Bearer ${accessToken}`;
  const res = await fetch(
    `${BACKEND_URL}/upload/menu/item/picture/${menuItemId}`,
    {
      method: "POST",
      headers,
      body: form,
    }
  );
  const text = await res.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* leave as text */
  }
  return { status: res.status, ok: res.ok, data };
}

export function deleteMenuItemImageRaw(
  accessToken: string | undefined,
  menuItemId: string
): Promise<RawResponse> {
  return apiRequestRaw(
    "DELETE",
    `/upload/menu/item/picture/${menuItemId}`,
    undefined,
    accessToken
  );
}

/**
 * Public, stateless price quote — POST /api/order/:restaurantId/quote with the
 * same legacy checkout body the storefront submits ({orderItems:[{menuItemId,
 * quantity, selectedModifiers?}], orderType}). Returns {quote:{subtotal, tax,
 * amountToCharge, …}} — the server-authoritative "what will be charged", i.e.
 * the number that must reflect per-location price overrides.
 */
export interface QuoteDeal {
  dealId: string;
  quantity?: number;
  /** template-wind sends `orderDealItems`; the backend treats it as `items`. */
  items?: {
    /** The deal slot (DealItem.id) this pick fills — optional (older clients, voice). */
    dealItemId?: string;
    menuItemId: string;
    quantity?: number;
    selectedModifiers?: { modifierId: string; quantity?: number }[];
    upchargeAmount?: number;
  }[];
  /** Client-precomputed fallback; ignored the moment modifier ids are sent. */
  upchargeAmount?: number;
  /** Money the client THINKS it pays — the engine ignores it (server-authoritative). */
  dealPrice?: number;
  dealName?: string;
}

export interface QuoteResponse {
  success?: boolean;
  quote?: {
    subtotal?: number;
    itemsSubtotal?: number;
    dealsSubtotal?: number;
    couponDiscount?: number;
    discountTotal?: number;
    tax?: number;
    amountToCharge?: number;
    total?: number;
    grandTotal?: number;
    /** Card processing fee passed to the customer (credit-card case). */
    processingFee?: number;
    giftCardApplied?: number;
    /** S1 service fee (excl. its tax) and its tax, both inside tax/total. */
    serviceFee?: number;
    serviceFeeTax?: number;
    serviceFeeLabel?: string | null;
    serviceFeeNotice?: string | null;
    deals?: {
      dealId: string;
      dealName: string;
      dealPrice: number;
      quantity: number;
      upcharge: number;
      lineTotal: number;
      savings: number;
    }[];
    /** The quote's money breakdown (ORDER_MONEY_BREAKDOWN.md §4). */
    breakdown?: ApiBreakdown | null;
  };
  issues?: { code: string; severity: string; message: string }[];
  message?: string;
  errorCode?: string;
  details?: Record<string, unknown>;
}

/**
 * PUBLIC POST /api/order/:restaurantId/quote — the price the checkout will
 * charge. Accepts the legacy checkout body (orderItems / orderDeals / couponId)
 * exactly as template-wind sends it; every money field on it is ignored and
 * recomputed from the DB (server-authoritative pricing).
 */
export function quoteOrderRaw(
  restaurantId: string,
  body: {
    orderItems?: {
      menuItemId: string;
      quantity: number;
      selectedModifiers?: { modifierId: string; quantity?: number }[];
    }[];
    orderDeals?: QuoteDeal[];
    couponId?: string | null;
    couponCodeId?: string | null;
    orderType?: "PICKUP" | "DELIVERY";
    scheduledFor?: string;
    /** Legacy-body delivery fee (client-supplied until a pinned quote). */
    deliveryFee?: number;
    /** Gift card tender, as the checkout sends it (legacy body: the code
     * plus any positive amount; the server clamps to the real balance). */
    giftCardCode?: string;
    giftCardAmountUsed?: number;
  }
): Promise<RawResponse<QuoteResponse>> {
  return apiRequestRaw("POST", `/api/order/${restaurantId}/quote`, {
    orderType: "PICKUP",
    ...body,
  });
}

/**
 * PUBLIC POST /api/order/new/restaurantId/:id — RAW order placement for
 * contract tests (refusals are the assertion). The restaurant must be
 * published and accepting orders. A success leaves an INITIALIZED order
 * (pre-payment placeholder, no Stripe) — there is no order-delete API, so only
 * use it on a throwaway tenant. createSeededOrder is the seeding path.
 */
export function placeOrderRaw(
  restaurantId: string,
  body: Record<string, unknown>
): Promise<
  RawResponse<
    { order?: { id: string; status?: string }; id?: string } & ApiErrorBody
  >
> {
  return apiRequestRaw(
    "POST",
    `/api/order/new/restaurantId/${restaurantId}`,
    body
  );
}

/**
 * placeOrderRaw for the simplest guest order there is: PICKUP from the
 * website, ONE unit of one item, no tip, tax at the restaurant's flat rate.
 * `scheduledFor` null = "as soon as possible". For the hours-gate specs,
 * where the answer (201, or 400 + `message` / `errorCode`) is the assertion.
 * Same caveat as placeOrderRaw: a success leaves an INITIALIZED order, so
 * throwaway tenants only.
 */
export function placeGuestPickupOrderRaw(
  restaurantId: string,
  opts: {
    item: { id: string; name: string; price: number };
    taxPercent: number;
    scheduledFor?: string | null;
    customerEmail: string;
  }
): Promise<
  RawResponse<
    { id?: string; status?: string; scheduledFor?: string } & ApiErrorBody
  >
> {
  const { item, taxPercent } = opts;
  const tax = Math.round(item.price * taxPercent) / 100;
  return apiRequestRaw("POST", `/api/order/new/restaurantId/${restaurantId}`, {
    restaurantId,
    orderType: "PICKUP",
    orderSource: "WEB",
    scheduledFor: opts.scheduledFor ?? null,
    subtotal: item.price,
    tax,
    tip: 0,
    total: Math.round((item.price + tax) * 100) / 100,
    customerEmail: opts.customerEmail,
    customerPhone: "5555550123",
    firstName: "Gia",
    lastName: "Guest",
    orderItems: [
      {
        menuItemId: item.id,
        menuItemName: item.name,
        quantity: 1,
        price: item.price,
      },
    ],
  });
}

// ── Chains (RestaurantGroup) ─────────────────────────────────────────────────
//
// A chain IS a RestaurantGroup; membership is Restaurant.restaurantGroupId.
// Admin routes form/link/unlink (src/routes/admin/chainRoutes.ts); the owner
// reads its chains via GET /api/chains/owned (locationCount >= 2 only).

export interface ApiOwnedChain {
  /** The RestaurantGroup id (the payload key is `groupId`, not `id`). */
  groupId: string;
  name: string;
  ownerId?: string;
  locationCount: number;
  restaurants: { id: string; name: string }[];
}

export async function getOwnedChains(
  accessToken: string
): Promise<ApiOwnedChain[]> {
  const data = await apiRequest<{ chains?: ApiOwnedChain[] }>(
    "GET",
    "/api/chains/owned",
    undefined,
    accessToken
  );
  return data.chains ?? [];
}

/** POST /api/admin/chains {foundingRestaurantId, name} → {chain:{id,name}} (ADMIN/EMPLOYEE). */
export async function adminCreateChain(
  adminToken: string,
  foundingRestaurantId: string,
  name: string
): Promise<{ id: string; name: string }> {
  const data = await apiRequest<{ chain: { id: string; name: string } }>(
    "POST",
    "/api/admin/chains",
    { foundingRestaurantId, name },
    adminToken
  );
  return data.chain;
}

/** POST /api/admin/chains/:gid/restaurants/:rid/link {seedMaster?, menu?: "keep"|"adopt"}. */
export function adminLinkRestaurantToChainRaw(
  adminToken: string,
  groupId: string,
  restaurantId: string,
  body: { seedMaster?: boolean; menu?: "keep" | "adopt" } = {}
): Promise<RawResponse> {
  return apiRequestRaw(
    "POST",
    `/api/admin/chains/${groupId}/restaurants/${restaurantId}/link`,
    body,
    adminToken
  );
}

/**
 * Give a restaurant 24-hour business hours if it has none — POST
 * /restaurant/hours?restaurantId=… (rows are {day, is24Hours}). The builder
 * page (/restaurant/restaurantId/:id, CreateStore) is a data-driven wizard
 * that shows its Business Hours step INSTEAD of the menu builder while a
 * restaurant has no hours, so fixture restaurants that tests open in the
 * builder must have hours.
 */
export async function ensureBusinessHours(
  accessToken: string,
  restaurantId: string
): Promise<void> {
  const data = await apiRequest<{
    restaurant?: { businessHours?: unknown[] };
  }>("GET", `/restaurant/restaurantId/${restaurantId}`, undefined, accessToken);
  if ((data.restaurant?.businessHours ?? []).length > 0) return;
  const days = [
    "MONDAY",
    "TUESDAY",
    "WEDNESDAY",
    "THURSDAY",
    "FRIDAY",
    "SATURDAY",
    "SUNDAY",
  ];
  await apiRequest<unknown>(
    "POST",
    `/restaurant/hours?restaurantId=${restaurantId}`,
    { hoursOfOperation: days.map((day) => ({ day, is24Hours: true })) },
    accessToken
  );
}

/** One open window of a split day ("HH:MM:SS"). */
export interface HoursWindowRow {
  openingTime: string;
  closingTime: string;
}

/**
 * A BusinessHours row (times "HH:MM:SS"; closed rows carry nulls). With
 * split hours (restaunax SPLIT_HOURS.md) the times are the OUTER SPAN and
 * `windows` lists the day's windows when it has two or more, else null.
 */
export interface BusinessHoursRow {
  day: string;
  openingTime: string | null;
  closingTime: string | null;
  isClosed: boolean;
  is24Hours: boolean;
  windows?: HoursWindowRow[] | null;
}

/** GET /restaurant/:id/hours (owner/admin) → {businessHours}. */
export function getBusinessHoursRaw(
  accessToken: string,
  restaurantId: string
): Promise<RawResponse<{ businessHours?: BusinessHoursRow[] }>> {
  return apiRequestRaw(
    "GET",
    `/restaurant/${restaurantId}/hours`,
    undefined,
    accessToken
  );
}

/**
 * PUT /restaurant/:id/hours — REPLACES every row (delete + create). `[]`
 * clears the hours (= open at all times for ordering). Callers that touch a
 * restaurant they don't own for the run must restore the rows they read.
 */
export async function setBusinessHoursApi(
  accessToken: string,
  restaurantId: string,
  rows: BusinessHoursRow[]
): Promise<void> {
  await apiRequest<unknown>(
    "PUT",
    `/restaurant/${restaurantId}/hours`,
    {
      hoursOfOperation: rows.map((r) => ({
        day: r.day,
        openingTime: r.openingTime,
        closingTime: r.closingTime,
        isClosed: r.isClosed,
        is24Hours: r.is24Hours,
        // Only when the caller set it: a day sent with NO `windows` key is
        // read as an editor from before split hours (it keeps the stored
        // windows when its times are unchanged).
        ...(r.windows !== undefined ? { windows: r.windows } : {}),
      })),
    },
    accessToken
  );
}

/**
 * PUT /restaurant/:id/hours, RAW — for the refusals and for days sent
 * exactly as given (with, without, or with a null `windows` key). Replaces
 * every row on success; a refused save (400 + `message`) changes nothing.
 */
export function putBusinessHoursRaw(
  accessToken: string,
  restaurantId: string,
  days: Record<string, unknown>[]
): Promise<
  RawResponse<{ businessHours?: unknown; restaurant?: unknown } & ApiErrorBody>
> {
  return apiRequestRaw(
    "PUT",
    `/restaurant/${restaurantId}/hours`,
    { hoursOfOperation: days },
    accessToken
  );
}

/**
 * Open every day 00:00–23:59 — NOT 24 hours. A day close pauses online
 * ordering until the next opening; for a 24-hour venue that is "now", so the
 * pause lifts at once (by design, restaunax nextOpeningAt.test.ts). With
 * these hours the next opening is tomorrow at midnight, so "closed for the
 * night" holds while a test checks it. Replaces the restaurant's rows.
 */
export async function setOpenAllDayHours(
  accessToken: string,
  restaurantId: string
): Promise<void> {
  const days = [
    "MONDAY",
    "TUESDAY",
    "WEDNESDAY",
    "THURSDAY",
    "FRIDAY",
    "SATURDAY",
    "SUNDAY",
  ];
  await setBusinessHoursApi(
    accessToken,
    restaurantId,
    days.map((day) => ({
      day,
      openingTime: "00:00:00",
      closingTime: "23:59:00",
      isClosed: false,
      is24Hours: false,
    }))
  );
}

/**
 * Give a restaurant a tax rate if it has none — PUT /api/restaurantId/:id/settings
 * {tax}. Chain-location provisioning leaves tax null and the public /quote
 * endpoint refuses to price ("hasn't set its tax rate yet"), so fixture
 * restaurants that any storefront/quote test touches need one. Owner
 * (or admin) token.
 */
export async function ensureTaxRate(
  accessToken: string,
  restaurantId: string,
  rate = 8
): Promise<void> {
  const data = await apiRequest<{ restaurant?: { tax?: number | null } }>(
    "GET",
    `/restaurant/restaurantId/${restaurantId}`,
    undefined,
    accessToken
  );
  if (data.restaurant?.tax != null) return;
  await apiRequest<unknown>(
    "PUT",
    `/api/restaurantId/${restaurantId}/settings`,
    { tax: rate },
    accessToken
  );
}

/**
 * Turn delivery acceptance on for a restaurant — POST /restaurant/restaurantId/:id
 * {payload:{canAcceptDeliveries}}. The field is server-owned: only an ADMIN
 * token may write it (an owner's write is stripped). Throwaway tenants only.
 */
export async function setCanAcceptDeliveriesAdminApi(
  adminToken: string,
  restaurantId: string,
  value = true
): Promise<void> {
  await apiRequest<unknown>(
    "POST",
    `/restaurant/restaurantId/${restaurantId}`,
    { payload: { canAcceptDeliveries: value } },
    adminToken
  );
}

/**
 * Publish (or unpublish) a restaurant the way the dashboard's Publish page does
 * — POST /restaurant/restaurantId/:id {payload:{published}} (admin/employee
 * token, as in the UI). Since restaunax 04d3c8d0e (2026-09-11, "preview
 * mode") an UNPUBLISHED restaurant refuses every durable public write: orders
 * ("has not been published yet, so orders cannot be placed") and anything
 * behind `requirePublishedRestaurant` — public reservations, job applications,
 * leads ("in preview mode and hasn't been published yet"). Fixture restaurants
 * that take orders or bookings must be published. Returns the PREVIOUS state
 * so a caller touching a restaurant it does not own can restore it in finally.
 */
export async function setRestaurantPublishedApi(
  accessToken: string,
  restaurantId: string,
  published = true
): Promise<{ previous: boolean }> {
  const before = await apiRequest<{ restaurant?: { published?: boolean } }>(
    "GET",
    `/restaurant/restaurantId/${restaurantId}`,
    undefined,
    accessToken
  );
  const previous = before.restaurant?.published === true;
  if (previous !== published) {
    await apiRequest<unknown>(
      "POST",
      `/restaurant/restaurantId/${restaurantId}`,
      { payload: { published } },
      accessToken
    );
  }
  return { previous };
}

/** POST /api/admin/chains/:gid/restaurants/:rid/unlink → 200 {dissolved} | 400 anchor/established | 404. */
export function adminUnlinkRestaurantFromChainRaw(
  adminToken: string,
  groupId: string,
  restaurantId: string
): Promise<RawResponse<{ dissolved?: boolean; message?: string }>> {
  return apiRequestRaw(
    "POST",
    `/api/admin/chains/${groupId}/restaurants/${restaurantId}/unlink`,
    {},
    adminToken
  );
}

/** Persistent chain-fixture identity — see docs/MENU_TAB_TEST_STRATEGY.md §5 (Option A). */
export const AUTOMATION_CHAIN_NAME = "Automation Chain";
export const AUTOMATION_CHAIN_LOCATION_NAMES = [
  "Automation Chain Loc A",
  "Automation Chain Loc B",
] as const;

export interface AutomationChain {
  groupId: string;
  name: string;
  locationA: { id: string; name: string };
  locationB: { id: string; name: string };
}

/**
 * Create-if-missing: the seed OWNER's persistent two-location "Automation
 * Chain". Idempotent — first looks the chain up by name in the owner's
 * /api/chains/owned; only when absent does it (with the ADMIN token) create
 * two throwaway restaurants, assign the owner, form the chain from A (its
 * "Automation Chain Menu" group becomes the shared master) and link B.
 * Reuses same-named owned restaurants left by a partial earlier attempt.
 * Returns null when it cannot build (missing admin token) — callers skip.
 */
export async function ensureAutomationChain(
  ownerToken: string,
  ownerUserId: string,
  adminToken: string | undefined
): Promise<AutomationChain | null> {
  const toResult = (c: ApiOwnedChain): AutomationChain | null => {
    const [a, b] = [...c.restaurants].sort((x, y) =>
      x.name.localeCompare(y.name)
    );
    if (!a || !b) return null;
    return { groupId: c.groupId, name: c.name, locationA: a, locationB: b };
  };

  const withHours = async (chain: AutomationChain | null) => {
    if (!chain) return chain;
    for (const loc of [chain.locationA, chain.locationB]) {
      await ensureBusinessHours(ownerToken, loc.id).catch((err) =>
        console.warn(
          `[ensureAutomationChain] hours for ${loc.name} failed:`,
          err
        )
      );
      await ensureTaxRate(ownerToken, loc.id).catch((err) =>
        console.warn(`[ensureAutomationChain] tax for ${loc.name} failed:`, err)
      );
    }
    return chain;
  };

  const existing = (await getOwnedChains(ownerToken)).find(
    (c) => c.name === AUTOMATION_CHAIN_NAME && c.locationCount >= 2
  );
  if (existing) return withHours(toResult(existing));
  if (!adminToken) return null;

  const owned = await getOwnerRestaurants(ownerToken);
  const ids: string[] = [];
  for (const locName of AUTOMATION_CHAIN_LOCATION_NAMES) {
    const reuse = owned.find((r) => r.name === locName);
    if (reuse) {
      ids.push(reuse.id);
      continue;
    }
    const res = await createRestaurantRaw(adminToken, {
      name: locName,
      street: "200 Chain Street",
      city: "Miami",
      state: "FL",
      zipCode: "33101",
      cuisineType: "American",
      restaurantPhone: "3055550142",
      description:
        "Persistent Automation chain-menu fixture — do not edit by hand",
      minimumOrderPreparationTime: 0,
    });
    const id = (res.data as { restaurant?: { id?: string } })?.restaurant?.id;
    if (!id) {
      throw new Error(
        `[ensureAutomationChain] failed to create ${locName}: ${res.status} ${JSON.stringify(res.data)}`
      );
    }
    await assignRestaurantToUserApi(adminToken, ownerUserId, id);
    ids.push(id);
  }
  const [aId, bId] = ids as [string, string];

  // The founding store needs a menu — that group becomes the chain's shared master.
  const menusA = await getRestaurantMenuGroups(ownerToken, aId);
  if (!menusA.length) {
    await createMenuGroupNamed(ownerToken, "Automation Chain Menu", {
      restaurantId: aId,
    });
  }

  const chain = await adminCreateChain(adminToken, aId, AUTOMATION_CHAIN_NAME);
  const link = await adminLinkRestaurantToChainRaw(adminToken, chain.id, bId, {
    seedMaster: false,
  });
  if (!link.ok) {
    throw new Error(
      `[ensureAutomationChain] link B failed: ${link.status} ${JSON.stringify(link.data)}`
    );
  }
  // Re-resolve by name (not the create response's id) so a partially
  // materialised list can't hand back null after a successful build.
  const created = (await getOwnedChains(ownerToken)).find(
    (c) => c.name === AUTOMATION_CHAIN_NAME && c.locationCount >= 2
  );
  if (!created) {
    throw new Error(
      `[ensureAutomationChain] chain ${chain.id} created but not visible in /api/chains/owned`
    );
  }
  return withHours(toResult(created));
}

/**
 * Mint a per-run second OWNER (real user with a known password) that owns ONE
 * throwaway restaurant — used for tenant-isolation / IDOR contract tests without
 * a second credential in .env. Records the email for globalTeardown's user
 * sweep; the caller deletes the restaurant. Falls back to OWNER2_EMAIL/PASSWORD
 * when both are set — unless `alwaysFresh`: specs that seed data onto the
 * tenant or change its settings must pass it, because OWNER2's restaurant is
 * persistent (it is never deleted, so their seeds would pile up there).
 */
export async function createSecondOwner(
  adminToken: string,
  runId: string,
  {
    alwaysFresh = false,
    restaurant = {},
  }: {
    alwaysFresh?: boolean;
    /** Extra POST /restaurant/new fields (e.g. businessType, shippingEnabled).
     * Implies a fresh owner: OWNER2's persistent restaurant can't take them. */
    restaurant?: Record<string, unknown>;
  } = {}
): Promise<{
  accessToken: string;
  userId: string;
  email: string;
  /** Set only for a freshly minted owner (OWNER2's is in .env). */
  password?: string;
  restaurantId: string | null;
}> {
  const envEmail = process.env.OWNER2_EMAIL;
  const envPassword = process.env.OWNER2_PASSWORD;
  const fresh = alwaysFresh || Object.keys(restaurant).length > 0;
  if (!fresh && envEmail && envPassword) {
    const login = await apiLogin(envEmail, envPassword);
    const owned = await getOwnerRestaurants(login.accessToken);
    return {
      accessToken: login.accessToken,
      userId: login.userId,
      email: envEmail,
      restaurantId: owned[0]?.id ?? null,
    };
  }
  const domain = process.env.TEST_EMAIL_DOMAIN ?? "demomailtrap.co";
  const email = `auto-owner2-${runId}@${domain}`;
  const password = "Automation!Owner2-" + runId;
  recordUserForCleanup(email);
  const user = await adminCreateUser(adminToken, {
    firstName: "Auto",
    lastName: "SecondOwner",
    email,
    password,
    role: "OWNER",
  });
  const res = await createRestaurantRaw(adminToken, {
    name: `Automation Owner2 Store ${runId}`,
    street: "300 Other Street",
    city: "Miami",
    state: "FL",
    zipCode: "33101",
    cuisineType: "Mexican",
    restaurantPhone: "3055550177",
    description: "Throwaway second-owner restaurant (IDOR contract tests)",
    minimumOrderPreparationTime: 0,
    ...restaurant,
  });
  const restaurantId =
    (res.data as { restaurant?: { id?: string } })?.restaurant?.id ?? null;
  try {
    if (restaurantId)
      await assignRestaurantToUserApi(adminToken, user.id, restaurantId);
    const login = await apiLogin(email, password);
    return {
      accessToken: login.accessToken,
      userId: user.id,
      email,
      password,
      restaurantId,
    };
  } catch (e) {
    // The caller never learns its id, so nobody else could delete it.
    if (restaurantId)
      await deleteTestRestaurant(adminToken, restaurantId).catch(() => {});
    throw e;
  }
}

// ── Coupons ──────────────────────────────────────────────────────────────────

export interface ApiCoupon {
  id: string;
  code: string;
  createdAt?: string;
  /**
   * CouponType enum, e.g. "PERCENTAGE" | "FIXED_AMOUNT" | "FREE_DELIVERY" |
   * "ITEM_SALE" | "FREE_ITEM".
   */
  type?:
    | "PERCENTAGE"
    | "FIXED_AMOUNT"
    | "FIXED_ITEM"
    | "FREE_DELIVERY"
    | "ITEM_SALE"
    | "FREE_ITEM";
  /** Discount value (Float). Percentage points or fixed amount per `type`. */
  value?: number;
  /** Minimum order subtotal before the coupon applies (required on FREE_DELIVERY). */
  minOrderAmount?: number | null;
  /** Discount/fee cap (on FREE_DELIVERY, "cover up to $X" of the fee). */
  maxDiscount?: number | null;
  /** "restaurant" | "organization" — org coupons are shared, never delete. */
  source?: string;
  /** A promotion's name (coupons have no name column). */
  description?: string | null;
}

/**
 * An automation-created promotion: AUTO-prefixed name or code. A coupon's
 * name is its `description`; a code-less AUTOMATIC promotion (sale, spend
 * free item) has `code: null`, so its name is the only marker.
 */
export const isAutomationPromotion = (
  row: {
    name?: string | null;
    description?: string | null;
    code?: string | null;
  },
  prefix = "AUTO"
): boolean =>
  [row.name, row.description, row.code].some((v) => v?.startsWith(prefix));

/** GET /api/coupons/restaurant/:id — response is { success, coupons: [...] }. */
export async function getRestaurantCoupons(
  accessToken: string,
  restaurantId: string
): Promise<ApiCoupon[]> {
  const data = await apiRequest<{ coupons?: ApiCoupon[] }>(
    "GET",
    `/api/coupons/restaurant/${restaurantId}`,
    undefined,
    accessToken
  );
  return data.coupons ?? [];
}

/** DELETE /api/coupons/:id — requires MODIFY_RESTAURANT (owner token). */
export async function deleteCouponApi(
  accessToken: string,
  couponId: string
): Promise<void> {
  await apiRequest<unknown>(
    "DELETE",
    `/api/coupons/${couponId}`,
    undefined,
    accessToken
  );
}

/**
 * Sweep all automation-created coupons (code OR name starting with `prefix` —
 * see isAutomationPromotion; a code-less AUTOMATIC promotion is matched by
 * its name) older than the sweep window (sweepAge.ts) from a restaurant —
 * leftovers from interrupted runs. Organization-level coupons are skipped. Best-effort per coupon.
 */
export async function deleteAutomationCoupons(
  accessToken: string,
  restaurantId: string,
  prefix = "AUTO"
): Promise<number> {
  const coupons = await getRestaurantCoupons(accessToken, restaurantId);
  let deleted = 0;
  for (const coupon of coupons) {
    if (!isAutomationPromotion(coupon, prefix)) continue;
    if (coupon.source === "organization") continue;
    if (!oldEnoughToSweep(coupon.createdAt)) continue;
    try {
      await deleteCouponApi(accessToken, coupon.id);
      deleted++;
    } catch (err) {
      console.warn(
        `[apiHelper] Failed to delete coupon ${coupon.code ?? coupon.description} (${coupon.id}):`,
        err
      );
    }
  }
  return deleted;
}

// ── Deals ────────────────────────────────────────────────────────────────────
//
// POST /api/deals/restaurant/:id (MODIFY_RESTAURANT — the owner token has it).
// Body contract (backend CreateDealBody): {name, dealType?, discountPercent?,
// dealPrice?, items: [{menuItemId, quantity, itemName, itemPrice, role?,
// isRequired?, sortOrder?}], validDays?/validTimeStart?/validTimeEnd? ...} —
// omit the restrictions so a seeded deal is always active. AUTO-prefixed names
// get swept by deleteAutomationDeals in globalTeardown, mirroring the coupon
// sweep.
//
// Guided deal types (restaunax docs/features/DEAL_TYPES.md): every write runs
// the type rules — a COMBO (the default) needs >= 2 UNIT rows (quantity 2 of
// one item counts as two) priced BELOW the items' regular price; BOGO_FREE /
// BOGO_PERCENT_OFF / PERCENT_OFF have their dealPrice COMPUTED server-side (a
// sent one is ignored). Item name/price snapshots are re-read from the menu, so
// a seed's itemPrice must be the item's real price for any savings assertion
// to hold — never a made-up number.

/** Guided deal type (DEAL_TYPES.md); absent on a write = COMBO. */
export type DealType =
  | "COMBO"
  | "BOGO_FREE"
  | "BOGO_PERCENT_OFF"
  | "PERCENT_OFF"
  | "BOGO_FIXED_PRICE";
/** Per-row role: BUY / GET on the two BOGO types, INCLUDED otherwise. */
export type DealItemRole = "INCLUDED" | "BUY" | "GET";

export interface ApiDealItem {
  id: string;
  menuItemId?: string | null;
  menuGroupId?: string | null;
  quantity: number;
  itemName: string;
  itemPrice: number;
  isRequired: boolean;
  sortOrder: number;
  /** Guided deal types — absent on a pre-deploy backend. */
  role?: DealItemRole;
  /** "Choose from these items" line (promotions v2): the options, resolved. */
  options?: {
    menuItemId: string;
    name?: string;
    price?: number;
  }[];
  menuItem?: {
    id: string;
    name: string;
    price: number;
    outOfStock?: boolean;
  } | null;
}

/** Owner-list live status (deal scheduling, restaunax Plan 1). */
export type DealLiveStatus =
  | "LIVE"
  | "LATER_TODAY"
  | "SCHEDULED"
  | "ENDED"
  | "OFF";

/** The body every logAndRespond error sends: {success:false, message, errorCode, details?}. */
export interface ApiErrorBody {
  success?: boolean;
  message?: string;
  errorCode?: string;
  error?: string;
  details?: Record<string, unknown>;
}

/**
 * A deal as the owner routes return it (create/get/list). Money fields are
 * SERVER-computed (originalPrice = Σ itemPrice — the MENU's price, re-read on
 * every write since guided deal types — savingsAmount = max(0, orig − deal),
 * savingsPercentage 1 dp) — assert against them, never a hand sum.
 * `computedStatus` / `hasOutOfStockItem` / `isAvailable` are list-only
 * projections (GET /restaurant/:id) — see docs/PROMOTIONS_TEST_STRATEGY.md §3.6.
 */
export interface ApiDeal {
  id: string;
  name: string;
  description?: string | null;
  /** Guided deal types — absent on a pre-deploy backend. */
  dealType?: DealType;
  discountPercent?: number | null;
  dealPrice?: number;
  originalPrice?: number;
  savingsAmount?: number;
  savingsPercentage?: number;
  status?: string;
  computedStatus?: string;
  hasOutOfStockItem?: boolean;
  isAvailable?: boolean;
  validDays?: string[];
  validTimeStart?: string | null;
  validTimeEnd?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  aiGenerated?: boolean;
  imageUrl?: string | null;
  imageStatus?: string | null;
  timesUsed?: number;
  totalRevenue?: number;
  restaurantId?: string | null;
  restaurantGroupId?: string | null;
  createdAt?: string;
  targetAudience?: string | null;
  mealType?: string | null;
  occasion?: string | null;
  /** [] = every surface; ["ONLINE"] / ["IN_PERSON"] = one surface (DEAL_CHANNELS.md). */
  availableChannels?: string[];
  /** Public /active only (deal scheduling, Plan 1) — judged at `?at=` (default now). */
  availableNow?: boolean;
  nextAvailableAt?: string | null;
  /** Server-resolved text, e.g. "Mon–Fri · 3:00 PM–5:00 PM"; null = unrestricted. */
  scheduleSummary?: string | null;
  /** "Available from 3:00 PM" / "Starts Oct 10"; null when available now or never. */
  availabilityLabel?: string | null;
  /** Owner list only (Plan 1). */
  liveStatus?: DealLiveStatus;
  /** Promotions v2: how customers get it, its code, BOGO_FIXED_PRICE's price. */
  applyMode?: "AUTOMATIC" | "CODE" | "BOTH";
  code?: string | null;
  getPrice?: number | null;
  items?: ApiDealItem[];
}

/** Body of POST /api/deals/restaurant/:id and PUT /api/deals/:id (all optional on PUT). */
export interface DealBody {
  name?: string;
  description?: string;
  /** Absent = COMBO. */
  dealType?: DealType;
  /** Whole percent 1–99 — BOGO_PERCENT_OFF / PERCENT_OFF only. */
  discountPercent?: number | null;
  /** Required for COMBO; ignored (server-computed) for every other type. */
  dealPrice?: number;
  items?: {
    menuItemId?: string;
    menuGroupId?: string;
    quantity: number;
    itemName?: string;
    itemPrice?: number;
    /** BUY / GET on BOGO types; absent = INCLUDED. */
    role?: DealItemRole;
    isRequired?: boolean;
    sortOrder?: number;
    /** "One of these items" choices for the slot (write field; read back as `options`). */
    optionMenuItemIds?: string[];
  }[];
  /** How customers get it (promotions v2); absent = backend default. */
  applyMode?: "AUTOMATIC" | "CODE" | "BOTH";
  audience?: "EVERYONE" | "FIRST_ORDER";
  code?: string | null;
  /** BOGO_FIXED_PRICE: what the GET item costs. */
  getPrice?: number | null;
  minOrderAmount?: number | null;
  perUserLimit?: number | null;
  usageLimit?: number | null;
  validDays?: string[];
  validTimeStart?: string;
  validTimeEnd?: string;
  startDate?: string;
  endDate?: string;
  targetAudience?: string;
  mealType?: string;
  occasion?: string;
  aiGenerated?: boolean;
  status?: string;
  availableChannels?: ("ONLINE" | "IN_PERSON")[];
}

/** A seed slot: a real menu item (`price` = its real price) + optional qty / role. */
export interface DealSeedItem {
  id: string;
  name: string;
  price: number;
  quantity?: number;
  role?: DealItemRole;
}

/** DealSeedItem[] → the API's items[] (role omitted when unset = legacy body). */
export function dealSeedRows(
  items: DealSeedItem[]
): NonNullable<DealBody["items"]> {
  return items.map((it, i) => ({
    menuItemId: it.id,
    quantity: it.quantity ?? 1,
    itemName: it.name,
    itemPrice: it.price,
    ...(it.role ? { role: it.role } : {}),
    isRequired: true,
    sortOrder: i,
  }));
}

/** Raw deal create — create response is { success, message, deal }. */
export function createDealRaw(
  accessToken: string | undefined,
  restaurantId: string,
  body: Record<string, unknown> | DealBody
): Promise<RawResponse<{ deal?: ApiDeal; message?: string }>> {
  return apiRequestRaw(
    "POST",
    `/api/deals/restaurant/${restaurantId}`,
    body,
    accessToken
  );
}

/**
 * Throwing create for seeding: a fixed-price bundle of the given menu items
 * (`{id, name, price, quantity?}`), AUTO-prefixed name so globalTeardown's
 * sweep backstops the afterAll delete. No restrictions unless passed → the
 * deal is active now.
 */
export async function createDealApi(
  accessToken: string,
  restaurantId: string,
  name: string,
  dealPrice: number,
  items: DealSeedItem[],
  extra: Partial<DealBody> = {}
): Promise<ApiDeal> {
  const res = await createDealRaw(accessToken, restaurantId, {
    name,
    description: "Automation deal — safe to delete",
    dealPrice,
    items: dealSeedRows(items),
    ...extra,
  });
  if (!res.ok || !res.data?.deal) {
    throw new Error(
      `[apiHelper] deal seed failed: ${res.status} ${JSON.stringify(res.data)}`
    );
  }
  return res.data.deal;
}

/**
 * Like createDealApi, but tolerant of the 10-active cap (enforced on create
 * since RestauNax #618): when another concurrent spec is transiently holding
 * the restaurant at 10 active deals, retry until a slot frees. Use on the
 * SHARED seed restaurant; the throwaway-tenant specs don't need it.
 */
/**
 * How long a seed-restaurant deal create waits for a cap slot. Sized for the
 * old 11-deals TC-359 (retired 2026-10-15 with the Deals page), which topped
 * the shared restaurant up to 10 ACTIVE deals for about a minute on QA; no
 * current spec holds the cap that long, but several deal specs still share the
 * seed restaurant's 10 slots. 150 s keeps that margin; a genuine leak still
 * fails, just later.
 */
export const CAP_WAIT_MS = 150_000;

/**
 * Per-test budget for a test that waits for ONE deal slot (withStorefrontDeal,
 * createDealApiCapSafe, turnOnDealWhenSlotFree) and then runs for the normal
 * 90 s. Without it the slot wait runs inside the default 90 s budget while
 * CAP_WAIT_MS is 150 s, so starvation surfaced as a vague test timeout instead
 * of the helper's "no free deal slot" message.
 */
export const DEAL_SLOT_TEST_TIMEOUT_MS = CAP_WAIT_MS + 90_000;

/** Same, for a test that holds two slots at once (waits twice, in series). */
export const DEAL_SLOT_TWO_TEST_TIMEOUT_MS = 2 * CAP_WAIT_MS + 90_000;

/**
 * Wait until the restaurant has a free ACTIVE-deal slot (GET /active-count),
 * polling like createDealApiCapSafe does. Call before a UI submit that creates
 * an ACTIVE deal on the shared seed restaurant: the form can't retry for us.
 * It narrows the race, it can't close it (another worker may take the slot
 * between this check and the click) — callers keep their own footprint small.
 */
export async function waitForFreeDealSlot(
  accessToken: string,
  restaurantId: string,
  timeoutMs = CAP_WAIT_MS
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const res = await getActiveDealsCountRaw(accessToken, restaurantId);
    const used = res.data?.activeDealsCount ?? 0;
    const max = res.data?.maxActiveDeals ?? 10;
    if (res.ok && used < max) return;
    if (Date.now() > deadline)
      throw new Error(
        `[apiHelper] no free deal slot after ${timeoutMs} ms: ${res.status} ${JSON.stringify(res.data)}`
      );
    await new Promise((r) => setTimeout(r, 3_000));
  }
}

export async function createDealApiCapSafe(
  accessToken: string,
  restaurantId: string,
  name: string,
  dealPrice: number,
  items: DealSeedItem[],
  extra: Partial<DealBody> = {},
  timeoutMs = CAP_WAIT_MS
): Promise<ApiDeal> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const res = await createDealRaw(accessToken, restaurantId, {
      name,
      description: "Automation deal — safe to delete",
      dealPrice,
      items: dealSeedRows(items),
      ...extra,
    });
    if (res.ok && res.data?.deal) return res.data.deal;
    const capped =
      res.status === 400 &&
      (res.data as { error?: string })?.error === "MAX_ACTIVE_DEALS_REACHED";
    if (!capped || Date.now() > deadline) {
      throw new Error(
        `[apiHelper] cap-safe deal seed failed: ${res.status} ${JSON.stringify(res.data)}`
      );
    }
    await new Promise((r) => setTimeout(r, 3_000));
  }
}

/** GET /api/deals/:dealId — { success, deal }. */
export function getDealRaw(
  accessToken: string | undefined,
  dealId: string
): Promise<RawResponse<{ deal?: ApiDeal; message?: string }>> {
  return apiRequestRaw("GET", `/api/deals/${dealId}`, undefined, accessToken);
}

export async function getDealApi(
  accessToken: string,
  dealId: string
): Promise<ApiDeal> {
  const res = await getDealRaw(accessToken, dealId);
  if (!res.ok || !res.data?.deal) {
    throw new Error(
      `[apiHelper] getDeal failed: ${res.status} ${JSON.stringify(res.data)}`
    );
  }
  return res.data.deal;
}

/** PUT /api/deals/:dealId — patch semantics; `items` replaces every slot. */
export function updateDealRaw(
  accessToken: string | undefined,
  dealId: string,
  body: DealBody | Record<string, unknown>
): Promise<RawResponse<{ deal?: ApiDeal; message?: string }>> {
  return apiRequestRaw("PUT", `/api/deals/${dealId}`, body, accessToken);
}

/** A deal's picture as the owner endpoints return it (null/null = none). */
export interface DealImageResult {
  success?: boolean;
  message?: string;
  error?: string;
  data?: { imageUrl: string | null; imageStatus: string | null };
}

/**
 * POST /api/deals/:dealId/image — multipart field `file` (jpeg/png/webp/gif,
 * 5 MB max). Raw so a refused type (400 { success:false, message }) is the
 * assertion. Bypasses apiRequestRaw's JSON body handling, like
 * uploadMenuItemImageRaw.
 */
export async function uploadDealImageApi(
  accessToken: string | undefined,
  dealId: string,
  file: { buffer: Buffer; filename: string; mimeType: string }
): Promise<RawResponse<DealImageResult>> {
  const form = new FormData();
  form.append(
    "file",
    new Blob([new Uint8Array(file.buffer)], { type: file.mimeType }),
    file.filename
  );
  const headers: Record<string, string> = {};
  if (accessToken) headers["Authorization"] = `Bearer ${accessToken}`;
  const res = await fetch(`${BACKEND_URL}/api/deals/${dealId}/image`, {
    method: "POST",
    headers,
    body: form,
  });
  const text = await res.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* leave as text */
  }
  return { status: res.status, ok: res.ok, data: data as DealImageResult };
}

/** DELETE /api/deals/:dealId/image — 200 { data: { imageUrl: null, imageStatus: null } }, even with no picture. */
export function removeDealImageApi(
  accessToken: string | undefined,
  dealId: string
): Promise<RawResponse<DealImageResult>> {
  return apiRequestRaw(
    "DELETE",
    `/api/deals/${dealId}/image`,
    undefined,
    accessToken
  );
}

/**
 * POST /api/deals/:dealId/regenerate-image — starts an AI picture. It spends
 * real Google AI money: NEVER call it from a test that runs on QA. Here for
 * completeness only.
 */
export function regenerateDealImageApi(
  accessToken: string | undefined,
  dealId: string
): Promise<RawResponse<DealImageResult>> {
  return apiRequestRaw(
    "POST",
    `/api/deals/${dealId}/regenerate-image`,
    undefined,
    accessToken
  );
}

/** PATCH /api/deals/:dealId/status {status: ACTIVE|INACTIVE}. */
export function setDealStatusRaw(
  accessToken: string | undefined,
  dealId: string,
  status: string
): Promise<
  RawResponse<{
    deal?: ApiDeal;
    message?: string;
    error?: string;
    maxActiveDeals?: number;
    currentActiveDeals?: number;
  }>
> {
  return apiRequestRaw(
    "PATCH",
    `/api/deals/${dealId}/status`,
    { status },
    accessToken
  );
}

export function deleteDealRaw(
  accessToken: string | undefined,
  dealId: string
): Promise<RawResponse<{ message?: string }>> {
  return apiRequestRaw(
    "DELETE",
    `/api/deals/${dealId}`,
    undefined,
    accessToken
  );
}

/** Owner deal list (restaurant or chain). timeZone / timeZoneLabel since Plan 1. */
export interface OwnerDealsResponse {
  deals?: ApiDeal[];
  timeZone?: string;
  timeZoneLabel?: string;
}

/** GET /api/deals/restaurant/:id — raw (authz pins need the status). */
export function getRestaurantDealsRaw(
  accessToken: string | undefined,
  restaurantId: string
): Promise<RawResponse<OwnerDealsResponse>> {
  return apiRequestRaw(
    "GET",
    `/api/deals/restaurant/${restaurantId}`,
    undefined,
    accessToken
  );
}

/** GET /api/deals/restaurant/:id/active-count → {activeDealsCount, maxActiveDeals, slotsAvailable}. */
export function getActiveDealsCountRaw(
  accessToken: string | undefined,
  restaurantId: string
): Promise<
  RawResponse<{
    activeDealsCount?: number;
    maxActiveDeals?: number;
    slotsAvailable?: number;
  }>
> {
  return apiRequestRaw(
    "GET",
    `/api/deals/restaurant/${restaurantId}/active-count`,
    undefined,
    accessToken
  );
}

export interface DealStatsResponse {
  success?: boolean;
  summary?: {
    totalCount: number;
    activeCount: number;
    totalTimesUsed: number;
    totalRevenue: number;
    totalSavingsGiven: number;
    totalUpchargeRevenue?: number;
    averageOrderValueWithDeals: number;
  };
  topDeals?: {
    id: string;
    name: string;
    dealPrice: number;
    savingsPercentage: number;
    timesUsed: number;
    totalRevenue: number;
  }[];
  usageTrend?: unknown[];
  audienceDistribution?: { name: string; value: number }[];
}

/** GET /api/deals/restaurant/:id/stats (what the Deal Analytics tab renders). */
export function getDealStatsRaw(
  accessToken: string | undefined,
  restaurantId: string
): Promise<RawResponse<DealStatsResponse>> {
  return apiRequestRaw(
    "GET",
    `/api/deals/restaurant/${restaurantId}/stats`,
    undefined,
    accessToken
  );
}

/** GET /api/deals/ai/menu-items/:id — the deal-form item picker source. */
export function getDealMenuItemsRaw(
  accessToken: string | undefined,
  restaurantId: string
): Promise<
  RawResponse<{
    menuGroups?: {
      id: string;
      name: string;
      items: { id: string; name: string; price: number; outOfStock: boolean }[];
    }[];
    totalItems?: number;
  }>
> {
  return apiRequestRaw(
    "GET",
    `/api/deals/ai/menu-items/${restaurantId}`,
    undefined,
    accessToken
  );
}

/** POST /api/deals/restaurant/:id/bulk {deals:[...]} → {createdCount, enabledCount, inactiveCount, deals}. */
export function bulkCreateDealsRaw(
  accessToken: string | undefined,
  restaurantId: string,
  deals: DealBody[]
): Promise<
  RawResponse<{
    createdCount?: number;
    enabledCount?: number;
    inactiveCount?: number;
    maxActiveDeals?: number;
    deals?: ApiDeal[];
    message?: string;
    errors?: unknown[];
  }>
> {
  return apiRequestRaw(
    "POST",
    `/api/deals/restaurant/${restaurantId}/bulk`,
    { deals },
    accessToken
  );
}

export interface ActiveDealsResponse {
  success?: boolean;
  /** Restaurant IANA zone the deals were judged in (Plan 1). */
  timeZone?: string;
  deals?: ApiDeal[];
  message?: string;
  errorCode?: string;
}

/**
 * PUBLIC GET /api/deals/restaurant/:id/active — what the storefronts (and,
 * with channel=in_person, the POS) list. `at` = the scheduled pickup instant
 * (ISO); `lang` sets Accept-Language (the backend resolves schedule text
 * server-side, EN fallback) — API tests only, the apps never send one;
 * `includeUnavailable` = the POS's `includeUnavailable=1` (also lists not-ended
 * deals that are off for the whole day). Existing one-argument calls are
 * unchanged.
 */
export function getActiveDealsPublic(
  restaurantId: string,
  opts: {
    channel?: "online" | "in_person";
    at?: string;
    lang?: "en" | "es";
    includeUnavailable?: boolean;
    /** Send X-Promotions-Version: 2 (a client that knows the new mechanics). */
    v2?: boolean;
    /** A bundle code the customer typed (CODE-only deals list only with it). */
    code?: string;
  } = {}
): Promise<RawResponse<ActiveDealsResponse>> {
  const q = new URLSearchParams();
  if (opts.code) q.set("code", opts.code);
  if (opts.channel) q.set("channel", opts.channel);
  if (opts.at) q.set("at", opts.at);
  if (opts.includeUnavailable) q.set("includeUnavailable", "1");
  const qs = q.toString();
  return apiRequestRaw(
    "GET",
    `/api/deals/restaurant/${restaurantId}/active${qs ? `?${qs}` : ""}`,
    undefined,
    undefined,
    opts.lang || opts.v2
      ? {
          ...(opts.lang
            ? { "Accept-Language": opts.lang, "X-App-Language": opts.lang }
            : {}),
          ...(opts.v2 ? { "X-Promotions-Version": "2" } : {}),
        }
      : undefined
  );
}

/**
 * The restaurant's IANA timezone as the backend resolves it (Plan 1's
 * top-level `timeZone` on /active). "" when the deployed backend predates
 * deal scheduling — callers gate on that (utils/dealScheduleGate.ts).
 */
export async function getRestaurantTimeZonePublic(
  restaurantId: string
): Promise<string> {
  const res = await getActiveDealsPublic(restaurantId);
  // A transport failure or 5xx is NOT "not deployed" — fail loudly so a QA
  // outage can't hide as a wall of gated skips.
  if (res.status >= 500 || res.status === 0)
    throw new Error(
      `[apiHelper] cannot read the restaurant timezone: GET /active answered ${res.status} ${JSON.stringify(res.data)}`
    );
  return res.ok && typeof res.data?.timeZone === "string"
    ? res.data.timeZone
    : "";
}

/**
 * The restaurant's current business day (YYYY-MM-DD) in its own time zone
 * (getRestaurantTimeZonePublic, else America/New_York), with the day running
 * from `cutoffHour` (4 am by default) to 4 am the next morning — the day the
 * backend treats as still open.
 */
export async function restaurantBusinessToday(
  restaurantId: string,
  cutoffHour = 4
): Promise<string> {
  const timeZone =
    (await getRestaurantTimeZonePublic(restaurantId)) || "America/New_York";
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(
    new Date(Date.now() - cutoffHour * 3_600_000)
  );
}

export interface MealPeriod {
  value: string;
  start: string | null;
  end: string | null;
}

/** PUBLIC GET /api/deals/meal-periods — Breakfast/Lunch/Dinner/Late Night/All Day hours. */
export function getMealPeriodsPublic(): Promise<
  RawResponse<{ success?: boolean; data?: MealPeriod[] }>
> {
  return apiRequestRaw("GET", "/api/deals/meal-periods");
}

export interface ScheduleCheckQuery {
  validDays?: string[];
  validTimeStart?: string;
  validTimeEnd?: string;
}
export interface ScheduleWarning {
  restaurantId: string;
  restaurantName: string;
  message: string;
}
export interface ScheduleCheckResponse extends ApiErrorBody {
  data?: {
    timeZone: string;
    timeZoneLabel: string;
    warnings: ScheduleWarning[];
  };
}

const scheduleCheckQs = (q: ScheduleCheckQuery): string => {
  const p = new URLSearchParams();
  if (q.validDays?.length) p.set("validDays", q.validDays.join(","));
  if (q.validTimeStart) p.set("validTimeStart", q.validTimeStart);
  if (q.validTimeEnd) p.set("validTimeEnd", q.validTimeEnd);
  const s = p.toString();
  return s ? `?${s}` : "";
};

/** GET /api/deals/restaurant/:id/schedule-check — business-hours warnings (owner). */
export function getDealScheduleCheckRaw(
  accessToken: string | undefined,
  restaurantId: string,
  q: ScheduleCheckQuery = {}
): Promise<RawResponse<ScheduleCheckResponse>> {
  return apiRequestRaw(
    "GET",
    `/api/deals/restaurant/${restaurantId}/schedule-check${scheduleCheckQs(q)}`,
    undefined,
    accessToken
  );
}

/** GET /api/chains/:groupId/deals/schedule-check — per-location warnings (chain owner). */
export function getChainDealScheduleCheckRaw(
  accessToken: string | undefined,
  groupId: string,
  q: ScheduleCheckQuery = {}
): Promise<RawResponse<ScheduleCheckResponse>> {
  return apiRequestRaw(
    "GET",
    `/api/chains/${groupId}/deals/schedule-check${scheduleCheckQs(q)}`,
    undefined,
    accessToken
  );
}

export interface BrandingConfigResponse {
  success?: boolean;
  scope?: "restaurant" | "chain";
  data?:
    | ({ restaurantPages?: Record<string, unknown> | null } & Record<
        string,
        unknown
      >)
    | null;
}

/** GET /api/admin/restaurants/:id/branding (ADMIN/EMPLOYEE) — {data, scope}. */
export function getBrandingAdminRaw(
  adminToken: string,
  restaurantId: string
): Promise<RawResponse<BrandingConfigResponse>> {
  return apiRequestRaw(
    "GET",
    `/api/admin/restaurants/${restaurantId}/branding`,
    undefined,
    adminToken
  );
}

/**
 * PUT /api/admin/restaurants/:id/branding with ONLY `restaurantPages` — a
 * partial upsert: that JSON column is replaced, every other column is kept.
 * Never send `features` from a test: turning a feature on runs side effects
 * (gift-card config, permissions). `null` is ignored by the backend, so a
 * restore of an originally-null column sends `{}` (wind reads both as "no
 * page config").
 */
export function putBrandingAdminRaw(
  adminToken: string,
  restaurantId: string,
  body: { restaurantPages: Record<string, unknown> }
): Promise<RawResponse<ApiErrorBody>> {
  return apiRequestRaw(
    "PUT",
    `/api/admin/restaurants/${restaurantId}/branding`,
    body,
    adminToken
  );
}

/** POST /api/chains/:groupId/deals/bulk {deals} — the chain AI generator's create path. */
export function bulkCreateChainDealsRaw(
  accessToken: string | undefined,
  groupId: string,
  deals: DealBody[]
): Promise<
  RawResponse<{ deals?: ApiDeal[]; createdCount?: number } & ApiErrorBody>
> {
  return apiRequestRaw(
    "POST",
    `/api/chains/${groupId}/deals/bulk`,
    { deals },
    accessToken
  );
}

/** PUBLIC POST /api/deals/validate {dealId, restaurantId, selectedItems?}. */
export function validateDealPublic(body: {
  dealId?: string;
  restaurantId?: string;
  selectedItems?: {
    dealItemId?: string;
    menuItemId: string;
    menuItemName?: string;
    menuItemPrice?: number;
    quantity?: number;
  }[];
}): Promise<
  RawResponse<{
    isValid?: boolean;
    issues?: string[];
    message?: string;
    deal?: { id: string; dealPrice: number };
  }>
> {
  return apiRequestRaw("POST", "/api/deals/validate", body);
}

/** PUBLIC GET /api/deals/ai/questions — static questionnaire (no AI call). */
export function getAiDealQuestionsPublic(): Promise<
  RawResponse<{
    questions?: {
      id: string;
      question: string;
      /** "single" (radio) or "multiple" (dealTypes, guided deal types). */
      type?: string;
      options?: { value: string; label: string; description?: string }[];
    }[];
  }>
> {
  return apiRequestRaw("GET", "/api/deals/ai/questions");
}

/** POST /api/chains/:groupId/deals — chain-scoped deal (requireChainOwner). */
export function createChainDealRaw(
  accessToken: string | undefined,
  groupId: string,
  body: DealBody | Record<string, unknown>
): Promise<RawResponse<{ deal?: ApiDeal; message?: string }>> {
  return apiRequestRaw(
    "POST",
    `/api/chains/${groupId}/deals`,
    body,
    accessToken
  );
}

/**
 * GET /api/order/:orderId — with an OWNER token the full order (incl. orderDeals
 * + orderDealItems, dealDiscountAmount, dealUpchargeAmount); anonymously the
 * PII-trimmed view. Used by the storefront hand-off to inspect a placed order.
 */
export function getOrderByIdRaw(
  accessToken: string | undefined,
  orderId: string
): Promise<
  RawResponse<{
    id?: string;
    status?: string;
    subtotal?: number;
    total?: number;
    paymentStatus?: string;
    /** Card processing fee passed to the customer (0 unless levied). */
    processingFee?: number;
    /** The order-level promotion stored on the order (Coupon id). */
    couponId?: string | null;
    /** Order-level promotion discount the server stored. */
    discountAmount?: number | null;
    dealDiscountAmount?: number | null;
    dealUpchargeAmount?: number | null;
    orderDeals?: {
      id: string;
      dealId: string | null;
      dealName: string;
      dealPrice: number;
      quantity: number;
      upchargeAmount: number | null;
      orderDealItems?: {
        menuItemId: string;
        menuItemName: string;
        /** Regular unit price the server priced the pick at (since slot matching). */
        menuItemPrice?: number;
        quantity: number;
        upchargeAmount?: number | null;
        /** Note the customer typed on this item inside the deal (kitchen reads it). */
        specialInstructions?: string | null;
        /** What the customer chose on this item inside the deal (OrderDealItemModifier). */
        selectedModifiers?: {
          modifierId: string | null;
          modifierName: string;
          modifierPrice: number;
          quantity: number;
          parentModifierId?: string | null;
        }[];
      }[];
    }[];
    orderItems?: { menuItemId: string; quantity: number }[];
    /** The one money breakdown every surface renders (ORDER_MONEY_BREAKDOWN.md). */
    breakdown?: ApiBreakdown;
    receiptNumber?: number | string;
    orderNumber?: number | string;
  }>
> {
  return apiRequestRaw("GET", `/api/order/${orderId}`, undefined, accessToken);
}

/** GET /api/chains/:groupId/deals — { success, deals }. */
export function getChainDealsRaw(
  accessToken: string | undefined,
  groupId: string
): Promise<RawResponse<OwnerDealsResponse>> {
  return apiRequestRaw(
    "GET",
    `/api/chains/${groupId}/deals`,
    undefined,
    accessToken
  );
}

/** GET /api/deals/restaurant/:id — response is { success, deals: [...] }. */
export async function getRestaurantDeals(
  accessToken: string,
  restaurantId: string
): Promise<ApiDeal[]> {
  const data = await apiRequest<{ deals?: ApiDeal[] }>(
    "GET",
    `/api/deals/restaurant/${restaurantId}`,
    undefined,
    accessToken
  );
  return data.deals ?? [];
}

/** DELETE /api/deals/:dealId — requires MODIFY_RESTAURANT (owner token). */
export async function deleteDealApi(
  accessToken: string,
  dealId: string
): Promise<void> {
  await apiRequest<unknown>(
    "DELETE",
    `/api/deals/${dealId}`,
    undefined,
    accessToken
  );
}

/**
 * Sweep all automation-created deals (names starting with `namePrefix`) from
 * a restaurant — this run's AND leftovers from interrupted runs. Best-effort
 * per deal; never throws past the per-deal warn.
 */
export async function deleteAutomationDeals(
  accessToken: string,
  restaurantId: string,
  namePrefix = "AUTO"
): Promise<number> {
  const deals = await getRestaurantDeals(accessToken, restaurantId);
  let deleted = 0;
  for (const deal of deals) {
    if (!deal.name?.startsWith(namePrefix)) continue;
    if (!oldEnoughToSweep(deal.createdAt)) continue;
    try {
      await deleteDealApi(accessToken, deal.id);
      deleted++;
    } catch (err) {
      console.warn(
        `[apiHelper] Failed to delete deal ${deal.name} (${deal.id}):`,
        err
      );
    }
  }
  return deleted;
}

// ── Gift Cards ───────────────────────────────────────────────────────────────
//
// Codes are server-generated (unlike client-chosen `AUTO*` coupon codes), so
// there's no prefix to sweep by. There's also no delete endpoint — only
// freeze (admin), which is the closest thing to cleanup. See
// testData.ts's gift-card cleanup-file pair + globalTeardown's freeze sweep.

export interface ApiGiftCard {
  id: string;
  /** Display-formatted with dashes on purchase; masked (****-****-****-XXXX) in admin list results. */
  code: string;
  initialBalance: number;
  currentBalance: number;
  status: "ACTIVE" | "DEPLETED" | "FROZEN";
}

export interface GiftCardConfig {
  isEnabled: boolean;
  presetDenominations: number[];
  allowCustomAmount: boolean;
  minCustomAmount: number;
  maxCustomAmount: number;
  canCombineWithCoupons: boolean;
}

/** GET /api/gift-cards/config/restaurant/:id — public, no auth. */
export async function getGiftCardConfig(
  restaurantId: string
): Promise<GiftCardConfig> {
  const data = await apiRequest<{ data: GiftCardConfig }>(
    "GET",
    `/api/gift-cards/config/restaurant/${restaurantId}`
  );
  return data.data;
}

/**
 * POST /api/gift-cards/purchase — public, no auth.
 *
 * Since backend 93e5fecb9 (2026-08-18, "mint a card only for a verified,
 * succeeded PaymentIntent") this REQUIRES a `stripePaymentIntentId` that
 * Stripe reports as succeeded for exactly `amount`, with gift-card metadata
 * for this restaurant — otherwise 400 PAYMENT_VALIDATION_FAILED. The suite
 * holds no Stripe secret, so this can no longer seed a card; use
 * `seedFundedGiftCard` (admin import) for redemption fixtures.
 */
export async function purchaseGiftCard(body: {
  restaurantId: string;
  amount: number;
  deliveryMethod?: "EMAIL";
  recipientEmail?: string;
}): Promise<ApiGiftCard> {
  const data = await apiRequest<{ data: ApiGiftCard }>(
    "POST",
    "/api/gift-cards/purchase",
    { deliveryMethod: "EMAIL", ...body }
  );
  return data.data;
}

/** Raw purchase — for negative cases (e.g. amount out of config range → 400). */
export function purchaseGiftCardRaw(
  body: Record<string, unknown>
): Promise<RawResponse> {
  return apiRequestRaw("POST", "/api/gift-cards/purchase", {
    deliveryMethod: "EMAIL",
    ...body,
  });
}

/**
 * A funded, ACTIVE gift card for checkout-redemption fixtures, minted the
 * legitimate unpaid-by-us way: the admin "Existing gift cards" import
 * (POST /api/admin/gift-cards/import), which adopts a card whose money the
 * restaurant already holds. The public purchase endpoint can't do this any
 * more — it needs a succeeded Stripe PaymentIntent (see purchaseGiftCard).
 *
 * The code is unique per call (GiftCard.code is unique platform-wide, and an
 * import collision would silently skip the row) and `AUTOGC`-prefixed so a
 * stray card is recognisable. Callers still `recordGiftCardForCleanup(id)` so
 * globalTeardown freezes it.
 */
export async function seedFundedGiftCard(
  adminToken: string,
  restaurantId: string,
  amount: number
): Promise<ApiGiftCard> {
  // The random tail is LETTERS ONLY so digits stay under half the code. The
  // admin search (findGiftCardIdByCode, below) reads a term with 7+ digits
  // making up at least half its length as a PHONE number and then matches the
  // code on its digits alone, so a digit-heavy code like AUTOGCMVL570557745H0
  // is never found (TC-174 flaked on exactly that). At most 8 of these 20
  // characters are digits: the base-36 timestamp.
  const letters = Array.from(
    { length: 6 },
    () => "ABCDEFGHJKLMNPQRSTUVWXYZ"[Math.floor(Math.random() * 24)]
  ).join("");
  const code = `AUTOGC${Date.now().toString(36)}${letters}`.toUpperCase();
  const csv = `Card Number,Current Balance\r\n${code},${amount}\r\n`;
  const form = new FormData();
  form.append("file", new Blob([csv], { type: "text/csv" }), `${code}.csv`);
  form.append("label", `Automation seed ${code}`);
  const res = await fetch(
    `${BACKEND_URL}/api/admin/gift-cards/import?restaurantId=${restaurantId}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: form,
    }
  );
  const text = await res.text();
  if (!res.ok) {
    throw new Error(
      `API POST /api/admin/gift-cards/import → ${res.status}: ${text}`
    );
  }
  const body = JSON.parse(text) as {
    data?: { created?: number; problems?: unknown[] };
  };
  if (body.data?.created !== 1) {
    throw new Error(
      `[seedFundedGiftCard] import created ${body.data?.created ?? 0} card(s): ${text}`
    );
  }
  const id = await findGiftCardIdByCode(adminToken, code);
  const balance = await getGiftCardBalance(code);
  return {
    id,
    code,
    initialBalance: balance.initialBalance,
    currentBalance: balance.currentBalance,
    status: balance.status,
  };
}

/** GET /api/gift-cards/balance/:code — public, no auth. Throws on 404 (unknown code). */
export async function getGiftCardBalance(code: string): Promise<{
  currentBalance: number;
  initialBalance: number;
  status: "ACTIVE" | "DEPLETED" | "FROZEN";
}> {
  const data = await apiRequest<{
    data: {
      currentBalance: number;
      initialBalance: number;
      status: "ACTIVE" | "DEPLETED" | "FROZEN";
    };
  }>("GET", `/api/gift-cards/balance/${code}`);
  return data.data;
}

/** Raw balance check — for negative cases (e.g. nonexistent code → 404). */
export function getGiftCardBalanceRaw(code: string): Promise<RawResponse> {
  return apiRequestRaw("GET", `/api/gift-cards/balance/${code}`);
}

/**
 * Admin-only lookup: gift cards are found/adjusted/frozen by DB `id`, not
 * `code`, but tests only know the code from the purchase response. `search`
 * filters server-side on the raw (unmasked) code column before the response
 * masks it, so passing the full code here still finds the right row.
 */
export async function findGiftCardIdByCode(
  adminToken: string,
  code: string
): Promise<string> {
  // The DB stores the raw code with no separators; the UI-displayed/confirmed
  // code is dash-formatted ("XXXX-XXXX-XXXX-XXXX"), which never matches a
  // `contains` search against the raw column — strip non-alphanumerics first.
  const sanitized = code.replace(/[^A-Z0-9]/gi, "");
  const data = await apiRequest<{
    data: { giftCards: { id: string }[] };
  }>(
    "GET",
    `/api/admin/gift-cards?search=${encodeURIComponent(sanitized)}`,
    undefined,
    adminToken
  );
  const card = data.data.giftCards[0];
  if (!card) throw new Error(`No gift card found matching code ${code}`);
  return card.id;
}

/**
 * POST /api/admin/gift-cards/:id/adjust — `amount` is a DELTA added to
 * currentBalance (not an absolute target). To deplete a card to zero for a
 * negative-redemption test, pass `amount: -currentBalance`.
 */
export async function adjustGiftCardBalance(
  adminToken: string,
  giftCardId: string,
  amount: number,
  reason: string
): Promise<void> {
  await apiRequest<unknown>(
    "POST",
    `/api/admin/gift-cards/${giftCardId}/adjust`,
    { amount, reason },
    adminToken
  );
}

/** PATCH /api/admin/gift-cards/:id/freeze — no body. Used both by negative
 * redemption tests (seed a frozen card) and by the cleanup sweep. */
export async function freezeGiftCardApi(
  adminToken: string,
  giftCardId: string
): Promise<void> {
  await apiRequest<unknown>(
    "PATCH",
    `/api/admin/gift-cards/${giftCardId}/freeze`,
    undefined,
    adminToken
  );
}

// ── Demo requests ────────────────────────────────────────────────────────────

/**
 * DELETE the demo request matching `email` (exact, case-insensitive).
 * ADMIN-only route. Returns true if a matching request was found and deleted.
 * Used by globalTeardown so each run's seeded demo request doesn't accumulate.
 */
export async function deleteDemoRequestByEmail(
  adminToken: string,
  email: string
): Promise<boolean> {
  const data = await apiRequest<{ data?: { id: string; email: string }[] }>(
    "GET",
    `/api/demo-requests?q=${encodeURIComponent(email)}`,
    undefined,
    adminToken
  );
  const match = (data.data ?? []).find(
    (d) => d.email.toLowerCase() === email.toLowerCase()
  );
  if (!match) return false;
  await apiRequest<unknown>(
    "DELETE",
    `/api/demo-requests/${match.id}`,
    undefined,
    adminToken
  );
  return true;
}

/** Raw restaurant create — for negative cases (e.g. missing name → 400). */
export function createRestaurantRaw(
  accessToken: string,
  body: Record<string, unknown>
): Promise<RawResponse> {
  return apiRequestRaw("POST", "/restaurant/new", body, accessToken);
}

/** Raw demo-request submit — for negative cases (e.g. invalid email → 400). */
export function submitDemoRequestRaw(
  body: Record<string, unknown>
): Promise<RawResponse> {
  return apiRequestRaw("POST", "/api/demo-requests", body);
}

/** Raw menu item create — for negative cases (e.g. missing name → 400). */
export function createMenuItemRaw(
  accessToken: string,
  body: Record<string, unknown>
): Promise<RawResponse> {
  return apiRequestRaw("POST", "/menu/item/new", body, accessToken);
}

/** Raw coupon create — for negative cases (e.g. invalid discount → 400). */
export function createCouponRaw(
  accessToken: string,
  restaurantId: string,
  body: Record<string, unknown>
): Promise<RawResponse> {
  return apiRequestRaw(
    "POST",
    `/api/coupons/restaurant/${restaurantId}`,
    body,
    accessToken
  );
}

/** Shape of a successful /api/coupons/validate response (fields we assert on). */
export interface ValidateCouponResponse {
  success: boolean;
  discountAmount: number;
  /** FREE_DELIVERY fee-waiver estimate, sized from the deliveryFee sent. */
  deliveryDiscount?: number;
  coupon?: {
    id: string | null;
    code: string;
    type: string;
    maxDiscount?: number | null;
  };
  message?: string;
  error?: string;
}

/**
 * POST /api/coupons/validate — public (no auth), the endpoint every customer
 * client hits before applying a code. `serviceType` powers the FREE_DELIVERY
 * delivery-only gate; `deliveryFee` sizes the returned waiver estimate. Raw so
 * negative cases (pickup rejection) can assert on status.
 */
export function validateCouponRaw(
  body: Record<string, unknown>
): Promise<RawResponse<ValidateCouponResponse>> {
  return apiRequestRaw<ValidateCouponResponse>(
    "POST",
    "/api/coupons/validate",
    body
  );
}

// ── Orders & POS (tablet) ────────────────────────────────────────────────────
//
// Order seeding + the POS/tablet order-lifecycle surface. Backend specifics
// verified 2026-07-06, updated 2026-07-09:
//   • The backend now runs a server-side pricing guard on placeOrder (backend
//     commits 6205cefe/0d1cbb46, on QA since 2026-07-09): it recomputes the
//     subtotal from DB menu prices and rejects any claimed total below that
//     floor with 400 "Order Price Mismatch". The old total:0 seeding trick
//     (which yielded an instantly-paid order with no Stripe) is permanently
//     dead — seed orders must claim at least the items' real DB prices.
//     createSeededOrder below is the only remaining Stripe-free seed path.
//   • Order status routes accept free-form transitions from a flat allowlist
//     (not a state machine). Path param is :id.
//   • Tablet device create returns the plaintext login code ONCE. There is no
//     delete — devices are deactivated (toggle) for cleanup.

export interface ApiOrder {
  id: string;
  status: string;
  paymentStatus?: string;
  orderType?: string;
  total?: number;
  breakdown?: ApiBreakdown;
}

export interface SeedOrderItem {
  menuItemId: string;
  name: string;
  price: number;
}

/**
 * GET /api/order/restaurants/:id/orders/current — the kitchen/POS live feed.
 * Staff/POS-only: pass a tablet JWT (mirrors the device) or an owner/admin
 * token with MODIFY_RESTAURANT. Normalizes the two documented shapes: a bare
 * array (normal) or { orders: [] } (no active business-day range).
 */
export async function getCurrentOrders(
  accessToken: string,
  restaurantId: string
): Promise<ApiOrder[]> {
  const data = await apiRequest<ApiOrder[] | { orders: ApiOrder[] }>(
    "GET",
    `/api/order/restaurants/${restaurantId}/orders/current`,
    undefined,
    accessToken
  );
  if (Array.isArray(data)) return data;
  return data.orders ?? [];
}

/**
 * PUT /api/order/orderId/:id/status — drive an order through the lifecycle.
 * Staff/POS-only: pass a tablet JWT or an owner/admin token with
 * MODIFY_RESTAURANT. The backend validates only membership in a flat allowlist,
 * so any transition between listed statuses is accepted. Returns the order.
 */
export async function updateOrderStatus(
  accessToken: string,
  orderId: string,
  status: string
): Promise<ApiOrder> {
  return apiRequest<ApiOrder>(
    "PUT",
    `/api/order/orderId/${orderId}/status`,
    { status },
    accessToken
  );
}

/**
 * No-auth variant of getCurrentOrders — for TC-179's unauthenticated-access
 * check. Confirmed live on QA 2026-09-22: 401 NO_ACCESS_TOKEN with no
 * token — the requireTabletOrPermission fix has landed. See
 * TEST_COVERAGE.md Known Technical Debt.
 */
export function getCurrentOrdersRaw(
  restaurantId: string
): Promise<RawResponse> {
  return apiRequestRaw(
    "GET",
    `/api/order/restaurants/${restaurantId}/orders/current`
  );
}

export interface SeedDeliveryAddress {
  street: string;
  unit?: string;
  city: string;
  state: string;
  zipCode: string;
  country?: string;
  deliveryNotes?: string;
}

export interface SeedOrderOpts {
  /** Claimed subtotal — only used to pass the pricing floor; the backend
   *  records the item's real DB price regardless (see createSeededOrder). */
  subtotal?: number;
  /** IGNORED by the backend — tax is recomputed from the restaurant's tax
   *  config. Kept for back-compat; read the real tax from the returned order. */
  tax?: number;
  /** Honoured verbatim. */
  tip?: number;
  /** Skip the seed's own quote (quoteSeedDelivery) and send these instead:
   *  only for tests ABOUT the fee. The server charges what it quoted. */
  deliveryFee?: number;
  deliveryQuoteId?: string | null;
  total?: number;
  orderType?: "PICKUP" | "DELIVERY";
  /**
   * Status to bump the order to after creation (default CONFIRMED). Pass
   * `null` to leave the order in INITIALIZED (pre-payment placeholder) — used
   * to prove the owner-facing list excludes placeholders.
   */
  status?: string | null;
  customerEmail?: string;
  /**
   * 10 bare digits with digit[0] and digit[3] in 2-9 (NANP rules — the
   * backend's normalizePhone NULLs anything else, e.g. "5550000000"). Use
   * generateSeedPhone() from utils/testData. Stored and displayed as bare
   * digits, so search with the same string.
   */
  customerPhone?: string;
  firstName?: string;
  lastName?: string;
  specialInstructions?: string;
  /** Required for a meaningful DELIVERY seed (Delivery Info tab, CSV address). */
  deliveryAddress?: SeedDeliveryAddress;
  /** Omit name/email/phone entirely → the dashboard shows "Guest" / "N/A". */
  guest?: boolean;
  quantity?: number;
  /**
   * The checkout's "send me offers by email" box. Only `true` makes the
   * customer reachable by a promotional group send at this restaurant (the
   * order writes CustomerMarketingPreference.emailMarketingOptIn). Absent =
   * the backend default (not opted in).
   */
  emailMarketingOptIn?: boolean;
}

export interface SeedDeliveryQuote {
  id: string;
  /** Integer cents, as the server quoted it. */
  feeCents: number;
}

/**
 * A delivery price for an address, from the public quote endpoint. The
 * restaurant must take deliveries: this never switches them on or off, because
 * the shared restaurant is permanent and other tests and people use it. On your
 * OWN throwaway restaurant call setCanAcceptDeliveriesAdminApi first.
 */
export async function quoteSeedDelivery(
  restaurantId: string,
  deliveryAddress: SeedDeliveryAddress
): Promise<SeedDeliveryQuote> {
  const res = await apiRequestRaw<{
    data?: { quote?: { id?: string; fee?: number } };
  }>("POST", "/api/delivery/quote", {
    restaurantId,
    deliveryAddress,
    orderValue: 20,
  });
  const quote = res.data.data?.quote;
  if (!res.ok || !quote?.id || !quote.fee)
    throw new Error(
      `No delivery price for ${deliveryAddress.street}, ${deliveryAddress.city} → ${res.status}: ${JSON.stringify(res.data)}`
    );
  return { id: quote.id, feeCents: quote.fee };
}

/**
 * A delivery to the restaurant's own street: a real address, so the courier
 * service can always price it (it refuses most made-up streets).
 */
export async function seedAddressAt(
  accessToken: string,
  restaurantId: string,
  extra: Pick<SeedDeliveryAddress, "unit" | "deliveryNotes"> = {}
): Promise<SeedDeliveryAddress> {
  const { restaurant } = await apiRequest<{
    restaurant?: {
      address?: Partial<SeedDeliveryAddress>;
    };
  }>("GET", `/restaurant/restaurantId/${restaurantId}`, undefined, accessToken);
  const { street, city, state, zipCode } = restaurant?.address ?? {};
  if (!street || !city || !state || !zipCode)
    throw new Error(`Restaurant ${restaurantId} has no complete address`);
  return { ...extra, street, city, state, zipCode };
}

/**
 * Server-truth snapshot of a seeded order (the 201 body of placeOrder plus
 * the status we bumped it to). Money fields are what the pricing engine
 * actually recorded — assert against THESE, never against the opts you passed.
 */
export interface SeededOrder extends ApiOrder {
  receiptNumber: string;
  orderNumber?: number | null;
  subtotal: number;
  tax: number;
  tip: number;
  deliveryFee: number;
  total: number;
  paymentStatus?: string;
  orderType: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  specialInstructions?: string | null;
  deliveryAddress?: (SeedDeliveryAddress & { id?: string }) | null;
  orderItems?: Array<{
    id: string;
    menuItemId: string;
    menuItemName?: string;
    quantity: number;
    price: number;
  }>;
  customerId?: string | null;
  /** The email/phone/name we SENT (undefined for guest seeds). */
  seed: {
    email?: string;
    phone?: string;
    firstName?: string;
    lastName?: string;
  };
  /** true for a DELIVERY seed (always sent with a non-zero fee); false otherwise. */
  deliveryFeeApplied: boolean;
}

/**
 * Create a *nonzero-revenue* order that counts in reports, WITHOUT Stripe.
 *
 * Two steps:
 *   1. POST the public new-order endpoint with real subtotal/total. A nonzero
 *      order is created in status INITIALIZED (the pre-payment placeholder),
 *      which reports, the owner Orders tab and the POS feed all exclude.
 *   2. PUT the status to an included status (default CONFIRMED) with an
 *      owner/admin token — the status endpoint validates only allowlist
 *      membership (no source-state check), so INITIALIZED→CONFIRMED is accepted.
 *      Pass `status: null` to skip this step.
 *
 * Money is SERVER-AUTHORITATIVE (pricing engine, verified 2026-08-15):
 *   • subtotal = the item's real DB price (claimed subtotal only has to clear
 *     the floor; a higher claim is ignored — TC-142 evidence 2026-07-11);
 *   • tax is RECOMPUTED from the restaurant's tax config (opts.tax ignored);
 *   • tip is honoured; the delivery fee is the one the server quoted;
 *   • total may include a processing fee if the restaurant opted in.
 * So the returned SeededOrder carries the recorded values — assert against
 * those (e.g. `formatCurrency(order.total)`), never a hand-computed sum.
 *
 * A DELIVERY seed asks for a real delivery price first (quoteSeedDelivery),
 * as a checkout does: the server charges the price it quoted for that address
 * and refuses a fee it never gave (RestauNax UBER_DIRECT.md → Money). Its
 * address must be near the restaurant (seedAddressAt) and the restaurant
 * must take deliveries.
 *
 * Contact fields (firstName/lastName/email/phone/specialInstructions) are
 * persisted as an on-order snapshot AND on the Customer row, so search by any
 * of them works. Phone must follow the NANP rule documented on SeedOrderOpts.
 *
 * The order's createdAt is "now", so it lands in the current business day.
 * There is no order-delete API — seeded orders are permanent QA residue;
 * tests must assert on their OWN rows / on DELTAS, never absolute totals.
 */

export async function createSeededOrder(
  ownerToken: string,
  restaurantId: string,
  item: SeedOrderItem,
  opts: SeedOrderOpts = {}
): Promise<SeededOrder> {
  const quantity = opts.quantity ?? 1;
  const subtotal = opts.subtotal ?? item.price * quantity;
  const tax = opts.tax ?? 0;
  const tip = opts.tip ?? 0;
  const orderType = opts.orderType ?? "PICKUP";
  const status = opts.status === undefined ? "CONFIRMED" : opts.status;
  const seed = opts.guest
    ? {}
    : {
        email:
          opts.customerEmail ??
          `autoseed_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@restaunax-test.com`,
        phone: opts.customerPhone ?? "5552000000",
        firstName: opts.firstName ?? "Auto",
        lastName: opts.lastName ?? "Seed",
      };

  let deliveryFee = opts.deliveryFee ?? 0;
  let quoteId = opts.deliveryQuoteId ?? null;
  if (orderType === "DELIVERY" && opts.deliveryFee === undefined) {
    if (!opts.deliveryAddress)
      throw new Error("A DELIVERY seed needs a deliveryAddress to price");
    const quote = await quoteSeedDelivery(restaurantId, opts.deliveryAddress);
    deliveryFee = quote.feeCents / 100;
    quoteId = quote.id;
  }

  const body = {
    orderType,
    subtotal,
    tax,
    deliveryFee,
    tip,
    total: opts.total ?? subtotal + tax + tip + deliveryFee,
    ...(opts.guest
      ? {}
      : {
          customerEmail: seed.email,
          customerPhone: seed.phone,
          firstName: seed.firstName,
          lastName: seed.lastName,
        }),
    ...(opts.specialInstructions
      ? { specialInstructions: opts.specialInstructions }
      : {}),
    ...(opts.deliveryAddress ? { deliveryAddress: opts.deliveryAddress } : {}),
    ...(quoteId
      ? {
          quoteDetails: {
            id: quoteId,
            provider: "UBER",
            feeCents: Math.round(deliveryFee * 100),
          },
        }
      : {}),
    ...(opts.emailMarketingOptIn !== undefined
      ? { emailMarketingOptIn: opts.emailMarketingOptIn }
      : {}),
    orderItems: [
      {
        menuItemId: item.menuItemId,
        menuItemName: item.name,
        quantity,
        price: item.price,
      },
    ],
  };

  const deliveryFeeApplied = orderType === "DELIVERY" && deliveryFee > 0;
  const res = await apiRequestRaw<{ order?: SeededOrder } & SeededOrder>(
    "POST",
    `/api/order/new/restaurantId/${restaurantId}`,
    body
  );
  if (!res.ok) {
    const detail =
      typeof res.data === "string" ? res.data : JSON.stringify(res.data);
    throw new Error(
      `API POST /api/order/new/restaurantId/${restaurantId} → ${res.status}: ${detail || "(no body)"}`
    );
  }
  const data = res.data;
  const order = (data.order ?? (data as SeededOrder)) as SeededOrder;
  if (status !== null) {
    await updateOrderStatus(ownerToken, order.id, status);
  }
  return {
    ...order,
    status: status ?? order.status,
    seed,
    deliveryFeeApplied,
  };
}

// ── Owner order-management API (Layer-1 contract tests) ─────────────────────
//
// Raw (non-throwing) wrappers around /api/order/statistics/* so specs can
// assert status codes + bodies directly. All need an owner/admin token.

export interface OrderListParams {
  page?: number;
  limit?: number;
  sortBy?: string;
  sortDirection?: "asc" | "desc";
  startDate?: string;
  endDate?: string;
  status?: string;
  orderType?: string;
  search?: string;
}

export interface OrderListResponse {
  orders: Array<
    ApiOrder & {
      receiptNumber?: string;
      orderNumber?: number | null;
      phone?: string | null;
      email?: string | null;
      firstName?: string | null;
      lastName?: string | null;
      customer?: {
        phone?: string | null;
        email?: string | null;
        firstName?: string | null;
        lastName?: string | null;
      } | null;
    }
  >;
  totalCount: number;
  page: number;
  limit: number;
  totalPages: number;
}

function toQuery(params: object): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params) as Array<
    [string, string | number | undefined]
  >) {
    if (v !== undefined) q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** GET /api/order/statistics/management/:restaurantId — the Orders-tab grid feed. */
export function listOrdersRaw(
  accessToken: string,
  restaurantId: string,
  params: OrderListParams = {}
): Promise<RawResponse<OrderListResponse>> {
  return apiRequestRaw<OrderListResponse>(
    "GET",
    `/api/order/statistics/management/${restaurantId}${toQuery(params)}`,
    undefined,
    accessToken
  );
}

export async function listOrders(
  accessToken: string,
  restaurantId: string,
  params: OrderListParams = {}
): Promise<OrderListResponse> {
  return apiRequest<OrderListResponse>(
    "GET",
    `/api/order/statistics/management/${restaurantId}${toQuery(params)}`,
    undefined,
    accessToken
  );
}

export interface OrderStats {
  totalOrders: number;
  totalRevenue: number;
  averageOrderValue: number;
  ordersByStatus: Array<{ status: string; count: number }>;
  ordersByType: Array<{ type: string; count: number; revenue: number }>;
  topSellingItems: Array<{
    name: string;
    totalQuantity: number;
    totalRevenue: number;
  }>;
}

/** GET /api/order/statistics/restaurantId/:id — the Orders-tab header cards. */
export function getOrderStatsRaw(
  accessToken: string,
  restaurantId: string,
  range: { startDate?: string; endDate?: string } = {}
): Promise<RawResponse<OrderStats>> {
  return apiRequestRaw<OrderStats>(
    "GET",
    `/api/order/statistics/restaurantId/${restaurantId}${toQuery(range)}`,
    undefined,
    accessToken
  );
}

export async function getOrderStats(
  accessToken: string,
  restaurantId: string,
  range: { startDate?: string; endDate?: string } = {}
): Promise<OrderStats> {
  return apiRequest<OrderStats>(
    "GET",
    `/api/order/statistics/restaurantId/${restaurantId}${toQuery(range)}`,
    undefined,
    accessToken
  );
}

/**
 * Non-throwing status update. `via: "order"` = PUT /api/order/orderId/:id/status
 * (what the dashboard + POS call); `via: "statistics"` = the sibling
 * PUT /api/order/statistics/:id/status. Both share the same 9-value allowlist.
 */
export function updateOrderStatusRaw(
  accessToken: string,
  orderId: string,
  status: string,
  via: "order" | "statistics" = "order"
): Promise<RawResponse<Record<string, unknown>>> {
  const path =
    via === "order"
      ? `/api/order/orderId/${orderId}/status`
      : `/api/order/statistics/${orderId}/status`;
  return apiRequestRaw<Record<string, unknown>>(
    "PUT",
    path,
    { status },
    accessToken
  );
}

/** PUT /api/order/statistics/cancel/:orderId — the dashboard's Cancel Order path. */
export function cancelOrderRaw(
  accessToken: string,
  orderId: string,
  body: {
    reason?: string;
    reasonCode?: string;
    requestPhotos?: boolean;
    evidenceMode?: "OPTIONAL" | "REQUIRED";
    finalize?: boolean;
    rejectCancellation?: boolean;
  } = {}
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw<Record<string, unknown>>(
    "PUT",
    `/api/order/statistics/cancel/${orderId}`,
    body,
    accessToken
  );
}

/**
 * POST /api/order/statistics/refund/:orderId — standalone (partial) refund.
 * `items` names the refunded lines: the tax given back is then those lines'
 * own rates (RestauNax audit W4:M7); without it the refund is prorated over
 * the sale without its tip.
 */
export function refundOrderRaw(
  accessToken: string,
  orderId: string,
  body: {
    amount?: number | string;
    reason?: string;
    items?: { orderItemId: string; quantity: number }[];
  } = {}
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw<Record<string, unknown>>(
    "POST",
    `/api/order/statistics/refund/${orderId}`,
    body,
    accessToken
  );
}

/**
 * POST /api/order/statistics/export/:restaurantId — CSV export. On success
 * `data` is the raw CSV text (apiRequestOnce falls back to text when the
 * body isn't JSON); on 400 it's the JSON error body.
 */
export function exportOrdersRaw(
  accessToken: string,
  restaurantId: string,
  body: {
    exportType?: "current" | "last_30_days" | "last_90_days" | "all" | string;
    startDate?: string;
    endDate?: string;
    status?: string;
    orderType?: string;
    search?: string;
    sortBy?: string;
    sortDirection?: string;
  } = {}
): Promise<RawResponse<string | Record<string, unknown>>> {
  return apiRequestRaw<string | Record<string, unknown>>(
    "POST",
    `/api/order/statistics/export/${restaurantId}`,
    body,
    accessToken
  );
}

/**
 * GET /api/order/statistics/:orderId — the detail sheet's single-order fetch
 * (deep-link `?detailOrderId=`). 404 for unknown ids (looked up before the
 * ownership check), 403 when the token's owner doesn't control the order's
 * restaurant (RestauNax #621).
 */
export function getOrderDetailRaw(
  accessToken: string | undefined,
  orderId: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw<Record<string, unknown>>(
    "GET",
    `/api/order/statistics/${orderId}`,
    undefined,
    accessToken
  );
}

/** GET /api/order/statistics/:orderId/receipt — printable receipt payload.
 *  Intended to share getOrderDetailRaw's 404-then-403 ordering, but as of
 *  2026-08-19 the handler 500s for EVERYONE (invalid Prisma select on the
 *  nonexistent Restaurant.street scalar) — pinned by TC-227b. */
export function getOrderReceiptRaw(
  accessToken: string | undefined,
  orderId: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw<Record<string, unknown>>(
    "GET",
    `/api/order/statistics/${orderId}/receipt`,
    undefined,
    accessToken
  );
}

/**
 * GET /api/order/now — the unauthenticated all-orders dump DELETED in
 * RestauNax #621 (ORDERS_TAB_TEST_STRATEGY §1 #1). With the route gone,
 * "now" falls through to the public GET /api/order/:orderId matcher and is
 * treated as an order id → 404 ORDER_NOT_FOUND. Exists only for the TC-226
 * security pin.
 */
export function getOrdersNowRaw(
  accessToken?: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw<Record<string, unknown>>(
    "GET",
    "/api/order/now",
    undefined,
    accessToken
  );
}

/** KPI block from the daily-close report (data.comparisons.current). */
export interface DayKpis {
  from: string;
  to: string;
  orderCount: number;
  netSales: number;
  avgOrderValue: number;
  uniqueCustomers: number;
}

/**
 * GET /restaurant/:id/daily-close?include=report — the live current-business-day
 * report. Returns the headline KPIs (orderCount, netSales, …). `from`/`to` are
 * omitted so the backend applies its own business-day bounds (4 AM cutoff,
 * server-local) — the same window the seeded orders' createdAt falls in, which
 * makes the before/after delta deterministic regardless of the runner's tz.
 * Requires an owner/admin token (VIEW_RESTAURANT).
 */
export async function getDailyReportKpis(
  ownerToken: string,
  restaurantId: string
): Promise<DayKpis> {
  const res = await apiRequest<{
    data?: { comparisons?: { current?: DayKpis } };
  }>(
    "GET",
    `/restaurant/${restaurantId}/daily-close?include=report`,
    undefined,
    ownerToken
  );
  const current = res.data?.comparisons?.current;
  if (!current) {
    throw new Error(
      "getDailyReportKpis: response missing data.comparisons.current"
    );
  }
  return current;
}

export interface TabletDevice {
  id: string;
  name: string;
  /** Plaintext login code — the backend returns it only on create. */
  code: string;
}

/**
 * POST /api/tablet/restaurant/:id/device — provision a POS device.
 * Requires an owner/admin token (MODIFY_RESTAURANT). Device names are
 * GLOBALLY unique, so callers pass a run-unique name. The response carries the
 * plaintext code exactly once (stored encrypted thereafter).
 */
export async function createTabletDevice(
  ownerToken: string,
  restaurantId: string,
  name: string
): Promise<TabletDevice> {
  const data = await apiRequest<{ device: TabletDevice }>(
    "POST",
    `/api/tablet/restaurant/${restaurantId}/device`,
    { name },
    ownerToken
  );
  return data.device;
}

/** POST /api/tablet/login — tablet name + plaintext code → tablet JWT. */
export async function tabletLogin(name: string, code: string): Promise<string> {
  const data = await apiRequest<{ accessToken: string }>(
    "POST",
    "/api/tablet/login",
    { name, code }
  );
  return data.accessToken;
}

/**
 * PATCH /api/tablet/restaurant/:rid/device/:deviceId/mode {mode} — owner/admin
 * device-mode change (REGISTER | KITCHEN_DISPLAY | SERVER | KIOSK). An OWNER
 * token may only set SERVER/KITCHEN_DISPLAY (403 DEVICE_MODE_NOT_ALLOWED_FOR_ROLE
 * otherwise) — REGISTER/KIOSK need ADMIN. Raw: task-3 uses this to flip a
 * SECOND device to KITCHEN_DISPLAY for the DEVICE_NOT_REGISTER negative test.
 */
export function updateDeviceModeOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  deviceId: string,
  mode: "REGISTER" | "KITCHEN_DISPLAY" | "SERVER" | "KIOSK"
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "PATCH",
    `/api/tablet/restaurant/${restaurantId}/device/${deviceId}/mode`,
    { mode },
    ownerToken
  );
}

/**
 * PATCH .../device/:deviceId/toggle — deactivate a device. There is no delete
 * endpoint; deactivation is the cleanup path. Best-effort; never throws.
 */
export async function deactivateTabletDevice(
  ownerToken: string,
  restaurantId: string,
  deviceId: string
): Promise<void> {
  try {
    await apiRequestRaw(
      "PATCH",
      `/api/tablet/restaurant/${restaurantId}/device/${deviceId}/toggle`,
      undefined,
      ownerToken
    );
  } catch (err) {
    console.warn(
      `[apiHelper] Failed to deactivate tablet device ${deviceId}:`,
      err
    );
  }
}

/**
 * Deactivate a tablet device and return the raw response, so a caller's
 * cleanup can record a failure instead of losing it (deactivateTabletDevice
 * only logs). The route is a toggle: call it once, on an active device.
 */
export function deactivateTabletDeviceRaw(
  ownerToken: string,
  restaurantId: string,
  deviceId: string
): Promise<RawResponse> {
  return apiRequestRaw(
    "PATCH",
    `/api/tablet/restaurant/${restaurantId}/device/${deviceId}/toggle`,
    undefined,
    ownerToken
  );
}

// ── Owner table & reservation management ─────────────────────────────────────
//
// Feature: table-management-reservations-eager-teacup. Owner JWT auth; paths
// have NO /api prefix (same mount style as setOwnerPosPin / getDailyReportKpis
// above: /restaurant/:rid/...). All Raw — specs assert status codes/bodies.

/** Every owner/register endpoint's success body wraps its payload in
 *  {success, data, message} (confirmed live, task-2/task-3) — error bodies
 *  stay flat ({success:false, message, errorCode}), same as every other
 *  RawResponse in this suite. Callers read the real payload via
 *  `res.data.data` (or the specs' own `unwrap()`). */
export interface OwnerEnvelope<T> {
  success?: boolean;
  data?: T;
  message?: string;
  errorCode?: string;
}

/** GET /restaurant/:rid/tables — floor-plan data feed: tables, sections, and
 *  saved combinations. */
export function listTablesOwnerRaw(
  ownerToken: string,
  restaurantId: string
): Promise<
  RawResponse<
    OwnerEnvelope<{
      tables?: Record<string, unknown>[];
      sections?: Record<string, unknown>[];
      combinations?: Record<string, unknown>[];
    }>
  >
> {
  return apiRequestRaw(
    "GET",
    `/restaurant/${restaurantId}/tables`,
    undefined,
    ownerToken
  );
}

/** POST /restaurant/:rid/tables {name, sectionId?, capacity?, minCapacity?,
 *  shape?, isBookable?, isActive?} — create a table. */
export function createTableOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  body: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    `/restaurant/${restaurantId}/tables`,
    body,
    ownerToken
  );
}

/** PATCH /restaurant/:rid/tables/layout {tables:[{id,posX,posY,width,height,
 *  rotation,shape,sectionId}]} — bulk floor-plan save. NOTE: the server
 *  registers this literal path BEFORE /:tableId, so "layout" is never matched
 *  as a table id. */
export function saveTableLayoutOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  tables: Record<string, unknown>[]
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "PATCH",
    `/restaurant/${restaurantId}/tables/layout`,
    { tables },
    ownerToken
  );
}

/** PATCH /restaurant/:rid/tables/:tableId — partial table update. */
export function updateTableOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  tableId: string,
  body: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "PATCH",
    `/restaurant/${restaurantId}/tables/${tableId}`,
    body,
    ownerToken
  );
}

/** DELETE /restaurant/:rid/tables/:tableId — data.deleted:true = hard
 *  delete, false = soft-deactivated (table has order/reservation history). */
export function deleteTableOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  tableId: string
): Promise<RawResponse<{ deleted?: boolean; message?: string }>> {
  return apiRequestRaw(
    "DELETE",
    `/restaurant/${restaurantId}/tables/${tableId}`,
    undefined,
    ownerToken
  );
}

/** POST /restaurant/:rid/tables/:tableId/merge {targetTableId} — merge a
 *  table into targetTableId. */
export function mergeTableOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  tableId: string,
  targetTableId: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    `/restaurant/${restaurantId}/tables/${tableId}/merge`,
    { targetTableId },
    ownerToken
  );
}

// ── Table sections ───────────────────────────────────────────────────────────

/** GET /restaurant/:rid/table-sections */
export function listTableSectionsOwnerRaw(
  ownerToken: string,
  restaurantId: string
): Promise<RawResponse<OwnerEnvelope<Record<string, unknown>[]>>> {
  return apiRequestRaw(
    "GET",
    `/restaurant/${restaurantId}/table-sections`,
    undefined,
    ownerToken
  );
}

/** POST /restaurant/:rid/table-sections {name, sortOrder?, color?} */
export function createTableSectionOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  body: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    `/restaurant/${restaurantId}/table-sections`,
    body,
    ownerToken
  );
}

/** PATCH /restaurant/:rid/table-sections/:sectionId */
export function updateTableSectionOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  sectionId: string,
  body: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "PATCH",
    `/restaurant/${restaurantId}/table-sections/${sectionId}`,
    body,
    ownerToken
  );
}

/** DELETE /restaurant/:rid/table-sections/:sectionId */
export function deleteTableSectionOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  sectionId: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "DELETE",
    `/restaurant/${restaurantId}/table-sections/${sectionId}`,
    undefined,
    ownerToken
  );
}

// ── Table combinations ───────────────────────────────────────────────────────

/** GET /restaurant/:rid/table-combinations */
export function listTableCombinationsOwnerRaw(
  ownerToken: string,
  restaurantId: string
): Promise<RawResponse<OwnerEnvelope<Record<string, unknown>[]>>> {
  return apiRequestRaw(
    "GET",
    `/restaurant/${restaurantId}/table-combinations`,
    undefined,
    ownerToken
  );
}

/** POST /restaurant/:rid/table-combinations {name, capacity, tableIds} */
export function createTableCombinationOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  body: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    `/restaurant/${restaurantId}/table-combinations`,
    body,
    ownerToken
  );
}

/** PATCH /restaurant/:rid/table-combinations/:combinationId */
export function updateTableCombinationOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  combinationId: string,
  body: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "PATCH",
    `/restaurant/${restaurantId}/table-combinations/${combinationId}`,
    body,
    ownerToken
  );
}

/** DELETE /restaurant/:rid/table-combinations/:combinationId */
export function deleteTableCombinationOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  combinationId: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "DELETE",
    `/restaurant/${restaurantId}/table-combinations/${combinationId}`,
    undefined,
    ownerToken
  );
}

// ── Reservation settings ─────────────────────────────────────────────────────

/** Restaurant-level reservation config (RestaurantSettings-adjacent fields). */
export interface ReservationSettings {
  onlineBookingEnabled?: boolean;
  graceMinutes?: number;
  waitlistNotifyTimeoutMinutes?: number;
  reservedSoonLeadMinutes?: number;
  dirtyDecayMinutes?: number;
  defaultDurationMinutes?: number;
  minNoticeMinutes?: number;
  advanceBookingDays?: number;
  maxOpenReservationsPerPhone?: number;
  reminderLeadMinutes?: number;
  [key: string]: unknown;
}

/** GET /restaurant/:rid/reservation-settings */
export function getReservationSettingsOwnerRaw(
  ownerToken: string,
  restaurantId: string
): Promise<RawResponse<ReservationSettings>> {
  return apiRequestRaw(
    "GET",
    `/restaurant/${restaurantId}/reservation-settings`,
    undefined,
    ownerToken
  );
}

/** PUT /restaurant/:rid/reservation-settings — partial merge body. */
export function putReservationSettingsOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  patch: Partial<ReservationSettings>
): Promise<RawResponse<ReservationSettings>> {
  return apiRequestRaw(
    "PUT",
    `/restaurant/${restaurantId}/reservation-settings`,
    patch,
    ownerToken
  );
}

// ── Reservation service periods ──────────────────────────────────────────────

/** GET /restaurant/:rid/reservation-service-periods */
export function listReservationServicePeriodsOwnerRaw(
  ownerToken: string,
  restaurantId: string
): Promise<RawResponse<OwnerEnvelope<Record<string, unknown>[]>>> {
  return apiRequestRaw(
    "GET",
    `/restaurant/${restaurantId}/reservation-service-periods`,
    undefined,
    ownerToken
  );
}

/** GET /restaurant/:rid/reservation-service-periods/suggested — booking
 *  windows suggested from the restaurant's business hours (2026-10-08).
 *  Data: {hasBusinessHours, windows: [{dayOfWeek, startTime, endTime}],
 *  skipped: [{dayOfWeek, reason: "CLOSED"|"OPEN_24_HOURS"|"TOO_SHORT"}],
 *  suggestedMaxPartiesPerSlot, suggestedSlotIntervalMinutes} (the last two
 *  2026-10-31: max(1, round(sellable tables × 15 / default duration))). */
export function suggestReservationServicePeriodsOwnerRaw(
  ownerToken: string,
  restaurantId: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "GET",
    `/restaurant/${restaurantId}/reservation-service-periods/suggested`,
    undefined,
    ownerToken
  );
}

/** POST /restaurant/:rid/reservation-service-periods/bulk {periods: [...]}
 *  — 1..50 periods in one all-or-nothing transaction (400
 *  RESERVATION_PERIOD_BATCH_INVALID for an empty/oversized batch). 201;
 *  data: the created periods. */
export function createReservationServicePeriodsBulkOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  periods: Record<string, unknown>[]
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    `/restaurant/${restaurantId}/reservation-service-periods/bulk`,
    { periods },
    ownerToken
  );
}

/** POST /restaurant/:rid/reservation-service-periods {name, dayOfWeek,
 *  startTime, endTime, slotIntervalMinutes, maxCoversPerSlot?,
 *  maxPartiesPerSlot?, minPartySize?, maxPartySize?, isActive?} */
export function createReservationServicePeriodOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  body: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    `/restaurant/${restaurantId}/reservation-service-periods`,
    body,
    ownerToken
  );
}

/** PATCH /restaurant/:rid/reservation-service-periods/:periodId */
export function updateReservationServicePeriodOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  periodId: string,
  body: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "PATCH",
    `/restaurant/${restaurantId}/reservation-service-periods/${periodId}`,
    body,
    ownerToken
  );
}

/** DELETE /restaurant/:rid/reservation-service-periods/:periodId */
export function deleteReservationServicePeriodOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  periodId: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "DELETE",
    `/restaurant/${restaurantId}/reservation-service-periods/${periodId}`,
    undefined,
    ownerToken
  );
}

// ── Reservation turn times ───────────────────────────────────────────────────

/** GET /restaurant/:rid/reservation-turn-times */
export function listReservationTurnTimesOwnerRaw(
  ownerToken: string,
  restaurantId: string
): Promise<RawResponse<OwnerEnvelope<Record<string, unknown>[]>>> {
  return apiRequestRaw(
    "GET",
    `/restaurant/${restaurantId}/reservation-turn-times`,
    undefined,
    ownerToken
  );
}

/** POST /restaurant/:rid/reservation-turn-times */
export function createReservationTurnTimeOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  body: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    `/restaurant/${restaurantId}/reservation-turn-times`,
    body,
    ownerToken
  );
}

/** PATCH /restaurant/:rid/reservation-turn-times/:turnTimeId */
export function updateReservationTurnTimeOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  turnTimeId: string,
  body: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "PATCH",
    `/restaurant/${restaurantId}/reservation-turn-times/${turnTimeId}`,
    body,
    ownerToken
  );
}

/** DELETE /restaurant/:rid/reservation-turn-times/:turnTimeId */
export function deleteReservationTurnTimeOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  turnTimeId: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "DELETE",
    `/restaurant/${restaurantId}/reservation-turn-times/${turnTimeId}`,
    undefined,
    ownerToken
  );
}

// ── Reservation date overrides ───────────────────────────────────────────────

/** GET /restaurant/:rid/reservation-date-overrides */
export function listReservationDateOverridesOwnerRaw(
  ownerToken: string,
  restaurantId: string
): Promise<RawResponse<OwnerEnvelope<Record<string, unknown>[]>>> {
  return apiRequestRaw(
    "GET",
    `/restaurant/${restaurantId}/reservation-date-overrides`,
    undefined,
    ownerToken
  );
}

/** POST /restaurant/:rid/reservation-date-overrides */
export function createReservationDateOverrideOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  body: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    `/restaurant/${restaurantId}/reservation-date-overrides`,
    body,
    ownerToken
  );
}

/** DELETE /restaurant/:rid/reservation-date-overrides/:overrideId */
export function deleteReservationDateOverrideOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  overrideId: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "DELETE",
    `/restaurant/${restaurantId}/reservation-date-overrides/${overrideId}`,
    undefined,
    ownerToken
  );
}

// ── Reservations (dashboard/owner-created + list) ────────────────────────────

/** GET /restaurant/:rid/reservations?date=&status=&kind= — date is required
 *  by the backend; status/kind are optional filters. */
export function listReservationsOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  params: { date: string; status?: string; kind?: string }
): Promise<RawResponse<{ reservations?: Record<string, unknown>[] }>> {
  return apiRequestRaw(
    "GET",
    `/restaurant/${restaurantId}/reservations${toQuery(params)}`,
    undefined,
    ownerToken
  );
}

/** POST /restaurant/:rid/reservations {kind?, partySize, scheduledAt,
 *  guestName, guestPhone, guestEmail?, guestNotes?, internalNotes?,
 *  clientRequestId?} */
export function createReservationOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  body: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    `/restaurant/${restaurantId}/reservations`,
    body,
    ownerToken
  );
}

/** PATCH /restaurant/:rid/reservations/:reservationId */
export function patchReservationOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  reservationId: string,
  body: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "PATCH",
    `/restaurant/${restaurantId}/reservations/${reservationId}`,
    body,
    ownerToken
  );
}

// ── Table service (open checks) — the POS tab/* endpoint family ─────────────
//
// Feature reference: restaunax/docs/features/TABLE_SERVICE_OPEN_CHECKS.md.
// The payment ones also take a placed, unpaid order that is not an open check
// (RestauNax feat/saved-cards-checkout; pos/32-one-order-one-payment).
// Flag-gated per restaurant (RestaurantSettings.tableServiceEnabled). Auth
// model: every endpoint needs a TABLET JWT; the ones that move money or edit
// an order additionally need an X-Staff-Session header (staff sign-in JWT).
// Cash legs are drawer-gated: the device must be REGISTER mode (admin-created
// devices default to REGISTER; OWNER-created ones default KITCHEN_DISPLAY and
// owners may not create REGISTER at all) with an OPEN register session
// assigned to the signed-in staff member.

/** Generic settings PUT — the backend merges arbitrary RestaurantSettings
 *  fields (creates the row when missing). Used to flip tableServiceEnabled. */
export async function updateRestaurantSettingsApi(
  accessToken: string,
  restaurantId: string,
  patch: Record<string, unknown>
): Promise<void> {
  await apiRequest<unknown>(
    "PUT",
    `/api/restaurantId/${restaurantId}/settings`,
    patch,
    accessToken
  );
}

/**
 * POST /api/admin/addons/restaurants/:restaurantId/overrides {feature,
 * enabled, reason?} — admin force-enable/disable of one feature for one
 * restaurant, independent of its plan. 201 on create. First entitlement
 * override helper in this repo.
 */
export function setFeatureOverrideAdminRaw(
  adminToken: string,
  restaurantId: string,
  feature: string,
  enabled: boolean,
  reason?: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    `/api/admin/addons/restaurants/${restaurantId}/overrides`,
    { feature, enabled, ...(reason !== undefined ? { reason } : {}) },
    adminToken
  );
}

/**
 * DELETE /api/admin/addons/restaurants/:restaurantId/overrides/:feature —
 * remove the override, reverting the restaurant to its plan-derived
 * entitlement for that feature.
 */
export function deleteFeatureOverrideAdminRaw(
  adminToken: string,
  restaurantId: string,
  feature: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "DELETE",
    `/api/admin/addons/restaurants/${restaurantId}/overrides/${feature}`,
    undefined,
    adminToken
  );
}

/**
 * POST /restaurant/:rid/staff/my-pin — set the owner's own POS PIN. Creates
 * (or reuses) their MANAGER membership and returns its staffMemberId, which is
 * what /api/tablet/staff/sign-in needs. PIN: 4–8 digits, not all-identical,
 * not sequential.
 */
export async function setOwnerPosPin(
  ownerToken: string,
  restaurantId: string,
  pin: string,
  {
    clocksIn = false,
  }: {
    /** The owner works shifts in this spec: turn "Clocks in" on. A new owner
     *  row starts with it off (RestauNax #1098), which keeps their hours out
     *  of timecards, labor and tips by hours. */
    clocksIn?: boolean;
  } = {}
): Promise<string> {
  const data = await apiRequest<{ data?: { staffMemberId?: string } }>(
    "POST",
    `/restaurant/${restaurantId}/staff/my-pin`,
    { pin },
    ownerToken
  );
  const id = data.data?.staffMemberId;
  if (!id) throw new Error("setOwnerPosPin: response missing staffMemberId");
  if (clocksIn) {
    const on = await ownerStaffRaw(
      ownerToken,
      restaurantId,
      "PATCH",
      `/${id}`,
      {
        tracksTime: true,
      }
    );
    if (!on.ok)
      throw new Error(`setOwnerPosPin: Clocks in: ${JSON.stringify(on.data)}`);
  }
  return id;
}

/** POST /api/tablet/staff/sign-in — RAW sibling of tabletStaffSignIn below,
 *  for specs that need to assert a refusal (e.g. STAFF_TERMINAL_LOCKED while
 *  the register is open and assigned to someone else). */
export function tabletStaffSignInRaw(
  tabletToken: string,
  staffMemberId: string,
  pin: string
): Promise<
  RawResponse<{ data?: { staffSessionToken?: string }; message?: string }>
> {
  return apiRequestRaw(
    "POST",
    "/api/tablet/staff/sign-in",
    { staffMemberId, pin },
    tabletToken
  );
}

/** POST /api/tablet/staff/sign-in {staffMemberId, pin} → staff session JWT
 *  (12h TTL), sent on money/edit endpoints as X-Staff-Session. */
export async function tabletStaffSignIn(
  tabletToken: string,
  staffMemberId: string,
  pin: string
): Promise<string> {
  const data = await apiRequest<{ data?: { staffSessionToken?: string } }>(
    "POST",
    "/api/tablet/staff/sign-in",
    { staffMemberId, pin },
    tabletToken
  );
  const token = data.data?.staffSessionToken;
  if (!token)
    throw new Error("tabletStaffSignIn: response missing staffSessionToken");
  return token;
}

const staffHeaders = (staffSession: string): Record<string, string> => ({
  "X-Staff-Session": staffSession,
});

/** POST /api/tablet/register/open — open the device's cash drawer session
 *  (REGISTER-mode device; MANAGER self-authorizes OPEN_REGISTER). */
export async function openRegisterSessionPos(
  tabletToken: string,
  staffSession: string,
  openingFloat = 100
): Promise<string> {
  const res = await apiRequestRaw<{
    data?: { sessionId?: string };
    message?: string;
  }>(
    "POST",
    "/api/tablet/register/open",
    { openingFloat },
    tabletToken,
    staffHeaders(staffSession)
  );
  if (!res.ok || !res.data.data?.sessionId) {
    throw new Error(
      `openRegisterSessionPos → ${res.status}: ${JSON.stringify(res.data)}`
    );
  }
  return res.data.data.sessionId;
}

/** One settlement leg as the tab endpoints answer it (giftCardLast4, never the
 *  full code — wire contract with the POS build). */
export interface TabLeg {
  id: string;
  orderId?: string;
  purpose?: string;
  status: string;
  paymentMethod: string;
  amount: number;
  tipAmount: number | null;
  cashTendered?: number | null;
  cashChange?: number | null;
  stripePaymentIntentId?: string | null;
  giftCardId?: string | null;
  giftCardLast4?: string | null;
  clientRequestId?: string | null;
}

/** Shared response shape of every tab settlement endpoint:
 *  {leg, remaining, closed} — remaining is SERVER-computed AFTER the leg. */
export interface TabLegResponse {
  leg?: TabLeg | null;
  remaining?: number;
  closed?: boolean;
  cashChange?: number;
  cardBalance?: number | null;
  replayed?: boolean;
  paymentIntentId?: string;
  clientSecret?: string | null;
  amount?: number;
  fee?: number;
  /** settle-cash with applyCashDiscount: the check was re-priced at the
   *  dual-pricing cash tier and this leg collected exactly `total`. */
  cashTier?: { cashDiscount: number; total: number };
  message?: string;
  success?: boolean;
}

/** POST /api/tablet/create-order — raw (openCheck bodies included). Response
 *  201 {id, orderNumber: RECEIPT number, dailyOrderNumber, status, total}. */
export function createTabletOrderRaw(
  tabletToken: string,
  staffSession: string | undefined,
  body: Record<string, unknown>
): Promise<
  RawResponse<{
    id?: string;
    /** PERMANENT receipt number (legacy tablet wire name). */
    orderNumber?: string;
    /** Daily "Order #" (null for orders without one). */
    dailyOrderNumber?: number | null;
    status?: string;
    total?: number;
    message?: string;
  }>
> {
  return apiRequestRaw(
    "POST",
    "/api/tablet/create-order",
    body,
    tabletToken,
    staffSession ? staffHeaders(staffSession) : undefined
  );
}

export interface TabTableSummary {
  id: string;
  name: string;
  section: string | null;
  capacity: number | null;
  sortOrder: number;
  isActive: boolean;
  openChecks: {
    orderId: string;
    /** Daily "Order #" (platform naming rule — never the receipt). */
    orderNumber: number | null;
    /** Permanent "Receipt #". */
    receiptNumber: string;
    tabOpenedAt: string;
    remaining: number;
    serverName: string | null;
  }[];
}

/** GET /api/tablet/tables — the section-grouped picker grid with live
 *  open-check summaries. Tablet JWT only (no staff session needed). */
export function getTabletTablesRaw(
  tabletToken?: string
): Promise<RawResponse<{ tables?: TabTableSummary[]; message?: string }>> {
  return apiRequestRaw("GET", "/api/tablet/tables", undefined, tabletToken);
}

/** PATCH /api/tablet/orders/:id/tab/table {tableName} — table transfer. */
export function transferTabTableRaw(
  tabletToken: string,
  staffSession: string,
  orderId: string,
  tableName: string
): Promise<
  RawResponse<{
    success?: boolean;
    order?: { id: string; tableId: string | null; tableNumber: string | null };
    table?: { id: string; name: string; section: string | null };
    message?: string;
  }>
> {
  return apiRequestRaw(
    "PATCH",
    `/api/tablet/orders/${orderId}/tab/table`,
    { tableName },
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** PATCH /api/tablet/orders/:id/modify — full-replacement orderItems edit.
 *  On an unpaid tab the delta just moves Order.total (balanceDue stays 0).
 *  Below what a part-paid order already took, a gift card gets its money back
 *  first (`refundedToGiftCard`); the rest is cash (`requiresRefund`). */
export function modifyTabletOrderRaw(
  tabletToken: string,
  staffSession: string,
  orderId: string,
  body: Record<string, unknown>
): Promise<
  RawResponse<{
    success?: boolean;
    order?: { id: string; total: number; subtotal: number; tip: number };
    delta?: number;
    balanceDue?: number;
    requiresAdditionalPayment?: number;
    refundedToGiftCard?: number;
    requiresRefund?: number;
    message?: string;
  }>
> {
  return apiRequestRaw(
    "PATCH",
    `/api/tablet/orders/${orderId}/modify`,
    body,
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** POST …/tab/settle-cash {amount, cashTendered, tip?, idempotencyKey} —
 *  drawer-gated cash leg; idempotent per (orderId, idempotencyKey). */
export function settleTabCashRaw(
  tabletToken: string,
  staffSession: string,
  orderId: string,
  body: {
    amount?: number;
    cashTendered?: number;
    tip?: number;
    idempotencyKey?: string;
    /** Dual pricing: settle the WHOLE untouched check at the cash tier. */
    applyCashDiscount?: boolean;
  }
): Promise<RawResponse<TabLegResponse>> {
  return apiRequestRaw(
    "POST",
    `/api/tablet/orders/${orderId}/tab/settle-cash`,
    body,
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** POST …/tab/settle-gift-card {code, amount, idempotencyKey} — gift leg.
 *  NO tip allowed (400); not drawer-gated, so no staff session required. */
export function settleTabGiftCardRaw(
  tabletToken: string,
  orderId: string,
  body: {
    code?: string;
    amount?: number;
    tip?: number;
    idempotencyKey?: string;
  }
): Promise<RawResponse<TabLegResponse>> {
  return apiRequestRaw(
    "POST",
    `/api/tablet/orders/${orderId}/tab/settle-gift-card`,
    body,
    tabletToken
  );
}

/** POST …/tab/create-terminal-intent {amount, tip?, readerId?} — start a card
 *  leg: PENDING OrderPayment + bound card_present PaymentIntent. */
export function createTabTerminalIntentRaw(
  tabletToken: string,
  orderId: string,
  body: { amount?: number; tip?: number; readerId?: string }
): Promise<RawResponse<TabLegResponse>> {
  return apiRequestRaw(
    "POST",
    `/api/tablet/orders/${orderId}/tab/create-terminal-intent`,
    body,
    tabletToken
  );
}

/** POST …/tab/cancel-terminal-intent {paymentIntentId} — abandon a PENDING
 *  card leg (cancels the PI, flips the row FAILED). Idempotent. */
export function cancelTabTerminalIntentRaw(
  tabletToken: string,
  orderId: string,
  paymentIntentId: string
): Promise<RawResponse<TabLegResponse>> {
  return apiRequestRaw(
    "POST",
    `/api/tablet/orders/${orderId}/tab/cancel-terminal-intent`,
    { paymentIntentId },
    tabletToken
  );
}

/** POST /api/tablet/cancel-order/:id {reason} — tab guard: blocked once any
 *  leg SUCCEEDED; a fresh (no settled legs) check cancels cleanly. */
export function cancelTabletOrderRaw(
  tabletToken: string,
  staffSession: string,
  orderId: string,
  reason: string
): Promise<
  RawResponse<{ success?: boolean; action?: string; message?: string }>
> {
  return apiRequestRaw(
    "POST",
    `/api/tablet/cancel-order/${orderId}`,
    { reason },
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** GET /api/order/:orderId with an owner token — full order, loosely typed for
 *  the tab assertions (orderType, paymentStatus, table fields, tip, total).
 *  NOTE (task-3): this controller's own Prisma `include` does NOT select
 *  `payments` — use `getOrderStatisticsDetailRaw` below when a test needs to
 *  see the OrderPayment rows themselves (e.g. proving an idempotent replay
 *  left exactly one). */
export function getOrderFullRaw(
  accessToken: string,
  orderId: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw("GET", `/api/order/${orderId}`, undefined, accessToken);
}

/** GET /api/order/statistics/:orderId with an owner token — the owner
 *  detail-dialog endpoint. Unlike getOrderFullRaw's route, THIS one's
 *  Prisma `include` selects `payments` (every OrderPayment row: status,
 *  paymentMethod, amount, ...), which is what a POS idempotency/split-tender
 *  test needs to count settled legs directly rather than trusting only the
 *  settle-cash response. Flat response (no {success,data} envelope), same
 *  as getOrderFullRaw. */
export function getOrderStatisticsDetailRaw(
  accessToken: string,
  orderId: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "GET",
    `/api/order/statistics/${orderId}`,
    undefined,
    accessToken
  );
}

// ── Table management & reservations — tablet host stand ──────────────────────
//
// Feature: table-management-reservations-eager-teacup. Device token only for
// /floor; device + staff (X-Staff-Session) for everything else here that
// touches host-stand state, table CRUD, or reservation lifecycle.

/** GET /api/tablet/floor — device token ONLY, no staff session required. */
export function getFloorRaw(
  tabletToken?: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw("GET", "/api/tablet/floor", undefined, tabletToken);
}

/** GET /api/tablet/host[?date=] — host-stand feed: reservations, waitlist,
 *  and table states for the given date (defaults server-side when omitted). */
export function getHostRaw(
  tabletToken: string,
  staffSession: string,
  date?: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "GET",
    `/api/tablet/host${toQuery({ date })}`,
    undefined,
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** POST /api/tablet/tables {name, sectionId?, capacity?, minCapacity?,
 *  isActive?} — create a table from the tablet host screen. */
export function createTableTabletRaw(
  tabletToken: string,
  staffSession: string,
  body: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    "/api/tablet/tables",
    body,
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** PATCH /api/tablet/tables/:tableId */
export function updateTableTabletRaw(
  tabletToken: string,
  staffSession: string,
  tableId: string,
  body: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "PATCH",
    `/api/tablet/tables/${tableId}`,
    body,
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** POST /api/tablet/tables/:tableId/state {state: "DIRTY"|"BLOCKED"|"CLEAR"}. */
export function setTableStateTabletRaw(
  tabletToken: string,
  staffSession: string,
  tableId: string,
  state: "DIRTY" | "BLOCKED" | "CLEAR"
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    `/api/tablet/tables/${tableId}/state`,
    { state },
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** POST /api/tablet/reservations {kind?, partySize, guestName, guestPhone,
 *  scheduledAt?, quotedWaitMinutes?, guestNotes?, clientRequestId?} — create
 *  a reservation or waitlist entry from the host stand. */
export function createReservationTabletRaw(
  tabletToken: string,
  staffSession: string,
  body: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    "/api/tablet/reservations",
    body,
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** POST /api/tablet/reservations/:id/notify */
export function notifyReservationTabletRaw(
  tabletToken: string,
  staffSession: string,
  reservationId: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    `/api/tablet/reservations/${reservationId}/notify`,
    undefined,
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** POST /api/tablet/reservations/:id/status {action: "confirm"|"arrive"|
 *  "partially_seat"|"seat"|"no_show"|"cancel"|"complete"|"reinstate"} —
 *  lifecycle transition. `seat` (2026-10-31) is only "the rest of the party
 *  arrived": PARTIALLY_SEATED → SEATED on the tables they already have (any
 *  other status → 400 RESERVATION_INVALID_TRANSITION; a first seating goes
 *  through /seat). */
export function reservationStatusTabletRaw(
  tabletToken: string,
  staffSession: string,
  reservationId: string,
  action:
    | "confirm"
    | "arrive"
    | "partially_seat"
    | "seat"
    | "no_show"
    | "cancel"
    | "complete"
    | "reinstate"
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    `/api/tablet/reservations/${reservationId}/status`,
    { action },
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** POST /api/tablet/reservations/:id/seat {tableIds, guestCount?,
 *  clientRequestId?} — seat a reservation; response carries
 *  {reservation, prefill} (prefill feeds the create-order screen).
 *  `guestCount` below the party size → PARTIALLY_SEATED (2026-10-31);
 *  omitted or the full count → SEATED. */
export function seatReservationTabletRaw(
  tabletToken: string,
  staffSession: string,
  reservationId: string,
  body: { tableIds: string[]; guestCount?: number; clientRequestId?: string }
): Promise<
  RawResponse<{
    reservation?: Record<string, unknown>;
    prefill?: Record<string, unknown>;
    message?: string;
  }>
> {
  return apiRequestRaw(
    "POST",
    `/api/tablet/reservations/${reservationId}/seat`,
    body,
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** POST /api/tablet/reservations/:id/tables {tableIds} — manually HOLD a
 *  table for an upcoming booking (2026-10-12). Holds open at
 *  scheduledAt − reservedSoonLeadMinutes (earlier → 409
 *  RESERVATION_HOLD_TOO_EARLY); `tableIds: []` releases and is always
 *  allowed. Data: {tables}. */
export function holdReservationTablesTabletRaw(
  tabletToken: string,
  staffSession: string,
  reservationId: string,
  tableIds: string[]
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    `/api/tablet/reservations/${reservationId}/tables`,
    { tableIds },
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** PATCH /api/tablet/reservations/:id {guestName?, guestPhone?, partySize?,
 *  scheduledAt?, guestNotes?, internalNotes?, quotedWaitMinutes?} — the host
 *  stand edits a row. What it accepts (2026-10-31, editableFieldsFor): a
 *  BOOKED/CONFIRMED booking everything; an ARRIVED booking partySize + notes;
 *  a WAITLIST entry in BOOKED/NOTIFIED name, phone, party, notes and
 *  quotedWaitMinutes (createdAt kept); anything else 409
 *  RESERVATION_NOT_EDITABLE. A move into the past → 400 RESERVATION_IN_PAST;
 *  a bad quote → 400 RESERVATION_QUOTED_WAIT_INVALID; moving the time
 *  releases a held table. Data: the serialized reservation (+ advisory
 *  `pacingExceeded` / `tablesExceeded`, present only when true). */
export function updateReservationTabletRaw(
  tabletToken: string,
  staffSession: string,
  reservationId: string,
  body: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "PATCH",
    `/api/tablet/reservations/${reservationId}`,
    body,
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** POST /api/tablet/orders/:orderId/tab/check-presented — the guest check
 *  printed; stamps Order.checkPresentedAt on the FIRST call only (a reprint
 *  answers the original stamp). Data: {checkPresentedAt}. */
export function markCheckPresentedTabletRaw(
  tabletToken: string,
  staffSession: string,
  orderId: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    `/api/tablet/orders/${orderId}/tab/check-presented`,
    undefined,
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** GET /api/tablet/waitlist/quote?partySize= — advisory wait quote. Data:
 *  {quotedMinutes, lowMinutes, highMinutes, partiesAhead, fittingTables,
 *  expectedTableName, reason: "LIVE"|"NO_TABLE_FITS"|"JOIN_TABLES",
 *  joinTableIds?}. */
export function getWaitlistQuoteTabletRaw(
  tabletToken: string,
  staffSession: string,
  partySize: number
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "GET",
    `/api/tablet/waitlist/quote${toQuery({ partySize })}`,
    undefined,
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** GET /restaurant/:rid/reservation-turn-times/insights?days=7|30|90 — the
 *  dashboard's turn insights (any other `days` falls back to 30). Data:
 *  {days, totalTurns, clearedManually, clearedAutomatically,
 *  clearedBySeating, stillOpen, bands[], waitlist{...}, bookingSources}. */
export function getTurnInsightsOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  days?: number
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "GET",
    `/restaurant/${restaurantId}/reservation-turn-times/insights${toQuery({ days })}`,
    undefined,
    ownerToken
  );
}

/** POST /api/tablet/tables/:tableId/seat {guestCount} — seat a walk-in
 *  party before any order (the table reads SEATED). Data: {tableId,
 *  tableName, guestCount, seatedAt}. */
export function seatWalkInTabletRaw(
  tabletToken: string,
  staffSession: string,
  tableId: string,
  guestCount: number
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    `/api/tablet/tables/${tableId}/seat`,
    { guestCount },
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** POST /api/tablet/tables/:tableId/unseat — the walk-in party left before
 *  ordering. Idempotent. Data: {tableId, reservationId}. */
export function unseatWalkInTabletRaw(
  tabletToken: string,
  staffSession: string,
  tableId: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    `/api/tablet/tables/${tableId}/unseat`,
    undefined,
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** POST /api/tablet/tables/seat-party {tableIds, guestCount, guestName?,
 *  guestPhone?, guestNotes?, clientRequestId?} — seat a walk-in party across
 *  joined tables. 201 (200 on replay); data: the party's reservation row +
 *  `prefill`. */
export function seatPartyTabletRaw(
  tabletToken: string,
  staffSession: string,
  body: { tableIds: string[]; guestCount: number } & Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    "/api/tablet/tables/seat-party",
    body,
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** GET /api/tablet/tables/join-suggestions?partySize=&purpose=seat|hold
 *  &tableId= — tables to push together for a big party. Data:
 *  {suggestions: [{tableIds, tableNames, totalCapacity, source:
 *  "SAVED"|"ADJACENT", combinationName?}]}. */
export function getJoinSuggestionsTabletRaw(
  tabletToken: string,
  staffSession: string,
  query: { partySize: number; purpose?: "seat" | "hold"; tableId?: string }
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "GET",
    `/api/tablet/tables/join-suggestions${toQuery(query)}`,
    undefined,
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** PUT /api/owner-app/me/push-token {token, platform?, locale?} — the Owner
 *  app registers its device for push (arrival alerts, 2026-10-12). Any
 *  signed-in user; 400 OWNER_APP_FAILED without a token. Pass `null` as the
 *  access token to probe the unauthenticated refusal. */
export function putOwnerPushTokenRaw(
  accessToken: string | null,
  body: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "PUT",
    "/api/owner-app/me/push-token",
    body,
    accessToken ?? undefined
  );
}

/** DELETE /api/owner-app/me/push-token {token} — sign-out on this device.
 *  Idempotent (deleteMany scoped to the caller). */
export function deleteOwnerPushTokenRaw(
  accessToken: string,
  token: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "DELETE",
    "/api/owner-app/me/push-token",
    { token },
    accessToken
  );
}

/** POST /api/tablet/reservations/:id/tables/keep — the host answers "keep
 *  holding" past the late mark; stamps Reservation.tableHoldKeptAt
 *  (409 RESERVATION_NOT_HOLDING when it holds nothing). Data:
 *  {tableHoldKeptAt}. */
export function keepReservationHoldTabletRaw(
  tabletToken: string,
  staffSession: string,
  reservationId: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    `/api/tablet/reservations/${reservationId}/tables/keep`,
    undefined,
    tabletToken,
    staffHeaders(staffSession)
  );
}

// ── Public reservations (no auth) ────────────────────────────────────────────

/** GET /api/public/restaurants/:rid/reservation-availability?date=&partySize=
 *  — the storefront/booking-widget availability check. Data also carries
 *  (2026-10-31) `timeZone` (IANA) and `minPartySize` / `maxPartySize` (over
 *  the active PACED periods; null when none); slots are unique + sorted. */
export function getPublicAvailabilityRaw(
  restaurantId: string,
  date: string,
  partySize: number
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "GET",
    `/api/public/restaurants/${restaurantId}/reservation-availability${toQuery({
      date,
      partySize,
    })}`,
    undefined
  );
}

/** GET /api/public/restaurants/:rid/reservation-availability/days?from=&to=
 *  &partySize= — the booking widget's date strip (2026-10): restaurant-local
 *  dates, inclusive, at most 31 days. Data: {today, lastBookableDate, days:
 *  [{date, status: available|closed|no_service|party_out_of_range|full|
 *  passed|outside_window}]}. */
export function getPublicAvailabilityDaysRaw(
  restaurantId: string,
  query: { from: string; to: string; partySize: number }
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "GET",
    `/api/public/restaurants/${restaurantId}/reservation-availability/days${toQuery(query)}`,
    undefined
  );
}

/** POST /api/public/restaurants/:rid/reservations {guestName, guestPhone,
 *  partySize, scheduledAt, guestEmail?, guestNotes?, clientRequestId?} —
 *  guest self-service booking. Caps (2026-10-31): guestName 100, guestNotes
 *  500, guestEmail 254 + email-shaped — else 400 SYSTEM_VALIDATION_ERROR. */
export function createPublicReservationRaw(
  restaurantId: string,
  body: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    `/api/public/restaurants/${restaurantId}/reservations`,
    body
  );
}

/** GET /api/public/reservations/manage/:manageToken — guest self-manage view
 *  (the link sent by the confirmation SMS/email). Carries `timeZone` since
 *  2026-10-31. */
export function getManagedReservationRaw(
  manageToken: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "GET",
    `/api/public/reservations/manage/${manageToken}`,
    undefined
  );
}

/** DELETE /api/public/reservations/manage/:manageToken — guest self-cancel. */
export function cancelManagedReservationRaw(
  manageToken: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "DELETE",
    `/api/public/reservations/manage/${manageToken}`,
    undefined
  );
}

// ── Register (device + staff) ────────────────────────────────────────────────
//
// Envelope shape confirmed live, task-3 — same `OwnerEnvelope<T>` declared
// above for the owner table/reservation wrappers.

/** GET /api/tablet/register/status */
export function getRegisterStatusPosRaw(
  tabletToken: string,
  staffSession: string
): Promise<RawResponse<OwnerEnvelope<Record<string, unknown>>>> {
  return apiRequestRaw(
    "GET",
    "/api/tablet/register/status",
    undefined,
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** POST /api/tablet/register/open {openingFloat, managerPin?, note?} — RAW
 *  sibling of openRegisterSessionPos above, for specs that need to assert
 *  400s (e.g. a session already open, or a non-REGISTER-mode device). */
export function openRegisterSessionPosRaw(
  tabletToken: string,
  staffSession: string,
  body: { openingFloat: number; managerPin?: string; note?: string }
): Promise<RawResponse<OwnerEnvelope<{ sessionId?: string }>>> {
  return apiRequestRaw(
    "POST",
    "/api/tablet/register/open",
    body,
    tabletToken,
    staffHeaders(staffSession)
  );
}

/** POST /api/tablet/register/close {countedCash, dropAmount?, managerPin?,
 *  note?} — blind-count reconciliation. data: {sessionId, expectedCash,
 *  countedCash, overShort}. */
export function closeRegisterSessionPosRaw(
  tabletToken: string,
  staffSession: string,
  body: {
    countedCash: number;
    dropAmount?: number;
    managerPin?: string;
    note?: string;
  }
): Promise<
  RawResponse<
    OwnerEnvelope<{
      sessionId?: string;
      expectedCash?: number;
      countedCash?: number;
      overShort?: number;
    }>
  >
> {
  return apiRequestRaw(
    "POST",
    "/api/tablet/register/close",
    body,
    tabletToken,
    staffHeaders(staffSession)
  );
}

// ── Staff manage (device + staff, needs MANAGE_STAFF / MANAGER session) ─────

/** POST /api/tablet/staff/manage {firstName, lastName, pin, staffRole,
 *  capabilityGrants?, capabilityRevokes?} — mint a PIN-only staff member.
 *  201; used to create a STAFF-role member for negative capability tests. */
export function createPinStaffTabletRaw(
  tabletToken: string,
  staffSession: string,
  body: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    "/api/tablet/staff/manage",
    body,
    tabletToken,
    staffHeaders(staffSession)
  );
}

// ── Admin user management ────────────────────────────────────────────────────
//
// Helpers for tests/dashboard/admin/users.spec.ts. They seed/inspect/clean up
// users via the backend so the UI tests can confirm server-side effects, and
// so the invite→claim→login journey can run without a browser for the
// out-of-tab parts. Note: the invite endpoint never returns the token — it is
// delivered only by email (extract it with emailHelper.extractInviteToken).

/** Result of a request that may legitimately be non-2xx (negative tests). */
export interface RawResponse<T = unknown> {
  status: number;
  ok: boolean;
  data: T;
}

// Transient statuses worth retrying: gateway/availability blips from the
// shared QA infra. Deliberately EXCLUDES 500 — negative tests assert on 500s
// (they're usually deterministic backend bugs, e.g. the TC-92 coupon edit),
// and retrying them would only slow the failure down.
const RETRYABLE_STATUSES = new Set([502, 503, 504]);
const MAX_RETRIES = 2;
const RETRY_BACKOFF_MS = [1_000, 3_000];

/**
 * Like apiRequest, but returns the status/body instead of throwing on non-2xx.
 * Retries transient failures (network error, timeout, 502/503/504) up to
 * MAX_RETRIES times with backoff — a single QA gateway blip during
 * setup/teardown shouldn't abort the whole run or leak cleanup.
 */
export async function apiRequestRaw<T = unknown>(
  method: string,
  path: string,
  body?: unknown,
  accessToken?: string,
  extraHeaders?: Record<string, string>
): Promise<RawResponse<T>> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (attempt > 0) {
      const delay = RETRY_BACKOFF_MS[attempt - 1] ?? 3_000;
      console.warn(
        `[apiHelper] transient failure on ${method} ${path} — retry ${attempt}/${MAX_RETRIES} in ${delay}ms`
      );
      await new Promise((r) => setTimeout(r, delay));
    }
    try {
      const res = await apiRequestOnce<T>(
        method,
        path,
        body,
        accessToken,
        extraHeaders
      );
      if (RETRYABLE_STATUSES.has(res.status) && attempt < MAX_RETRIES) {
        lastError = new Error(`API ${method} ${path} → ${res.status}`);
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (attempt < MAX_RETRIES) continue;
    }
  }
  throw lastError;
}

/** Single-shot fetch — retry policy lives in apiRequestRaw above. */
async function apiRequestOnce<T = unknown>(
  method: string,
  path: string,
  body?: unknown,
  accessToken?: string,
  extraHeaders?: Record<string, string>
): Promise<RawResponse<T>> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(extraHeaders ?? {}),
  };
  if (accessToken) headers["Authorization"] = `Bearer ${accessToken}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    let res: Response;
    try {
      res = await fetch(`${BACKEND_URL}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
    } catch (err) {
      if (controller.signal.aborted) {
        throw new Error(
          `API ${method} ${path} timed out after ${REQUEST_TIMEOUT_MS}ms. ` +
            `Is BACKEND_URL=${BACKEND_URL} correct and reachable?`
        );
      }
      throw err;
    }
    const text = await res.text();
    let data: unknown = text;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      /* leave as text */
    }
    return { status: res.status, ok: res.ok, data: data as T };
  } finally {
    clearTimeout(timer);
  }
}

/** GET /restaurant/restaurantId/:id/export?data=transactions — every payment
 *  record of the restaurant, as CSV text (404 when there is none). */
export function transactionsCsvRaw(
  accessToken: string,
  restaurantId: string
): Promise<RawResponse<string>> {
  return apiRequestRaw(
    "GET",
    `/restaurant/restaurantId/${restaurantId}/export?data=transactions`,
    undefined,
    accessToken
  );
}

export interface InviteUserBody {
  email: string;
  role: string;
  firstName?: string;
  lastName?: string;
  restaurantId?: string;
}

export interface InviteUserResult {
  id: string;
  email: string;
  role: string;
  restaurantId: string | null;
  expiresAt: string;
}

/** POST /api/admin/users/invite — seed an invitation. Token is NOT returned. */
export async function inviteUserApi(
  adminToken: string,
  body: InviteUserBody
): Promise<InviteUserResult> {
  const data = await apiRequest<{ invitation: InviteUserResult }>(
    "POST",
    "/api/admin/users/invite",
    body,
    adminToken
  );
  return data.invitation;
}

export interface AdminCreateUserBody {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  role: string;
}

/**
 * POST /api/admin/users — create a real User directly (no email/claim needed).
 * Used to seed a deletable target row for the side-sheet mutation tests, with a
 * known password so the same account can also drive a UI login. Returns the new
 * user's id + email.
 */
export async function adminCreateUser(
  adminToken: string,
  body: AdminCreateUserBody
): Promise<{ id: string; email: string }> {
  const data = await apiRequest<{ user: { id: string; email: string } }>(
    "POST",
    "/api/admin/users",
    body,
    adminToken
  );
  return data.user;
}

/** Raw invite — for negative cases (e.g. duplicate email → 400). */
export function inviteUserRaw(
  adminToken: string,
  body: InviteUserBody
): Promise<RawResponse> {
  return apiRequestRaw("POST", "/api/admin/users/invite", body, adminToken);
}

export interface AdminUserListItem {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  role: string;
  isActive: boolean;
  createdAt: string;
  ownedRestaurants?: { id: string; name: string }[];
}

/** GET /api/admin/users[?q=] — list users (optionally filtered by search). */
export async function adminListUsers(
  adminToken: string,
  q?: string
): Promise<AdminUserListItem[]> {
  const path = q
    ? `/api/admin/users?q=${encodeURIComponent(q)}`
    : "/api/admin/users";
  const data = await apiRequest<{ users: AdminUserListItem[] }>(
    "GET",
    path,
    undefined,
    adminToken
  );
  return data.users ?? [];
}

/** Raw role change — for negative cases (e.g. a nonexistent role name → 400). */
export function updateUserRoleRaw(
  adminToken: string,
  userId: string,
  role: string
): Promise<RawResponse> {
  return apiRequestRaw(
    "PUT",
    `/api/roles/users/${userId}`,
    { role },
    adminToken
  );
}

/** Raw toggle-status — for negative cases (e.g. a nonexistent user id → 404). */
export function toggleUserStatusRaw(
  adminToken: string,
  userId: string
): Promise<RawResponse> {
  return apiRequestRaw(
    "PUT",
    `/api/admin/users/${userId}/toggle-status`,
    undefined,
    adminToken
  );
}

/** GET /api/admin/users/:id — full user detail (role, isActive, restaurants…). */
export function adminGetUser(
  adminToken: string,
  userId: string
): Promise<Record<string, unknown>> {
  return apiRequest<Record<string, unknown>>(
    "GET",
    `/api/admin/users/${userId}`,
    undefined,
    adminToken
  );
}

// ── Roles & permissions (always discovered dynamically — never hardcode) ─────

/** GET /api/roles — available role names (normalizes string|{name} shapes). */
export async function getRoles(token: string): Promise<string[]> {
  const data = await apiRequest<{ roles: (string | { name: string })[] }>(
    "GET",
    "/api/roles",
    undefined,
    token
  );
  return (data.roles ?? []).map((r) => (typeof r === "string" ? r : r.name));
}

/** GET /api/roles/:role/permissions — the default permissions for a role. */
export async function getRolePermissions(
  token: string,
  role: string
): Promise<string[]> {
  const data = await apiRequest<{ permissions: string[] }>(
    "GET",
    `/api/roles/${role}/permissions`,
    undefined,
    token
  );
  return data.permissions ?? [];
}

export interface UserPermissionsResult {
  rolePermissions: string[];
  userSpecificPermissions: { id: string; permission: string }[];
  availablePermissions: string[];
}

/** GET /api/roles/users/:id/permissions — a user's role + specific + available. */
export function getUserPermissions(
  adminToken: string,
  userId: string
): Promise<UserPermissionsResult> {
  return apiRequest<UserPermissionsResult>(
    "GET",
    `/api/roles/users/${userId}/permissions`,
    undefined,
    adminToken
  );
}

// ── Invite claim (registration) + access-level check ─────────────────────────

export interface RegisterWithInviteBody {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  userInvitationToken: string;
}

export interface RegisterResult {
  accessToken: string;
  userId: string;
  role: string;
  permissions: string[];
  restaurant: { id: string; name: string } | null;
}

/**
 * POST /register — claim a role-based invite as a NEW user. The backend mounts
 * register at /register (no /api prefix), matching the frontend. We try
 * /register first and fall back to /api/register defensively. Returns a 201
 * LoginRegisterResponse with the granted role + permissions.
 */
export async function registerWithInvite(
  body: RegisterWithInviteBody
): Promise<RegisterResult> {
  let res = await apiRequestRaw<RegisterResult & { message?: string }>(
    "POST",
    "/register",
    body
  );
  if (res.status === 404) {
    res = await apiRequestRaw<RegisterResult & { message?: string }>(
      "POST",
      "/api/register",
      body
    );
  }
  if (!res.ok) {
    throw new Error(
      `registerWithInvite failed → ${res.status}: ${JSON.stringify(res.data)}`
    );
  }
  return res.data;
}

export interface PlainRegisterBody {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
}

/**
 * POST /register — plain self-serve sign-up, no invite token. A fresh account
 * registers as role USER with only VIEW_RESTAURANT (confirmed live) — it does
 * NOT become OWNER until the user creates a restaurant. Used for setup/cleanup
 * in sign-up tests; UI-level negative cases (duplicate email, password
 * mismatch, weak password) are driven through the browser instead, matching
 * how the live form actually validates them.
 */
export async function register(
  body: PlainRegisterBody
): Promise<RegisterResult> {
  let res = await apiRequestRaw<RegisterResult & { message?: string }>(
    "POST",
    "/register",
    body
  );
  if (res.status === 404) {
    res = await apiRequestRaw<RegisterResult & { message?: string }>(
      "POST",
      "/api/register",
      body
    );
  }
  if (!res.ok) {
    throw new Error(
      `register failed → ${res.status}: ${JSON.stringify(res.data)}`
    );
  }
  return res.data;
}

/** Raw register — for negative cases (e.g. garbage invite token). */
export async function registerRaw(
  body: RegisterWithInviteBody
): Promise<RawResponse<RegisterResult & { message?: string }>> {
  let res = await apiRequestRaw<RegisterResult & { message?: string }>(
    "POST",
    "/register",
    body
  );
  if (res.status === 404) {
    res = await apiRequestRaw("POST", "/api/register", body);
  }
  return res;
}

export interface MeResult {
  id: string;
  email: string;
  role: string;
  permissions: string[];
  isActive?: boolean;
}

/**
 * The authenticated user's role + permissions (access level). Tries
 * /api/auth/me, falling back to /api/users/me. Both return the user (with a
 * merged permissions array); shapes are { user } or flat — tolerate both.
 */
export async function getMe(accessToken: string): Promise<MeResult> {
  let res = await apiRequestRaw<{ user?: MeResult } & Partial<MeResult>>(
    "GET",
    "/api/auth/me",
    undefined,
    accessToken
  );
  if (res.status === 404) {
    res = await apiRequestRaw("GET", "/api/users/me", undefined, accessToken);
  }
  if (!res.ok) {
    throw new Error(
      `getMe failed → ${res.status}: ${JSON.stringify(res.data)}`
    );
  }
  return (res.data.user ?? (res.data as MeResult)) as MeResult;
}

// ── User cleanup ─────────────────────────────────────────────────────────────

/** DELETE /api/admin/users/:id — best-effort (400 if the user owns restaurants). */
export function deleteUserApi(
  adminToken: string,
  userId: string
): Promise<RawResponse> {
  return apiRequestRaw(
    "DELETE",
    `/api/admin/users/${userId}`,
    undefined,
    adminToken
  );
}

/** Find a user by exact email and delete it. Best-effort; never throws. */
export async function deleteUserByEmail(
  adminToken: string,
  email: string
): Promise<void> {
  try {
    const users = await adminListUsers(adminToken, email);
    const match = users.find(
      (u) => u.email.toLowerCase() === email.toLowerCase()
    );
    if (match) await deleteUserApi(adminToken, match.id);
  } catch (err) {
    console.warn(`[apiHelper] deleteUserByEmail(${email}) failed:`, err);
  }
}

/** Drain the recorded-users cleanup file: delete each user, then clear the file. */
export async function deleteRecordedUsers(adminToken: string): Promise<void> {
  const emails = readUsersForCleanup();
  for (const email of emails) {
    await deleteUserByEmail(adminToken, email);
  }
  clearUsersForCleanup();
}

/**
 * POST /api/user-restaurants/assign-restaurant — sets Restaurant.ownerId and
 * promotes the target user's role USER→OWNER server-side (see
 * assignRestaurantToUser in restaunax-backend). Called via API, not the
 * dashboard UI: confirmed by direct source read (2026-07-11) that the only
 * frontend components referencing this endpoint (UserRestaurantList.tsx,
 * AssignRestaurantDialog.tsx) are dead code — imported nowhere — and the
 * "Restaurants" tab that would host an assign action is never rendered for
 * Role.USER in the first place (UserDetailsModal.tsx's ROLE_CONFIG only
 * grants that tab to OWNER/EMPLOYEE). There is currently no UI path to
 * complete this step — see TEST_COVERAGE.md's Known Technical Debt.
 *
 * Tolerates a specific known false-negative: the controller runs the
 * ownerId/role DB writes BEFORE sending a "you've been assigned a
 * restaurant" welcome email, and the two aren't in one transaction — any
 * email-provider failure throws from inside the same try block and the
 * whole request 500s, even though the assignment already succeeded.
 * Confirmed live 2026-07-11 (real backend bug, written up for the
 * frontend/backend team — see TEST_COVERAGE.md). The non-transactional bug
 * is unfixed; only its most common trigger (the metered Mailtrap sandbox's
 * send quota) went away when QA moved to Mailpit. Callers should verify the
 * real outcome (e.g. the owner can see the restaurant) rather than trust
 * this call's success alone.
 */
export async function assignRestaurantToUserApi(
  adminToken: string,
  userId: string,
  restaurantId: string
): Promise<void> {
  const res = await apiRequestRaw<{ message?: string }>(
    "POST",
    "/api/user-restaurants/assign-restaurant",
    { userId, restaurantId },
    adminToken
  );
  if (res.ok) return;
  const detail =
    typeof res.data === "string" ? res.data : JSON.stringify(res.data);
  if (res.status === 500 && /email limit is reached/i.test(detail)) {
    console.warn(
      "[apiHelper] assignRestaurantToUserApi: DB write likely succeeded despite a 500 " +
        "from the welcome-email send failing — known backend bug, proceeding."
    );
    return;
  }
  throw new Error(
    `API POST /api/user-restaurants/assign-restaurant → ${res.status}: ${detail}`
  );
}

/** Look up a user's id by exact email (admin token required). */
export async function findUserIdByEmail(
  adminToken: string,
  email: string
): Promise<string | undefined> {
  const users = await adminListUsers(adminToken, email);
  return users.find((u) => u.email.toLowerCase() === email.toLowerCase())?.id;
}

// ── Marketing: events, org coupons, lifecycle automations ────────────────────
// API-level fixtures + verification for the marketing suites
// (tests/dashboard/admin/marketing-*.spec.ts, owner 16-marketing-automations).

export interface ApiMarketingEvent {
  id: string;
  name: string;
  eventDate: string;
  isRecurring: boolean;
  status?: string;
  couponId?: string | null;
}

export async function getMarketingEventsApi(
  adminToken: string,
  filter: "upcoming" | "past" | "all" = "all"
): Promise<ApiMarketingEvent[]> {
  const data = await apiRequest<{ events: ApiMarketingEvent[] }>(
    "GET",
    `/api/marketing/events?filter=${filter}`,
    undefined,
    adminToken
  );
  return data.events ?? [];
}

export async function createMarketingEventApi(
  adminToken: string,
  input: {
    name: string;
    eventDate: string;
    couponId?: string;
    isRecurring?: boolean;
  }
): Promise<ApiMarketingEvent> {
  const data = await apiRequest<{ event: ApiMarketingEvent }>(
    "POST",
    "/api/marketing/events",
    input,
    adminToken
  );
  return data.event;
}

export async function deleteMarketingEventApi(
  adminToken: string,
  eventId: string
): Promise<void> {
  await apiRequest(
    "DELETE",
    `/api/marketing/events/${eventId}`,
    undefined,
    adminToken
  );
}

/**
 * Renew an event's coupon into the next year. Raw response on purpose — the
 * renew-twice idempotency regression asserts on the second call's status
 * (the original bug returned 400 "coupon already exists").
 */
export async function renewEventCouponRaw(
  adminToken: string,
  eventId: string
): Promise<
  RawResponse<{
    success: boolean;
    message?: string;
    coupon?: { id: string; code: string };
  }>
> {
  return apiRequestRaw(
    "POST",
    `/api/marketing/events/${eventId}/renew-coupon`,
    {},
    adminToken
  );
}

export interface ApiOrgCoupon {
  id: string;
  code: string;
  type: string;
  status?: string;
}

export async function createOrgCouponApi(
  adminToken: string,
  input: {
    code: string;
    type: string;
    value: number;
    description?: string;
    startDate: string;
    endDate: string;
    autoEnrollRestaurants?: boolean;
  }
): Promise<ApiOrgCoupon> {
  const data = await apiRequest<{ coupon: ApiOrgCoupon }>(
    "POST",
    "/api/coupons/organization",
    { autoEnrollRestaurants: false, ...input },
    adminToken
  );
  return data.coupon;
}

export async function deleteOrgCouponApi(
  adminToken: string,
  couponId: string
): Promise<void> {
  await apiRequest(
    "DELETE",
    `/api/coupons/organization/${couponId}`,
    undefined,
    adminToken
  );
}

export interface ApiAutomation {
  id: string;
  slug: string;
  type: "WIN_BACK" | "WELCOME" | "VIP" | "CUSTOM";
  name: string;
  isEnabled: boolean;
  cooldownDays: number;
  inactiveDays: number | null;
  templateId: string | null;
}

export async function getAutomationsApi(
  adminToken: string
): Promise<ApiAutomation[]> {
  const data = await apiRequest<{ automations: ApiAutomation[] }>(
    "GET",
    "/api/marketing/automations",
    undefined,
    adminToken
  );
  return data.automations ?? [];
}

export async function patchAutomationApi(
  adminToken: string,
  automationId: string,
  patch: Record<string, unknown>
): Promise<ApiAutomation> {
  const data = await apiRequest<{ automation: ApiAutomation }>(
    "PATCH",
    `/api/marketing/automations/${automationId}`,
    patch,
    adminToken
  );
  return data.automation;
}

export async function toggleAutomationApi(
  adminToken: string,
  automationId: string,
  isEnabled: boolean
): Promise<void> {
  await apiRequest(
    "PATCH",
    `/api/marketing/automations/${automationId}/toggle`,
    { isEnabled },
    adminToken
  );
}

/** Raw on purpose: run-now on a DISABLED automation must 400 (no sends). */
export async function runAutomationNowRaw(
  adminToken: string,
  automationId: string
): Promise<RawResponse<{ success: boolean; message?: string }>> {
  return apiRequestRaw(
    "POST",
    `/api/marketing/automations/${automationId}/run-now`,
    {},
    adminToken
  );
}

export interface ApiOwnerAutomationSettings {
  lifecycleMarketingOptOut: boolean;
  automations: {
    id: string;
    name: string;
    type: string;
    isEnrolled: boolean;
  }[];
}

export async function getOwnerAutomationSettingsApi(
  token: string,
  restaurantId: string
): Promise<ApiOwnerAutomationSettings> {
  const data = await apiRequest<{ settings: ApiOwnerAutomationSettings }>(
    "GET",
    `/api/marketing/automations/restaurant/${restaurantId}/settings`,
    undefined,
    token
  );
  return data.settings;
}

export async function setOwnerAutomationOptOutApi(
  token: string,
  restaurantId: string,
  optOut: boolean
): Promise<void> {
  await apiRequest(
    "PATCH",
    `/api/marketing/automations/restaurant/${restaurantId}/opt-out`,
    { optOut },
    token
  );
}

export async function setOwnerAutomationEnrollmentApi(
  token: string,
  restaurantId: string,
  automationId: string,
  isEnrolled: boolean
): Promise<void> {
  await apiRequest(
    "PATCH",
    `/api/marketing/automations/restaurant/${restaurantId}/enrollment/${automationId}`,
    { isEnrolled },
    token
  );
}

export interface ApiAutomationConfig {
  frequencyCapDays: number;
  dailySendCapPerRestaurant: number;
}

export async function getAutomationConfigApi(
  adminToken: string
): Promise<ApiAutomationConfig> {
  const data = await apiRequest<{ config: ApiAutomationConfig }>(
    "GET",
    "/api/marketing/automations/config",
    undefined,
    adminToken
  );
  return data.config;
}

export async function patchAutomationConfigApi(
  adminToken: string,
  patch: Partial<ApiAutomationConfig>
): Promise<void> {
  await apiRequest(
    "PATCH",
    "/api/marketing/automations/config",
    patch,
    adminToken
  );
}

export interface ApiAutomationSend {
  id: string;
  customerEmail: string;
  emailStatus: string | null;
  sentAt: string | null;
}

export async function getAutomationSendsApi(
  adminToken: string,
  automationId: string
): Promise<ApiAutomationSend[]> {
  const data = await apiRequest<{ sends: ApiAutomationSend[] }>(
    "GET",
    `/api/marketing/automations/${automationId}/sends`,
    undefined,
    adminToken
  );
  return data.sends ?? [];
}

export interface ApiAutomationStats {
  pending: number;
  sent: number;
  failed: number;
  skipped: number;
  opened: number;
  clicked: number;
  redeemed: number;
  discountValueGiven: number;
}

export async function getAutomationStatsApi(
  adminToken: string,
  automationId: string
): Promise<ApiAutomationStats> {
  const data = await apiRequest<{ stats: ApiAutomationStats }>(
    "GET",
    `/api/marketing/automations/${automationId}/stats`,
    undefined,
    adminToken
  );
  return data.stats;
}

/**
 * Ensure a restaurant (or chain) has an ordering path slug, and return it.
 *
 * The embedded-ordering storefront resolves its tenant from the first path
 * segment, so the Lima specs need a known slug. Seeding it here rather than
 * assuming someone configured QA by hand keeps the suite self-contained — the
 * PUT is idempotent, so a slug that already exists is returned unchanged.
 *
 * Returns "" when the backend has no slug endpoint yet (an older deployment),
 * so the specs skip rather than fail the whole run.
 */
export async function ensureOrderingSlug(
  adminAccessToken: string,
  scope: "restaurant" | "chain",
  id: string,
  desired: string
): Promise<string> {
  const base =
    scope === "chain"
      ? `/api/admin/chains/${id}/slug`
      : `/api/admin/restaurants/${id}/slug`;
  try {
    const current = await apiRequest<{ data?: { slug?: string | null } }>(
      "GET",
      base,
      undefined,
      adminAccessToken
    );
    const existing = current?.data?.slug;
    if (existing) return existing;

    const saved = await apiRequest<{ data?: { slug?: string | null } }>(
      "PUT",
      base,
      { slug: desired },
      adminAccessToken
    );
    return saved?.data?.slug ?? "";
  } catch {
    return "";
  }
}

// ── Supply shop (owner) ──────────────────────────────────────────────────────
//
// Every owner supply-shop call carries the restaurant in the `X-Restaurant-Id`
// header — never the path (`ownerController.restaurantIdFrom`). Money is never
// moved at placement: `commit` snapshots the estimate and lands the order in
// IN_DESIGN (every catalog product needs artwork); the admin's fulfil is the
// one call that charges. Shapes mirror restaunax-frontend/src/types/supplyShop.ts.

export type SupplyOrderStatus =
  | "DRAFT"
  | "PLACED"
  | "AWAITING_PAYMENT"
  | "PAID"
  | "INVOICED"
  | "IN_DESIGN"
  | "PROOF_READY"
  | "CHANGES_REQUESTED"
  | "IN_PRODUCTION"
  | "SHIPPED"
  | "DELIVERED"
  | "FULFILLED_DIGITAL"
  | "CANCELLED"
  | "REFUNDED"
  | "PARTIALLY_REFUNDED";

export type SupplyPaymentTerm =
  | "IMMEDIATE"
  | "NEXT_INVOICE"
  | "FREE_TIER"
  | "COMP";

export interface SupplyQuote {
  variantId: string;
  productId: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  shippingAmount: number;
  taxAmount: number;
  total: number;
  leadDays: number;
  freeTier: {
    applies: boolean;
    alreadyUsed: boolean;
    productEligible: boolean;
  };
  estimate: {
    spreadPct: number;
    unitPriceLow: number;
    unitPriceHigh: number;
    subtotalLow: number;
    subtotalHigh: number;
    shippingLow: number;
    shippingHigh: number;
    totalLow: number;
    totalHigh: number;
  };
  credit: { eligible: boolean; reason: string | null; remainingCredit: number };
}

export interface SupplyOrder {
  id: string;
  orderNumber: string;
  status: SupplyOrderStatus;
  paymentTerm: SupplyPaymentTerm | null;
  quantity: number;
  total: number;
  estimatedTotalLow: number | null;
  estimatedTotalHigh: number | null;
  priceFinalizedAt: string | null;
  paidAt: string | null;
  billedAt: string | null;
  placedAt: string | null;
  compedAt: string | null;
  freeTierApplied: boolean;
  hostedPaymentUrl: string | null;
  giftCardBatchId: string | null;
  designId: string | null;
  designVersionId: string | null;
  design?: { id: string; name: string } | null;
  /** The basket it was placed in from the cart (RestauNax #1072); null before. */
  checkoutId?: string | null;
  checkout?: { id: string; checkoutNumber: string; placedAt: string } | null;
  /** The one SupplyCharge a finalisation opened for its set (RestauNax #1075). */
  chargeId?: string | null;
  [key: string]: unknown;
}

export interface SupplyCatalogProduct {
  id: string;
  slug: string;
  name: string;
  requiresDesign: boolean;
  estimateSpreadPct: number;
  /** Lowest list price per piece (cheapest tier), null when unpriced. */
  fromUnitPrice?: number | null;
  leadDays: number;
  variants: Array<{
    id: string;
    slug: string;
    name: string;
    priceTiers: Array<{
      minQuantity: number;
      unitPrice: number;
      unitVendorCost?: number;
      shippingFlatRate: number;
    }>;
  }>;
  [key: string]: unknown;
}

const restaurantHeader = (restaurantId: string) => ({
  "X-Restaurant-Id": restaurantId,
});

export function getSupplyCatalogOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  q?: string
): Promise<RawResponse<{ success: boolean; data: SupplyCatalogProduct[] }>> {
  const query = q ? `?q=${encodeURIComponent(q)}` : "";
  return apiRequestRaw(
    "GET",
    `/api/supply-shop/catalog${query}`,
    undefined,
    ownerToken,
    restaurantHeader(restaurantId)
  );
}

export function quoteSupplyOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  body: { variantId: string; quantity: number }
): Promise<RawResponse<{ success: boolean; data: SupplyQuote }>> {
  return apiRequestRaw(
    "POST",
    "/api/supply-shop/quote",
    body,
    ownerToken,
    restaurantHeader(restaurantId)
  );
}

export function createSupplyDesignOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  body: {
    variantId: string;
    name: string;
    templateSlug?: string;
    brief?: { purpose?: string; message?: string; notes?: string };
  }
): Promise<RawResponse<{ success: boolean; data: { id: string } }>> {
  return apiRequestRaw(
    "POST",
    "/api/supply-shop/designs",
    body,
    ownerToken,
    restaurantHeader(restaurantId)
  );
}

export function createSupplyOrderOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  body: { variantId: string; quantity: number; designId?: string }
): Promise<RawResponse<{ success: boolean; data: SupplyOrder }>> {
  return apiRequestRaw(
    "POST",
    "/api/supply-shop/orders",
    body,
    ownerToken,
    restaurantHeader(restaurantId)
  );
}

export function commitSupplyOrderOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  orderId: string,
  paymentTerm: string
): Promise<RawResponse<{ success: boolean; data: { order: SupplyOrder } }>> {
  return apiRequestRaw(
    "POST",
    `/api/supply-shop/orders/${orderId}/commit`,
    { paymentTerm },
    ownerToken,
    restaurantHeader(restaurantId)
  );
}

export function listSupplyOrdersOwnerRaw(
  ownerToken: string,
  restaurantId: string
): Promise<RawResponse<{ success: boolean; data: SupplyOrder[] }>> {
  return apiRequestRaw(
    "GET",
    "/api/supply-shop/orders",
    undefined,
    ownerToken,
    restaurantHeader(restaurantId)
  );
}

export function getSupplyProofOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  orderId: string
): Promise<
  RawResponse<{
    success: boolean;
    data: { versionId: string; version: number; proofUrls: string[] };
  }>
> {
  return apiRequestRaw(
    "GET",
    `/api/supply-shop/orders/${orderId}/proof`,
    undefined,
    ownerToken,
    restaurantHeader(restaurantId)
  );
}

export function approveSupplyProofOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  orderId: string,
  versionId: string
): Promise<
  RawResponse<{ success: boolean; code?: string; data?: SupplyOrder }>
> {
  return apiRequestRaw(
    "POST",
    `/api/supply-shop/orders/${orderId}/approve-proof`,
    { versionId },
    ownerToken,
    restaurantHeader(restaurantId)
  );
}

export function requestSupplyRevisionsOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  orderId: string,
  note: string
): Promise<RawResponse<{ success: boolean; data?: SupplyOrder }>> {
  return apiRequestRaw(
    "POST",
    `/api/supply-shop/orders/${orderId}/request-revisions`,
    { note },
    ownerToken,
    restaurantHeader(restaurantId)
  );
}

export function cancelSupplyOrderOwnerRaw(
  ownerToken: string,
  restaurantId: string,
  orderId: string
): Promise<RawResponse<{ success: boolean; data?: SupplyOrder }>> {
  return apiRequestRaw(
    "POST",
    `/api/supply-shop/orders/${orderId}/cancel`,
    { reason: "automation cleanup" },
    ownerToken,
    restaurantHeader(restaurantId)
  );
}

/**
 * Composite: design → order → commit (IMMEDIATE). The order comes back in
 * IN_DESIGN — every catalog product requires artwork. Throws on any refusal
 * so a broken setup fails loudly instead of as a mystery later.
 */
export async function placeSupplyOrderViaApi(
  ownerToken: string,
  restaurantId: string,
  opts: {
    variantId: string;
    quantity: number;
    message: string;
    paymentTerm?: string;
  }
): Promise<SupplyOrder> {
  const design = await createSupplyDesignOwnerRaw(ownerToken, restaurantId, {
    variantId: opts.variantId,
    name: `Automation design ${opts.message}`,
    brief: { message: opts.message },
  });
  if (!design.ok) {
    throw new Error(
      `[supply-shop] design create failed: ${JSON.stringify(design.data)}`
    );
  }
  const order = await createSupplyOrderOwnerRaw(ownerToken, restaurantId, {
    variantId: opts.variantId,
    quantity: opts.quantity,
    designId: design.data.data.id,
  });
  if (!order.ok) {
    throw new Error(
      `[supply-shop] order create failed: ${JSON.stringify(order.data)}`
    );
  }
  const committed = await commitSupplyOrderOwnerRaw(
    ownerToken,
    restaurantId,
    order.data.data.id,
    opts.paymentTerm ?? "IMMEDIATE"
  );
  if (!committed.ok) {
    throw new Error(
      `[supply-shop] commit failed: ${JSON.stringify(committed.data)}`
    );
  }
  return committed.data.data.order;
}

// ── Supply shop (admin) ──────────────────────────────────────────────────────
//
// Role-gated (`requireRole(["ADMIN"])`), not permission-gated — the HQ_CARDS_*
// permissions only decide what the sidebar shows.

export function getAdminSupplyCatalogRaw(
  adminToken: string
): Promise<RawResponse<{ success: boolean; data: SupplyCatalogProduct[] }>> {
  return apiRequestRaw(
    "GET",
    "/api/admin/supply-shop/catalog",
    undefined,
    adminToken
  );
}

export const SUPPLY_GIFT_CARD_PRODUCT_SLUG = "physical-gift-card";
export const SUPPLY_GIFT_CARD_VARIANT_SLUG = "cr80-plastic";

/** The `physical-gift-card` variant id on this environment (the catalog is seeded, ids are not). */
export async function resolveGiftCardVariantId(
  adminToken: string
): Promise<string> {
  const res = await getAdminSupplyCatalogRaw(adminToken);
  if (!res.ok) {
    throw new Error(
      `[supply-shop] admin catalog failed: ${JSON.stringify(res.data)}`
    );
  }
  const product = res.data.data.find(
    (p) => p.slug === SUPPLY_GIFT_CARD_PRODUCT_SLUG
  );
  const variant = product?.variants.find(
    (v) => v.slug === SUPPLY_GIFT_CARD_VARIANT_SLUG
  );
  if (!variant) {
    throw new Error(
      `[supply-shop] ${SUPPLY_GIFT_CARD_PRODUCT_SLUG}/${SUPPLY_GIFT_CARD_VARIANT_SLUG} is not in the catalog — has the seed run on this environment?`
    );
  }
  return variant.id;
}

export interface AdminSupplyOrder extends SupplyOrder {
  settled: boolean;
  awaitingOwnerPayment: boolean;
  margin: number;
  restaurant: { id: string; name: string };
  adminNotes?: string | null;
  pendingFulfilment?: unknown;
}

export function listAdminSupplyOrdersRaw(
  adminToken: string,
  params: {
    queue?: "design" | "fulfilment";
    status?: string;
    restaurantId?: string;
  } = {}
): Promise<RawResponse<{ success: boolean; data: AdminSupplyOrder[] }>> {
  const search = new URLSearchParams();
  if (params.queue) search.set("queue", params.queue);
  if (params.status) search.set("status", params.status);
  if (params.restaurantId) search.set("restaurantId", params.restaurantId);
  const qs = search.toString();
  return apiRequestRaw(
    "GET",
    `/api/admin/supply-shop/orders${qs ? `?${qs}` : ""}`,
    undefined,
    adminToken
  );
}

export function getAdminSupplyOrderRaw(
  adminToken: string,
  orderId: string
): Promise<RawResponse<{ success: boolean; data: AdminSupplyOrder }>> {
  return apiRequestRaw(
    "GET",
    `/api/admin/supply-shop/orders/${orderId}`,
    undefined,
    adminToken
  );
}

export function createSupplyOrderOnBehalfRaw(
  adminToken: string,
  body: {
    restaurantId: string;
    variantId: string;
    quantity: number;
    brief?: { purpose?: string; message?: string; notes?: string };
    adminNotes?: string;
    billing: "CHARGE" | "COMP";
    compReason?: string;
    paymentTerm?: "IMMEDIATE" | "NEXT_INVOICE";
  }
): Promise<
  RawResponse<{ success: boolean; code?: string; data: AdminSupplyOrder }>
> {
  return apiRequestRaw(
    "POST",
    "/api/admin/supply-shop/orders",
    body,
    adminToken
  );
}

export interface SupplyPreflightReport {
  worstVerdict: "OK" | "WARN" | "BLOCK";
  sendable: boolean;
  checks: Array<{
    key: string;
    verdict: "OK" | "WARN" | "BLOCK";
    detail?: unknown;
  }>;
}

/** Multipart PDF upload — field name `file`, same shape as uploadMenuItemImageRaw. */
export async function uploadSupplyArtworkRaw(
  adminToken: string,
  orderId: string,
  pdf: Buffer,
  filename = "artwork.pdf"
): Promise<
  RawResponse<{
    success: boolean;
    data?: {
      versionId: string;
      version: number;
      preflight: SupplyPreflightReport;
    };
  }>
> {
  const form = new FormData();
  form.append(
    "file",
    new Blob([new Uint8Array(pdf)], { type: "application/pdf" }),
    filename
  );
  const res = await fetch(
    `${BACKEND_URL}/api/admin/supply-shop/orders/${orderId}/artwork`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: form,
    }
  );
  const text = await res.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* leave as text */
  }
  return { status: res.status, ok: res.ok, data: data as never };
}

export function sendSupplyProofRaw(
  adminToken: string,
  orderId: string,
  versionId: string
): Promise<RawResponse<{ success: boolean; code?: string }>> {
  return apiRequestRaw(
    "POST",
    `/api/admin/supply-shop/orders/${orderId}/send-proof`,
    { versionId },
    adminToken
  );
}

export interface SupplyFulfilmentDraft {
  route: string;
  deepLink: string | null;
  orderNumber: string;
  settled: boolean;
  paymentTerm: SupplyPaymentTerm | null;
  quantity: number;
  finalPrice: { unitPrice: number; shippingAmount: number } | null;
  estimate: { totalLow: number | null; totalHigh: number | null };
  draft: Record<string, unknown>;
  suppliers: Array<{ name: string; isPreferred: boolean; blindShips: boolean }>;
}

export function getSupplyFulfilmentDraftRaw(
  adminToken: string,
  orderId: string,
  route = "PRINT_ORDER"
): Promise<RawResponse<{ success: boolean; data: SupplyFulfilmentDraft }>> {
  return apiRequestRaw(
    "GET",
    `/api/admin/supply-shop/orders/${orderId}/fulfilment-draft?route=${route}`,
    undefined,
    adminToken
  );
}

export interface SupplyFulfilBody {
  route?: string;
  vendor?: string;
  unitCost?: number;
  shippingCost?: number;
  taxCost?: number;
  vendorOrderRef?: string;
  notes?: string;
  finalUnitPrice?: number;
  finalShippingAmount?: number;
  comp?: boolean;
  compReason?: string;
}

export interface SupplyFulfilOutcome {
  settled: boolean;
  hostedPaymentUrl: string | null;
  route: string;
  recordId: string | null;
  cost: number;
  giftCardBatchId?: string | null;
}

export function fulfilSupplyOrderRaw(
  adminToken: string,
  orderId: string,
  body: SupplyFulfilBody
): Promise<
  RawResponse<{ success: boolean; code?: string; data?: SupplyFulfilOutcome }>
> {
  return apiRequestRaw(
    "POST",
    `/api/admin/supply-shop/orders/${orderId}/fulfil`,
    body,
    adminToken
  );
}

/** text/csv — the body comes back as the raw CSV string. */
export function getSupplyGiftCardExportRaw(
  adminToken: string,
  orderId: string
): Promise<RawResponse<string>> {
  return apiRequestRaw(
    "GET",
    `/api/admin/supply-shop/orders/${orderId}/gift-card-export`,
    undefined,
    adminToken
  );
}

export interface FinanceOverviewSummary {
  supplyShop: {
    revenue: number;
    cost: number;
    margin: number;
    freeTierCost: number;
    compedCost: number;
    refunds: number;
  };
  giftCards: {
    liability: number;
    cashReceivable: number;
    platformHeld: number;
  };
}

export function getAdminFinanceRaw(
  adminToken: string
): Promise<
  RawResponse<{ success: boolean; data: { summary: FinanceOverviewSummary } }>
> {
  return apiRequestRaw("GET", "/api/admin/finance", undefined, adminToken);
}

/**
 * GET /api/gift-cards/restaurants/:id/summary — the owner's own outstanding
 * gift-card liability (ACTIVE cards with a balance; chain-wide for a chain
 * member). Tenant-scoped, so unlike Finance's platform-wide total it cannot be
 * moved by other runs selling gift cards on shared QA at the same time.
 */
export function getOwnerGiftCardSummaryRaw(
  ownerToken: string,
  restaurantId: string
): Promise<
  RawResponse<{
    success: boolean;
    data: {
      outstandingBalance: number;
      cardCount: number;
      importedBalance: number;
      importedCardCount: number;
      isChainWide: boolean;
    };
  }>
> {
  return apiRequestRaw(
    "GET",
    `/api/gift-cards/restaurants/${restaurantId}/summary`,
    undefined,
    ownerToken,
    restaurantHeader(restaurantId)
  );
}

// ── Gift cards: config + physical batches (admin) ────────────────────────────

export interface GiftCardConfigFull extends GiftCardConfig {
  allowPhysicalActivation?: boolean;
  allowCashFunding?: boolean;
  maxCashFloatPerLocation?: number;
}

export function getGiftCardConfigAdminRaw(
  adminToken: string,
  restaurantId: string
): Promise<RawResponse<{ success: boolean; data: GiftCardConfigFull }>> {
  return apiRequestRaw(
    "GET",
    `/api/admin/gift-cards/config?restaurantId=${restaurantId}`,
    undefined,
    adminToken
  );
}

/** Upsert — only the keys present change. `isEnabled: true` is what makes the shop show the card product. */
export function putGiftCardConfigAdminRaw(
  adminToken: string,
  restaurantId: string,
  body: Partial<GiftCardConfigFull>
): Promise<RawResponse<{ success: boolean; data: GiftCardConfigFull }>> {
  return apiRequestRaw(
    "PUT",
    `/api/admin/gift-cards/config?restaurantId=${restaurantId}`,
    body,
    adminToken
  );
}

/** The chain's config row (`?restaurantGroupId=`); same body as above. */
export function putGiftCardGroupConfigAdminRaw(
  adminToken: string,
  restaurantGroupId: string,
  body: Partial<GiftCardConfigFull>
): Promise<RawResponse<{ success: boolean; data: GiftCardConfigFull }>> {
  return apiRequestRaw(
    "PUT",
    `/api/admin/gift-cards/config?restaurantGroupId=${restaurantGroupId}`,
    body,
    adminToken
  );
}

export interface GiftCardBatchRow {
  id: string;
  label: string;
  quantity: number;
  status: "DRAFT" | "EXPORTED" | "FROZEN";
  restaurantId: string | null;
  restaurantGroupId: string | null;
  exportedAt: string | null;
  exportCount: number;
  supplyOrder: { id: string; orderNumber: string } | null;
  counts: {
    inactive: number;
    active: number;
    depleted: number;
    frozen: number;
  };
}

export function createGiftCardBatchRaw(
  adminToken: string,
  body: {
    restaurantId?: string;
    restaurantGroupId?: string;
    quantity: number;
    label: string;
    vendorRef?: string;
    note?: string;
  }
): Promise<
  RawResponse<{ success: boolean; code?: string; data?: GiftCardBatchRow }>
> {
  return apiRequestRaw(
    "POST",
    "/api/admin/gift-cards/batches",
    body,
    adminToken
  );
}

export function listGiftCardBatchesRaw(
  adminToken: string,
  restaurantId: string
): Promise<RawResponse<{ success: boolean; data: GiftCardBatchRow[] }>> {
  return apiRequestRaw(
    "GET",
    `/api/admin/gift-cards/batches?restaurantId=${restaurantId}`,
    undefined,
    adminToken
  );
}

export function exportGiftCardBatchCsvRaw(
  adminToken: string,
  batchId: string
): Promise<RawResponse<string>> {
  return apiRequestRaw(
    "GET",
    `/api/admin/gift-cards/batches/${batchId}/export.csv`,
    undefined,
    adminToken
  );
}

/**
 * Gift-card IMPORT — adopting cards a restaurant sold before it joined us.
 *
 * Preview and commit are the SAME file uploaded twice, running one planner on
 * the server, which is what makes "what the admin approved" and "what got
 * written" the same thing. Both are multipart, so they hand-roll FormData the
 * way uploadSupplyArtworkRaw does — apiRequestRaw is JSON-only.
 *
 * Scope is a query string: restaurantId XOR restaurantGroupId.
 */
export interface GiftCardImportPreview {
  headers: string[];
  mapping: { codeColumn: string; balanceColumn: string };
  totalRows: number;
  willCreate: number;
  willSkip: number;
  totalValue: number;
  problems: Array<{ row: number; code: string; message: string }>;
  sample: Array<{ row: number; code: string; balance: number }>;
}

export interface GiftCardImportResult {
  importId: string;
  created: number;
  skipped: number;
  totalValue: number;
  problems: Array<{ row: number; code: string; message: string }>;
}

export interface GiftCardImportRow {
  id: string;
  label: string;
  sourceFilename: string;
  cardCount: number;
  totalValue: number;
  createdAt: string;
  usedCardCount: number;
  revertable: boolean;
}

const giftCardImportScope = (scope: {
  restaurantId?: string;
  restaurantGroupId?: string;
}): string =>
  scope.restaurantGroupId
    ? `restaurantGroupId=${scope.restaurantGroupId}`
    : `restaurantId=${scope.restaurantId}`;

async function postGiftCardImportFile<T>(
  path: string,
  adminToken: string,
  scope: { restaurantId?: string; restaurantGroupId?: string },
  csv: string,
  extra: Record<string, string> = {},
  filename = "gift-cards.csv"
): Promise<RawResponse<T>> {
  const form = new FormData();
  form.append("file", new Blob([csv], { type: "text/csv" }), filename);
  for (const [k, v] of Object.entries(extra)) form.append(k, v);
  const res = await fetch(
    `${BACKEND_URL}${path}?${giftCardImportScope(scope)}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: form,
    }
  );
  const text = await res.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* leave as text */
  }
  return { status: res.status, ok: res.ok, data: data as never };
}

/** Dry run. Row problems come back inside a 200 — only an unreadable file 4xxs. */
export function previewGiftCardImportRaw(
  adminToken: string,
  scope: { restaurantId?: string; restaurantGroupId?: string },
  csv: string,
  extra?: Record<string, string>
): Promise<
  RawResponse<{
    success: boolean;
    error?: string;
    data?: GiftCardImportPreview;
  }>
> {
  return postGiftCardImportFile(
    "/api/admin/gift-cards/import/preview",
    adminToken,
    scope,
    csv,
    extra
  );
}

export function importGiftCardsRaw(
  adminToken: string,
  scope: { restaurantId?: string; restaurantGroupId?: string },
  csv: string,
  extra?: Record<string, string>,
  filename?: string
): Promise<
  RawResponse<{
    success: boolean;
    message?: string;
    error?: string;
    data?: GiftCardImportResult;
  }>
> {
  return postGiftCardImportFile(
    "/api/admin/gift-cards/import",
    adminToken,
    scope,
    csv,
    extra,
    filename
  );
}

export function listGiftCardImportsRaw(
  adminToken: string,
  scope: { restaurantId?: string; restaurantGroupId?: string }
): Promise<RawResponse<{ success: boolean; data?: GiftCardImportRow[] }>> {
  return apiRequestRaw(
    "GET",
    `/api/admin/gift-cards/imports?${giftCardImportScope(scope)}`,
    undefined,
    adminToken
  );
}

/** Refused once any card has been used — that is the point of it. */
export function revertGiftCardImportRaw(
  adminToken: string,
  importId: string,
  scope: { restaurantId?: string; restaurantGroupId?: string }
): Promise<
  RawResponse<{
    success: boolean;
    code?: string;
    error?: string;
    data?: { deletedCards: number; releasedValue: number };
  }>
> {
  return apiRequestRaw(
    "POST",
    `/api/admin/gift-cards/imports/${importId}/revert?${giftCardImportScope(scope)}`,
    undefined,
    adminToken
  );
}

/** The scope's whole outstanding liability, as the file an owner can take away. */
export function exportGiftCardsCsvRaw(
  adminToken: string,
  scope: { restaurantId?: string; restaurantGroupId?: string }
): Promise<RawResponse<string>> {
  return apiRequestRaw(
    "GET",
    `/api/admin/gift-cards/export.csv?${giftCardImportScope(scope)}`,
    undefined,
    adminToken
  );
}

export function freezeGiftCardBatchRaw(
  adminToken: string,
  batchId: string
): Promise<RawResponse<{ success: boolean; data?: { frozen: number } }>> {
  return apiRequestRaw(
    "POST",
    `/api/admin/gift-cards/batches/${batchId}/freeze`,
    undefined,
    adminToken
  );
}

export function listGiftCardsAdminRaw(
  adminToken: string,
  params: { restaurantId: string; batchId?: string; status?: string }
): Promise<
  RawResponse<{
    success: boolean;
    data: {
      giftCards: Array<{ id: string; code: string; status: string }>;
      total: number;
    };
  }>
> {
  const search = new URLSearchParams({
    restaurantId: params.restaurantId,
    limit: "100",
  });
  if (params.batchId) search.set("batchId", params.batchId);
  if (params.status) search.set("status", params.status);
  return apiRequestRaw(
    "GET",
    `/api/admin/gift-cards?${search.toString()}`,
    undefined,
    adminToken
  );
}

export function unfreezeGiftCardRaw(
  adminToken: string,
  giftCardId: string
): Promise<RawResponse<{ success: boolean; data?: { status: string } }>> {
  return apiRequestRaw(
    "PATCH",
    `/api/admin/gift-cards/${giftCardId}/unfreeze`,
    undefined,
    adminToken
  );
}

export function adjustGiftCardBalanceRaw(
  adminToken: string,
  giftCardId: string,
  amount: number,
  reason: string
): Promise<RawResponse<{ success: boolean; code?: string }>> {
  return apiRequestRaw(
    "POST",
    `/api/admin/gift-cards/${giftCardId}/adjust`,
    { amount, reason },
    adminToken
  );
}

export function validateGiftCardPublicRaw(
  code: string,
  restaurantId: string
): Promise<
  RawResponse<{ success: boolean; data: { valid: boolean; reason?: string } }>
> {
  return apiRequestRaw(
    "POST",
    `/api/gift-cards/validate/${code.replace(/[^A-Za-z0-9]/g, "")}`,
    { restaurantId }
  );
}

// ── Dual pricing v2 (per-item cash tier) ─────────────────────────────────────

/** GET /api/tablet/settings — the device's settings payload; carries the
 *  server-resolved `dualPricing { active, cardMarkup, discountPercent,
 *  notices }` contract beside `settings`. */
export function getTabletSettingsRaw(
  tabletToken: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw("GET", "/api/tablet/settings", undefined, tabletToken);
}

/** POST /menu/restaurants/:id/dual-pricing/convert {preview, scope?} —
 *  the one-time "my stored prices were cash prices → raise them to card
 *  prices" conversion (409 once stamped). Owner or ADMIN. The menu router
 *  is mounted at a bare `/menu` (no `/api` prefix — see the other /menu
 *  helpers above). */
export function convertDualPricingMenuRaw(
  accessToken: string,
  restaurantId: string,
  body: {
    preview: boolean;
    scope?: "LOCATION" | "MASTER";
    /** CONVERT (default) raises cash → card; REVERT divides back by the
     *  markup recorded at conversion (refused while dual pricing is on). */
    direction?: "CONVERT" | "REVERT";
  }
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    `/menu/restaurants/${restaurantId}/dual-pricing/convert`,
    body,
    accessToken
  );
}

/** GET /restaurant/:id/details — PUBLIC storefront landing payload. The
 *  restaurant router is mounted at a bare `/restaurant` (no `/api` prefix). */
export function getRestaurantDetailsPublicRaw(
  restaurantId: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw("GET", `/restaurant/${restaurantId}/details`);
}

/** GET /api/restaurantId/:id/settings — the owner/admin settings row. */
export function getRestaurantSettingsRaw(
  accessToken: string,
  restaurantId: string,
  /** e.g. { "Accept-Language": "es", "X-App-Language": "es" } — server-resolved text follows it. */
  headers?: Record<string, string>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "GET",
    `/api/restaurantId/${restaurantId}/settings`,
    undefined,
    accessToken,
    headers
  );
}

/** POST /login — RAW: the whole sign-in payload (locale, permissions…). */
export function loginRaw(
  email: string,
  password: string
): Promise<RawResponse<{ locale?: string; accessToken?: string }>> {
  return apiRequestRaw("POST", "/login", { email, password });
}

/** Any signed-in user's own account: `/api/users{path}` (e.g. /me,
 *  PATCH /me/locale { locale }). */
export function usersRaw<T = { data?: LooseJson; message?: string }>(
  token: string,
  method: "GET" | "PATCH" | "PUT",
  path: string,
  body?: unknown
): Promise<RawResponse<T>> {
  return apiRequestRaw(method, `/api/users${path}`, body, token);
}

/** PUT /api/restaurantId/:id/settings — RAW (asserts refusals: 400 on the
 *  dual-pricing invariants). */
export function updateRestaurantSettingsRaw(
  accessToken: string,
  restaurantId: string,
  patch: Record<string, unknown>
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "PUT",
    `/api/restaurantId/${restaurantId}/settings`,
    patch,
    accessToken
  );
}

// ── Back office: staff, jobs, scheduling, Restaunax Staff (T1) ───────────────
//
// Helpers for tests/dashboard/owner/api-staff-*.spec.ts. All raw (status +
// body) so specs can assert refusals as well as successes. Owner routes are
// gated by TIMECARDS (jobs) and SCHEDULING (shifts, requests) — grant the
// package that brings them (TEAM_BUNDLE or PAYROLL; packaging v3) with
// setFeatureOverrideAdminRaw first. Staff-app routes use the STAFF
// member's own token (their RestauNax account, claimed from the invite).

/** Owner invites a staff member by email (creates the staff row + sends the
 *  "added to the team" email with the claim token). */
export function inviteStaffRaw(
  ownerToken: string,
  restaurantId: string,
  body: {
    email: string;
    firstName: string;
    lastName: string;
    staffRole?: string;
    /** The restaurant role (S3) — from GET /restaurant/:rid/staff/roles. */
    roleId?: string;
    /** The invite email's (and later staff emails') language. */
    language?: "en" | "es";
  }
): Promise<RawResponse<{ data?: { staffMemberId: string } }>> {
  return apiRequestRaw(
    "POST",
    `/restaurant/${restaurantId}/staff/invite`,
    body,
    ownerToken
  );
}

export function createStaffJobRaw(
  ownerToken: string,
  restaurantId: string,
  body: {
    name: string;
    defaultHourlyRateCents: number;
    isTipped?: boolean;
    /** P2: a manager/supervisor job never receives pooled tips. */
    isManagerial?: boolean;
    /** Puts people clocked in under this job in the server rotation
     *  (2026-11-20; was read off isTipped). Omitted → guessed from the name. */
    takesTables?: boolean;
  }
): Promise<RawResponse<{ data?: { id: string } }>> {
  return apiRequestRaw(
    "POST",
    `/api/staff/payroll/${restaurantId}/jobs`,
    body,
    ownerToken
  );
}

export function setMemberJobsRaw(
  ownerToken: string,
  restaurantId: string,
  staffMemberId: string,
  jobs: { jobId: string; hourlyRateCents?: number; isPrimary?: boolean }[]
): Promise<RawResponse> {
  return apiRequestRaw(
    "PUT",
    `/api/staff/payroll/${restaurantId}/members/${staffMemberId}/jobs`,
    { jobs },
    ownerToken
  );
}

export function getPayrollSettingsRaw(
  ownerToken: string,
  restaurantId: string
): Promise<RawResponse<{ data?: Record<string, unknown> }>> {
  return apiRequestRaw(
    "GET",
    `/api/staff/payroll/${restaurantId}/settings`,
    undefined,
    ownerToken
  );
}

export function putPayrollSettingsRaw(
  ownerToken: string,
  restaurantId: string,
  patch: Record<string, unknown>
): Promise<RawResponse<{ data?: Record<string, unknown> }>> {
  return apiRequestRaw(
    "PUT",
    `/api/staff/payroll/${restaurantId}/settings`,
    patch,
    ownerToken
  );
}

const scheduling = (restaurantId: string) =>
  `/api/staff/scheduling/${restaurantId}`;

export function createShiftRaw(
  ownerToken: string,
  restaurantId: string,
  body: {
    staffMemberId: string | null;
    jobId: string;
    startAt: string;
    endAt: string;
    breakMinutes?: number;
    notes?: string;
  }
): Promise<RawResponse<{ data?: { shift: { id: string } } }>> {
  return apiRequestRaw(
    "POST",
    `${scheduling(restaurantId)}/shifts`,
    body,
    ownerToken
  );
}

export function publishScheduleRaw(
  ownerToken: string,
  restaurantId: string,
  date: string,
  notifyMode: "CHANGED" | "ALL" | "NONE" = "NONE"
): Promise<
  RawResponse<{
    data?: {
      published: number;
      notified: number;
      publicationId: string;
      /** W3:M5 (Stage 5): predictability pay this publish owes. */
      premiums?: LooseJson[];
    };
  }>
> {
  return apiRequestRaw(
    "POST",
    `${scheduling(restaurantId)}/publish`,
    { date, notifyMode },
    ownerToken
  );
}

/** The week containing `date`: shifts, availability, time off, warnings. */
export function getScheduleWeekRaw(
  ownerToken: string,
  restaurantId: string,
  date: string
): Promise<RawResponse<{ data?: Record<string, unknown> }>> {
  return apiRequestRaw(
    "GET",
    `${scheduling(restaurantId)}?date=${date}`,
    undefined,
    ownerToken
  );
}

/** The manager's Requests inbox (time off, availability, shift changes). */
export function getRequestsRaw(
  token: string,
  restaurantId: string,
  status: "PENDING" | "DECIDED" = "PENDING"
): Promise<RawResponse<{ data?: Record<string, unknown> }>> {
  return apiRequestRaw(
    "GET",
    `${scheduling(restaurantId)}/requests?status=${status}`,
    undefined,
    token
  );
}

export function decideRequestRaw(
  ownerToken: string,
  restaurantId: string,
  kind: "time-off" | "availability" | "shift-change",
  requestId: string,
  approve: boolean,
  note?: string
): Promise<RawResponse<{ data?: Record<string, unknown> }>> {
  return apiRequestRaw(
    "POST",
    `${scheduling(restaurantId)}/requests/${kind}/${requestId}/decide`,
    { approve, note },
    ownerToken
  );
}

/** Any Restaunax Staff call, as the staff member (`/api/staff-app/...`). */
export function staffAppRaw<T = { data?: unknown }>(
  staffToken: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown
): Promise<RawResponse<T>> {
  return apiRequestRaw(method, `/api/staff-app${path}`, body, staffToken);
}

// ── Back office: route-family wrappers (hiring, gating, timecards, tips) ────
//
// Same shape as staffAppRaw: one raw wrapper per mounted router, the spec
// names the sub-path. Keeps each spec readable without a helper per endpoint.

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** Response bodies these specs read deeply; the assertions are the types. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type LooseJson = any;

/** Owner staff routes: `/restaurant/:rid/staff{path}` (list, invite, roles,
 *  PATCH/DELETE a person, PIN). */
export function ownerStaffRaw<T = { data?: LooseJson; message?: string }>(
  ownerToken: string,
  restaurantId: string,
  method: Method,
  path = "",
  body?: unknown
): Promise<RawResponse<T>> {
  return apiRequestRaw(
    method,
    `/restaurant/${restaurantId}/staff${path}`,
    body,
    ownerToken
  );
}

/** P1/P3 payroll routes: `/api/staff/payroll/:rid{path}` (TIMECARDS). */
export function payrollRaw<T = { data?: LooseJson; message?: string }>(
  ownerToken: string,
  restaurantId: string,
  method: Method,
  path: string,
  body?: unknown
): Promise<RawResponse<T>> {
  return apiRequestRaw(
    method,
    `/api/staff/payroll/${restaurantId}${path}`,
    body,
    ownerToken
  );
}

/** L1 scheduling routes: `/api/staff/scheduling/:rid{path}` (SCHEDULING). */
export function schedulingRaw<T = { data?: LooseJson; message?: string }>(
  ownerToken: string,
  restaurantId: string,
  method: Method,
  path: string,
  body?: unknown
): Promise<RawResponse<T>> {
  return apiRequestRaw(
    method,
    `/api/staff/scheduling/${restaurantId}${path}`,
    body,
    ownerToken
  );
}

/** P2 tip routes: `/api/staff/tips/:rid{path}` (TIP_MANAGEMENT). */
export function tipsRaw<T = { data?: LooseJson; message?: string }>(
  ownerToken: string,
  restaurantId: string,
  method: Method,
  path: string,
  body?: unknown,
  /** e.g. { "Accept-Language": "es", "X-App-Language": "es" } for messages in Spanish. */
  headers?: Record<string, string>
): Promise<RawResponse<T>> {
  return apiRequestRaw(
    method,
    `/api/staff/tips/${restaurantId}${path}`,
    body,
    ownerToken,
    headers
  );
}

/** P4/P5 payroll-provider routes: `/api/staff/payroll-provider/:rid{path}`. */
export function payrollProviderRaw<T = { data?: LooseJson; message?: string }>(
  ownerToken: string,
  restaurantId: string,
  method: Method,
  path: string,
  body?: unknown
): Promise<RawResponse<T>> {
  return apiRequestRaw(
    method,
    `/api/staff/payroll-provider/${restaurantId}${path}`,
    body,
    ownerToken
  );
}

/** R2 sales tax routes: `/api/tax/:rid{path}` (core — no add-on). */
export function taxRaw<T = { data?: LooseJson; message?: string }>(
  ownerToken: string,
  restaurantId: string,
  method: Method,
  path: string,
  body?: unknown
): Promise<RawResponse<T>> {
  return apiRequestRaw(
    method,
    `/api/tax/${restaurantId}${path}`,
    body,
    ownerToken
  );
}

/** A1 accounting routes: `/api/accounting/:rid{path}` (ACCOUNTING_SYNC). */
export function accountingRaw<T = { data?: LooseJson; message?: string }>(
  ownerToken: string,
  restaurantId: string,
  method: Method,
  path: string,
  body?: unknown
): Promise<RawResponse<T>> {
  return apiRequestRaw(
    method,
    `/api/accounting/${restaurantId}${path}`,
    body,
    ownerToken
  );
}

/** R1 report routes: `/api/reports/:rid{path}` (core — no add-on). CSV
 *  endpoints answer text, which arrives as the raw body string. */
export function reportsRaw<T = LooseJson>(
  ownerToken: string,
  restaurantId: string,
  method: Method,
  path: string,
  body?: unknown
): Promise<RawResponse<T>> {
  return apiRequestRaw(
    method,
    `/api/reports/${restaurantId}${path}`,
    body,
    ownerToken
  );
}

/** GET /restaurant/:rid/approval-logs/summary?from&to — S2 exceptions:
 *  discounts, comps, price changes, voids, refunds by employee/approver. */
export function approvalLogSummaryRaw(
  ownerToken: string,
  restaurantId: string,
  from: string,
  to: string
): Promise<RawResponse<{ data?: LooseJson; message?: string }>> {
  return apiRequestRaw(
    "GET",
    `/restaurant/${restaurantId}/approval-logs/summary?from=${from}&to=${to}`,
    undefined,
    ownerToken
  );
}

/** Owner Billing → Add-ons: GET `/restaurant/:rid/addons` (data.features[],
 *  data.addons[]). The owner POST that bought one is gone since restaunax #998
 *  (404) — owners send a request instead (ownerAddonRequestRaw). */
export function ownerAddonsRaw(
  token: string,
  restaurantId: string,
  method: "GET" | "POST",
  body?: unknown
): Promise<RawResponse<{ data?: LooseJson; message?: string }>> {
  return apiRequestRaw(
    method,
    `/restaurant/${restaurantId}/addons`,
    body,
    token
  );
}

/**
 * A fixed-offset IANA zone where it is about 12:00 right now (Etc/GMT-N is
 * UTC+N — the sign is inverted by the IANA convention). Specs that need
 * "today" to hold hours already worked, or a shift later today, move their
 * throwaway restaurant there (restaurantBasicInfoRaw {timezone}) so they run
 * at any hour, nightly included.
 */
export const zoneAtMidday = (now = new Date(), localHour = 12): string => {
  let offset = localHour - now.getUTCHours();
  if (offset < -12) offset += 24;
  if (offset > 14) offset -= 24;
  if (offset === 0) return "Etc/GMT";
  return `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
};

/** PUT /restaurant/:rid/basic-info — basic info, incl. the `timezone`
 *  override (an IANA zone; null clears it back to the address's zone).
 *  `timezone` and `businessType` are RestauNax setup (SETTINGS_SAFETY.md §4):
 *  an OWNER token that CHANGES either gets 403 HQ_ONLY_FIELDS (echoing the
 *  current value is fine), so specs move a tenant's zone with an ADMIN token
 *  and keep the owner token for everything else. */
export function restaurantBasicInfoRaw(
  accessToken: string,
  restaurantId: string,
  body: Record<string, unknown>
): Promise<RawResponse<{ data?: LooseJson; message?: string }>> {
  return apiRequestRaw(
    "PUT",
    `/restaurant/${restaurantId}/basic-info`,
    body,
    accessToken
  );
}

/** Any POS call: `/api/tablet{path}` with the device token, plus the
 *  X-Staff-Session header when a staff session is given. */
export function tabletRaw<T = LooseJson>(
  tabletToken: string,
  method: Method,
  path: string,
  body?: unknown,
  staffSession?: string,
  /** e.g. { "x-approval-token": token } for a manager-approved read. */
  extraHeaders?: Record<string, string>
): Promise<RawResponse<T>> {
  const headers = {
    ...(staffSession ? staffHeaders(staffSession) : {}),
    ...(extraHeaders ?? {}),
  };
  return apiRequestRaw(
    method,
    `/api/tablet${path}`,
    body,
    tabletToken,
    Object.keys(headers).length ? headers : undefined
  );
}

/** GET /restaurant/restaurantId/:rid/features — the entitlement set the
 *  dashboard gates on: data.features[]. */
export function getRestaurantFeaturesRaw(
  token: string,
  restaurantId: string
): Promise<RawResponse<{ data?: { features?: string[] } }>> {
  return apiRequestRaw(
    "GET",
    `/restaurant/restaurantId/${restaurantId}/features`,
    undefined,
    token
  );
}

/** POST /api/auth/staff/claim-while-signed-in {token} — a signed-in account
 *  claims a staff invite (InvitationLanding's path). */
export function claimStaffInviteSignedInRaw(
  userToken: string,
  inviteToken: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw(
    "POST",
    "/api/auth/staff/claim-while-signed-in",
    { token: inviteToken },
    userToken
  );
}

/** POST /api/auth/staff/set-invitation-pin {token, pin} — public, from the
 *  invite link; single use. */
export function setInvitationPinRaw(
  inviteToken: string,
  pin: string
): Promise<RawResponse<Record<string, unknown>>> {
  return apiRequestRaw("POST", "/api/auth/staff/set-invitation-pin", {
    token: inviteToken,
    pin,
  });
}

// ── Pay at the table (restaunax #926, PAY_AT_TABLE.md) ──────────────────────

/** Public guest endpoints: `/api/public/check-pay/:token{path}` — no auth;
 *  the 22-char QR token or the typed code is the only key. */
export function checkPayRaw<
  T = {
    data?: LooseJson;
    code?: string;
    error?: string;
    message?: string;
    bill?: LooseJson;
    released?: string;
  },
>(
  method: Method,
  token: string,
  path = "",
  body?: unknown,
  headers?: Record<string, string>
): Promise<RawResponse<T>> {
  return apiRequestRaw(
    method,
    `/api/public/check-pay/${encodeURIComponent(token)}${path}`,
    body,
    undefined,
    headers
  );
}

/** GET /api/public/check-pay/code/:displayCode — a typed code → its token. */
export function checkPayCodeRaw(
  displayCode: string
): Promise<
  RawResponse<{ data?: { token: string; displayCode: string }; code?: string }>
> {
  return apiRequestRaw(
    "GET",
    `/api/public/check-pay/code/${encodeURIComponent(displayCode)}`
  );
}

/** GET|PUT /api/restaurantId/:rid/pay-at-table ({settings}). */
export function payAtTableSettingsRaw(
  ownerToken: string,
  restaurantId: string,
  method: Method,
  body?: unknown
): Promise<
  RawResponse<{ data?: LooseJson; message?: string; error?: string }>
> {
  return apiRequestRaw(
    method,
    `/api/restaurantId/${restaurantId}/pay-at-table`,
    body,
    ownerToken
  );
}

/** GET|PUT /api/restaurantId/:rid/receipt-qr-codes ({codes, links}). */
export function receiptQrCodesRaw(
  ownerToken: string,
  restaurantId: string,
  method: Method,
  body?: unknown,
  headers?: Record<string, string>
): Promise<
  RawResponse<{
    data?: LooseJson;
    code?: string;
    error?: string;
    details?: LooseJson;
  }>
> {
  return apiRequestRaw(
    method,
    `/api/restaurantId/${restaurantId}/receipt-qr-codes`,
    body,
    ownerToken,
    headers
  );
}

/** POST /api/tablet/orders/:orderId/receipt-qrs {receiptType, orderPaymentId?}
 *  — the ordered QR codes for one print (tablet auth, no staff session). */
export function tabletReceiptQrsRaw(
  tabletToken: string,
  orderId: string,
  body: { receiptType: string; orderPaymentId?: string }
): Promise<
  RawResponse<{
    data?: {
      codes: {
        kind: string;
        label: string;
        url: string;
        displayCode: string | null;
      }[];
    };
    code?: string;
  }>
> {
  return apiRequestRaw(
    "POST",
    `/api/tablet/orders/${orderId}/receipt-qrs`,
    body,
    tabletToken
  );
}

/** POST /api/stripe/restaurant/:rid/stripe/test-onboarding — QA-only dummy
 *  Connect onboarding (creates the account when there is none). Primary owner. */
export function stripeTestOnboardingRaw(
  ownerToken: string,
  restaurantId: string
): Promise<RawResponse<{ stripeAccountId?: string; error?: string }>> {
  return apiRequestRaw(
    "POST",
    `/api/stripe/restaurant/${restaurantId}/stripe/test-onboarding`,
    { scenario: "ready" },
    ownerToken
  );
}

/** GET /api/stripe/config — the publishable key every client initialises with. */
export function stripeConfigRaw(): Promise<
  RawResponse<{ data?: { publishableKey?: string } }>
> {
  return apiRequestRaw("GET", "/api/stripe/config");
}

/** POST /api/rewards/programs (company admin) — a reward program. */
export function createRewardProgramRaw(
  adminToken: string,
  body: Record<string, unknown>
): Promise<
  RawResponse<{ data?: LooseJson; message?: string; error?: string }>
> {
  return apiRequestRaw("POST", "/api/rewards/programs", body, adminToken);
}

/**
 * A call to Stripe's own API with the PUBLISHABLE key — exactly what a
 * guest's browser can do (create a card PaymentMethod from a test token,
 * confirm or read a PaymentIntent with its client secret). Never a secret key.
 */
export async function stripePublicRaw(
  publishableKey: string,
  method: "GET" | "POST",
  path: string,
  form: Record<string, string> = {}
): Promise<RawResponse<Record<string, LooseJson>>> {
  const qs = new URLSearchParams(form).toString();
  const url =
    method === "GET" && qs
      ? `https://api.stripe.com/v1${path}?${qs}`
      : `https://api.stripe.com/v1${path}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${publishableKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: method === "POST" ? qs : undefined,
  });
  const text = await res.text();
  let data: Record<string, LooseJson>;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  return { status: res.status, ok: res.ok, data };
}

// ── Books & taxes, partner API, add-on billing (restaunax #943) ─────────────

/** `/partner/v1{path}` with a partner bearer (an owner's `rnx_key_…` API key
 *  or a partner access token) — not a dashboard JWT. */
export function partnerApiRaw<T = { data?: LooseJson; error?: string }>(
  bearer: string | null,
  method: Method,
  path: string,
  body?: unknown,
  extraHeaders?: Record<string, string>
): Promise<RawResponse<T>> {
  return apiRequestRaw(
    method,
    `/partner/v1${path}`,
    body,
    bearer ?? undefined,
    extraHeaders
  );
}

/** Store Settings → Connected apps: `/api/partner-access/:rid{path}`. */
export function partnerAccessRaw<T = { data?: LooseJson; message?: string }>(
  token: string,
  restaurantId: string,
  method: Method,
  path: string,
  body?: unknown
): Promise<RawResponse<T>> {
  return apiRequestRaw(
    method,
    `/api/partner-access/${restaurantId}${path}`,
    body,
    token
  );
}

/** B5 owner routes: `/api/books/:rid{path}` (accountants, tax calendar,
 *  year end — behind ACCOUNTING_SYNC). */
export function booksRaw<T = { data?: LooseJson; message?: string }>(
  token: string,
  restaurantId: string,
  method: Method,
  path: string,
  body?: unknown,
  extraHeaders?: Record<string, string>
): Promise<RawResponse<T>> {
  return apiRequestRaw(
    method,
    `/api/books/${restaurantId}${path}`,
    body,
    token,
    extraHeaders
  );
}

/** The accountant's workspace: `/api/accountant{path}` (read-only). */
export function accountantRaw<T = { data?: LooseJson; message?: string }>(
  token: string,
  path: string
): Promise<RawResponse<T>> {
  return apiRequestRaw("GET", `/api/accountant${path}`, undefined, token);
}

/** Any method under `/api/accountant{path}` — the workspace is read-only, so
 *  every non-GET answers 403 (restaunax W2:A10). */
export function accountantAnyRaw<T = { data?: LooseJson; message?: string }>(
  token: string,
  method: Method,
  path: string,
  body?: unknown
): Promise<RawResponse<T>> {
  return apiRequestRaw(method, `/api/accountant${path}`, body, token);
}

/** HQ add-on catalog and billing: `/api/admin/addons{path}` (ADMIN). */
export function adminAddonsRaw<T = { data?: LooseJson; message?: string }>(
  token: string,
  method: Method,
  path: string,
  body?: unknown
): Promise<RawResponse<T>> {
  return apiRequestRaw(method, `/api/admin/addons${path}`, body, token);
}

/** DELETE `/restaurant/:rid/addons/:instanceId` — the old owner removal;
 *  404 since restaunax #998 (owners request a removal instead). */
export function ownerAddonRemoveRaw(
  token: string,
  restaurantId: string,
  instanceId: string
): Promise<RawResponse<{ data?: LooseJson; message?: string }>> {
  return apiRequestRaw(
    "DELETE",
    `/restaurant/${restaurantId}/addons/${instanceId}`,
    undefined,
    token
  );
}

/** POST `/restaurant/:rid/addons/requests` { addonId, kind: ADD|REMOVE,
 *  note? } — ask RestauNax to turn an add-on on (or keep one whose removal is
 *  scheduled) or off. 201 new, 200 = the request already open (restaunax #998). */
export function ownerAddonRequestRaw(
  token: string,
  restaurantId: string,
  body: unknown
): Promise<RawResponse<{ data?: LooseJson; message?: string }>> {
  return apiRequestRaw(
    "POST",
    `/restaurant/${restaurantId}/addons/requests`,
    body,
    token
  );
}

/** DELETE `/restaurant/:rid/addons/requests/:requestId` — the owner cancels an
 *  OPEN add-on request (409 once handled or cancelled). */
export function ownerAddonRequestCancelRaw(
  token: string,
  restaurantId: string,
  requestId: string
): Promise<RawResponse<{ data?: LooseJson; message?: string }>> {
  return apiRequestRaw(
    "DELETE",
    `/restaurant/${restaurantId}/addons/requests/${requestId}`,
    undefined,
    token
  );
}

/** POST `/restaurant/:rid/daily-close` — close the current business day from
 *  the dashboard (fires the partner API's `day.closed`). `pauseOrdering`
 *  (W0:J4-b): absent or true stops orders on the website, app, phone,
 *  registers and kiosks until the next opening; only `false` keeps them open
 *  (`data.orderingPaused` says which). `alsoPauseMarketplaces` (Task 26):
 *  the ticked "Also pause Uber Eats orders" box, `true` or the connection
 *  ids; absent leaves the delivery-app stores taking orders. */
export function closeDayWebRaw(
  token: string,
  restaurantId: string,
  body: {
    depositAmount: number;
    note?: string;
    reclose?: boolean;
    pauseOrdering?: boolean;
    alsoPauseMarketplaces?: boolean | string[];
  } = {
    depositAmount: 0,
  }
): Promise<RawResponse<{ data?: LooseJson; message?: string }>> {
  return apiRequestRaw(
    "POST",
    `/restaurant/${restaurantId}/daily-close`,
    body,
    token
  );
}

export interface BinaryResponse {
  status: number;
  headers: Headers;
  body: Buffer;
}

/**
 * GET a file (ZIP, PDF, CSV) as raw bytes — apiRequestRaw decodes bodies as
 * text, which corrupts binary downloads. One attempt, no retries: callers
 * assert on the status.
 */
export async function downloadRaw(
  token: string,
  path: string,
  extraHeaders: Record<string, string> = {}
): Promise<BinaryResponse> {
  const res = await fetch(`${BACKEND_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}`, ...extraHeaders },
    signal: AbortSignal.timeout(90_000),
  });
  return {
    status: res.status,
    headers: res.headers,
    body: Buffer.from(await res.arrayBuffer()),
  };
}

/** GET /api/admin/restaurants?search= — admin restaurant search by name. */
export function adminSearchRestaurantsRaw(
  adminToken: string,
  search: string
): Promise<RawResponse<{ restaurants?: Array<{ id: string; name: string }> }>> {
  return apiRequestRaw(
    "GET",
    `/api/admin/restaurants?search=${encodeURIComponent(search)}&limit=10`,
    undefined,
    adminToken
  );
}

// ── Restaurant attribution ("Brought in by") ─────────────────────────────────
// HQ API under /api/admin/attribution (ADMIN only). Spec in the RestauNax repo:
// docs/features/RESTAURANT_ATTRIBUTION.md.

export const AUTOMATION_ATTRIBUTION_AFFILIATE_TAG = "auto-attribution";
export const AUTOMATION_ATTRIBUTION_CARD_CODE = "auto-attribution";
export const AUTOMATION_ATTRIBUTION_CARD_NAME = "AUTO Attribution Card";

export interface AttributionApiView {
  data: {
    via: "DEMO" | "QUOTE" | "CHAIN" | "MANUAL";
    lockedAt: string | null;
    payee: { kind: "AFFILIATE" | "EMPLOYEE"; id: string; name: string };
  } | null;
  activatedAt: string | null;
}

/**
 * Login for the affiliate actor: the ONE persistent affiliate
 * ("auto-attribution") that the attribution suite links restaurants to and
 * the affiliate-portal suite signs in as. AFFILIATE_EMAIL / AFFILIATE_PASSWORD
 * when set (`fromEnv: true`); otherwise the historical fixture login, which
 * still serves the API-only attribution suite but no browser session is saved
 * for it (portal tests skip). On QA the env pair must name the user that
 * already owns the `auto-attribution` tag: a different user cannot apply for
 * it (the tag is taken) and ensureAttributionAffiliate says so.
 */
export function affiliateActorCredentials(): {
  email: string;
  password: string;
  fromEnv: boolean;
} {
  const envEmail = process.env.AFFILIATE_EMAIL ?? "";
  const envPassword = process.env.AFFILIATE_PASSWORD ?? "";
  if (envEmail && envPassword) {
    return { email: envEmail, password: envPassword, fromEnv: true };
  }
  const domain = process.env.TEST_EMAIL_DOMAIN ?? "demomailtrap.co";
  return {
    email: `auto-attribution-affiliate@${domain}`,
    password: "Automation!Attribution-1",
    fromEnv: false,
  };
}

export const AFFILIATE_ACTOR_FIRST_NAME = "Auto";
export const AFFILIATE_ACTOR_LAST_NAME = "Attribution Partner";

/**
 * Creates the affiliate actor's USER account when it does not exist yet
 * (globalSetup calls this before saving the affiliate session). Creates the
 * user only; the Affiliate row comes from ensureAttributionAffiliate.
 */
export async function ensureAffiliateActorUser(
  adminToken: string
): Promise<{ email: string; password: string }> {
  const { email, password } = affiliateActorCredentials();
  if (!(await findUserIdByEmail(adminToken, email))) {
    await adminCreateUser(adminToken, {
      firstName: AFFILIATE_ACTOR_FIRST_NAME,
      lastName: AFFILIATE_ACTOR_LAST_NAME,
      email,
      password,
      role: "USER",
    });
  }
  return { email, password };
}

/** The plan the persistent affiliate is (re)approved with on every run. */
export const AFFILIATE_ACTOR_PLAN = {
  sharePct: 20,
  windowMonths: 12,
  afterWindowPct: null,
  bountyAmount: 150,
  chainRule: "ACCOUNT_WINDOW",
  expansionPct: null,
  hardwareRule: "EXCLUDED",
} as const;

/**
 * The ONE persistent affiliate the attribution suite links restaurants to,
 * and the affiliate actor the portal suite signs in as (login from
 * affiliateActorCredentials, i.e. AFFILIATE_EMAIL / AFFILIATE_PASSWORD).
 * Persistent on purpose: a user who has an Affiliate row can never be deleted
 * or anonymized (Affiliate.userId is a required FK), so a per-run affiliate
 * would pile up on QA forever. Created on first use (admin creates the user,
 * the user applies through POST /api/affiliates/apply), and set back to
 * ACTIVE on every run through the admin status endpoint, since only an ACTIVE
 * affiliate can be linked (and the portal suite expects it ACTIVE).
 */
export async function ensureAttributionAffiliate(adminToken: string): Promise<{
  affiliateId: string;
  displayName: string;
}> {
  const { email, password } = await ensureAffiliateActorUser(adminToken);
  const firstName = AFFILIATE_ACTOR_FIRST_NAME;
  const lastName = AFFILIATE_ACTOR_LAST_NAME;
  const login = await apiLogin(email, password);
  type ProfileBody = {
    affiliate?: { id: string };
    data?: { id?: string; affiliate?: { id: string } };
  };
  const pick = (b: ProfileBody | undefined) =>
    b?.affiliate?.id ?? b?.data?.affiliate?.id ?? b?.data?.id;
  let affiliateId = pick(
    (
      await apiRequestRaw<ProfileBody>(
        "GET",
        "/api/affiliates/profile",
        undefined,
        login.accessToken
      )
    ).data
  );
  if (!affiliateId) {
    const applied = await apiRequestRaw<ProfileBody>(
      "POST",
      "/api/affiliates/apply",
      {
        referralTag: AUTOMATION_ATTRIBUTION_AFFILIATE_TAG,
        bio: "Automation fixture for the attribution suite",
        agreedToTerms: true,
        agreementVersion: AFFILIATE_AGREEMENT_VERSION,
      },
      login.accessToken
    );
    affiliateId = pick(applied.data);
    if (!affiliateId) {
      throw new Error(
        `Affiliate apply failed for ${email}: ${applied.status} ${JSON.stringify(applied.data)}. ` +
          `If the tag "${AUTOMATION_ATTRIBUTION_AFFILIATE_TAG}" is already taken, AFFILIATE_EMAIL ` +
          "must be the user that owns it (the existing fixture affiliate)."
      );
    }
  }
  await apiRequest<unknown>(
    "PUT",
    `/api/affiliates/admin/affiliates/${affiliateId}/status`,
    // Approval needs a commission plan (the program defaults); the flat
    // commissionRate is gone.
    { status: "ACTIVE", plan: AFFILIATE_ACTOR_PLAN },
    adminToken
  );
  return { affiliateId, displayName: `${firstName} ${lastName}` };
}

/** The commission plan shape the HQ status endpoint takes (affiliate commission). */
export type CommissionPlanTerms = {
  sharePct: number;
  windowMonths: number;
  afterWindowPct: number | null;
  bountyAmount: number;
  chainRule: string;
  expansionPct: number | null;
  hardwareRule: string;
};

/**
 * A fresh PENDING affiliate for the commission suite: a new user who applies
 * with the current agreement version. One per run on purpose: the suite
 * terminates it, and TERMINATED is final (and an affiliate's user can never
 * be deleted), so it cannot be a reused fixture.
 */
export async function createPendingAffiliate(
  adminToken: string,
  runId: string
): Promise<{ affiliateId: string; referralTag: string; name: string }> {
  const domain = process.env.TEST_EMAIL_DOMAIN ?? "demomailtrap.co";
  const referralTag = `auto-commission-${runId}`.toLowerCase();
  const email = `${referralTag}@${domain}`;
  const password = "Automation!Commission-1";
  await adminCreateUser(adminToken, {
    firstName: "Auto",
    lastName: `Commission ${runId}`,
    email,
    password,
    role: "USER",
  });
  const login = await apiLogin(email, password);
  const applied = await apiRequestRaw<{ affiliate?: { id: string } }>(
    "POST",
    "/api/affiliates/apply",
    {
      referralTag,
      bio: "Automation fixture for the affiliate commission suite",
      agreedToTerms: true,
      agreementVersion: AFFILIATE_AGREEMENT_VERSION,
    },
    login.accessToken
  );
  const affiliateId = applied.data?.affiliate?.id;
  if (!affiliateId) {
    throw new Error(
      `Affiliate apply failed: ${applied.status} ${JSON.stringify(applied.data)}`
    );
  }
  return { affiliateId, referralTag, name: `Auto Commission ${runId}` };
}

export function getProgramDefaultsRaw(
  adminToken: string
): Promise<RawResponse> {
  return apiRequestRaw(
    "GET",
    "/api/affiliates/admin/program-defaults",
    undefined,
    adminToken
  );
}

export function putProgramDefaultsRaw(
  adminToken: string,
  terms: CommissionPlanTerms
): Promise<RawResponse> {
  return apiRequestRaw(
    "PUT",
    "/api/affiliates/admin/program-defaults",
    terms,
    adminToken
  );
}

export function getAffiliatePlanRaw(
  adminToken: string,
  affiliateId: string
): Promise<RawResponse> {
  return apiRequestRaw(
    "GET",
    `/api/affiliates/admin/affiliates/${affiliateId}/plan`,
    undefined,
    adminToken
  );
}

export function getAffiliateDetailsRaw(
  adminToken: string,
  affiliateId: string
): Promise<RawResponse> {
  return apiRequestRaw(
    "GET",
    `/api/affiliates/admin/affiliates/${affiliateId}`,
    undefined,
    adminToken
  );
}

export function setAffiliateStatusRaw(
  adminToken: string,
  affiliateId: string,
  body: Record<string, unknown>
): Promise<RawResponse> {
  return apiRequestRaw(
    "PUT",
    `/api/affiliates/admin/affiliates/${affiliateId}/status`,
    body,
    adminToken
  );
}

/**
 * The ONE persistent employee business card (owned by the admin user) the
 * leaderboard case looks for. Cards cannot be deleted, only disabled, so a
 * per-run card would accumulate; this one is created once and re-enabled when
 * a run finds it disabled.
 */
export async function ensureAttributionCard(
  adminToken: string,
  adminUserId: string
): Promise<{ cardId: string; fullName: string }> {
  const list = await apiRequest<{
    data: { cards: { id: string; code: string; disabledAt: string | null }[] };
  }>(
    "GET",
    `/api/admin/business-cards?search=${encodeURIComponent(AUTOMATION_ATTRIBUTION_CARD_CODE)}&limit=50`,
    undefined,
    adminToken
  );
  const found = list.data.cards.find(
    (c) => c.code === AUTOMATION_ATTRIBUTION_CARD_CODE
  );
  if (found) {
    if (found.disabledAt) {
      await apiRequest<unknown>(
        "PATCH",
        `/api/admin/business-cards/${found.id}`,
        { disabled: false },
        adminToken
      );
    }
    return { cardId: found.id, fullName: AUTOMATION_ATTRIBUTION_CARD_NAME };
  }
  const created = await apiRequest<{ data: { id: string } }>(
    "POST",
    "/api/admin/business-cards",
    {
      ownerType: "EMPLOYEE",
      userId: adminUserId,
      fullName: AUTOMATION_ATTRIBUTION_CARD_NAME,
      jobTitle: "Automation",
      code: AUTOMATION_ATTRIBUTION_CARD_CODE,
    },
    adminToken
  );
  return {
    cardId: created.data.id,
    fullName: AUTOMATION_ATTRIBUTION_CARD_NAME,
  };
}

/** GET /api/admin/attribution/restaurants/:id — the source and activation. */
export function getRestaurantAttributionApi(
  adminToken: string,
  restaurantId: string
): Promise<AttributionApiView> {
  return apiRequest<AttributionApiView>(
    "GET",
    `/api/admin/attribution/restaurants/${restaurantId}`,
    undefined,
    adminToken
  );
}

/** PUT /api/admin/attribution/restaurants/:id — link to an affiliate (raw). */
export function setRestaurantAttributionRaw(
  adminToken: string,
  restaurantId: string,
  body: { affiliateId?: string; businessCardId?: string; reason: string }
): Promise<RawResponse> {
  return apiRequestRaw(
    "PUT",
    `/api/admin/attribution/restaurants/${restaurantId}`,
    body,
    adminToken
  );
}

// ── Send any receipt (RestauNax feat/send-receipt) ──────────────────────────

/** POST /api/tablet/orders/:orderId/send-receipt — the POS / kiosk door. A
 *  kiosk device needs no staff session; a register or handheld does. */
export function sendReceiptTabletRaw(
  tabletToken: string,
  staffSession: string | undefined,
  orderId: string,
  body: { channel: string; to: string }
): Promise<RawResponse<LooseJson>> {
  return apiRequestRaw(
    "POST",
    `/api/tablet/orders/${orderId}/send-receipt`,
    body,
    tabletToken,
    staffSession ? staffHeaders(staffSession) : undefined
  );
}

/** POST /api/order/statistics/:orderId/send-receipt — the owner door. */
export function sendReceiptOwnerRaw(
  ownerToken: string,
  orderId: string,
  body: { channel: string; to: string; source?: "PORTAL" | "OWNER_APP" }
): Promise<RawResponse<LooseJson>> {
  return apiRequestRaw(
    "POST",
    `/api/order/statistics/${orderId}/send-receipt`,
    body,
    ownerToken
  );
}

/** GET /api/order/statistics/:orderId/receipt-sends — masked history + prefill. */
export function getReceiptSendsOwnerRaw(
  ownerToken: string,
  orderId: string
): Promise<RawResponse<LooseJson>> {
  return apiRequestRaw(
    "GET",
    `/api/order/statistics/${orderId}/receipt-sends`,
    undefined,
    ownerToken
  );
}

/** GET /api/order/statistics/:orderId/receipt.pdf — binary, so it bypasses
 *  apiRequestRaw (which reads every body as text). `bytes` is empty on a
 *  non-200. */
export async function getReceiptPdfOwnerRaw(
  ownerToken: string,
  orderId: string
): Promise<{
  status: number;
  contentType: string;
  disposition: string;
  bytes: Buffer;
  /** A refusal's JSON body ({ success, message }); null on a PDF. */
  data: { success?: boolean; message?: string } | null;
}> {
  const res = await fetch(
    `${BACKEND_URL}/api/order/statistics/${orderId}/receipt.pdf`,
    { headers: { Authorization: `Bearer ${ownerToken}` } }
  );
  const contentType = res.headers.get("content-type") ?? "";
  const ok = res.status === 200;
  return {
    status: res.status,
    contentType,
    disposition: res.headers.get("content-disposition") ?? "",
    bytes: ok ? Buffer.from(await res.arrayBuffer()) : Buffer.alloc(0),
    data:
      !ok && contentType.includes("application/json")
        ? ((await res.json()) as { success?: boolean; message?: string })
        : null,
  };
}

// ── One customer account: web + app sign-in doors (RestauNax CUSTOMER_ACCOUNT.md) ──
//
// A customer has ONE account (one Customer per phone). The ordering app signs
// in at /login/mobile/* (token type `mobile_customer`), the restaurant websites
// at /login/* (`reward_customer`, member or not). Every customer endpoint below
// accepts either token. OTP: off production every 555 number is a test phone
// with the fixed code 123456 (generateSeedPhone gives one).

export const CUSTOMER_TEST_OTP = "123456";

/**
 * A website token as the backend signed it before 2026-12 (HS256, a member's
 * `rewardMemberId` and no `customerId`). `secret` is the backend's customer
 * token secret (CUSTOMER_TOKEN_SECRET, local only): never print it.
 */
export function legacyWebToken(
  secret: string,
  claims: Record<string, unknown>
): string {
  const b64 = (v: unknown) =>
    Buffer.from(JSON.stringify(v)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const head = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({
    ...claims,
    iat: now,
    exp: now + 3600,
  })}`;
  const sig = createHmac("sha256", secret).update(head).digest("base64url");
  return `${head}.${sig}`;
}

/** The web sign-in answer (`/login/verify-otp`), members and non-members alike. */
export interface WebSignInBody {
  authenticated?: boolean;
  token?: string;
  hasRewardProgram?: boolean;
  isMember?: boolean;
  rewardProgram?: { id: string; name?: string } | null;
  customer?: {
    customerId: string;
    phone: string;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    member: {
      id: string;
      customerId: string;
      currentPointBalance: number;
      [k: string]: unknown;
    } | null;
    program: { id: string; [k: string]: unknown } | null;
    restaurantPermissions?: {
      canEarnPoints: boolean;
      canRedeemPoints: boolean;
    };
  };
  error?: string;
  message?: string;
}

/**
 * The website door: POST /login/send-otp then /login/verify-otp. Scope is the
 * restaurant (or, with `opts.chainId`, a chain landing page). Returns the
 * verify answer raw; `opts.otp` sends a different code (a wrong code is
 * refused). Throws only when send-otp itself fails.
 */
export async function webSignInRaw(
  phone: string,
  restaurantId: string | null,
  opts: { otp?: string; chainId?: string } = {}
): Promise<RawResponse<WebSignInBody>> {
  const scope = opts.chainId ? { chainId: opts.chainId } : { restaurantId };
  const sent = await apiRequestRaw("POST", "/login/send-otp", {
    phone,
    ...scope,
  });
  if (!sent.ok)
    throw new Error(
      `POST /login/send-otp → ${sent.status}: ${JSON.stringify(sent.data)}`
    );
  return apiRequestRaw<WebSignInBody>("POST", "/login/verify-otp", {
    phone,
    otp: opts.otp ?? CUSTOMER_TEST_OTP,
    ...scope,
  });
}

/** POST /login/verify-reward-token — a website re-reading its saved session. */
export function verifyRewardTokenRaw(
  token: string,
  restaurantId: string
): Promise<RawResponse<WebSignInBody>> {
  return apiRequestRaw<WebSignInBody>("POST", "/login/verify-reward-token", {
    token,
    restaurantId,
  });
}

/** The app sign-in answer (`/login/mobile/verify-otp`). */
export interface AppSignInBody {
  success?: boolean;
  authenticated?: boolean;
  token?: string;
  customer?: {
    id: string;
    phone: string;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    isNewCustomer?: boolean;
    rewards?: { memberId: string; currentPointBalance: number } | undefined;
  };
  error?: string;
  message?: string;
}

/** The app door: POST /login/mobile/send-otp then /login/mobile/verify-otp. */
export async function appSignInRaw(
  phone: string,
  restaurantId: string,
  opts: { otp?: string } = {}
): Promise<RawResponse<AppSignInBody>> {
  const sent = await apiRequestRaw("POST", "/login/mobile/send-otp", {
    phone,
    restaurantId,
  });
  if (!sent.ok)
    throw new Error(
      `POST /login/mobile/send-otp → ${sent.status}: ${JSON.stringify(sent.data)}`
    );
  return apiRequestRaw<AppSignInBody>("POST", "/login/mobile/verify-otp", {
    phone,
    otp: opts.otp ?? CUSTOMER_TEST_OTP,
    restaurantId,
  });
}

/** One row of the customer's order history. */
export interface CustomerHistoryOrder {
  id: string;
  restaurantId: string;
  status: string;
  createdAt: string;
  orderNumber?: number | null;
  receiptNumber?: number | string | null;
  couponId?: string | null;
  couponCodeId?: string | null;
  reorderCoupon: { code: string } | null;
  foodItemCount?: number;
  orderItems?: { menuItemId: string; quantity: number }[];
  orderDeals?: { dealId: string | null; orderDealItems?: unknown[] }[];
}

/**
 * GET /api/mobile/customer/orders — the customer's history, newest first.
 * `scope` takes restaurantId or chainId (websites always scope; the app sends
 * neither), `limit` 1..50 and the opaque `cursor` from the last `nextCursor`.
 * Raw strings pass through untouched so refusals can be asserted.
 */
export function customerOrdersRaw(
  token: string | undefined,
  scope: {
    restaurantId?: string;
    chainId?: string;
    limit?: number | string;
    cursor?: string;
  } = {}
): Promise<
  RawResponse<{
    success?: boolean;
    orders?: CustomerHistoryOrder[];
    nextCursor?: string | null;
    error?: string;
    message?: string;
    errorCode?: string;
  }>
> {
  return apiRequestRaw(
    "GET",
    `/api/mobile/customer/orders${toQuery(scope)}`,
    undefined,
    token
  );
}

/** PUT /login/mobile/profile — name / email (either token kind). */
export function customerProfileRaw(
  token: string | undefined,
  body: {
    firstName?: string;
    lastName?: string;
    email?: string;
    restaurantId?: string;
  }
): Promise<
  RawResponse<{
    success?: boolean;
    customer?: {
      id: string;
      firstName: string | null;
      lastName: string | null;
      email: string | null;
      phone: string | null;
    };
    error?: string;
    message?: string;
  }>
> {
  return apiRequestRaw("PUT", "/login/mobile/profile", body, token);
}

export interface CustomerAddress {
  id: string;
  label?: string | null;
  street: string;
  city: string;
  state: string;
  zipCode: string;
  isDefault: boolean;
}

/**
 * /api/mobile/customer/addresses — the saved address book, scoped to the
 * restaurant (or its chain) named by `restaurantId`. Default op is the list;
 * `method` + `addressId` reach create (POST), edit (PUT), delete (DELETE) and
 * `setDefault` (POST …/:id/default).
 */
export function customerAddressesRaw(
  token: string | undefined,
  op: {
    restaurantId?: string;
    method?: "GET" | "POST" | "PUT" | "DELETE";
    addressId?: string;
    setDefault?: boolean;
    body?: Record<string, unknown>;
  } = {}
): Promise<
  RawResponse<{
    success?: boolean;
    addresses?: CustomerAddress[];
    address?: CustomerAddress;
    error?: string;
    message?: string;
  }>
> {
  const method = op.setDefault ? "POST" : (op.method ?? "GET");
  const path =
    "/api/mobile/customer/addresses" +
    (op.addressId ? `/${op.addressId}` : "") +
    (op.setDefault ? "/default" : "") +
    toQuery({ restaurantId: op.restaurantId });
  const body =
    method === "GET" || method === "DELETE"
      ? undefined
      : { ...(op.body ?? {}), restaurantId: op.restaurantId };
  return apiRequestRaw(method, path, body, token);
}

/** GET /api/mobile/customer/reservations — `?restaurantId=` or `?chainId=` scopes it. */
export function customerReservationsRaw(
  token: string | undefined,
  scope: { restaurantId?: string; chainId?: string } = {}
): Promise<
  RawResponse<{
    success?: boolean;
    data?: { id: string; manageUrl: string; status: string }[];
    error?: string;
  }>
> {
  return apiRequestRaw(
    "GET",
    `/api/mobile/customer/reservations${toQuery(scope)}`,
    undefined,
    token
  );
}

/** DELETE /api/mobile/customer/account — files the deletion request (worker runs later). */
export function deleteCustomerAccountRaw(token: string | undefined): Promise<
  RawResponse<{
    success?: boolean;
    confirmationCode?: string;
    message?: string;
    error?: string;
  }>
> {
  return apiRequestRaw(
    "DELETE",
    "/api/mobile/customer/account",
    undefined,
    token
  );
}

/** GET /api/store-credit/balance?restaurantId= — the token's customer only. */
export function storeCreditBalanceRaw(
  token: string | undefined,
  query: { restaurantId: string; customerId?: string }
): Promise<
  RawResponse<{ success?: boolean; balance?: number; error?: string }>
> {
  return apiRequestRaw(
    "GET",
    `/api/store-credit/balance${toQuery(query)}`,
    undefined,
    token
  );
}

/**
 * GET /api/gift-cards/my-cards — the signed-in customer's cards. `query` is
 * the raw query string (e.g. "restaurantId=…"): only the cards that site
 * takes; a repeated key is refused with 400.
 */
export function myGiftCardsRaw(
  token: string | undefined,
  query?: string
): Promise<
  RawResponse<{
    success?: boolean;
    data?: { id: string; code?: string | null; currentBalance: number }[];
    error?: string;
  }>
> {
  return apiRequestRaw(
    "GET",
    `/api/gift-cards/my-cards${query ? `?${query}` : ""}`,
    undefined,
    token
  );
}

/** POST /api/gift-cards/link {code} — attach a card the customer holds. */
export function linkGiftCardRaw(
  token: string | undefined,
  code: string
): Promise<RawResponse<{ success?: boolean; error?: string }>> {
  return apiRequestRaw("POST", "/api/gift-cards/link", { code }, token);
}

/**
 * POST /api/order/new/restaurantId/:id as a SIGNED-IN customer (the token
 * decides whose history the order lands in). Raw: refusals are assertions.
 * A success leaves an INITIALIZED placeholder — bump it with updateOrderStatus.
 */
export function placeCustomerOrderRaw(
  token: string | undefined,
  restaurantId: string,
  body: Record<string, unknown>
): Promise<
  RawResponse<
    {
      order?: { id: string; status?: string };
      id?: string;
      status?: string;
    } & ApiErrorBody
  >
> {
  return apiRequestRaw(
    "POST",
    `/api/order/new/restaurantId/${restaurantId}`,
    body,
    token
  );
}

// ── Saved cards at checkout (RestauNax docs/features/SAVED_CARDS.md) ─────────

export interface SavedCardsSwitchBody {
  success?: boolean;
  data?: { webEnabled?: boolean; updatedAt?: string | null };
  errorCode?: string;
}

/** GET /api/admin/saved-cards — HQ's "Saved cards on restaurant websites". */
export function getSavedCardsSwitchRaw(
  token: string | undefined
): Promise<RawResponse<SavedCardsSwitchBody>> {
  return apiRequestRaw("GET", "/api/admin/saved-cards", undefined, token);
}

/**
 * PUT /api/admin/saved-cards {webEnabled} — ADMIN only, and it reaches EVERY
 * restaurant website at once. Specs change it only through
 * `holdSavedCardsSwitch` (utils/savedCards.ts), which takes the lock and puts
 * it back.
 */
export function putSavedCardsSwitchRaw(
  token: string | undefined,
  webEnabled: boolean
): Promise<RawResponse<SavedCardsSwitchBody>> {
  return apiRequestRaw("PUT", "/api/admin/saved-cards", { webEnabled }, token);
}

export interface PaymentIntentBody {
  clientSecret?: string;
  paymentIntentId?: string;
  saveCardApplied?: boolean;
  onBehalfOf?: string | null;
  /** Only for a signed-in customer paying their own order, switch on. */
  customerSessionClientSecret?: string;
  stripeCustomerId?: string;
  errorCode?: string;
  message?: string;
}

/**
 * POST /api/stripe/payment-intent — the payment for an INITIALIZED order. Send
 * only `{orderId}` for what app 1.3.0 sends; the websites add
 * `savedCards: "web"` and `cardNoticeShown: true`.
 */
export function paymentIntentRaw(
  body: {
    orderId: string;
    savedCards?: "web" | "app";
    cardNoticeShown?: boolean;
  },
  token?: string
): Promise<RawResponse<PaymentIntentBody>> {
  return apiRequestRaw("POST", "/api/stripe/payment-intent", body, token);
}

/**
 * POST /api/stripe/payment-intent/release {clientSecret} — cancel a payment
 * whose outcome the browser lost. No sign-in: the secret is the proof.
 */
export function releasePaymentIntentRaw(clientSecret: string): Promise<
  RawResponse<{
    success?: boolean;
    data?: { outcome?: "released" | "paid" | "unknown"; orderId?: string };
    errorCode?: string;
  }>
> {
  return apiRequestRaw("POST", "/api/stripe/payment-intent/release", {
    clientSecret,
  });
}
