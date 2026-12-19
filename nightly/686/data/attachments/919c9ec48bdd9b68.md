# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: customer-lima/16-3ds-bank-check.spec.ts >> Lima — 3D Secure bank check @3ds >> TC-L76: 3DS failed through a full-page redirect — back on checkout with the error, nothing charged
- Location: tests/customer-lima/16-3ds-bank-check.spec.ts:397:7

# Error details

```
TimeoutError: locator.click: Timeout 15000ms exceeded.
Call log:
  - waiting for getByTestId('menu-item-card').filter({ hasText: 'Automation Burger' }).or(getByRole('heading', { name: 'Automation Burger', exact: true })).first()

```

# Test source

```ts
  1   | import { type Page, expect } from "@playwright/test";
  2   | 
  3   | import { LIMA_ORDERING_URL } from "../../utils/testData";
  4   | 
  5   | /**
  6   |  * Template Lima — the embedded-ordering storefront.
  7   |  *
  8   |  * Deliberately a SEPARATE page object from pages/customer/* rather than a
  9   |  * shared one. Wind is Next + Tailwind, Lima is MUI: the DOM, roles and labels
  10  |  * genuinely differ, and forcing one locator set across two UI frameworks is how
  11  |  * suites become brittle. What should be shared is the journey and the
  12  |  * assertions, and that is worth extracting only once both suites exist and the
  13  |  * real commonality is visible.
  14  |  *
  15  |  * Locator strategy matches the repo convention (TEST_PLAN → "Locator
  16  |  * strategy"): testid first with a role/text fallback via .or(), so a spec keeps
  17  |  * passing against a QA deployment that predates the testids.
  18  |  */
  19  | export const createLimaStorefrontPage = (page: Page) => {
  20  |   /** The tenant's storefront root: <ordering host>/<slug>. */
  21  |   const tenantRoot = (slug: string): string => `${LIMA_ORDERING_URL}/${slug}`;
  22  | 
  23  |   const gotoMenu = async (slug: string, query = "") => {
  24  |     await page.goto(`${tenantRoot(slug)}/menu${query}`, {
  25  |       waitUntil: "domcontentloaded",
  26  |     });
  27  |   };
  28  | 
  29  |   const gotoRoot = async (slug: string, query = "") => {
  30  |     await page.goto(`${tenantRoot(slug)}${query}`, {
  31  |       waitUntil: "domcontentloaded",
  32  |     });
  33  |   };
  34  | 
  35  |   const menuItemCard = (name: string) =>
  36  |     page
  37  |       .getByTestId("menu-item-card")
  38  |       .filter({ hasText: name })
  39  |       .or(page.getByRole("heading", { name, exact: true }))
  40  |       .first();
  41  | 
  42  |   /**
  43  |    * One menu card, strictly by its h3 name (Item.tsx: data-testid
  44  |    * "menu-item-card"). Unlike menuItemCard there is no heading fallback, so
  45  |    * the sale price / label locators below stay inside the card.
  46  |    */
  47  |   const itemCard = (name: string) =>
  48  |     page
  49  |       .getByTestId("menu-item-card")
  50  |       .filter({ has: page.getByRole("heading", { name, exact: true }) });
  51  | 
  52  |   /** Struck regular price on a card — rendered only while a sale applies. */
  53  |   const cardRegularPrice = (name: string) =>
  54  |     itemCard(name).getByTestId("menu-item-regular-price");
  55  | 
  56  |   /** The sale's label under the card name — rendered only with a sale. */
  57  |   const cardSaleLabel = (name: string) =>
  58  |     itemCard(name).getByTestId("menu-item-sale-label");
  59  | 
  60  |   /**
  61  |    * "<deal name> added to your cart" after the builder's Keep shopping
  62  |    * (DashboardRoutes Snackbar Alert; auto-hides after 3 s).
  63  |    */
  64  |   const dealAddedConfirmation = () =>
  65  |     page.getByTestId("deal-added-confirmation");
  66  | 
  67  |   /** Promo-link feedback Snackbar ("Code X added — …" or the refusal). */
  68  |   const promoLinkFeedback = () =>
  69  |     page.getByRole("alert").filter({ hasText: /^Code .+ added/ });
  70  | 
  71  |   /**
  72  |    * A modifier choice in the open item modal (ModifierGroups: MUI Radio for a
  73  |    * single-pick group, Checkbox otherwise, labelled by a FormControlLabel
  74  |    * that starts with the modifier name).
  75  |    */
  76  |   const modifierOption = (name: string) => {
  77  |     const label = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
  78  |     return page
  79  |       .getByRole("dialog")
  80  |       .getByRole("radio", { name: label })
  81  |       .or(page.getByRole("dialog").getByRole("checkbox", { name: label }))
  82  |       .first();
  83  |   };
  84  | 
  85  |   const addToCartButton = () =>
  86  |     page
  87  |       .getByTestId("add-to-cart")
  88  |       .or(page.getByRole("button", { name: /add to cart/i }))
  89  |       .first();
  90  | 
> 91  |   const openItemModal = (itemName: string) => menuItemCard(itemName).click();
      |                                                                      ^ TimeoutError: locator.click: Timeout 15000ms exceeded.
  92  | 
  93  |   /**
  94  |    * The nav cart control. Its accessible name carries the live count
  95  |    * ("shopping cart with 1 items"), so match the stable prefix only. Clicking
  96  |    * it is a real in-app (router) navigation to <slug>/cart.
  97  |    */
  98  |   const cartButton = () =>
  99  |     page.getByRole("button", { name: /^shopping cart/i }).first();
  100 | 
  101 |   /** A top-nav link (Home / Menu / Gift Cards / Careers) by its visible name. */
  102 |   const navLink = (name: string) =>
  103 |     page.getByRole("banner").getByRole("link", { name, exact: true });
  104 | 
  105 |   const clickAddToCart = () => addToCartButton().click();
  106 | 
  107 |   /**
  108 |    * The cart's item count. Lima renders it as a badge on the nav cart control;
  109 |    * fall back to counting rows on the cart page itself.
  110 |    */
  111 |   const cartBadgeCount = async (): Promise<number> => {
  112 |     const badge = page.locator('[class*="MuiBadge-badge"]').first();
  113 |     if ((await badge.count()) > 0) {
  114 |       const text = (await badge.innerText().catch(() => "")).trim();
  115 |       const parsed = parseInt(text, 10);
  116 |       if (!Number.isNaN(parsed)) return parsed;
  117 |     }
  118 |     return 0;
  119 |   };
  120 | 
  121 |   const assertOnMenu = () =>
  122 |     expect(page).toHaveURL(/\/menu/, { timeout: 15_000 });
  123 | 
  124 |   /** The location picker gate a chain-addressed visit lands on. */
  125 |   const locationPicker = () =>
  126 |     page
  127 |       .getByTestId("location-picker")
  128 |       .or(
  129 |         page.getByRole("heading", {
  130 |           name: /choose.*location|select.*location/i,
  131 |         })
  132 |       )
  133 |       .first();
  134 | 
  135 |   /**
  136 |    * On a chain's picker (LocationPicker → LocationCard), "Order here" on the
  137 |    * card of the location with this name.
  138 |    */
  139 |   const pickLocation = async (locationName: string) => {
  140 |     await expect(locationPicker()).toBeVisible({ timeout: 30_000 });
  141 |     await page
  142 |       .locator(".MuiCard-root")
  143 |       .filter({ hasText: locationName })
  144 |       .getByRole("button", { name: "Order here", exact: true })
  145 |       .click();
  146 |   };
  147 | 
  148 |   /**
  149 |    * Every request this page makes that carried an Authorization header.
  150 |    * The real proof of tenant isolation — UI state alone is too weak, because a
  151 |    * token can be attached to API calls while the UI still looks logged out.
  152 |    */
  153 |   const trackAuthorizedRequests = (): string[] => {
  154 |     const seen: string[] = [];
  155 |     page.on("request", (req) => {
  156 |       const auth = req.headers()["authorization"];
  157 |       if (auth) seen.push(`${req.method()} ${req.url()} :: ${auth}`);
  158 |     });
  159 |     return seen;
  160 |   };
  161 | 
  162 |   /** All rx:-prefixed storage keys, for asserting namespacing actually happened. */
  163 |   const readStorageKeys = async (): Promise<{
  164 |     local: string[];
  165 |     session: string[];
  166 |   }> =>
  167 |     page.evaluate(() => ({
  168 |       local: Object.keys(window.localStorage),
  169 |       session: Object.keys(window.sessionStorage),
  170 |     }));
  171 | 
  172 |   const documentTitle = () => page.title();
  173 | 
  174 |   const metaRobots = () =>
  175 |     page
  176 |       .locator('meta[name="robots"]')
  177 |       .first()
  178 |       .getAttribute("content")
  179 |       .catch(() => null);
  180 | 
  181 |   return {
  182 |     tenantRoot,
  183 |     gotoMenu,
  184 |     gotoRoot,
  185 |     menuItemCard,
  186 |     itemCard,
  187 |     cardRegularPrice,
  188 |     cardSaleLabel,
  189 |     dealAddedConfirmation,
  190 |     promoLinkFeedback,
  191 |     modifierOption,
```