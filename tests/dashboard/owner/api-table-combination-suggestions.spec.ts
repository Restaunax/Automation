/**
 * api-table-combination-suggestions.spec.ts — "Suggested from your floor
 * plan": the tables an owner could save as tables they push together
 * (RestauNax feat/big-party-tables,
 * docs/features/TABLE_RESERVATIONS.md). TC-2350..2352. No browser; the panel
 * is TC-2357 in 18-tables-floor.spec.ts.
 *
 * `GET /restaurant/:id/table-combinations/suggestions` →
 * `{ success, data: { suggestions: [{ name, tableIds, tableNames,
 * suggestedCapacity }], floorPlanReady } }`. A suggestion is a group of
 * touching tables (same section, placed on the floor, at most 60 units apart)
 * that is not saved yet; its name is "Tables A + B" ("Mesas A + B" in
 * Spanish, from Accept-Language). Fewer than two placed tables → no
 * suggestions and `floorPlanReady: false`. Add-on only: 403
 * RESERVATIONS_NOT_ENABLED without Reservations.
 *
 * Own throwaway tenant (always fresh): a section with three 4-tops in a row
 * (10 units apart), a far 4-top in the same section and an unplaced one.
 *
 * Deploy gate: `RELEASED_ON_QA.bigPartyTables` (probe: the suggestions route
 * answers 200 or 403, not 404). Serial. `@big-party-tables`.
 */
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { requireEnv } from "../../../utils/envGate";
import { generateRunId } from "../../../utils/testData";
import {
  apiLogin,
  apiRequestRaw,
  createSecondOwner,
  createTableCombinationOwnerRaw,
  createTableOwnerRaw,
  createTableSectionOwnerRaw,
  deleteFeatureOverrideAdminRaw,
  deleteTestRestaurant,
  saveTableLayoutOwnerRaw,
  setFeatureOverrideAdminRaw,
} from "../../../utils/apiHelper";
import {
  probeBigPartyTables,
  requireRelease,
} from "../../../utils/releaseGate";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = Record<string, any>;

interface Suggestion {
  name: string;
  tableIds: string[];
  tableNames: string[];
  suggestedCapacity: number;
}

const RESERVATIONS = "TABLE_RESERVATIONS";

const msg = (body: unknown): string =>
  body && typeof body === "object" && "message" in body
    ? String((body as { message: unknown }).message)
    : JSON.stringify(body);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const unwrap = (res: { data: unknown }): any => (res.data as Rec)?.data;

const sameSet = (a: string[], b: string[]) =>
  [...a].sort().join("|") === [...b].sort().join("|");

test.describe.configure({ mode: "serial" });

test.describe("Owner — tables you push together: suggestions from the floor plan (API) @big-party-tables", () => {
  requireEnv(
    ["ADMIN_EMAIL", "ADMIN_PASSWORD"],
    "the file mints its own throwaway restaurant"
  );

  const runId = generateRunId();
  let adminToken = "";
  let ownerToken = "";
  let restaurantId = "";
  let present = false;
  /** a, b, c in a row; far in the same section; loose never placed. */
  const t: Record<
    "a" | "b" | "c" | "far" | "loose",
    { id: string; name: string }
  > = {
    a: { id: "", name: "" },
    b: { id: "", name: "" },
    c: { id: "", name: "" },
    far: { id: "", name: "" },
    loose: { id: "", name: "" },
  };
  let sectionId = "";

  const suggestionsRaw = (lang?: string) =>
    apiRequestRaw<Rec>(
      "GET",
      `/restaurant/${restaurantId}/table-combinations/suggestions`,
      undefined,
      ownerToken,
      lang ? { "Accept-Language": lang, "X-App-Language": lang } : undefined
    );

  const suggestions = async (
    lang?: string
  ): Promise<{ suggestions: Suggestion[]; floorPlanReady: boolean }> => {
    const res = await suggestionsRaw(lang);
    expect(res.status, msg(res.data)).toBe(200);
    expect(res.data?.success).toBe(true);
    return unwrap(res);
  };

  const find = (list: Suggestion[], ids: string[]) =>
    list.find((s) => sameSet(s.tableIds, ids));

  test.beforeAll(async () => {
    adminToken = (
      await apiLogin(process.env.ADMIN_EMAIL!, process.env.ADMIN_PASSWORD!)
    ).accessToken;
    const tenant = await createSecondOwner(adminToken, runId, {
      alwaysFresh: true,
    });
    if (!tenant.restaurantId)
      throw new Error("[combination-suggestions] no throwaway restaurant");
    restaurantId = tenant.restaurantId;
    ownerToken = tenant.accessToken;

    present = await probeBigPartyTables(ownerToken, restaurantId);
    if (!present) return;

    const grant = await setFeatureOverrideAdminRaw(
      adminToken,
      restaurantId,
      RESERVATIONS,
      true
    );
    if (!grant.ok)
      throw new Error(
        `[combination-suggestions] could not grant ${RESERVATIONS}: ${msg(grant.data)}`
      );

    const section = await createTableSectionOwnerRaw(ownerToken, restaurantId, {
      name: `Patio ${runId}`,
    });
    if (section.status !== 201)
      throw new Error(
        `[combination-suggestions] section: ${msg(section.data)}`
      );
    sectionId = unwrap(section).id;

    for (const key of ["a", "b", "c", "far", "loose"] as const) {
      const name = `BP ${key.toUpperCase()} ${runId}`;
      const created = await createTableOwnerRaw(ownerToken, restaurantId, {
        name,
        sectionId,
        capacity: 4,
      });
      if (created.status !== 201)
        throw new Error(
          `[combination-suggestions] table ${key}: ${msg(created.data)}`
        );
      t[key] = { id: unwrap(created).id, name };
    }
  });

  test.afterAll(async () => {
    if (!adminToken || !restaurantId) return;
    await deleteFeatureOverrideAdminRaw(
      adminToken,
      restaurantId,
      RESERVATIONS
    ).catch(() => {});
    await deleteTestRestaurant(adminToken, restaurantId).catch((err) =>
      console.warn(
        `[combination-suggestions] cleanup of restaurant ${restaurantId}:`,
        err
      )
    );
  });

  test.beforeEach(async () => {
    requireRelease("bigPartyTables", present);
    await allure.label("feature", "Tables you push together");
    await allure.label("severity", "normal");
  });

  test("TC-2350: with no floor plan there are no suggestions; once tables are placed, each group of touching tables is suggested by name with its seats, in English and Spanish, and a far or unplaced table never is", async () => {
    await allure.description(
      "Before any table is placed: `floorPlanReady: false`, no suggestions. " +
        "Placing A, B, C in a row (10 apart) and Far 800 units away: " +
        "`floorPlanReady: true`; A+B, B+C and A+B+C are suggested, with " +
        "`tableNames` and `suggestedCapacity` the sum (8, 8, 12) and the " +
        "name 'Tables <names joined with +>'. A+C (120 apart) is not, and " +
        "no suggestion contains Far or the unplaced table. " +
        "Accept-Language: es → 'Mesas …'."
    );
    const before = await suggestions();
    expect(before.floorPlanReady).toBe(false);
    expect(before.suggestions).toEqual([]);

    const spot = (id: string, posX: number) => ({
      id,
      posX,
      posY: 100,
      width: 100,
      height: 100,
      rotation: 0,
      shape: "SQUARE",
      sectionId,
    });
    const layout = await saveTableLayoutOwnerRaw(ownerToken, restaurantId, [
      spot(t.a.id, 100),
      spot(t.b.id, 210),
      spot(t.c.id, 320),
      spot(t.far.id, 1200),
    ]);
    expect(layout.status, msg(layout.data)).toBe(200);

    const after = await suggestions();
    expect(after.floorPlanReady).toBe(true);
    const ab = find(after.suggestions, [t.a.id, t.b.id]);
    const bc = find(after.suggestions, [t.b.id, t.c.id]);
    const abc = find(after.suggestions, [t.a.id, t.b.id, t.c.id]);
    expect(ab, JSON.stringify(after.suggestions)).toBeTruthy();
    expect(bc).toBeTruthy();
    expect(abc).toBeTruthy();
    expect(find(after.suggestions, [t.a.id, t.c.id])).toBeUndefined();
    for (const s of after.suggestions) {
      expect(s.tableIds).not.toContain(t.far.id);
      expect(s.tableIds).not.toContain(t.loose.id);
    }

    expect(ab!.suggestedCapacity).toBe(8);
    expect(bc!.suggestedCapacity).toBe(8);
    expect(abc!.suggestedCapacity).toBe(12);
    expect([...ab!.tableNames].sort()).toEqual([t.a.name, t.b.name].sort());
    // The name joins tableNames, which come in table-number order.
    expect(ab!.name).toBe(`Tables ${ab!.tableNames.join(" + ")}`);
    expect(abc!.name).toBe(`Tables ${abc!.tableNames.join(" + ")}`);
    // Two tables before three.
    expect(after.suggestions.indexOf(ab!)).toBeLessThan(
      after.suggestions.indexOf(abc!)
    );

    const es = await suggestions("es");
    const esAb = find(es.suggestions, [t.a.id, t.b.id]);
    expect(esAb?.name).toBe(`Mesas ${esAb!.tableNames.join(" + ")}`);
  });

  test("TC-2351: a suggestion saved as tables you push together is no longer suggested; the others still are", async () => {
    await allure.description(
      "POST /table-combinations with A+B (the suggestion's name, 8 seats) " +
        "→ 201. The suggestions then leave A+B out and still offer B+C and " +
        "A+B+C."
    );
    const ab = find((await suggestions()).suggestions, [t.a.id, t.b.id]);
    expect(ab).toBeTruthy();
    const saved = await createTableCombinationOwnerRaw(
      ownerToken,
      restaurantId,
      {
        name: ab!.name,
        capacity: ab!.suggestedCapacity,
        tableIds: ab!.tableIds,
      }
    );
    expect(saved.status, msg(saved.data)).toBe(201);

    const after = (await suggestions()).suggestions;
    expect(find(after, [t.a.id, t.b.id])).toBeUndefined();
    expect(find(after, [t.b.id, t.c.id])).toBeTruthy();
    expect(find(after, [t.a.id, t.b.id, t.c.id])).toBeTruthy();
  });

  test("TC-2352: without the Reservations add-on the suggestions answer 403 RESERVATIONS_NOT_ENABLED", async () => {
    await allure.description(
      "HQ takes the add-on away (override removed): the owner's suggestions " +
        "answer 403 with errorCode RESERVATIONS_NOT_ENABLED and no data."
    );
    // The throwaway restaurant's plan has no Reservations: removing the
    // override takes the add-on away.
    const off = await deleteFeatureOverrideAdminRaw(
      adminToken,
      restaurantId,
      RESERVATIONS
    );
    expect(off.ok, msg(off.data)).toBe(true);

    const refused = await suggestionsRaw();
    expect(refused.status, msg(refused.data)).toBe(403);
    expect(refused.data?.errorCode).toBe("RESERVATIONS_NOT_ENABLED");
    expect(refused.data?.data).toBeUndefined();
  });
});
