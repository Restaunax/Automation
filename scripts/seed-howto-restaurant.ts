/**
 * Mint "The Copper Fern", a realistic QA restaurant for the reservations /
 * tables test pass and the public how-to videos (restaunax-web docs/how-to/).
 *
 * Everything shown on screen in a how-to must look real and be made up:
 * believable restaurant, staff, floor, menu and guests; guest phones use the
 * fictional 555 area code (never texts a real person; viewers read it as fake).
 *
 *   npx tsx scripts/seed-howto-restaurant.ts                       # mint (Charleston, Eastern)
 *   npx tsx scripts/seed-howto-restaurant.ts --location=honolulu   # mint in Hawaii time
 *   npx tsx scripts/seed-howto-restaurant.ts --bookings            # re-seed bookings only
 *   npx tsx scripts/seed-howto-restaurant.ts --fresh               # a restaurant on its first day:
 *                 add-on on, but table service off and no floor, booking
 *                 hours or bookings (the portal setup guides record from here)
 *   … --tonight   also: bookings over the next few hours (restaurant-local)
 *                 and open checks on tables 3, 6 and B3, so the floor and
 *                 host stand look like a service in progress
 *
 * --location exists for RECORDING: the host stand only looks like a dinner
 * service when it's evening where the restaurant is, so pick the location
 * whose evening is now (and set the emulator's timezone to match).
 *
 * Writes .howto-restaurant.tmp.json (git-ignored via *.tmp.json): ids, owner
 * login, device names + codes, staff PINs. QA only — refuses any other host.
 */
import * as dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";

dotenv.config({ path: path.resolve(__dirname, "..", ".env") });

const LOCATIONS = {
  charleston: {
    tz: "America/New_York",
    street: "214 Meeting Street",
    city: "Charleston",
    state: "SC",
    zipCode: "29401",
    phone: "8435550142",
  },
  honolulu: {
    tz: "Pacific/Honolulu",
    street: "1450 Kapiolani Boulevard",
    city: "Honolulu",
    state: "HI",
    zipCode: "96814",
    phone: "8085550142",
  },
} as const;
const locArg =
  process.argv.find((a) => a.startsWith("--location="))?.slice(11) ??
  "charleston";
if (!(locArg in LOCATIONS))
  throw new Error(
    `--location must be one of ${Object.keys(LOCATIONS).join(", ")}`
  );
const LOC = LOCATIONS[locArg as keyof typeof LOCATIONS];
const FRESH = process.argv.includes("--fresh");
/** --tag=pos writes .howto-restaurant-pos.tmp.json, so a second restaurant doesn't overwrite the first's logins. */
const TAG = process.argv.find((a) => a.startsWith("--tag="))?.slice(6) ?? "";
const OUT = path.resolve(
  __dirname,
  "..",
  `.howto-restaurant${locArg === "charleston" ? "" : `-${locArg}`}${FRESH ? "-fresh" : ""}${TAG ? `-${TAG}` : ""}.tmp.json`
);
const TZ = LOC.tz;

type Json = Record<string, any>;

const STAFF: {
  first: string;
  last: string;
  role: "STAFF" | "SHIFT_LEAD" | "MANAGER";
  job: string;
  pin: string;
}[] = [
  {
    first: "Daniel",
    last: "Okafor",
    role: "MANAGER",
    job: "Manager",
    pin: "7391",
  },
  { first: "Priya", last: "Shah", role: "STAFF", job: "Host", pin: "2846" },
  { first: "Marcus", last: "Bell", role: "STAFF", job: "Host", pin: "5179" },
  {
    first: "Sofia",
    last: "Alvarez",
    role: "STAFF",
    job: "Server",
    pin: "6328",
  },
  { first: "Jamal", last: "Carter", role: "STAFF", job: "Server", pin: "4952" },
  { first: "Hannah", last: "Kim", role: "STAFF", job: "Server", pin: "8164" },
  {
    first: "Leo",
    last: "Brennan",
    role: "SHIFT_LEAD",
    job: "Bartender",
    pin: "3725",
  },
];
const OWNER_PIN = "4173";

// Floor: grid units match the portal editor (20-unit snap). Sizes: 2-top 80,
// 4-top 100, 6-top 140x100, round 4-top 100 circle, high-top 70 circle.
const FLOOR: {
  section: string;
  color: string;
  tables: {
    name: string;
    cap: number;
    min: number;
    x: number;
    y: number;
    w: number;
    h: number;
    shape: "RECTANGLE" | "CIRCLE";
  }[];
}[] = [
  {
    section: "Main Dining",
    color: "#2E7D32",
    tables: [
      {
        name: "1",
        cap: 2,
        min: 1,
        x: 0,
        y: 0,
        w: 80,
        h: 80,
        shape: "RECTANGLE",
      },
      {
        name: "2",
        cap: 2,
        min: 1,
        x: 140,
        y: 0,
        w: 80,
        h: 80,
        shape: "RECTANGLE",
      },
      {
        name: "3",
        cap: 4,
        min: 2,
        x: 280,
        y: 0,
        w: 100,
        h: 100,
        shape: "RECTANGLE",
      },
      {
        name: "4",
        cap: 4,
        min: 2,
        x: 440,
        y: 0,
        w: 100,
        h: 100,
        shape: "RECTANGLE",
      },
      {
        name: "5",
        cap: 4,
        min: 2,
        x: 0,
        y: 180,
        w: 100,
        h: 100,
        shape: "CIRCLE",
      },
      {
        name: "6",
        cap: 4,
        min: 2,
        x: 160,
        y: 180,
        w: 100,
        h: 100,
        shape: "CIRCLE",
      },
      {
        name: "7",
        cap: 4,
        min: 2,
        x: 320,
        y: 180,
        w: 100,
        h: 100,
        shape: "RECTANGLE",
      },
      {
        name: "8",
        cap: 4,
        min: 2,
        x: 440,
        y: 180,
        w: 100,
        h: 100,
        shape: "RECTANGLE",
      },
      {
        name: "9",
        cap: 6,
        min: 4,
        x: 0,
        y: 360,
        w: 140,
        h: 100,
        shape: "RECTANGLE",
      },
      {
        name: "10",
        cap: 6,
        min: 4,
        x: 200,
        y: 360,
        w: 140,
        h: 100,
        shape: "RECTANGLE",
      },
    ],
  },
  {
    section: "Bar",
    color: "#6D4C41",
    tables: [
      { name: "B1", cap: 2, min: 1, x: 0, y: 0, w: 70, h: 70, shape: "CIRCLE" },
      {
        name: "B2",
        cap: 2,
        min: 1,
        x: 120,
        y: 0,
        w: 70,
        h: 70,
        shape: "CIRCLE",
      },
      {
        name: "B3",
        cap: 4,
        min: 2,
        x: 240,
        y: 0,
        w: 100,
        h: 100,
        shape: "RECTANGLE",
      },
      {
        name: "B4",
        cap: 4,
        min: 2,
        x: 380,
        y: 0,
        w: 100,
        h: 100,
        shape: "RECTANGLE",
      },
    ],
  },
  {
    section: "Patio",
    color: "#1565C0",
    tables: [
      {
        name: "P1",
        cap: 4,
        min: 2,
        x: 0,
        y: 0,
        w: 100,
        h: 100,
        shape: "CIRCLE",
      },
      {
        name: "P2",
        cap: 4,
        min: 2,
        x: 160,
        y: 0,
        w: 100,
        h: 100,
        shape: "CIRCLE",
      },
      {
        name: "P3",
        cap: 6,
        min: 3,
        x: 320,
        y: 0,
        w: 140,
        h: 100,
        shape: "RECTANGLE",
      },
      {
        name: "P4",
        cap: 8,
        min: 5,
        x: 0,
        y: 160,
        w: 180,
        h: 100,
        shape: "RECTANGLE",
      },
    ],
  },
];

const MENU: { group: string; items: [string, number, string][] }[] = [
  {
    group: "Starters",
    items: [
      ["Crispy Brussels Sprouts", 11, "Honey, chili, shaved parmesan"],
      ["Charred Octopus", 17, "Fingerling potatoes, salsa verde"],
      ["Burrata", 15, "Heirloom tomatoes, basil oil, grilled sourdough"],
      ["Shrimp & Grits Bites", 13, "Stone-ground grits, tasso gravy"],
    ],
  },
  {
    group: "Mains",
    items: [
      ["Pan-Seared Scallops", 34, "Sweet corn purée, brown butter"],
      ["Copper Fern Burger", 19, "Dry-aged beef, white cheddar, onion jam"],
      ["Braised Short Rib", 32, "Creamy polenta, red wine jus"],
      ["Roasted Half Chicken", 26, "Herb jus, seasonal vegetables"],
      ["Wild Mushroom Risotto", 24, "Arborio, truffle, parmesan"],
    ],
  },
  {
    group: "Desserts",
    items: [
      ["Chocolate Pot de Crème", 10, "Whipped cream, sea salt"],
      ["Bourbon Pecan Tart", 11, "Vanilla bean ice cream"],
    ],
  },
  {
    group: "Drinks",
    items: [
      ["House Old Fashioned", 14, "Bourbon, demerara, orange bitters"],
      ["Fern Spritz", 12, "Aperol, prosecco, grapefruit"],
      ["Sparkling Water", 4, "750 ml bottle"],
      ["Sweet Tea", 4, "Fresh brewed"],
    ],
  },
];

const GUESTS = [
  "Olivia Bennett",
  "James Whitaker",
  "Ava Thompson",
  "Noah Patel",
  "Mia Rodriguez",
  "Ethan Brooks",
  "Isabella Nguyen",
  "Lucas Ferreira",
  "Charlotte Hayes",
  "Benjamin Cole",
  "Amelia Foster",
  "Henry Walsh",
  "Grace Sullivan",
  "Samuel Ortiz",
  "Chloe Ramsey",
  "Owen Gallagher",
  "Zoe Mitchell",
  "Caleb Morgan",
];

let phoneSeq = 0;
const guestPhone = () => {
  phoneSeq += 1;
  return `555${String(200 + (Date.now() % 700)).padStart(3, "0")}${String(1000 + phoneSeq).slice(-4)}`;
};

/** Restaurant-local wall time → ISO instant (America/New_York, DST-aware). */
function localToIso(dateYmd: string, hhmm: string): string {
  const [y = 0, m = 1, d = 1] = dateYmd.split("-").map(Number);
  const [hh = 0, mm = 0] = hhmm.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const parts: Record<string, string> = Object.fromEntries(
    fmt.formatToParts(new Date(guess)).map((p) => [p.type, p.value])
  );
  const part = (k: string) => Number(parts[k] ?? 0);
  const asLocal = Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour"),
    part("minute")
  );
  return new Date(guess - (asLocal - guess)).toISOString();
}
function localYmd(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
}

const main = async () => {
  const api = await import("../utils/apiHelper");
  const base = process.env.API_URL || process.env.BACKEND_URL || "";
  if (base && !/qa\.restaunax\.com|localhost/.test(base)) {
    throw new Error(`Refusing to seed against ${base}: QA only.`);
  }
  const must = async <T extends { ok?: boolean; status?: number; data?: any }>(
    label: string,
    p: Promise<T>
  ) => {
    const r = await p;
    if (r.ok === false || (r.status && r.status >= 400))
      throw new Error(`${label}: ${r.status} ${JSON.stringify(r.data)}`);
    return r;
  };
  const soft = async (label: string, fn: () => Promise<any>) => {
    try {
      const r = await fn();
      if (r && (r.ok === false || (r.status && r.status >= 400)))
        console.warn(
          `  ! ${label}: ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`
        );
      return r;
    } catch (e: any) {
      console.warn(`  ! ${label}: ${e.message?.slice(0, 300)}`);
      return null;
    }
  };
  const unwrap = (r: any) => r?.data?.data ?? r?.data;

  const reuse = process.argv.includes("--bookings");
  let state: Json =
    reuse && fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};
  const adminToken = (
    await api.apiLogin(
      process.env.ADMIN_EMAIL ?? "",
      process.env.ADMIN_PASSWORD ?? ""
    )
  ).accessToken;

  if (!reuse) {
    const runId = Math.random().toString(36).slice(2, 7);
    const domain = process.env.TEST_EMAIL_DOMAIN ?? "demomailtrap.co";
    const ownerEmail = `elena.marsh.howto-${runId}@${domain}`;
    const ownerPassword = `CopperFern!${runId}`;
    console.log("owner + restaurant");
    const user = await api.adminCreateUser(adminToken, {
      firstName: "Elena",
      lastName: "Marsh",
      email: ownerEmail,
      password: ownerPassword,
      role: "OWNER",
    } as any);
    const res = await must(
      "restaurant/new",
      api.createRestaurantRaw(adminToken, {
        name: "The Copper Fern",
        street: LOC.street,
        city: LOC.city,
        state: LOC.state,
        zipCode: LOC.zipCode,
        cuisineType: "American",
        restaurantPhone: LOC.phone,
        description: `Seasonal kitchen and cocktail bar in ${LOC.city}.`,
        minimumOrderPreparationTime: 15,
      })
    );
    const restaurantId = (res.data as any)?.restaurant?.id;
    await api.assignRestaurantToUserApi(adminToken, user.id, restaurantId);
    const ownerToken = (await api.apiLogin(ownerEmail, ownerPassword))
      .accessToken;
    state = { runId, restaurantId, ownerEmail, ownerPassword, timeZone: TZ };

    console.log("settings, hours, add-on");
    await api.updateRestaurantSettingsApi(ownerToken, restaurantId, {
      tableServiceEnabled: !FRESH,
      acceptingOrders: true,
      tax: 9,
    });
    const days = [
      "MONDAY",
      "TUESDAY",
      "WEDNESDAY",
      "THURSDAY",
      "FRIDAY",
      "SATURDAY",
      "SUNDAY",
    ];
    await api.setBusinessHoursApi(
      ownerToken,
      restaurantId,
      days.map((day) => ({
        day,
        openingTime: "07:00",
        closingTime: "02:00",
        isClosed: false,
        is24Hours: false,
      })) as any
    );
    await must(
      "add-on",
      api.setFeatureOverrideAdminRaw(
        adminToken,
        restaurantId,
        "TABLE_RESERVATIONS",
        true,
        "how-to restaurant"
      )
    );
    await soft("publish", () =>
      api.setRestaurantPublishedApi(adminToken, restaurantId, true)
    );

    console.log("menu");
    state.menuItems = [];
    for (const g of MENU) {
      const group = await api.createMenuGroupNamed(ownerToken, g.group, {
        restaurantId,
      });
      for (const [name, price, description] of g.items) {
        const item = await api.createMenuItemFull(
          ownerToken,
          group.id,
          name,
          price,
          { description }
        );
        state.menuItems.push({ id: item.id, name, price });
      }
    }

    console.log("owner PIN + staff");
    state.ownerStaffMemberId = await api.setOwnerPosPin(
      ownerToken,
      restaurantId,
      OWNER_PIN,
      { clocksIn: true }
    );
    state.ownerPin = OWNER_PIN;
    state.staff = [];
    for (const s of STAFF) {
      const email =
        `${s.first}.${s.last}.howto-${runId}@${domain}`.toLowerCase();
      const inv: any = await soft(`invite ${s.first}`, () =>
        api.inviteStaffRaw(ownerToken, restaurantId, {
          email,
          firstName: s.first,
          lastName: s.last,
          staffRole: s.role,
          jobName: s.job,
        } as any)
      );
      const staffMemberId = inv?.data?.data?.staffMemberId;
      if (!staffMemberId) continue;
      await soft(`pin ${s.first}`, () =>
        api.apiRequestRaw(
          "POST",
          `/restaurant/${restaurantId}/staff/${staffMemberId}/pin`,
          { pin: s.pin },
          ownerToken
        )
      );
      state.staff.push({ ...s, email, staffMemberId });
    }

    if (!FRESH) {
      console.log("floor");
      state.sections = [];
      const layout: Json[] = [];
      let sort = 1;
      for (const f of FLOOR) {
        const sec = await must(
          `section ${f.section}`,
          api.createTableSectionOwnerRaw(ownerToken, restaurantId, {
            name: f.section,
            sortOrder: sort++,
            color: f.color,
          })
        );
        const sectionId = unwrap(sec).id;
        const tables: Json[] = [];
        for (const t of f.tables) {
          const r = await must(
            `table ${t.name}`,
            api.createTableOwnerRaw(ownerToken, restaurantId, {
              name: t.name,
              sectionId,
              capacity: t.cap,
              minCapacity: t.min,
              isBookable: true,
              isActive: true,
            })
          );
          const id = unwrap(r).id;
          tables.push({ id, name: t.name, capacity: t.cap });
          layout.push({
            id,
            posX: t.x,
            posY: t.y,
            width: t.w,
            height: t.h,
            rotation: 0,
            shape: t.shape,
            sectionId,
          });
        }
        state.sections.push({ id: sectionId, name: f.section, tables });
      }
      await must(
        "layout",
        api.saveTableLayoutOwnerRaw(ownerToken, restaurantId, layout)
      );
      const byName = (n: string) =>
        state.sections
          .flatMap((s: Json) => s.tables)
          .find((t: Json) => t.name === n).id;
      await soft("combo 7+8", () =>
        api.apiRequestRaw(
          "POST",
          `/restaurant/${restaurantId}/table-combinations`,
          {
            name: "Tables 7 + 8",
            capacity: 8,
            tableIds: [byName("7"), byName("8")],
          },
          ownerToken
        )
      );
      await soft("combo 9+10", () =>
        api.apiRequestRaw(
          "POST",
          `/restaurant/${restaurantId}/table-combinations`,
          {
            name: "Tables 9 + 10",
            capacity: 12,
            tableIds: [byName("9"), byName("10")],
          },
          ownerToken
        )
      );

      console.log("reservation setup");
      await must(
        "settings",
        api.putReservationSettingsOwnerRaw(ownerToken, restaurantId, {
          graceMinutes: 15,
          waitlistNotifyTimeoutMinutes: 10,
          minNoticeMinutes: 60,
          advanceBookingDays: 60,
          maxOpenReservationsPerPhone: 3,
          reminderLeadMinutes: 120,
          defaultDurationMinutes: 90,
        })
      );
      const periods: Json[] = [];
      for (let dow = 0; dow < 7; dow++) {
        if (dow === 0)
          periods.push({
            name: "Brunch",
            dayOfWeek: dow,
            startTime: "10:00",
            endTime: "14:30",
            slotIntervalMinutes: 15,
            maxPartiesPerSlot: 4,
            maxCoversPerSlot: 16,
            minPartySize: 1,
            maxPartySize: 12,
            isActive: true,
          });
        else
          periods.push({
            name: "Lunch",
            dayOfWeek: dow,
            startTime: "11:30",
            endTime: "14:30",
            slotIntervalMinutes: 15,
            maxPartiesPerSlot: 4,
            maxCoversPerSlot: 16,
            minPartySize: 1,
            maxPartySize: 12,
            isActive: true,
          });
        periods.push({
          name: "Dinner",
          dayOfWeek: dow,
          startTime: "17:00",
          endTime: dow === 5 || dow === 6 ? "23:30" : "22:00",
          slotIntervalMinutes: 15,
          maxPartiesPerSlot: 5,
          maxCoversPerSlot: 24,
          minPartySize: 1,
          maxPartySize: 12,
          isActive: true,
        });
      }
      await must(
        "periods",
        api.createReservationServicePeriodsBulkOwnerRaw(
          ownerToken,
          restaurantId,
          periods as any
        )
      );
      for (const [min, max, dur] of [
        [1, 2, 75],
        [3, 4, 90],
        [5, 6, 105],
        [7, 12, 120],
      ]) {
        await must(
          `turn ${min}-${max}`,
          api.createReservationTurnTimeOwnerRaw(ownerToken, restaurantId, {
            minPartySize: min,
            maxPartySize: max,
            durationMinutes: dur,
          })
        );
      }
      const year = Number(localYmd().slice(0, 4));
      await soft("christmas closed", () =>
        api.createReservationDateOverrideOwnerRaw(ownerToken, restaurantId, {
          date: `${year}-12-25`,
          closed: true,
          note: "Closed for Christmas",
        })
      );
      await must(
        "online booking",
        api.putReservationSettingsOwnerRaw(ownerToken, restaurantId, {
          onlineBookingEnabled: true,
        })
      );
    }

    console.log("devices");
    state.devices = [];
    for (const [name, mode] of [
      ["Host Stand", "SERVER"],
      ["Front Register", "REGISTER"],
    ]) {
      const created = await api.apiRequestRaw<any>(
        "POST",
        `/api/tablet/restaurant/${restaurantId}/device`,
        { name: `${name} ${runId}`, mode },
        adminToken
      );
      const device = created.data?.device ?? created.data;
      const code = await api.apiRequestRaw<any>(
        "GET",
        `/api/tablet/restaurant/${restaurantId}/device/${device.id}/code`,
        undefined,
        ownerToken
      );
      state.devices.push({
        id: device.id,
        name: device.name,
        mode,
        code: code.data?.code,
      });
    }
    fs.writeFileSync(OUT, JSON.stringify(state, null, 2));
  }

  // ── Bookings: today (if service remains), tomorrow, the weekend, next week ──
  const ownerToken = (await api.apiLogin(state.ownerEmail, state.ownerPassword))
    .accessToken;
  const rid = state.restaurantId;
  if (FRESH) {
    console.log(
      JSON.stringify(
        {
          restaurantId: rid,
          devices: state.devices,
          ownerEmail: state.ownerEmail,
          fresh: true,
        },
        null,
        2
      )
    );
    return;
  }
  console.log("bookings");
  let g = 0;
  const nextGuest = () => GUESTS[g++ % GUESTS.length];
  const plan: {
    day: number;
    time: string;
    party: number;
    notes?: string;
    internal?: string;
    web?: boolean;
  }[] = [
    { day: 1, time: "18:00", party: 2, notes: "Anniversary dinner", web: true },
    { day: 1, time: "18:30", party: 4 },
    {
      day: 1,
      time: "19:00",
      party: 6,
      notes: "Shellfish allergy, one guest",
      web: true,
    },
    { day: 1, time: "19:15", party: 2, internal: "Regular, prefers the bar" },
    {
      day: 1,
      time: "19:45",
      party: 8,
      notes: "Birthday, may bring a cake",
      internal: "Use tables 7 + 8",
    },
    { day: 1, time: "20:30", party: 3, web: true },
    { day: 2, time: "12:00", party: 4, web: true },
    { day: 2, time: "18:15", party: 2 },
    { day: 2, time: "19:30", party: 5, notes: "High chair needed", web: true },
    { day: 7, time: "19:00", party: 4 },
    {
      day: 8,
      time: "18:45",
      party: 10,
      notes: "Rehearsal dinner",
      internal: "Deposit discussed by phone",
    },
  ];
  state.bookings = [];
  for (const b of plan) {
    const ymd = localYmd(b.day);
    const body: Json = {
      partySize: b.party,
      scheduledAt: localToIso(ymd, b.time),
      guestName: nextGuest(),
      guestPhone: guestPhone(),
      ...(b.notes ? { guestNotes: b.notes } : {}),
    };
    const r: any = b.web
      ? await soft(`web booking ${ymd} ${b.time}`, () =>
          api.apiRequestRaw(
            "POST",
            `/api/public/restaurants/${rid}/reservations`,
            body
          )
        )
      : await soft(`staff booking ${ymd} ${b.time}`, () =>
          api.createReservationOwnerRaw(ownerToken, rid, {
            ...body,
            ...(b.internal ? { internalNotes: b.internal } : {}),
          })
        );
    if (r?.ok !== false && r?.status < 400)
      state.bookings.push({
        ...b,
        ymd,
        guestName: body.guestName,
        id: unwrap(r)?.id ?? unwrap(r)?.reservation?.id,
      });
  }

  // ── Tonight: a service in progress (recording) ──
  if (process.argv.includes("--tonight")) {
    console.log("tonight");
    const nowLocal = new Intl.DateTimeFormat("en-GB", {
      timeZone: TZ,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date());
    const [nh = 0, nm = 0] = nowLocal.split(":").map(Number);
    const slotAt = (minsFromNow: number) => {
      const t = Math.ceil((nh * 60 + nm + minsFromNow) / 15) * 15;
      return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
    };
    const today = localYmd(0);
    const tonightPlan: {
      mins: number;
      party: number;
      notes?: string;
      internal?: string;
      web?: boolean;
    }[] = [
      { mins: 20, party: 4, notes: "Celebrating a promotion" },
      { mins: 30, party: 2, internal: "Regular, likes table 1" },
      { mins: 60, party: 5, notes: "Gluten allergy, one guest", web: true },
      { mins: 90, party: 2 },
      { mins: 120, party: 6, notes: "Birthday dinner" },
      { mins: 150, party: 3, web: true },
    ];
    state.tonight = [];
    for (const b of tonightPlan) {
      const body: Json = {
        partySize: b.party,
        scheduledAt: localToIso(today, slotAt(b.mins)),
        guestName: nextGuest(),
        guestPhone: guestPhone(),
        ...(b.notes ? { guestNotes: b.notes } : {}),
      };
      const r: any = b.web
        ? await soft(`tonight web ${slotAt(b.mins)}`, () =>
            api.apiRequestRaw(
              "POST",
              `/api/public/restaurants/${rid}/reservations`,
              body
            )
          )
        : await soft(`tonight phone ${slotAt(b.mins)}`, () =>
            api.createReservationOwnerRaw(ownerToken, rid, {
              ...body,
              ...(b.internal ? { internalNotes: b.internal } : {}),
            })
          );
      if (r && r.status < 400)
        state.tonight.push({
          time: slotAt(b.mins),
          guestName: body.guestName,
          party: b.party,
          id: unwrap(r)?.id,
        });
    }
    // Servers on shift (server rotation counts whoever is clocked in).
    const regDevice = state.devices.find((d: Json) => d.mode === "REGISTER");
    const clockToken = await api.tabletLogin(regDevice.name, regDevice.code);
    for (const first of ["Hannah", "Sofia", "Jamal", "Leo"]) {
      const m = state.staff.find((x: Json) => x.first === first);
      if (m)
        await soft(`clock in ${first}`, () =>
          api.apiRequestRaw(
            "POST",
            "/api/tablet/staff/clock-in",
            { staffMemberId: m.staffMemberId, pin: m.pin },
            clockToken
          )
        );
      await new Promise((r) => setTimeout(r, 300));
    }
    // Occupied tables: checks opened by two servers on the register device.
    const reg = state.devices.find((d: Json) => d.mode === "REGISTER");
    const tabletToken = await api.tabletLogin(reg.name, reg.code);
    const tableId = (n: string) =>
      state.sections
        .flatMap((s: Json) => s.tables)
        .find((t: Json) => t.name === n).id;
    const server = (first: string) =>
      state.staff.find((m: Json) => m.first === first);
    const items = (names: string[]) =>
      names.map((n) => state.menuItems.find((m: Json) => m.name === n));
    for (const [table, who, guests, order] of [
      [
        "3",
        "Sofia",
        4,
        [
          "Burrata",
          "Copper Fern Burger",
          "Pan-Seared Scallops",
          "House Old Fashioned",
        ],
      ],
      [
        "6",
        "Jamal",
        3,
        ["Crispy Brussels Sprouts", "Braised Short Rib", "Fern Spritz"],
      ],
      [
        "B3",
        "Leo",
        2,
        ["Charred Octopus", "House Old Fashioned", "House Old Fashioned"],
      ],
    ] as [string, string, number, string[]][]) {
      const m = server(who);
      if (!m) continue;
      const session = await api.tabletStaffSignIn(
        tabletToken,
        m.staffMemberId,
        m.pin
      );
      const lines = items(order).filter(Boolean);
      const subtotal = lines.reduce((t: number, l: Json) => t + l.price, 0);
      await soft(`open check ${table}`, () =>
        api.createTabletOrderRaw(tabletToken, session, {
          restaurantId: rid,
          orderType: "DINE_IN",
          subtotal,
          tax: 0,
          tip: 0,
          total: subtotal,
          customerPhone: "",
          orderItems: lines.map((l: Json) => ({
            menuItemId: l.id,
            menuItemName: l.name,
            quantity: 1,
            price: l.price,
          })),
          openCheck: true,
          tableId: tableId(table),
          guestCount: guests,
        })
      );
    }
  }
  fs.writeFileSync(OUT, JSON.stringify(state, null, 2));
  console.log(
    JSON.stringify(
      {
        restaurantId: rid,
        devices: state.devices,
        ownerEmail: state.ownerEmail,
        bookings: state.bookings.length,
      },
      null,
      2
    )
  );
};

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
