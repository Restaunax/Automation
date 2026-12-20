/**
 * Specs that need the environment to offer something beside the code being
 * deployed (the marketplace menu tools: `menu.offered`, which RestauNax's one
 * release check, marketplaceRelease.ts, turns on everywhere but production).
 * Before the part is released a capability that is not offered is deploy lag:
 * SKIP. Once its RELEASED_ON_QA flag is on, it is a failure with the reason:
 * a QA that does not offer it must never pass as a row of skipped tests
 * behind a green CI.
 */
export type OfferedGate = "RUN" | "SKIP" | "FAIL";

export const offeredGate = (
  released: boolean,
  offered: boolean
): OfferedGate => (offered ? "RUN" : released ? "FAIL" : "SKIP");
