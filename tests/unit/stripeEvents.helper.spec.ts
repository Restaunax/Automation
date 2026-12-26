import { test, expect } from "@playwright/test";
import { listStripeEvents, type stripeApi } from "../../utils/stripeTestMode";

/** Stripe's event list, newest first, as its API pages it. */
function fakeStripe(events: { id: string; created: number }[]) {
  const calls: Record<string, string>[] = [];
  const call: typeof stripeApi = async (_method, _path, params = {}) => {
    calls.push(params);
    const recent = events.filter((e) => e.created >= +params["created[gte]"]!);
    const from = params.starting_after
      ? recent.findIndex((e) => e.id === params.starting_after) + 1
      : 0;
    const to = from + Number(params.limit);
    return {
      status: 200,
      data: { data: recent.slice(from, to), has_more: to < recent.length },
    };
  };
  return { call, calls };
}

/** evt_0 is the newest, at second 10 000; each next one is a second older. */
const history = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `evt_${i}`,
    created: 10_000 - i,
  }));

test.describe("listStripeEvents: a busy shared account", () => {
  test("follows has_more to the last page, each event once", async () => {
    const { call, calls } = fakeStripe(history(250));
    const got = await listStripeEvents("charge.succeeded", 0, call);
    expect(got.map((e) => e.id)).toEqual(history(250).map((e) => e.id));
    expect(calls.map((c) => c.starting_after)).toEqual([
      undefined,
      "evt_99",
      "evt_199",
    ]);
  });

  test("stops at the start time, however long the history is", async () => {
    const { call, calls } = fakeStripe(history(5_000));
    const got = await listStripeEvents("charge.succeeded", 9_850, call);
    expect(got).toHaveLength(151);
    expect(calls).toHaveLength(2);
    for (const c of calls)
      expect(c).toMatchObject({
        type: "charge.succeeded",
        "created[gte]": "9850",
      });
  });

  test("one page is one call, and none is an empty list", async () => {
    for (const count of [100, 0]) {
      const { call, calls } = fakeStripe(history(count));
      expect(await listStripeEvents("x", 0, call)).toHaveLength(count);
      expect(calls).toHaveLength(1);
    }
  });

  test("an error answer is thrown, not read as no events", async () => {
    await expect(
      listStripeEvents("x", 0, async () => ({ status: 429, data: {} }))
    ).rejects.toThrow("429");
  });
});
