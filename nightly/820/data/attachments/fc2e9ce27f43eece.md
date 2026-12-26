# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/owner/api-social-connect.spec.ts >> Owner — Social accounts connect, two doors, fake Meta (API) >> TC-2384: both doors start a login and the fake Meta dialog offers its scenarios
- Location: tests/dashboard/owner/api-social-connect.spec.ts:145:7

# Error details

```
Error: expect(received).toContain(expected) // indexOf

Expected substring: "/api/social-media/fake-consent"
Received string:    "https://www.facebook.com/v26.0/dialog/oauth?client_id=1383366826587656&redirect_uri=https%3A%2F%2Fapi.qa.restaunax.com%2Fapi%2Fsocial-media%2Fcallback%2Ffacebook&state=eyJyZXN0YXVyYW50SWQiOiI1ZjEyYmVlZi1jMzRjLTQzMTYtYTYwMS1kMjI4ZWFhM2IyZWYiLCJ1c2VySWQiOiI2NTRmNWU2My02Mzg0LTQ5ZGMtOTE0NC1hOTAwMGRiOTcwMDciLCJtZXRob2QiOiJmYWNlYm9vayJ9.1798008267320.36c5e5bebd167820791703c4facd0868.7f60b2544f424fe71d70235a5b2872a84ab45f0b12347d42acd1e6899046036c&config_id=2101445711260151&response_type=code"
```

# Test source

```ts
  55  |   disconnect,
  56  |   disconnectFakeAccounts,
  57  |   type SocialAccount,
  58  | } from "../../../utils/socialConnectApi";
  59  | 
  60  | const OWNER_EMAIL = process.env.OWNER_EMAIL ?? "";
  61  | const OWNER_PASSWORD = process.env.OWNER_PASSWORD ?? "";
  62  | const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
  63  | const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
  64  | 
  65  | type Rec = Record<string, LooseJson>;
  66  | 
  67  | test.describe.configure({ mode: "serial" });
  68  | 
  69  | test.describe("Owner — Social accounts connect, two doors, fake Meta (API)", () => {
  70  |   requireEnv(
  71  |     ["OWNER_EMAIL", "OWNER_PASSWORD", "ADMIN_EMAIL", "ADMIN_PASSWORD"],
  72  |     "the seed owner connects, an admin mints the second owner"
  73  |   );
  74  | 
  75  |   const runId = generateRunId();
  76  |   let ownerToken = "";
  77  |   let adminToken = "";
  78  |   let rid = "";
  79  |   // second owner (other tenant)
  80  |   let otherToken = "";
  81  |   let otherRid = "";
  82  |   let releaseLock: (() => void) | undefined;
  83  | 
  84  |   const tag = `[AUTO ${runId}]`;
  85  |   const accountsByPlatformId = async () => {
  86  |     const list = await listAccounts(ownerToken, rid);
  87  |     expect(list.status).toBe(200);
  88  |     return new Map((list.data.data ?? []).map((a) => [a.platformAccountId, a]));
  89  |   };
  90  |   const fakeAccounts = async () =>
  91  |     [...(await accountsByPlatformId()).values()].filter((a) =>
  92  |       a.platformAccountId.startsWith("fake-")
  93  |     );
  94  |   /** Door → scenario → session id (fails loudly on an error redirect). */
  95  |   const sessionVia = async (
  96  |     method: "facebook" | "instagram",
  97  |     scenario: string
  98  |   ) => {
  99  |     const out = await connectVia(ownerToken, method, rid, scenario);
  100 |     expect(out.status).toBe(302);
  101 |     expect(out.connectError, out.location).toBeUndefined();
  102 |     expect(out.connect, out.location).toBeTruthy();
  103 |     return out.connect as string;
  104 |   };
  105 | 
  106 |   test.beforeAll(async () => {
  107 |     test.setTimeout(120_000);
  108 |     if (!OWNER_EMAIL || !ADMIN_EMAIL) return;
  109 |     // The seed restaurant's fake accounts are shared with the UI spec.
  110 |     releaseLock = await acquireSuiteLock("social-connect-seed");
  111 |     ownerToken = (await apiLogin(OWNER_EMAIL, OWNER_PASSWORD)).accessToken;
  112 |     adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
  113 |     rid = readSharedState().restaurantId;
  114 |     // Start clean: fake rows left by an interrupted earlier run of this suite.
  115 |     await disconnectFakeAccounts(ownerToken, rid);
  116 |     const other = await createSecondOwner(adminToken, runId, {
  117 |       alwaysFresh: true,
  118 |     });
  119 |     if (!other.restaurantId) throw new Error("[social-connect] no 2nd tenant");
  120 |     otherToken = other.accessToken;
  121 |     otherRid = other.restaurantId;
  122 |   });
  123 | 
  124 |   test.afterAll(async () => {
  125 |     if (ownerToken && rid)
  126 |       await disconnectFakeAccounts(ownerToken, rid).catch(() => {});
  127 |     if (adminToken && otherRid)
  128 |       await deleteTestRestaurant(adminToken, otherRid).catch(() => {});
  129 |     releaseLock?.();
  130 |   });
  131 | 
  132 |   test.beforeEach(async () => {
  133 |     await allure.label("feature", "Social accounts connect (two doors)");
  134 |     await allure.label("severity", "critical");
  135 |   });
  136 | 
  137 |   test("TC-2383: the seed restaurant has Social, connecting is open for it, and it starts with no fake accounts", async () => {
  138 |     const list = await listAccounts(ownerToken, rid);
  139 |     // 403 here would mean the seed restaurant lacks the SOCIAL_MEDIA add-on.
  140 |     expect(list.status).toBe(200);
  141 |     expect(list.data.connectOpen).toBe(true);
  142 |     expect(await fakeAccounts()).toHaveLength(0);
  143 |   });
  144 | 
  145 |   test("TC-2384: both doors start a login and the fake Meta dialog offers its scenarios", async () => {
  146 |     for (const [method, expected] of [
  147 |       ["facebook", ["severalPages", "pageNoPostTask", "noPages", "metaError"]],
  148 |       ["instagram", ["pageWithInstagram", "instagramPersonal", "metaError"]],
  149 |     ] as const) {
  150 |       const start = await startConnect(ownerToken, method, {
  151 |         restaurantId: rid,
  152 |       });
  153 |       expect(start.status).toBe(200);
  154 |       const url = start.data.data?.authUrl ?? "";
> 155 |       expect(url).toContain("/api/social-media/fake-consent");
      |                   ^ Error: expect(received).toContain(expected) // indexOf
  156 |       expect(url).toContain(`method=${method}`);
  157 |       const html = await fakeConsentPage(url);
  158 |       for (const s of expected) expect(html).toContain(s);
  159 |       expect(html).toContain("cancel");
  160 |     }
  161 |     // Bad requests: unknown door, no scope, both scopes.
  162 |     expect(
  163 |       (
  164 |         await startConnect(ownerToken, "myspace" as never, {
  165 |           restaurantId: rid,
  166 |         })
  167 |       ).status
  168 |     ).toBe(400);
  169 |     const none = await apiRequestRaw(
  170 |       "POST",
  171 |       "/api/social-media/connect/facebook",
  172 |       {},
  173 |       ownerToken
  174 |     );
  175 |     expect(none.status).toBe(400);
  176 |     const both = await apiRequestRaw(
  177 |       "POST",
  178 |       "/api/social-media/connect/facebook",
  179 |       { restaurantId: rid, groupId: rid },
  180 |       ownerToken
  181 |     );
  182 |     expect(both.status).toBe(400);
  183 |   });
  184 | 
  185 |   test("TC-2385: Instagram door — consent, session lists the account (no tokens), confirm connects it", async () => {
  186 |     const id = await sessionVia("instagram", "pageWithInstagram");
  187 | 
  188 |     const session = await getSession(ownerToken, id);
  189 |     expect(session.status).toBe(200);
  190 |     const body = session.data.data;
  191 |     expect(body?.found).toHaveLength(1);
  192 |     expect(body?.found[0]).toMatchObject({
  193 |       key: "ig:fake-ig-1",
  194 |       platform: "INSTAGRAM_BUSINESS",
  195 |       platformAccountId: "fake-ig-1",
  196 |       problem: null,
  197 |     });
  198 |     expect(body?.signedInAs).toBe("@fake_ig_1");
  199 |     // A session never carries a token.
  200 |     expect(JSON.stringify(session.data)).not.toMatch(/token/i);
  201 |     // Reading it connects nothing yet.
  202 |     expect(await fakeAccounts()).toHaveLength(0);
  203 | 
  204 |     const confirm = await confirmSession(ownerToken, id, {
  205 |       keys: ["ig:fake-ig-1"],
  206 |     });
  207 |     expect(confirm.status).toBe(200);
  208 |     expect(confirm.data.data?.connected).toBe(1);
  209 | 
  210 |     const accounts = await fakeAccounts();
  211 |     expect(accounts).toHaveLength(1);
  212 |     expect(accounts[0]).toMatchObject({
  213 |       platform: "INSTAGRAM_BUSINESS",
  214 |       platformAccountId: "fake-ig-1",
  215 |       platformAccountName: "Fake IG 1",
  216 |       connectedVia: "INSTAGRAM",
  217 |       needsReconnect: false,
  218 |     });
  219 |     // The list never leaks the stored token.
  220 |     expect(JSON.stringify(accounts)).not.toMatch(/accessToken|fake-token/);
  221 | 
  222 |     // A session is single-use.
  223 |     const again = await confirmSession(ownerToken, id, {
  224 |       keys: ["ig:fake-ig-1"],
  225 |     });
  226 |     expect(again.status).toBe(410);
  227 |     expect(again.data.error).toBe("expired");
  228 | 
  229 |     // Disconnect it: the row leaves the list.
  230 |     const gone = await disconnect(
  231 |       ownerToken,
  232 |       (accounts[0] as SocialAccount).id
  233 |     );
  234 |     expect(gone.status).toBe(200);
  235 |     expect(await fakeAccounts()).toHaveLength(0);
  236 |   });
  237 | 
  238 |   test("TC-2386: Instagram door — a personal Instagram, a Meta error and a cancel each land on an error redirect and connect nothing", async () => {
  239 |     const cases: Array<[string, string]> = [
  240 |       ["instagramPersonal", "personalInstagram"],
  241 |       ["metaError", "metaError"],
  242 |       ["cancel", "cancelled"],
  243 |     ];
  244 |     for (const [scenario, code] of cases) {
  245 |       const out = await connectVia(ownerToken, "instagram", rid, scenario);
  246 |       expect({ scenario, status: out.status }).toEqual({
  247 |         scenario,
  248 |         status: 302,
  249 |       });
  250 |       expect(out.connectError, `${scenario}: ${out.location}`).toBe(code);
  251 |       expect(out.connect).toBeUndefined();
  252 |       // The owner lands back on the restaurant's Social accounts tab.
  253 |       expect(out.location).toContain(`/restaurant/restaurantId/${rid}/`);
  254 |       expect(out.location).toContain("tab=social-accounts");
  255 |     }
```