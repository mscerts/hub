// src/utils/guide-changes/{diff,state,render}.mjs: how two versions of a study guide are compared,
// what state a history is in on a given day, and the pages built from it (docs/study-guide-changes.md).
// Offline; the guides are the small fixtures of tests/fixtures/study-guide-changes.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import {
  emptyHistory,
  recordVersion,
} from "../../scripts/lib/guide-history.mjs";
import {
  MOVE_THRESHOLD,
  moveEdge,
  REWORD_THRESHOLD,
  align,
  changeKind,
  compareVersions,
  diffVersions,
  norm,
  similarity,
  topicOverlap,
  VERSION_TITLE_THRESHOLD,
} from "../../src/utils/guide-changes/diff.mjs";
import {
  areaGraph,
  comparisonFor,
  comparisonInput,
  groupGraph,
  mergeGuides,
} from "../../src/utils/guide-changes/compare.mjs";
import {
  buildChangePage,
  wordDiff,
} from "../../src/utils/guide-changes/render.mjs";
import {
  changeLog,
  changeSize,
  daysBetween,
  dayBefore,
  firstRecorded,
  onDate,
  prettyDate,
  rewordedTasks,
  shortLabels,
  summarise,
  untilDate,
  versionState,
} from "../../src/utils/guide-changes/state.mjs";
import { keptElsewhere } from "../../src/utils/guide-changes/notes.mjs";
import {
  taskFingerprint,
  taskTuples,
} from "../../src/utils/guide-changes/task-review.mjs";
import {
  domains,
  guide,
  withPriorSection,
} from "../fixtures/study-guide-changes/guides.mjs";

const kindOf = (a, b) => changeKind(diffVersions(a, b));
const at = (iso) => new Date(`${iso}T12:00:00Z`);

/** A history of the given `[asOf, domains, firstSeen]` versions, recorded in order. */
function historyOf(...versions) {
  let history = emptyHistory("DP-700");
  for (const [asOf, doms, seen, audience] of versions)
    history = recordVersion(
      history,
      guide({ asOf, domains: doms, audience }),
      seen,
    ).history;
  return history;
}

const REWEIGHED = () =>
  domains((d) => {
    d[0].min = 25;
    d[0].max = 30;
    d[1].min = 35;
    d[1].max = 40;
  });
const TOPICS = () =>
  domains((d) => {
    d[0].groups[0].tasks[0] = "Configure Spark and Python workspace settings";
    d[1].groups[0].tasks.push(
      "Handle duplicate, missing, and late-arriving data",
    );
    d[2].groups[0].tasks.shift();
  });
const REWRITTEN = () =>
  domains((d) => {
    d[0].groups[0].tasks = [
      "Plan agent governance",
      "Define data products",
      "Review capacity",
    ];
    d[0].groups[1].tasks = [
      "Build semantic links",
      "Publish lineage",
      "Audit sharing",
    ];
    d[1].groups[0].tasks = [
      "Stream telemetry",
      "Window events",
      "Join reference data",
    ];
  });

// ---------------------------------------------------------------------------
// diff
// ---------------------------------------------------------------------------

test("a reworded skill is paired with its old wording, an unrelated one is not", () => {
  assert.ok(
    similarity(
      "Configure Spark workspace settings",
      "Configure Spark and Python workspace settings",
    ) >= REWORD_THRESHOLD,
  );
  assert.ok(
    similarity("Monitor data ingestion", "Design a streaming loading pattern") <
      REWORD_THRESHOLD,
  );
  assert.ok(
    similarity("Create databases", "Create database") > 0.9,
    "a plural is the same word",
  );

  const entries = align(
    ["Configure Spark workspace settings", "Monitor data ingestion"],
    [
      "Configure Spark and Python workspace settings",
      "Design a streaming loading pattern",
    ],
  );
  const pairs = entries.map((e) => [e.old ?? null, e.new ?? null]);
  assert.equal(pairs.length, 3);
  assert.deepEqual(pairs[0], [
    "Configure Spark workspace settings",
    "Configure Spark and Python workspace settings",
  ]);
  assert.ok(
    pairs.some((p) => p[0] === "Monitor data ingestion" && p[1] === null),
    "the old one is removed",
  );
  assert.ok(
    pairs.some(
      (p) => p[0] === null && p[1] === "Design a streaming loading pattern",
    ),
    "the new one is added",
  );
});

test("the kind of change: none, weights, topics, rewritten", () => {
  const base = guide({ asOf: "2026-10-01", domains: domains() });
  assert.equal(
    kindOf(base, guide({ asOf: "2026-11-16", domains: domains() })),
    "none",
    "only the date differs",
  );
  assert.equal(
    kindOf(base, guide({ asOf: "2026-11-16", domains: REWEIGHED() })),
    "weights",
  );
  assert.equal(
    kindOf(base, guide({ asOf: "2026-11-16", domains: TOPICS() })),
    "topics",
  );
  assert.equal(
    kindOf(base, guide({ asOf: "2026-11-16", domains: REWRITTEN() })),
    "rewritten",
  );
});

test("a changed audience profile alone is a topics change", () => {
  const base = guide({ asOf: "2026-10-01", domains: domains() });
  const audience = [
    "### Audience profile",
    "As a candidate for this exam, you build, secure and run data solutions on Azure.",
    "Your competencies include:",
    "- Designing data pipelines.",
    "- Monitoring and tuning workloads.",
    "- Governing data products.",
  ];
  const diff = diffVersions(
    base,
    guide({ asOf: "2026-11-16", domains: domains(), audience }),
  );
  assert.equal(diff.audience.changed, true);
  assert.equal(changeKind(diff), "topics");
  assert.equal(diff.stats.added + diff.stats.removed + diff.stats.reworded, 0);
});

test("the counts of a topics change", () => {
  const diff = diffVersions(
    guide({ asOf: "2026-10-01", domains: domains() }),
    guide({ asOf: "2026-11-16", domains: TOPICS() }),
  );
  assert.equal(diff.ok, true);
  assert.deepEqual(
    [
      diff.stats.added,
      diff.stats.removed,
      diff.stats.reworded,
      diff.stats.weightsChanged,
    ],
    [1, 1, 1, false],
  );
  assert.equal(diff.stats.totalBefore, 12);
  assert.equal(diff.stats.totalNow, 12);
});

test("a domain that appears or disappears is matched by title and listed as added or removed", () => {
  const diff = diffVersions(
    guide({ asOf: "2026-10-01", domains: domains() }),
    guide({
      asOf: "2026-11-16",
      domains: domains((d) => {
        d.pop();
        d.push({
          title: "Govern data",
          min: 30,
          max: 35,
          groups: [{ title: "Apply policies", tasks: ["Label items"] }],
        });
      }),
    }),
  );
  assert.deepEqual(
    diff.domains.map((d) => [d.status, d.title]),
    [
      ["same", "Implement and manage an analytics solution"],
      ["same", "Ingest and transform data"],
      ["added", "Govern data"],
      ["removed", "Monitor and optimize an analytics solution"],
    ],
    "a removed domain comes last",
  );
});

test("a guide that cannot be read falls back to a line comparison", () => {
  const diff = diffVersions(
    ["## Skills measured as of October 1, 2026", "Some prose", "More prose"],
    ["## Skills measured as of November 16, 2026", "Some prose", "Other prose"],
  );
  assert.equal(diff.ok, false);
  assert.equal(changeKind(diff), "unreadable");
  assert.equal(
    changeKind(
      diffVersions(
        ["## Skills measured", "Some prose"],
        ["## Skills measured as of May 1, 2026", "Some prose"],
      ),
    ),
    "none",
    "a new date over the same prose is no change",
  );
});

// ---------------------------------------------------------------------------
// state
// ---------------------------------------------------------------------------

test("small date helpers", () => {
  assert.equal(prettyDate("2026-03-02"), "March 2, 2026");
  assert.equal(prettyDate("2026-07"), "July 2026");
  assert.equal(dayBefore("2026-03-01"), "2026-02-28");
  assert.equal(dayBefore("2026-03"), "2026-02-28");
  assert.equal(onDate("2026-03-02"), "on March 2, 2026");
  assert.equal(onDate("2026-03"), "in March 2026");
  assert.equal(untilDate("2026-03-02"), "until March 1, 2026");
  assert.equal(untilDate("2026-03"), "before March 2026");
  assert.equal(daysBetween("2026-10-01", "2026-10-31"), 30);
  assert.deepEqual(
    shortLabels([
      "Plan AI solutions",
      "Design AI solutions",
      "Deploy AI solutions",
    ]),
    ["Plan", "Design", "Deploy"],
  );
  assert.deepEqual(shortLabels(["Plan A", "Plan B"]), ["Plan A", "Plan B"]);
});

test("the summary of each kind says what changed, and nothing for no change", () => {
  const stateOf = (doms) => {
    const diff = diffVersions(
      guide({ asOf: "2026-10-01", domains: domains() }),
      guide({ asOf: "2026-11-16", domains: doms }),
    );
    return summarise(diff, changeKind(diff));
  };
  assert.equal(
    stateOf(REWEIGHED()),
    "Microsoft changed how much each area counts toward the exam (Implement −5, Ingest +5 points). The tasks themselves are the same.",
  );
  assert.equal(
    stateOf(TOPICS()),
    "Microsoft updated part of the study guide: it added 1 task, removed 1 task and reworded one task. The rest of the guide is largely the same.",
  );
  assert.match(
    stateOf(REWRITTEN()),
    /^Microsoft largely rewrote the study guide: \d+ of its 12 tasks are new or reworded, so expect noticeably different material\.$/,
  );
  assert.equal(stateOf(domains()), "");
});

test("changeSize: the banner's colour follows the same tiers as the sentence", () => {
  const stats = (added, removed, total = 40) => ({
    stats: {
      added,
      removed,
      reworded: 0,
      moved: 0,
      totalBefore: total,
      totalNow: total,
    },
  });
  // nothing new or gone (wording, weights, the audience): minor
  assert.equal(changeSize(stats(0, 0), "topics"), "minor");
  assert.equal(changeSize(stats(2, 1), "topics"), "minor");
  // a part of the guide: moderate, from 15% of the tasks
  assert.equal(changeSize(stats(4, 3), "topics"), "moderate");
  // a substantial share, or a rewrite whatever the counts say: major
  assert.equal(changeSize(stats(12, 8), "topics"), "major");
  assert.equal(changeSize(stats(0, 0), "rewritten"), "major");
  // no change, no size
  assert.equal(changeSize(stats(0, 0), "none"), null);
  assert.equal(changeSize(null, "topics"), null);
});

test("the same exam's two versions pair a renamed domain, so a new title is not a rewrite", () => {
  // AB-730 renamed "... Microsoft 365 Copilot" to "... Microsoft Copilot": with exact titles every task of the
  // domain read as removed and added, and the banner called a wording change a rewrite
  const renamed = domains().map((d, i) =>
    i === 0 ? { ...d, title: `${d.title} by using Microsoft Copilot` } : d,
  );
  const before = domains().map((d, i) =>
    i === 0 ? { ...d, title: `${d.title} by using Microsoft 365 Copilot` } : d,
  );
  const diff = diffVersions(
    guide({ asOf: "2026-10-01", domains: before }),
    guide({ asOf: "2026-11-16", domains: renamed }),
    { titleThreshold: VERSION_TITLE_THRESHOLD },
  );
  assert.equal(diff.stats.added + diff.stats.removed, 0);
  assert.notEqual(changeKind(diff), "rewritten");
});

test("the summary is plain language: wording only, small, partial and substantial changes", () => {
  const say = (stats, audience = false) =>
    summarise(
      {
        stats: {
          added: 0,
          removed: 0,
          reworded: 0,
          moved: 0,
          totalBefore: 40,
          totalNow: 40,
          weightsChanged: false,
          ...stats,
        },
        audience: { changed: audience },
        domains: [],
      },
      "topics",
    );
  // wording only: whether a reworded task still asks for the same thing is not claimed
  assert.equal(
    say({ reworded: 4 }),
    "Microsoft reworded a few tasks; all the others are the same.",
  );
  assert.equal(
    say({ reworded: 1, moved: 2 }),
    "Microsoft reworded one task and moved two tasks to another place in the guide; all the others are the same.",
  );
  assert.match(say({ reworded: 20 }), /^Microsoft reworded many tasks; all/);
  // new or gone tasks, by their share of the guide
  assert.equal(
    say({ added: 2, removed: 1 }),
    "Microsoft made small changes to the study guide: it added 2 tasks and removed 1 task. Most of the guide is the same.",
  );
  assert.match(
    say({ added: 8, removed: 4 }),
    /^Microsoft updated part of the study guide: it added 8 tasks and removed 4 tasks\. The rest of the guide is largely the same\.$/,
  );
  assert.match(
    say({ added: 15, removed: 10, reworded: 3 }),
    /^Microsoft made substantial changes to the study guide: it added 15 tasks, removed 10 tasks and reworded a few tasks\. Read the new version/,
  );
  // the audience profile alone, and next to a change
  assert.equal(
    say({}, true),
    "Microsoft updated the audience profile of the study guide; the tasks themselves are the same.",
  );
  assert.equal(
    say({ reworded: 2 }, true),
    "Microsoft reworded two tasks; all the others are the same. The audience profile was updated too.",
  );
});

test("a change of a few reworded tasks names them, any other change does not", () => {
  const TASKS = [
    "Implement device-enforced restrictions",
    "Create a conditional access policy",
    "Configure session controls for browsers",
    "Plan emergency access accounts",
    "Monitor sign-in logs every day",
    "Review access packages with owners",
    "Assign licenses to groups of users",
  ];
  const named = (after) =>
    rewordedTasks(
      diffVersions(
        guide({ asOf: "2026-10-01", domains: [domain(TASKS)] }),
        guide({ asOf: "2027-01-26", domains: [domain(after)] }),
      ),
    );
  const domain = (tasks) => ({
    title: "Implement access",
    min: 40,
    max: 60,
    groups: [{ title: "Plan access", tasks }],
  });
  const reword = (count) =>
    TASKS.map((task, i) => (i < count ? `${task} by policy` : task));
  assert.deepEqual(
    named([TASKS[0].replace("device", "app"), ...TASKS.slice(1)]),
    [
      {
        old: "Implement device-enforced restrictions",
        new: "Implement app-enforced restrictions",
      },
    ],
  );
  assert.equal(named(reword(5)).length, 5);
  assert.deepEqual(named(reword(6)), [], "too many to name");
  assert.deepEqual(named(TASKS), []);
  assert.deepEqual(
    named([...reword(1), "Deploy a private network connector"]),
    [],
    "a new task: the change page tells of it",
  );
  assert.deepEqual(rewordedTasks(null), []);
});

test("every banner of a change that only reworded a few tasks names all of them", () => {
  const dir = new URL(
    "../../src/data_files/study-guide-history/",
    import.meta.url,
  );
  let checked = 0;
  for (const file of readdirSync(dir)) {
    const history = JSON.parse(readFileSync(new URL(file, dir), "utf8"));
    for (const version of history.versions) {
      const day = version.asOf ?? version.firstSeen;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
      const { banner, diff } = versionState(
        history,
        new Date(`${day}T12:00:00Z`),
      );
      if (!banner?.reworded) continue;
      checked++;
      assert.equal(banner.reworded.length, diff.stats.reworded, history.code);
      for (const task of banner.reworded) assert.notEqual(task.old, task.new);
    }
  }
  assert.ok(checked > 0, "some guide only had tasks reworded");
});

test("a version dated ahead is upcoming; the one before it is current", () => {
  const history = historyOf(
    ["2026-10-14", domains(), "2026-10-15"],
    ["2026-11-16", REWEIGHED(), "2026-10-22"],
  );
  const state = versionState(history, at("2026-11-10"));
  assert.equal(state.upcoming.n, 2);
  assert.equal(state.current.n, 1);
  assert.equal(state.pair.from, state.current);
  assert.equal(state.pair.to, state.upcoming);
  assert.equal(state.kind, "weights");
  assert.deepEqual(state.change.effective, {
    date: "2026-11-16",
    basis: "effective",
  });
  assert.deepEqual(
    {
      kind: state.banner.kind,
      days: state.banner.days,
      effective: state.banner.effective,
    },
    { kind: "upcoming", days: 6, effective: "2026-11-16" },
  );
});

test("once the date has come the new version is current, the old one previous", () => {
  const history = historyOf(
    ["2026-10-14", domains(), "2026-10-15"],
    ["2026-11-16", REWEIGHED(), "2026-10-22"],
  );
  const state = versionState(history, at("2026-11-20"));
  assert.equal(state.upcoming, null);
  assert.equal(state.current.n, 2);
  assert.equal(state.previous.n, 1);
  assert.equal(state.previousSource, "recorded");
  assert.deepEqual(
    { kind: state.banner.kind, daysAgo: state.banner.daysAgo },
    { kind: "recent", daysAgo: 4 },
  );
});

// The guides of GH-100, GH-200, GH-500 and GH-900 name only the month
const MONTH_AHEAD = () =>
  historyOf(
    ["2026-07", domains(), "2026-10-15"],
    ["2027-03", TOPICS(), "2026-12-20"],
  );

test("a guide that names only the month: the new version is upcoming until the 1st, and no day is invented", () => {
  const history = MONTH_AHEAD();
  for (const day of ["2026-12-26", "2027-02-28"]) {
    const state = versionState(history, at(day));
    assert.equal(state.upcoming.n, 2, day);
    assert.equal(state.current.n, 1, day);
    assert.equal(state.banner.kind, "upcoming", day);
    assert.equal(state.banner.effective, "2027-03", day);
  }
  const from = versionState(history, at("2027-03-01"));
  assert.equal(from.upcoming, null);
  assert.equal(from.current.n, 2);
  assert.equal(from.banner.kind, "recent");
  assert.equal(from.banner.basis, "effective");
  assert.equal(versionState(history, at("2027-03-31")).banner, null);
});

test("the change page of a guide that names only the month says so, and which tab is whose", () => {
  const history = MONTH_AHEAD();
  const page = buildChangePage(history, { now: at("2026-12-26") });
  assert.match(
    plain(tab(page, "Changes").note),
    /A new version takes effect in March 2027\. Microsoft names the month, not the day\. Until then the version of July 2026 is the one you are tested on\./,
  );
  assert.match(
    plain(tab(page, "Current").html),
    /^ ?Applies to exams taken before March 2027\./,
  );
  assert.match(
    plain(tab(page, "Upcoming").html),
    /^ ?Applies to exams taken from March 2027\. First seen on December 20, 2026\./,
  );
  const log = plain(tab(page, "History").html);
  assert.match(
    log,
    /first version recorded \(skills measured as of July 2026\)/,
  );
  assert.match(log, /new version published, effective March 2027\./);
  const after = buildChangePage(history, { now: at("2027-03-05") });
  assert.match(
    plain(tab(after, "Changes").note),
    /The new version took effect in March 2027\./,
  );
  assert.match(
    plain(tab(after, "Current").html),
    /^ ?Microsoft's page labels this version "as of March 2027"\./,
  );
  assert.match(plain(tab(after, "Previous").html), /^ ?Dated July 2026\. /);
  // weights: the column of the table names the month too
  const weights = buildChangePage(
    historyOf(
      ["2026-07", domains(), "2026-10-15"],
      ["2027-03", REWEIGHED(), "2026-12-20"],
    ),
    { now: at("2026-12-26") },
  );
  assert.match(plain(tab(weights, "Changes").html), /From Mar 2027/);
});

test("a day in the month that the version before names is no step back", () => {
  const history = historyOf(
    ["2026-07", domains(), "2026-10-15"],
    ["2026-07-20", TOPICS(), "2026-12-20"],
  );
  const state = versionState(history, at("2026-12-26"));
  assert.equal(state.change.regressed, false);
  assert.equal(state.banner.kind, "recent");
  // an earlier month is one
  const back = versionState(
    historyOf(
      ["2026-07", domains(), "2026-10-15"],
      ["2026-06", TOPICS(), "2026-12-20"],
    ),
    at("2026-12-26"),
  );
  assert.equal(back.change.regressed, true);
  assert.equal(back.banner, null);
});

// Microsoft announced TOPICS for January 11, 2027 and changed the page again before that day came
const announcedThen = (...last) =>
  historyOf(
    ["2026-10-14", domains(), "2026-10-15"],
    ["2027-01-11", TOPICS(), "2026-11-20"],
    last,
  );

test("an announced change whose day Microsoft moves never counts from the old day", () => {
  const history = announcedThen("2027-02-15", TOPICS(), "2027-01-05");
  // the old day has passed: the exam still measures the first version
  const between = versionState(history, at("2027-01-20"));
  assert.equal(between.current.n, 1);
  assert.equal(between.upcoming.n, 3);
  assert.equal(between.pair.from.n, 1);
  assert.equal(between.banner.kind, "upcoming");
  assert.equal(between.banner.effective, "2027-02-15");
  assert.equal(
    between.banner.dateNote,
    "Microsoft first announced this change for January 11, 2027 and then moved it to February 15, 2027.",
  );
  const page = buildChangePage(history, { now: at("2027-01-20") });
  assert.match(
    plain(tab(page, "Changes").note),
    /takes effect on February 15, 2027\. Microsoft first announced this change for January 11, 2027 and then moved it to February 15, 2027\. Until then the version of October 14, 2026 is the one you are tested on/,
  );
  assert.match(
    plain(tab(page, "Current").html),
    /exams taken until February 14, 2027/,
  );
  assert.match(
    plain(tab(page, "History").html),
    /effective January 11, 2027 \(replaced before that day, so it never took effect\)/,
  );

  // the new day has come: the change is from the first version, not from the one that never counted
  const after = versionState(history, at("2027-02-20"));
  assert.equal(after.current.n, 3);
  assert.equal(after.previous.n, 1);
  assert.equal(after.previousSource, "recorded");
  assert.equal(after.kind, "topics");
  assert.equal(after.banner.kind, "recent");
  assert.equal(after.banner.dateNote, undefined);
});

test("an announced version that Microsoft replaces with other skills is named, and never counts", () => {
  const history = announcedThen("2027-02-15", REWEIGHED(), "2027-01-05");
  const state = versionState(history, at("2027-01-20"));
  assert.equal(state.current.n, 1);
  assert.equal(state.kind, "weights");
  assert.equal(
    state.banner.dateNote,
    "Microsoft had announced other skills for January 11, 2027 and replaced them before they took effect.",
  );
});

test("an announced version that Microsoft takes back changes nothing: no banner, and the page says so", () => {
  const history = announcedThen("2026-10-14", domains(), "2026-12-28");
  for (const day of ["2026-12-30", "2027-01-20"]) {
    const state = versionState(history, at(day));
    assert.equal(state.upcoming, null);
    assert.equal(state.current.n, 3);
    assert.equal(state.previous.n, 1);
    assert.equal(state.kind, "none");
    assert.equal(state.banner, null);
  }
  const page = buildChangePage(history, { now: at("2026-12-30") });
  assert.deepEqual(labels(page), ["Changes", "Current", "Previous", "History"]);
  assert.equal(
    plain(tab(page, "Changes").note).trim(),
    "Microsoft had announced a new version for January 11, 2027 and took it back before it took effect. We saw it on December 28, 2026. The skills measured are the same as before the announcement.",
  );

  // taken back, and something else changed at once: that is a change of its own, from the version that counted
  const other = versionState(
    announcedThen("2026-10-14", REWEIGHED(), "2026-12-28"),
    at("2026-12-30"),
  );
  assert.equal(other.previous.n, 1);
  assert.equal(other.kind, "weights");
  assert.equal(other.banner.basis, "seen");
});

test("a version whose day had come counts, also when Microsoft goes back to an earlier one afterwards", () => {
  // DP-750 in October 2026: the version of October 19 was replaced on October 29 by one dated in March
  const state = versionState(
    historyOf(
      ["2026-03-11", domains(), "2026-10-02"],
      ["2026-10-19", TOPICS(), "2026-10-10"],
      ["2026-03-11", domains(), "2026-10-29"],
    ),
    at("2026-11-05"),
  );
  assert.equal(state.current.n, 3);
  assert.equal(state.previous.n, 2);
  assert.equal(state.change.regressed, true);
  assert.equal(state.announced, null);
});

test("a version that cannot be read has a banner without a size, and its page is built", () => {
  // the monitor's reader takes more than the comparison does: such a version must not stop the build of the site
  const history = historyOf(["2026-10-14", domains(), "2026-10-15"]);
  history.versions.push({
    n: 2,
    asOf: "2027-01-11",
    firstSeen: "2026-12-11",
    lines: ["## Skills measured as of January 11, 2027", "Some prose"],
  });
  for (const [day, kind] of [
    ["2026-12-25", "upcoming"],
    ["2027-01-20", "recent"],
  ]) {
    const { banner, kind: change } = versionState(history, at(day));
    assert.equal(change, "unreadable");
    assert.equal(banner.kind, kind);
    assert.equal(banner.size, null);
    assert.match(banner.summary, /could not be compared task by task/);
    const page = buildChangePage(history, { now: at(day) });
    assert.match(plain(tab(page, "Changes").html), /Some prose/);
  }
});

test("the banner lasts 30 days from the day the change took effect, then stops; the change page stays", () => {
  const history = historyOf(
    ["2026-10-14", domains(), "2026-10-15"],
    ["2026-11-16", REWEIGHED(), "2026-10-22"],
  );
  assert.ok(
    versionState(history, at("2026-12-15")).banner,
    "day 29 is the last day shown",
  );
  assert.equal(versionState(history, at("2026-12-16")).banner, null);
  assert.equal(versionState(history, at("2026-12-16")).kind, "weights");
});

test("a change that moves nothing but the date shows no banner", () => {
  const history = historyOf(
    ["2026-10-14", domains(), "2026-10-15"],
    ["2026-11-16", domains(), "2026-10-22"],
  );
  const state = versionState(history, at("2026-11-10"));
  assert.equal(state.kind, "none");
  assert.equal(state.banner, null);
});

test("a guide that Microsoft publishes after its own date counts from that date, not from the day we saw it", () => {
  // MB-820: the skills of November 20, 2026 were on Microsoft's page on December 9
  for (const before of ["2025-06-10", null]) {
    const history = historyOf(
      [before, domains(), "2026-10-20"],
      ["2026-11-20", TOPICS(), "2026-12-09"],
    );
    const state = versionState(history, at("2026-12-10"));
    assert.deepEqual(state.change.effective, {
      date: "2026-11-20",
      basis: "effective",
    });
    assert.equal(state.banner.kind, "recent");
    assert.equal(state.banner.daysAgo, 20);
    // the 30 days count from that date too
    assert.ok(versionState(history, at("2026-12-19")).banner);
    assert.equal(versionState(history, at("2026-12-20")).banner, null);
    const page = buildChangePage(history, { now: at("2026-12-28") });
    assert.match(
      plain(tab(page, "Changes").note),
      /The new version took effect on November 20, 2026\./,
    );
  }
});

test("an undated version takes the day we first saw it", () => {
  const history = historyOf(
    [null, domains(), "2026-10-01"],
    [null, TOPICS(), "2026-11-02"],
  );
  const state = versionState(history, at("2026-11-10"));
  assert.deepEqual(state.change.effective, {
    date: "2026-11-02",
    basis: "seen",
  });
  assert.deepEqual(
    {
      kind: state.banner.kind,
      daysAgo: state.banner.daysAgo,
      basis: state.banner.basis,
    },
    {
      kind: "recent",
      daysAgo: 8,
      basis: "seen",
    },
  );
});

// ---------------------------------------------------------------------------
// Microsoft's page shows an older guide (docs/study-guide-changes.md): six exams in autumn 2026
// ---------------------------------------------------------------------------

/** An older guide: like TOPICS, with other words in several places. */
const OLDER = () =>
  domains((d) => {
    d[0].groups[0].tasks[0] = "Set up a workspace for lakehouses";
    d[0].groups[1].tasks[0] = "Share items with viewers";
    d[1].groups[0].tasks[0] = "Load files with a pipeline";
    d[2].groups[0].tasks[0] = "Watch refresh failures";
  });
const PLUS_ONE = () =>
  domains((d) => {
    d[0].groups[0].tasks[0] = "Configure Spark and Python workspace settings";
    d[1].groups[0].tasks.push(
      "Handle duplicate, missing, and late-arriving data",
      "Process intercompany invoices",
    );
    d[2].groups[0].tasks.shift();
  });

test("an older guide on Microsoft's page is the current version while nothing newer follows, and no change of the exam", () => {
  for (const [asOf, title] of [
    ["2026-03-11", "an older version, dated March 11, 2026"],
    [null, "a version without a date"],
  ]) {
    const history = historyOf(
      ["2026-10-19", TOPICS(), "2026-10-20"],
      [asOf, OLDER(), "2026-10-29"],
    );
    const state = versionState(history, at("2026-11-10"));
    assert.equal(state.current.n, 2);
    assert.equal(state.previous.n, 1);
    assert.equal(state.change.regressed, true);
    assert.deepEqual(state.change.effective, {
      date: "2026-10-29",
      basis: "seen",
    });
    assert.equal(state.banner, null);
    const page = buildChangePage(history, { now: at("2026-11-10") });
    const note = plain(tab(page, "Changes").note);
    assert.ok(
      note.includes(
        `On October 29, 2026 Microsoft's page went back to ${title}. It took the place of the version dated October 19, 2026.`,
      ),
      note,
    );
    assert.match(note, /we do not announce this as a change of the exam/);
    assert.ok(
      plain(tab(page, "History").html).includes(
        `October 29, 2026 : Microsoft's page went back to ${title}.`,
      ),
    );
  }
});

test("a version that the page went back to is named when it is one we had seen before", () => {
  // AI-200: the undated first version, the dated one, and the undated one again
  const history = historyOf(
    [null, domains(), "2026-10-15"],
    ["2026-10-07", REWEIGHED(), "2026-10-16"],
    [null, domains(), "2026-11-02"],
  );
  const page = buildChangePage(history, { now: at("2026-11-10") });
  assert.match(
    plain(tab(page, "Changes").note),
    /It is the version we first saw on October 15, 2026\./,
  );
});

test("a version that Microsoft still has at another address is linked while its page shows the older guide", () => {
  const versions = [
    [null, domains(), "2026-10-15"],
    ["2026-10-07", REWEIGHED(), "2026-10-16"],
    [null, domains(), "2026-11-02"],
  ];
  const ai200 = (...more) => ({
    ...historyOf(...versions, ...more),
    code: "AI-200",
  });
  const link =
    '<a href="https://learn.microsoft.com/credentials/certifications/resources/study-guides/ab-200?WT.mc_id=studentamb_165290" target="_blank" rel="noopener noreferrer">another address</a>';
  const page = buildChangePage(ai200(), { now: at("2026-12-26") });
  const { note } = tab(page, "Changes");
  assert.match(
    plain(note),
    /On December 25, 2026 Microsoft still had the version of October 7, 2026 at another address ?\. Microsoft's page has shown an older study guide by mistake before/,
  );
  assert.ok(note.includes(link), note);
  assert.ok(tab(page, "History").html.includes(link));

  // another exam in the same state has no such address
  const other = buildChangePage(historyOf(...versions), {
    now: at("2026-12-26"),
  });
  assert.doesNotMatch(tab(other, "Changes").note, /another address/);

  // once Microsoft's page has the newer guide again, or one that follows it, nothing is said about it
  for (const next of [
    ["2026-10-07", REWEIGHED(), "2027-01-05"],
    [
      "2027-01-04",
      domains((d) => {
        d[0].weight = "40–45%";
        d[1].groups[0].tasks.push("Process intercompany invoices");
      }),
      "2027-01-05",
    ],
  ]) {
    const later = buildChangePage(ai200(next), { now: at("2027-01-10") });
    assert.doesNotMatch(tab(later, "Changes").note, /another address/);
  }
});

test("every version said to be at another address is one we recorded, at a study guide address", () => {
  for (const [code, kept] of keptElsewhere) {
    const history = JSON.parse(
      readFileSync(
        new URL(
          `../../src/data_files/study-guide-history/${code}.json`,
          import.meta.url,
        ),
        "utf8",
      ),
    );
    assert.ok(
      history.versions.some((v) => v.asOf === kept.asOf),
      `${code} has a version dated ${kept.asOf}`,
    );
    assert.match(
      kept.url,
      /^https:\/\/learn\.microsoft\.com\/credentials\/certifications\/resources\/study-guides\/[a-z]{2}-\d{3}\?WT\.mc_id=studentamb_165290$/,
    );
    assert.ok(
      !kept.url.includes(`/${code.toLowerCase()}?`),
      `${code}: the exam's own address is no other address`,
    );
    assert.match(kept.checked, /^\d{4}-\d{2}-\d{2}$/);
  }
});

test("an older guide that the page showed for a while, and then the same version again, changed nothing", () => {
  // AZ-104, DP-600 and DP-700
  const history = historyOf(
    ["2026-10-19", TOPICS(), "2026-10-15"],
    [null, OLDER(), "2026-11-02"],
    ["2026-10-19", TOPICS(), "2026-12-09"],
  );
  const state = versionState(history, at("2026-12-20"));
  assert.equal(state.current.n, 3);
  assert.equal(state.previous, null);
  assert.equal(state.pair, null);
  assert.equal(state.banner, null);
  assert.deepEqual(state.mistakes, [
    { from: "2026-11-02", to: "2026-12-09", asOf: null, again: true },
  ]);
  const page = buildChangePage(history, { now: at("2026-12-20") });
  assert.deepEqual(labels(page), ["Changes", "Current", "History"]);
  assert.match(
    plain(tab(page, "Changes").note),
    /No changes recorded\. .* From November 2, 2026 to December 9, 2026 Microsoft's page showed an older version, and then the newer one again\. We take that for a mistake on the page and do not count it as a change\./,
  );
  const log = plain(tab(page, "History").html);
  assert.match(
    log,
    /December 9, 2026 : Microsoft's page showed the version dated October 19, 2026 again\./,
  );
  assert.match(
    log,
    /November 2, 2026 : Microsoft's page went back to an older version \(no date stated\), by the look of it a mistake\. The page showed it until December 9, 2026/,
  );

  // and it may happen twice
  const twice = historyOf(
    ["2026-10-19", TOPICS(), "2026-10-15"],
    [null, OLDER(), "2026-11-02"],
    ["2026-10-19", TOPICS(), "2026-12-09"],
    ["2026-03-11", OLDER(), "2026-12-20"],
    ["2026-10-19", TOPICS(), "2027-01-05"],
  );
  const later = versionState(twice, at("2027-01-10"));
  assert.equal(later.pair, null);
  assert.equal(later.mistakes.length, 2);
  assert.equal(later.mistakes[1].asOf, "2026-03-11");
});

test("a change is told from the version before the older guide, and dated by what the guide states", () => {
  // MB-310: one task more, dated four days after the version before
  const history = historyOf(
    ["2026-08-14", TOPICS(), "2026-10-15"],
    ["2025-07-25", OLDER(), "2026-11-21"],
    ["2026-08-18", PLUS_ONE(), "2026-12-07"],
  );
  const state = versionState(history, at("2026-12-20"));
  assert.deepEqual([state.previous.n, state.current.n], [1, 3]);
  assert.equal(state.diff.stats.added, 1);
  assert.equal(state.diff.stats.removed, 0);
  assert.deepEqual(state.change.effective, {
    date: "2026-08-18",
    basis: "effective",
  });
  assert.equal(state.banner, null, "a change of August is no news in December");
  const page = buildChangePage(history, { now: at("2026-12-20") });
  assert.match(
    plain(tab(page, "Changes").note),
    /The new version took effect on August 18, 2026\. From November 21, 2026 to December 7, 2026 Microsoft's page showed an older version, dated July 25, 2025, and then a version that continues the newer one\./,
  );
  assert.match(
    plain(tab(page, "Previous").html),
    /First recorded on October 15, 2026; we first saw the next version on December 7, 2026\./,
  );
  assert.match(
    plain(tab(page, "History").html),
    /December 7, 2026 : new version published, dated August 18, 2026\. .*Compared with the version of August 14, 2026, not with the older one that Microsoft's page showed in between\./,
  );

  // DP-750 and DP-800: the version that follows is dated ahead
  const ahead = versionState(
    historyOf(
      ["2026-10-19", TOPICS(), "2026-10-15"],
      ["2026-03-11", OLDER(), "2026-10-29"],
      ["2027-01-14", PLUS_ONE(), "2026-12-16"],
    ),
    at("2026-12-20"),
  );
  assert.deepEqual([ahead.current.n, ahead.upcoming.n], [1, 3]);
  assert.equal(ahead.pair.from.n, 1);
  assert.equal(ahead.banner.kind, "upcoming");
});

test("an announced version with the same skills says that nothing changes for the exam", () => {
  const page = buildChangePage(
    historyOf(
      ["2026-10-19", TOPICS(), "2026-10-15"],
      ["2027-01-14", TOPICS(), "2026-12-16"],
    ),
    { now: at("2026-12-20") },
  );
  assert.match(
    plain(tab(page, "Changes").note),
    /A new version takes effect on January 14, 2027, but its skills stay the same\. They are worded exactly as in the version of October 19, 2026/,
  );
});

test("older guides shown one after the other are one mistake", () => {
  const history = historyOf(
    ["2026-10-19", TOPICS(), "2026-10-15"],
    [null, OLDER(), "2026-11-02"],
    ["2026-03-11", domains(), "2026-11-20"],
    ["2026-10-19", TOPICS(), "2026-12-09"],
  );
  const state = versionState(history, at("2026-12-20"));
  assert.equal(state.pair, null);
  assert.deepEqual(state.mistakes, [
    { from: "2026-11-02", to: "2026-12-09", asOf: null, again: true },
  ]);
});

test("a version that Microsoft really went back to counts: what follows continues it, not the newer one", () => {
  const history = historyOf(
    ["2026-10-19", REWRITTEN(), "2026-10-15"],
    ["2026-03-11", TOPICS(), "2026-10-29"],
    ["2027-01-14", PLUS_ONE(), "2026-12-16"],
  );
  const state = versionState(history, at("2026-12-20"));
  assert.deepEqual([state.current.n, state.upcoming.n], [2, 3]);
  assert.deepEqual(state.mistakes, []);
  assert.equal(state.kind, "topics");
});

test("an older guide in place of an announced version is a mistake at once, and the announced change stands", () => {
  const versions = [
    ["2026-10-14", domains(), "2026-10-15"],
    ["2027-01-11", TOPICS(), "2026-11-20"],
    ["2026-03-11", OLDER(), "2026-12-05"],
  ];
  const during = historyOf(...versions);
  const state = versionState(during, at("2026-12-10"));
  assert.deepEqual([state.current.n, state.upcoming.n], [1, 2]);
  assert.equal(state.banner.kind, "upcoming");
  assert.equal(state.announced, null);
  assert.equal(state.change.regressed, false);
  let page = buildChangePage(during, { now: at("2026-12-10") });
  assert.match(
    plain(tab(page, "Changes").note),
    /takes effect on January 11, 2027\. .* Since December 5, 2026 Microsoft's page has shown an older version, dated March 11, 2026, which says nothing about the change it announced before\. We take that for a mistake on the page, so the announced change stands\./,
  );
  assert.doesNotMatch(
    plain(tab(page, "Upcoming").html),
    /the version on Microsoft's page today/,
  );
  // its day comes while the page still shows the older guide
  assert.equal(versionState(during, at("2027-01-15")).current.n, 2);

  // the page shows the announced version again: nothing was moved or replaced
  const after = historyOf(...versions, ["2027-01-11", TOPICS(), "2026-12-28"]);
  const back = versionState(after, at("2027-01-03"));
  assert.deepEqual([back.current.n, back.upcoming.n], [1, 4]);
  assert.equal(back.announced, null);
  page = buildChangePage(after, { now: at("2027-01-03") });
  const log = plain(tab(page, "History").html);
  assert.match(
    log,
    /December 28, 2026 : Microsoft's page showed the version dated January 11, 2027 again\./,
  );
  assert.doesNotMatch(log, /never took effect/);
  const taken = versionState(after, at("2027-01-15"));
  assert.deepEqual([taken.previous.n, taken.current.n], [1, 4]);
  assert.equal(taken.banner.kind, "recent");
  // a course made for the announced version is the course for the same version shown again
  assert.equal(firstRecorded(after.versions, taken.current).n, 2);
});

test("the skills in force without a date, in place of an announced version, take the announcement back", () => {
  const state = versionState(
    historyOf(
      ["2026-10-14", domains(), "2026-10-15"],
      ["2027-01-11", TOPICS(), "2026-11-20"],
      [null, domains(), "2026-12-05"],
    ),
    at("2026-12-10"),
  );
  assert.equal(state.upcoming, null);
  assert.equal(state.current.n, 3);
  assert.equal(state.announced.change, "withdrawn");
  assert.equal(state.banner, null);
});

/** The entries of a history's log on a day, without the texts: `[kind, date, seen]`. */
const logOn = (history, day) =>
  changeLog(history, at(day)).map(({ kind, date, seen }) => [kind, date, seen]);

test("the change log keeps every change of a guide, and the announcement of one whose day has come", () => {
  const history = historyOf(
    [null, domains(), "2026-10-15"],
    [null, TOPICS(), "2026-11-02"], // no date: the day we saw it
    ["2026-11-20", PLUS_ONE(), "2026-12-09"], // published after its day
    ["2027-01-11", REWRITTEN(), "2026-12-20"],
  );
  const changes = [
    ["changed", "2026-11-02", undefined],
    ["changed", "2026-11-20", undefined],
  ];
  const announced = ["announced", "2027-01-11", "2026-12-20"];
  assert.deepEqual(logOn(history, "2026-12-26"), [...changes, announced]);
  assert.deepEqual(logOn(history, "2028-01-01"), [
    ...changes,
    announced,
    ["changed", "2027-01-11", undefined],
  ]);
  // each entry has the summary of its own change
  const log = changeLog(history, at("2028-01-01"));
  assert.equal(new Set(log.map(({ summary }) => summary)).size, 3);
  assert.equal(log[2].summary, log[3].summary);
  assert.ok(log.every((entry) => !("dateNote" in entry)));
  assert.deepEqual(changeLog(emptyHistory("GH-900")), []);
  assert.deepEqual(
    logOn(historyOf([null, domains(), "2026-10-15"]), "2026-12-01"),
    [],
  );
});

test("the change log leaves out what never counted: a moved day, a version taken back, a mistake of the page", () => {
  // moved to another day: only the new day, with the old one named
  const moved = announcedThen("2027-02-15", TOPICS(), "2027-01-05");
  assert.deepEqual(logOn(moved, "2027-01-06"), [
    ["announced", "2027-02-15", "2027-01-05"],
  ]);
  assert.match(changeLog(moved, at("2027-03-01"))[0].dateNote, /then moved it/);
  assert.deepEqual(logOn(moved, "2027-03-01"), [
    ["announced", "2027-02-15", "2027-01-05"],
    ["changed", "2027-02-15", undefined],
  ]);
  // taken back: a notice, also when other versions have followed
  const back = announcedThen("2026-10-14", domains(), "2026-12-28");
  const withdrawn = ["withdrawn", "2027-01-11", "2026-12-28"];
  assert.deepEqual(logOn(back, "2027-01-20"), [withdrawn]);
  const followed = recordVersion(
    back,
    guide({ asOf: "2027-05-03", domains: REWRITTEN() }),
    "2027-04-01",
  ).history;
  assert.deepEqual(logOn(followed, "2027-06-01"), [
    withdrawn,
    ["announced", "2027-05-03", "2027-04-01"],
    ["changed", "2027-05-03", undefined],
  ]);
  // the announced version again, after an older guide in its place
  const again = historyOf(
    ["2026-10-14", domains(), "2026-10-15"],
    ["2027-01-11", TOPICS(), "2026-11-20"],
    ["2026-03-11", OLDER(), "2026-12-05"],
    ["2027-01-11", TOPICS(), "2026-12-28"],
  );
  assert.deepEqual(logOn(again, "2027-02-01"), [
    ["announced", "2027-01-11", "2026-11-20"],
    ["changed", "2027-01-11", undefined],
  ]);
  // known only from the Internet Archive: a change long over when the hub first recorded the
  // guide is no news, one of the weeks before is (MB-820), and so is one still ahead (MB-500)
  const imported = (asOf) => {
    const history = historyOf(
      ["2026-07-01", domains(), "2026-07-20"],
      [asOf, TOPICS(), "2026-12-09"],
    );
    history.versions[0].archived =
      "https://web.archive.org/web/2026/https://x/";
    return logOn(history, "2026-12-20").map(([kind]) => kind);
  };
  assert.deepEqual(imported("2026-08-14"), []);
  assert.deepEqual(imported("2026-11-20"), ["changed"]);
  assert.deepEqual(imported("2026-12-18"), ["announced", "changed"]);
  // an older guide shown for a while, and a step back that nothing has followed
  const older = ["2026-10-19", TOPICS(), "2026-10-15"];
  assert.deepEqual(
    logOn(
      historyOf(
        older,
        [null, OLDER(), "2026-11-02"],
        ["2026-10-19", TOPICS(), "2026-12-09"],
      ),
      "2026-12-20",
    ),
    [],
  );
  assert.deepEqual(
    logOn(
      historyOf(older, ["2026-03-11", domains(), "2026-11-02"]),
      "2026-12-20",
    ),
    [],
  );
});

test("the recorded guides of autumn 2026: what the page showed by mistake changed no exam", () => {
  const recorded = (code) => {
    const history = JSON.parse(
      readFileSync(
        new URL(
          `../../src/data_files/study-guide-history/${code}.json`,
          import.meta.url,
        ),
        "utf8",
      ),
    );
    return { ...history, versions: history.versions.slice(0, 3) };
  };
  const on = (code) => versionState(recorded(code), at("2026-12-25"));
  for (const code of ["AZ-104", "DP-600", "DP-700"]) {
    const state = on(code);
    assert.equal(state.pair, null, code);
    assert.equal(state.mistakes.length, 1, code);
  }
  const mb310 = on("MB-310");
  assert.equal(mb310.previous.n, 1);
  assert.equal(mb310.diff.stats.added, 1);
  assert.equal(mb310.change.effective.date, "2026-08-18");
  // Microsoft's own change log of January 14, 2027 names the same two skill groups
  const dp750 = on("DP-750");
  assert.deepEqual([dp750.current.n, dp750.upcoming.n], [1, 3]);
  assert.equal(dp750.diff.stats.reworded, 2);
  const dp800 = on("DP-800");
  assert.deepEqual([dp800.current.n, dp800.upcoming.n], [1, 3]);
  assert.equal(dp800.kind, "none");
  for (const code of ["MB-310", "DP-800"]) assert.equal(on(code).banner, null);
  // what the News page tells of them
  const log = (code) => logOn(recorded(code), "2026-12-25");
  for (const code of ["AZ-104", "DP-600", "DP-700", "DP-800"])
    assert.deepEqual(log(code), [], code);
  assert.deepEqual(log("MB-310"), [["changed", "2026-08-18", undefined]]);
  assert.deepEqual(log("DP-750"), [["announced", "2027-01-14", "2026-12-16"]]);
  assert.deepEqual(log("AB-100"), [
    ["announced", "2026-11-16", "2026-10-22"],
    ["changed", "2026-11-16", undefined],
    ["announced", "2027-01-11", "2026-12-11"],
  ]);
});

test("Microsoft's own 'prior to' section is the previous version only when none was recorded", () => {
  const live = guide({ asOf: "2025-01-10", domains: TOPICS() });
  const history = recordVersion(
    emptyHistory("AZ-104"),
    withPriorSection(live, { asOf: "2025-01-10", domains: domains() }),
    "2026-11-02",
  ).history;
  const state = versionState(history, at("2026-11-10"));
  assert.equal(state.previousSource, "onPage");
  assert.equal(state.kind, "topics");
  assert.equal(state.change.effective.date, "2025-01-10");
  assert.equal(state.banner, null, "a change that old has no banner");
});

test("one version and no history give no change", () => {
  const one = versionState(
    historyOf(["2026-10-14", domains(), "2026-10-15"]),
    at("2026-11-10"),
  );
  assert.equal(one.current.n, 1);
  assert.equal(one.pair, null);
  assert.equal(one.kind, "none");
  assert.equal(one.banner, null);
  const none = versionState(emptyHistory("GH-900"), at("2026-11-10"));
  assert.equal(none.current, null);
  assert.equal(none.banner, null);
});

// ---------------------------------------------------------------------------
// render
// ---------------------------------------------------------------------------

const labels = (page) => page.tabs.map((tab) => tab.label);
const tab = (page, label) => page.tabs.find((t) => t.label === label);
const plain = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
/** The text of a tab as a visitor reads it: the note above it, then the body. */
const words = (t) => plain(`${t.note ?? ""} ${t.html}`);

test("a word diff marks only the words that changed", () => {
  const html = wordDiff(
    "Configure Spark workspace settings",
    "Configure Spark and Python workspace settings",
  );
  assert.match(html, /<ins [^>]*>and Python<\/ins>/);
  assert.doesNotMatch(html, /<del/);
  assert.equal(wordDiff("same words", "same words"), "same words");
  assert.match(wordDiff("a <b> c", "a <b> d"), /&lt;b&gt;/, "text is escaped");
});

test("an exam whose guide has not been recorded says so, on a Changes tab alone", () => {
  const page = buildChangePage(emptyHistory("GH-900"), {
    now: at("2026-11-10"),
  });
  assert.deepEqual(labels(page), ["Changes"]);
  assert.match(
    words(tab(page, "Changes")),
    /We have not recorded this study guide yet/,
  );
  assert.match(page.title, /GH-900/);
});

test("selected study-guide notices appear on Changes tabs, not as skill-history entries", () => {
  for (const code of ["AB-730", "AB-731"]) {
    const page = buildChangePage(emptyHistory(code), {
      now: at("2026-11-10"),
    });
    const changes = tab(page, "Changes");
    assert.match(changes.guideNote, /renamed Microsoft Copilot/);
    assert.match(
      changes.guideNote,
      /Microsoft 365 Copilot remains the license name/,
    );
  }
  assert.equal(
    tab(
      buildChangePage(emptyHistory("GH-900"), { now: at("2026-11-10") }),
      "Changes",
    ).guideNote,
    null,
  );
});

test("one recorded version: Changes first and default, saying nothing has changed, then Current and History", () => {
  const page = buildChangePage(
    historyOf(["2026-10-14", domains(), "2026-10-15"]),
    { now: at("2026-11-10") },
  );
  assert.deepEqual(labels(page), ["Changes", "Current", "History"]);
  assert.match(words(tab(page, "Changes")), /No changes recorded/);
});

test("an upcoming change adds an Upcoming tab and a Previous tab appears with the second version", () => {
  const history = historyOf(
    ["2026-10-14", domains(), "2026-10-15"],
    ["2026-11-16", REWEIGHED(), "2026-10-22"],
  );
  const upcoming = buildChangePage(history, { now: at("2026-11-10") });
  assert.deepEqual(labels(upcoming), [
    "Changes",
    "Current",
    "Upcoming",
    "History",
  ]);
  const after = buildChangePage(history, { now: at("2026-11-20") });
  assert.deepEqual(labels(after), [
    "Changes",
    "Current",
    "Previous",
    "History",
  ]);
});

test("weights: a table of the three columns and a line saying no skills changed", () => {
  const history = historyOf(
    ["2026-10-14", domains(), "2026-10-15"],
    ["2026-11-16", REWEIGHED(), "2026-10-22"],
  );
  const html = tab(
    buildChangePage(history, { now: at("2026-11-10") }),
    "Changes",
  ).html;
  assert.match(html, /<table/);
  assert.match(plain(html), /No skills were added, removed or reworded/);
  assert.match(plain(html), /What this means for you/);
  assert.match(plain(html), /30–35%/);
  assert.match(plain(html), /25–30%/);
  assert.doesNotMatch(html, /<ins/, "a weights change shows no skill edits");
});

test("topics: additions underlined, removals struck, the reworded skill as a word diff", () => {
  const history = historyOf(
    ["2026-10-14", domains(), "2026-10-15"],
    ["2026-11-16", TOPICS(), "2026-10-22"],
  );
  const html = tab(
    buildChangePage(history, { now: at("2026-11-20") }),
    "Changes",
  ).html;
  assert.match(
    html,
    /<ins [^>]*>Handle duplicate, missing, and late-arriving data<\/ins>/,
  );
  assert.match(html, /<del [^>]*>Monitor data ingestion<\/del>/);
  assert.match(html, /<ins [^>]*>and Python<\/ins>/);
  assert.match(html, /decoration-1 underline-offset-2/);
  assert.match(html, /line-through/);
});

test("rewritten: says so, counts, and puts every change behind a closed dropdown", () => {
  const history = historyOf(
    ["2026-10-14", domains(), "2026-10-15"],
    ["2026-11-16", REWRITTEN(), "2026-10-22"],
  );
  const html = tab(
    buildChangePage(history, { now: at("2026-11-20") }),
    "Changes",
  ).html;
  assert.match(plain(html), /largely rewritten/i);
  assert.match(plain(html), /Show every change/);
  assert.doesNotMatch(html, /<details[^>]* open[ >][^<]*Show every change/);
});

test("History lists the first sight, the new version, and a correction", () => {
  let history = historyOf(["2026-10-14", domains(), "2026-10-15"]);
  history = recordVersion(
    history,
    guide({
      asOf: "2026-10-14",
      domains: domains((d) => d[0].groups[0].tasks.pop()),
    }),
    "2026-10-16",
  ).history;
  history = recordVersion(
    history,
    guide({ asOf: "2026-11-16", domains: REWEIGHED() }),
    "2026-10-22",
  ).history;
  const text = plain(
    tab(buildChangePage(history, { now: at("2026-11-20") }), "History").html,
  );
  assert.match(text, /October 15, 2026/);
  assert.match(text, /October 22, 2026/);
  assert.match(
    text,
    /corrected, the guide's date \(October 14, 2026\) stayed the same/,
  );
});

test("no page carries a day count: it is worked out in the visitor's browser", () => {
  const history = historyOf(
    ["2026-10-14", domains(), "2026-10-15"],
    ["2026-11-16", REWEIGHED(), "2026-10-22"],
  );
  const page = buildChangePage(history, { now: at("2026-11-10") });
  const everything = page.tabs
    .map((t) => `${t.note ?? ""} ${plain(t.html)}`)
    .join(" ");
  assert.doesNotMatch(everything, /\bin \d+ days?\b|\b\d+ days? ago\b/);
});

// ---------------------------------------------------------------------------
// Comparing the guide of an exam with the one of its replacement
// ---------------------------------------------------------------------------

const OLD_EXAM = () =>
  domains((d) => {
    d[2].title = "Develop a monitoring plan";
  });
const NEW_EXAM = () =>
  domains((d) => {
    d[2].title = "Design and implement a monitoring plan";
    d[2].groups[0].tasks.push("Monitor workloads by using AI agents");
  });

test("domains of two different exams are paired by similar title, and the old title is kept", () => {
  const prev = guide({ asOf: "2026-07-27", domains: OLD_EXAM() });
  const cur = guide({ asOf: null, domains: NEW_EXAM() });
  const exact = diffVersions(prev, cur);
  assert.deepEqual(
    exact.domains.map((d) => d.status),
    ["same", "same", "added", "removed"],
    "by exact title a renamed domain is one added and one removed",
  );
  const similar = diffVersions(prev, cur, { titleThreshold: 0.5 });
  assert.deepEqual(
    similar.domains.map((d) => d.status),
    ["same", "same", "same"],
  );
  assert.equal(similar.domains[2].oldTitle, "Develop a monitoring plan");
  assert.equal(
    similar.domains[2].title,
    "Design and implement a monitoring plan",
  );
  assert.equal(
    similar.domains[0].oldTitle,
    undefined,
    "an unchanged title has no old title",
  );
});

test("an exam and its replacement get a Compared to tab on both pages", () => {
  const from = {
    code: "AZ-400",
    history: historyOf(["2026-07-27", OLD_EXAM(), "2026-10-15"]),
  };
  const to = {
    code: "AZ-401",
    history: historyOf([null, NEW_EXAM(), "2026-10-15"]),
  };
  const compare = {
    from: [from],
    to,
    retirements: [{ code: "AZ-400", date: "2027-02-01" }],
  };
  for (const [history, other] of [
    [to.history, "AZ-400"],
    [from.history, "AZ-401"],
  ]) {
    const page = buildChangePage(history, { now: at("2026-11-10"), compare });
    assert.deepEqual(labels(page).slice(0, 2), [
      "Changes",
      `Compared to ${other}`,
    ]);
  }
  const page = buildChangePage(to.history, { now: at("2026-11-10"), compare });
  const text = words(tab(page, "Compared to AZ-400"));
  assert.match(text, /AZ-401 is the replacement for AZ-400\./);
  assert.match(text, /AZ-400 retires on February 1, 2027/);
  assert.match(text, /skills measured as of July 27, 2026/);
  assert.match(text, /1 skill is new/);
  assert.match(
    tab(page, "Compared to AZ-400").html,
    /<del [^>]*>Develop<\/del>/,
  );
  // The tab is optional: without a comparison, or when a guide is not recorded, there is none.
  assert.deepEqual(
    labels(buildChangePage(to.history, { now: at("2026-11-10") })),
    ["Changes", "Current", "History"],
  );
  assert.ok(
    !labels(
      buildChangePage(to.history, {
        now: at("2026-11-10"),
        compare: {
          from: [{ code: "AZ-400", history: emptyHistory("AZ-400") }],
          to,
        },
      }),
    ).includes("Compared to AZ-400"),
  );
});

test("two exams replaced by one: their guides are merged and each old domain says where it came from", () => {
  const one = guide({
    asOf: "2026-01-21",
    domains: [
      {
        title: "Deploy directory services",
        min: 50,
        max: 55,
        groups: [{ title: "Install", tasks: ["Install a domain controller"] }],
      },
      {
        title: "Manage storage",
        min: 45,
        max: 50,
        groups: [{ title: "Volumes", tasks: ["Create a volume"] }],
      },
    ],
  });
  const two = guide({
    asOf: "2025-10-06",
    domains: [
      {
        title: "Secure Windows Server",
        min: 100,
        max: 100,
        groups: [{ title: "Harden", tasks: ["Apply a baseline"] }],
      },
    ],
  });
  const merged = mergeGuides([
    { code: "AZ-800", lines: one },
    { code: "AZ-801", lines: two },
  ]);
  assert.equal(merged.lines[0], "## Skills measured");
  assert.deepEqual(
    [...merged.sources],
    [
      ["Deploy directory services", "AZ-800"],
      ["Manage storage", "AZ-800"],
      ["Secure Windows Server", "AZ-801"],
    ],
  );
  const tree = diffVersions(merged.lines, merged.lines);
  assert.equal(tree.ok, true);
  assert.equal(tree.stats.totalNow, 3);

  const replacement = guide({
    asOf: null,
    domains: [
      {
        title: "Deploy and manage directory services",
        min: 40,
        max: 45,
        groups: [{ title: "Install", tasks: ["Install a domain controller"] }],
      },
      {
        title: "Secure Windows Server infrastructure",
        min: 55,
        max: 60,
        groups: [{ title: "Harden", tasks: ["Apply a security baseline"] }],
      },
    ],
  });
  // A history of one version, built from the lines of a guide of our own.
  const hist = (lines) =>
    recordVersion(emptyHistory("X"), lines, "2026-10-15").history;
  const page = buildChangePage(hist(replacement), {
    now: at("2026-11-10"),
    compare: {
      from: [
        { code: "AZ-800", history: hist(one) },
        { code: "AZ-801", history: hist(two) },
      ],
      to: { code: "AZ-802", history: hist(replacement) },
      retirements: [
        { code: "AZ-800", date: "2026-09-30" },
        { code: "AZ-801", date: "2026-09-30" },
      ],
    },
  });
  assert.deepEqual(labels(page).slice(0, 2), [
    "Changes",
    "Compared to AZ-800 + AZ-801",
  ]);
  const text = words(tab(page, "Compared to AZ-800 + AZ-801"));
  assert.match(text, /AZ-802 is the replacement for AZ-800 and AZ-801./);
  assert.match(text, /AZ-800 and AZ-801 retired on September 30, 2026/);
  assert.match(text, /AZ-800: 50–55% · 1 skill /);
  assert.match(text, /AZ-801: 100% · 1 skill /);
});

test("the pairs: the replaced exams and the replacement share one comparison, and it needs every guide", () => {
  assert.equal(comparisonFor("AZ-400").to, "AZ-401");
  assert.equal(comparisonFor("AZ-401").from[0], "AZ-400");
  assert.deepEqual(comparisonFor("AZ-802").from, ["AZ-800", "AZ-801"]);
  assert.equal(comparisonFor("AZ-104"), undefined);
  const histories = {
    "AZ-400": historyOf(["2026-07-27", domains(), "2026-10-15"]),
    "AZ-401": historyOf([null, domains(), "2026-10-15"]),
  };
  const input = comparisonInput("AZ-401", (code) => histories[code], [
    { code: "AZ-400", retirementDate: "2027-02-01" },
    { code: "MS-102", retirementDate: "2026-11-30" },
  ]);
  assert.deepEqual(input.retirements, [{ code: "AZ-400", date: "2027-02-01" }]);
  assert.equal(input.from[0].history, histories["AZ-400"]);
  assert.equal(
    comparisonInput("AZ-401", (code) =>
      code === "AZ-401" ? histories[code] : undefined,
    ),
    null,
  );
  assert.equal(
    comparisonInput("AZ-104", () => histories["AZ-400"]),
    null,
  );
});

test("guides with the same skills, weights and audience say so instead of listing differences", () => {
  const same = historyOf(["2026-10-16", domains(), "2026-10-15"]);
  const page = buildChangePage(historyOf([null, domains(), "2026-10-16"]), {
    now: at("2026-11-10"),
    compare: {
      from: [{ code: "PL-400", history: same }],
      to: {
        code: "AB-400",
        history: historyOf([null, domains(), "2026-10-16"]),
      },
      blurb:
        "<strong>AB-400 is the new name of PL-400</strong>, the same certification.",
    },
  });
  const text = words(tab(page, "Compared to PL-400"));
  assert.match(text, /AB-400 is the new name of PL-400/);
  assert.match(text, /are the same in both guides/);
  assert.doesNotMatch(text, /Show every difference/);
});

// ---------------------------------------------------------------------------
// Several domains of one exam merged into one domain of the next
// ---------------------------------------------------------------------------

const MERGE_OLD = () =>
  guide({
    asOf: "2026-04-28",
    domains: [
      {
        title: "Manage identity",
        min: 30,
        max: 35,
        groups: [
          {
            title: "Authentication",
            tasks: [
              "Configure self-service password reset (SSPR)",
              "Implement Microsoft Entra Password Protection",
              "Plan Conditional Access policies",
            ],
          },
        ],
      },
      {
        title: "Manage threats",
        min: 30,
        max: 35,
        groups: [
          {
            title: "Email threats",
            tasks: [
              "Configure alert policies in Microsoft Defender for Office 365",
              "Manage attack simulations, including training campaigns",
            ],
          },
        ],
      },
      {
        title: "Manage compliance",
        min: 30,
        max: 35,
        groups: [
          {
            title: "Information protection",
            tasks: [
              "Implement sensitivity labels and sensitivity label policies",
              "Implement retention labels, retention label policies, and retention policies",
            ],
          },
        ],
      },
    ],
  });
const MERGE_NEW = () =>
  guide({
    asOf: null,
    domains: [
      {
        title: "Govern and secure tenants",
        min: 60,
        max: 65,
        groups: [
          {
            title: "Govern",
            tasks: [
              "Configure self-service password reset (SSPR)",
              "Implement and manage Microsoft Entra Password Protection",
              "Manage alerts in Microsoft Defender for Office 365",
              "Configure and manage attack simulations, including training campaigns",
              "Identify requirements for information protection, including sensitivity labels and sensitivity label policies",
              "Identify requirements for data lifecycle management, including retention labels, retention label policies, and retention policies",
              "Secure agent access by using Entra Agent ID",
            ],
          },
        ],
      },
    ],
  });

test("skills move only between the domains the areas allow, and only when they are about the same topic", () => {
  const all = diffVersions(MERGE_OLD(), MERGE_NEW(), {
    titleThreshold: 0.5,
    moveThreshold: MOVE_THRESHOLD,
  });
  assert.equal(all.stats.moved, 6);
  assert.equal(all.stats.added, 1, "only the agent skill is new");
  assert.equal(
    all.stats.removed,
    1,
    "only Conditional Access has no counterpart",
  );
  const items = all.domains.flatMap((d) => d.groups.flatMap((g) => g.items));
  const reworded = items.find(
    (i) => i.kind === "moved-in" && /alerts in Microsoft Defender/.test(i.new),
  );
  assert.equal(reworded.from.domain, "Manage threats");
  assert.match(reworded.old, /Configure alert policies/);
  const out = items.find((i) => i.kind === "moved-out" && /SSPR/.test(i.old));
  assert.equal(out.to.domain, "Govern and secure tenants");
  assert.ok(changeKind(all) !== "none" && all.stats.changedShare > 0.5);

  // Without the edge from "Manage compliance", its skills stay removed and the new ones stay added.
  const limited = diffVersions(MERGE_OLD(), MERGE_NEW(), {
    titleThreshold: 0.5,
    moveThreshold: MOVE_THRESHOLD,
    moveEdges: new Set([
      moveEdge("Manage identity", "Govern and secure tenants"),
      moveEdge("Manage threats", "Govern and secure tenants"),
    ]),
  });
  assert.equal(limited.stats.moved, 4);
  assert.equal(limited.stats.added, 3);
  assert.equal(limited.stats.removed, 3);
  // Not asked for: no moves at all.
  const none = diffVersions(MERGE_OLD(), MERGE_NEW(), { titleThreshold: 0.5 });
  assert.equal(none.stats.moved, 0);
});

test("a skill that only shares filler words with another is not a move", () => {
  const dom = (title, task) => [
    { title, min: 100, max: 100, groups: [{ title: "G", tasks: [task] }] },
  ];
  const diff = diffVersions(
    guide({
      asOf: null,
      domains: dom(
        "A",
        "Monitor synchronization by using Microsoft Entra Connect Health",
      ),
    }),
    guide({
      asOf: null,
      domains: dom(
        "C",
        "Monitor service health by using the Copilot Control System",
      ),
    }),
    { titleThreshold: 0.5, moveThreshold: MOVE_THRESHOLD },
  );
  assert.equal(diff.stats.moved, 0);
  assert.ok(topicOverlap("Monitor a", "Monitor b").shared < 2);
});

test("domains are paired as the areas say, not by how alike their titles are", () => {
  const prev = guide({ asOf: null, domains: OLD_EXAM() });
  const cur = guide({ asOf: null, domains: NEW_EXAM() });
  const paired = diffVersions(prev, cur, {
    pairDomains: new Map([
      ["Develop a monitoring plan", "Design and implement a monitoring plan"],
    ]),
  });
  assert.deepEqual(
    paired.domains.map((d) => [d.status, d.oldTitle ?? null]),
    [
      ["same", null],
      ["same", null],
      ["same", "Develop a monitoring plan"],
    ],
  );
  // Pairing two domains that look nothing alike is allowed: that is the point of doing it by hand.
  const odd = diffVersions(prev, cur, {
    pairDomains: new Map([
      ["Ingest and transform data", "Design and implement a monitoring plan"],
    ]),
  });
  assert.equal(
    odd.domains.find(
      (d) => d.title === "Design and implement a monitoring plan",
    ).oldTitle,
    "Ingest and transform data",
  );
  // A pairing that names a domain neither guide has is ignored.
  const stale = diffVersions(prev, cur, {
    pairDomains: new Map([["Nope", "Design and implement a monitoring plan"]]),
  });
  assert.deepEqual(stale.domains.map((d) => d.status).sort(), [
    "added",
    "removed",
    "same",
    "same",
  ]);
  // The graph of an entry list: one to one entries pair, every from/to combination is an edge.
  const graph = areaGraph([
    { from: ["a"], to: ["b"], note: "" },
    { from: ["c", "d"], to: ["e"], note: "" },
    { from: [], to: ["f"], note: "" },
  ]);
  assert.deepEqual([...graph.pairs], [["a", "b"]]);
  assert.equal(graph.edges.size, 3);
  assert.ok(graph.edges.has(moveEdge("d", "e")));
  assert.equal(areaGraph(null).pairs.size, 0);
});

const compareMerged = (areas) => {
  const hist = (lines) =>
    recordVersion(emptyHistory("X"), lines, "2026-10-15").history;
  const to = { code: "AB-650", history: hist(MERGE_NEW()) };
  const page = buildChangePage(to.history, {
    now: at("2026-11-10"),
    compare: {
      from: [{ code: "MS-102", history: hist(MERGE_OLD()) }],
      to,
      areas,
    },
  });
  return { page, tab: tab(page, "Compared to MS-102") };
};

test("the comparison explains each area, links the areas to their place in the full guide and tags moved skills", () => {
  const { page, tab: t } = compareMerged([
    {
      from: ["Manage identity", "Manage threats", "Manage compliance"],
      to: ["Govern and secure tenants"],
      note: "Three technical domains combined into one.",
    },
  ]);
  const text = words(t);
  assert.match(text, /How the areas changed/);
  assert.match(text, /MS-102 area AB-650 area What changed/);
  assert.match(
    text,
    /Manage identity \( 30–35% , 3 skills\) Manage threats \( 30–35% , 2 skills\)/,
  );
  assert.match(text, /Merged\. Three technical domains combined into one\./);
  assert.match(text, /Skills moved to another domain 6/);
  // Domains that are not in the new guide say where they went in the weights table.
  assert.match(t.html, /<em>→ Govern and secure tenants<\/em>/);
  // Skills at a glance: how each area changed.
  const glance = t.html.match(
    /<h4 aria-level="3">Skills at a glance<\/h4><ul>[\s\S]*?<\/ul>/,
  )[0];
  assert.match(glance, /Govern and secure tenants[\s\S]*merged from/);
  assert.match(glance, /— merged into <a /);
  // Every link points at a heading that exists, and no heading id is used twice.
  const idList = [...t.html.matchAll(/<h4 aria-level="3" id="([^"]+)"/g)].map(
    (m) => m[1],
  );
  const ids = new Set(idList);
  assert.equal(ids.size, idList.length);
  const targets = [...t.html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
  assert.ok(targets.length >= 8);
  for (const id of targets) assert.ok(ids.has(id), `${id} has no heading`);
  // A moved skill names where it came from and where it went, as links.
  assert.match(
    t.html,
    /← from <a href="#cmp-manage-threats-old"[^>]*>Manage threats<\/a>/,
  );
  assert.match(
    t.html,
    /→ now in <a href="#cmp-govern-and-secure-tenants"[^>]*>Govern and secure tenants<\/a>/,
  );
  assert.ok(page.headings.some((x) => x.slug === "how-the-areas-changed"));
});

test("an area entry that names a title no guide has is left out, and new and removed areas are labelled", () => {
  const { tab: t } = compareMerged([
    {
      from: ["Manage identity"],
      to: ["Govern and secure tenants"],
      note: "Carried.",
    },
    { from: ["Manage threats"], to: [], note: "Gone." },
    {
      from: ["Missing domain"],
      to: ["Govern and secure tenants"],
      note: "Stale.",
    },
    { from: [], to: ["No such new domain"], note: "Stale as well." },
  ]);
  const text = words(t);
  assert.match(text, /Renamed\. Carried\./);
  assert.match(text, /Not in AB-650\. Gone\./);
  assert.doesNotMatch(text, /Stale/);
  assert.match(
    t.html,
    /<em>not in AB-650<\/em>/,
    "an old domain with no new home says so",
  );
  // Without any areas the comparison still works, by title alone, and has no areas table.
  const bare = words(compareMerged(null).tab);
  assert.doesNotMatch(bare, /How the areas changed/);
});

// ---------------------------------------------------------------------------
// Low-level skills covered by a few high-level ones (MS-102 Purview to AB-650)
// ---------------------------------------------------------------------------

const DETAILED = () =>
  guide({
    asOf: "2026-04-28",
    domains: [
      {
        title: "Manage compliance",
        min: 100,
        max: 100,
        groups: [
          {
            title: "Implement information protection and DLP",
            tasks: [
              "Implement sensitivity labels and sensitivity label policies",
              "Implement and manage sensitive information types by using keywords",
              "Configure Endpoint DLP",
              "Configure DLP policies for Microsoft 365 workloads, including Exchange Online and SharePoint",
              "Review and respond to DLP alerts, events, and reports",
            ],
          },
        ],
      },
    ],
  });
const BROAD = () =>
  guide({
    asOf: null,
    domains: [
      {
        title: "Govern",
        min: 100,
        max: 100,
        groups: [
          {
            title: "Protect data",
            tasks: [
              "Identify requirements for information protection, including sensitivity labels and sensitivity label policies",
              "Identify requirements for DLP policies, including those for Exchange Online and SharePoint, and Endpoint DLP",
              "Review and respond to DLP alerts for Microsoft 365 and AI services",
            ],
          },
        ],
      },
    ],
  });
const BROAD_GROUPS = [
  {
    from: ["Implement information protection and DLP"],
    to: ["Protect data"],
    broader: true,
    note: "The same topics at a higher level.",
  },
];

test("several detailed skills can land on one broad skill, and detailed skills nothing matches are covered by the broad group, not removed", () => {
  const diff = diffVersions(DETAILED(), BROAD(), {
    moveThreshold: MOVE_THRESHOLD,
    pairDomains: new Map([["Manage compliance", "Govern"]]),
    groupMap: groupGraph(BROAD_GROUPS),
  });
  const items = diff.domains.flatMap((d) => d.groups.flatMap((g) => g.items));
  const kinds = (kind) => items.filter((i) => i.kind === kind);
  // Endpoint DLP and the DLP policies skill both land on the one skill about DLP requirements.
  const dlp = kinds("moved-in").find((i) => /DLP policies/.test(i.new));
  assert.equal(dlp.alsoFrom, 1);
  assert.equal(kinds("moved-out").filter((i) => /DLP/.test(i.old)).length, 3);
  // Responding to alerts goes to the alerts skill, not to the broad DLP one that a short skill could swallow.
  const alerts = kinds("moved-in").find((i) =>
    /respond to DLP alerts/.test(i.new),
  );
  assert.match(alerts.old, /Review and respond to DLP alerts, events/);
  // Sensitive information types match no skill: covered by the group.
  assert.deepEqual(
    kinds("covered").map((i) => [i.old, i.to.group]),
    [
      [
        "Implement and manage sensitive information types by using keywords",
        "Protect data",
      ],
    ],
  );
  assert.deepEqual(
    [
      diff.stats.added,
      diff.stats.removed,
      diff.stats.moved,
      diff.stats.covered,
    ],
    [0, 0, 3, 1],
  );
  assert.equal(changeKind(diff), "rewritten");
  assert.equal(
    changeKind({
      ok: true,
      audience: { changed: false },
      stats: {
        added: 0,
        removed: 0,
        reworded: 0,
        moved: 1,
        covered: 0,
        totalNow: 4,
        changedShare: 0.25,
        weightsChanged: false,
      },
    }),
    "topics",
  );
  // Without the group pairing marked broader the same skill is simply removed.
  const plain = diffVersions(DETAILED(), BROAD(), {
    moveThreshold: MOVE_THRESHOLD,
    pairDomains: new Map([["Manage compliance", "Govern"]]),
    groupMap: groupGraph([{ ...BROAD_GROUPS[0], broader: false }]),
  });
  assert.equal(plain.stats.removed, 1);
  assert.equal(plain.stats.covered, 0);
});

test("a covered skill and a group table show up on the comparison page", () => {
  const hist = (lines) =>
    recordVersion(emptyHistory("X"), lines, "2026-10-15").history;
  const to = { code: "AB-650", history: hist(BROAD()) };
  const page = buildChangePage(to.history, {
    now: at("2026-11-10"),
    compare: {
      from: [{ code: "MS-102", history: hist(DETAILED()) }],
      to,
      areas: [
        {
          from: ["Manage compliance"],
          to: ["Govern"],
          label: "Higher level",
          note: "Purview, at a higher level.",
        },
      ],
      groups: BROAD_GROUPS,
    },
  });
  const t = tab(page, "Compared to MS-102");
  const text = words(t);
  assert.match(text, /1 is covered at a higher level by broader skills/);
  assert.match(text, /Skills covered at a higher level 1/);
  assert.match(text, /Group by group/);
  assert.match(
    text,
    /MS-102 group AB-650 group What changed Implement information protection and DLP \(5 skills\) Protect data \(3 skills\) Higher level\. The same topics at a higher level\./,
  );
  // The covered skill names the group that covers it, as a link to that group's heading.
  const groupId = t.html.match(
    /<h5 aria-level="4" id="([^"]+)"[^>]*>(?:<ins[^>]*>)?Protect data/,
  )[1];
  assert.match(
    t.html,
    new RegExp(`→ covered at a higher level by <a href="#${groupId}"`),
  );
  assert.match(t.html, /and 1 more skill of the old guide/);
});

/** The comparison of DETAILED (MS-102) and BROAD (AB-650) with a hand review of their skills (compare-tasks.mjs). */
const compareReviewed = (review, toLines = BROAD()) => {
  const hist = (lines) =>
    recordVersion(emptyHistory("X"), lines, "2026-10-15").history;
  const to = { code: "AB-650", history: hist(toLines) };
  const page = buildChangePage(to.history, {
    now: at("2026-11-10"),
    compare: {
      from: [{ code: "MS-102", history: hist(DETAILED()) }],
      to,
      areas: [{ from: ["Manage compliance"], to: ["Govern"], note: "" }],
      groups: BROAD_GROUPS,
      tasks: {
        reviewed: "2026-11-10",
        sources: [DETAILED(), BROAD()].map((lines) =>
          taskFingerprint(taskTuples(lines)),
        ),
        ...review,
      },
    },
  });
  return tab(page, "Compared to MS-102");
};

test("a hand review places every skill: merged skills are listed under the skill that replaces them", () => {
  const t = compareReviewed({
    matches: [
      [1, 1],
      [
        [3, 4],
        2,
        "Endpoint DLP and the workload DLP policies become one requirements skill.",
      ],
      [5, 3],
    ],
    removed: [2],
    added: [],
  });
  const text = words(t);
  assert.match(
    text,
    /AB-650 measures 3 skills; MS-102 measures 5\. We matched every skill of both guides by hand on November 10, 2026\. Compared with MS-102, 0 skills are the same and 2 are reworded \(both now in another group or domain\); 1 skill of AB-650 replaces 2 of MS-102 that were merged or split; 0 are new; and 1 skill of MS-102 is not in AB-650\./,
  );
  assert.match(text, /Skills merged or split 1 \(from 2 of MS-102\)/);
  assert.match(text, /Skills of MS-102 not in AB-650 1/);
  // The two old skills are struck through under the new one, each saying which group it came from (a link).
  const oldGroup = t.html.match(
    /<h5 aria-level="4" id="([^"]+)"[^>]*><del[^>]*>Implement information protection and DLP/,
  )[1];
  assert.match(
    text,
    /Identify requirements for DLP policies, including those for Exchange Online and SharePoint, and Endpoint DLP ← merged from 2 skills of MS-102: Configure Endpoint DLP \(from Implement information protection and DLP ?\) Configure DLP policies for Microsoft 365 workloads, including Exchange Online and SharePoint \(from Implement information protection and DLP ?\) Endpoint DLP and the workload DLP policies become one requirements skill\./,
  );
  assert.match(t.html, new RegExp(`\\(from <a href="#${oldGroup}"`));
  assert.match(
    t.html,
    /<del[^>]*>Configure Endpoint DLP<\/del> <span[^>]*>→ merged with 1 other skill into one skill in <a href="#[^"]+"[^>]*>Protect data<\/a>/,
  );
  // Nothing is "covered at a higher level": the review says the skill about sensitive information types is gone.
  assert.match(
    t.html,
    /<del[^>]*>Implement and manage sensitive information types by using keywords<\/del><\/li>/,
  );
  assert.doesNotMatch(text, /covered at a higher level|Higher level/);
});

test("a hand review of a split: every new skill names the one it replaces", () => {
  const text = words(
    compareReviewed({
      matches: [
        [4, [1, 2], "One broad skill becomes two requirements skills."],
        [5, 3],
      ],
      removed: [1, 2, 3],
      added: [],
    }),
  );
  assert.match(
    text,
    /← one of 2 skills split from 1 skill of MS-102: Configure DLP policies for Microsoft 365 workloads, including Exchange Online and SharePoint \(from Implement information protection and DLP ?\) One broad skill becomes two requirements skills\. Identify requirements for DLP policies, including those for Exchange Online and SharePoint, and Endpoint DLP ← part of the same change as the skill above/,
  );
  assert.match(text, /Skills merged or split 2 \(from 1 of MS-102\)/);
});

test("when a guide changes after the hand review, the page says so and matches skills by topic again", () => {
  const changed = BROAD();
  changed[changed.length - 1] += " and Microsoft Purview";
  const t = compareReviewed(
    {
      matches: [
        [1, 1],
        [[3, 4], 2, "Merged into one requirements skill."],
        [5, 3],
      ],
      removed: [2],
      added: [],
    },
    changed,
  );
  const text = words(t);
  assert.match(
    text,
    /A study guide changed after we matched the skills of MS-102 and AB-650 by hand on November 10, 2026\. Until the matching is updated, the skills below are matched automatically by topic/,
  );
  assert.doesNotMatch(text, /We matched every skill/);
  assert.match(text, /covered at a higher level/);
});

test("invalid hand reviews fail explicitly instead of silently replacing relationships", () => {
  for (const matches of [
    [
      [1, 1],
      [1, 1],
      [4, 2],
      [5, 3],
    ],
    [
      [1, [1, 1]],
      [4, 2],
      [5, 3],
    ],
    [
      [[], []],
      [1, 1],
      [4, 2],
      [5, 3],
    ],
    [
      [1, 1],
      [4, 2],
    ],
  ]) {
    assert.throws(
      () => compareReviewed({ matches, removed: [2, 3], added: [] }),
      /Invalid hand review for MS-102/,
    );
  }
});

test("pure phrase expansions and contractions render as inline word diffs instead of remove + add", () => {
  // AZ-104 audience bullet: adding "or Bicep files" is an inline word diff, not a removed + added bullet
  const before = guide({
    asOf: "2023-10-26",
    domains: domains(),
    audience: [
      "### Audience profile",
      "In addition, you should have experience with:",
      "- Azure CLI",
      "- Azure Resource Manager templates",
      "- Microsoft Entra ID",
    ],
  });
  const after = guide({
    asOf: "2026-04-17",
    domains: domains((d) => {
      d[0].groups[0].tasks[0] = "Improve DAX performance by using DAX Studio";
    }),
    audience: [
      "### Audience profile",
      "In addition, you should have experience with:",
      "- Azure CLI",
      "- Azure Resource Manager templates or Bicep files",
      "- Microsoft Entra ID",
    ],
  });
  before[before.indexOf("- Configure Spark workspace settings")] =
    "- Improve DAX performance";
  const page = buildChangePage(
    recordVersion(
      recordVersion(emptyHistory("AZ-104"), before, "2026-11-02").history,
      after,
      "2026-11-24",
    ).history,
    { now: at("2026-12-06") },
  );
  const html = tab(page, "Changes").html;
  assert.match(
    html,
    /Azure Resource Manager templates <ins [^>]*>or Bicep files<\/ins>/,
  );
  assert.doesNotMatch(
    html,
    /<del[^>]*>Azure Resource Manager templates<\/del>/,
  );
  assert.match(
    html,
    /Improve DAX performance <ins [^>]*>by using DAX Studio<\/ins>/,
  );

  // When two old bullets are subsets of a combined new bullet, the longer counterpart wins
  const aligned = align(
    [
      "Configure and process revenue deferrals and recognition, including charges",
      "Configure deferral defaults and items deferred by default",
    ],
    [
      "Configure and use revenue deferrals and recognition, including for charges, deferral defaults, and items deferred by default",
    ],
  );
  const reword = aligned.find((e) => e.old && e.new);
  assert.match(reword?.old ?? "", /revenue deferrals/);
});

test("renamed skill groups in the same domain pair in place instead of duplicating all their tasks", () => {
  const v1 = guide({
    asOf: null,
    domains: [
      {
        title: "Plan and configure agent solutions",
        min: 100,
        max: 100,
        groups: [
          {
            title: "Deploy Contact Center",
            tasks: [
              "Manage and roll out agents by using the Agent hub",
              "Create solutions for Contact Center deployments",
            ],
          },
          {
            title: "Create and monitor agent flows in Copilot Studio",
            tasks: [
              "Create an agent flow",
              "Create a human-in-the-loop agent flow",
              "Configure actions and connectors",
              "Monitor agent flows",
              "Add input and output parameters",
              "Implement error handling in agent flows",
            ],
          },
        ],
      },
    ],
  });
  const v2 = guide({
    asOf: "2026-12-18",
    domains: [
      {
        title: "Plan and configure agent solutions",
        min: 100,
        max: 100,
        groups: [
          {
            title: "Administer Contact Center",
            tasks: [
              "Manage and roll out agents by using the Agent hub",
              "Create solutions for Contact Center deployments",
            ],
          },
          {
            title: "Create and configure workflows",
            tasks: [
              "Create a workflow",
              "Create a human-in-the-loop workflow",
              "Configure actions and connectors",
              "Monitor workflow runs",
              "Add input and output parameters",
              "Implement error handling in workflows",
            ],
          },
        ],
      },
    ],
  });
  // the pages compare with compareVersions: this rule once held here and not on the pages
  assert.deepEqual(compareVersions(v1, v2), diffVersions(v1, v2));
  const d = compareVersions(v1, v2);
  assert.equal(d.stats.added, 0);
  assert.equal(d.stats.removed, 0);
  assert.equal(d.stats.reworded, 4);
  assert.deepEqual(
    d.domains[0].groups.map((g) => [g.oldTitle ?? null, g.title]),
    [
      ["Deploy Contact Center", "Administer Contact Center"],
      [
        "Create and monitor agent flows in Copilot Studio",
        "Create and configure workflows",
      ],
    ],
  );

  // Expanded 2-word group titles also pair across predecessor comparisons (e.g. AZ-400 -> AZ-401)
  const cross = diffVersions(
    guide({
      asOf: null,
      domains: [
        {
          title: "Pipelines",
          min: 100,
          max: 100,
          groups: [{ title: "Maintain pipelines", tasks: ["Monitor runs"] }],
        },
      ],
    }),
    guide({
      asOf: null,
      domains: [
        {
          title: "Pipelines",
          min: 100,
          max: 100,
          groups: [
            {
              title: "Maintain Azure DevOps pipelines and GitHub Actions",
              tasks: ["Monitor runs"],
            },
          ],
        },
      ],
    }),
    { titleThreshold: 0.5 },
  );
  assert.equal(cross.domains[0].groups.length, 1);
  assert.equal(cross.domains[0].groups[0].oldTitle, "Maintain pipelines");
});

/** Two versions of a guide in which skills moved: word for word, reworded a little, and into another domain. */
const MOVED = () => {
  const of = (asOf, tools, knowledge, test, weights) =>
    guide({
      asOf,
      domains: [
        {
          title: "Extend agents",
          min: weights[0],
          max: weights[0] + 5,
          groups: [
            { title: "Add tools", tasks: tools },
            { title: "Connect knowledge sources", tasks: knowledge },
          ],
        },
        {
          title: "Operate agents",
          min: weights[1],
          max: weights[1] + 5,
          groups: [{ title: "Test and monitor agents", tasks: test }],
        },
      ],
    });
  return [
    of(
      "2026-10-01",
      ["Configure MCP tools", "Add a prompt", "Call a REST API"],
      ["Connect to Copilot connectors", "Ground an agent in a website"],
      ["Create a test set", "Publish an agent to a channel"],
      [40, 60],
    ),
    of(
      "2026-12-18",
      ["Add a prompt", "Call a REST API", "Connect to Copilot connectors"],
      ["Ground an agent in a website", "Configure MCP servers as tools"],
      ["Create a test set", "Read the analytics of an agent"],
      [60, 40],
    ),
  ];
};

test("a skill that moved to another group is moved, not removed and added", () => {
  const diff = compareVersions(...MOVED());
  assert.deepEqual(
    [diff.stats.added, diff.stats.removed, diff.stats.moved],
    [1, 1, 2],
  );
  const [tools, knowledge] = diff.domains[0].groups;
  const out = tools.items.find((i) => i.kind === "moved-out");
  assert.equal(out.old, "Configure MCP tools");
  assert.equal(out.to.place, "Connect knowledge sources");
  const moved = knowledge.items.find((i) => i.kind === "moved-in");
  assert.equal(moved.old, "Configure MCP tools");
  assert.equal(moved.new, "Configure MCP servers as tools");
  assert.equal(moved.from.place, "Add tools");
  // a moved skill is not new, so it does not make a guide a rewritten one
  assert.equal(diff.stats.changedShare, 1 / diff.stats.totalNow);
  assert.equal(changeKind(diff), "topics");
  assert.equal(
    summarise(diff, "topics"),
    "Microsoft updated part of the study guide: it added 1 task, removed 1 task and moved two tasks to another place in the guide. The rest of the guide is largely the same. The share of the exam each area counts for also changed (Extend +20, Operate −20 points).",
  );
});

test("a skill that went to another domain names the domain as well, and other skills stay apart", () => {
  const [before] = MOVED();
  const after = before.map((line) =>
    line === "- Create a test set" ? "- Ground an agent in a website" : line,
  );
  const at0 = after.indexOf("- Ground an agent in a website");
  after[at0] = "- Create a test set of questions and answers for every topic";
  const diff = compareVersions(before, after);
  const moved = diff.domains[1].groups[0].items.find(
    (i) => i.kind === "moved-in",
  );
  assert.equal(moved.from.place, "Connect knowledge sources (Extend agents)");
  // "Create a test set" and the long skill share three words: two skills, not one that moved
  assert.deepEqual(
    [diff.stats.added, diff.stats.removed, diff.stats.moved],
    [1, 1, 1],
  );
});

test("the change page shows a moved skill in both places, with the counts and the legend to match", () => {
  const history = {
    ...emptyHistory("DP-700"),
    versions: MOVED().map((lines, i) => ({
      n: i + 1,
      asOf: ["2026-10-01", "2026-12-18"][i],
      firstSeen: ["2026-10-01", "2026-12-18"][i],
      lines,
    })),
  };
  const page = JSON.stringify(
    buildChangePage(history, { now: at("2026-12-28") }),
  );
  assert.match(page, /→ now in Connect knowledge sources</);
  assert.match(page, /← from Add tools</);
  assert.match(page, /Skills moved to another group/);
  assert.match(page, /A skill that moved to another group is struck through/);
  // nothing moved: neither the row nor the sentence
  const [first] = history.versions;
  const reworded = {
    ...history,
    versions: [
      first,
      {
        ...history.versions[1],
        lines: first.lines.map((l) =>
          l === "- Add a prompt" ? "- Add a prompt to an agent" : l,
        ),
      },
    ],
  };
  assert.doesNotMatch(
    JSON.stringify(buildChangePage(reworded, { now: at("2026-12-28") })),
    /moved to another group/,
  );
});

test("the banner of a rewritten guide says that the weights moved too", () => {
  const rewritten = domains().map((d, i) => ({
    ...d,
    min: i === 0 ? d.min + 20 : i === 1 ? d.min - 20 : d.min,
    max: i === 0 ? d.max + 20 : i === 1 ? d.max - 20 : d.max,
    groups: d.groups.map((g, j) => ({
      ...g,
      tasks: g.tasks.map((_, k) => `Zeta${i}${j}${k} eta${k} theta${j}`),
    })),
  }));
  const diff = compareVersions(
    guide({ asOf: "2026-10-01", domains: domains() }),
    guide({ asOf: "2026-12-18", domains: rewritten }),
  );
  assert.equal(changeKind(diff), "rewritten");
  assert.match(
    summarise(diff, "rewritten"),
    /are new or reworded, so expect noticeably different material\. The share of the exam each area counts for also changed \(.+ \+20, .+ −20 points\)\.$/,
  );
  const same = compareVersions(
    guide({ asOf: "2026-10-01", domains: domains() }),
    guide({
      asOf: "2026-12-18",
      domains: rewritten.map((d, i) => ({
        ...d,
        min: domains()[i].min,
        max: domains()[i].max,
      })),
    }),
  );
  assert.match(
    summarise(same, "rewritten"),
    /noticeably different material\.$/,
  );
});

test("no recorded guide shows a skill as removed and added word for word", () => {
  const dir = new URL(
    "../../src/data_files/study-guide-history/",
    import.meta.url,
  );
  let compared = 0;
  for (const file of readdirSync(dir)) {
    const { code, versions } = JSON.parse(
      readFileSync(new URL(file, dir), "utf8"),
    );
    for (let i = 1; i < versions.length; i++) {
      const diff = compareVersions(versions[i - 1].lines, versions[i].lines);
      if (!diff.ok) continue;
      compared += 1;
      const texts = (kind, side) =>
        diff.domains.flatMap((d) =>
          d.groups.flatMap((g) =>
            g.items.filter((x) => x.kind === kind).map((x) => norm(x[side])),
          ),
        );
      const added = new Set(texts("added", "new"));
      assert.deepEqual(
        texts("removed", "old").filter((t) => added.has(t)),
        [],
        `${code}, version ${versions[i].n}`,
      );
    }
  }
  assert.ok(compared > 20, `${compared} comparisons`);
});
