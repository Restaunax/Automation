# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: customer-lima/10-menu-and-cart.spec.ts >> Lima — menu and cart >> TC-L32: adding an item and proceeding reaches checkout @smoke
- Location: tests/customer-lima/10-menu-and-cart.spec.ts:48:7

# Error details

```
TimeoutError: locator.click: Timeout 15000ms exceeded.
Call log:
  - waiting for getByTestId('menu-item-card').filter({ hasText: 'Automation Burger' }).or(getByRole('heading', { name: 'Automation Burger', exact: true })).first()

```

# Page snapshot

```yaml
- generic [ref=e3]:
  - banner [ref=e4]:
    - generic [ref=e6]:
      - img "Boithok Khana Kitchen -" [ref=e8] [cursor=pointer]
      - generic [ref=e10]:
        - link "Home" [ref=e11] [cursor=pointer]:
          - /url: /boithok-khana-kitchen
        - link "Menu" [ref=e12] [cursor=pointer]:
          - /url: /boithok-khana-kitchen/menu
        - link "Careers" [ref=e13] [cursor=pointer]:
          - /url: /boithok-khana-kitchen/careers
      - button "Login" [ref=e16] [cursor=pointer]:
        - img [ref=e18]
        - text: Login
      - button "shopping cart with 0 items" [ref=e20] [cursor=pointer]:
        - generic [ref=e21]:
          - img [ref=e22]
          - generic: "0"
  - main [ref=e24]:
    - generic [ref=e25]:
      - generic [ref=e26]:
        - generic [ref=e27]:
          - img [ref=e28]
          - heading "Today's Deals" [level=5] [ref=e30]
        - generic [ref=e31]:
          - generic [ref=e33] [cursor=pointer]:
            - img "Buy any Burgers & Sandwiches, get a second one free" [ref=e34]
            - generic [ref=e36]:
              - img [ref=e37]
              - generic [ref=e39]: Buy 1, get 1 free
            - generic [ref=e40]:
              - heading "Buy any Burgers & Sandwiches, get a second one free" [level=3] [ref=e41]
              - generic [ref=e42]:
                - generic [ref=e43]: "Includes:"
                - generic [ref=e44]:
                  - generic [ref=e46]: 1x Any Burgers & Sandwiches
                  - generic [ref=e48]: 1x Any Burgers & Sandwiches
              - generic [ref=e49]:
                - img [ref=e50]
                - generic [ref=e53]: From Nov 29
              - generic [ref=e54]:
                - heading "From $13.44" [level=5] [ref=e56]
                - button "View Deal" [ref=e57]
          - generic [ref=e59] [cursor=pointer]:
            - img "Solo Delight Combo" [ref=e60]
            - generic [ref=e62]:
              - img [ref=e63]
              - generic [ref=e65]: Save 0%
            - generic [ref=e66]:
              - heading "Solo Delight Combo" [level=3] [ref=e67]
              - paragraph [ref=e68]: A perfect meal just for you!
              - generic [ref=e69]:
                - generic [ref=e70]: "Includes:"
                - generic [ref=e71]:
                  - generic [ref=e73]: 1x One of 2 items
                  - generic [ref=e75]: 1x Loaded Fries
              - generic [ref=e76]:
                - generic [ref=e77]:
                  - generic [ref=e78]: $14.46
                  - heading "$17.58" [level=5] [ref=e79]
                - button "View Deal" [ref=e80]
          - generic [ref=e82] [cursor=pointer]:
            - generic [ref=e84]:
              - img [ref=e85]
              - generic [ref=e87]: Save 15%
            - generic [ref=e88]:
              - heading "Family Feast Special" [level=3] [ref=e89]
              - paragraph [ref=e90]: A hearty meal for the whole family to enjoy!
              - generic [ref=e91]:
                - generic [ref=e92]: "Includes:"
                - generic [ref=e93]:
                  - generic [ref=e95]: 1x Chicken Wings
                  - generic [ref=e97]: 1x Build Your Burger
                  - generic [ref=e99]: 1x Build Your Burger
                  - generic [ref=e101]: +1 more
              - generic [ref=e102]:
                - generic [ref=e103]:
                  - generic [ref=e104]: $61.02
                  - heading "$51.87" [level=5] [ref=e105]
                - button "View Deal" [ref=e106]
      - generic [ref=e108]:
        - generic:
          - img
        - tablist "scrollable force tabs example" [ref=e111]:
          - tab "Appetizers" [selected] [ref=e112] [cursor=pointer]
          - tab "Entrees" [ref=e113] [cursor=pointer]
          - tab "Burgers & Sandwiches" [ref=e114] [cursor=pointer]
          - tab "Sides" [ref=e115] [cursor=pointer]
          - tab "Desserts" [ref=e116] [cursor=pointer]
          - tab "ZZ Move Probe Source" [ref=e117] [cursor=pointer]
          - tab "ZZ Copy Probe NEW" [ref=e118] [cursor=pointer]
          - tab "ZZ Move Probe Target" [ref=e119] [cursor=pointer]
          - tab "ZZ Copy Probe Src" [ref=e120] [cursor=pointer]
          - tab "ZZ Probe Img" [ref=e121] [cursor=pointer]
          - tab "ZZ Probe Img" [ref=e122] [cursor=pointer]
          - tab "Automation Lima Deals e48b9d98" [ref=e123] [cursor=pointer]
          - tab "Automation Lima Deals c8c185dc" [ref=e124] [cursor=pointer]
          - tab "Automation Deals Storefront 7bb3eb58" [ref=e125] [cursor=pointer]
          - tab "Automation Deals Storefront 5e983483" [ref=e126] [cursor=pointer]
          - tab "Automation Deals Storefront 00aafcc5" [ref=e127] [cursor=pointer]
          - tab "Test Starters 091c40df" [ref=e128] [cursor=pointer]
        - img [ref=e131] [cursor=pointer]
      - generic [ref=e133]:
        - heading "Appetizers" [level=1] [ref=e134]
        - separator [ref=e135]
        - generic [ref=e138] [cursor=pointer]:
          - generic [ref=e139]:
            - img "Chicken Wings" [ref=e140]
            - generic [ref=e142]: $15.51
          - generic [ref=e143]:
            - heading "Chicken Wings" [level=3] [ref=e144]
            - paragraph [ref=e145]: Crispy chicken wings tossed in your favorite sauce
      - generic [ref=e146]:
        - heading "Entrees" [level=1] [ref=e147]
        - separator [ref=e148]
        - generic [ref=e149]:
          - generic [ref=e151] [cursor=pointer]:
            - generic [ref=e152]:
              - img "Loaded Mac & Cheese" [ref=e153]
              - generic [ref=e155]: $11.37
            - generic [ref=e156]:
              - heading "Loaded Mac & Cheese" [level=3] [ref=e157]
              - paragraph [ref=e158]: Creamy, cheesy macaroni with your choice of mix-ins
          - generic [ref=e160] [cursor=pointer]:
            - generic [ref=e161]:
              - img "Fish & Chips" [ref=e162]
              - generic [ref=e164]: $16.55
            - generic [ref=e165]:
              - heading "Fish & Chips" [level=3] [ref=e166]
              - paragraph [ref=e167]: Beer-battered cod with crispy fries and tartar sauce
      - generic [ref=e168]:
        - heading "Burgers & Sandwiches" [level=1] [ref=e169]
        - separator [ref=e170]
        - generic [ref=e171]:
          - generic [ref=e173] [cursor=pointer]:
            - generic [ref=e174]:
              - img "Build Your Burger" [ref=e175]
              - generic [ref=e177]: $14.48
            - generic [ref=e178]:
              - heading "Build Your Burger" [level=3] [ref=e179]
              - paragraph [ref=e180]: Start with our 1/3 lb Angus beef patty and customize every detail
          - generic [ref=e182] [cursor=pointer]:
            - generic [ref=e183]:
              - img "Philly Cheesesteak" [ref=e184]
              - generic [ref=e186]: $13.44
            - generic [ref=e187]:
              - heading "Philly Cheesesteak" [level=3] [ref=e188]
              - paragraph [ref=e189]: Thinly sliced steak with melted cheese on a hoagie roll
          - generic [ref=e191] [cursor=pointer]:
            - generic [ref=e192]:
              - img "Triple Decker Club" [ref=e193]
              - generic [ref=e195]: $14.48
            - generic [ref=e196]:
              - heading "Triple Decker Club" [level=3] [ref=e197]
              - paragraph [ref=e198]: Classic club sandwich with turkey, bacon, and all the fixings
      - generic [ref=e199]:
        - heading "Sides" [level=1] [ref=e200]
        - separator [ref=e201]
        - generic [ref=e204] [cursor=pointer]:
          - generic [ref=e205]:
            - img "Loaded Fries" [ref=e206]
            - generic [ref=e208]: $7.23
          - generic [ref=e209]:
            - heading "Loaded Fries" [level=3] [ref=e210]
            - paragraph [ref=e211]: Crispy golden fries with your choice of toppings
      - generic [ref=e212]:
        - heading "Desserts" [level=1] [ref=e213]
        - separator [ref=e214]
        - generic [ref=e217] [cursor=pointer]:
          - generic [ref=e218]:
            - img "Build Your Sundae" [ref=e219]
            - generic [ref=e221]: $8.27
          - generic [ref=e222]:
            - heading "Build Your Sundae" [level=3] [ref=e223]
            - paragraph [ref=e224]: Premium ice cream with your choice of toppings and sauces
      - generic [ref=e225]:
        - heading "ZZ Move Probe Source" [level=1] [ref=e226]
        - separator [ref=e227]
      - generic [ref=e229]:
        - heading "ZZ Copy Probe NEW" [level=1] [ref=e230]
        - separator [ref=e231]
      - generic [ref=e233]:
        - heading "ZZ Move Probe Target" [level=1] [ref=e234]
        - separator [ref=e235]
      - generic [ref=e237]:
        - heading "ZZ Copy Probe Src" [level=1] [ref=e238]
        - separator [ref=e239]
      - generic [ref=e241]:
        - heading "ZZ Probe Img" [level=1] [ref=e242]
        - separator [ref=e243]
        - generic [ref=e246] [cursor=pointer]:
          - generic [ref=e247]:
            - img "ZZ Probe Img Item" [ref=e248]
            - generic [ref=e250]: $3.00
          - generic [ref=e251]:
            - heading "ZZ Probe Img Item" [level=3] [ref=e252]
            - paragraph
      - generic [ref=e253]:
        - heading "ZZ Probe Img" [level=1] [ref=e254]
        - separator [ref=e255]
        - generic [ref=e258] [cursor=pointer]:
          - generic [ref=e259]:
            - img "ZZ Probe Img Item" [ref=e260]
            - generic [ref=e262]: $3.00
          - generic [ref=e263]:
            - heading "ZZ Probe Img Item" [level=3] [ref=e264]
            - paragraph
      - generic [ref=e265]:
        - heading "Automation Lima Deals e48b9d98" [level=1] [ref=e266]
        - separator [ref=e267]
        - generic [ref=e268]:
          - generic [ref=e270] [cursor=pointer]:
            - generic [ref=e271]:
              - img "Lima Wrap e48b9d98" [ref=e272]
              - generic [ref=e274]: $9.00
            - generic [ref=e275]:
              - heading "Lima Wrap e48b9d98" [level=3] [ref=e276]
              - paragraph [ref=e277]: lima deal wrap
          - generic [ref=e279] [cursor=pointer]:
            - generic [ref=e280]:
              - img "Lima Soup e48b9d98" [ref=e281]
              - generic [ref=e283]: $5.00
            - generic [ref=e284]:
              - heading "Lima Soup e48b9d98" [level=3] [ref=e285]
              - paragraph [ref=e286]: lima deal soup
          - generic [ref=e288] [cursor=pointer]:
            - generic [ref=e289]:
              - img [ref=e291]
              - generic [ref=e294]: $10.00
            - generic [ref=e295]:
              - heading "Lima Units Burger e48b9d98" [level=3] [ref=e296]
              - paragraph [ref=e297]: "spec 13 unit rows: optional extra"
          - generic [ref=e299] [cursor=pointer]:
            - generic [ref=e300]:
              - img "Lima Units Melt e48b9d98" [ref=e301]
              - generic [ref=e303]: $8.00
            - generic [ref=e304]:
              - heading "Lima Units Melt e48b9d98" [level=3] [ref=e305]
              - paragraph [ref=e306]: "spec 13 unit rows: required option"
      - generic [ref=e307]:
        - heading "Automation Lima Deals c8c185dc" [level=1] [ref=e308]
        - separator [ref=e309]
        - generic [ref=e310]:
          - generic [ref=e312] [cursor=pointer]:
            - generic [ref=e313]:
              - img [ref=e315]
              - generic [ref=e318]: $9.00
            - generic [ref=e319]:
              - heading "Lima Wrap c8c185dc" [level=3] [ref=e320]
              - paragraph [ref=e321]: lima deal wrap
          - generic [ref=e323] [cursor=pointer]:
            - generic [ref=e324]:
              - img "Lima Soup c8c185dc" [ref=e325]
              - generic [ref=e327]: $5.00
            - generic [ref=e328]:
              - heading "Lima Soup c8c185dc" [level=3] [ref=e329]
              - paragraph [ref=e330]: lima deal soup
          - generic [ref=e332] [cursor=pointer]:
            - generic [ref=e333]:
              - img [ref=e335]
              - generic [ref=e338]: $10.00
            - generic [ref=e339]:
              - heading "Lima Units Burger c8c185dc" [level=3] [ref=e340]
              - paragraph [ref=e341]: "spec 13 unit rows: optional extra"
          - generic [ref=e343] [cursor=pointer]:
            - generic [ref=e344]:
              - img "Lima Units Melt c8c185dc" [ref=e345]
              - generic [ref=e347]: $8.00
            - generic [ref=e348]:
              - heading "Lima Units Melt c8c185dc" [level=3] [ref=e349]
              - paragraph [ref=e350]: "spec 13 unit rows: required option"
      - generic [ref=e351]:
        - heading "Automation Deals Storefront 7bb3eb58" [level=1] [ref=e352]
        - separator [ref=e353]
        - generic [ref=e354]:
          - generic [ref=e356] [cursor=pointer]:
            - generic [ref=e357]:
              - img "Handoff Burger 7bb3eb58" [ref=e358]
              - generic [ref=e360]: $10.00
            - generic [ref=e361]:
              - heading "Handoff Burger 7bb3eb58" [level=3] [ref=e362]
              - paragraph [ref=e363]: deal hand-off burger
          - generic [ref=e365] [cursor=pointer]:
            - generic [ref=e366]:
              - img [ref=e368]
              - generic [ref=e371]: $6.50
            - generic [ref=e372]:
              - heading "Handoff Fries 7bb3eb58" [level=3] [ref=e373]
              - paragraph [ref=e374]: deal hand-off fries
          - generic [ref=e376] [cursor=pointer]:
            - generic [ref=e377]:
              - img [ref=e379]
              - generic [ref=e382]: $12.00
            - generic [ref=e383]:
              - heading "Handoff Pizza 7bb3eb58" [level=3] [ref=e384]
              - paragraph [ref=e385]: deal hand-off pizza
      - generic [ref=e386]:
        - heading "Automation Deals Storefront 5e983483" [level=1] [ref=e387]
        - separator [ref=e388]
        - generic [ref=e389]:
          - generic [ref=e391] [cursor=pointer]:
            - generic [ref=e392]:
              - img "Handoff Burger 5e983483" [ref=e393]
              - generic [ref=e395]: $10.00
            - generic [ref=e396]:
              - heading "Handoff Burger 5e983483" [level=3] [ref=e397]
              - paragraph [ref=e398]: deal hand-off burger
          - generic [ref=e400] [cursor=pointer]:
            - generic [ref=e401]:
              - img [ref=e403]
              - generic [ref=e406]: $6.50
            - generic [ref=e407]:
              - heading "Handoff Fries 5e983483" [level=3] [ref=e408]
              - paragraph [ref=e409]: deal hand-off fries
          - generic [ref=e411] [cursor=pointer]:
            - generic [ref=e412]:
              - img [ref=e414]
              - generic [ref=e417]: $12.00
            - generic [ref=e418]:
              - heading "Handoff Pizza 5e983483" [level=3] [ref=e419]
              - paragraph [ref=e420]: deal hand-off pizza
          - generic [ref=e422] [cursor=pointer]:
            - generic [ref=e423]:
              - img "Units Burger 5e983483" [ref=e424]
              - generic [ref=e426]: $10.00
            - generic [ref=e427]:
              - heading "Units Burger 5e983483" [level=3] [ref=e428]
              - paragraph [ref=e429]: "spec 13 unit rows: optional extra"
          - generic [ref=e431] [cursor=pointer]:
            - generic [ref=e432]:
              - img "Units Melt 5e983483" [ref=e433]
              - generic [ref=e435]: $8.00
            - generic [ref=e436]:
              - heading "Units Melt 5e983483" [level=3] [ref=e437]
              - paragraph [ref=e438]: "spec 13 unit rows: required option"
      - generic [ref=e439]:
        - heading "Automation Deals Storefront 00aafcc5" [level=1] [ref=e440]
        - separator [ref=e441]
        - generic [ref=e442]:
          - generic [ref=e444] [cursor=pointer]:
            - generic [ref=e445]:
              - img "Handoff Burger 00aafcc5" [ref=e446]
              - generic [ref=e448]: $10.00
            - generic [ref=e449]:
              - heading "Handoff Burger 00aafcc5" [level=3] [ref=e450]
              - paragraph [ref=e451]: deal hand-off burger
          - generic [ref=e453] [cursor=pointer]:
            - generic [ref=e454]:
              - img "Handoff Fries 00aafcc5" [ref=e455]
              - generic [ref=e457]: $6.50
            - generic [ref=e458]:
              - heading "Handoff Fries 00aafcc5" [level=3] [ref=e459]
              - paragraph [ref=e460]: deal hand-off fries
          - generic [ref=e462] [cursor=pointer]:
            - generic [ref=e463]:
              - img [ref=e465]
              - generic [ref=e468]: $12.00
            - generic [ref=e469]:
              - heading "Handoff Pizza 00aafcc5" [level=3] [ref=e470]
              - paragraph [ref=e471]: deal hand-off pizza
      - generic [ref=e472]:
        - heading "Test Starters 091c40df" [level=1] [ref=e473]
        - separator [ref=e474]
        - generic [ref=e477] [cursor=pointer]:
          - generic [ref=e478]:
            - img "Automation Bruschetta 091c40df Edited" [ref=e479]
            - generic [ref=e481]: $12.99
          - generic [ref=e482]:
            - heading "Automation Bruschetta 091c40df Edited" [level=3] [ref=e483]
            - paragraph [ref=e484]: Test item created by Playwright automation
  - contentinfo [ref=e485]:
    - paragraph [ref=e486]: Boithok Khana Kitchen -
    - generic [ref=e487]:
      - generic [ref=e488]:
        - paragraph [ref=e489]: Powered by
        - link "RestauNax RestauNax" [ref=e490] [cursor=pointer]:
          - /url: https://www.restaunax.com
          - img "RestauNax" [ref=e491]
          - paragraph [ref=e492]: RestauNax
      - paragraph [ref=e493]: "|"
      - generic [ref=e494]:
        - link "Terms" [ref=e495] [cursor=pointer]:
          - /url: https://www.restaunax.com/website-terms
        - paragraph [ref=e496]: "|"
        - link "Privacy" [ref=e497] [cursor=pointer]:
          - /url: https://www.restaunax.com/privacy-policy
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