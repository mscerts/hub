import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildRssXml,
  credentialEvents,
  escapeXml,
  eventGuid,
  eventItemXml,
  examCodesIn,
  examEvents,
  examFacts,
  FEED_ITEMS,
  feedLastBuildDate,
  guideChangeEvents,
  isoDay,
  itemsForExam,
  newsItemXml,
  publicationArticleEvents,
  publicationDigestEvents,
  recordExams,
  recordOffers,
  sortItems,
  voucherEvents,
} from "../../src/utils/rss-updates.mjs";

const NOW = new Date("2026-12-21T10:00:00Z");
const DAY = (iso) => new Date(`${iso}T00:00:00Z`);

const DOCS = new Set([
  "azure/az-800",
  "aibusiness/ab-400",
  "azure/az-401",
  "github/gh-700",
  "dynamics/mb-330",
  // Pages that end in an exam code without being the exam page; in the
  // alphabet they come before dynamics/, github/, office/, power/ and security/.
  "courses/ab-400",
  "courses/mb-330",
  "labs/dynamics/mb-330",
  "labs/github/gh-700",
  "vouchers/betaexams",
  "vouchers/datadays",
]);
const ARCHIVE = new Set(["azure/az-800", "microsoft365/ms-102"]);

const STATUS_FIXTURE = {
  azure: {
    "AZ-800": { text: "RETIRED", variant: "note" },
    "AZ-401": { text: "BETA", variant: "tip" },
    "AZ-999": { text: "NEW", variant: "success", since: "2026-12-01" },
  },
  aibusiness: {
    "AB-400": { text: "NEW", variant: "success", since: "2026-10-16" },
  },
  microsoft365: {
    "MS-102": { text: "RETIRED", variant: "note" },
  },
  dynamics: {
    "MB-330": { text: "RETIRING", variant: "danger" },
  },
};

test("escapeXml escapes markup, quotes and apostrophes", () => {
  assert.equal(
    escapeXml(`<a href="x">&'`),
    "&lt;a href=&quot;x&quot;&gt;&amp;&apos;",
  );
  assert.equal(escapeXml("plain text"), "plain text");
});

test("isoDay accepts a real day and rejects invented or malformed ones", () => {
  assert.equal(isoDay("2026-02-29"), null); // 2026 is not a leap year
  assert.equal(isoDay("2026-02-31"), null);
  assert.equal(isoDay("nope"), null);
  assert.equal(isoDay(undefined), null);
  assert.equal(isoDay("2026-12-21"), DAY("2026-12-21").valueOf());
});

test("eventGuid is stable and lowercase", () => {
  assert.equal(
    eventGuid("new-exam", "AB-400", "2026-10-16"),
    "urn:msfthub:event:new-exam:ab-400:2026-10-16",
  );
  assert.equal(
    eventGuid("new-exam", "AB-400", "2026-10-16"),
    eventGuid("new-exam", "AB-400", "2026-10-16"),
  );
  assert.notEqual(
    eventGuid("new-exam", "AB-400", "2026-10-16"),
    eventGuid("beta-exam", "AB-400", "2026-10-16"),
  );
});

test("examEvents: a NEW exam is published at its since day", () => {
  const events = examEvents({
    statuses: {
      aibusiness: {
        "AB-400": { text: "NEW", variant: "success", since: "2026-10-16" },
      },
    },
    docsIds: [...DOCS],
    archiveIds: [...ARCHIVE],
    names: { "AB-400": "Power Platform Developer Associate" },
    now: NOW,
  });
  assert.equal(events.length, 1);
  assert.equal(events[0].guid, "urn:msfthub:event:new-exam:ab-400:2026-10-16");
  assert.equal(events[0].link, "/certs/aibusiness/ab-400/");
  assert.equal(events[0].pubDate.valueOf(), DAY("2026-10-16").valueOf());
  assert.match(events[0].title, /AB-400 is now generally available/);
  assert.match(events[0].description, /Power Platform Developer Associate/);
});

test("examEvents: the released results of a beta are an entry of their own, next to the launch", () => {
  const events = examEvents({
    statuses: {
      aibusiness: {
        "AB-400": {
          text: "NEW",
          variant: "success",
          since: "2026-10-16",
          leftBeta: true,
          betaResultsOut: "2026-10-20",
        },
        "AB-410": { text: "NEW", since: "2026-10-16", betaResultsOut: "soon" },
      },
    },
    docsIds: [...DOCS],
    archiveIds: [...ARCHIVE],
    names: { "AB-400": "Power Platform Developer Associate" },
    now: NOW,
  });
  assert.deepEqual(
    events.map(({ guid }) => guid),
    [
      "urn:msfthub:event:beta-results:ab-400:2026-10-20",
      "urn:msfthub:event:new-exam:ab-400:2026-10-16",
      "urn:msfthub:event:new-exam:ab-410:2026-10-16",
    ],
  );
  const [results] = events;
  assert.equal(results.title, "The beta results of Exam AB-400 are out");
  assert.equal(
    results.description,
    "Microsoft released the beta results of Exam AB-400: Power Platform Developer Associate on October 20, 2026. If you took part, look for yours in your Learn profile.",
  );
  assert.equal(results.category, "Beta exams");
  assert.equal(results.link, "/certs/aibusiness/ab-400/");
  assert.deepEqual(results.exams, ["AB-400"]);
});

test("examEvents: a launch stays when the badge has gone from the site; an invalid or future day is skipped", () => {
  const statuses = {
    azure: {
      "AZ-800": { text: "NEW", variant: "success", since: "2026-01-01" }, // no badge any more (> 90 days)
      "AZ-101": { text: "NEW", variant: "success" }, // no since
      "AZ-102": { text: "NEW", variant: "success", since: "not-a-date" },
      "AZ-103": { text: "NEW", variant: "success", since: "2027-01-01" }, // future
      "AZ-104": { text: "NEW", variant: "success", since: "2026-12-01" }, // no page
    },
  };
  const events = examEvents({
    statuses,
    docsIds: [...DOCS],
    archiveIds: [...ARCHIVE],
    now: NOW,
  });
  assert.deepEqual(
    events.map((event) => [event.guid, event.link]),
    [
      ["urn:msfthub:event:new-exam:az-104:2026-12-01", "/certs/"],
      ["urn:msfthub:event:new-exam:az-800:2026-01-01", "/certs/azure/az-800/"],
    ],
  );
});

test("examEvents: what the publisher recorded stays when the badge has changed", () => {
  const recorded = [
    { type: "new-exam", code: "AB-400", date: "2026-10-16" },
    { type: "beta-exam", code: "AB-400", date: "2026-07-28" },
    { type: "new-exam", code: "MS-102", date: "2026-03-01" },
    { type: "potential-exam", code: "DP-1000", date: "2026-12-20" },
    { type: "new-exam", code: "AZ-401", date: "2027-01-05" }, // ahead of the clock
    { type: "something-else", code: "AZ-401", date: "2026-12-01" },
  ];
  const events = examEvents({
    statuses: {
      aibusiness: {
        "AB-400": { text: "RETIRING", variant: "danger" },
      },
      microsoft365: { "MS-102": { text: "RETIRED", variant: "note" } },
    },
    retiringExams: [
      {
        code: "MS-102",
        retirementDate: "2026-11-30",
        name: "Microsoft 365 Administrator",
      },
    ],
    recorded,
    docsIds: [...DOCS],
    archiveIds: [...ARCHIVE],
    names: { "AB-400": "Power Platform Developer" },
    now: NOW,
  });
  assert.deepEqual(
    events.map(({ guid, title, link }) => [
      guid.split("event:")[1],
      title,
      link,
    ]),
    [
      [
        "potential-exam:dp-1000:2026-12-20",
        "Microsoft is considering a new exam: DP-1000",
        "/certs/", // the page is gone
      ],
      [
        "retired-exam:ms-102:2026-11-30",
        "Exam MS-102 has retired",
        "/certs/archive/microsoft365/ms-102/",
      ],
      [
        "new-exam:ab-400:2026-10-16",
        "Exam AB-400 is now generally available",
        "/certs/aibusiness/ab-400/",
      ],
      [
        "beta-exam:ab-400:2026-07-28",
        "Exam AB-400 is now in beta",
        "/certs/aibusiness/ab-400/",
      ],
      [
        "new-exam:ms-102:2026-03-01",
        "Exam MS-102 is now generally available",
        "/certs/archive/microsoft365/ms-102/",
      ],
    ],
  );
  assert.equal(
    events[3].description,
    "Exam AB-400: Power Platform Developer opened its beta period on July 28, 2026.",
  );
  assert.equal(
    events[4].description,
    "Exam MS-102: Microsoft 365 Administrator is generally available as of March 1, 2026.",
  );
});

test("recordExams: one entry per exam and kind of news, a corrected day replaces the recorded one", () => {
  const facts = examFacts({
    statuses: {
      azure: {
        "AZ-802": { text: "NEW", since: "2026-09-24" },
        "AZ-401": { text: "BETA" },
        "AZ-800": { text: "RETIRED" },
        "AZ-400": { text: "RETIRING" },
        "AZ-900": { text: "RETIRED" }, // retires today: over tomorrow
      },
    },
    betaExams: [{ code: "AZ-401", betaStart: "2026-10-14" }],
    retiringExams: [
      { code: "AZ-800", retirementDate: "2026-09-30" },
      { code: "AZ-400", retirementDate: "2027-02-01" },
      { code: "AZ-900", retirementDate: "2026-12-21" },
    ],
    now: NOW,
  });
  const today = [
    { type: "beta-exam", code: "AZ-401", date: "2026-10-14" },
    { type: "retired-exam", code: "AZ-800", date: "2026-09-30" },
    { type: "new-exam", code: "AZ-802", date: "2026-09-24" },
  ];
  assert.deepEqual(recordExams([], facts), today);
  assert.deepEqual(recordExams(undefined, facts), today);
  assert.deepEqual(
    recordExams(
      [
        { type: "new-exam", code: "AZ-802", date: "2026-09-20" }, // corrected since
        { type: "beta-exam", code: "AZ-802", date: "2026-06-01" }, // no badge any more
      ],
      facts,
    ),
    [...today, { type: "beta-exam", code: "AZ-802", date: "2026-06-01" }],
  );
});

test("examEvents: a retired exam points at its archive page; RETIRING has no event", () => {
  const events = examEvents({
    statuses: STATUS_FIXTURE,
    betaExams: [],
    retiringExams: [
      {
        code: "AZ-800",
        retirementDate: "2026-09-30",
        replacementCode: "AZ-802",
      },
      { code: "MS-102", retirementDate: "2026-11-30" },
      { code: "MB-330", retirementDate: "2027-02-01" },
    ],
    docsIds: [...DOCS],
    archiveIds: [...ARCHIVE],
    now: NOW,
  });
  const retired = events.filter(
    (event) => event.category === "Exams" && /retired/.test(event.title),
  );
  assert.equal(retired.length, 2);
  const ms = retired.find((event) => event.guid.includes("ms-102"));
  assert.equal(ms.link, "/certs/archive/microsoft365/ms-102/");
  assert.equal(ms.pubDate.valueOf(), DAY("2026-11-30").valueOf());
  assert.match(ms.description, /retired on November 30, 2026\./);
  const az = retired.find((event) => event.guid.includes("az-800"));
  assert.match(az.description, /replacement is Exam AZ-802/);
  // MB-330 is RETIRING with a future retirement date: no event, not even a retirement one
  assert.equal(
    events.filter((event) => event.guid.includes("mb-330")).length,
    0,
  );
});

test("examEvents: a RETIRED exam with a future or invalid retirement date is skipped", () => {
  const events = examEvents({
    statuses: { azure: { "AZ-800": { text: "RETIRED", variant: "note" } } },
    retiringExams: [
      { code: "AZ-800", retirementDate: "2027-02-01" },
      { code: "AZ-801", retirementDate: "soon" },
    ],
    docsIds: [...DOCS],
    archiveIds: [...ARCHIVE],
    now: NOW,
  });
  assert.equal(events.length, 0);
});

test("examEvents: a BETA exam is published at its beta-exams.json betaStart", () => {
  const events = examEvents({
    statuses: STATUS_FIXTURE,
    betaExams: [
      {
        code: "AZ-401",
        betaStart: "2026-10-14",
        name: "Agentic DevOps Solutions",
      },
    ],
    retiringExams: [],
    docsIds: [...DOCS],
    archiveIds: [...ARCHIVE],
    now: NOW,
  });
  const beta = events.filter((event) => event.category === "Beta exams");
  assert.equal(beta.length, 1);
  assert.equal(beta[0].guid, "urn:msfthub:event:beta-exam:az-401:2026-10-14");
  assert.equal(beta[0].link, "/certs/azure/az-401/");
  assert.equal(beta[0].pubDate.valueOf(), DAY("2026-10-14").valueOf());
});

test("examEvents: a BETA exam without a tracker entry, an invalid or a future betaStart is skipped", () => {
  const statuses = {
    azure: {
      "AZ-401": { text: "BETA", variant: "tip" },
      "AZ-402": { text: "BETA", variant: "tip" },
      "AZ-403": { text: "BETA", variant: "tip" },
    },
  };
  const events = examEvents({
    statuses,
    betaExams: [
      { code: "AZ-402" }, // no betaStart
      { code: "AZ-403", betaStart: "2027-03-01" }, // future
    ],
    docsIds: [...DOCS],
    archiveIds: [...ARCHIVE],
    now: NOW,
  });
  assert.equal(events.length, 0);
});

test("examEvents: a POTENTIAL exam is published at the day Microsoft said it, as something it is only considering", () => {
  const publish = (code, since, names) =>
    examEvents({
      statuses: { azure: { [code]: { text: "POTENTIAL", since } } },
      docsIds: ["azure/dp-1000", "azure/dp-999"],
      names,
      now: NOW,
    });
  const [event, ...more] = publish("DP-1000", "2026-12-20", {
    "DP-1000": "Developing AI applications with PostgreSQL on Azure",
  });
  assert.deepEqual(more, []);
  assert.deepEqual(event, {
    guid: "urn:msfthub:event:potential-exam:dp-1000:2026-12-20",
    title: "Microsoft is considering a new exam: DP-1000",
    link: "/certs/azure/dp-1000/",
    pubDate: DAY("2026-12-20"),
    description:
      "Microsoft said on December 20, 2026 that it is considering Exam DP-1000: Developing AI applications with PostgreSQL on Azure. It is not confirmed, and DP-1000 is probably not the real exam code.",
    category: "Exams",
    exams: ["DP-1000"],
  });
  // three digits may be the real code, and a page can have no exam name
  assert.equal(
    publish("DP-999", "2026-12-20")[0].description,
    "Microsoft said on December 20, 2026 that it is considering Exam DP-999. It is not confirmed.",
  );
  // without a real past day there is nothing to publish
  for (const since of [undefined, "2026-02-31", "2026-12-22"]) {
    assert.deepEqual(publish("DP-1000", since), [], String(since));
  }
  // a page that is gone: the list of all exams
  assert.equal(publish("DP-1001", "2026-12-20")[0].link, "/certs/");
});

/** The change log of the given exams, in the shape of guide-changes/state.mjs. */
const logOf = (logs) => (code) => logs[code] ?? [];

test("guideChangeEvents: a change is published at its effective day with its summary, for good", () => {
  const events = guideChangeEvents({
    changeLog: logOf({
      "AB-400": [
        {
          kind: "changed",
          date: "2026-08-18",
          summary: "Microsoft added 1 task to the study guide.",
        },
        {
          kind: "changed",
          date: "2026-12-16",
          summary: "Microsoft added 3 tasks to the study guide.",
        },
      ],
    }),
    docsIds: [...DOCS],
    now: NOW,
  });
  assert.deepEqual(events, [
    {
      guid: "urn:msfthub:event:guide-change:ab-400:2026-08-18",
      title: "Study guide changes for Exam AB-400",
      link: "/certs/aibusiness/ab-400/",
      pubDate: DAY("2026-08-18"),
      description: "Microsoft added 1 task to the study guide.",
      category: "Study guides",
      exams: ["AB-400"],
    },
    {
      guid: "urn:msfthub:event:guide-change:ab-400:2026-12-16",
      title: "Study guide changes for Exam AB-400",
      link: "/certs/aibusiness/ab-400/",
      pubDate: DAY("2026-12-16"),
      description: "Microsoft added 3 tasks to the study guide.",
      category: "Study guides",
      exams: ["AB-400"],
    },
  ]);
});

test("guideChangeEvents: the entry of a change links the exam page, not the course or lab page of the exam", () => {
  const changeLog = () => [
    {
      kind: "changed",
      date: "2026-12-16",
      summary: "Microsoft removed 1 task from the study guide.",
    },
  ];
  const links = (options) =>
    guideChangeEvents({ changeLog, now: NOW, ...options })
      .map((event) => event.link)
      .sort();
  assert.deepEqual(links({ docsIds: [...DOCS] }), [
    "/certs/aibusiness/ab-400/",
    "/certs/azure/az-401/",
    "/certs/azure/az-800/",
    "/certs/dynamics/mb-330/",
    "/certs/github/gh-700/",
  ]);
  // a retired exam: its archived page, also for the notices that link the change page
  assert.deepEqual(links({ docsIds: [], archiveIds: [...ARCHIVE] }), [
    "/certs/archive/azure/az-800/",
    "/certs/archive/microsoft365/ms-102/",
  ]);
  const announced = {
    kind: "announced",
    date: "2027-01-11",
    seen: "2026-12-16",
    summary: "One skill was added.",
  };
  assert.deepEqual(
    ["docsIds", "archiveIds"].map(
      (ids) =>
        guideChangeEvents({
          changeLog: () => [announced],
          [ids]: ["azure/az-800"],
          now: NOW,
        })[0].link,
    ),
    ["/certs/changelog/az-800/", "/certs/archive/azure/az-800/"],
  );
});

test("guideChangeEvents: a change whose day Microsoft moved says so, and one it took back gets a notice of its own", () => {
  const events = guideChangeEvents({
    changeLog: logOf({
      "AB-730": [
        {
          kind: "announced",
          date: "2027-02-15",
          seen: "2027-01-05",
          dateNote:
            "Microsoft first announced this change for January 11, 2027 and then moved it to February 15, 2027.",
          summary: "Microsoft reworded a few tasks.",
        },
      ],
      "DP-750": [{ kind: "withdrawn", date: "2027-01-14", seen: "2027-01-04" }],
      // seen only tomorrow (a history ahead of the clock): nothing to say yet
      "DP-800": [{ kind: "withdrawn", date: "2027-01-14", seen: "2027-01-07" }],
    }),
    docsIds: ["aibusiness/ab-730", "azure/dp-750", "azure/dp-800"],
    now: new Date("2027-01-06T12:00:00Z"),
  });
  assert.deepEqual(
    events.map((e) => [
      e.guid,
      e.title,
      e.pubDate.toISOString().slice(0, 10),
      e.description,
      e.link,
    ]),
    [
      [
        "urn:msfthub:event:guide-preview:ab-730:2027-02-15",
        "Exam AB-730 study guide changes on February 15, 2027",
        "2027-01-05",
        "Microsoft first announced this change for January 11, 2027 and then moved it to February 15, 2027. Microsoft reworded a few tasks.",
        "/certs/changelog/ab-730/",
      ],
      [
        "urn:msfthub:event:guide-withdrawn:dp-750:2027-01-14",
        "Exam DP-750 study guide does not change on January 14, 2027",
        "2027-01-04",
        "Microsoft took the announced version back before it took effect. The skills measured are the same as before the announcement.",
        "/certs/changelog/dp-750/",
      ],
    ],
  );
});

test("guideChangeEvents: a guide that names only the month is announced for the month, and dated its 1st once it counts", () => {
  const events = guideChangeEvents({
    changeLog: () => [
      {
        kind: "announced",
        date: "2027-03",
        seen: "2026-12-20",
        summary: "One skill was added.",
      },
      { kind: "changed", date: "2027-03", summary: "One skill was added." },
    ],
    docsIds: ["github/gh-100"],
    now: new Date("2027-03-05T12:00:00Z"),
  });
  assert.deepEqual(
    events.map((e) => [e.guid, e.title, e.pubDate.toISOString().slice(0, 10)]),
    [
      [
        "urn:msfthub:event:guide-preview:gh-100:2027-03",
        "Exam GH-100 study guide changes in March 2027",
        "2026-12-20",
      ],
      [
        "urn:msfthub:event:guide-change:gh-100:2027-03",
        "Study guide changes for Exam GH-100",
        "2027-03-01",
      ],
    ],
  );
});

test("guideChangeEvents: a change without a summary, one dated ahead, and pages that are no exam are skipped", () => {
  const events = guideChangeEvents({
    changeLog: logOf({
      "AB-400": [
        { kind: "changed", date: "2026-12-25", summary: "Future." },
        { kind: "announced", date: "2026-12-25", seen: "2026-12-22" },
      ],
      "GH-700": [{ kind: "changed", date: "2026-12-01", summary: "" }],
      DATADAYS: [{ kind: "changed", date: "2026-12-01", summary: "No exam." }],
    }),
    docsIds: [...DOCS, "prepare/role-based"],
    now: NOW,
  });
  assert.equal(events.length, 0);
});

test("voucherEvents: a listed voucher is published at its lastUpdated", () => {
  const events = voucherEvents(
    [
      {
        id: "vouchers/betaexams",
        data: {
          title: "Beta Exams",
          description: "80% off vouchers for beta testing.",
          voucherCategory: "Special",
          lastUpdated: DAY("2026-10-21"),
        },
      },
    ],
    NOW,
  );
  assert.equal(events.length, 1);
  assert.equal(
    events[0].guid,
    "urn:msfthub:event:voucher:betaexams:2026-10-21",
  );
  assert.equal(events[0].link, "/certs/vouchers/betaexams/");
  assert.equal(events[0].pubDate.valueOf(), DAY("2026-10-21").valueOf());
  assert.equal(events[0].title, "Voucher: Beta Exams");
  assert.equal(events[0].description, "80% off vouchers for beta testing.");
});

test("voucherEvents: an upcoming offer is its own event", () => {
  const events = voucherEvents(
    [
      {
        id: "vouchers/datadays",
        data: {
          title: "Data Days",
          description: "A new round.",
          voucherCategory: "100%",
          lastUpdated: DAY("2026-12-01"),
          voucherStarts: DAY("2027-01-05"),
        },
      },
    ],
    NOW,
  );
  assert.equal(events.length, 1);
  assert.equal(
    events[0].guid,
    "urn:msfthub:event:voucher-upcoming:datadays:2026-12-01",
  );
  assert.equal(events[0].title, "Upcoming voucher: Data Days");
});

test("voucherEvents: draft, uncategorized, expired, invalid-lastUpdated and future-lastUpdated pages are skipped", () => {
  const events = voucherEvents(
    [
      {
        id: "vouchers/one",
        data: {
          title: "Draft",
          voucherCategory: "50%",
          lastUpdated: DAY("2026-12-01"),
          draft: true,
        },
      },
      {
        id: "vouchers/two",
        data: { title: "Uncategorized", lastUpdated: DAY("2026-12-01") },
      },
      {
        id: "vouchers/three",
        data: {
          title: "Expired",
          voucherCategory: "50%",
          lastUpdated: DAY("2026-12-01"),
          voucherEnds: DAY("2026-12-19"), // ended before today
        },
      },
      {
        id: "vouchers/four",
        data: {
          title: "Boolean date",
          voucherCategory: "50%",
          lastUpdated: true,
        },
      },
      {
        id: "vouchers/five",
        data: { title: "No date", voucherCategory: "50%" },
      },
      {
        id: "vouchers/six",
        data: {
          title: "Future",
          voucherCategory: "50%",
          lastUpdated: DAY("2027-01-01"),
        },
      },
    ],
    NOW,
  );
  assert.equal(events.length, 0);
});

test("voucherEvents: the last day of an offer and the start day of an upcoming one are still live", () => {
  const events = voucherEvents(
    [
      {
        id: "vouchers/ending-today",
        data: {
          title: "Ending today",
          voucherCategory: "50%",
          lastUpdated: DAY("2026-12-01"),
          voucherEnds: DAY("2026-12-21"),
        },
      },
      {
        id: "vouchers/starting-today",
        data: {
          title: "Starting today",
          voucherCategory: "50%",
          lastUpdated: DAY("2026-12-01"),
          voucherStarts: DAY("2026-12-21"),
        },
      },
    ],
    NOW,
  );
  assert.equal(events.length, 2);
  assert.deepEqual(events.map((event) => event.guid.split(":")[4]).sort(), [
    "ending-today",
    "starting-today",
  ]);
  assert.equal(
    events.find((event) => event.guid.includes("starting-today")).title,
    "Voucher: Starting today", // the start day itself is live, so not upcoming
  );
});

/** A voucher page with a real `lastUpdated`, as the collection gives it. */
const voucher = (slug, updated, data = {}) => ({
  id: `vouchers/${slug}`,
  data: {
    title: `The ${slug} offer`,
    description: "50% off.",
    voucherCategory: "50%",
    ...(updated ? { lastUpdated: DAY(updated) } : {}),
    ...data,
  },
});

test("an offer that is over stays on the News page and says so, wherever its page is", () => {
  const recorded = [
    { id: "live", date: "2026-10-01", title: "The live offer" }, // its page has a newer day
    { id: "undated", date: "2026-10-02", title: "The undated offer" }, // its day was taken off
    { id: "over", date: "2026-10-03", title: "The over offer" },
    { id: "paused", date: "2026-10-04", title: "The paused offer" },
    { id: "archived", date: "2026-10-05", title: "The archived offer" },
    { id: "deleted", date: "2026-10-06", title: "The deleted offer" },
    // the round before of an offer that is live again
    { id: "round", date: "2026-08-01", title: "The round offer", ended: true },
  ];
  const pages = [
    voucher("live", "2026-12-01"),
    voucher("undated"),
    voucher("over", "2026-10-03", { voucherEnds: DAY("2026-12-19") }),
    voucher("paused", "2026-10-04", { voucherCategory: undefined }),
    voucher("round", "2026-12-10"),
  ];
  const events = voucherEvents(pages, NOW, {
    recorded,
    archiveIds: ["vouchers/archived"],
  });
  assert.deepEqual(
    events
      .map(({ guid, title, link, description }) => [
        guid.split("voucher:")[1],
        title,
        link,
        description,
      ])
      .sort(),
    [
      [
        "archived:2026-10-05",
        "Voucher: The archived offer (ended)",
        "/certs/archive/vouchers/archived/",
        "This offer has ended.",
      ],
      [
        "deleted:2026-10-06",
        "Voucher: The deleted offer (ended)",
        "/certs/vouchers/",
        "This offer has ended.",
      ],
      [
        "live:2026-12-01",
        "Voucher: The live offer",
        "/certs/vouchers/live/",
        "50% off.",
      ],
      [
        "over:2026-10-03",
        "Voucher: The over offer (ended)",
        "/certs/vouchers/over/",
        "This offer has ended.",
      ],
      [
        "paused:2026-10-04",
        "Voucher: The paused offer (ended)",
        "/certs/vouchers/paused/",
        "This offer has ended.",
      ],
      [
        "round:2026-08-01",
        "Voucher: The round offer (ended)",
        "/certs/vouchers/round/",
        "This offer has ended.",
      ],
      [
        "round:2026-12-10",
        "Voucher: The round offer",
        "/certs/vouchers/round/",
        "50% off.",
      ],
    ],
  );
  // what the publisher keeps: the live offers of today, and the ones that are over marked for good
  const kept = recordOffers(recorded, pages, NOW);
  assert.deepEqual(
    kept.map(({ id, date, ended }) => [id, date, ended]),
    [
      ["round", "2026-12-10", undefined],
      ["live", "2026-12-01", undefined],
      ["deleted", "2026-10-06", true],
      ["archived", "2026-10-05", true],
      ["paused", "2026-10-04", true],
      ["over", "2026-10-03", true],
      ["round", "2026-08-01", true],
    ],
  );
  assert.deepEqual(recordOffers(kept, pages, NOW), kept, "nothing new to keep");
  // an offer that has not started is not kept until its first day
  const soon = voucher("soon", "2026-12-20", {
    voucherStarts: DAY("2027-01-05"),
  });
  assert.deepEqual(recordOffers([], [soon], NOW), []);
  assert.deepEqual(
    recordOffers([], [soon], new Date("2027-01-05T08:00:00Z")).map((o) => o.id),
    ["soon"],
  );
});

test("sortItems: newest first, GUID tie-break, duplicate GUIDs collapse", () => {
  const a = { guid: "urn:a", pubDate: DAY("2026-12-01") };
  const b = { guid: "urn:b", pubDate: DAY("2026-12-01") };
  const c = { guid: "urn:c", pubDate: DAY("2026-11-30") };
  const sorted = sortItems([c, b, { ...a, dup: true }, a]);
  assert.deepEqual(
    sorted.map((item) => item.guid),
    ["urn:a", "urn:b", "urn:c"],
  );
  // the same event fed twice is published once, no matter the order
  assert.equal(sortItems([a, a, a]).length, 1);
});

test("sortItems does not mutate or reorder its input", () => {
  const input = [
    { guid: "urn:b", pubDate: DAY("2026-12-02") },
    { guid: "urn:a", pubDate: DAY("2026-12-01") },
  ];
  const sorted = sortItems(input);
  assert.deepEqual(
    input.map((item) => item.guid),
    ["urn:b", "urn:a"],
  );
  assert.deepEqual(
    sorted.map((item) => item.guid),
    ["urn:b", "urn:a"],
  );
});

test("eventItemXml: non-permalink GUID and escaped description and category", () => {
  const xml = eventItemXml({
    guid: "urn:msfthub:event:voucher:x&<y>:2026-12-01",
    title: 'Voucher: "Beta" & <Exams>',
    link: "/certs/vouchers/x/",
    pubDate: DAY("2026-12-01"),
    description: "80% <off> & 'more'",
    category: "Vouchers & <Deals>",
  });
  assert.match(
    xml,
    /<guid isPermaLink="false">urn:msfthub:event:voucher:x&amp;&lt;y&gt;:2026-12-01<\/guid>/,
  );
  assert.match(
    xml,
    /<title>Voucher: &quot;Beta&quot; &amp; &lt;Exams&gt;<\/title>/,
  );
  assert.match(
    xml,
    /<description>80% &lt;off&gt; &amp; &apos;more&apos;<\/description>/,
  );
  assert.match(xml, /<category>Vouchers &amp; &lt;Deals&gt;<\/category>/);
  assert.match(xml, /<pubDate>Tue, 01 Dec 2026 00:00:00 GMT<\/pubDate>/);
});

test("feedLastBuildDate: the newest post or event, in UTC, else the fallback", () => {
  const posts = [
    { data: { pubDate: DAY("2026-12-10"), updatedDate: DAY("2026-12-12") } },
    { data: { pubDate: DAY("2026-12-15") } },
  ];
  const events = [{ pubDate: DAY("2026-12-18") }];
  assert.equal(
    feedLastBuildDate(posts, events).valueOf(),
    DAY("2026-12-18").valueOf(),
  );
  assert.equal(
    feedLastBuildDate(posts, []).valueOf(),
    DAY("2026-12-15").valueOf(),
  );
  assert.equal(
    feedLastBuildDate([], [], new Date("2026-12-21T10:00:00Z")).valueOf(),
    new Date("2026-12-21T10:00:00Z").valueOf(),
  );
  // the same feed always builds the same lastBuildDate
  assert.equal(
    feedLastBuildDate(posts, events).toUTCString(),
    feedLastBuildDate(posts, events).toUTCString(),
  );
});

test("an exam event and a blog post never share a GUID shape", () => {
  const events = examEvents({
    statuses: {
      aibusiness: {
        "AB-400": { text: "NEW", variant: "success", since: "2026-10-16" },
      },
    },
    docsIds: [...DOCS],
    archiveIds: [...ARCHIVE],
    now: NOW,
  });
  for (const event of events) {
    assert.match(event.guid, /^urn:msfthub:event:/);
    assert.doesNotMatch(event.guid, /^https?:/);
  }
});

test("publicationDigestEvents: one event per dated digest, naming the exams the additions are for", () => {
  const events = publicationDigestEvents(
    [
      {
        date: "2026-12-16",
        additions: [
          {
            url: "https://learn.microsoft.com/training/modules/a/",
            title: "Azure module",
            pages: ["/certs/azure/az-104/", "/certs/labs/azure/az-104/"],
          },
          {
            url: "https://learn.microsoft.com/training/modules/c/",
            title: "A module of two exams",
            pages: ["/certs/power/pl-300/", "/certs/azure/az-104/"],
          },
          {
            url: "https://learn.microsoft.com/training/modules/d/",
            title: "Postgres module",
            pages: ["/certs/azure/dp-1000/"],
          },
          {
            url: "https://learn.microsoft.com/training/modules/e/",
            title: "Second Azure module",
            pages: ["/certs/azure/az-104/"],
          },
          {
            url: "https://learn.microsoft.com/training/modules/b/",
            title: "Another module",
            pages: [],
          },
        ],
      },
    ],
    NOW,
  );
  assert.equal(events.length, 1);
  assert.equal(
    events[0].guid,
    "urn:msfthub:event:resource-digest:news:2026-12-16",
  );
  assert.equal(events[0].link, "/news/#resources-2026-12-16");
  assert.equal(events[0].pubDate.valueOf(), DAY("2026-12-16").valueOf());
  assert.equal(
    events[0].description,
    "New resources on the hub. AZ-104: Azure module; Second Azure module | " +
      "AZ-104, PL-300: A module of two exams | DP-1000: Postgres module | " +
      "Other pages: Another module",
  );
  assert.equal(events[0].category, "Resources");
  assert.equal(events[0].additions.length, 5);
});

test("examCodesIn finds the codes a text names, and nothing that only looks like one", () => {
  assert.deepEqual(
    examCodesIn(
      "Earned with Exam AZ-401 and Exam AZ-104 or GH-300.",
      "AZ-401 again, and DP-1000",
    ),
    ["AZ-401", "AZ-104", "GH-300", "DP-1000"],
  );
  for (const text of [
    "",
    "az-104",
    "AI-3026-1",
    "XXAZ-104",
    "AZ-10",
    "KB5-1234",
  ])
    assert.deepEqual(examCodesIn(text), [], text);
});

test("every kind of entry says which exams it is about", () => {
  const exams = (events) => events.map((event) => event.exams);
  assert.deepEqual(
    exams(
      voucherEvents(
        [
          voucher("ab330beta", "2026-12-01", {
            title: "AB-330 Beta Exam",
            linkedExam: "AB-330",
          }),
          voucher("coursera", "2026-12-02", { title: "Coursera" }),
        ],
        NOW,
        {
          recorded: [
            { id: "gone", date: "2026-11-01", title: "GH-700 Beta Exam" },
          ],
        },
      ),
    ),
    [["AB-330"], [], ["GH-700"]],
  );
  assert.deepEqual(
    exams(
      publicationArticleEvents(
        [
          {
            id: "post",
            date: "2026-12-01",
            title: "New Microsoft Certified: Agentic DevOps Engineer Expert",
            url: "https://techcommunity.microsoft.com/post",
            publisher: "Microsoft Skills Hub",
          },
          {
            id: "video",
            date: "2026-12-01",
            title: "AZ-900 Study Cram",
            url: "https://www.youtube.com/watch?v=abc",
            publisher: "John Savill's Technical Training",
            category: "Videos",
          },
        ],
        NOW,
        { post: "Earned with Exam AZ-401. The older Exam AZ-400 retires." },
      ),
    ),
    [["AZ-401", "AZ-400"], ["AZ-900"]],
  );
  assert.deepEqual(
    exams(
      credentialEvents(
        [
          {
            id: "assessment:AB-400",
            date: "2026-12-01",
            title: "Exam AB-400: the free practice assessment is available",
            url: "/certs/aibusiness/ab-400/",
            category: "Resources",
          },
        ],
        NOW,
      ),
    ),
    [["AB-400"]],
  );
});

test("itemsForExam: the entries that name the exam, and only its own part of a resource digest", () => {
  const page = "/certs/azure/az-104/";
  const news = [
    ...publicationDigestEvents(
      [
        {
          date: "2026-12-16",
          additions: [
            {
              url: "https://learn.microsoft.com/a",
              title: "Azure lab",
              pages: ["/certs/labs/azure/az-104/"],
            },
            {
              url: "https://learn.microsoft.com/b",
              title: "Security module",
              pages: ["/certs/security/sc-200/"],
            },
          ],
        },
        // an older digest has only its summary left
        {
          date: "2026-11-16",
          summary:
            "30 new resources on the hub, by exam: AZ-104 (2), SC-200 (28).",
        },
        {
          date: "2026-10-16",
          summary: "New resources on the hub. SC-200: Security module",
        },
      ],
      NOW,
    ),
    { guid: "g", title: "Hub news", exams: [] },
  ];
  assert.deepEqual(news[0].exams, ["AZ-104", "SC-200"]);
  const [digest, older, ...more] = itemsForExam(news, "AZ-104", page);
  assert.deepEqual(more, []);
  assert.equal(digest.guid, news[0].guid);
  assert.equal(digest.title, "New resources for Exam AZ-104");
  assert.equal(digest.description, "New on the hub: Azure lab");
  assert.equal(digest.link, "/certs/labs/azure/az-104/");
  assert.equal(older.description, news[1].description);
  // resources on several pages of the exam: the exam page leads to all of them
  const both = publicationDigestEvents(
    [
      {
        date: "2026-12-16",
        additions: ["/certs/labs/azure/az-104/", page].map((path, i) => ({
          url: `https://learn.microsoft.com/${i}`,
          title: `Resource ${i}`,
          pages: [path],
        })),
      },
    ],
    NOW,
  );
  assert.equal(itemsForExam(both, "AZ-104", page)[0].link, page);
  assert.deepEqual(itemsForExam(news, "AZ-1", page), []);
});

test("publicationDigestEvents: a long digest gives the number of resources per exam instead of every title", () => {
  const additions = Array.from({ length: 21 }, (_, i) => ({
    url: `https://learn.microsoft.com/training/modules/m${i}/`,
    title: `Module ${i}`,
    pages: i < 14 ? ["/certs/azure/az-104/"] : ["/certs/security/sc-200/"],
  }));
  additions[0].pages.push("/certs/labs/security/sc-200/");
  const [event] = publicationDigestEvents(
    [{ date: "2026-12-16", additions }],
    NOW,
  );
  assert.equal(
    event.description,
    "21 new resources on the hub, by exam: AZ-104 (14), SC-200 (8). The news page lists them all.",
  );
  assert.equal(event.additions.length, 21, "the news page still gets them all");

  const [short] = publicationDigestEvents(
    [{ date: "2026-12-16", additions: additions.slice(0, 20) }],
    NOW,
  );
  assert.match(short.description, /AZ-104: Module 1; Module 2;/);

  const exams = ["az-104", "az-305", "az-400", "az-700", "sc-200", "sc-300"];
  const [wide] = publicationDigestEvents(
    [
      {
        date: "2026-12-16",
        additions: [
          {
            url: "https://learn.microsoft.com/a/",
            title: "On many pages",
            pages: exams.map((code) => `/certs/azure/${code}/`),
          },
        ],
      },
    ],
    NOW,
  );
  assert.equal(
    wide.description,
    "New resources on the hub. 6 exams: On many pages",
  );
});

test("credentialEvents: the notice of a retirement names the exam and its replacement", () => {
  const notice = {
    id: "retirement:AZ-400:2027-02-01",
    date: "2026-12-20",
    title: "Exam AZ-400 retires on February 1, 2027",
    url: "/certs/azure/az-400/",
    category: "Exams",
  };
  const exam = {
    code: "AZ-400",
    name: "Designing and Implementing Microsoft DevOps Solutions",
    retirementDate: "2027-02-01",
    replacementCode: "AZ-401",
  };
  const [event] = credentialEvents([notice], NOW, [exam]);
  assert.equal(
    event.description,
    "Exam AZ-400: Designing and Implementing Microsoft DevOps Solutions retires on February 1, 2027. Its replacement is Exam AZ-401.",
  );
  assert.equal(event.link, "/certs/azure/az-400/");
  assert.equal(event.category, "Exams");
  // Another date in the tracker by now, or no entry: only what stays true.
  for (const exams of [
    [{ ...exam, retirementDate: "2027-03-01" }],
    [],
    undefined,
  ])
    assert.equal(
      credentialEvents([notice], NOW, exams)[0].description,
      "Check the exam page for retirement details and replacement options.",
    );
});

test("publicationDigestEvents: future, invalid and addition-less digests are skipped; unsafe additions filtered", () => {
  const events = publicationDigestEvents(
    [
      {
        date: "2027-01-05",
        additions: [{ url: "https://x/", title: "Future", pages: [] }],
      },
      {
        date: "nope",
        additions: [{ url: "https://x/", title: "Bad", pages: [] }],
      },
      { date: "2026-12-16", additions: [] },
      {
        date: "2026-12-16",
        additions: [
          { url: "http://insecure.example/", title: "Insecure", pages: [] }, // not HTTPS
          { url: "https://ok.example/", title: "", pages: [] }, // no title
          { url: "not a url", title: "Not a URL", pages: [] }, // relative-ish junk
          {
            url: "https://learn.microsoft.com/training/modules/ok/",
            title: "Kept",
            pages: ["azure/az-104"],
          },
        ],
      },
    ],
    NOW,
  );
  assert.equal(events.length, 1);
  assert.equal(events[0].additions.length, 1);
  assert.equal(events[0].additions[0].title, "Kept");
});

test("publicationDigestEvents: an older digest shows the summary that is left of it", () => {
  const [event, ...more] = publicationDigestEvents(
    [
      {
        date: "2026-09-06",
        summary: "21 new resources on the hub, by exam: AZ-104 (21).",
      },
      { date: "2026-08-30" },
    ],
    NOW,
  );
  assert.deepEqual(more, []);
  assert.equal(event.title, "New resources: September 6, 2026");
  assert.equal(event.link, "/news/");
  assert.equal(
    event.description,
    "21 new resources on the hub, by exam: AZ-104 (21).",
  );
  assert.deepEqual(event.additions, []);
});

test("credentialEvents: a new practice assessment links our exam page, another internal link is refused", () => {
  const notice = {
    id: "assessment:AB-210",
    date: "2026-10-23",
    title: "Exam AB-210: the free practice assessment is available",
    url: "/certs/aibusiness/ab-210/",
    category: "Resources",
  };
  const [event] = credentialEvents([notice], NOW);
  assert.equal(event.link, "/certs/aibusiness/ab-210/");
  assert.equal(event.category, "Resources");
  assert.equal(
    event.description,
    "Microsoft has published the free practice assessment for Exam AB-210. The Tests tab of the exam page links it.",
  );
  assert.deepEqual(
    credentialEvents([{ ...notice, id: "course:AB-210:x" }], NOW),
    [],
  );
});

test("buildRssXml: a feed holds the newest entries only", () => {
  const items = Array.from({ length: FEED_ITEMS + 5 }, (_, i) => ({
    guid: `urn:msfthub:event:x:${i}`,
    title: `Entry ${i}`,
    description: "d",
    link: "/news/",
    pubDate: DAY("2026-12-01"),
    category: "Exams",
  }));
  const xml = buildRssXml({
    siteUrl: "https://msfthub.com",
    selfHref: "/rss.xml",
    items,
    lastBuildDate: DAY("2026-12-01"),
    title: "t",
    description: "d",
  });
  assert.equal(xml.match(/<item>/g).length, FEED_ITEMS);
  assert.match(xml, /<title>Entry 0<\/title>/);
  assert.doesNotMatch(xml, new RegExp(`<title>Entry ${FEED_ITEMS}</title>`));
});

test("publicationArticleEvents: external title and URL, credited publisher", () => {
  const events = publicationArticleEvents(
    [
      {
        id: "post-1",
        date: "2026-12-10",
        title: "Study plan for AZ-104",
        url: "https://blog.example/az-104",
        publisher: "Example Blog",
      },
    ],
    NOW,
  );
  assert.equal(events.length, 1);
  assert.equal(
    events[0].guid,
    "urn:msfthub:event:publication:post-1:2026-12-10",
  );
  assert.equal(events[0].link, "https://blog.example/az-104"); // absolute external
  assert.equal(events[0].title, "Study plan for AZ-104");
  assert.equal(events[0].publisher, "Example Blog");
  assert.match(
    events[0].description,
    /Published by Example Blog on December 10, 2026\./,
  );
  assert.equal(events[0].category, "Publications");
});

test("publicationArticleEvents: a corrected day keeps the entry's identity, and a sentence of our own comes first", () => {
  const article = {
    id: "post-1",
    date: "2026-06-25",
    firstDate: "2026-08-14",
    title: "Roundup",
    url: "https://blog.example/roundup",
    publisher: "Example Blog",
  };
  const [event] = publicationArticleEvents([article], NOW, {
    "post-1": "Two exams are new.",
  });
  assert.equal(event.guid, "urn:msfthub:event:publication:post-1:2026-08-14");
  assert.equal(event.pubDate.toISOString().slice(0, 10), "2026-06-25");
  assert.equal(event.note, "Two exams are new.");
  assert.equal(
    event.description,
    "Two exams are new. Published by Example Blog on June 25, 2026.",
  );
  const [plain] = publicationArticleEvents([article], NOW, { other: "No." });
  assert.equal("note" in plain, false);
  assert.equal(
    plain.description,
    "Published by Example Blog on June 25, 2026.",
  );
});

test("every sentence of news-notes.json is short, plain text about an article of the News page", () => {
  const read = (name) =>
    JSON.parse(readFileSync(`src/data_files/${name}`, "utf8"));
  const ids = new Set(
    read("rss-publications.json").articles.map(({ id }) => id),
  );
  const notes = Object.entries(read("news-notes.json"));
  assert.ok(notes.length > 5);
  for (const [id, note] of notes) {
    assert.ok(ids.has(id), `${id} is no article of rss-publications.json`);
    assert.match(note, /^[A-Z].*\.$/, `${id}: whole sentences`);
    assert.ok(note.length <= 240, `${id}: ${note.length} characters`);
    assert.doesNotMatch(note, /[\u2014<>[\]]|https?:/, `${id}: plain text`);
  }
});

test("publicationArticleEvents: future, invalid, unpublisher and non-HTTPS articles are skipped", () => {
  const events = publicationArticleEvents(
    [
      {
        id: "a",
        date: "2027-01-01",
        title: "Future",
        url: "https://x/",
        publisher: "P",
      },
      {
        id: "b",
        date: "nope",
        title: "Bad",
        url: "https://x/",
        publisher: "P",
      },
      { id: "c", date: "2026-12-01", title: "No publisher", url: "https://x/" },
      { id: "d", date: "2026-12-01", url: "https://x/", publisher: "P" }, // no title
      {
        id: "e",
        date: "2026-12-01",
        title: "Insecure",
        url: "http://x/",
        publisher: "P",
      },
      {
        id: "f",
        date: "2026-12-01",
        title: "Relative",
        url: "/certs/",
        publisher: "P",
      },
    ],
    NOW,
  );
  assert.equal(events.length, 0);
});

test("publicationArticleEvents: John Savill videos are Videos, Skills Hub articles are Certification news", () => {
  const events = publicationArticleEvents(
    [
      {
        id: "video-1",
        date: "2026-12-15",
        title: "AZ-104 study plan",
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        publisher: "John Savill's Technical Training",
        category: "Videos",
      },
      {
        id: "video-2",
        date: "2026-12-14",
        title: "Not on YouTube",
        url: "https://example.com/video/1",
        publisher: "John Savill's Technical Training",
        category: "Videos", // category without a YouTube watch URL stays generic
      },
      {
        id: "video-3",
        date: "2026-12-14",
        title: "Not marked as a video",
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        publisher: "John Savill's Technical Training",
        // no category, so a generic publication
      },
      {
        id: "skills-1",
        date: "2026-12-12",
        title: "New certification announced",
        url: "https://techcommunity.microsoft.com/blog/skills-hub-blog/post/1",
        publisher: "Microsoft Skills Hub",
      },
      {
        id: "other-1",
        date: "2026-12-11",
        title: "Someone else's post",
        url: "https://blog.example/post",
        publisher: "Example Blog",
      },
    ],
    NOW,
  );
  const video = events.find((event) => event.guid.includes("video-1"));
  assert.equal(video.category, "Videos");
  assert.match(
    video.description,
    /^A video from John Savill's Technical Training on December 15, 2026\.$/,
  );
  assert.equal(video.publisher, "John Savill's Technical Training");
  assert.equal(video.link, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.match(
    video.guid,
    /^urn:msfthub:event:publication:video-1:2026-12-15$/,
  );
  // the category only applies to a real YouTube watch URL
  assert.equal(
    events.find((event) => event.guid.includes("video-2")).category,
    "Publications",
  );
  assert.equal(
    events.find((event) => event.guid.includes("video-3")).category,
    "Publications",
  );
  // Skills Hub articles are certification news, publisher credited
  const skills = events.find((event) => event.guid.includes("skills-1"));
  assert.equal(skills.category, "Certification news");
  assert.match(
    skills.description,
    /^Published by Microsoft Skills Hub on December 12, 2026\.$/,
  );
  assert.equal(skills.publisher, "Microsoft Skills Hub");
  assert.equal(
    events.find((event) => event.guid.includes("other-1")).category,
    "Publications",
  );
});

test("newsItemXml: blog permalink GUID with category and tags, event urn GUID with category only", () => {
  const post = newsItemXml({
    guid: "https://msfthub.com/news/hello/",
    title: "Hello & <welcome>",
    description: "First post & <more>",
    link: "https://msfthub.com/news/hello/",
    pubDate: DAY("2026-12-01"),
    category: "Hub news",
    tags: ["az-104", "Tips & tricks"],
  });
  assert.match(
    post,
    /<guid isPermaLink="true">https:\/\/msfthub\.com\/news\/hello\/<\/guid>/,
  );
  assert.match(post, /<category>Hub news<\/category>/);
  assert.match(post, /<category>az-104<\/category>/);
  assert.match(post, /<category>Tips &amp; tricks<\/category>/);
  assert.match(post, /<title>Hello &amp; &lt;welcome&gt;<\/title>/);
  const event = newsItemXml({
    guid: "urn:msfthub:event:new-exam:ab-400:2026-10-16",
    title: "Exam AB-400 is now generally available",
    description:
      "Exam AB-400: Power Platform Developer Associate is generally available.",
    link: "/certs/aibusiness/ab-400/",
    pubDate: DAY("2026-10-16"),
    category: "Exams",
  });
  assert.match(
    event,
    /<guid isPermaLink="false">urn:msfthub:event:new-exam:ab-400:2026-10-16<\/guid>/,
  );
  assert.match(event, /<category>Exams<\/category>/);
  assert.equal((event.match(/<category>/g) ?? []).length, 1);
});

test("buildRssXml: channel header, per-endpoint self link and deterministic lastBuildDate", () => {
  const items = [
    {
      guid: "urn:msfthub:event:new-exam:ab-400:2026-10-16",
      title: "Exam AB-400 is now generally available",
      description: "d",
      link: "/certs/aibusiness/ab-400/",
      pubDate: DAY("2026-10-16"),
      category: "Exams",
    },
  ];
  const canonical = buildRssXml({
    siteUrl: "https://msfthub.com",
    selfHref: "/news/rss",
    items,
    lastBuildDate: DAY("2026-12-18"),
    title: "Microsoft Certification Hub",
    description: "Free study materials",
  });
  assert.match(
    canonical,
    /<atom:link href="https:\/\/msfthub\.com\/news\/rss" rel="self"/,
  );
  assert.match(canonical, /<link>https:\/\/msfthub\.com\/news\/<\/link>/);
  assert.match(
    canonical,
    /<lastBuildDate>Fri, 18 Dec 2026 00:00:00 GMT<\/lastBuildDate>/,
  );
  assert.match(canonical, /<item>/);
  const legacy = buildRssXml({
    siteUrl: "https://msfthub.com",
    selfHref: "/rss.xml",
    items,
    lastBuildDate: DAY("2026-12-18"),
    title: "Microsoft Certification Hub",
    description: "Free study materials",
  });
  assert.match(
    legacy,
    /<atom:link href="https:\/\/msfthub\.com\/rss\.xml" rel="self"/,
  );
  // the same items always build the same channel
  assert.equal(canonical, canonical);
  assert.notEqual(canonical, legacy);
});

test("buildRssXml resolves relative item links in the XML; external links and urn GUIDs are unchanged", () => {
  const xml = buildRssXml({
    siteUrl: "https://msfthub.com",
    selfHref: "/news/rss",
    lastBuildDate: DAY("2026-12-18"),
    title: "Microsoft Certification Hub",
    description: "Free study materials",
    items: [
      {
        guid: "urn:msfthub:event:resource-digest:news:2026-12-16",
        title: "New resources: December 16, 2026",
        description: "d",
        link: "/news/#resources-2026-12-16", // relative internal, with a fragment
        pubDate: DAY("2026-12-16"),
        category: "Resources",
      },
      {
        guid: "urn:msfthub:event:publication:post-1:2026-12-10",
        title: "Study plan for AZ-104",
        description: "d",
        link: "https://blog.example/az-104", // absolute external
        pubDate: DAY("2026-12-10"),
        category: "Publications",
      },
    ],
  });
  // the digest's relative link resolves against the site, fragment kept
  assert.match(
    xml,
    /<link>https:\/\/msfthub\.com\/news\/#resources-2026-12-16<\/link>/,
  );
  // an external link is published as it is
  assert.match(xml, /<link>https:\/\/blog\.example\/az-104<\/link>/);
  // no bare relative link reaches the XML
  assert.doesNotMatch(xml, /<link>\/(?!\/)/);
  // the urn GUIDs are untouched
  assert.match(
    xml,
    /<guid isPermaLink="false">urn:msfthub:event:resource-digest:news:2026-12-16<\/guid>/,
  );
  assert.match(
    xml,
    /<guid isPermaLink="false">urn:msfthub:event:publication:post-1:2026-12-10<\/guid>/,
  );
});
