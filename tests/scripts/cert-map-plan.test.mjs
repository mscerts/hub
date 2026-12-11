// The rules of the Certification Map's own poster (src/utils/cert-map-plan.mjs): the plan's path and
// next steps, the order of its exams, its share link, the arrows' routes, the status of its exams,
// their voucher offers and the calendar file.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { certNextSteps, posterRowsByExam } from "../../src/utils/cert-map.mjs";
import {
  certsForExams,
  chipState,
  cleanDate,
  cleanOrder,
  cleanTargets,
  examBadges,
  orderWarnings,
  planCalendar,
  planExams,
  planFromParams,
  planPath,
  planToParams,
  planProgress,
  roundedPath,
  routePoints,
  undoMessage,
  vouchersForPlan,
} from "../../src/utils/cert-map-plan.mjs";
import { loadCertMap } from "../../src/utils/cert-map-data.mjs";

const root = resolve(import.meta.dirname, "../..");

/** A small poster: Fundamentals, Associate and Expert of one column, a security track beside it. */
const model = () =>
  new Map(
    [
      { slug: "fun", tier: "fundamentals", exams: ["XX-900"], column: "infra" },
      { slug: "admin", tier: "associate", exams: ["XX-104"], column: "infra" },
      {
        slug: "arch",
        tier: "expert",
        exams: ["XX-305"],
        prerequisites: ["admin"],
        column: "infra",
      },
      { slug: "net", tier: "associate", exams: ["XX-700"], column: "infra" },
      { slug: "sec", tier: "associate", exams: ["SC-500"], column: "security" },
      {
        slug: "cyber",
        tier: "expert",
        exams: ["SC-100"],
        prerequisites: ["sec", "admin"],
        column: "security",
      },
      {
        slug: "gone",
        tier: "associate",
        exams: ["XX-204"],
        retired: true,
        column: "infra",
      },
    ].map((cert) => [
      cert.slug,
      { prerequisites: [], prerequisitesAll: false, retired: false, ...cert },
    ]),
  );

const nextSteps = {
  fun: [{ label: "Role-based exams", direct: true, slugs: ["admin"] }],
  admin: [
    { label: "Then take (Expert)", direct: true, slugs: ["arch"] },
    {
      label: "Adjacent",
      summary: "Networking (XX-700).",
      direct: false,
      slugs: ["net"],
    },
  ],
  arch: [{ label: "Related", direct: true, slugs: ["cyber"] }],
};

// --- Cleaning what storage and links hand over ------------------------------------------------------

test("orders, dates and targets are cleaned", () => {
  assert.deepEqual(cleanOrder([" az-104", "AZ-305", 3, "nope", "MO-110"]), [
    "AZ-104",
    "AZ-305",
    "MO-110",
  ]);
  assert.deepEqual(cleanOrder("AZ-104"), []);
  assert.equal(cleanDate("2027-02-15"), "2027-02-15");
  assert.equal(cleanDate("2027-02-31"), "");
  assert.equal(cleanDate("15.2.2027"), "");
  assert.deepEqual(
    cleanTargets({
      "AZ-104": "2027-02-15",
      "AZ-305": "2027-13-01",
      bad: "2027-01-01",
    }),
    { "AZ-104": "2027-02-15" },
  );
  assert.deepEqual(cleanTargets(["AZ-104"]), {});
});

test("exam codes plan the certifications they earn", () => {
  const certs = model();
  assert.deepEqual(
    [...certsForExams(["xx-104", "SC-100"], certs)],
    ["admin", "cyber"],
  );
  // A certification whose exams are all named is planned; a combined one needs all of its exams.
  certs.set("combo", {
    slug: "combo",
    tier: "associate",
    exams: ["XX-104", "XX-700"],
    prerequisites: [],
  });
  assert.deepEqual([...certsForExams(["XX-104"], certs)], ["admin"]);
  assert.deepEqual([...certsForExams(["XX-104", "XX-700"], certs)].sort(), [
    "admin",
    "combo",
    "net",
  ]);
  // An exam no single certification covers plans every certification that has it.
  certs.delete("admin");
  assert.deepEqual([...certsForExams(["XX-104"], certs)], ["combo"]);
});

test("a beginner's path climbs a level at a time", () => {
  const path = planPath({
    certs: model(),
    nextSteps,
    plan: new Set(["fun"]),
    held: new Set(),
  });
  assert.deepEqual([...path.suggested], ["admin"]);
  assert.deepEqual(path.edges, [{ from: "fun", to: "admin", next: true }]);
  assert.deepEqual(
    path.sections.map((section) => section.source),
    ["fun"],
  );
});

test("a holder's path runs through the plan, and nothing leads into what is held", () => {
  const path = planPath({
    certs: model(),
    nextSteps,
    plan: new Set(["arch"]),
    held: new Set(["admin"]),
  });
  assert.deepEqual([...path.suggested].sort(), ["cyber", "net"]);
  assert.ok(
    path.edges.some((e) => e.from === "admin" && e.to === "arch" && !e.next),
  );
  // Into SC-100 the arrow comes up a level from its held prerequisite, not across from the Expert.
  assert.ok(
    path.edges.some((e) => e.from === "admin" && e.to === "cyber" && e.next),
  );
  assert.ok(!path.edges.some((e) => e.from === "arch" && e.to === "cyber"));
  assert.ok(!path.edges.some((e) => e.to === "admin"));
  // The held certification comes first; its Expert stage is done (planned), so only its adjacent
  // stage is listed.
  assert.deepEqual(
    path.sections.map((section) => [
      section.source,
      section.stages.map((stage) => stage.label),
    ]),
    [
      ["admin", ["Adjacent"]],
      ["arch", ["Related"]],
    ],
  );
});

test("hidden and retired certifications are not suggested", () => {
  const path = planPath({
    certs: model(),
    nextSteps: {
      ...nextSteps,
      fun: [{ label: "x", direct: true, slugs: ["admin", "gone"] }],
    },
    plan: new Set(["fun"]),
    held: new Set(),
    shown: (slug) => slug !== "admin",
  });
  assert.deepEqual([...path.suggested], []);
  assert.deepEqual(path.edges, []);
});

test("a next step's chip says what it is to the visitor", () => {
  const certs = model();
  const group = {
    label: "Related",
    direct: true,
    slugs: ["cyber"],
    mentioned: ["sec", "admin"],
  };
  const state = (slug, extra = {}) =>
    chipState({
      slug,
      group,
      certs,
      plan: new Set(),
      held: new Set(),
      hidden: () => false,
      ...extra,
    });
  assert.deepEqual(state("cyber"), { state: "open", note: "" });
  assert.deepEqual(state("sec"), { state: "open", note: "needed first" });
  assert.deepEqual(state("admin", { held: new Set(["admin"]) }), {
    state: "held",
    note: "you have it",
  });
  assert.deepEqual(state("cyber", { plan: new Set(["cyber"]) }), {
    state: "planned",
    note: "in your plan",
  });
  assert.deepEqual(state("cyber", { hidden: () => true }), {
    state: "hidden",
    note: "hidden on your poster",
  });
});

// --- The exams to take ------------------------------------------------------------------------------

test("the plan's exams are one path per column, Fundamentals first or in the visitor's order", () => {
  const certs = model();
  const plan = new Set(["cyber", "arch", "admin", "sec"]);
  const columns = ["infra", "security"];
  assert.deepEqual(planExams({ certs, plan, columns }), [
    {
      column: "infra",
      exams: [
        { code: "XX-104", slug: "admin" },
        { code: "XX-305", slug: "arch" },
      ],
    },
    {
      column: "security",
      exams: [
        { code: "SC-500", slug: "sec" },
        { code: "SC-100", slug: "cyber" },
      ],
    },
  ]);
  const reordered = planExams({
    certs,
    plan,
    columns,
    order: ["XX-305", "SC-100"],
  });
  assert.deepEqual(
    reordered.map((path) => path.exams.map((exam) => exam.code)),
    [
      ["XX-305", "XX-104"],
      ["SC-100", "SC-500"],
    ],
  );
  // An exam put before its prerequisite's exam in its own path gets a suggestion; one whose
  // prerequisite is held or in another path does not.
  const warnings = orderWarnings({
    certs,
    paths: reordered,
    plan,
    held: new Set(),
  });
  assert.equal(warnings.get("XX-305"), "You should take XX-104 first");
  assert.equal(
    warnings.get("SC-100"),
    undefined,
    "SC-100 can follow XX-104, in another path",
  );
  assert.equal(
    orderWarnings({
      certs,
      paths: reordered,
      plan,
      held: new Set(["admin"]),
    }).get("XX-305"),
    undefined,
  );
  assert.equal(
    orderWarnings({
      certs,
      paths: planExams({ certs, plan, columns }),
      plan,
      held: new Set(),
    }).size,
    0,
  );
});

// --- The share link ---------------------------------------------------------------------------------

test("a plan goes into a link and comes back the same", () => {
  const certs = model();
  const draft = {
    plan: new Set(["admin", "arch"]),
    hide: new Set(["net"]),
    held: new Set(["fun"]),
    order: ["XX-305", "XX-104"],
    targets: { "XX-104": "2027-02-15" },
  };
  const params = planToParams(draft);
  assert.equal(
    decodeURIComponent(params.toString()),
    "plan=admin,arch&hide=net&earned=fun&order=XX-305,XX-104&targets=XX-104:2027-02-15",
  );
  const back = planFromParams(new URLSearchParams(params.toString()), certs);
  assert.deepEqual([...back.plan], ["admin", "arch"]);
  assert.deepEqual([...back.hide], ["net"]);
  assert.deepEqual([...back.held], ["fun"]);
  assert.deepEqual(back.order, ["XX-305", "XX-104"]);
  assert.deepEqual(back.targets, { "XX-104": "2027-02-15" });
  // Without a plan, an order and dates are not shared.
  assert.equal(
    planToParams({ ...draft, plan: new Set() }).toString(),
    "hide=net&earned=fun",
  );
});

test("a link from the roadmap plans by exam code; earned is not planned, planned is not hidden", () => {
  const back = planFromParams(
    new URLSearchParams(
      "exams=XX-104,XX-305&held=XX-104&hide=arch,unknown&targets=XX-305:2027-13-40",
    ),
    model(),
  );
  assert.deepEqual([...back.plan], ["arch"]);
  assert.deepEqual([...back.held], ["admin"]);
  assert.deepEqual([...back.hide], []);
  assert.deepEqual(back.targets, {});
});

// --- The arrows -------------------------------------------------------------------------------------

test("an arrow runs out of a side, along the gutter and into the target's side", () => {
  const a = { left: 0, top: 0, right: 100, bottom: 40 };
  const b = { left: 200, top: 100, right: 300, bottom: 140 };
  // To the right: across at the source's height, down beside the target.
  assert.deepEqual(routePoints(a, b), [
    [107, 20],
    [179, 20],
    [179, 120],
    [193, 120],
  ]);
  // Side by side, sharing their height: straight across.
  assert.deepEqual(
    routePoints(a, { left: 200, top: 0, right: 300, bottom: 40 }),
    [
      [107, 20],
      [193, 20],
    ],
  );
  // One above the other: down the gutter on the left, never past the cell's edge.
  const below = { left: 0, top: 100, right: 100, bottom: 140 };
  assert.deepEqual(routePoints(a, below, { left: -10, right: 120 }), [
    [-7, 20],
    [-10, 20],
    [-10, 120],
    [-7, 120],
  ]);
  const d = roundedPath(routePoints(a, b));
  assert.match(d, /^M 107 20 L .* Q 179 20 .* L 193 120$/);
});

// --- The plan's exams: status, offers and dates -----------------------------------------------------

test("an exam's badges say its status and what changes", () => {
  assert.deepEqual(examBadges(undefined), []);
  assert.deepEqual(examBadges({ status: "NEW" }), []);
  assert.deepEqual(
    examBadges({
      status: "RETIRING",
      retires: "2027-02-01",
      replacement: "AZ-401",
    }),
    [
      {
        kind: "retiring",
        text: "Retires February 1, 2027, replaced by AZ-401",
      },
    ],
  );
  // Microsoft's usual 10-12 weeks from the start of the beta, as the beta notes count it.
  assert.deepEqual(examBadges({ status: "BETA", betaStart: "2026-10-14" })[0], {
    kind: "beta",
    text: "In beta, expected to go live between December 23, 2026 and January 6, 2027",
  });
  assert.deepEqual(
    examBadges({
      guideChange: "upcoming",
      guideChangeDate: "2027-01-20",
      guideChangeHref: "/certs/changelog/az-104/",
    }),
    [
      {
        kind: "change",
        text: "Study guide changes on January 20, 2027",
        href: "/certs/changelog/az-104/",
      },
    ],
  );
});

test("voucher offers are the ones that name or link a planned exam, and beta offers for beta exams", () => {
  const offers = [
    {
      href: "/certs/vouchers/a/",
      title: "A",
      label: "100%",
      exams: ["DP-600", "PL-300"],
    },
    { href: "/certs/vouchers/b/", title: "B", label: "50%", exams: ["AZ-104"] },
    {
      href: "/certs/vouchers/betaexams/",
      title: "Beta Exams",
      label: "Special",
      exams: [],
      beta: true,
    },
  ];
  assert.deepEqual(
    vouchersForPlan(["DP-600", "AZ-401"], offers, {
      "AZ-401": { status: "BETA" },
    }),
    [
      {
        href: "/certs/vouchers/a/",
        title: "A",
        label: "100%",
        covers: ["DP-600"],
      },
      {
        href: "/certs/vouchers/betaexams/",
        title: "Beta Exams",
        label: "Special",
        covers: ["AZ-401"],
      },
    ],
  );
  assert.deepEqual(vouchersForPlan(["MO-110"], offers, {}), []);
});

test("the calendar file has an all-day event for each dated exam, in iCalendar's form", () => {
  const ics = planCalendar(
    [
      {
        code: "AZ-104",
        name: "Microsoft Azure Administrator; with, specials",
        date: "2027-02-28",
        href: "https://msfthub.com/certs/azure/az-104/",
      },
      { code: "AZ-305", date: "not a date" },
    ],
    new Date("2026-12-11T10:00:00.000Z"),
  );
  assert.ok(ics.endsWith("\r\n"));
  const lines = ics.split("\r\n");
  assert.equal(lines[0], "BEGIN:VCALENDAR");
  assert.ok(lines.includes("DTSTART;VALUE=DATE:20270228"));
  assert.ok(
    lines.includes("DTEND;VALUE=DATE:20270301"),
    "the next day, across a month",
  );
  assert.ok(lines.includes("DTSTAMP:20261211T100000Z"));
  assert.ok(
    ics.includes(
      "SUMMARY:Exam AZ-104: Microsoft Azure Administrator\\; with\\, specials",
    ),
  );
  assert.equal(lines.filter((line) => line === "BEGIN:VEVENT").length, 1);
  for (const line of lines) assert.ok(line.length <= 75, `folded: ${line}`);
});

// --- With the real data -----------------------------------------------------------------------------

test("on the real poster, a plan for AZ-900 climbs to AZ-104 and on to its Experts", () => {
  const { certifications } = loadCertMap(root);
  const roadmap = JSON.parse(
    readFileSync(join(root, "src/data_files/cert-roadmap.json"), "utf8"),
  );
  const rows = posterRowsByExam(certifications);
  assert.ok(rows);
  const certs = new Map(
    certifications.map((cert) => [
      cert.slug,
      {
        slug: cert.slug,
        tier: cert.tier,
        exams: cert.exams.map((exam) => exam.code),
        prerequisites: cert.prerequisites.flatMap(
          (item) => item.certifications,
        ),
        prerequisitesAll: false,
        retired: Boolean(cert.retired),
        column: "",
      },
    ]),
  );
  const next = certNextSteps(certifications, roadmap.nextSteps);
  const path = planPath({
    certs,
    nextSteps: next,
    plan: new Set(["azure-fundamentals"]),
    held: new Set(),
  });
  const has = (from, to) =>
    path.edges.some((edge) => edge.from === from && edge.to === to);
  assert.ok(has("azure-fundamentals", "azure-administrator"));
  assert.ok(has("azure-administrator", "azure-solutions-architect"));
  assert.ok(
    !has("azure-fundamentals", "azure-solutions-architect"),
    "not past AZ-104",
  );
  // No arrow goes down a level.
  const level = {
    fundamentals: 0,
    associate: 1,
    business: 1,
    specialty: 2,
    expert: 2,
  };
  for (const edge of path.edges)
    assert.ok(
      level[certs.get(edge.to).tier] >= level[certs.get(edge.from).tier],
      `${edge.from} -> ${edge.to}`,
    );
});

// --- Undo and progress ----------------------------------------------------------------------------

test("the undo notice says what a change took away, and nothing for a change that only adds", () => {
  const draft = (plan = [], hide = [], held = [], order = []) => ({
    plan: new Set(plan),
    hide: new Set(hide),
    held: new Set(held),
    order,
  });
  const nameOf = (slug) => slug.toUpperCase();
  assert.equal(
    undoMessage(draft(["a"], [], ["b"]), draft(), nameOf),
    "Cleared your poster",
  );
  assert.equal(undoMessage(draft(), draft(), nameOf), null);
  assert.equal(
    undoMessage(draft(["a"]), draft([], ["a"]), nameOf),
    "Took A off the poster",
  );
  assert.equal(
    undoMessage(draft(["a"]), draft(["a"], ["x", "y", "z"]), nameOf),
    "Took 3 certifications off the poster",
  );
  assert.equal(
    undoMessage(draft(["a", "b"]), draft(["b"]), nameOf),
    "Removed A from your plan",
  );
  // Moving a planned certification to earned removes nothing.
  assert.equal(undoMessage(draft(["a"]), draft([], [], ["a"]), nameOf), null);
  assert.equal(
    undoMessage(draft(["c"], [], ["a"]), draft(["c"]), nameOf),
    "A is no longer marked as earned",
  );
  assert.equal(
    undoMessage(draft(["c"], [], [], ["X-1"]), draft(["c"]), nameOf),
    "Reset the order",
  );
  assert.equal(undoMessage(draft(["a"]), draft(["a", "b"]), nameOf), null);
});

test("progress counts the earned certifications out of all held or planned, by column", () => {
  const certs = new Map([
    ["fun", { column: "azure", exams: ["XX-900"] }],
    ["admin", { column: "azure", exams: ["XX-104"] }],
    ["arch", { column: "azure", exams: ["XX-305"] }],
    ["sec", { column: "security", exams: ["SC-1"] }],
  ]);
  assert.deepEqual(
    planProgress({
      certs,
      plan: new Set(["arch", "sec", "gone"]),
      held: new Set(["fun", "admin"]),
    }),
    {
      earned: 2,
      total: 4,
      columns: {
        azure: { earned: 2, total: 3 },
        security: { earned: 0, total: 1 },
      },
    },
  );
  assert.deepEqual(planProgress({ certs, plan: new Set(), held: new Set() }), {
    earned: 0,
    total: 0,
    columns: {},
  });
});
