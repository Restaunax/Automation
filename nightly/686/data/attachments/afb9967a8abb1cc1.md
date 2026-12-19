# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/owner/api-pay-at-table.spec.ts >> Pay at the table — the guest's phone, on QA (API) >> TC-688: the receipt email — once per payment, English and Spanish @email
- Location: tests/dashboard/owner/api-pay-at-table.spec.ts:1013:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 404
Received: 409
```

# Test source

```ts
  966  |       passProcessingFeeToCustomer: false,
  967  |     });
  968  |     expect(off.status).toBe(200);
  969  |   });
  970  | 
  971  |   test('TC-687: first to pay wins — two phones on "everything left": one captured, the other released', async () => {
  972  |     const a = await intent(tokens.C3, { mode: "REST" });
  973  |     const b = await intent(tokens.C3, { mode: "REST" });
  974  |     expect(a.paymentIntentId).not.toBe(b.paymentIntentId);
  975  |     // A PENDING phone payment reserves nothing: both could be created.
  976  |     await authorize(a, await cardPm("tok_visa"));
  977  |     await authorize(b, await cardPm("tok_visa"));
  978  | 
  979  |     const first = await confirm(tokens.C3, a);
  980  |     expect(first.status, JSON.stringify(first.data)).toBe(200);
  981  |     expect((first.data.data as Rec).closed).toBe(true);
  982  |     c3WinnerLeg = String(((first.data.data as Rec).leg as Rec).id);
  983  | 
  984  |     const second = await confirm(tokens.C3, b);
  985  |     // Refused either way: if closing the check already released the loser's
  986  |     // authorization it answers NOT_READY (the intent is cancelled); if not,
  987  |     // the apply cancels it now and says so.
  988  |     expect(second.status, JSON.stringify(second.data)).toBe(409);
  989  |     if (second.data.code === "NOT_READY") {
  990  |       expect(JSON.stringify(second.data)).toContain("canceled");
  991  |     } else {
  992  |       expect(second.data.released).toBe("CANCELLED");
  993  |       expect((second.data.bill as Rec).status).toBe("CLOSED");
  994  |     }
  995  |     expect((await piStatus(a)).status).toBe("succeeded");
  996  |     expect((await piStatus(b)).status).toBe("canceled");
  997  | 
  998  |     // A paid check takes no more money; its table is free.
  999  |     const late = await checkPayRaw("POST", tokens.C3, "/intent", {
  1000 |       mode: "REST",
  1001 |       idempotencyKey: newKey(),
  1002 |     });
  1003 |     expect(late.status).toBe(409);
  1004 |     expect(late.data.code).toBe("CHECK_CLOSED");
  1005 |     const closed = await bill(tokens.C3);
  1006 |     expect(closed.status).toBe("CLOSED");
  1007 |     expect((closed.payments as Rec[]).length).toBe(1);
  1008 |     const tables = await getTabletTablesRaw(tablet);
  1009 |     const t3 = tables.data.tables?.find((t) => t.name === "T3");
  1010 |     expect(t3?.openChecks ?? []).toHaveLength(0);
  1011 |   });
  1012 | 
  1013 |   test("TC-688: the receipt email — once per payment, English and Spanish @email", async () => {
  1014 |     test.skip(
  1015 |       !process.env.MAILPIT_BASE_URL,
  1016 |       "MAILPIT_BASE_URL not set (Mailpit sandbox)"
  1017 |     );
  1018 |     const enTo = generateUserEmail("pat-en");
  1019 |     const en = await checkPayRaw("POST", tokens.C0, "/receipt", {
  1020 |       legId: c0Leg(0),
  1021 |       email: enTo,
  1022 |     });
  1023 |     expect(en.status, JSON.stringify(en.data)).toBe(200);
  1024 |     expect(en.data.message).toBe(`Receipt sent to ${enTo}.`);
  1025 |     const enMail = await waitForEmail(enTo, {
  1026 |       subjectPattern: /^Your receipt from /,
  1027 |       timeoutMs: 60_000,
  1028 |     });
  1029 |     expect(enMail.subject).toBe(`Your receipt from ${restaurantName}`);
  1030 |     expect(enMail.html_body).toContain("$34.50");
  1031 | 
  1032 |     const again = await checkPayRaw("POST", tokens.C0, "/receipt", {
  1033 |       legId: c0Leg(0),
  1034 |       email: generateUserEmail("pat-en2"),
  1035 |     });
  1036 |     expect(again.status).toBe(409);
  1037 |     expect(again.data.code).toBe("RECEIPT_ALREADY_SENT");
  1038 | 
  1039 |     const esTo = generateUserEmail("pat-es");
  1040 |     const es = await checkPayRaw(
  1041 |       "POST",
  1042 |       tokens.C0,
  1043 |       "/receipt",
  1044 |       { legId: c0Leg(1), email: esTo },
  1045 |       ES
  1046 |     );
  1047 |     expect(es.status, JSON.stringify(es.data)).toBe(200);
  1048 |     expect(es.data.message).toBe(`Recibo enviado a ${esTo}.`);
  1049 |     const esMail = await waitForEmail(esTo, {
  1050 |       subjectPattern: /^Tu recibo de /,
  1051 |       timeoutMs: 60_000,
  1052 |     });
  1053 |     expect(esMail.subject).toBe(`Tu recibo de ${restaurantName}`);
  1054 |     expect(esMail.html_body).toContain("$17.50");
  1055 | 
  1056 |     const badEmail = await checkPayRaw("POST", tokens.C0, "/receipt", {
  1057 |       legId: c0Leg(2),
  1058 |       email: "not-an-email",
  1059 |     });
  1060 |     expect(badEmail.status).toBe(400);
  1061 |     expect(badEmail.data.code).toBe("EMAIL_INVALID");
  1062 |     const noLeg = await checkPayRaw("POST", tokens.C0, "/receipt", {
  1063 |       legId: c0Leg(0).replace(/.$/, "0"),
  1064 |       email: generateUserEmail("pat-x"),
  1065 |     });
> 1066 |     expect(noLeg.status).toBe(404);
       |                          ^ Error: expect(received).toBe(expected) // Object.is equality
  1067 | 
  1068 |     await payAtTableSettingsRaw(ownerToken, restaurantId, "PUT", {
  1069 |       settings: { enabled: true, collectReceiptEmail: false },
  1070 |     });
  1071 |     const off = await checkPayRaw("POST", tokens.C0, "/receipt", {
  1072 |       legId: c0Leg(2),
  1073 |       email: generateUserEmail("pat-off"),
  1074 |     });
  1075 |     expect(off.status).toBe(400);
  1076 |     expect(off.data.code).toBe("RECEIPTS_OFF");
  1077 |     await payAtTableSettingsRaw(ownerToken, restaurantId, "PUT", {
  1078 |       settings: { enabled: true },
  1079 |     });
  1080 |   });
  1081 | 
  1082 |   test("TC-689: earn points — a reward code for this payment (split) or the whole check (one payer)", async () => {
  1083 |     const before = await checkPayRaw("POST", tokens.C0, "/reward-claim", {
  1084 |       legId: c0Leg(2),
  1085 |     });
  1086 |     expect(before.status).toBe(200);
  1087 |     expect((before.data.data as Rec).eligible).toBe(false);
  1088 |     expect((before.data.data as Rec).reason).toBe("NO_PROGRAM");
  1089 | 
  1090 |     const program = await createRewardProgramRaw(adminToken, {
  1091 |       pointsPerDollar: 1,
  1092 |       pointsPerRedemption: 100,
  1093 |       redemptionValue: 5,
  1094 |       isActive: true,
  1095 |       participatingRestaurants: [{ restaurantId }],
  1096 |       receiptClaimEnabled: true,
  1097 |     });
  1098 |     expect([200, 201]).toContain(program.status);
  1099 | 
  1100 |     // A split check: Cal's own payment gets its own code.
  1101 |     const cal = await checkPayRaw("POST", tokens.C0, "/reward-claim", {
  1102 |       legId: c0Leg(2),
  1103 |     });
  1104 |     expect(cal.status, JSON.stringify(cal.data)).toBe(200);
  1105 |     const calD = cal.data.data as Rec;
  1106 |     expect(calD.eligible).toBe(true);
  1107 |     expect(String(calD.url)).toContain(`/claim?code=${calD.code}`);
  1108 |     // Asking again gives the same code (a reprint), never a second one.
  1109 |     const calAgain = await checkPayRaw("POST", tokens.C0, "/reward-claim", {
  1110 |       legId: c0Leg(2),
  1111 |     });
  1112 |     expect((calAgain.data.data as Rec).code).toBe(calD.code);
  1113 |     const dee = await checkPayRaw("POST", tokens.C0, "/reward-claim", {
  1114 |       legId: c0Leg(3),
  1115 |     });
  1116 |     expect((dee.data.data as Rec).code).not.toBe(calD.code);
  1117 | 
  1118 |     // One phone paid all of C3: the whole check's code.
  1119 |     const one = await checkPayRaw("POST", tokens.C3, "/reward-claim", {
  1120 |       legId: c3WinnerLeg,
  1121 |     });
  1122 |     expect(one.status, JSON.stringify(one.data)).toBe(200);
  1123 |     expect((one.data.data as Rec).eligible).toBe(true);
  1124 | 
  1125 |     await payAtTableSettingsRaw(ownerToken, restaurantId, "PUT", {
  1126 |       settings: { enabled: true, offerRewards: false },
  1127 |     });
  1128 |     const off = await checkPayRaw("POST", tokens.C0, "/reward-claim", {
  1129 |       legId: c0Leg(0),
  1130 |     });
  1131 |     expect(off.status).toBe(400);
  1132 |     expect(off.data.code).toBe("REWARDS_OFF");
  1133 |     await payAtTableSettingsRaw(ownerToken, restaurantId, "PUT", {
  1134 |       settings: { enabled: true },
  1135 |     });
  1136 |   });
  1137 | 
  1138 |   test("TC-690: after a phone pays for items the POS can't remove them or change the discount; the check still closes", async () => {
  1139 |     const b = await bill(tokens.C1);
  1140 |     const salad = line(b, "Salad");
  1141 |     const pizza = line(b, "Pizza");
  1142 | 
  1143 |     // One salad, and one third of the pizza, paid by phone.
  1144 |     const s = await pay(tokens.C1, {
  1145 |       mode: "ITEMS",
  1146 |       items: [{ lineKind: salad.kind, lineId: salad.id, unitIndex: 0 }],
  1147 |     });
  1148 |     expect(s.done.closed).toBe(false);
  1149 |     const p = await pay(tokens.C1, {
  1150 |       mode: "ITEMS",
  1151 |       items: [
  1152 |         { lineKind: pizza.kind, lineId: pizza.id, unitIndex: 0, parts: 3 },
  1153 |       ],
  1154 |     });
  1155 |     const mid = p.done.bill as Rec;
  1156 |     const pizzaUnit = (line(mid, "Pizza").units as Rec[])[0];
  1157 |     expect(pizzaUnit).toMatchObject({ parts: 3, paidParts: 1, unpaidParts: 2 });
  1158 | 
  1159 |     // The pizza is already split in thirds: halves are refused.
  1160 |     const halves = await quote(tokens.C1, {
  1161 |       mode: "ITEMS",
  1162 |       items: [
  1163 |         { lineKind: pizza.kind, lineId: pizza.id, unitIndex: 0, parts: 2 },
  1164 |       ],
  1165 |     });
  1166 |     expect(halves.status).toBe(409);
```