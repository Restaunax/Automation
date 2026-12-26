# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/owner/27-order-breakdown.spec.ts >> Order money breakdown — one order, every surface >> TC-898: a wind order with a free item, points, a gift card and a tip reads the same money lines at checkout and on the confirmation page
- Location: tests/dashboard/owner/27-order-breakdown.spec.ts:268:7

# Error details

```
Error: [wind checkout vs its own /quote breakdown] money lines differ from the backend breakdown
  expected: Subtotal = 24.00 | AUTO Breakdown free cookie 904fd4e9 = -4.00 | Rewards (100 pts) = -5.00 | Tax = 1.31 | Tip = 3.60 | Processing fee = 0.29 | Total = 20.20 | Gift card = -10.00 | Charged = 10.20
  actual:   Subtotal = 24.00 | AUTO Breakdown free cookie 904fd4e9 = -4.00 | Rewards (100 pts) = -5.00 | Tax = 1.31 | Tip = 3.60 | Processing fee = 0.29 | Total = 20.20 | Gift card = -10.00 | Credit card total = 10.20
```

# Test source

```ts
  212 |   s
  213 |     .replace(/&nbsp;/g, " ")
  214 |     .replace(/&#x27;|&#39;|&apos;/g, "'")
  215 |     .replace(/&quot;/g, '"')
  216 |     .replace(/&lt;/g, "<")
  217 |     .replace(/&gt;/g, ">")
  218 |     .replace(/&#x3D;/g, "=")
  219 |     .replace(/&#x60;/g, "`")
  220 |     .replace(/&minus;/g, "−")
  221 |     .replace(/&times;/g, "×")
  222 |     .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) =>
  223 |       String.fromCodePoint(parseInt(h, 16))
  224 |     )
  225 |     .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
  226 |     .replace(/&amp;/g, "&");
  227 | 
  228 | const cellText = (html: string) =>
  229 |   decodeEntities(html.replace(/<[^>]*>/g, ""))
  230 |     .replace(/\s+/g, " ")
  231 |     .trim();
  232 | 
  233 | /**
  234 |  * Money rows of a confirmation email's HTML, in order. Parses the totals table
  235 |  * of `_partials/breakdownTotals.html` (the `width="280"` table): every `<tr>`
  236 |  * with a label `<td>` and an `e-money` `<td>`. Info rows (one `colspan` cell)
  237 |  * and rule/spacer rows have no money cell and are skipped. Refund lines and
  238 |  * "Net paid" follow the totals in the same table.
  239 |  */
  240 | export function readEmailLines(html: string): Line[] {
  241 |   const table = /<table[^>]*\bwidth="280"[^>]*>([\s\S]*?)<\/table>/i.exec(html);
  242 |   if (!table) {
  243 |     throw new Error(
  244 |       'readEmailLines: no totals table (width="280") in the email'
  245 |     );
  246 |   }
  247 |   const lines: Line[] = [];
  248 |   for (const row of (table[1] ?? "").matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
  249 |     const cells = [...(row[1] ?? "").matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/gi)];
  250 |     const money = cells.find((c) => /\be-money\b/.test(c[1] ?? ""));
  251 |     if (!money || cells.length < 2) continue;
  252 |     const label = cellText(cells[0]?.[2] ?? "");
  253 |     lines.push({ label, amount: normaliseMoney(cellText(money[2] ?? "")) });
  254 |   }
  255 |   return lines;
  256 | }
  257 | 
  258 | /**
  259 |  * The name cell of every item row in a confirmation email, in order: the
  260 |  * first `<td>` of each `<tbody>` row of `_partials/breakdownItems.html` (the
  261 |  * `role="table"` table). An item's markerLabel badge sits in that cell after
  262 |  * the name, so a free item reads "<name> Free". Modifier rows ("+ Bacon") are
  263 |  * returned too; callers look for the row they care about.
  264 |  */
  265 | export function readEmailItemNames(html: string): string[] {
  266 |   const table =
  267 |     /<table[^>]*\brole="table"[^>]*>[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/i.exec(
  268 |       html
  269 |     );
  270 |   if (!table) {
  271 |     throw new Error('readEmailItemNames: no item table (role="table")');
  272 |   }
  273 |   const names: string[] = [];
  274 |   for (const row of (table[1] ?? "").matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
  275 |     const first = /<td[^>]*>([\s\S]*?)<\/td>/i.exec(row[1] ?? "");
  276 |     if (first) names.push(cellText(first[1] ?? ""));
  277 |   }
  278 |   return names;
  279 | }
  280 | 
  281 | /**
  282 |  * Deep-compare ordered (label, amount) pairs against the oracle. Labels are
  283 |  * compared case-insensitively (a surface may upper-case TOTAL); kinds are not
  284 |  * compared because not every surface exposes them. An empty list on either
  285 |  * side fails, naming the surface: a reader that found nothing must not pass.
  286 |  */
  287 | export function assertSameLines(
  288 |   expected: Line[],
  289 |   actual: Line[],
  290 |   surfaceName: string
  291 | ): void {
  292 |   if (actual.length === 0) {
  293 |     throw new Error(
  294 |       `[${surfaceName}] read ZERO money lines (selector/markup drift?); expected ${expected.length}`
  295 |     );
  296 |   }
  297 |   if (expected.length === 0) {
  298 |     throw new Error(
  299 |       `[${surfaceName}] the expected (oracle) line list is empty`
  300 |     );
  301 |   }
  302 |   const show = (ls: Line[]) =>
  303 |     ls.map((l) => `${l.label} = ${l.amount.toFixed(2)}`).join(" | ");
  304 |   const same =
  305 |     expected.length === actual.length &&
  306 |     expected.every(
  307 |       (e, i) =>
  308 |         normLabel(e.label) === normLabel(actual[i]?.label ?? "") &&
  309 |         cents(e.amount) === cents(actual[i]?.amount ?? NaN)
  310 |     );
  311 |   if (!same) {
> 312 |     throw new Error(
      |           ^ Error: [wind checkout vs its own /quote breakdown] money lines differ from the backend breakdown
  313 |       `[${surfaceName}] money lines differ from the backend breakdown\n  expected: ${show(expected)}\n  actual:   ${show(actual)}`
  314 |     );
  315 |   }
  316 | }
  317 | 
  318 | /**
  319 |  * The contract invariants over a kind-bearing line list:
  320 |  *  (b) the lines before TOTAL add up to TOTAL;
  321 |  *  (c) TOTAL plus the tenders (GIFT_CARD, STORE_CREDIT, negative) = CHARGED,
  322 |  *      and CHARGED exists exactly when a tender does;
  323 |  *  (a) optional: the item amounts add up to SUBTOTAL.
  324 |  * Tolerance is one cent. Every error is prefixed with `[surfaceName]`.
  325 |  */
  326 | export function assertSums(
  327 |   lines: Line[],
  328 |   surfaceName: string,
  329 |   opts: { items?: { amount: number }[] } = {}
  330 | ): void {
  331 |   const fail: (msg: string) => never = (msg) => {
  332 |     throw new Error(`[${surfaceName}] ${msg}`);
  333 |   };
  334 |   if (lines.length === 0) fail("assertSums: empty line list");
  335 |   const iTotal = lines.findIndex((l) => l.kind === "TOTAL");
  336 |   if (iTotal < 0) fail("assertSums: no TOTAL line");
  337 |   const total = lines[iTotal]?.amount ?? NaN;
  338 |   const before = lines.slice(0, iTotal).reduce((s, l) => s + l.amount, 0);
  339 |   if (Math.abs(cents(before) - cents(total)) > 1) {
  340 |     fail(
  341 |       `(b) lines before TOTAL sum to ${before.toFixed(2)}, TOTAL is ${total.toFixed(2)}`
  342 |     );
  343 |   }
  344 |   const after = lines.slice(iTotal + 1);
  345 |   const tenders = after
  346 |     .filter((l) => l.kind === "GIFT_CARD" || l.kind === "STORE_CREDIT")
  347 |     .reduce((s, l) => s + l.amount, 0);
  348 |   const charged = after.find((l) => l.kind === "CHARGED");
  349 |   if (tenders !== 0 && !charged) {
  350 |     fail("(c) a tender was used but there is no CHARGED line");
  351 |   }
  352 |   if (charged && Math.abs(cents(total + tenders) - cents(charged.amount)) > 1) {
  353 |     fail(
  354 |       `(c) TOTAL ${total.toFixed(2)} + tenders ${tenders.toFixed(2)} != CHARGED ${charged.amount.toFixed(2)}`
  355 |     );
  356 |   }
  357 |   if (opts.items) {
  358 |     const sub = lines.find((l) => l.kind === "SUBTOTAL");
  359 |     if (!sub) fail("(a) no SUBTOTAL line to compare the items to");
  360 |     const sum = opts.items.reduce((s, i) => s + i.amount, 0);
  361 |     if (Math.abs(cents(sum) - cents(sub.amount)) > 1) {
  362 |       fail(
  363 |         `(a) items sum to ${sum.toFixed(2)}, SUBTOTAL is ${sub.amount.toFixed(2)}`
  364 |       );
  365 |     }
  366 |   }
  367 | }
  368 | 
```