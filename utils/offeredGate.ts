/**
 * Specs that need the environment to switch something on (the marketplace
 * menu tools: MARKETPLACE_MENU_ENABLED) beside the code being deployed.
 * Before the part is released a missing switch is deploy lag: SKIP. Once its
 * RELEASED_ON_QA flag is on, it is a failure with the reason: a QA without
 * the switch must never pass as a row of skipped tests behind a green CI.
 */
export type OfferedGate = "RUN" | "SKIP" | "FAIL";

export const offeredGate = (
  released: boolean,
  offered: boolean
): OfferedGate => (offered ? "RUN" : released ? "FAIL" : "SKIP");
