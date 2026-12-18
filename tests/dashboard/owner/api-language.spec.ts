/**
 * api-language.spec.ts — the language rule: "the person's known language,
 * else English" (RestauNax feat/language-known-else-english).
 * TC-2378..2382. No browser.
 *
 * The API answers in the language a client declares with `X-App-Language:
 * en|es` and ignores `Accept-Language`. `PATCH /api/users/me/locale` body
 * `{ locale, source: "choice" | "device" | "clear" }` answers
 * `{ success, message, locale, localeChosen }`; its `message` is translated
 * ("Locale updated successfully" / "Idioma actualizado exitosamente"), which
 * is what these specs read. "device" never replaces a chosen language;
 * "clear" saves the given locale and sets localeChosen false.
 *
 * Runs on its own throwaway owner (minted per run, archived in afterAll),
 * never the shared OWNER_EMAIL account that ~50 other files sign in as in
 * parallel: a chosen Spanish there would flip their UI. Serial: the cases
 * share that one account.
 *
 * Deploy gate: `RELEASED_ON_QA.languagePolicy` (probe: the PATCH answers
 * `localeChosen`). Serial. `@language-policy`.
 */
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { requireEnv } from "../../../utils/envGate";
import {
  apiLogin,
  apiRequestRaw,
  createSecondOwner,
  deleteTestRestaurant,
} from "../../../utils/apiHelper";
import { generateRunId } from "../../../utils/testData";
import {
  probeLanguagePolicy,
  requireRelease,
} from "../../../utils/releaseGate";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

const EN = "Locale updated successfully";
const ES = "Idioma actualizado exitosamente";

interface LocaleAnswer {
  success?: boolean;
  message?: string;
  locale?: string;
  localeChosen?: boolean;
}

test.describe.configure({ mode: "serial" });

test.describe("Owner — the language rule (API) @language-policy", () => {
  requireEnv(
    ["ADMIN_EMAIL", "ADMIN_PASSWORD"],
    "the QA admin (the spec mints its own owner)"
  );

  let token = "";
  let adminToken = "";
  let rid: string | null = null;

  const patch = (
    body: { locale: string; source: "choice" | "device" | "clear" },
    headers?: Record<string, string>
  ) =>
    apiRequestRaw<LocaleAnswer>(
      "PATCH",
      "/api/users/me/locale",
      body,
      token,
      headers
    );

  test.beforeAll(async () => {
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    const owner = await createSecondOwner(adminToken, generateRunId(), {
      alwaysFresh: true,
    });
    token = owner.accessToken;
    rid = owner.restaurantId;
    // The probe PATCHes too, so it runs on this throwaway owner.
    requireRelease("languagePolicy", await probeLanguagePolicy(token));
  });

  test.afterAll(async () => {
    if (adminToken && rid)
      await deleteTestRestaurant(adminToken, rid).catch(() => {
        /* archive is best-effort; globalTeardown sweeps the users */
      });
  });

  test("TC-2378: no declaration answers English", async () => {
    allure.story("Language rule");
    const res = await patch({ locale: "en", source: "clear" });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.message).toBe(EN);
  });

  test("TC-2379: Accept-Language es alone answers English", async () => {
    allure.story("Language rule");
    const res = await patch(
      { locale: "en", source: "clear" },
      { "Accept-Language": "es" }
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.message).toBe(EN);
    expect(res.data.message).not.toBe(ES);
  });

  test("TC-2380: X-App-Language es answers Spanish", async () => {
    allure.story("Language rule");
    const res = await patch(
      { locale: "en", source: "clear" },
      { "X-App-Language": "es" }
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.message).toBe(ES);
    expect(res.data.message).not.toBe(EN);
  });

  test("TC-2381: a device update never replaces a choice", async () => {
    allure.story("Language rule");
    const chosen = await patch({ locale: "es", source: "choice" });
    expect(chosen.status, JSON.stringify(chosen.data)).toBe(200);
    expect(chosen.data.locale).toBe("es");
    expect(chosen.data.localeChosen).toBe(true);

    const device = await patch({ locale: "en", source: "device" });
    expect(device.status, JSON.stringify(device.data)).toBe(200);
    expect(device.data.locale).toBe("es");
    expect(device.data.localeChosen).toBe(true);
  });

  test("TC-2382: clear forgets the choice", async () => {
    allure.story("Language rule");
    const chosen = await patch({ locale: "es", source: "choice" });
    expect(chosen.data.localeChosen).toBe(true);

    const cleared = await patch({ locale: "en", source: "clear" });
    expect(cleared.status, JSON.stringify(cleared.data)).toBe(200);
    expect(cleared.data.locale).toBe("en");
    expect(cleared.data.localeChosen).toBe(false);
  });
});
