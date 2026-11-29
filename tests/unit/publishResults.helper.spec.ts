import { test, expect } from "@playwright/test";
import { shouldPostToSlack } from "../../scripts/publish-results";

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
