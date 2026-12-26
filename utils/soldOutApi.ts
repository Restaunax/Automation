/**
 * soldOutApi.ts — sold out in every place a food is on the menu (RestauNax
 * docs/superpowers/specs/2026-12-26-sold-out-everywhere-design.md): the
 * matches a dashboard sheet lists, the one write behind it, and the Options
 * list. All three need a login of the restaurant (owner, co-owner, manager).
 */
import { apiRequestRaw, type RawResponse } from "./apiHelper";

export type SoldOutAction = "mark" | "change" | "restore";
export type OrderChannel = "ONLINE" | "IN_PERSON";

export interface SoldOutPlace {
  kind: "item" | "option";
  id: string;
  path: string[];
  outOfStock: boolean;
  unavailableChannels: OrderChannel[];
  /** Customers must pick one here, and none would be left. */
  leavesItemUnorderable: boolean;
}

export interface SoldOutMatchItem {
  itemId: string;
  itemName: string;
  places: SoldOutPlace[];
}

export interface SoldOutMatches {
  name: string;
  same: SoldOutMatchItem[];
  similar: SoldOutMatchItem[];
  notes: string[];
}

export interface MenuOptionRow {
  name: string;
  itemCount: number;
  soldOutItemCount: number;
  outOfStock: boolean;
  unavailableChannels: OrderChannel[];
}

export const soldOutMatchesRaw = (
  token: string | undefined,
  restaurantId: string,
  query: Record<string, string>
): Promise<RawResponse<{ data?: SoldOutMatches; message?: string }>> =>
  apiRequestRaw(
    "GET",
    `/menu/restaurants/${restaurantId}/sold-out/matches?${new URLSearchParams(query).toString()}`,
    undefined,
    token
  );

export const postSoldOutRaw = (
  token: string | undefined,
  restaurantId: string,
  body: Record<string, unknown>
): Promise<
  RawResponse<{
    data?: { places: { id: string }[]; skippedIds: string[] };
    message?: string;
  }>
> =>
  apiRequestRaw(
    "POST",
    `/menu/restaurants/${restaurantId}/sold-out`,
    body,
    token
  );

export const menuOptionsRaw = (
  token: string | undefined,
  restaurantId: string
): Promise<RawResponse<{ data?: { options: MenuOptionRow[] } }>> =>
  apiRequestRaw(
    "GET",
    `/menu/restaurants/${restaurantId}/options`,
    undefined,
    token
  );
