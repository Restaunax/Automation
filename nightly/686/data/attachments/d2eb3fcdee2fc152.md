# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: customer/06-deals.spec.ts >> Customer — Deals >> TC-195: the deal builder adds the deal with one Add and checkout proceeds @smoke
- Location: tests/customer/06-deals.spec.ts:100:7

# Error details

```
Error: [apiHelper] cap-safe deal seed failed: 400 {"success":false,"message":"A deal item references a menu item or category that does not belong to this restaurant or chain","errorCode":"DEAL_VALIDATION_FAILED","errorId":"098196ed-38a5-492e-b6df-8d6b69d77d5c"}
```

# Test source

```ts
  1913 | export async function createDealApi(
  1914 |   accessToken: string,
  1915 |   restaurantId: string,
  1916 |   name: string,
  1917 |   dealPrice: number,
  1918 |   items: DealSeedItem[],
  1919 |   extra: Partial<DealBody> = {}
  1920 | ): Promise<ApiDeal> {
  1921 |   const res = await createDealRaw(accessToken, restaurantId, {
  1922 |     name,
  1923 |     description: "Automation deal — safe to delete",
  1924 |     dealPrice,
  1925 |     items: dealSeedRows(items),
  1926 |     ...extra,
  1927 |   });
  1928 |   if (!res.ok || !res.data?.deal) {
  1929 |     throw new Error(
  1930 |       `[apiHelper] deal seed failed: ${res.status} ${JSON.stringify(res.data)}`
  1931 |     );
  1932 |   }
  1933 |   return res.data.deal;
  1934 | }
  1935 | 
  1936 | /**
  1937 |  * Like createDealApi, but tolerant of the 10-active cap (enforced on create
  1938 |  * since RestauNax #618): when another concurrent spec is transiently holding
  1939 |  * the restaurant at 10 active deals, retry until a slot frees. Use on the
  1940 |  * SHARED seed restaurant; the throwaway-tenant specs don't need it.
  1941 |  */
  1942 | /**
  1943 |  * How long a seed-restaurant deal create waits for a cap slot. Sized for the
  1944 |  * old 11-deals TC-359 (retired 2026-10-15 with the Deals page), which topped
  1945 |  * the shared restaurant up to 10 ACTIVE deals for about a minute on QA; no
  1946 |  * current spec holds the cap that long, but several deal specs still share the
  1947 |  * seed restaurant's 10 slots. 150 s keeps that margin; a genuine leak still
  1948 |  * fails, just later.
  1949 |  */
  1950 | export const CAP_WAIT_MS = 150_000;
  1951 | 
  1952 | /**
  1953 |  * Per-test budget for a test that waits for ONE deal slot (withStorefrontDeal,
  1954 |  * createDealApiCapSafe, turnOnDealWhenSlotFree) and then runs for the normal
  1955 |  * 90 s. Without it the slot wait runs inside the default 90 s budget while
  1956 |  * CAP_WAIT_MS is 150 s, so starvation surfaced as a vague test timeout instead
  1957 |  * of the helper's "no free deal slot" message.
  1958 |  */
  1959 | export const DEAL_SLOT_TEST_TIMEOUT_MS = CAP_WAIT_MS + 90_000;
  1960 | 
  1961 | /** Same, for a test that holds two slots at once (waits twice, in series). */
  1962 | export const DEAL_SLOT_TWO_TEST_TIMEOUT_MS = 2 * CAP_WAIT_MS + 90_000;
  1963 | 
  1964 | /**
  1965 |  * Wait until the restaurant has a free ACTIVE-deal slot (GET /active-count),
  1966 |  * polling like createDealApiCapSafe does. Call before a UI submit that creates
  1967 |  * an ACTIVE deal on the shared seed restaurant: the form can't retry for us.
  1968 |  * It narrows the race, it can't close it (another worker may take the slot
  1969 |  * between this check and the click) — callers keep their own footprint small.
  1970 |  */
  1971 | export async function waitForFreeDealSlot(
  1972 |   accessToken: string,
  1973 |   restaurantId: string,
  1974 |   timeoutMs = CAP_WAIT_MS
  1975 | ): Promise<void> {
  1976 |   const deadline = Date.now() + timeoutMs;
  1977 |   for (;;) {
  1978 |     const res = await getActiveDealsCountRaw(accessToken, restaurantId);
  1979 |     const used = res.data?.activeDealsCount ?? 0;
  1980 |     const max = res.data?.maxActiveDeals ?? 10;
  1981 |     if (res.ok && used < max) return;
  1982 |     if (Date.now() > deadline)
  1983 |       throw new Error(
  1984 |         `[apiHelper] no free deal slot after ${timeoutMs} ms: ${res.status} ${JSON.stringify(res.data)}`
  1985 |       );
  1986 |     await new Promise((r) => setTimeout(r, 3_000));
  1987 |   }
  1988 | }
  1989 | 
  1990 | export async function createDealApiCapSafe(
  1991 |   accessToken: string,
  1992 |   restaurantId: string,
  1993 |   name: string,
  1994 |   dealPrice: number,
  1995 |   items: DealSeedItem[],
  1996 |   extra: Partial<DealBody> = {},
  1997 |   timeoutMs = CAP_WAIT_MS
  1998 | ): Promise<ApiDeal> {
  1999 |   const deadline = Date.now() + timeoutMs;
  2000 |   for (;;) {
  2001 |     const res = await createDealRaw(accessToken, restaurantId, {
  2002 |       name,
  2003 |       description: "Automation deal — safe to delete",
  2004 |       dealPrice,
  2005 |       items: dealSeedRows(items),
  2006 |       ...extra,
  2007 |     });
  2008 |     if (res.ok && res.data?.deal) return res.data.deal;
  2009 |     const capped =
  2010 |       res.status === 400 &&
  2011 |       (res.data as { error?: string })?.error === "MAX_ACTIVE_DEALS_REACHED";
  2012 |     if (!capped || Date.now() > deadline) {
> 2013 |       throw new Error(
       |             ^ Error: [apiHelper] cap-safe deal seed failed: 400 {"success":false,"message":"A deal item references a menu item or category that does not belong to this restaurant or chain","errorCode":"DEAL_VALIDATION_FAILED","errorId":"098196ed-38a5-492e-b6df-8d6b69d77d5c"}
  2014 |         `[apiHelper] cap-safe deal seed failed: ${res.status} ${JSON.stringify(res.data)}`
  2015 |       );
  2016 |     }
  2017 |     await new Promise((r) => setTimeout(r, 3_000));
  2018 |   }
  2019 | }
  2020 | 
  2021 | /** GET /api/deals/:dealId — { success, deal }. */
  2022 | export function getDealRaw(
  2023 |   accessToken: string | undefined,
  2024 |   dealId: string
  2025 | ): Promise<RawResponse<{ deal?: ApiDeal; message?: string }>> {
  2026 |   return apiRequestRaw("GET", `/api/deals/${dealId}`, undefined, accessToken);
  2027 | }
  2028 | 
  2029 | export async function getDealApi(
  2030 |   accessToken: string,
  2031 |   dealId: string
  2032 | ): Promise<ApiDeal> {
  2033 |   const res = await getDealRaw(accessToken, dealId);
  2034 |   if (!res.ok || !res.data?.deal) {
  2035 |     throw new Error(
  2036 |       `[apiHelper] getDeal failed: ${res.status} ${JSON.stringify(res.data)}`
  2037 |     );
  2038 |   }
  2039 |   return res.data.deal;
  2040 | }
  2041 | 
  2042 | /** PUT /api/deals/:dealId — patch semantics; `items` replaces every slot. */
  2043 | export function updateDealRaw(
  2044 |   accessToken: string | undefined,
  2045 |   dealId: string,
  2046 |   body: DealBody | Record<string, unknown>
  2047 | ): Promise<RawResponse<{ deal?: ApiDeal; message?: string }>> {
  2048 |   return apiRequestRaw("PUT", `/api/deals/${dealId}`, body, accessToken);
  2049 | }
  2050 | 
  2051 | /** A deal's picture as the owner endpoints return it (null/null = none). */
  2052 | export interface DealImageResult {
  2053 |   success?: boolean;
  2054 |   message?: string;
  2055 |   error?: string;
  2056 |   data?: { imageUrl: string | null; imageStatus: string | null };
  2057 | }
  2058 | 
  2059 | /**
  2060 |  * POST /api/deals/:dealId/image — multipart field `file` (jpeg/png/webp/gif,
  2061 |  * 5 MB max). Raw so a refused type (400 { success:false, message }) is the
  2062 |  * assertion. Bypasses apiRequestRaw's JSON body handling, like
  2063 |  * uploadMenuItemImageRaw.
  2064 |  */
  2065 | export async function uploadDealImageApi(
  2066 |   accessToken: string | undefined,
  2067 |   dealId: string,
  2068 |   file: { buffer: Buffer; filename: string; mimeType: string }
  2069 | ): Promise<RawResponse<DealImageResult>> {
  2070 |   const form = new FormData();
  2071 |   form.append(
  2072 |     "file",
  2073 |     new Blob([new Uint8Array(file.buffer)], { type: file.mimeType }),
  2074 |     file.filename
  2075 |   );
  2076 |   const headers: Record<string, string> = {};
  2077 |   if (accessToken) headers["Authorization"] = `Bearer ${accessToken}`;
  2078 |   const res = await fetch(`${BACKEND_URL}/api/deals/${dealId}/image`, {
  2079 |     method: "POST",
  2080 |     headers,
  2081 |     body: form,
  2082 |   });
  2083 |   const text = await res.text();
  2084 |   let data: unknown = text;
  2085 |   try {
  2086 |     data = text ? JSON.parse(text) : null;
  2087 |   } catch {
  2088 |     /* leave as text */
  2089 |   }
  2090 |   return { status: res.status, ok: res.ok, data: data as DealImageResult };
  2091 | }
  2092 | 
  2093 | /** DELETE /api/deals/:dealId/image — 200 { data: { imageUrl: null, imageStatus: null } }, even with no picture. */
  2094 | export function removeDealImageApi(
  2095 |   accessToken: string | undefined,
  2096 |   dealId: string
  2097 | ): Promise<RawResponse<DealImageResult>> {
  2098 |   return apiRequestRaw(
  2099 |     "DELETE",
  2100 |     `/api/deals/${dealId}/image`,
  2101 |     undefined,
  2102 |     accessToken
  2103 |   );
  2104 | }
  2105 | 
  2106 | /**
  2107 |  * POST /api/deals/:dealId/regenerate-image — starts an AI picture. It spends
  2108 |  * real Google AI money: NEVER call it from a test that runs on QA. Here for
  2109 |  * completeness only.
  2110 |  */
  2111 | export function regenerateDealImageApi(
  2112 |   accessToken: string | undefined,
  2113 |   dealId: string
```