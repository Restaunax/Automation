import { test, expect } from "@playwright/test";
import {
  pastPaymentLimit,
  roomForPayments,
  type PaymentRoom,
} from "../../utils/paymentLimit";

const fake = (answers: (PaymentRoom | null)[]) => {
  const waits: number[] = [];
  return {
    waits,
    read: async () => (answers.length > 1 ? answers.shift()! : answers[0]!),
    wait: async (ms: number) => {
      waits.push(ms);
    },
  };
};
const refusal = {
  status: 429,
  ok: false,
  data: { error: "PAYMENT_RATE_LIMIT" },
};

test.describe("paymentLimit: wait for the backend's payment limit", () => {
  test("room for the calls, or no limit at all: no wait", async () => {
    for (const room of [{ left: 5, resetSeconds: 40 }, null]) {
      const f = fake([room]);
      await roomForPayments(5, f);
      expect(f.waits).toEqual([]);
    }
  });

  test("too little room: waits until the window the backend names ends", async () => {
    const f = fake([
      { left: 4, resetSeconds: 37 },
      { left: 9, resetSeconds: 60 },
    ]);
    await roomForPayments(5, f);
    expect(f.waits).toEqual([38_000]);
  });

  test("a limit that never clears fails, saying so", async () => {
    const f = fake([{ left: 0, resetSeconds: 60 }]);
    await expect(roomForPayments(2, f)).rejects.toThrow("payment limit");
  });

  test("a limiter refusal is made again; the next answer is returned", async () => {
    const f = fake([{ left: 9, resetSeconds: 60 }]);
    const answers = [refusal, { status: 200, ok: true, data: { id: "a" } }];
    let calls = 0;
    const res = await pastPaymentLimit<unknown>(
      async () => answers[calls++]!,
      f
    );
    expect(res.status).toBe(200);
    expect(calls).toBe(2);
  });

  test("any other failure comes back at once, also another 429", async () => {
    for (const bad of [
      { status: 500, ok: false, data: { error: "PAYMENT_RATE_LIMIT" } },
      { status: 400, ok: false, data: { errorCode: "X" } },
      { status: 429, ok: false, data: { error: "TOO_MANY_REQUESTS" } },
    ]) {
      const f = fake([{ left: 9, resetSeconds: 60 }]);
      let calls = 0;
      const res = await pastPaymentLimit<unknown>(async () => {
        calls++;
        return bad;
      }, f);
      expect(res).toBe(bad);
      expect(calls).toBe(1);
    }
  });

  test("a refusal that never ends is returned, not hidden", async () => {
    const f = fake([{ left: 9, resetSeconds: 60 }]);
    const res = await pastPaymentLimit<unknown>(async () => refusal, f);
    expect(res.status).toBe(429);
  });
});
