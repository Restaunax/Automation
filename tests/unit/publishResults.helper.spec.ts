import { test, expect } from "@playwright/test";
import { shouldPostToSlack, skipReasonOf } from "../../scripts/publish-results";

test.describe("publish-results: which runs post to Slack", () => {
  test("the nightly posts every day, pass or fail", () => {
    expect(shouldPostToSlack("nightly", "passed")).toBe(true);
    expect(shouldPostToSlack("nightly", "failed")).toBe(true);
    expect(shouldPostToSlack("nightly", "did-not-finish")).toBe(true);
  });

  test("other runs post only when they need attention", () => {
    for (const trigger of ["qa-deploy", "wind-deploy", "manual"]) {
      expect(shouldPostToSlack(trigger, "passed")).toBe(false);
      expect(shouldPostToSlack(trigger, "failed")).toBe(true);
      expect(shouldPostToSlack(trigger, "did-not-finish")).toBe(true);
    }
  });

  test("a run superseded by a mid-run deploy never posts", () => {
    expect(shouldPostToSlack("nightly", "superseded")).toBe(false);
    expect(shouldPostToSlack("manual", "superseded")).toBe(false);
  });
});

test.describe("publish-results: why a test was skipped", () => {
  test("a skip with a reason reports the reason", () => {
    expect(
      skipReasonOf({
        annotations: [{ type: "skip", description: "pickup-only on QA" }],
      })
    ).toBe("pickup-only on QA");
  });

  test("fixme with no reason is a known gap", () => {
    expect(skipReasonOf({ annotations: [{ type: "fixme" }] })).toContain(
      "known gap"
    );
  });

  test("no annotation at all means it never started", () => {
    expect(skipReasonOf({ annotations: [] })).toContain("did not run");
    expect(skipReasonOf({})).toContain("did not run");
  });

  test("a bare skip keeps saying no reason was recorded", () => {
    expect(skipReasonOf({ annotations: [{ type: "skip" }] })).toBe(
      "(no reason recorded)"
    );
  });
});
