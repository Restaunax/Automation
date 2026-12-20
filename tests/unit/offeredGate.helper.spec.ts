import { test, expect } from "@playwright/test";
import { offeredGate } from "../../utils/offeredGate";

// The marketplace menu specs need the environment to offer the menu tools
// (`menu.offered`: RestauNax's release check, live everywhere but production).
// Before the release that is deploy lag and they skip; once the gate is
// flipped, a QA that does not offer them must turn the run red with the
// reason, never leave a row of skips behind a green CI.
test.describe("offeredGate: a switch the environment must have once released", () => {
  test("offered: the tests run, released or not", () => {
    expect(offeredGate(false, true)).toBe("RUN");
    expect(offeredGate(true, true)).toBe("RUN");
  });

  test("not offered before the release: skip", () => {
    expect(offeredGate(false, false)).toBe("SKIP");
  });

  test("not offered after the release: fail", () => {
    expect(offeredGate(true, false)).toBe("FAIL");
  });
});
