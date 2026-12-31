import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { after } from "node:test";
import {
  ISSUE_LABEL,
  MAX_NEW_ISSUES,
  applyIssue,
  buildReport,
  checkCourse,
  describe,
  needsIssue,
  nextStateFor,
  fingerprintIn,
  fingerprintOf,
  issueTitle,
  main,
  planIssue,
  prettyDay,
  readCourses,
  versionsFor,
  whenSentence,
} from "../../scripts/course-guide-watch.mjs";
import { parseGuide } from "../../scripts/lib/course-guide.mjs";
import { buildNext, mergeBuilt } from "../../scripts/lib/course-next.mjs";
import { domains, guide } from "../fixtures/study-guide-changes/guides.mjs";

const root = resolve(import.meta.dirname, "../..");
const script = join(root, "scripts", "course-guide-watch.mjs");
const tempDir = mkdtempSync(join(tmpdir(), "course-guide-watch-"));
after(() => rmSync(tempDir, { recursive: true, force: true }));

const CODE = "DP-700";
const NOW = new Date("2026-11-15T12:00:00Z");
const TODAY = "2026-11-15";
const RUN = "https://github.com/mscerts/hub/actions/runs/42";

// The guide the course was built for, and what Microsoft made of it: one task added, one removed, one reworded,
// one moved to another skill group.
const V1 = guide({ asOf: "2026-06-01", domains: domains() });
const changedDomains = () =>
  domains((d) => {
    const settings = d[0].groups[0].tasks;
    settings.push("Configure data workflow workspace settings"); // added
    const lifecycle = d[0].groups[1].tasks;
    lifecycle.splice(lifecycle.indexOf("Implement database projects"), 1); // removed
    const loading = d[1].groups[0].tasks;
    loading[1] =
      "Prepare data for loading into a dimensional model or a lakehouse"; // reworded
    const monitor = d[2].groups[0].tasks;
    monitor.splice(monitor.indexOf("Monitor semantic model refresh"), 1);
    lifecycle.push("Monitor semantic model refresh"); // moved
  });
const v2 = (asOf) => guide({ asOf, domains: changedDomains() });

/** A history file with these versions (each `{ lines, asOf, firstSeen }`). */
const history = (...versions) => ({
  schemaVersion: 1,
  code: CODE,
  versions: versions.map((v, i) => ({ n: i + 1, ...v })),
});
const version = (lines, asOf, firstSeen) => ({ asOf, firstSeen, lines });

/** A course file with the tasks of a guide and two picks under every task. */
function courseOf(lines, asOfText = "June 1, 2026") {
  const tree = parseGuide(lines);
  assert.equal(tree.ok, true, "the fixture guide parses");
  return {
    schemaVersion: 1,
    code: CODE,
    name: "Example",
    inputs: { guideAsOf: asOfText },
    domains: tree.domains.map((d) => ({
      title: d.title,
      ...(d.weight ? { weight: d.weight } : {}),
      groups: d.groups.map((g) => ({
        title: g.title,
        tasks: g.tasks.map((t) => ({
          key: t.key,
          text: t.text,
          picks: [{ title: "a" }, { title: "b" }],
        })),
      })),
    })),
    rejected: [],
  };
}

/** An in-memory `gh` that knows the commands the watch uses. */
function memoryGh(seed = []) {
  const issues = seed.map((issue, i) => ({
    number: i + 1,
    labels: [ISSUE_LABEL],
    state: "open",
    comments: [],
    body: "",
    ...issue,
  }));
  const calls = [];
  const flag = (args, name) => args[args.indexOf(name) + 1];
  const gh = (args, input) => {
    const command = args.slice(0, 2).join(" ");
    calls.push(command);
    if (args[0] === "api")
      return issues.find((i) => args[1].endsWith(`/issues/${i.number}`))
        .closedBy;
    if (command === "issue list")
      return JSON.stringify(
        issues
          .filter(
            (issue) =>
              issue.state === flag(args, "--state") &&
              issue.labels.includes(flag(args, "--label")),
          )
          .map(({ number, title, closedAt }) => ({ number, title, closedAt })),
      );
    const find = () => issues.find((issue) => issue.number === Number(args[2]));
    if (command === "issue view") return JSON.stringify({ body: find().body });
    if (command === "issue create") {
      const issue = {
        number: issues.length + 1,
        title: flag(args, "--title"),
        labels: [flag(args, "--label")],
        body: input,
        state: "open",
        comments: [],
      };
      issues.push(issue);
      return `https://github.com/mscerts/hub/issues/${issue.number}`;
    }
    if (command === "issue edit") find().body = input;
    if (command === "issue comment") find().comments.push(input);
    if (command === "issue close") {
      find().state = "closed";
      find().comments.push(flag(args, "--comment"));
    }
    return ""; // label list / label create
  };
  return { gh, issues, calls };
}

/** Plan and carry out the issue step of one course, as main does. */
function sync(gh, course, hist, now = NOW, today = TODAY, next = null) {
  const result = checkCourse({ course, history: hist, now, next });
  const step = planIssue({
    gh,
    result,
    report: result.plan ? buildReport({ result, course, runUrl: RUN }) : null,
    today,
  });
  return {
    result,
    step,
    outcome: applyIssue({ gh, result, step, today, runUrl: RUN }),
  };
}

test("a day is written the way the repository writes it", () => {
  assert.equal(prettyDay("2026-10-30"), "October 30, 2026");
  assert.equal(prettyDay("2027-01-05"), "January 5, 2027");
});

test("a course with the tasks of its guide is current, and a new date, new weights or another audience change nothing", () => {
  const course = courseOf(V1);
  const same = checkCourse({
    course,
    history: history(version(V1, "2026-06-01", "2026-06-02")),
    now: NOW,
  });
  assert.equal(same.status, "current");
  assert.equal(same.plan, undefined);
  // the same tasks under a new date, with other weights and another audience profile
  const redated = guide({
    asOf: "2026-10-01",
    domains: domains((d) => {
      d[0].min = 20;
      d[0].max = 25;
    }),
    audience: ["### Audience profile", "Someone else entirely."],
  });
  const result = checkCourse({
    course,
    history: history(
      version(V1, "2026-06-01", "2026-06-02"),
      version(redated, "2026-10-01", "2026-10-02"),
    ),
    now: NOW,
  });
  assert.equal(result.status, "current");
});

test("a version dated ahead with other tasks is an upcoming change: what is measured today and what comes are kept apart", () => {
  const hist = history(
    version(V1, "2026-06-01", "2026-06-02"),
    version(v2("2027-01-15"), "2027-01-15", "2026-11-10"),
  );
  const { measured, upcoming } = versionsFor({ history: hist, now: NOW });
  assert.equal(measured.asOf, "2026-06-01");
  assert.equal(upcoming.asOf, "2027-01-15");
  const result = checkCourse({ course: courseOf(V1), history: hist, now: NOW });
  assert.equal(result.status, "upcoming");
  assert.deepEqual(result.effective, { day: "2027-01-15", basis: "stated" });
  assert.equal(result.followsMeasured, true);
  assert.deepEqual(
    result.plan.added.map((t) => t.text),
    ["Configure data workflow workspace settings"],
  );
  assert.deepEqual(
    result.plan.removed.map((t) => t.text),
    ["Implement database projects"],
  );
  assert.deepEqual(
    result.plan.renameHints.map((h) => [h.from.text, h.to.text]),
    [
      [
        "Prepare data for loading into a dimensional model",
        "Prepare data for loading into a dimensional model or a lakehouse",
      ],
    ],
  );
  assert.deepEqual(
    result.plan.moved.map((m) => [m.from.text, m.to.group]),
    [["Monitor semantic model refresh", "Implement lifecycle management"]],
  );
  // 12 tasks: one gone, one reworded, one moved; nine stay
  assert.equal(result.tasks, 12);
  assert.equal(result.staying, 9);
  assert.match(
    describe(result),
    /^DP-700: the skills change on January 15, 2027: 1 new, 1 gone, 1 reworded, 1 moved; no upcoming course yet$/,
  );
});

test("a version that only changes the end of a long task is a change, and the issue says which wording", () => {
  // a task key holds the first 60 characters of a task: both wordings have the same key
  const long =
    "Configure email notifications for every workspace of the solution, including incidents and";
  const withTask = (asOf, task) =>
    guide({ asOf, domains: domains((d) => d[0].groups[0].tasks.push(task)) });
  const before = withTask("2026-06-01", `${long} threat analytics`);
  const after = withTask("2027-01-15", `${long} threat intelligence`);
  const course = courseOf(before);
  const hist = history(
    version(before, "2026-06-01", "2026-06-02"),
    version(after, "2027-01-15", "2026-11-10"),
  );
  const result = checkCourse({ course, history: hist, now: NOW });
  assert.equal(result.status, "upcoming");
  assert.equal(result.followsMeasured, true);
  assert.equal(result.staying, 12);
  assert.match(describe(result), /: 0 new, 0 gone, 1 reworded, 0 moved;/);
  assert.match(
    buildReport({ result, course }),
    /threat analytics" is now ".* threat intelligence"/,
  );
  // the upcoming course has the new wording: nothing is left to do before the day
  const { next } = buildNext({
    course,
    guide: parseGuide(after),
    version: { n: 2, ...hist.versions[1] },
    today: TODAY,
  });
  assert.equal(
    checkCourse({ course, history: hist, now: NOW, next }).status,
    "next-ready",
  );
});

test("once the day has come the same change is in effect, and a course that was updated early is current", () => {
  const hist = history(
    version(V1, "2026-06-01", "2026-06-02"),
    version(v2("2027-01-15"), "2027-01-15", "2026-11-10"),
  );
  const later = new Date("2027-01-15T12:00:00Z");
  const behind = checkCourse({
    course: courseOf(V1),
    history: hist,
    now: later,
  });
  assert.equal(behind.status, "changed");
  assert.deepEqual(behind.effective, { day: "2027-01-15", basis: "stated" });
  assert.match(whenSentence(behind), /in effect since January 15, 2027/);
  // the course already has the new tasks: nothing to do, before the day (it is ahead) and after it
  const updated = courseOf(v2("2027-01-15"), "January 15, 2027");
  const early = checkCourse({ course: updated, history: hist, now: NOW });
  assert.equal(early.status, "current");
  assert.equal(early.ahead, true);
  assert.match(describe(early), /not in effect yet/);
  const onTime = checkCourse({ course: updated, history: hist, now: later });
  assert.equal(onTime.status, "current");
  assert.equal(onTime.ahead, undefined);
});

test("a guide that names only the month: ahead until the 1st, and the words name no day", () => {
  const hist = history(
    version(
      guide({ asOf: "2026-07", domains: domains() }),
      "2026-07",
      "2026-10-15",
    ),
    version(v2("2027-03"), "2027-03", "2026-12-20"),
  );
  const course = courseOf(V1, "July 2026");
  const ahead = checkCourse({
    course,
    history: hist,
    now: new Date("2027-02-28T23:00:00Z"),
  });
  assert.equal(ahead.status, "upcoming");
  assert.deepEqual(ahead.effective, { day: "2027-03", basis: "stated" });
  assert.match(describe(ahead), /^DP-700: the skills change in March 2027: /);
  assert.match(
    whenSentence(ahead),
    /measured from \*\*March 2027\*\*\. They are not in effect yet: until then the exam measures/,
  );
  const inForce = checkCourse({
    course,
    history: hist,
    now: new Date("2027-03-01T00:00:00Z"),
  });
  assert.equal(inForce.status, "changed");
  assert.match(whenSentence(inForce), /in effect since March 2027\*\*/);
});

test("an undated version, or one dated before the version it replaced, took effect when the hub first saw it", () => {
  // both look like a mistake on Microsoft's page at first (the next test), so on the first day they count
  const now = new Date("2027-01-02T12:00:00Z");
  const undated = checkCourse({
    course: courseOf(V1),
    history: history(
      version(V1, "2026-06-01", "2026-06-02"),
      version(v2(null), null, "2026-11-03"),
    ),
    now,
  });
  assert.equal(undated.status, "changed");
  assert.deepEqual(undated.effective, { day: "2026-11-03", basis: "seen" });
  assert.match(
    whenSentence(undated),
    /first saw this version on November 3, 2026/,
  );
  const earlier = checkCourse({
    course: courseOf(V1),
    history: history(
      version(V1, "2026-06-01", "2026-06-02"),
      version(v2("2026-03-11"), "2026-03-11", "2026-11-03"),
    ),
    now,
  });
  assert.equal(earlier.status, "changed");
  assert.deepEqual(earlier.effective, { day: "2026-11-03", basis: "seen" });
  // a guide that never had a date is no step back: its new version counts at once
  assert.equal(
    checkCourse({
      course: courseOf(V1),
      history: history(
        version(guide({ asOf: null, domains: domains() }), null, "2026-06-02"),
        version(v2(null), null, "2026-11-03"),
      ),
      now: NOW,
    }).status,
    "changed",
  );
});

test("an older guide on Microsoft's page: the course is asked to follow it only when it is still there after 60 days", () => {
  const course = courseOf(V1);
  const back = history(
    version(V1, "2026-06-01", "2026-06-02"),
    version(v2("2026-03-11"), "2026-03-11", "2026-11-03"),
  );
  const on = (day, hist = back, next = null) =>
    checkCourse({
      course,
      history: hist,
      now: new Date(`${day}T12:00:00Z`),
      next,
    });
  const waiting = on("2026-11-15");
  assert.equal(waiting.status, "waiting");
  assert.equal(waiting.until, "2027-01-02");
  assert.equal(needsIssue(waiting), false);
  assert.equal(
    describe(waiting),
    "DP-700: Microsoft's page went back to an older version on November 3, 2026, most likely by mistake: the course stays as it is, and it is compared with that version from January 2, 2027",
  );
  assert.equal(on("2027-01-01").status, "waiting");
  assert.equal(on("2027-01-02").status, "changed");
  // the newer guide is back: nothing had changed
  const again = history(
    ...back.versions,
    version(V1, "2026-06-01", "2026-12-09"),
  );
  assert.equal(on("2026-12-09", again).status, "current");
  // a course that has the older guide's tasks waits as well: its open issue is not closed on a mistake
  assert.equal(
    checkCourse({
      course: courseOf(v2("2026-03-11")),
      history: back,
      now: NOW,
    }).status,
    "waiting",
  );
  // so is a version that continues the newer one: the course is compared with that, and follows what is measured
  const plusOne = guide({
    asOf: "2027-01-15",
    domains: domains((d) => {
      d[0].groups[0].tasks.push("Configure a data agent");
    }),
  });
  const ahead = on(
    "2026-12-09",
    history(...back.versions, version(plusOne, "2027-01-15", "2026-12-09")),
  );
  assert.equal(ahead.status, "upcoming");
  assert.equal(ahead.followsMeasured, true);
  assert.equal(ahead.plan.added.length, 1);

  // an announced change stands while the page shows the older guide, and so does its prepared course
  const announced = history(
    version(V1, "2026-06-01", "2026-06-02"),
    version(v2("2027-01-15"), "2027-01-15", "2026-11-10"),
    version(
      guide({
        asOf: "2026-03-11",
        domains: domains((d) => {
          d[0].groups[0].tasks[0] = "Set up a workspace for lakehouses";
        }),
      }),
      "2026-03-11",
      "2026-12-01",
    ),
  );
  assert.equal(on("2026-12-05", announced).status, "upcoming");
  assert.equal(
    on("2026-12-05", announced, completed(upcomingCourse())).status,
    "next-ready",
  );
  assert.equal(
    on("2027-01-15", announced, completed(upcomingCourse())).status,
    "promote",
  );
});

test("without a recorded history the guide the tracker stores is what is measured; with nothing readable the course is unknown", () => {
  const empty = { schemaVersion: 1, code: CODE, versions: [] };
  const fromTracker = checkCourse({
    course: courseOf(V1),
    history: empty,
    stored: v2("2026-10-01"),
    now: NOW,
  });
  assert.equal(fromTracker.status, "changed");
  assert.equal(fromTracker.effective, null);
  assert.match(whenSentence(fromTracker), /in effect now/);
  assert.equal(
    checkCourse({ course: courseOf(V1), history: empty, now: NOW }).status,
    "unknown",
  );
  // a version that does not parse as a guide says nothing either
  const broken = history(
    version(["## Skills measured", "nothing"], null, "2026-11-03"),
  );
  assert.equal(
    checkCourse({ course: courseOf(V1), history: broken, now: NOW }).status,
    "unknown",
  );
});

test("the issue says when the new skills count, what changes task by task with the picks at stake, and what to do", () => {
  const course = courseOf(V1);
  const result = checkCourse({
    course,
    history: history(
      version(V1, "2026-06-01", "2026-06-02"),
      version(v2("2027-01-15"), "2027-01-15", "2026-11-10"),
    ),
    now: NOW,
  });
  const report = buildReport({ result, course, runUrl: RUN });
  assert.equal(fingerprintIn(report), fingerprintOf(result));
  assert.match(
    report,
    /measured from \*\*January 15, 2027\*\*\. They are not in effect yet/,
  );
  assert.match(report, /built for the skills measured as of June 1, 2026/);
  assert.match(report, /https:\/\/msfthub\.com\/certs\/courses\/dp-700\//);
  assert.match(report, /https:\/\/msfthub\.com\/certs\/changelog\/dp-700\//);
  assert.match(
    report,
    /1 task is new, 1 task is gone, 1 task looks reworded, 1 task moved to another place in the guide\. 9 tasks of 12 stay as they are\./,
  );
  assert.match(
    report,
    /- Configure data workflow workspace settings _\(Configure workspace settings\)_/,
  );
  assert.match(
    report,
    /- Implement database projects _\(Implement lifecycle management; 2 picks\)_/,
  );
  assert.match(
    report,
    /is now "Prepare data for loading into a dimensional model or a lakehouse" _\(\d+% of the words; 2 picks\)_/,
  );
  assert.match(
    report,
    /- Monitor semantic model refresh: from _Monitor Fabric items_ to _Implement lifecycle management_/,
  );
  assert.match(report, /node scripts\/course-status\.mjs DP-700/);
  // no upcoming course yet: it is carried forward, and nothing is merged on the day
  assert.match(report, /node scripts\/course-next\.mjs build DP-700/);
  assert.match(
    report,
    /shows only the new one from January 15, 2027, by itself/,
  );
  assert.match(report, /There is no upcoming course yet/);
  assert.doesNotMatch(report, /Do not replace the page/);
  assert.match(
    report,
    /Run: https:\/\/github\.com\/mscerts\/hub\/actions\/runs\/42$/,
  );
  // in effect: the last step says to merge, and the day is not a reason to wait
  const now = new Date("2027-02-01T12:00:00Z");
  const late = checkCourse({
    course,
    history: history(
      version(V1, "2026-06-01", "2026-06-02"),
      version(v2("2027-01-15"), "2027-01-15", "2026-11-10"),
    ),
    now,
  });
  const lateReport = buildReport({ result: late, course });
  assert.match(lateReport, /Merge it as soon as it is ready/);
  // the rebuild route remembers decisions per task key
  assert.match(lateReport, /course-decisions\/DP-700\.json/);
  assert.doesNotMatch(lateReport, /Do not replace the page/);
  assert.notEqual(fingerprintIn(lateReport), fingerprintIn(report));
});

test("one issue per exam: created once, silent while nothing changes, rewritten when the day comes, closed when the course follows", () => {
  const { gh, issues, calls } = memoryGh();
  const hist = history(
    version(V1, "2026-06-01", "2026-06-02"),
    version(v2("2027-01-15"), "2027-01-15", "2026-11-10"),
  );
  const course = courseOf(V1);
  const first = sync(gh, course, hist);
  assert.equal(first.outcome.action, "created");
  assert.equal(issues.length, 1);
  assert.equal(issues[0].title, issueTitle(CODE));
  assert.deepEqual(issues[0].labels, [ISSUE_LABEL]);
  assert.match(issues[0].body, /measured from \*\*January 15, 2027\*\*/);

  // the next day: the same thing to say, so nothing is written
  const before = calls.length;
  const second = sync(
    gh,
    course,
    hist,
    new Date("2026-11-16T12:00:00Z"),
    "2026-11-16",
  );
  assert.equal(second.outcome.action, "keep");
  assert.deepEqual(
    calls.slice(before).filter((c) => !/^issue (list|view)$/.test(c)),
    [],
  );
  assert.equal(issues[0].comments.length, 0);

  // the day comes: the text is rewritten in place and a comment says so
  const third = sync(
    gh,
    course,
    hist,
    new Date("2027-01-15T12:00:00Z"),
    "2027-01-15",
  );
  assert.equal(third.outcome.action, "updated");
  assert.equal(issues.length, 1);
  assert.match(issues[0].body, /in effect since January 15, 2027/);
  assert.equal(issues[0].comments.length, 1);
  assert.match(
    issues[0].comments[0],
    /rewritten on January 15, 2027.*in effect since January 15, 2027/s,
  );

  // the course is updated: the issue closes itself
  const updated = courseOf(v2("2027-01-15"), "January 15, 2027");
  const fourth = sync(
    gh,
    updated,
    hist,
    new Date("2027-01-20T12:00:00Z"),
    "2027-01-20",
  );
  assert.equal(fourth.outcome.action, "closed");
  assert.equal(issues[0].state, "closed");
  assert.match(
    issues[0].comments.at(-1),
    /has the tasks of the newest version/,
  );
  // and nothing happens after that
  const fifth = sync(
    gh,
    updated,
    hist,
    new Date("2027-01-21T12:00:00Z"),
    "2027-01-21",
  );
  assert.equal(fifth.outcome.action, "none");
});

test("an issue that a person closed stays closed for a week while it would say the same, and the day of the change opens one at once", () => {
  const { gh, issues } = memoryGh();
  const hist = history(
    version(V1, "2026-06-01", "2026-06-02"),
    version(v2("2027-01-15"), "2027-01-15", "2026-11-10"),
  );
  const on = (day) =>
    sync(gh, courseOf(V1), hist, new Date(`${day}T12:00:00Z`), day).outcome
      .action;
  const closeByHand = (day) =>
    Object.assign(issues.at(-1), {
      state: "closed",
      closedAt: `${day}T09:00:00Z`,
      closedBy: "User",
    });
  on("2027-01-04");
  closeByHand("2027-01-05");
  assert.equal(on("2027-01-11"), "left closed for now");
  assert.equal(on("2027-01-12"), "created");
  closeByHand("2027-01-14");
  assert.equal(on("2027-01-14"), "left closed for now");
  assert.equal(on("2027-01-15"), "created", "now the change is in effect");
  assert.equal(issues.length, 3);
});

test("a part of the course that was updated rewrites the issue with what is left", () => {
  const { gh, issues } = memoryGh();
  const hist = history(
    version(V1, "2026-06-01", "2026-06-02"),
    version(v2("2026-10-01"), "2026-10-01", "2026-09-20"),
  );
  const course = courseOf(V1);
  assert.equal(sync(gh, course, hist).outcome.action, "created");
  // the removed task leaves the course; the rest is still to do
  const lifecycle = course.domains[0].groups[1].tasks;
  lifecycle.splice(
    lifecycle.findIndex((t) => t.text === "Implement database projects"),
    1,
  );
  const again = sync(gh, course, hist);
  assert.equal(again.outcome.action, "updated");
  assert.doesNotMatch(issues[0].body, /Tasks that are gone/);
  assert.match(issues[0].body, /New tasks \(they need picks\)/);
});

/** A folder with course files, history files and a tracker, for main. */
function world(name, entries) {
  const dir = join(tempDir, name);
  const courses = join(dir, "courses");
  const histories = join(dir, "history");
  mkdirSync(courses, { recursive: true });
  mkdirSync(histories, { recursive: true });
  for (const { code, course, hist } of entries) {
    writeFileSync(
      join(courses, `${code}.json`),
      typeof course === "string" ? course : JSON.stringify({ ...course, code }),
    );
    if (hist)
      writeFileSync(
        join(histories, `${code}.json`),
        JSON.stringify({ ...hist, code }),
      );
  }
  return {
    COURSES_DIR: courses,
    HISTORY_DIR: histories,
    LEARN_EXAMS_FILE: join(dir, "no-tracker.json"),
    TODAY,
    ERROR_FILE: join(dir, "error.md"),
    REPORT_FILE: join(dir, "report.md"),
    GITHUB_OUTPUT: join(dir, "output.txt"),
  };
}
const behindEntry = (code) => ({
  code,
  course: courseOf(V1),
  hist: history(
    version(V1, "2026-06-01", "2026-06-02"),
    version(v2("2026-10-01"), "2026-10-01", "2026-09-20"),
  ),
});

/** A course of the newer guide, and Microsoft's page that has shown an older one for a day. */
const stepBackEntry = (code) => ({
  code,
  course: courseOf(V1),
  hist: history(
    version(V1, "2026-06-01", "2026-06-02"),
    version(v2("2026-03-11"), "2026-03-11", "2026-11-14"),
  ),
});

test("without CREATE_ISSUES the run only prints: the report, and the text each issue would have", () => {
  const env = world("dry", [
    behindEntry("DP-700"),
    {
      code: "AZ-104",
      course: courseOf(V1),
      hist: history(version(V1, "2026-06-01", "2026-06-02")),
    },
  ]);
  const result = main(env);
  assert.equal(result.action, "dry-run");
  assert.deepEqual(
    result.results.map((r) => [r.code, r.status]),
    [
      ["AZ-104", "current"],
      ["DP-700", "changed"],
    ],
  );
  const report = readFileSync(env.REPORT_FILE, "utf8");
  assert.match(report, /2 courses, 1 with other skills than their guide/);
  assert.match(
    report,
    /- DP-700: the skills changed \(in effect since October 1, 2026\)/,
  );
  assert.doesNotMatch(report, /AZ-104/);
  const output = readFileSync(env.GITHUB_OUTPUT, "utf8");
  assert.match(output, /check_failed=false/);
  assert.match(output, /changed=1/);
});

test("a course that follows a blueprint survey is left out: its exam has no study guide to compare it with", () => {
  const survey = {
    source: "https://techcommunity.microsoft.com/x",
    posted: "x",
  };
  const env = world("survey", [
    behindEntry("DP-700"),
    {
      code: "DP-9999",
      course: { ...courseOf(V1), inputs: { guideHash: "h", survey } },
    },
    // four digits alone are no reason to skip a course: without a survey it is checked like any other
    { code: "DP-8888", course: courseOf(V1) },
  ]);
  const { rows, problems } = readCourses({
    coursesDir: env.COURSES_DIR,
    historyDir: env.HISTORY_DIR,
    examsFile: env.LEARN_EXAMS_FILE,
  });
  assert.deepEqual(problems, []);
  assert.deepEqual(
    rows.map((row) => row.course.code),
    ["DP-700", "DP-8888"],
  );
});

test("a course file or a history that cannot be read stops the run before any issue is touched", () => {
  const env = world("broken", [
    behindEntry("DP-700"),
    { code: "AZ-104", course: "{ not json" },
  ]);
  const { rows, problems } = readCourses({
    coursesDir: env.COURSES_DIR,
    historyDir: env.HISTORY_DIR,
    examsFile: env.LEARN_EXAMS_FILE,
  });
  assert.equal(rows.length, 1);
  assert.equal(problems.length, 1);
  assert.throws(
    () => main({ ...env, CREATE_ISSUES: "1" }),
    /AZ-104\.json cannot be read/,
  );
  assert.match(
    readFileSync(env.ERROR_FILE, "utf8"),
    /stopped and changed no issue/,
  );
  assert.match(readFileSync(env.GITHUB_OUTPUT, "utf8"), /check_failed=true/);
  // a history file that is not one
  const bad = world("bad-history", [
    { code: "DP-700", course: courseOf(V1), hist: { versions: "none" } },
  ]);
  assert.throws(
    () => main(bad),
    /study guide history of DP-700 cannot be read/,
  );
});

// A `gh` that keeps its issues in a file, so that the script can be run for real.
const fakeGh = join(tempDir, "fake-gh.mjs");
writeFileSync(
  fakeGh,
  `import { existsSync, readFileSync, writeFileSync } from "node:fs";
const file = process.env.FAKE_GH_STATE;
const state = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { issues: [] };
const args = process.argv.slice(2);
const flag = (name) => args[args.indexOf(name) + 1];
const input = args.includes("-") ? readFileSync(0, "utf8") : "";
const command = args.slice(0, 2).join(" ");
const find = () => state.issues.find((i) => i.number === Number(args[2]));
let out = "";
if (command === "issue list")
  out = JSON.stringify(state.issues.filter((i) => i.state === "open" && i.label === flag("--label")).map(({ number, title }) => ({ number, title })));
else if (command === "issue view") out = JSON.stringify({ body: find().body });
else if (command === "issue create") {
  const issue = { number: state.issues.length + 1, title: flag("--title"), label: flag("--label"), body: input, state: "open", comments: [] };
  state.issues.push(issue);
  out = "https://github.com/mscerts/hub/issues/" + issue.number;
} else if (command === "issue edit") find().body = input;
else if (command === "issue comment") find().comments.push(input);
else if (command === "issue close") find().state = "closed";
else if (command === "label list") out = "[]";
writeFileSync(file, JSON.stringify(state));
process.stdout.write(out);
`,
);
const runScript = (env) =>
  spawnSync(process.execPath, [script], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, ...env, GH_CLI_SCRIPT: fakeGh, CREATE_ISSUES: "1" },
  });

test("the script run for real: an issue per changed course, nothing on the next run, exit code 0", () => {
  const env = {
    ...world("real", [behindEntry("DP-700"), behindEntry("DP-600")]),
    FAKE_GH_STATE: join(tempDir, "real-state.json"),
  };
  const first = runScript(env);
  assert.equal(first.status, 0, first.stderr);
  const state = () => JSON.parse(readFileSync(env.FAKE_GH_STATE, "utf8"));
  assert.deepEqual(
    state().issues.map((i) => [i.title, i.label, i.state]),
    [
      [issueTitle("DP-600"), ISSUE_LABEL, "open"],
      [issueTitle("DP-700"), ISSUE_LABEL, "open"],
    ],
  );
  assert.match(
    first.stdout,
    /Issue "Course DP-600: the study guide's skills changed": created \(#1\)/,
  );
  const second = runScript(env);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(state().issues.length, 2);
  assert.equal(state().issues[0].comments.length, 0);
  assert.doesNotMatch(second.stdout, /Issue "/);
});

test("while an older guide is on Microsoft's page no issue is opened, and an open one is left alone", () => {
  const env = {
    ...world("waiting", [behindEntry("DP-700")]),
    FAKE_GH_STATE: join(tempDir, "waiting-state.json"),
  };
  const state = () => JSON.parse(readFileSync(env.FAKE_GH_STATE, "utf8"));
  assert.equal(runScript(env).status, 0);
  const [opened] = state().issues;
  const entry = behindEntry("DP-700");
  const older = version(V1, "2026-03-11", "2026-11-14");
  entry.hist.versions.push({ n: 3, ...older });
  const quiet = world("waiting-later", [entry, stepBackEntry("DP-600")]);
  const later = runScript({ ...env, ...quiet });
  assert.equal(later.status, 0, later.stderr);
  assert.match(later.stdout, /- DP-600: Microsoft's page went back to an/);
  assert.doesNotMatch(later.stdout, /Issue "/);
  assert.deepEqual(state().issues, [opened]);
});

test("more new issues in one run than are believed stop the run and create nothing, unless forced", () => {
  const codes = ["AZ-104", "AZ-305", "AZ-700", "DP-300", "DP-600", "DP-700"];
  assert.ok(codes.length > MAX_NEW_ISSUES);
  const env = {
    ...world("flood", codes.map(behindEntry)),
    FAKE_GH_STATE: join(tempDir, "flood-state.json"),
  };
  const stopped = runScript(env);
  assert.equal(stopped.status, 1);
  assert.match(stopped.stderr, /6 courses would get a new issue in one run/);
  assert.match(
    readFileSync(env.ERROR_FILE, "utf8"),
    /more than the 5 that are believed/,
  );
  assert.match(readFileSync(env.GITHUB_OUTPUT, "utf8"), /check_failed=true/);
  // nothing was created: the state file was written by the listings only
  assert.deepEqual(
    JSON.parse(readFileSync(env.FAKE_GH_STATE, "utf8")).issues,
    [],
  );
  const forced = runScript({ ...env, FORCE: "1" });
  assert.equal(forced.status, 0, forced.stderr);
  assert.equal(
    JSON.parse(readFileSync(env.FAKE_GH_STATE, "utf8")).issues.length,
    6,
  );
});

test("the repository's own courses can be checked: every one is read and none is unknown", () => {
  const result = main({ TODAY, DRY_RUN: "1" });
  assert.equal(result.action, "dry-run");
  assert.ok(result.results.length > 0);
  assert.deepEqual(
    result.results.filter((r) => r.status === "unknown").map((r) => r.code),
    [],
  );
});

// ---------------------------------------------------------------------------------------------------
// The upcoming course (docs/course-next.md)

const futureHistory = () =>
  history(
    version(V1, "2026-06-01", "2026-06-02"),
    version(v2("2027-01-15"), "2027-01-15", "2026-11-10"),
  );

/** The upcoming course of the fixture exam, carried forward from the course in force. */
function upcomingCourse(hist = futureHistory()) {
  const target = hist.versions.at(-1);
  const built = buildNext({
    course: courseOf(V1),
    guide: parseGuide(target.lines),
    version: target,
    today: "2026-11-16",
  });
  assert.equal(built.ok, true);
  return built.next;
}

/** The same course with what was left to build built: nothing is left to confirm either. */
function completed(next) {
  return mergeBuilt(structuredClone(next), structuredClone(next)).next;
}

/** The guide of the fixture exam after Microsoft changed it a second time: another task in the first group. */
const thirdVersion = () =>
  version(
    guide({
      asOf: "2027-01-15",
      domains: domains((d) => {
        d[0].groups[0].tasks.push(
          "Configure data workflow workspace settings",
          "Configure a task that came later",
        );
      }),
    }),
    "2027-01-15",
    "2026-11-12",
  );

test("the upcoming course has three states against the guide: pending, ready and stale, and no file is not one of them", () => {
  const hist = futureHistory();
  const course = courseOf(V1);
  const upcoming = versionsFor({ history: hist, now: NOW }).upcoming;
  assert.deepEqual(nextStateFor({ next: null, version: upcoming, course }), {
    exists: false,
    major: null,
  });

  const next = upcomingCourse(hist);
  const pending = nextStateFor({ next, version: upcoming, course });
  assert.equal(pending.state, "pending");
  assert.equal(pending.pending.added.length, 1);
  assert.equal(pending.builtFor.n, 2);
  assert.equal(
    nextStateFor({ next: completed(next), version: upcoming, course }).state,
    "ready",
  );

  // Microsoft changes the guide again: the file has other tasks than the newest version
  const later = history(
    version(V1, "2026-06-01", "2026-06-02"),
    version(v2("2027-01-15"), "2027-01-15", "2026-11-10"),
    thirdVersion(),
  );
  const newer = versionsFor({ history: later, now: NOW }).upcoming;
  const stale = nextStateFor({ next, version: newer, course });
  assert.equal(stale.state, "stale");
  assert.ok(stale.plan.added.length > 0);
});

test("an upcoming course that is not complete: the issue lists what is left, and the steps carry the course forward", () => {
  const course = courseOf(V1);
  const next = upcomingCourse();
  const result = checkCourse({
    course,
    history: futureHistory(),
    now: NOW,
    next,
  });
  assert.equal(result.status, "upcoming");
  assert.equal(needsIssue(result), true);
  const report = buildReport({ result, course, runUrl: RUN });
  assert.match(
    report,
    /The upcoming course \(`src\/data_files\/courses\/DP-700\.next\.json`\) for version 2 of the guide has the tasks of this version, but it is not complete/,
  );
  assert.match(
    report,
    /\*\*Tasks still to be built \(they have no picks yet\)\*\*/,
  );
  assert.match(report, /configure-data-workflow-workspace-settings/);
  assert.match(report, /node scripts\/course-next\.mjs status DP-700/);
  assert.match(report, /course-next\.mjs merge DP-700 --from/);
  assert.equal(fingerprintIn(report), fingerprintOf(result));
  assert.match(describe(result), /; upcoming course: pending$/);
  // the state is part of what the issue says: another state, another fingerprint
  const without = checkCourse({ course, history: futureHistory(), now: NOW });
  assert.notEqual(fingerprintOf(without), fingerprintOf(result));
});

test("a complete upcoming course closes the issue until the day, and the day asks only for the take-over", () => {
  const { gh, issues } = memoryGh();
  const course = courseOf(V1);
  const hist = futureHistory();
  // no upcoming course yet: an issue is created
  assert.equal(sync(gh, course, hist).outcome.action, "created");
  // the upcoming course is built and merged: the issue closes with its own comment
  const ready = completed(upcomingCourse(hist));
  const closed = sync(gh, course, hist, NOW, TODAY, ready);
  assert.equal(closed.result.status, "next-ready");
  assert.equal(closed.outcome.action, "closed");
  assert.equal(issues[0].state, "closed");
  assert.match(
    issues[0].comments.at(-1),
    /upcoming course is complete as of .*January 15, 2027/s,
  );
  assert.match(
    describe(closed.result),
    /the skills change on January 15, 2027: .*; upcoming course: ready$/,
  );
  // nothing happens on the days after
  assert.equal(
    sync(gh, course, hist, NOW, TODAY, ready).outcome.action,
    "none",
  );
  // the day comes: the course in force is behind and the upcoming course only has to take over
  const day = new Date("2027-01-15T12:00:00Z");
  const promote = sync(gh, course, hist, day, "2027-01-15", ready);
  assert.equal(promote.result.status, "promote");
  assert.equal(promote.outcome.action, "created");
  const text = issues.at(-1).body;
  assert.match(text, /node scripts\/course-promote\.mjs DP-700/);
  assert.match(text, /the decision list moves to the new task keys/);
  assert.doesNotMatch(text, /Merge it as soon as it is ready/);
  // the course file takes over: the course in force has the tasks, the issue closes
  const after = sync(gh, ready, hist, day, "2027-01-16");
  assert.equal(after.result.status, "current");
  assert.equal(after.outcome.action, "closed");
});

test("a rewrite is not carried forward: the steps say so and name the whole pipeline", () => {
  const course = courseOf(V1);
  const hist = history(
    version(V1, "2026-06-01", "2026-06-02"),
    version(
      guide({
        asOf: "2027-01-15",
        domains: domains((d) => {
          for (const group of d.flatMap((x) => x.groups))
            group.tasks = group.tasks.map(
              (t) =>
                `Something else entirely about ${t.split(" ").at(-1)} topics ${t.length}`,
            );
        }),
      }),
      "2027-01-15",
      "2026-11-10",
    ),
  );
  const result = checkCourse({ course, history: hist, now: NOW });
  assert.equal(result.status, "upcoming");
  assert.ok(result.next.major.length > 0);
  const report = buildReport({ result, course });
  assert.match(
    report,
    /This change is a rewrite, so the course is not carried forward/,
  );
  assert.match(report, /node scripts\/course-build\.mjs DP-700/);
  assert.match(
    report,
    /Move the result to `src\/data_files\/courses\/DP-700\.next\.json`/,
  );
  assert.doesNotMatch(report, /course-next\.mjs build/);
});

test("an upcoming course that is out of date: the issue says what the guide has that the file lacks", () => {
  const course = courseOf(V1);
  const next = upcomingCourse();
  const later = history(
    version(V1, "2026-06-01", "2026-06-02"),
    version(v2("2027-01-15"), "2027-01-15", "2026-11-10"),
    thirdVersion(),
  );
  const result = checkCourse({ course, history: later, now: NOW, next });
  assert.equal(result.status, "upcoming");
  assert.equal(result.next.state, "stale");
  const report = buildReport({ result, course });
  assert.match(
    report,
    /has other tasks than this version of the guide: it is out of date/,
  );
  assert.match(report, /\*\*In the guide, not in the upcoming course\*\*/);
  assert.match(report, /build DP-700 --write --force/);
});

test("Microsoft moves the day of a change: the upcoming course must follow, or its page switches on the old day", () => {
  const course = courseOf(V1);
  const ready = completed(upcomingCourse());
  const moved = history(
    version(V1, "2026-06-01", "2026-06-02"),
    version(v2("2027-01-15"), "2027-01-15", "2026-11-10"),
    version(v2("2027-02-15"), "2027-02-15", "2026-11-14"),
  );
  const { gh, issues } = memoryGh();
  const { result, outcome } = sync(gh, course, moved, NOW, TODAY, ready);
  assert.equal(result.status, "upcoming");
  assert.equal(result.next.state, "moved");
  assert.equal(outcome.action, "created");
  const text = issues[0].body;
  assert.match(
    text,
    /The new skills are measured from \*\*February 15, 2027\*\*/,
  );
  assert.match(
    text,
    /it was made for version 2 of the guide, which was to count from January 15, 2027\. Microsoft moved the day/,
  );
  assert.match(text, /1\. `node scripts\/course-next\.mjs follow DP-700`/);
  assert.match(text, /the page then switches on February 15, 2027/);
  assert.doesNotMatch(text, /course-next\.mjs build/);

  // on the old day the course in force is still right, and the issue still asks for the same
  const oldDay = new Date("2027-01-20T12:00:00Z");
  const between = checkCourse({
    course,
    history: moved,
    now: oldDay,
    next: ready,
  });
  assert.equal(between.status, "upcoming");
  assert.equal(between.followsMeasured, true);

  // pointed at the newest version it is ready, and the issue closes
  const pointed = structuredClone(ready);
  pointed.inputs.guideVersion = {
    n: 3,
    asOf: "2027-02-15",
    firstSeen: "2026-11-14",
  };
  const after = sync(gh, course, moved, NOW, TODAY, pointed);
  assert.equal(after.result.status, "next-ready");
  assert.equal(after.outcome.action, "closed");

  // nobody followed and the new day came: the take-over starts with that step
  const late = checkCourse({
    course,
    history: moved,
    now: new Date("2027-02-16T12:00:00Z"),
    next: ready,
  });
  assert.equal(late.status, "promote");
  assert.match(
    buildReport({ result: late, course }),
    /1\. `node scripts\/course-next\.mjs follow DP-700`.*\n2\. .*course-promote\.mjs DP-700/,
  );
});

test("Microsoft takes a change back: the upcoming course that is left over gets an issue until the file is gone", () => {
  const course = courseOf(V1);
  const ready = completed(upcomingCourse());
  const { gh, issues } = memoryGh();
  // the issue of the announced change is open when Microsoft takes it back
  assert.equal(sync(gh, course, futureHistory()).outcome.action, "created");
  const back = history(
    version(V1, "2026-06-01", "2026-06-02"),
    version(v2("2027-01-15"), "2027-01-15", "2026-11-10"),
    version(V1, "2026-06-01", "2026-11-14"),
  );
  const { result, outcome } = sync(gh, course, back, NOW, TODAY, ready);
  assert.equal(result.status, "leftover");
  assert.equal(result.next.why, "replaced");
  assert.equal(outcome.action, "updated");
  assert.match(
    issues[0].comments.at(-1),
    /The course in force has the skills of the newest version, so the upcoming course is left over\./,
  );
  assert.match(
    describe(result),
    /^DP-700: the upcoming course is left over; upcoming course: leftover$/,
  );
  const text = issues[0].body;
  assert.match(
    text,
    /made for version 2 of the guide, dated \*\*January 15, 2027\*\*\. Microsoft replaced that version before its day came, so it never counted\./,
  );
  assert.match(text, /Delete `src\/data_files\/courses\/DP-700\.next\.json`/);
  assert.match(text, /course-file\.mjs render DP-700/);
  assert.equal(fingerprintIn(text), fingerprintOf(result));
  assert.equal(
    sync(gh, course, back, NOW, TODAY, ready).outcome.action,
    "keep",
  );
  // the file is deleted: the course has the tasks of what is measured, the issue closes
  const after = sync(gh, course, back);
  assert.equal(after.result.status, "current");
  assert.equal(after.outcome.action, "closed");
});

test("an upcoming course is also left over when the old skills come back after its day, or stay in a version announced later", () => {
  const course = courseOf(V1);
  const ready = completed(upcomingCourse());
  const why = (hist, now = NOW) => {
    const result = checkCourse({ course, history: hist, now, next: ready });
    return [result.status, result.next?.why];
  };
  const first = version(V1, "2026-06-01", "2026-06-02");
  const second = version(v2("2027-01-15"), "2027-01-15", "2026-11-10");
  // the new skills counted for ten days, then the page went back, and it is no mistake: it stayed that way
  const back = history(first, second, version(V1, "2026-06-01", "2027-01-25"));
  assert.deepEqual(why(back, new Date("2027-01-26T12:00:00Z")), [
    "waiting",
    undefined,
  ]);
  assert.deepEqual(why(back, new Date("2027-03-26T12:00:00Z")), [
    "leftover",
    "superseded",
  ]);
  // replaced by an announced version that keeps the tasks of the course in force
  assert.deepEqual(
    why(history(first, second, version(V1, "2027-02-01", "2026-11-14"))),
    ["leftover", "replaced"],
  );
  // the course in force was brought up to date by hand
  const done = checkCourse({
    course: ready,
    history: history(first, second),
    now: new Date("2027-01-16T12:00:00Z"),
    next: ready,
  });
  assert.equal(done.status, "leftover");
  assert.equal(done.next.why, "done");
  assert.match(
    buildReport({ result: done, course: ready }),
    /The course in force already has the tasks of that version\./,
  );
  // an announced version that cannot be read may be what the upcoming course is for: nothing is said
  assert.deepEqual(
    why(history(first, second, version(["no guide"], "2027-02-01", TODAY))),
    ["current", undefined],
  );
});

test("the upcoming course is read beside the course, and one that cannot be read stops the run like the others", () => {
  const dir = mkdtempSync(join(tmpdir(), "course-guide-next-"));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const coursesDir = join(dir, "courses");
  const historyDir = join(dir, "history");
  mkdirSync(coursesDir, { recursive: true });
  mkdirSync(historyDir, { recursive: true });
  writeFileSync(join(coursesDir, "DP-700.json"), JSON.stringify(courseOf(V1)));
  writeFileSync(
    join(historyDir, "DP-700.json"),
    JSON.stringify(futureHistory()),
  );
  writeFileSync(
    join(coursesDir, "DP-700.next.json"),
    JSON.stringify(upcomingCourse()),
  );
  const read = () =>
    readCourses({ coursesDir, historyDir, examsFile: join(dir, "none.json") });
  const ok = read();
  assert.deepEqual(ok.problems, []);
  assert.equal(
    ok.rows.length,
    1,
    "the upcoming file is not a course of the list",
  );
  assert.equal(ok.rows[0].next.inputs.guideVersion.n, 2);

  writeFileSync(join(coursesDir, "DP-700.next.json"), "{ not json");
  const broken = read();
  assert.equal(broken.rows.length, 0);
  assert.match(broken.problems[0], /DP-700\.next\.json cannot be read/);
  writeFileSync(
    join(coursesDir, "DP-700.next.json"),
    JSON.stringify({ code: "DP-800", domains: [] }),
  );
  assert.match(read().problems[0], /not a course file of that exam/);
});
