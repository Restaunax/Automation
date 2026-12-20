/**
 * marketplaceMenuApi.ts — RestauNax running a restaurant's Uber Eats menu
 * (RestauNax feat/marketplace-menu-stage), over the API, for the specs that
 * need it set up or checked: `api-marketplace-menu.spec.ts` and
 * `46-marketplace-menu.spec.ts`.
 *
 * The marketplace is the backend's fake store `e2e-<restaurantId>`, given a
 * menu by the e2e action `marketplace-menu-fixture` (RestauNax
 * docs/features/E2E_TEST_SUPPORT.md). The fixture's dishes, in Uber's own
 * format: Mains (Burger $12.99, Salad $8.99 sold out there, Fries $4.50),
 * Drinks (Beer $6.00, Water $3.00, and Fries again), Breakfast (Tostada
 * $5.00, shown 7 to 11 only). Every call RestauNax makes to that store is
 * recorded in the backend's memory; `marketplace-menu-sent` reads back the
 * menus it was sent, oldest first. Compare with the count before a step, never
 * with a fixed number: the record is per process and keeps the last 500 calls
 * of every store.
 */
import { expect } from "@playwright/test";

import { apiRequestRaw, type RawResponse } from "./apiHelper";
import { e2e } from "./e2eSupport";

/** The fixture's dishes as Uber has them: name → price in cents. */
export const FIXTURE_DISHES: Readonly<Record<string, number>> = {
  Burger: 1299,
  Salad: 899,
  Fries: 450,
  Beer: 600,
  Water: 300,
  Tostada: 500,
};
/** The fixture's dishes no menu of ours has: a takeover brings them in. */
export const FIXTURE_ONLY_THERE = ["Beer", "Water", "Tostada"] as const;

export interface MenuCounts {
  matched: number;
  suggested: number;
  noMatch: number;
  notOnMenu: number;
}

export interface MatchEntry {
  id: string;
  kind: "ITEM" | "GROUP" | "OPTION";
  externalId: string;
  externalName: string | null;
  externalPriceCents: number | null;
  state: "MATCHED" | "SUGGESTED" | "NO_MATCH" | "NOT_ON_MENU";
  ourId: string | null;
  ourName: string | null;
}

export interface MenuView {
  /** The matching tools are offered here. */
  offered: boolean;
  /** "Manage my Uber Eats menu from RestauNax" is offered here: on locally
   *  and on QA, off in production until menu management is released. Gate a
   *  takeover on this, not on `offered`. */
  takeoverOffered?: boolean;
  managed: boolean;
  /** Server text: where a sold-out mark made in RestauNax reaches this store
   *  (the matching panel's line), or null where saying nothing is true. */
  matchingSoldOutNote?: string | null;
  counts: MenuCounts | null;
  sync: {
    state: string;
    lastSentAt: string | null;
    /** With WAITING: when the waiting change goes out. */
    sendsAt?: string | null;
    /** With NOT_SENT: what is wrong, in words. */
    reason?: string | null;
  } | null;
  canStopManaging: boolean;
}

export interface Connection {
  id: string;
  platform: string;
  status: string;
  menu?: MenuView;
}

export interface Takeover {
  status: "DRAFT" | "SENDING" | "ACCEPTED" | "REFUSED" | string;
  fingerprint: string;
  unreadable: boolean;
  unconfirmed: number;
  problems: { code: string; text: string }[];
  refused: { text: string } | null;
  review: {
    broughtIn: { name: string; cents: number | null }[];
    priceChanges: unknown[];
    names: { ours: string; theirs: string; pick: string }[];
  };
}

/** One dish of a menu RestauNax sent, as the fake store got it. */
export interface SentItem {
  id: string;
  name: string;
  priceCents: number;
  /** Our option group ids, as keys of `optionGroups`. */
  optionGroupIds?: string[];
}
/** One option of a sent option group: our modifier's id and name, the price
 *  there, and the ids of the sub-groups shown when it is picked. */
export interface SentOption {
  id: string;
  name: string;
  priceCents: number;
  optionGroupIds: string[];
}
export interface SentOptionGroup {
  id: string;
  name: string;
  options: SentOption[];
}
export interface SentMenu {
  categories: { id: string; name: string; itemIds: string[] }[];
  items: Record<string, SentItem>;
  /** Every option group of every dish, nested ones too, by our group id. */
  optionGroups?: Record<string, SentOptionGroup>;
}

const menuPath = (connectionId: string) =>
  `/api/marketplace/connections/${connectionId}/menu`;

/** The connections list, with what the caller may do (decision 2026-12-15):
 *  `canConnect` = owner-level (connect, reconnect, disconnect, hand the menu
 *  over, stop managing); `canManage` = everyday menu work. */
export interface ConnectionsList {
  connections?: Connection[];
  uberEats?: { available?: boolean };
  canManage?: boolean;
  canConnect?: boolean;
}

export const connectionsRaw = (token: string, restaurantId: string) =>
  apiRequestRaw<ConnectionsList>(
    "GET",
    `/api/marketplace/connections?restaurantId=${restaurantId}`,
    undefined,
    token
  );

/** A refusal of an owner-level action: 403 with this code (and, on the
 *  takeover and stop routes, the server's own words in `message`). */
export interface NotOwnerAnswer {
  error?: string;
  code?: string;
  message?: string;
  ownerName?: string;
}

/** Start the Uber sign-in (owner-level). 503 where Uber Eats can't be
 *  connected on this server; nothing is stored either way. */
export const connectStartRaw = (token: string, restaurantId: string) =>
  apiRequestRaw<NotOwnerAnswer & { authorizeUrl?: string }>(
    "GET",
    `/api/marketplace/uber/connect?restaurantId=${restaurantId}`,
    undefined,
    token
  );

/** Disconnect (owner-level). The menu stays on the marketplace as it is. */
export const disconnectRaw = (token: string, connectionId: string) =>
  apiRequestRaw<NotOwnerAnswer & { ok?: boolean }>(
    "DELETE",
    `/api/marketplace/connections/${connectionId}?menu=KEEP`,
    undefined,
    token
  );

/** The two Change store routes, removed on 2026-12-15 (a wrong store is
 *  Disconnect, then Connect): both must answer 404. */
export const changeStoreRoutesRaw = (token: string, connectionId: string) =>
  Promise.all([
    apiRequestRaw(
      "GET",
      `/api/marketplace/connections/${connectionId}/stores`,
      undefined,
      token
    ),
    apiRequestRaw(
      "POST",
      `/api/marketplace/connections/${connectionId}/change-store`,
      { storeId: "e2e-another-store" },
      token
    ),
  ]);

/** The restaurant's Uber Eats connection, or null. */
export async function uberConnectionOf(
  token: string,
  restaurantId: string
): Promise<Connection | null> {
  const res = await connectionsRaw(token, restaurantId);
  if (res.status !== 200)
    throw new Error(
      `GET connections → ${res.status}: ${JSON.stringify(res.data)}`
    );
  return (
    (res.data.connections ?? []).find((c) => c.platform === "UBER_EATS") ?? null
  );
}

export const readMenuRaw = (token: string, connectionId: string) =>
  apiRequestRaw<{ readable?: boolean; counts?: MenuCounts }>(
    "POST",
    `${menuPath(connectionId)}/read`,
    {},
    token
  );

export const matchesRaw = (token: string, connectionId: string) =>
  apiRequestRaw<{ counts?: MenuCounts; entries?: MatchEntry[] }>(
    "GET",
    `${menuPath(connectionId)}/matches`,
    undefined,
    token
  );

export const answerMatchRaw = (
  token: string,
  connectionId: string,
  entryId: string,
  body: { action: "CONFIRM" | "SET" | "NOT_ON_MENU" | "CLEAR"; ourId?: string }
) =>
  apiRequestRaw<{ ok?: boolean; counts?: MenuCounts }>(
    "POST",
    `${menuPath(connectionId)}/matches/${entryId}`,
    body,
    token
  );

export const startTakeoverRaw = (token: string, connectionId: string) =>
  apiRequestRaw<{ takeover?: Takeover } & NotOwnerAnswer>(
    "POST",
    `${menuPath(connectionId)}/takeover`,
    undefined,
    token
  );

export const getTakeoverRaw = (token: string, connectionId: string) =>
  apiRequestRaw<{ takeover?: Takeover | null }>(
    "GET",
    `${menuPath(connectionId)}/takeover`,
    undefined,
    token
  );

export const sendTakeoverRaw = (
  token: string,
  connectionId: string,
  body: { fingerprint: string; confirmedUnreadable?: boolean }
) =>
  apiRequestRaw<
    { takeover?: Takeover } & { errorCode?: string; message?: string }
  >("POST", `${menuPath(connectionId)}/takeover/send`, body, token);

export const cancelTakeoverRaw = (token: string, connectionId: string) =>
  apiRequestRaw(
    "POST",
    `${menuPath(connectionId)}/takeover/cancel`,
    undefined,
    token
  );

export const sendMenuNowRaw = (token: string, connectionId: string) =>
  apiRequestRaw<{ sync?: { state: string } | null }>(
    "POST",
    `${menuPath(connectionId)}/send-now`,
    undefined,
    token
  );

export const stopManagingRaw = (token: string, connectionId: string) =>
  apiRequestRaw<NotOwnerAnswer>(
    "POST",
    `${menuPath(connectionId)}/stop-managing`,
    undefined,
    token
  );

export interface MenuSettingsGroup {
  modifierGroupId: string;
  parentModifierId: string | null;
  name: string;
  notOnOwnMenu: boolean;
  isSold: boolean;
}
export interface MenuSettingsOption {
  modifierId: string;
  modifierGroupId: string;
  name: string;
  notOnOwnMenu: boolean;
  isSold: boolean;
  ownPrice: number | null;
  rulePrice: number;
}

/** Where one item is sold, and its marketplace prices (the item editor's read). */
export const menuSettingsRaw = (
  token: string,
  restaurantId: string,
  menuItemId: string
) =>
  apiRequestRaw<{
    notOnOwnMenu?: boolean;
    marketplaces?: {
      platform: string;
      /** The platform's name for the editor's line, e.g. "Uber Eats". */
      displayName?: string;
      /** RestauNax manages this marketplace's menu (one shared menu). */
      managed: boolean;
      /** The item is matched to a dish there, as the Matches screen shows it
       *  (the two-menus line: "Changes here don't reach …"). */
      matched?: boolean;
      /** Dollars; `ownPrice` null = the price rule's `rulePrice`. */
      item: { isSold: boolean; ownPrice: number | null; rulePrice: number };
      /** Every option group of the item, each followed by the sub-groups
       *  under its options (`parentModifierId` = the option). */
      groups?: MenuSettingsGroup[];
      /** Every option of those groups, with its price and on/off there. */
      options?: MenuSettingsOption[];
    }[];
  }>(
    "GET",
    `/api/marketplace/menu-settings?restaurantId=${restaurantId}&menuItemId=${menuItemId}`,
    undefined,
    token
  );

/** Every menu the restaurant's fake store was sent, oldest first. */
export const menusSentTo = async (restaurantId: string): Promise<SentMenu[]> =>
  (await e2e<{ menus: SentMenu[] }>("marketplace-menu-sent", { restaurantId }))
    .menus;

/** A sent menu's dishes as name → price in cents. */
export const pricesIn = (menu: SentMenu): Record<string, number> =>
  Object.fromEntries(
    Object.values(menu.items).map((i) => [i.name, i.priceCents])
  );

/** The names of a sent dish's own option groups (not the sub-groups). */
export const groupNamesOf = (menu: SentMenu, dishName: string): string[] => {
  const dish = Object.values(menu.items).find((i) => i.name === dishName);
  if (!dish) throw new Error(`no ${dishName} in the menu sent`);
  return (dish.optionGroupIds ?? []).map(
    (id) => menu.optionGroups?.[id]?.name ?? `?${id}`
  );
};

/**
 * Let nothing that was asked for earlier land during a step: a managed menu
 * with a send waiting (the takeover asks for one more of its own, which goes
 * MARKETPLACE_MENU_SEND_DELAY_MS later, two minutes by default) is sent now,
 * and this waits until the card says it is up to date. Answers how many
 * menus the store has got, for a step to count from.
 */
export async function settledMenuSends(
  token: string,
  restaurantId: string,
  connectionId: string
): Promise<number> {
  const state = async () =>
    (await uberConnectionOf(token, restaurantId))?.menu?.sync?.state;
  if ((await state()) !== "UP_TO_DATE") {
    const now = await sendMenuNowRaw(token, connectionId);
    expect(now.status, JSON.stringify(now.data)).toBe(200);
  }
  await expect
    .poll(state, {
      message: "a send is still waiting or on its way",
      timeout: 60_000,
      intervals: [1_000],
    })
    .toBe("UP_TO_DATE");
  return (await menusSentTo(restaurantId)).length;
}

/**
 * The menu the store gets after an edit of a menu RestauNax manages. The edit
 * must ask for a send (the card's state WAITING, or already on its way or
 * there): it goes out MARKETPLACE_MENU_SEND_DELAY_MS later, two minutes by
 * default, so instead of waiting Send now sends it at once. Answers the newest
 * menu the store got.
 *
 * One press is enough. An edit's save announces its change more than once
 * (the item, then its allergens), a moment apart, and none of them may put a
 * Send now off (RestauNax 1e2211643; before it, one landing just after the
 * press moved the send two minutes out). So when the card says WAITING with
 * `sendsAt` well in the future and no menu has come since the press, this
 * fails at once with the card's state, instead of pressing again.
 *
 * Not a failure: a change that lands while the send Send now asked for is
 * running waits its own two minutes, and the card shows exactly that. But that
 * send's menu has already reached the store by then, and the store is read
 * AFTER the card on every look, so a menu that came counts first.
 */
export async function menuSentAfterEdit(
  token: string,
  restaurantId: string,
  connectionId: string,
  sentBefore: number
): Promise<SentMenu> {
  await expect
    .poll(
      async () => {
        if ((await menusSentTo(restaurantId)).length > sentBefore)
          return "SENT";
        return (await uberConnectionOf(token, restaurantId))?.menu?.sync?.state;
      },
      { message: "the edit asked for no send", timeout: 20_000 }
    )
    .toMatch(/^(SENT|WAITING|SENDING|AWAITING_MARKETPLACE)$/);
  const press = await sendMenuNowRaw(token, connectionId);
  expect(press.status, JSON.stringify(press.data)).toBe(200);
  const deadline = Date.now() + 60_000;
  let sync: MenuView["sync"] | undefined;
  for (;;) {
    // The card first, then the store: see above.
    sync = (await uberConnectionOf(token, restaurantId))?.menu?.sync;
    const sent = await menusSentTo(restaurantId);
    if (sent.length > sentBefore) return sent.at(-1)!;
    const isPutOff =
      sync?.state === "WAITING" &&
      !!sync.sendsAt &&
      Date.parse(sync.sendsAt) > Date.now() + 5_000;
    if (isPutOff || Date.now() > deadline) {
      throw new Error(
        `${isPutOff ? "Send now was put off: the card says the send is due later" : "nothing was sent within 60 s of Send now"}. ` +
          `Send now answered ${JSON.stringify(press.data)}; the menu's state now: ${JSON.stringify(sync)}`
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}

/**
 * Put the fixture's menu on the restaurant's fake store and answer the
 * connection's id, from any state a run may have left behind: a menu
 * RestauNax manages is let go first (a fixture call does not undo a
 * takeover), and a review still open is cancelled. So a run that died half
 * way never blocks the next one.
 */
export async function freshMarketplaceMenu(
  token: string,
  restaurantId: string,
  variant: "default" | "empty" = "default"
): Promise<string> {
  const before = await uberConnectionOf(token, restaurantId);
  if (before) {
    if (before.menu?.managed || before.menu?.canStopManaging) {
      const res = await stopManagingRaw(token, before.id);
      if (res.status !== 200)
        throw new Error(
          `stop-managing → ${res.status}: ${JSON.stringify(res.data)}`
        );
    }
    const open = await getTakeoverRaw(token, before.id);
    const status = open.data?.takeover?.status;
    if (status === "DRAFT" || status === "REFUSED")
      await cancelTakeoverRaw(token, before.id);
  }
  return (
    await e2e<{ connectionId: string }>("marketplace-menu-fixture", {
      restaurantId,
      variant,
    })
  ).connectionId;
}

/** Wait while a send is on its way; answers the takeover as it ends. Polled
 *  with expect.poll (no sleep of our own); still SENDING after `timeoutMs`
 *  fails there. */
export async function takeoverOutcome(
  token: string,
  connectionId: string,
  timeoutMs = 60_000
): Promise<Takeover | null> {
  let takeover: Takeover | null = null;
  await expect
    .poll(
      async () => {
        const res = await getTakeoverRaw(token, connectionId);
        takeover = res.data?.takeover ?? null;
        return takeover?.status;
      },
      { message: "the takeover is still being sent", timeout: timeoutMs }
    )
    .not.toBe("SENDING");
  return takeover;
}

/**
 * Leave nothing running: let the menu go (so no send is queued for a
 * restaurant about to be removed), then disconnect. Never throws.
 */
export async function leaveMarketplace(
  token: string,
  restaurantId: string
): Promise<void> {
  const c = await uberConnectionOf(token, restaurantId).catch(() => null);
  if (!c) return;
  if (c.menu?.managed || c.menu?.canStopManaging)
    await stopManagingRaw(token, c.id).catch(() => undefined);
  await apiRequestRaw(
    "DELETE",
    `/api/marketplace/connections/${c.id}`,
    undefined,
    token
  ).catch(() => undefined);
}

export type { RawResponse };
