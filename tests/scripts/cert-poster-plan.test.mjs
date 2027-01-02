// The rules of the Certification Poster's own poster (src/utils/cert-poster-plan.mjs): the plan's path and
// next steps, the order of its exams, its share link, the arrows' routes, the status of its exams,
// their voucher offers and the calendar file.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { readRoadmap } from "../../src/utils/cert-roadmap.mjs";
import {
  sampleCertifications,
  sampleNextSteps,
} from "./helpers/cert-sample.mjs";
import {
  certNextSteps,
  POSTER_COLUMNS,
  posterColumn,
  posterRowsByExam,
} from "../../src/utils/cert-poster.mjs";
import { certPosterOverlay } from "../../src/data_files/cert-poster-overlay.mjs";
import {
  certsForExams,
  chipState,
  foldStages,
  listedSteps,
  mergeStages,
  sectionKey,
  cleanDate,
  dateToKeep,
  cleanOrder,
  cleanTargets,
  examBadges,
  orderWarnings,
  outgrownFundamentals,
  planCalendar,
  planExams,
  planFromParams,
  planPath,
  hasEnglishLetters,
  pngScales,
  planToParams,
  planProgress,
  prerequisiteNote,
  roundedPath,
  routePoints,
  stepContext,
  undoMessage,
  vouchersForPlan,
  emptyNextStepsText,
  fullYear,
  emptyNote,
  linkNotice,
  searchRank,
  searchWords,
} from "../../src/utils/cert-poster-plan.mjs";
import { loadCertPoster } from "../../src/utils/cert-poster-data.mjs";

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

test("a way round the tiles keeps a lane away from the arrows already drawn", () => {
  const box = (left, top, right, bottom) => ({ left, top, right, bottom });
  const from = box(0, 100, 100, 140);
  const to = box(600, 300, 700, 340);
  // A tile in the way of the short route, forcing the way round.
  const others = [box(300, 80, 400, 360)];
  const alone = routePoints(from, to, undefined, others, {});
  // An arrow of another certification runs down the gutter where the way round would go.
  const lane = alone
    .filter(([x]) => x > 100 && x < 600)
    .map(([x, y]) => [x, y]);
  const vertical = alone.find(
    ([x, y], k) => k && alone[k - 1][0] === x && alone[k - 1][1] !== y,
  );
  assert.ok(vertical, "the way round has a vertical stretch");
  const drawn = [
    [
      [vertical[0], 0],
      [vertical[0], 500],
    ],
  ];
  const apart = routePoints(from, to, undefined, others, { avoid: drawn });
  const near = (points) =>
    points.some(
      ([x], k) => k && points[k - 1][0] === x && Math.abs(x - vertical[0]) < 8,
    );
  assert.ok(near(alone));
  assert.ok(!near(apart), "the arrow keeps clear of the line already drawn");
  assert.ok(lane.length);
});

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
  // A date field gives these while the year is typed, or when only two digits of it are.
  for (const typed of ["0002-02-15", "0020-02-15", "0202-02-15"])
    assert.equal(cleanDate(typed), "");
  assert.equal(cleanDate("2100-01-01"), "");
  assert.equal(cleanDate("+12027-02-15"), "");
  assert.equal(fullYear("0027-02-15"), "2027-02-15");
  assert.equal(fullYear("0227-02-15"), "0227-02-15");
  assert.equal(fullYear("2027-02-15"), "2027-02-15");
  assert.equal(fullYear(""), "");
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

test("a target date is kept once it is complete, and gone once the field is left without one", () => {
  // While it is typed: a whole date counts, anything else leaves the date kept so far alone.
  assert.equal(dateToKeep("2027-02-15"), "2027-02-15");
  assert.equal(dateToKeep("0027-02-15"), null);
  assert.equal(dateToKeep("", { incomplete: true }), null);
  assert.equal(dateToKeep(""), "");
  // Once the field is left, what stands in it counts.
  const left = true;
  assert.equal(dateToKeep("0027-02-15", { left }), "2027-02-15");
  assert.equal(dateToKeep("2027-02-15", { left }), "2027-02-15");
  assert.equal(dateToKeep("", { left }), "");
  assert.equal(dateToKeep("", { left, incomplete: true }), "");
  assert.equal(dateToKeep("3027-02-15", { left }), "");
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

test("a retiring certification is recommended only when its replacement is in the plan", () => {
  const certs = model();
  certs.set("old", {
    slug: "old",
    tier: "associate",
    exams: ["XX-900"],
    prerequisites: [],
    prerequisitesAll: false,
    retired: false,
    retiring: true,
    replacedBy: ["fresh"],
    column: "infra",
  });
  certs.set("fresh", {
    slug: "fresh",
    tier: "associate",
    exams: ["XX-901"],
    prerequisites: [],
    prerequisitesAll: false,
    retired: false,
    column: "infra",
  });
  const steps = {
    fun: [{ label: "Role-based exams", direct: true, slugs: ["admin", "old"] }],
  };
  const suggest = (plan) =>
    [
      ...planPath({
        certs,
        nextSteps: steps,
        plan: new Set(plan),
        held: new Set(),
      }).suggested,
    ].sort();
  // Not suggested while it is retiring, whatever the roadmap says.
  assert.deepEqual(suggest(["fun"]), ["admin"]);
  // Worth taking before it goes when the plan is to get its replacement.
  assert.deepEqual(suggest(["fun", "fresh"]), ["admin", "old"]);
  // Planned itself, it stays (the visitor's choice).
  assert.deepEqual(suggest(["fun", "old"]), ["admin"]);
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
  // The planned Expert is a direct next step of the held certification, so the two stack into one
  // section; the Expert stage is done (planned) and left out.
  assert.deepEqual(
    path.sections.map((section) => [
      section.sources,
      section.stages.map((stage) => stage.label),
    ]),
    [
      [
        ["admin", "arch"],
        ["Adjacent", "Related"],
      ],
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
  assert.deepEqual(state("sec"), { state: "open", note: "needed to earn it" });
  // One prerequisite is enough: with the other alternative planned, it is not needed first.
  assert.deepEqual(state("sec", { plan: new Set(["admin"]) }), {
    state: "open",
    note: "",
  });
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
  // Within a tier the default order is by exam code, whatever order the plan was put together in (a
  // link, the browser's storage and Undo each rebuild it).
  const codesOf = (paths) =>
    paths.map((path) => path.exams.map((exam) => exam.code));
  for (const order of [
    ["net", "admin", "arch"],
    ["arch", "admin", "net"],
  ])
    assert.deepEqual(
      codesOf(planExams({ certs, plan: new Set(order), columns })),
      [["XX-104", "XX-700", "XX-305"]],
    );
  // An exam that two planned certifications need is listed for the one of its own.
  const shared = new Map(
    [
      { slug: "word", exams: ["MO-111"] },
      { slug: "both", exams: ["MO-111", "MO-211"] },
      { slug: "excel", exams: ["MO-211"] },
    ].map((cert) => [
      cert.slug,
      { tier: "business", column: "office", prerequisites: [], ...cert },
    ]),
  );
  for (const planned of [
    ["word", "both", "excel"],
    ["both", "excel", "word"],
  ])
    assert.deepEqual(planExams({ certs: shared, plan: new Set(planned) }), [
      {
        column: "office",
        exams: [
          { code: "MO-111", slug: "word" },
          { code: "MO-211", slug: "excel" },
        ],
      },
    ]);
  assert.deepEqual(
    planExams({ certs: shared, plan: new Set(["both", "excel"]) })[0].exams,
    [
      { code: "MO-111", slug: "both" },
      { code: "MO-211", slug: "excel" },
    ],
  );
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

test("an earned certification taken off the poster stays off it in a link", () => {
  const draft = {
    plan: new Set(["arch"]),
    hide: new Set(["fun", "net"]),
    held: new Set(["fun"]),
  };
  const back = planFromParams(planToParams(draft), model());
  assert.deepEqual([...back.held], ["fun"]);
  assert.deepEqual([...back.hide], ["fun", "net"]);
});

test("the notice says what a link opened", () => {
  const draft = (plan, held = 0, hide = 0) => ({
    plan: new Set(Array.from({ length: plan }, (_, i) => `p${i}`)),
    held: new Set(Array.from({ length: held }, (_, i) => `h${i}`)),
    hide: new Set(Array.from({ length: hide }, (_, i) => `x${i}`)),
  });
  const opened = "This link opened a poster with";
  for (const [counts, text] of [
    [[1], `${opened} 1 planned certification.`],
    [[2, 1, 4], `${opened} 2 planned certifications and 1 you already have.`],
    [[0, 1], `${opened} 1 certification you already have.`],
    [[0, 3], `${opened} 3 certifications you already have.`],
    [[0, 0, 1], `${opened} 1 certification taken off it.`],
    [
      [0],
      "This link names no certification of this poster, so yours has not changed.",
    ],
  ])
    assert.equal(linkNotice(draft(...counts)), text);
});

test("an empty poster says why it is empty", () => {
  const says = (state) =>
    emptyNote({ nothingShown: false, hiddenMatches: [], ...state });
  for (const advanced of [false, true]) {
    const back = advanced ? /Edit my poster.*Clear/ : /Clear/;
    assert.match(
      says({ nothingShown: true, advanced }),
      /^Every certification is hidden/,
    );
    assert.match(says({ nothingShown: true, advanced }), back);
    // what the visitor looks for is there, but they hid it
    const one = says({ hiddenMatches: ["Azure Administrator"], advanced });
    assert.match(one, /^Azure Administrator is hidden on your poster/);
    assert.match(one, back);
    assert.match(
      says({ hiddenMatches: ["A", "B", "C"], advanced }),
      /^A and 2 more match, but are hidden/,
    );
    assert.match(says({ advanced }), /^No certification matches\./);
  }
  // the simple view has no filter for retired certifications, so it says where they are
  assert.match(says({ advanced: false }), /in advanced mode/);
});

// --- The arrows -------------------------------------------------------------------------------------

test("an arrow runs out of a side, along the gutter and into the target's side", () => {
  const a = { left: 0, top: 0, right: 100, bottom: 40 };
  const b = { left: 200, top: 100, right: 300, bottom: 140 };
  // To the right: out low on the source's side, down beside the target, into its side high.
  assert.deepEqual(routePoints(a, b), [
    [107, 28],
    [179, 28],
    [179, 112],
    [193, 112],
  ]);
  // To the left: down the outer lane of the source's gutter, into the target's right side high, above where arrows leave it (so two
  // arrows into tiles facing each other across a gutter never meet at one height).
  assert.deepEqual(routePoints(b, a), [
    [193, 128],
    [169, 128],
    [169, 12],
    [107, 12],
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
    [-7, 28],
    [-10, 28],
    [-10, 112],
    [-7, 112],
  ]);
  // Down past a stack of the column into a lower row: on the right of the tiles, when asked.
  const stack = [
    { left: 0, top: 60, right: 100, bottom: 100 },
    { left: 0, top: 110, right: 100, bottom: 150 },
  ];
  const lower = { left: 0, top: 220, right: 100, bottom: 260 };
  assert.deepEqual(
    routePoints(a, lower, { left: -20, right: 150 }, stack, {
      skipRight: true,
    }),
    [
      [107, 28],
      [135, 28],
      [135, 232],
      [107, 232],
    ],
  );
  // One lane further out (the plan's solid arrows, beside the dashed suggestions).
  assert.equal(
    routePoints(a, stack[1], { left: -40, right: 130 }, [stack[0]], {
      lane: 1,
    })[1][0],
    -7 - 24,
  );
  // Asked for the right side: down the right of the tiles, into the target's right side.
  assert.deepEqual(
    routePoints(a, below, { left: -40, right: 150 }, [], { side: "right" }),
    [
      [107, 28],
      [121, 28],
      [121, 112],
      [107, 112],
    ],
  );
  // Down and to the left on the right side: out right, down, across below into the target.
  assert.deepEqual(
    routePoints(
      b,
      { left: 0, top: 200, right: 100, bottom: 240 },
      undefined,
      [],
      {
        side: "right",
      },
    ),
    [
      [307, 128],
      [321, 128],
      [321, 212],
      [107, 212],
    ],
  );
  // Into the stack itself: down the left as before (to the edge of the cell).
  assert.equal(
    routePoints(a, stack[1], { left: -20, right: 130 }, [stack[0]], {
      skipRight: true,
    })[1][0],
    -20,
  );
  // A tile in the way of the short route: a way round it that crosses no tile.
  const far = { left: 400, top: 0, right: 500, bottom: 40 };
  const wall = { left: 200, top: -20, right: 300, bottom: 60 };
  const round = routePoints(a, far, undefined, [wall]);
  assert.deepEqual(round[0], [107, 20]);
  assert.deepEqual(round.at(-1), [393, 20]);
  for (let i = 1; i < round.length; i++) {
    const [ax, ay] = round[i - 1];
    const [bx, by] = round[i];
    assert.ok(ax === bx || ay === by, "square corners");
    assert.ok(
      !(
        Math.max(ax, bx) > wall.left - 6 &&
        Math.min(ax, bx) < wall.right + 6 &&
        Math.max(ay, by) > wall.top - 6 &&
        Math.min(ay, by) < wall.bottom + 6
      ),
      "clear of the tile in the way",
    );
  }
  const d = roundedPath(routePoints(a, b));
  assert.match(d, /^M 107 28 L .* Q 179 28 .* L 193 112$/);
});

// --- The plan's exams: status, offers and dates -----------------------------------------------------

test("an exam's badges say its status and what changes", () => {
  assert.deepEqual(examBadges(undefined), []);
  assert.deepEqual(examBadges({ status: "NEW" }), []);
  const retiring = {
    status: "RETIRING",
    retires: "2027-02-01",
    replacement: "AZ-401",
  };
  // On its last day an exam can still be taken; from the next day on it is a thing of the past.
  for (const [today, word] of [
    ["2026-12-23", "Retires"],
    ["2027-02-01", "Retires"],
    ["2027-02-02", "Retired"],
  ])
    assert.deepEqual(examBadges(retiring, today), [
      {
        kind: "retiring",
        text: `${word} February 1, 2027, replaced by AZ-401`,
      },
    ]);
  assert.equal(
    examBadges({ status: "RETIRING" }, "2027-02-02")[0].text,
    "Retires soon",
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
  // Some GitHub guides name only the month: the badge does not make up a day.
  for (const [guideChange, text] of [
    ["upcoming", "Study guide changes in March 2027"],
    ["recent", "Study guide changed in March 2027"],
  ])
    assert.equal(
      examBadges({ guideChange, guideChangeDate: "2027-03" })[0].text,
      text,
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
  const certifications = sampleCertifications;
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
  const next = sampleNextSteps;
  const path = planPath({
    certs,
    nextSteps: next,
    plan: new Set(["azure-fundamentals", "azure-administrator"]),
    held: new Set(),
  });
  const has = (from, to) =>
    path.edges.some((edge) => edge.from === from && edge.to === to);
  assert.ok(has("azure-fundamentals", "azure-administrator"));
  assert.ok(has("azure-administrator", "azure-solutions-architect"));
  // AZ-900 leads only to AZ-104 (and AI-200): everything else follows AZ-104, not AZ-900.
  for (const slug of [
    "azure-solutions-architect",
    "azure-network-engineer-associate",
    "windows-server-hybrid-administrator",
  ])
    assert.ok(!has("azure-fundamentals", slug), `not past AZ-104: ${slug}`);
  assert.ok(has("azure-administrator", "azure-network-engineer-associate"));
  assert.ok(has("azure-administrator", "windows-server-hybrid-administrator"));
  // AI-103 takes its arrow from AI-901 (its next step), and AI-300 and AI-200 from AI-103, which lists
  // them too (cert-relations.json links AI-103 both ways with AI-300 and with AI-200).
  const ai = planPath({
    certs,
    nextSteps: next,
    plan: new Set([
      "azure-ai-fundamentals",
      "azure-ai-apps-and-agents-developer-associate",
      "azure-ai-cloud-developer-associate",
      "operationalizing-machine-learning-and-generative-ai-solutions",
    ]),
    held: new Set(),
  });
  const hasAi = (from, to) =>
    ai.edges.some((edge) => edge.from === from && edge.to === to);
  assert.ok(
    hasAi(
      "azure-ai-fundamentals",
      "azure-ai-apps-and-agents-developer-associate",
    ),
  );
  assert.ok(
    hasAi(
      "azure-ai-apps-and-agents-developer-associate",
      "operationalizing-machine-learning-and-generative-ai-solutions",
    ),
  );
  assert.ok(
    hasAi(
      "azure-ai-apps-and-agents-developer-associate",
      "azure-ai-cloud-developer-associate",
    ),
  );
  assert.ok(
    !hasAi("azure-ai-fundamentals", "azure-ai-cloud-developer-associate"),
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

test("on the real poster, an outgrown fundamentals certification adds no next steps, as on the roadmap", () => {
  const certifications = sampleCertifications;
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
  const next = sampleNextSteps;
  const stageOf = (path, slug) =>
    path.sections
      .flatMap((section) => section.stages)
      .find((stage) => stage.slugs.includes(slug))?.label;
  // Holding only AZ-900, AI-200 is one of its strong follow-ons.
  const beginner = planPath({
    certs,
    nextSteps: next,
    plan: new Set(),
    held: new Set(["azure-fundamentals"]),
  });
  assert.equal(
    stageOf(beginner, "azure-ai-cloud-developer-associate"),
    "Strong follow-on",
  );
  assert.ok(
    !outgrownFundamentals(
      certs,
      next,
      new Set(["azure-fundamentals"]),
      "azure-fundamentals",
    ),
  );
  // Holding AZ-104 too, AZ-900 is outgrown: AI-200 is what AZ-104 makes of it, a step that fits an
  // interest, and the section still names AZ-900 as part of the path.
  const held = new Set(["azure-fundamentals", "azure-administrator"]);
  assert.ok(outgrownFundamentals(certs, next, held, "azure-fundamentals"));
  const holder = planPath({ certs, nextSteps: next, plan: new Set(), held });
  assert.equal(
    stageOf(holder, "azure-ai-cloud-developer-associate"),
    "Fits your interest",
  );
  assert.ok(
    holder.sections.some((section) =>
      section.sources.includes("azure-fundamentals"),
    ),
  );
  assert.ok(
    !holder.edges.some((edge) => edge.from === "azure-fundamentals"),
    "no arrow leaves the outgrown certification",
  );
  // The sections are the same whatever order the held set was put together in (Undo sorts it by slug,
  // which puts AZ-104 before AZ-900).
  const reversed = planPath({
    certs,
    nextSteps: next,
    plan: new Set(),
    held: new Set(["azure-administrator", "azure-fundamentals"]),
  });
  assert.deepEqual(
    reversed.sections.map((section) => section.sources),
    holder.sections.map((section) => section.sources),
  );
  assert.deepEqual(holder.sections[0].sources, [
    "azure-fundamentals",
    "azure-administrator",
  ]);
  // Planning AZ-104 is not holding it: the beginner keeps AZ-900's steps.
  const planned = planPath({
    certs,
    nextSteps: next,
    plan: new Set(["azure-administrator"]),
    held: new Set(["azure-fundamentals"]),
  });
  assert.equal(
    stageOf(planned, "azure-ai-cloud-developer-associate"),
    "Strong follow-on",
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

test("certifications on one path stack their next steps, each stage once", () => {
  const steps = {
    fun: [
      { label: "Role-based", direct: true, slugs: ["admin"], summary: "a" },
      { label: "Expert", direct: false, slugs: ["arch"], summary: "old" },
    ],
    admin: [
      { label: "Expert", direct: true, slugs: ["arch"], summary: "new" },
      { label: "Adjacent", direct: false, slugs: ["net"] },
    ],
    sec: [{ label: "Expert", direct: true, slugs: ["cyber"] }],
  };
  const path = planPath({
    certs: model(),
    nextSteps: steps,
    plan: new Set(["admin", "sec"]),
    held: new Set(["fun"]),
  });
  // AZ-900 and AZ-104 stack; the security track stays a section of its own.
  assert.deepEqual(
    path.sections.map((section) => section.sources),
    [["fun", "admin"], ["sec"]],
  );
  const [stack] = path.sections;
  // "Role-based" is done (admin is planned); "Expert" is combined, with the later explanation.
  assert.deepEqual(
    stack.stages.map((stage) => [stage.label, stage.slugs, stage.summary]),
    [
      ["Expert", ["arch"], "new"],
      ["Adjacent", ["net"], undefined],
    ],
  );
});

test("the stages of a path become one list: each certification once, at its strongest level, with that text", () => {
  const leads = ["The exam to take next:", "The exams to take next, in order:"];
  const stage = (level, notes, extra = {}) => ({
    label: `L${level}`,
    level,
    direct: level <= 2,
    slugs: Object.keys(notes),
    notes,
    ...extra,
  });
  const first = { exams: ["XX-104"], any: false, firm: false, text: "Wait." };
  const stages = [
    // after the first certification of the path
    stage(1, { admin: "fun to admin" }, { leads, summary: leads[0] }),
    stage(
      3,
      { net: "fun to net", data: "fun to data", ops: "fun to ops" },
      { interests: { net: "networks", ops: "tools" }, firsts: { net: first } },
    ),
    stage(5, { arch: "fun to arch" }, { firsts: { arch: first } }),
    // after the next one
    stage(1, { arch: "admin to arch" }, { leads, summary: leads[0] }),
    stage(2, { net: "admin to net" }, { summary: "Strong:" }),
    stage(3, { data: "admin to data" }),
  ];
  const before = structuredClone(stages);
  assert.deepEqual(mergeStages(stages), [
    {
      label: "L1",
      level: 1,
      direct: true,
      slugs: ["admin", "arch"],
      notes: { admin: "fun to admin", arch: "admin to arch" },
      leads,
      summary: leads[1],
    },
    {
      label: "L2",
      level: 2,
      direct: true,
      slugs: ["net"],
      notes: { net: "admin to net" },
      summary: "Strong:",
    },
    // of two equal relationships, the one with the certification that is further on the path
    {
      label: "L3",
      level: 3,
      direct: false,
      slugs: ["ops", "data"],
      notes: { ops: "fun to ops", data: "admin to data" },
      interests: { ops: "tools" },
    },
  ]);
  assert.deepEqual(stages, before, "the page's data stays as it is");
});

test("after AZ-900 and AZ-104, AZ-305 is the next step and not also too early", () => {
  const certs = new Map(
    sampleCertifications.map((cert) => [
      cert.slug,
      {
        slug: cert.slug,
        tier: cert.tier,
        exams: cert.exams.map((exam) => exam.code),
        prerequisites: cert.prerequisites.flatMap(
          (item) => item.certifications,
        ),
        retired: Boolean(cert.retired),
        column: posterColumn(cert, certPosterOverlay),
      },
    ]),
  );
  const { sections } = planPath({
    certs,
    nextSteps: sampleNextSteps,
    plan: new Set(["azure-administrator"]),
    held: new Set(["azure-fundamentals"]),
  });
  assert.equal(sections.length, 1);
  const [{ stages }] = sections;
  const named = (stage) =>
    stage.slugs.map((slug) => certs.get(slug).exams.join("+"));
  assert.deepEqual(named(stages[0]), ["AZ-104", "AZ-305"]);
  const [ofAdmin] = sampleNextSteps["azure-administrator"];
  assert.equal(
    stages[0].notes["azure-solutions-architect"],
    ofAdmin.notes["azure-solutions-architect"],
  );
  assert.equal(stages[0].summary, stages[0].leads[1]);
  assert.ok(!stages.slice(1).flatMap(named).includes("AZ-305"));
});

test("a planned Expert the plan already leads to gets only the plan's own arrow", () => {
  const certifications = sampleCertifications;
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
        retired: Boolean(cert.retired),
        column: posterColumn(cert, certPosterOverlay),
      },
    ]),
  );
  // not one from every suggestion that would meet the same prerequisite
  const expert = "agentic-ai-business-solutions-architect";
  const { edges } = planPath({
    certs,
    nextSteps: sampleNextSteps,
    plan: new Set(["intelligent-applications-builder-associate", expert]),
    held: new Set(["power-platform-fundamentals"]),
  });
  assert.deepEqual(
    edges.filter((edge) => edge.to === expert).map((edge) => edge.from),
    ["intelligent-applications-builder-associate"],
  );
});

// --- What ties a next step to the certification it follows --------------------------------------------

test("a step's tie-in says only what the data supports", () => {
  const cert = (code, tier, columns) => ({
    slug: code.toLowerCase(),
    tier,
    exams: [code],
    prerequisites: [],
    columns,
    column: columns[0],
  });
  const certs = new Map(
    [
      cert("AI-901", "fundamentals", ["azure-ai"]),
      cert("AI-103", "associate", ["azure-ai"]),
      cert("AI-300", "associate", ["azure-ai"]),
      cert("DP-420", "associate", ["azure-ai", "azure-data"]),
      cert("DP-300", "associate", ["azure-data"]),
      cert("AB-100", "expert", ["aibusiness"]),
    ].map((item) => [item.slug, item]),
  );
  const names = {
    "azure-ai": "Azure AI",
    "azure-data": "Azure Data",
    aibusiness: "AI Business",
  };
  const say = (relation, direct, from, to) =>
    stepContext({
      relation,
      direct,
      from,
      to,
      certs,
      columnName: (id) => names[id],
    });
  // Same column, a direct step a level up: builds on it.
  assert.equal(say("up", true, "ai-901", "ai-103"), "Builds on AI-901.");
  // The same, but only adjacent in the roadmap: no claim to build on it.
  assert.equal(
    say("up", false, "ai-901", "ai-103"),
    "Related to AI-901, but not a direct next step.",
  );
  assert.equal(
    say("same", true, "ai-103", "ai-300"),
    "Pairs well with AI-103, at the same level.",
  );
  assert.equal(
    say("same", false, "ai-103", "ai-300"),
    "Related to AI-103, at the same level.",
  );
  assert.equal(
    say("other", true, "ai-103", "ai-901"),
    "Often added after AI-103 to broaden your skills.",
  );
  // Another column: it says which two areas it joins, never that it builds on anything.
  assert.equal(
    say("up", true, "ai-300", "dp-300"),
    "Takes you from Azure AI across to Azure Data.",
  );
  assert.equal(
    say("up", true, "ai-300", "ab-100"),
    "Takes you from Azure AI across to AI Business.",
  );
  // A tile across two columns shares a column with each of them: it is the same area.
  assert.equal(say("up", true, "ai-901", "dp-420"), "Builds on AI-901.");
  assert.equal(
    say("same", true, "dp-300", "dp-420"),
    "Pairs well with DP-300, at the same level.",
  );
  // A prerequisite is explained elsewhere; unknown columns say nothing about the areas.
  assert.equal(say("requires", true, "ai-103", "ab-100"), "");
  const bare = new Map([
    [
      "a",
      {
        slug: "a",
        tier: "associate",
        exams: ["X-1"],
        prerequisites: [],
        column: "",
      },
    ],
    [
      "b",
      {
        slug: "b",
        tier: "associate",
        exams: ["X-2"],
        prerequisites: [],
        column: "",
      },
    ],
  ]);
  assert.equal(
    stepContext({
      relation: "up",
      direct: true,
      from: "a",
      to: "b",
      certs: bare,
      columnName: String,
    }),
    "Related to X-1.",
  );
});

test("on the real poster, every next step's tie-in is true to its columns and its stage", () => {
  const { certifications } = loadCertPoster(root);
  const roadmap = readRoadmap(root);
  const columnNames = new Map(
    POSTER_COLUMNS.map((column) => [column.id, column.name]),
  );
  const certs = new Map(
    certifications.map((cert) => {
      const own = posterColumn(cert, certPosterOverlay);
      const columns = certPosterOverlay.posterBridges?.[cert.slug] ?? [own];
      return [
        cert.slug,
        {
          slug: cert.slug,
          tier: cert.tier,
          exams: cert.exams.map((exam) => exam.code),
          prerequisites: [],
          column: columns[0],
          columns,
        },
      ];
    }),
  );
  const next = certNextSteps(certifications, roadmap.nextSteps);
  let pairs = 0;
  for (const [from, groups] of Object.entries(next))
    for (const group of groups)
      for (const to of group.slugs) {
        if (!certs.has(from) || !certs.has(to)) continue;
        for (const relation of ["up", "same", "other"]) {
          pairs++;
          const line = stepContext({
            relation,
            direct: group.direct,
            from,
            to,
            certs,
            columnName: (id) => columnNames.get(id),
          });
          const label = `${from} > ${to} (${relation}, ${group.direct ? "direct" : "adjacent"}): ${line}`;
          const a = certs.get(from);
          const b = certs.get(to);
          const shared = a.columns.some((id) => b.columns.includes(id));
          assert.ok(line.endsWith("."), label);
          assert.ok(!/goes deeper|undefined/.test(line), label);
          assert.ok(line.includes(a.exams[0]) || !shared, label);
          if (!shared) {
            assert.match(line, /^Takes you from .+ across to .+\.$/, label);
            assert.ok(
              line.includes(columnNames.get(a.columns[0])) &&
                line.includes(columnNames.get(b.columns[0])),
              label,
            );
          }
          if (shared && !group.direct)
            assert.ok(!/Builds on|Pairs well/.test(line), label);
        }
      }
  assert.ok(pairs > 600, `checked every pair: ${pairs}`);
});

test("the prerequisites dropdown says whether one or all of them are needed, and that they must be active", () => {
  assert.equal(
    prerequisiteNote(13, false),
    "At least one of these certifications must be active for you to earn this certification.",
  );
  assert.equal(
    prerequisiteNote(2, false),
    "At least one of these certifications must be active for you to earn this certification.",
  );
  assert.equal(
    prerequisiteNote(3, true),
    "All of these certifications must be active for you to earn this certification.",
  );
  assert.equal(
    prerequisiteNote(1, false),
    "This certification must be active for you to earn this certification.",
  );
  assert.equal(prerequisiteNote(1, true), prerequisiteNote(1, false));
});

test("a section's stages from level 3 on fold into More options, unless nothing would be left open", () => {
  const stage = (level, slugs) => ({
    label: `L${level}`,
    level,
    direct: level <= 2,
    slugs,
  });
  const folded = foldStages([
    stage(1, ["a"]),
    stage(3, ["b", "c"]),
    stage(4, ["c", "d"]),
  ]);
  assert.deepEqual(
    folded.open.map((s) => s.level),
    [1],
  );
  assert.deepEqual(
    folded.more.map((s) => s.level),
    [3, 4],
  );
  assert.equal(folded.count, 3);
  // a section whose best step is level 3 keeps everything open
  const open = foldStages([stage(3, ["b"]), stage(5, ["e"])]);
  assert.equal(open.more.length, 0);
  assert.equal(open.open.length, 2);
  assert.equal(open.count, 0);
});

test("the list shows the weaker next steps of a section once its box is open", () => {
  const stage = (level, slugs, mentioned) => ({
    label: `L${level}`,
    level,
    direct: level <= 2,
    slugs,
    ...(mentioned ? { mentioned } : {}),
  });
  const sections = [
    {
      sources: ["fun", "admin"],
      // An open stage has a button for the prerequisite its explanation names, too.
      stages: [stage(1, ["arch"], ["sec"]), stage(3, ["net"]), stage(5, ["x"])],
    },
    // Nothing below level 3, so it has no box.
    { sources: ["word"], stages: [stage(3, ["excel"])] },
  ];
  const listed = (...opened) => [...listedSteps(sections, new Set(opened))];
  assert.deepEqual(listed(), ["arch", "sec", "excel"]);
  assert.deepEqual(listed(sectionKey(sections[0])), [
    "arch",
    "sec",
    "net",
    "x",
    "excel",
  ]);
  assert.deepEqual(listed("admin"), listed());
});

test("a next step the poster does not mark has no arrow, and stays in the panel", () => {
  const input = {
    certs: model(),
    nextSteps,
    plan: new Set(["admin"]),
    held: new Set(["fun"]),
  };
  const whole = planPath(input);
  assert.deepEqual([...whole.suggested].sort(), ["arch", "net"]);
  const path = planPath({ ...input, marked: (slug) => slug !== "net" });
  assert.deepEqual([...path.suggested], ["arch"]);
  assert.deepEqual(path.sections, whole.sections);
  assert.deepEqual(
    path.edges,
    whole.edges.filter((edge) => edge.to !== "net"),
  );
  // What the visitor holds and plans is on the path whatever is marked.
  const plan = planPath({ ...input, marked: () => false });
  assert.deepEqual(plan.edges, [{ from: "fun", to: "admin", next: false }]);
  // No arrow runs through it either.
  const climb = {
    ...input,
    nextSteps: {
      fun: [{ label: "x", direct: true, slugs: ["admin", "arch"] }],
      admin: [{ label: "x", direct: true, slugs: ["arch"] }],
    },
    plan: new Set(["fun"]),
    held: new Set(),
  };
  const arrows = (marked) =>
    planPath({ ...climb, marked }).edges.map(({ from, to }) => `${from}>${to}`);
  assert.ok(arrows().includes("admin>arch"));
  assert.deepEqual(
    arrows((slug) => slug !== "admin"),
    ["fun>arch"],
  );
});

test("the Download menu says why there are no next steps to include", () => {
  const text = (planned, shown) => emptyNextStepsText({ planned, shown });
  assert.equal(text(false, true), "(none to suggest yet)");
  assert.equal(text(false, false), "(none to suggest yet)");
  // the steps exist but the visitor switched them off
  assert.equal(text(true, false), '("Show next steps" is off)');
  assert.equal(text(true, true), "(nothing left to suggest)");
});

test("the search puts a certification's own code and name before its job roles", () => {
  const developer = {
    name: "Azure AI Cloud Developer Associate",
    exams: ["AI-200"],
  };
  const foundations = { name: "GitHub Foundations", exams: ["GH-900"] };
  assert.equal(searchRank("ai-200", developer), 0);
  assert.equal(searchRank(" GitHub  foundations", foundations), 0);
  assert.equal(searchRank("foundations github", foundations), 1);
  assert.equal(searchRank("GitHub Foundations", foundations), 0);
  assert.equal(searchRank("developer", developer), 1);
  assert.equal(searchRank("azure ai-2", developer), 2);
  // GitHub Foundations is found by "developer" only because it lists that job role
  assert.equal(searchRank("developer", foundations), 3);
  assert.equal(searchRank("", developer), 3);
  assert.equal(searchRank("developer", undefined), 3);
  assert.equal(searchRank("AI200", developer), 0);
});

test("a search finds an exam code however it is typed", () => {
  assert.deepEqual(searchWords("  Fabric  DATA "), ["fabric", "data"]);
  assert.deepEqual(searchWords("AZ-104"), ["az-104"]);
  assert.deepEqual(searchWords("AZ104 sc300"), ["az-104", "sc-300"]);
  // on the way to the whole code
  assert.deepEqual(searchWords("az1"), ["az-1"]);
  // pasted from a text editor, with a dash or a hyphen that does not break
  assert.deepEqual(searchWords("AZ\u2011104 AZ\u2013305"), [
    "az-104",
    "az-305",
  ]);
  // not codes: a product with one letter, a longer number, a word around it
  assert.deepEqual(searchWords("M365 D365 ws2025 xaz104"), [
    "m365",
    "d365",
    "ws2025",
    "xaz104",
  ]);
  assert.deepEqual(searchWords(" \t\n "), []);
});

test("the poster opens in a simple view, with the planning controls behind advanced mode", () => {
  const markup = readFileSync(
    "src/components/CertificationPoster.astro",
    "utf8",
  )
    .split("---")
    .slice(2)
    .join("---");
  // the opening tag that holds a marker
  const tagWith = (marker) => {
    const at = markup.search(new RegExp(`${marker}(?![\\w-])`));
    assert.ok(at > 0, `${marker} is not on the page`);
    const start = markup.lastIndexOf("<", at);
    return markup.slice(start, markup.indexOf(">", at) + 1);
  };
  for (const marker of [
    "data-filters-toggle",
    "data-filters",
    "data-poster-explain",
    "data-poster-about",
    "data-draft-copy",
    "data-draft-areas",
    "data-draft-calendar",
    "data-draft-checklist",
    "data-draft-order-reset",
    "data-draft-vouchers",
    "data-checklist-download",
  ])
    assert.match(tagWith(marker), /\sdata-advanced(?![\w-])/, marker);
  // what the simple view keeps
  for (const marker of [
    'name="q"',
    "data-advanced-toggle",
    "data-poster-download",
    "data-poster-fullscreen",
    'data-download="pdf"',
    'data-download="png"',
    'data-download="html"',
    "data-draft-toggle",
    "data-draft-reset",
    "data-draft-exams",
  ])
    assert.doesNotMatch(tagWith(marker), /\sdata-advanced(?![\w-])/, marker);
  assert.match(
    markup,
    /\.cert-poster-wrap:not\(\.is-advanced\) \[data-advanced\]/,
  );
  // planned and earned can be marked in both; taking a certification off the poster is advanced
  assert.match(markup, /:not\(\.is-advanced\) :global\(\[data-draft-hide\]\)/);
});

test("a download takes along the part of each of the site's fonts that has the letters of English", () => {
  assert.equal(hasEnglishLetters("U+20-7E, U+A0-FF, U+131"), true);
  assert.equal(hasEnglishLetters("U+0000-00FF,U+0131"), true);
  assert.equal(hasEnglishLetters("U+20, U+A0, U+400-45F"), false);
  assert.equal(hasEnglishLetters("U+41"), false);
  assert.equal(hasEnglishLetters(""), false);
  // A font that a download does not find is replaced by the browser's own without an error, so the fonts of the
  // site have to stay what the script looks for: one part with these letters per face, with a file of its own.
  const styles = readFileSync(
    join(root, "src/assets/styles/global.css"),
    "utf8",
  );
  const sheets = [...styles.matchAll(/^@import "(@fontsource[^"]+)";$/gm)];
  assert.ok(sheets.length > 0, "global.css brings the fonts from @fontsource");
  for (const [, sheet] of sheets) {
    const faces = [
      ...readFileSync(join(root, "node_modules", sheet), "utf8").matchAll(
        /@font-face\s*\{([^}]*)\}/g,
      ),
    ].filter(([, face]) =>
      hasEnglishLetters(face.match(/unicode-range:([^;}]*)/)?.[1] ?? ""),
    );
    assert.equal(faces.length, 1, sheet);
    assert.match(faces[0][1], /src:\s*url\([^)]+\.woff2/, sheet);
  }
  // The text of the downloaded page is set in the font of the site.
  const script = readFileSync(
    join(root, "src/assets/scripts/certification-poster.ts"),
    "utf8",
  );
  assert.match(script, /\.cert-download-head \{[^}]*var\(--site-font\)/);
  assert.match(styles, /--site-font:/);
});

test("the PNG is tried at twice the size, then at one a phone can make", () => {
  const [sharp, phone] = pngScales(2400, 2200);
  assert.equal(sharp, 2);
  assert.ok(2400 * phone * 2200 * phone <= 16.7e6 && phone > 1);
  // a long plan under the poster: no side over what a browser allows
  for (const scale of pngScales(2400, 9000)) assert.ok(9000 * scale <= 16000);
  // a small picture (only the plan) needs one try
  assert.deepEqual(pngScales(1000, 600), [2]);
});
