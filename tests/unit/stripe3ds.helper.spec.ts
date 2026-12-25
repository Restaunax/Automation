import { test, expect } from "@playwright/test";
import { askForRedirect } from "../../utils/stripe3ds";

// Encodings a decode-and-encode round trip would change: %20, raw [ ], a "+".
const RETURN_URL =
  "return_url=https%3A%2F%2Fexample.com%2Fcheckout%2Freturn%3Fa%3D1%26b%3Dtwo%20words";
const REST = "payment_method_data[type]=card&note=a+b&empty=&dup=1&dup=2";

test.describe("askForRedirect: only Stripe's redirect flag changes", () => {
  test("card form confirmed (flag sent as true): it becomes false in place", () => {
    for (const [before, after] of [
      [
        `${RETURN_URL}&use_stripe_sdk=true&${REST}`,
        `${RETURN_URL}&use_stripe_sdk=false&${REST}`,
      ],
      [`use_stripe_sdk=true&${REST}`, `use_stripe_sdk=false&${REST}`],
      [`${REST}&use_stripe_sdk=true`, `${REST}&use_stripe_sdk=false`],
    ] as const)
      expect(askForRedirect(before)).toBe(after);
  });

  test("confirmation token confirmed (no flag): it is added, the rest is untouched", () => {
    const before = `confirmation_token=ctoken_1&${RETURN_URL}&${REST}`;
    expect(askForRedirect(before)).toBe(`${before}&use_stripe_sdk=false`);
  });

  test("already false: nothing changes", () => {
    const body = `${REST}&use_stripe_sdk=false`;
    expect(askForRedirect(body)).toBe(body);
  });

  test("a longer field name or a value is not taken for the flag", () => {
    const body = "x_use_stripe_sdk=true&note=use_stripe_sdk%3Dtrue";
    expect(askForRedirect(body)).toBe(`${body}&use_stripe_sdk=false`);
  });
});
