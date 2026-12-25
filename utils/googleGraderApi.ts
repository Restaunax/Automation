/**
 * googleGraderApi.ts: the Google Profile Grader (RestauNax
 * docs/features/GOOGLE_GRADER.md, restaunax.com/grader/google).
 *
 * Public routes `/api/public/grader/*` need no login; while the Google grader
 * is closed to the public only the private link's `key` gets through, so every
 * public wrapper takes the key the admin settings hand out (`previewKeyOf`).
 * HQ routes `/api/admin/grader/*` need HQ_OPERATIONS_DEMOS (delete: ADMIN).
 * Every wrapper is RAW (status + body), so specs can assert refusals too.
 *
 * QA runs the REAL Google: a fresh grade costs about 6 cents and claims one of
 * the day's search tests. The same place graded again within an hour reuses the
 * saved grade and makes no Google call, so a spec grades one place and reuses it.
 */
import { apiRequestRaw, type RawResponse } from "./apiHelper";

export type Letter = "A" | "B" | "C" | "D" | "F";

export const LETTERS: readonly Letter[] = ["A", "B", "C", "D", "F"];

/** The subjects a grade made since 2026-12-23 carries (search is not graded). */
export const GOOGLE_SUBJECTS = ["profile", "reviews", "website"] as const;

/** Points per letter and the weight of each subject (googleGradeRules.ts). */
const POINTS: Record<Letter, number> = { A: 4, B: 3, C: 2, D: 1, F: 0 };
const WEIGHTS: Record<string, number> = {
  profile: 25,
  reviews: 20,
  website: 25,
};

export interface GoogleOwnerReport {
  kind: "GOOGLE";
  restaurantName: string;
  overall: Letter | null;
  headline: string;
  subjects: {
    key: string;
    name: string;
    grade: Letter | null;
    summary: string;
  }[];
  improvements: {
    key: string;
    title: string;
    text: string;
    who: string;
    whoLabel: string;
  }[];
  search: {
    phrase: string;
    source: string | null;
    size: number;
    spacingMeters: number;
    positions: (number | null)[];
    summary: string;
    aheadText: string | null;
    aheadCount: number;
    aheadNames: string[];
    disclaimer: string;
  };
  dishes: {
    phrase: string;
    positions: (number | null)[];
    summary: string;
    source: string | null;
  }[];
  searched: { text: string; note: string | null } | null;
  moveUp: { title: string; text: string } | null;
  demoCta: string;
  gradedOn: string;
  automatic: true;
}

export interface GoogleLiveFacts {
  rating: number | null;
  reviewCount: number | null;
  suggestedPhrase: string | null;
}

export type GoogleGradeOutcome =
  | {
      status: "GRADED";
      token: string;
      report: GoogleOwnerReport;
      live: GoogleLiveFacts;
    }
  | { status: "CLOSED" | "NOT_FOUND" | "UNAVAILABLE" };

interface Envelope<T> {
  success: boolean;
  data?: T;
  error?: string;
  code?: string;
}

export interface GraderStatus {
  open: boolean;
  graders: { social: { open: boolean }; google: { open: boolean } };
}

export const graderStatusRaw = (key?: string) =>
  apiRequestRaw<Envelope<GraderStatus>>(
    "GET",
    `/api/public/grader/status${key ? `?key=${encodeURIComponent(key)}` : ""}`
  );

export const graderSearchRaw = (query: string, key: string) =>
  apiRequestRaw<Envelope<{ placeId: string; name: string; address: string }[]>>(
    "POST",
    "/api/public/grader/search",
    { query, key }
  );

export const googleGradeRaw = (body: Record<string, unknown>) =>
  apiRequestRaw<Envelope<GoogleGradeOutcome>>(
    "POST",
    "/api/public/grader/google/grade",
    body
  );

/** The email step: sends the report link for a Google grade's token. */
export const graderRequestRaw = (body: Record<string, unknown>) =>
  apiRequestRaw<Envelope<{ token: string | null }>>(
    "POST",
    "/api/public/grader/request",
    body
  );

export const graderReportRaw = (token: string) =>
  apiRequestRaw<Envelope<GoogleOwnerReport & { live?: unknown }>>(
    "GET",
    `/api/public/grader/report/${encodeURIComponent(token)}`
  );

// ── HQ ──────────────────────────────────────────────────────────────────────

export interface GraderSettings {
  enabled: boolean;
  googleEnabled: boolean;
  previewUrl: string;
}

export const graderSettingsRaw = (adminToken: string) =>
  apiRequestRaw<Envelope<GraderSettings>>(
    "GET",
    "/api/admin/grader/settings",
    undefined,
    adminToken
  );

/** The `key` in the private link (`…/grader/social?key=…`). */
export const previewKeyOf = (previewUrl: string): string => {
  const key = new URL(previewUrl).searchParams.get("key");
  if (!key) throw new Error(`[googleGraderApi] no key in ${previewUrl}`);
  return key;
};

export interface GraderLeadRow {
  id: string;
  kind: "SOCIAL" | "GOOGLE";
  status: string;
  restaurantName: string;
  email: string | null;
  sentAt: string | null;
  grade: Letter | null;
  fixFirst: string | null;
}

const VIEWS = ["NO_EMAIL", "FOLLOW_UP", "IN_PROGRESS", "CLOSED"] as const;
const MAX_PAGES = 4;

/**
 * Google leads matching `match`, across every HQ view. The rows carry no
 * token, so a spec finds its own by the name or email it used.
 */
export async function findGoogleLeads(
  adminToken: string,
  match: (row: GraderLeadRow) => boolean
): Promise<GraderLeadRow[]> {
  const found = new Map<string, GraderLeadRow>();
  for (const view of VIEWS) {
    for (let page = 1; page <= MAX_PAGES; page++) {
      const res: RawResponse<
        Envelope<{ requests: GraderLeadRow[]; pageSize: number }>
      > = await apiRequestRaw(
        "GET",
        `/api/admin/grader?view=${view}&kind=GOOGLE&page=${page}`,
        undefined,
        adminToken
      );
      const rows = res.data?.data?.requests ?? [];
      for (const row of rows) if (match(row)) found.set(row.id, row);
      if (rows.length < (res.data?.data?.pageSize ?? 25)) break;
    }
  }
  return [...found.values()];
}

export const deleteGraderLeadRaw = (adminToken: string, id: string) =>
  apiRequestRaw<Envelope<unknown>>(
    "DELETE",
    `/api/admin/grader/${encodeURIComponent(id)}`,
    undefined,
    adminToken
  );

// ── Checks on a report ───────────────────────────────────────────────────────

/** The overall letter the backend must give these subjects (weightedLetter). */
export function expectedOverall(
  subjects: { key: string; grade: Letter | null }[]
): Letter | null {
  const scored = subjects.filter(
    (s): s is { key: string; grade: Letter } => s.grade !== null
  );
  if (scored.length < 2) return null;
  const weightOf = (subject: string): number => {
    const weight = WEIGHTS[subject];
    if (weight === undefined)
      throw new Error(`[googleGraderApi] no weight for "${subject}"`);
    return weight;
  };
  const weight = scored.reduce((sum, s) => sum + weightOf(s.key), 0);
  const points = scored.reduce(
    (sum, s) => sum + weightOf(s.key) * POINTS[s.grade],
    0
  );
  const average = points / weight;
  if (average >= 3.5) return "A";
  if (average >= 2.5) return "B";
  if (average >= 1.5) return "C";
  if (average >= 0.5) return "D";
  return "F";
}

/** Every string in a report, for copy rules (no "rank" in owner copy). */
export function allText(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(allText);
  if (value && typeof value === "object")
    return Object.values(value).flatMap(allText);
  return [];
}
