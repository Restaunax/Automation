import { test, expect } from "@playwright/test";
import {
  allText,
  expectedOverall,
  previewKeyOf,
} from "../../utils/googleGraderApi";

const s = (
  profile: string | null,
  reviews: string | null,
  website: string | null
) =>
  [
    { key: "profile", grade: profile },
    { key: "reviews", grade: reviews },
    { key: "website", grade: website },
  ] as Parameters<typeof expectedOverall>[0];

test("expectedOverall weighs profile 25, reviews 20, website 25", () => {
  expect(expectedOverall(s("A", "A", "A"))).toBe("A");
  expect(expectedOverall(s("F", "F", "F"))).toBe("F");
  // (25*4 + 20*3 + 25*3) / 70 = 3.36 -> B
  expect(expectedOverall(s("A", "B", "B"))).toBe("B");
  // (25*4 + 20*4 + 25*2) / 70 = 3.29 -> B
  expect(expectedOverall(s("A", "A", "C"))).toBe("B");
  // (25*4 + 20*0 + 25*4) / 70 = 2.86 -> B; reviews weigh less
  expect(expectedOverall(s("A", "F", "A"))).toBe("B");
});

test("expectedOverall needs two graded subjects", () => {
  expect(expectedOverall(s("A", null, null))).toBeNull();
  // (25*4 + 20*3) / 45 = 3.56 -> A
  expect(expectedOverall(s("A", "B", null))).toBe("A");
});

test("expectedOverall refuses a subject it has no weight for", () => {
  expect(() =>
    expectedOverall([
      { key: "search", grade: "A" },
      { key: "profile", grade: "A" },
    ])
  ).toThrow(/search/);
});

test("previewKeyOf reads the key from the private link", () => {
  expect(
    previewKeyOf("https://qa.restaunax.com/grader/social?key=abc-123")
  ).toBe("abc-123");
  expect(() =>
    previewKeyOf("https://qa.restaunax.com/grader/social")
  ).toThrow();
});

test("allText collects every string, nested", () => {
  expect(allText({ a: "x", b: [{ c: "y" }, 3, null], d: { e: "z" } })).toEqual([
    "x",
    "y",
    "z",
  ]);
});
