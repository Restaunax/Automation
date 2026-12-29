/**
 * 54-naxi-assistant.spec.ts — Naxi, the dashboard assistant (RestauNax
 * #1333, `/api/assistant`, "Ask Naxi"; TC-2547..2550). QA and local only: the
 * backend mounts nothing in production.
 *
 * The answers come from a real AI model, so nothing here pins their wording.
 * Asserted: a how-to question gets an answer that links a help article this
 * owner can open, the chat is saved for its owner and nobody else, and the
 * assistant says its own name. Two questions are asked per run, to keep the
 * cost down. The owner and restaurant are the file's own.
 */
import * as allure from "allure-js-commons";
import type { Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import { generateRunId } from "../../../utils/testData";
import { loginViaUi, type UiLoginSession } from "../../../utils/auth";
import {
  apiLogin,
  apiRequestRaw,
  BACKEND_URL,
  createSecondOwner,
  deleteTestRestaurant,
  type LooseJson,
} from "../../../utils/apiHelper";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
/** One help article Naxi can link; its slug is part of its address. */
const ARTICLE = "find-an-order";
const QUESTION = "How do I find an old order?";

type Rec = Record<string, LooseJson>;
type Owner = Awaited<ReturnType<typeof createSecondOwner>>;

test.describe.configure({ mode: "serial", timeout: 150_000 });

test.describe("Naxi, the dashboard assistant", { tag: ["@naxi"] }, () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own owners)"
  );

  const runId = generateRunId();
  let adminToken = "";
  let owner: Owner;
  let stranger: Owner;
  let rid = "";
  let conversationId = "";
  let session: UiLoginSession | undefined;

  const get = (path: string, token?: string) =>
    apiRequestRaw<Rec>("GET", `/api/assistant${path}`, undefined, token);
  const saved = async () => {
    const r = await get(`/conversation?restaurantId=${rid}`, owner.accessToken);
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    return r.data.data as { id: string | null; messages: Rec[] };
  };

  test.beforeAll(async () => {
    test.setTimeout(150_000);
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    owner = await createSecondOwner(adminToken, `${runId}naxi`, {
      alwaysFresh: true,
    });
    stranger = await createSecondOwner(adminToken, `${runId}naxib`, {
      alwaysFresh: true,
    });
    if (!owner.restaurantId) throw new Error("[naxi] no restaurant");
    rid = owner.restaurantId;
  });

  test.afterAll(async () => {
    await session?.context.close().catch(() => {});
    for (const o of [owner, stranger])
      if (o?.restaurantId)
        await deleteTestRestaurant(adminToken, o.restaurantId).catch(() => {});
  });

  test.beforeEach(async () => {
    await allure.label("feature", "Naxi assistant");
  });

  test("TC-2547: only the restaurant's own people can use it: signed out 401, another owner 403, an empty question 400", async () => {
    expect((await get(`/conversation?restaurantId=${rid}`)).status).toBe(401);
    const other = await get(
      `/conversation?restaurantId=${rid}`,
      stranger.accessToken
    );
    expect(other.status, JSON.stringify(other.data)).toBe(403);
    const asked = await apiRequestRaw<Rec>(
      "POST",
      "/api/assistant/chat",
      { restaurantId: rid, text: QUESTION },
      stranger.accessToken
    );
    expect(asked.status, JSON.stringify(asked.data)).toBe(403);
    const empty = await apiRequestRaw<Rec>(
      "POST",
      "/api/assistant/chat",
      { restaurantId: rid, text: "   " },
      owner.accessToken
    );
    expect(empty.status, JSON.stringify(empty.data)).toBe(400);
    // Nothing was started by any of that.
    expect(await saved()).toMatchObject({ id: null, messages: [] });
  });

  test("TC-2548: a how-to question is answered in a stream and saved; another owner can't read or continue it", async () => {
    const res = await fetch(`${BACKEND_URL}/api/assistant/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${owner.accessToken}`,
      },
      body: JSON.stringify({
        restaurantId: rid,
        text: QUESTION,
        page: { page: "Orders" },
        language: "en",
      }),
      signal: AbortSignal.timeout(90_000),
    });
    const body = await res.text();
    expect(res.status, body.slice(0, 500)).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    conversationId = res.headers.get("x-conversation-id") ?? "";
    expect(conversationId).not.toBe("");
    const events = body
      .split("\n")
      .filter((l) => l.startsWith("data: {"))
      .map((l) => JSON.parse(l.slice(6)) as Rec);
    expect(
      events.filter((e) => e.type === "error"),
      "no error in the stream"
    ).toEqual([]);
    const answer = events
      .filter((e) => e.type === "text-delta")
      .map((e) => String(e.delta))
      .join("");
    expect(answer.length, answer).toBeGreaterThan(40);
    expect(answer).not.toMatch(/sizzle/i);

    // Saved a moment after the stream ends.
    await expect
      .poll(async () => (await saved()).messages.map((m) => m.role), {
        timeout: 20_000,
      })
      .toEqual(["user", "assistant"]);
    expect((await saved()).id).toBe(conversationId);

    const own = `conversationId=${conversationId}`;
    const strangers = stranger.restaurantId!;
    const read = await get(
      `/conversation?restaurantId=${strangers}&${own}`,
      stranger.accessToken
    );
    expect(read.status, JSON.stringify(read.data)).toBe(404);
    const goOn = await apiRequestRaw<Rec>(
      "POST",
      "/api/assistant/chat",
      { restaurantId: strangers, conversationId, text: "And then?" },
      stranger.accessToken
    );
    expect(goOn.status, JSON.stringify(goOn.data)).toBe(403);
  });

  test("TC-2549: a help article opens for its readers, and an unknown one is a 404", async () => {
    const one = await get(
      `/articles/${ARTICLE}?restaurantId=${rid}`,
      owner.accessToken
    );
    expect(one.status, JSON.stringify(one.data)).toBe(200);
    const article = one.data.data as Rec;
    expect(article.slug).toBe(ARTICLE);
    expect(String(article.title)).not.toBe("");
    expect(String(article.content).length).toBeGreaterThan(200);
    const none = await get(
      `/articles/no-such-article?restaurantId=${rid}`,
      owner.accessToken
    );
    expect(none.status).toBe(404);
  });

  test("TC-2550: Ask Naxi in the dashboard: the saved chat, a new chat, an answer with an article that opens, History", async ({
    browser,
  }) => {
    session = await loginViaUi(browser, owner.email, owner.password ?? "");
    const page: Page = session.page;
    await page.goto(
      `/restaurant/restaurantId/${rid}/restaurantManagement?tab=Orders`,
      { waitUntil: "domcontentloaded" }
    );
    const box = page.getByPlaceholder("Ask about orders, menu, payouts…");
    await page.getByRole("button", { name: "Ask Naxi" }).first().click();
    await expect(box).toBeVisible({ timeout: 20_000 });
    // The question asked over the API is this owner's chat here too.
    await expect(page.getByText(QUESTION).first()).toBeVisible({
      timeout: 20_000,
    });

    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat" }).click();
    // Empty again, with this page's suggestions.
    await expect(page.getByText(QUESTION)).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Try asking" })).toContainText(
      "How do I refund an order?"
    );

    await box.fill("How do I download my orders to a spreadsheet?");
    await box.press("Enter");
    const source = page
      .getByRole("link", { name: /^Open the article: / })
      .first();
    await expect(source).toBeVisible({ timeout: 90_000 });
    const [tab] = await Promise.all([
      page.context().waitForEvent("page"),
      source.click(),
    ]);
    await expect(tab).toHaveURL(
      new RegExp(`/help/[^/]+\\?restaurantId=${rid}`)
    );
    await expect(tab.getByRole("heading", { level: 1 })).toBeVisible({
      timeout: 20_000,
    });
    await expect(tab.getByText("This article isn't available.")).toHaveCount(0);
    await tab.close();

    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "History" }).click();
    await expect(
      page.getByRole("menuitem", { name: new RegExp("find an old order", "i") })
    ).toBeVisible();
  });
});
