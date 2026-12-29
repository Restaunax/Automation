/**
 * api-business-card-custom.spec.ts — a business card in the owner's own
 * colours, and one our designer makes (TC-2544..2547, `@business-card-custom`).
 *
 * RestauNax docs/features/RESTAURANT_BUSINESS_CARDS.md §5 "Custom design":
 * the owner likes none of the designs and describes a card. It is ordered
 * like any other; HQ sends a proof, the owner asks for changes until it is
 * right, and only then does HQ price the design. Nothing is charged before
 * the owner has approved the DESIGN and then the PRICE.
 *
 * No browser and no Stripe: the file stops at the price waiting for the
 * owner. Its own always-fresh tenant with SUPPLY_SHOP. Deploy-gated on
 * `businessCardCustom` (utils/releaseGate.ts).
 */
import * as allure from "allure-js-commons";

import { test, expect } from "../../../fixtures/base";
import {
  apiLogin,
  approveSupplyProofOwnerRaw,
  createSecondOwner,
  deleteFeatureOverrideAdminRaw,
  deleteTestRestaurant,
  getSupplyCatalogOwnerRaw,
  getSupplyProofOwnerRaw,
  listSupplyOrdersOwnerRaw,
  requestSupplyRevisionsOwnerRaw,
  sendSupplyProofRaw,
  setFeatureOverrideAdminRaw,
  uploadSupplyArtworkRaw,
  type SupplyOrder,
} from "../../../utils/apiHelper";
import { businessCardPdf } from "../../../utils/pdfFixture";
import {
  addBusinessCardToCartRaw,
  getBusinessCardSetupRaw,
  requestCustomBusinessCardRaw,
} from "../../../utils/printBuildersApi";
import {
  probeBusinessCardCustom,
  requireRelease,
} from "../../../utils/releaseGate";
import {
  checkoutSupplyCartRaw,
  deleteSupplyCartItemRaw,
  ensureSupplyProductLaunched,
  finaliseSupplyLinesRaw,
  getFinaliseDraftRaw,
  type FinaliseBody,
} from "../../../utils/supplyShopCartApi";
import { generateRunId } from "../../../utils/testData";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

const QUANTITY = 250;
const UNIT_PRICE = 0.1;
const DESIGN_FEE = 75;
const SHIPPING = 7;

const show = (v: unknown) => JSON.stringify(v).slice(0, 600);

test.describe("Business cards: own colours and a custom design @business-card-custom", () => {
  // TC-2546 and TC-2547 carry on with one order.
  test.describe.configure({ mode: "serial" });
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env (the file mints its own throwaway tenant)"
  );

  let adminToken = "";
  let ownerEmail = "";
  let ownerPassword = "";
  let restaurantId = "";
  let variantId = "";
  let deployed = false;
  let orderId = "";

  /** Raw owner tokens have no refresh path: log in again per test. */
  const ownerToken = async () =>
    (await apiLogin(ownerEmail, ownerPassword)).accessToken;

  const order = async (owner: string): Promise<SupplyOrder> => {
    const res = await listSupplyOrdersOwnerRaw(owner, restaurantId);
    expect(res.status, show(res.data)).toBe(200);
    const row = res.data.data.find((o) => o.id === orderId);
    expect(row, "the owner sees the custom card's order").toBeTruthy();
    return row!;
  };

  /** HQ uploads artwork and sends it to the owner. */
  const sendProof = async (): Promise<string> => {
    const upload = await uploadSupplyArtworkRaw(
      adminToken,
      orderId,
      businessCardPdf()
    );
    expect(upload.ok, show(upload.data)).toBe(true);
    const { versionId, preflight } = upload.data.data!;
    expect(preflight.sendable, show(preflight)).toBe(true);
    const sent = await sendSupplyProofRaw(adminToken, orderId, versionId);
    expect(sent.ok, show(sent.data)).toBe(true);
    return versionId;
  };

  /** What HQ's Finalise dialog sends: the cards plus the design's cost. */
  const priceBody = (pack: { key: string; route?: string }): FinaliseBody => ({
    lines: [
      {
        orderId,
        unitPrice: UNIT_PRICE,
        unitCost: 0.05,
        designFee: DESIGN_FEE,
      },
    ],
    packages: [
      {
        key: pack.key,
        orderIds: [orderId],
        routeId: pack.route,
        shippingCharged: SHIPPING,
        vendor: "AUTO Vendor",
        vendorShipping: 5,
        vendorTax: 0,
      },
    ],
  });

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    const tenant = await createSecondOwner(adminToken, `${generateRunId()}bc`, {
      alwaysFresh: true,
    });
    if (!tenant.restaurantId || !tenant.password) {
      throw new Error("[business-card] could not mint the throwaway tenant");
    }
    restaurantId = tenant.restaurantId;
    ownerEmail = tenant.email;
    ownerPassword = tenant.password;
    const grant = await setFeatureOverrideAdminRaw(
      adminToken,
      restaurantId,
      "SUPPLY_SHOP",
      true
    );
    if (!grant.ok) {
      throw new Error(
        `[business-card] could not grant SUPPLY_SHOP: ${show(grant.data)}`
      );
    }
    deployed = await probeBusinessCardCustom(tenant.accessToken, restaurantId);
    // Not deployed: nothing below runs, so launch nothing on QA either.
    if (!deployed) return;
    await ensureSupplyProductLaunched(adminToken, "business-card");
    const catalog = await getSupplyCatalogOwnerRaw(
      tenant.accessToken,
      restaurantId
    );
    variantId =
      catalog.data.data.find((p) => p.slug === "business-card")?.variants[0]
        ?.id ?? "";
    if (!variantId) throw new Error("[business-card] no variant to order");
  });

  test.afterAll(async () => {
    if (!adminToken || !restaurantId) return;
    await deleteFeatureOverrideAdminRaw(
      adminToken,
      restaurantId,
      "SUPPLY_SHOP"
    ).catch(() => {
      /* override may already be gone */
    });
    await deleteTestRestaurant(adminToken, restaurantId).catch(() => {
      /* archive is best-effort; globalTeardown sweeps the user */
    });
  });

  test.beforeEach(async () => {
    await allure.label("feature", "Supply shop");
    await allure.label("story", "Business cards");
    await allure.label("severity", "critical");
    requireRelease("businessCardCustom", deployed);
  });

  test("TC-2544: a card can be ordered in its own colours, and colours that would not print clearly are refused", async () => {
    await allure.description(
      "The builder's setup gives the restaurant's brand colours to start from. A card with a purple " +
        "main colour and a cyan second one goes into the cart. White, and a value that is not a colour, " +
        "are refused with a readable message and add nothing."
    );
    const owner = await ownerToken();
    const setup = await getBusinessCardSetupRaw(owner, restaurantId);
    expect(setup.status, show(setup.data)).toBe(200);
    const brand = setup.data.data.brandColors as { primary: string };
    expect(brand.primary).toMatch(/^#[0-9a-f]{6}$/i);

    const base = {
      variantId,
      quantity: QUANTITY,
      design: "logo",
      codes: "ORDER",
      who: "RESTAURANT" as const,
      contact: { phone: "(555) 201-0100" },
      offer: null,
    };
    const count = async () =>
      (await listSupplyOrdersOwnerRaw(owner, restaurantId)).data.data.length;
    const before = await count();
    for (const primary of ["#ffffff", "purple"]) {
      const refused = await addBusinessCardToCartRaw(owner, restaurantId, {
        ...base,
        colors: { primary },
      });
      expect(refused.status, show(refused.data)).toBe(400);
      expect(refused.data.errorCode).toBe("BUSINESS_CARD_INVALID_COLORS");
      expect(refused.data.message ?? "", "a sentence, not a key").toContain(
        " "
      );
    }
    expect(await count()).toBe(before);

    const added = await addBusinessCardToCartRaw(owner, restaurantId, {
      ...base,
      colors: { primary: "#6b21a8", secondary: "#0891b2" },
    });
    expect(added.status, show(added.data)).toBe(200);
    // Out of the cart again, so TC-2546 places only its own card.
    const removed = await deleteSupplyCartItemRaw(
      owner,
      restaurantId,
      added.data.data.orderId
    );
    expect(removed.ok, show(removed.data)).toBe(true);
  });

  test("TC-2545: a custom card needs a description of how it should look", async () => {
    await allure.description(
      "A request that says nothing about the look is refused with a readable message: the designer " +
        "cannot start from nothing."
    );
    const refused = await requestCustomBusinessCardRaw(
      await ownerToken(),
      restaurantId,
      { variantId, quantity: QUANTITY, look: "   " }
    );
    expect(refused.status, show(refused.data)).toBe(400);
    expect(refused.data.errorCode).toBe("BUSINESS_CARD_CUSTOM_DETAILS_NEEDED");
    expect(refused.data.message ?? "").toContain(" ");
  });

  test("TC-2546: a custom card is ordered, comes back as a proof, and is changed until the owner likes it", async () => {
    await allure.description(
      "The owner describes a card and places the order: it waits for our designer and costs nothing " +
        "yet. HQ sends a proof, the owner asks for a change, HQ sends a new one. HQ cannot price it " +
        "while the owner has not approved the design."
    );
    const owner = await ownerToken();
    const asked = await requestCustomBusinessCardRaw(owner, restaurantId, {
      variantId,
      quantity: QUANTITY,
      look: "Black card with a gold pizza slice in the corner",
      text: "Open late on weekends",
    });
    expect(asked.status, show(asked.data)).toBe(200);
    orderId = asked.data.data.orderId;

    const placed = await checkoutSupplyCartRaw(owner, restaurantId);
    expect(placed.ok, show(placed.data)).toBe(true);
    expect(placed.data.data.failed, show(placed.data)).toEqual([]);
    const waiting = await order(owner);
    expect(waiting.status).toBe("IN_DESIGN");
    expect(waiting.chargeId ?? null).toBeNull();

    const first = await sendProof();
    expect((await order(owner)).status).toBe("PROOF_READY");
    const change = await requestSupplyRevisionsOwnerRaw(
      owner,
      restaurantId,
      orderId,
      "Please make the slice bigger"
    );
    expect(change.ok, show(change.data)).toBe(true);
    expect((await order(owner)).status).toBe("IN_DESIGN");

    const second = await sendProof();
    expect(second).not.toBe(first);
    const proof = await getSupplyProofOwnerRaw(owner, restaurantId, orderId);
    expect(proof.data.data.versionId).toBe(second);

    // HQ's price dialog has nothing to open, and a direct request is refused.
    const draft = await getFinaliseDraftRaw(adminToken, { orderId });
    expect(draft.status, show(draft.data)).toBe(400);
    const early = await finaliseSupplyLinesRaw(
      adminToken,
      priceBody({ key: "early" })
    );
    expect(early.status, show(early.data)).toBe(409);
    expect(early.data.code).toBe("CUSTOM_DESIGN_NOT_APPROVED");
    expect((await order(owner)).chargeId ?? null).toBeNull();
  });

  test("TC-2547: after the design is approved, its price waits for the owner and nothing is charged", async () => {
    await allure.description(
      "The owner approves the design. HQ prices it: 250 cards at $0.10, $75 for the design, $7 " +
        "shipping. The $107 waits for the owner's approval; the order is not paid and not with a printer."
    );
    const owner = await ownerToken();
    const proof = await getSupplyProofOwnerRaw(owner, restaurantId, orderId);
    const approved = await approveSupplyProofOwnerRaw(
      owner,
      restaurantId,
      orderId,
      proof.data.data.versionId
    );
    expect(approved.ok, show(approved.data)).toBe(true);
    const ready = await order(owner);
    expect(ready.status).toBe("PLACED");
    expect(ready.chargeId ?? null, "approving the design pays nothing").toBe(
      null
    );

    const draft = await getFinaliseDraftRaw(adminToken, { orderId });
    expect(draft.status, show(draft.data)).toBe(200);
    const pack = draft.data.data.packages[0]!;
    expect(pack.lines[0]!.customDesign).toBe(true);
    expect(pack.lines[0]!.ownerApprovesPrice).toBe(true);

    const priced = await finaliseSupplyLinesRaw(adminToken, priceBody(pack));
    expect(priced.ok, show(priced.data)).toBe(true);
    expect(priced.data.data.state).toBe("AWAITING_APPROVAL");
    expect(priced.data.data.total).toBeCloseTo(
      QUANTITY * UNIT_PRICE + DESIGN_FEE + SHIPPING,
      2
    );

    const mine = await order(owner);
    expect(mine.chargeId).toBe(priced.data.data.chargeId);
    expect(mine.designFee).toBe(DESIGN_FEE);
    expect(mine.paidAt).toBeNull();
    expect(mine.status).not.toBe("IN_PRODUCTION");
  });
});
