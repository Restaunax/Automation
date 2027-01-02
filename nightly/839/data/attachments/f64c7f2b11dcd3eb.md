# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/owner/api-ordering-pause.spec.ts >> Owner — pausing orders and pausing Uber Eats on its own (API) >> TC-2419: an Uber Eats order during the Uber Eats pause is refused; after resume one is taken
- Location: tests/dashboard/owner/api-ordering-pause.spec.ts:793:9

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: "STORE_CLOSED"
Received: "OTHER"
```

# Test source

```ts
  721 |           expect(await pushesSince(since)).toEqual([]);
  722 |           await refusedNow();
  723 |           viewOf(
  724 |             await resumeMarketplaceOrdersRaw(ownerToken, restaurantId, uberId)
  725 |           );
  726 |           await expectLastPush("ONLINE", null);
  727 |         }
  728 |       );
  729 | 
  730 |       await allure.step(
  731 |         "The box lengthens a shorter Uber Eats pause to the main end",
  732 |         async () => {
  733 |           const short = uberRow(
  734 |             viewOf(
  735 |               await pauseMarketplaceOrdersRaw(
  736 |                 ownerToken,
  737 |                 restaurantId,
  738 |                 uberId,
  739 |                 {
  740 |                   choice: "MINUTES_30",
  741 |                 }
  742 |               )
  743 |             )
  744 |           ).pausedUntil;
  745 |           const view = viewOf(
  746 |             await pauseOrderingRaw(ownerToken, restaurantId, {
  747 |               choice: "MINUTES_60",
  748 |               alsoPauseMarketplaces: [uberId],
  749 |             })
  750 |           );
  751 |           const row = uberRow(view);
  752 |           expect(ms(row.pausedUntil)).toBeGreaterThan(ms(short));
  753 |           expect(row.pausedUntil).toBe(view.pausedUntil);
  754 |           await expectLastPush("OFFLINE", view.pausedUntil);
  755 |           viewOf(await resumeOrderingRaw(ownerToken, restaurantId));
  756 |           viewOf(
  757 |             await resumeMarketplaceOrdersRaw(ownerToken, restaurantId, uberId)
  758 |           );
  759 |         }
  760 |       );
  761 | 
  762 |       await allure.step(
  763 |         "`true` with Until I turn it back on pauses the store with no end",
  764 |         async () => {
  765 |           const view = viewOf(
  766 |             await pauseOrderingRaw(ownerToken, restaurantId, {
  767 |               choice: "UNTIL_RESUMED",
  768 |               alsoPauseMarketplaces: true,
  769 |             })
  770 |           );
  771 |           expect(view.pausedUntil).toBeNull();
  772 |           expect(uberRow(view)).toMatchObject({
  773 |             mode: "PAUSED",
  774 |             pausedUntil: null,
  775 |             headline: "Uber Eats orders paused until you turn it back on",
  776 |           });
  777 |           await expectLastPush("OFFLINE", null);
  778 |           const resumed = viewOf(
  779 |             await resumeOrderingRaw(ownerToken, restaurantId)
  780 |           );
  781 |           expect(uberRow(resumed).mode).toBe("PAUSED");
  782 |           expect(resumed.resumeNote).toBe(
  783 |             "Uber Eats orders stay paused until you turn it back on, because the Uber Eats pause is still on."
  784 |           );
  785 |           viewOf(
  786 |             await resumeMarketplaceOrdersRaw(ownerToken, restaurantId, uberId)
  787 |           );
  788 |           await expectLastPush("ONLINE", null);
  789 |         }
  790 |       );
  791 |     });
  792 | 
  793 |     test("TC-2419: an Uber Eats order during the Uber Eats pause is refused; after resume one is taken", async () => {
  794 |       await allure.description(
  795 |         "With Uber Eats orders paused until turned back on (the restaurant itself open), an order the " +
  796 |           "fake Uber Eats sends is refused at the door: the e2e action answers 409 " +
  797 |           "MARKETPLACE_INGEST_STORE_NOT_ACCEPTING, the store got denyOrder STORE_CLOSED, and no order was " +
  798 |           "written. After Resume, the next one is taken and is an Uber Eats order."
  799 |       );
  800 |       const view = viewOf(
  801 |         await pauseMarketplaceOrdersRaw(ownerToken, restaurantId, uberId, {
  802 |           choice: "UNTIL_RESUMED",
  803 |         })
  804 |       );
  805 |       expect(uberRow(view).mode).toBe("PAUSED");
  806 |       expect(view.state).toBe("OPEN");
  807 |       const before = (await listOrders(ownerToken, restaurantId)).totalCount;
  808 |       const since = new Date().toISOString();
  809 | 
  810 |       await allure.step("Refused while Uber Eats is paused", async () => {
  811 |         const res = await injectMarketplaceOrderRaw(adminToken, {
  812 |           restaurantId,
  813 |           fulfillment: "PICKUP",
  814 |         });
  815 |         expect(res.status, JSON.stringify(res.data)).toBe(409);
  816 |         expect(res.data.error).toBe("MARKETPLACE_INGEST_STORE_NOT_ACCEPTING");
  817 |         const denials = (await fakeStoreCalls(uberStore)).filter(
  818 |           (c) => c.method === "denyOrder" && c.at >= since
  819 |         );
  820 |         expect(denials, JSON.stringify(denials)).toHaveLength(1);
> 821 |         expect(denials[0]?.args.reason).toBe("STORE_CLOSED");
      |                                         ^ Error: expect(received).toBe(expected) // Object.is equality
  822 |         expect((await listOrders(ownerToken, restaurantId)).totalCount).toBe(
  823 |           before
  824 |         );
  825 |       });
  826 | 
  827 |       await allure.step("Taken after Resume", async () => {
  828 |         viewOf(
  829 |           await resumeMarketplaceOrdersRaw(ownerToken, restaurantId, uberId)
  830 |         );
  831 |         const res = await injectMarketplaceOrderRaw(adminToken, {
  832 |           restaurantId,
  833 |           fulfillment: "PICKUP",
  834 |         });
  835 |         expect(res.status, JSON.stringify(res.data)).toBe(200);
  836 |         const orderId = res.data.data?.orderId ?? "";
  837 |         const order = await getOrderByIdRaw(ownerToken, orderId);
  838 |         expect(order.status, JSON.stringify(order.data)).toBe(200);
  839 |         expect(
  840 |           (order.data as { externalPlatform?: string }).externalPlatform
  841 |         ).toBe("UBER_EATS");
  842 |         expect((await listOrders(ownerToken, restaurantId)).totalCount).toBe(
  843 |           before + 1
  844 |         );
  845 |       });
  846 |     });
  847 | 
  848 |     test("TC-2421: a manager may not hand Uber Eats orders to the Uber tablet; the owner may, and that ends the Uber Eats pause", async () => {
  849 |       test.skip(
  850 |         !MAILPIT,
  851 |         "MAILPIT_BASE_URL not set: the manager is invited by email"
  852 |       );
  853 |       test.setTimeout(300_000);
  854 |       await allure.description(
  855 |         "A real restaurant manager (invite → Mailpit → register → made a manager) may pause and resume " +
  856 |           "Uber Eats orders, and reads canConnect false (the card greys the hand-over button for them). " +
  857 |           "Handing the orders to the Uber tablet answers them 404: the connection lookup excludes " +
  858 |           "managers, so it is refused before the owner check (the answer Disconnect gives a manager, " +
  859 |           "TC-2410); the Uber Eats pause and the connection are untouched. The owner, with Uber Eats " +
  860 |           "paused, hands them over on the fake Uber Eats store: 200, the store is first told ONLINE with " +
  861 |           "no end (our OFFLINE undone), then switched off (`disable`); the connection reads PAUSED with " +
  862 |           "the integration off, its row ON_MARKETPLACE_TABLET with no pause and no choices, and a pause " +
  863 |           "there is refused in words. Taking them back switches the store on again (`enable`, " +
  864 |           "`provision`): CONNECTED, TAKING_ORDERS, no pause."
  865 |       );
  866 |       const managerEmail = `auto-pausemgr-${runId}@${EMAIL_DOMAIN}`;
  867 |       const managerPassword = `Automation!Mgr-${runId}`;
  868 |       await createRestaurantManager({
  869 |         adminToken,
  870 |         ownerToken,
  871 |         restaurantId,
  872 |         email: managerEmail,
  873 |         password: managerPassword,
  874 |         firstName: "Mona",
  875 |         lastName: "Manager",
  876 |         tag: "[ordering-pause]",
  877 |       });
  878 |       const manager = (await apiLogin(managerEmail, managerPassword))
  879 |         .accessToken;
  880 | 
  881 |       const rowOf = (view: OrderingStatusView) =>
  882 |         view.marketplaces.find((r) => r.connectionId === uberId);
  883 |       const connection = async () =>
  884 |         (
  885 |           (await connectionsRaw(ownerToken, restaurantId)).data.connections ??
  886 |           []
  887 |         )
  888 |           .map((c) => c as typeof c & { integrationEnabled?: boolean })
  889 |           .find((c) => c.id === uberId);
  890 |       /** The provisioning calls the fake Uber Eats store got since `at`. */
  891 |       const provisioningSince = async (at: string) =>
  892 |         (await fakeStoreCalls(uberStore))
  893 |           .filter(
  894 |             (c) =>
  895 |               ["disable", "enable", "provision"].includes(c.method) &&
  896 |               c.at >= at
  897 |           )
  898 |           .map((c) => c.method);
  899 | 
  900 |       await allure.step(
  901 |         "The manager pauses Uber Eats orders, and may not hand them to the Uber tablet",
  902 |         async () => {
  903 |           const paused = viewOf(
  904 |             await pauseMarketplaceOrdersRaw(manager, restaurantId, uberId, {
  905 |               choice: "UNTIL_RESUMED",
  906 |             })
  907 |           );
  908 |           expect(rowOf(paused)?.mode).toBe("PAUSED");
  909 |           const theirList = await connectionsRaw(manager, restaurantId);
  910 |           expect(theirList.status, JSON.stringify(theirList.data)).toBe(200);
  911 |           expect(theirList.data.canConnect).toBe(false);
  912 | 
  913 |           const since = new Date().toISOString();
  914 |           const res = await handOverToTabletRaw(manager, uberId);
  915 |           // 404, not 403 NOT_RESTAURANT_OWNER: loadConnectionForUser asks
  916 |           // ensureRestaurantAccess, which a manager doesn't pass, so the
  917 |           // connection is "not found" for them before the owner check runs.
  918 |           expect(res.status, JSON.stringify(res.data)).toBe(404);
  919 |           expect(res.data.error).toBe("connection not found");
  920 |           expect(rowOf(await status())?.mode).toBe("PAUSED");
  921 |           expect(await connection()).toMatchObject({
```